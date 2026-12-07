// Regras do servidor: contas com até 5 personagens, casas e endereços, amizades e viagens.
import { transaction, type Db } from './db';
import { guardProgress } from './guard';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import {
  buildCity, emailProblem, findLotByAddress, initialHouse, normalizeEmail, parseCharacterConfig, parseHouse, parsePlayerState, passwordProblem, usernameProblem,
  findPlaceByAddress, formatAddress, lotAnchor, placeAnchor, planRoute, routeDurationMs,
  DEFAULT_INSTRUMENT, MAX_CHARACTERS, STARTER_VEHICLE, isVehicleIndex, vehicleSpeed, NAME_MAX_LENGTH,
  type AccountInfo, type CharacterConfig, type CharacterSummary, type City, type CityState, type Destination, type FriendHouse,
  type FriendRequest, type FriendVisit, type HouseRoomId, type HouseState, type Me, type PlayerState, type Trip,
} from '@vida-musical/shared';

export const UNAVAILABLE = 'Endereço indisponível para visita';

interface PlayerRow {
  id: string; name: string; friend_code: string; car: number; lot_id: string; location: string | null;
}
interface TripRow {
  id: string; player_id: string; car: number; route: string; start_at: number; duration_ms: number;
  destination: string | null; label: string | null; home: number;
}

export class GameError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const hashToken = (t: string): string => createHash('sha256').update(t).digest('hex');
// Sem letras ambíguas (0/O, 1/I/L).
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newFriendCode = (): string => Array.from(randomBytes(6), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
const cleanName = (name: unknown): string =>
  (typeof name === 'string' ? name : '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, NAME_MAX_LENGTH) || 'Músico';
const pair = (x: string, y: string): [string, string] => (x < y ? [x, y] : [y, x]);

const SESSION_IDLE_MS = 90 * 24 * 3_600_000;

// Senhas: scrypt com sal aleatório. Formato salvo: "s1$<sal>$<hash>" em base64url.
const scryptAsync = (password: string, salt: Buffer): Promise<Buffer> =>
  new Promise((resolve, reject) => scrypt(password.normalize('NFKC'), salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => (err ? reject(err) : resolve(key))));

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `s1$${salt.toString('base64url')}$${(await scryptAsync(password, salt)).toString('base64url')}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [version, salt, hash] = stored.split('$');
  if (version !== 's1' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const actual = await scryptAsync(password, Buffer.from(salt, 'base64url'));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}


/** Hash de uma senha que ninguém sabe, para o login de usuário inexistente gastar o mesmo tempo. */
const DUMMY_HASH = `s1$${randomBytes(16).toString('base64url')}$${randomBytes(64).toString('base64url')}`;

/** Cômodos comprados (sem o quarto) de uma casa salva em JSON. */
function roomsOfSaved(saved: string | null): HouseRoomId[] {
  if (!saved) return [];
  try { return parseHouse(JSON.parse(saved)).rooms.filter((id) => id !== 'quarto'); } catch { return []; }
}

export class Game {
  private city: City;

  constructor(private db: Db, private now: () => number = Date.now) {
    this.city = buildCity(this.expansions());
    this.rehomeOrphans();
  }

  /**
   * Quando a malha da cidade muda (a grade base cresce e as quadras de expansão vão para outro lugar),
   * casas antigas ficam em lotes que não existem mais e o dono não consegue nem entrar no jogo.
   * Cada uma dessas casas vai para o primeiro lote livre, na ordem em que os personagens foram criados.
   */
  private rehomeOrphans(): void {
    const rows = this.db.prepare('SELECT id, lot_id FROM players ORDER BY created_at, id').all() as unknown as { id: string; lot_id: string }[];
    const known = new Set(this.city.lots.map((l) => l.id));
    for (const row of rows) {
      if (known.has(row.lot_id)) continue;
      this.db.prepare('UPDATE players SET lot_id = ? WHERE id = ?').run(this.claimLot(), row.id);
      for (const lot of this.city.lots) known.add(lot.id);
    }
    // Quem estava numa casa que sumiu volta para a própria: o lote antigo não tem mais lugar no mapa.
    const away = this.db.prepare('SELECT id, location FROM players WHERE location IS NOT NULL').all() as unknown as { id: string; location: string }[];
    for (const row of away) {
      let lotId: unknown;
      try { const at = JSON.parse(row.location) as { kind?: unknown; lotId?: unknown }; lotId = at.kind === 'house' ? at.lotId : undefined; } catch { lotId = null; }
      if (lotId === undefined || (typeof lotId === 'string' && known.has(lotId))) continue;
      this.db.prepare('UPDATE players SET location = NULL WHERE id = ?').run(row.id);
    }
  }

  /** Avisado quando uma viagem começa ou quando a cidade muda (casa nova, quadra nova). */
  onTrip: (trip: TripRow) => void = () => {};
  onCityChange: () => void = () => {};

  private expansions(): number {
    const row = this.db.prepare(`SELECT value FROM meta WHERE key = 'expansions'`).get() as unknown as { value: string } | undefined;
    return row ? Number(row.value) : 0;
  }

  getCity(): City { return this.city; }

  // ------------------------------------------------------------------ contas

  /** Cria a conta e já entra. `legacy` traz o jogador anônimo deste aparelho, que vira o primeiro personagem. */
  async register(input: { email?: unknown; username?: unknown; password?: unknown; legacy?: unknown; invite?: unknown }): Promise<{ token: string; account: AccountInfo }> {
    const email = typeof input.email === 'string' ? normalizeEmail(input.email) : '';
    const user = typeof input.username === 'string' ? input.username.trim() : '';
    const pass = typeof input.password === 'string' ? input.password : '';
    const problem = emailProblem(email) ?? usernameProblem(user) ?? passwordProblem(pass);
    if (problem) throw new GameError(400, problem);
    const taken = (): void => {
      if (this.db.prepare('SELECT 1 FROM accounts WHERE email = ?').get(email)) throw new GameError(409, 'Já existe uma conta com esse e-mail.');
      if (this.db.prepare('SELECT 1 FROM accounts WHERE username = ?').get(user)) throw new GameError(409, 'Esse usuário já existe. Escolha outro.');
    };
    taken();
    const passHash = await hashPassword(pass);
    const id = randomUUID();
    let claimed = false;
    transaction(this.db, () => {
      // Confere de novo dentro da transação: dois cadastros iguais podem ter chegado juntos.
      taken();
      this.db.prepare('INSERT INTO accounts (id, username, email, pass_hash, created_at) VALUES (?, ?, ?, ?, ?)').run(id, user, email, passHash, this.now());
      claimed = this.claimLegacy(id, input.legacy);
      this.rememberInvite(id, input.invite);
    });
    if (claimed) this.onCityChange();
    return { token: this.openSession(id), account: this.account(id) };
  }

  /** Jogador anônimo (de antes das contas) que ainda não tem dono passa para a conta nova. */
  private claimLegacy(accountId: string, legacy: unknown): boolean {
    if (typeof legacy !== 'object' || legacy === null) return false;
    const l = legacy as Record<string, unknown>;
    if (typeof l.token !== 'string' || !l.token) return false;
    const player = this.db.prepare('SELECT id, house FROM players WHERE token_hash = ? AND account_id IS NULL')
      .get(hashToken(l.token)) as unknown as { id: string; house: string | null } | undefined;
    if (!player) return false;
    const look = parseCharacterConfig(l.look);
    const progress = l.progress === undefined ? null : JSON.stringify(parsePlayerState(l.progress));
    let house = player.house;
    if (!house && l.house !== undefined) house = JSON.stringify(parseHouse(l.house));
    this.db.prepare('UPDATE players SET account_id = ?, look = ?, progress = ?, house = ?, name = COALESCE(?, name) WHERE id = ?')
      .run(accountId, look ? JSON.stringify(look) : null, progress, house, look?.nome.trim() ? cleanName(look.nome) : null, player.id);
    return true;
  }

  // ---------------------------------------------------------------- recuperação de senha

  /**
   * Pede a troca de senha pelo e-mail da conta. Devolve o código (uma vez, para ir no link do e-mail)
   * ou null se não houver conta com esse e-mail; quem chama responde igual nos dois casos, para não
   * revelar quais e-mails têm conta. No banco fica só o hash do código, que vale 1 hora.
   */
  requestPasswordReset(rawEmail: unknown): { token: string; email: string; username: string } | null {
    this.ensureResetTable();
    const email = typeof rawEmail === 'string' ? normalizeEmail(rawEmail) : '';
    if (emailProblem(email)) throw new GameError(400, 'Informe um e-mail válido.');
    const acc = this.db.prepare('SELECT id, username FROM accounts WHERE email = ?').get(email) as unknown as { id: string; username: string } | undefined;
    if (!acc) return null;
    // No máximo 3 pedidos por hora por conta.
    const recent = this.db.prepare('SELECT COUNT(*) AS n FROM password_resets WHERE account_id = ? AND created_at > ?').get(acc.id, this.now() - 3_600_000) as unknown as { n: number };
    if (recent.n >= 3) return null;
    const token = randomBytes(32).toString('base64url');
    this.db.prepare('INSERT INTO password_resets (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
      .run(hashToken(token), acc.id, this.now(), this.now() + 3_600_000);
    return { token, email, username: acc.username };
  }

  /** Troca a senha com o código do e-mail: vale uma vez, expira em 1 hora e desconecta todos os aparelhos. */
  async resetPassword(rawToken: unknown, rawPassword: unknown): Promise<void> {
    this.ensureResetTable();
    const token = typeof rawToken === 'string' ? rawToken : '';
    const pass = typeof rawPassword === 'string' ? rawPassword : '';
    const problem = passwordProblem(pass);
    if (problem) throw new GameError(400, problem);
    const row = token ? this.db.prepare('SELECT account_id, expires_at, used_at FROM password_resets WHERE token_hash = ?').get(hashToken(token)) as unknown as
      { account_id: string; expires_at: number; used_at: number | null } | undefined : undefined;
    if (!row || row.used_at || row.expires_at < this.now()) throw new GameError(400, 'Esse link de recuperação expirou ou já foi usado. Peça outro.');
    const passHash = await hashPassword(pass);
    transaction(this.db, () => {
      const used = this.db.prepare('UPDATE password_resets SET used_at = ? WHERE token_hash = ? AND used_at IS NULL').run(this.now(), hashToken(token));
      if (!used.changes) throw new GameError(400, 'Esse link de recuperação já foi usado.');
      this.db.prepare('UPDATE accounts SET pass_hash = ? WHERE id = ?').run(passHash, row.account_id);
      // Quem estava logado com a senha antiga sai de todos os aparelhos.
      this.db.prepare('DELETE FROM sessions WHERE account_id = ?').run(row.account_id);
    });
  }

  private ensureResetTable(): void {
    this.db.exec(`CREATE TABLE IF NOT EXISTS password_resets (
      token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER
    )`);
  }

  /** Entra com usuário ou e-mail e a senha. */
  async login(login: unknown, password: unknown): Promise<{ token: string; account: AccountInfo }> {
    const id = typeof login === 'string' ? login.trim() : '';
    const pass = typeof password === 'string' ? password : '';
    const row = (id.includes('@')
      ? this.db.prepare('SELECT id, pass_hash FROM accounts WHERE email = ?').get(normalizeEmail(id))
      : this.db.prepare('SELECT id, pass_hash FROM accounts WHERE username = ?').get(id)) as unknown as { id: string; pass_hash: string } | undefined;
    // Sem conta, confere uma senha qualquer mesmo assim: a resposta demora o mesmo e não revela quem existe.
    const ok = await verifyPassword(pass, row?.pass_hash ?? DUMMY_HASH);
    if (!row || !ok) throw new GameError(403, 'Usuário, e-mail ou senha incorretos.');
    return { token: this.openSession(row.id), account: this.account(row.id) };
  }

  /**
   * Ambiente local (LOCAL_LOGIN=1, ver apps/web/vite.config.ts): entra sem senha. Vale a conta usada
   * por último neste banco; num banco vazio nasce a conta fixa "local".
   */
  async localLogin(): Promise<{ token: string; account: AccountInfo }> {
    const row = (this.db.prepare('SELECT account_id AS id FROM sessions ORDER BY last_seen DESC, created_at DESC, rowid DESC LIMIT 1').get()
      ?? this.db.prepare('SELECT id FROM accounts ORDER BY created_at DESC, rowid DESC LIMIT 1').get()) as unknown as { id: string } | undefined;
    let id = row?.id;
    if (!id) {
      id = randomUUID();
      // Senha aleatória que ninguém conhece: a conta local só abre por aqui.
      const passHash = await hashPassword(randomBytes(24).toString('base64url'));
      this.db.prepare('INSERT INTO accounts (id, username, email, pass_hash, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, 'local', 'local@localhost.test', passHash, this.now());
    }
    return { token: this.openSession(id), account: this.account(id) };
  }

  logout(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }

  /**
   * Exclui a conta (LGPD): pede a senha de novo e apaga conta, personagens, sessões e tudo que é deles
   * (as tabelas apagam em cascata). Anúncios abertos no mercado são cancelados. Os registros de
   * pagamento (compras e extrato do saldo) ficam, porque a lei exige guardar.
   */
  async deleteAccount(accountId: string, password: unknown): Promise<void> {
    const row = this.db.prepare('SELECT pass_hash FROM accounts WHERE id = ?').get(accountId) as unknown as { pass_hash: string } | undefined;
    if (!row) throw new GameError(404, 'Conta não encontrada.');
    if (!(await verifyPassword(typeof password === 'string' ? password : '', row.pass_hash))) throw new GameError(403, 'Senha incorreta.');
    transaction(this.db, () => {
      try { this.db.prepare("UPDATE market_listings SET status = 'cancelled' WHERE seller = ? AND status = 'open'").run(accountId); } catch { /* mercado ainda não criado */ }
      this.db.prepare('DELETE FROM players WHERE account_id = ?').run(accountId);
      this.db.prepare('DELETE FROM sessions WHERE account_id = ?').run(accountId);
      this.db.prepare('DELETE FROM accounts WHERE id = ?').run(accountId);
    });
    this.onCityChange();
  }

  private openSession(accountId: string): string {
    const token = randomBytes(32).toString('base64url');
    this.db.prepare('INSERT INTO sessions (token_hash, account_id, created_at, last_seen) VALUES (?, ?, ?, ?)')
      .run(hashToken(token), accountId, this.now(), this.now());
    return token;
  }

  /** Conta dona do token, ou undefined. Sessões sem uso por 90 dias deixam de valer. */
  accountByToken(token: string): string | undefined {
    const hash = hashToken(token);
    const row = this.db.prepare('SELECT account_id, last_seen FROM sessions WHERE token_hash = ?').get(hash) as unknown as { account_id: string; last_seen: number } | undefined;
    if (!row) return undefined;
    if (this.now() - row.last_seen > SESSION_IDLE_MS) {
      this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
      return undefined;
    }
    if (this.now() - row.last_seen > 3_600_000) this.db.prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?').run(this.now(), hash);
    return row.account_id;
  }

  account(accountId: string): AccountInfo {
    const acc = this.db.prepare('SELECT username FROM accounts WHERE id = ?').get(accountId) as unknown as { username: string } | undefined;
    if (!acc) throw new GameError(401, 'Sessão inválida.');
    const rows = this.db.prepare('SELECT id, name, look, lot_id, created_at FROM players WHERE account_id = ? ORDER BY created_at')
      .all(accountId) as unknown as { id: string; name: string; look: string | null; lot_id: string; created_at: number }[];
    const characters = rows.map((r): CharacterSummary => ({
      id: r.id, name: r.name, look: r.look ? parseCharacterConfig(JSON.parse(r.look)) : null,
      address: formatAddress(this.lot(r.lot_id)), createdAt: r.created_at,
    }));
    return { username: acc.username, characters };
  }

  /** Confere que o personagem é da conta. Devolve o id, que passa a ser o "jogador" das outras regras. */
  characterOf(accountId: string, characterId: unknown): string {
    if (typeof characterId !== 'string' || !characterId) throw new GameError(400, 'Escolha um personagem.');
    if (!this.db.prepare('SELECT 1 FROM players WHERE id = ? AND account_id = ?').get(characterId, accountId)) {
      throw new GameError(404, 'Personagem não encontrado.');
    }
    return characterId;
  }

  // ------------------------------------------------------------------ personagens

  /** Personagem novo com casa num lote livre. Cada conta tem no máximo MAX_CHARACTERS. */
  createCharacter(accountId: string, rawLook: unknown): CharacterSummary {
    const look = parseCharacterConfig(rawLook);
    if (!look) throw new GameError(400, 'Visual do personagem inválido.');
    const id = randomUUID();
    transaction(this.db, () => {
      const { n } = this.db.prepare('SELECT COUNT(*) AS n FROM players WHERE account_id = ?').get(accountId) as unknown as { n: number };
      if (n >= MAX_CHARACTERS) throw new GameError(409, `Cada conta pode ter até ${MAX_CHARACTERS} personagens.`);
      const lot = this.claimLot();
      let code = newFriendCode();
      while (this.db.prepare('SELECT 1 FROM players WHERE friend_code = ?').get(code)) code = newFriendCode();
      // token_hash é da época das contas anônimas; personagens novos recebem um valor aleatório que nunca é usado.
      this.db.prepare(`INSERT INTO players (id, token_hash, name, friend_code, car, lot_id, location, created_at, account_id, look)
        VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`)
        .run(id, hashToken(randomBytes(32).toString('base64url')), cleanName(look.nome), code, STARTER_VEHICLE,
          lot, this.now(), accountId, JSON.stringify(look));
      if (n === 0) this.redeemInvite(accountId, id);
    });
    this.onCityChange();
    return this.account(accountId).characters.find((c) => c.id === id)!;
  }

  /** Troca o visual e o nome (tela de personalização). */
  updateCharacter(accountId: string, characterId: string, rawLook: unknown): void {
    const id = this.characterOf(accountId, characterId);
    const look = parseCharacterConfig(rawLook);
    if (!look) throw new GameError(400, 'Visual do personagem inválido.');
    this.db.prepare('UPDATE players SET look = ?, name = ? WHERE id = ?').run(JSON.stringify(look), cleanName(look.nome), id);
  }

  /** Apaga o personagem: a casa volta a ficar livre e as amizades e viagens dele somem. */
  deleteCharacter(accountId: string, characterId: string): void {
    const id = this.characterOf(accountId, characterId);
    this.db.prepare('DELETE FROM players WHERE id = ?').run(id);
    this.onCityChange();
  }

  /** Tudo o que o aparelho precisa para jogar com o personagem. */
  characterData(viewer: string): { look: CharacterConfig | null; progress: PlayerState; house: HouseState } {
    const row = this.db.prepare('SELECT look, progress FROM players WHERE id = ?').get(viewer) as unknown as { look: string | null; progress: string | null } | undefined;
    if (!row) throw new GameError(404, 'Personagem não encontrado.');
    const json = (s: string | null): unknown => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
    return { look: parseCharacterConfig(json(row.look)), progress: parsePlayerState(json(row.progress)), house: this.houseOf(viewer, viewer) };
  }

  /** Troca o veículo que o personagem usa na rua (a compra fica no progresso do jogador). */
  setVehicle(viewer: string, raw: unknown): void {
    if (!isVehicleIndex(raw)) throw new GameError(400, 'Veículo inválido.');
    this.db.prepare('UPDATE players SET car = ? WHERE id = ?').run(raw, viewer);
  }

  /**
   * Salva o progresso do aparelho. Dinheiro, XP, fama e ✦ só podem subir dentro do limite de ganho
   * por tempo (guard.ts); o excesso é cortado e fica registrado no log do servidor.
   */
  saveProgress(viewer: string, raw: unknown, allowLower = false): { dinheiro: number; especial: number; nivel: number; xp: number; fama: number } | null {
    const next = parsePlayerState(raw);
    let corrected = false;
    transaction(this.db, () => {
      const row = this.db.prepare('SELECT progress FROM players WHERE id = ?').get(viewer) as unknown as { progress: string | null } | undefined;
      if (row?.progress) {
        let prev: unknown = null;
        try { prev = JSON.parse(row.progress); } catch { prev = null; }
        if (prev) {
          const before = parsePlayerState(prev);
          // O nível nunca desce no jogo. Um envio com nível menor é um aparelho com o progresso
          // desatualizado ou vazio (ex.: salvou antes de terminar de carregar o personagem): recusado,
          // para não apagar o progresso de verdade. O aparelho recarrega o que está salvo (409).
          if (next.nivel < before.nivel && !allowLower) {
            console.warn('progresso recusado (nível menor)', viewer, before.nivel, '->', next.nivel);
            throw new GameError(409, 'Progresso desatualizado: recarregue o personagem.');
          }
          const cut = guardProgress(this.db, viewer, before, next, this.now());
          if (Object.keys(cut).length) { corrected = true; console.warn('progresso cortado', viewer, JSON.stringify(cut)); }
        }
      }
      this.db.prepare('UPDATE players SET progress = ? WHERE id = ?').run(JSON.stringify(next), viewer);
    });
    // Quando algo foi cortado, o aparelho recebe os valores certos para corrigir a tela.
    return corrected ? { dinheiro: next.dinheiro, especial: next.especial, nivel: next.nivel, xp: next.stats.xp, fama: next.stats.fama } : null;
  }

  /** Primeiro lote livre; sem lotes, gera uma quadra nova na borda do mapa. */
  private claimLot(): string {
    const taken = new Set((this.db.prepare('SELECT lot_id FROM players').all() as unknown as { lot_id: string }[]).map((r) => r.lot_id));
    let free = this.city.lots.find((l) => !taken.has(l.id));
    while (!free) {
      const next = this.expansions() + 1;
      this.db.prepare(`INSERT INTO meta (key, value) VALUES ('expansions', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(String(next));
      this.city = buildCity(next);
      free = this.city.lots.find((l) => !taken.has(l.id));
    }
    return free.id;
  }

  private player(id: string): PlayerRow {
    const p = this.db.prepare('SELECT * FROM players WHERE id = ?').get(id) as unknown as PlayerRow | undefined;
    if (!p) throw new GameError(404, 'Jogador não encontrado');
    return p;
  }

  private lot(id: string) {
    const lot = this.city.lots.find((l) => l.id === id);
    if (!lot) throw new GameError(500, 'Lote inexistente');
    return lot;
  }

  me(id: string): Me {
    const p = this.player(id);
    const lot = this.lot(p.lot_id);
    return { id: p.id, name: p.name, friendCode: p.friend_code, car: p.car, house: { lotId: lot.id, street: lot.street, number: lot.number } };
  }

  // ------------------------------------------------------------------ cidade e viagens

  private activeTrips(): TripRow[] {
    return this.db.prepare('SELECT * FROM trips WHERE start_at + duration_ms > ?').all(this.now()) as unknown as TripRow[];
  }

  /** Viagem como cada jogador a vê: a própria com destino e rótulo; as dos outros, só o carro e a rota. */
  tripFor(row: TripRow, viewer: string | null): Trip {
    const base: Trip = { id: row.id, car: row.car, route: JSON.parse(row.route), startAt: row.start_at, durationMs: row.duration_ms };
    if (row.player_id !== viewer) return base;
    return {
      ...base, mine: true, home: Boolean(row.home),
      destination: row.destination ? JSON.parse(row.destination) : undefined,
      label: row.label ? JSON.parse(row.label) : undefined,
    };
  }

  cityState(viewer: string | null): CityState {
    const rows = this.db.prepare('SELECT lot_id, house FROM players').all() as unknown as { lot_id: string; house: string | null }[];
    const houses = rows.map((r) => r.lot_id);
    const upgrades: CityState['upgrades'] = {};
    for (const r of rows) {
      const rooms = roomsOfSaved(r.house);
      if (rooms.length) upgrades[r.lot_id] = rooms;
    }
    return { expansions: this.city.expansions, houses, upgrades, trips: this.activeTrips().map((t) => this.tripFor(t, viewer)), serverTime: this.now() };
  }

  status(id: string): { me: Me; trip: Trip | null; location: Destination | null; serverTime: number } {
    const p = this.player(id);
    const row = this.db.prepare('SELECT * FROM trips WHERE player_id = ? AND start_at + duration_ms > ?').get(id, this.now()) as unknown as TripRow | undefined;
    return { me: this.me(id), trip: row ? this.tripFor(row, id) : null, location: p.location ? JSON.parse(p.location) : null, serverTime: this.now() };
  }

  /** Destino que o jogador pode visitar, com nome e endereço. Lança "indisponível" sem dizer por quê. */
  private describe(viewer: string, dest: unknown): { dest: Destination; name: string; address: string } {
    if (typeof dest !== 'object' || dest === null) throw new GameError(400, UNAVAILABLE);
    const d = dest as Record<string, unknown>;
    if (d.kind === 'place' && typeof d.id === 'string') {
      const place = this.city.places.find((p) => p.id === d.id);
      if (!place) throw new GameError(404, UNAVAILABLE);
      return { dest: { kind: 'place', id: place.id }, name: place.name, address: formatAddress(place) };
    }
    if (d.kind === 'house' && typeof d.lotId === 'string') {
      const owner = this.db.prepare('SELECT * FROM players WHERE lot_id = ?').get(d.lotId) as unknown as PlayerRow | undefined;
      if (!owner || owner.id === viewer || !this.areFriends(viewer, owner.id)) throw new GameError(404, UNAVAILABLE);
      const lot = this.lot(owner.lot_id);
      return { dest: { kind: 'house', lotId: lot.id }, name: `Casa de ${owner.name}`, address: formatAddress(lot) };
    }
    throw new GameError(400, UNAVAILABLE);
  }

  /** Busca por endereço: só devolve casas de amigos (e locais públicos). */
  resolve(viewer: string, query: unknown): { destination: Destination; name: string; address: string } {
    if (typeof query !== 'string' || query.length > 120) throw new GameError(400, UNAVAILABLE);
    const lot = findLotByAddress(this.city, query);
    if (lot) {
      const { dest, name, address } = this.describe(viewer, { kind: 'house', lotId: lot.id });
      return { destination: dest, name, address };
    }
    const place = findPlaceByAddress(this.city, query);
    if (place) return { destination: { kind: 'place', id: place.id }, name: place.name, address: formatAddress(place) };
    throw new GameError(404, UNAVAILABLE);
  }

  private anchorOf(viewer: PlayerRow, dest: Destination | null) {
    if (!dest) return lotAnchor(this.lot(viewer.lot_id));
    if (dest.kind === 'house') return lotAnchor(this.lot(dest.lotId));
    const place = this.city.places.find((p) => p.id === dest.id);
    return place ? placeAnchor(place) : lotAnchor(this.lot(viewer.lot_id));
  }

  /** Começa uma viagem. A amizade é validada de novo aqui, na confirmação. */
  startTrip(viewer: string, body: unknown): Trip {
    const p = this.player(viewer);
    if (this.db.prepare('SELECT 1 FROM trips WHERE player_id = ? AND start_at + duration_ms > ?').get(viewer, this.now())) {
      throw new GameError(409, 'Você já está a caminho.');
    }
    const b = (typeof body === 'object' && body ? body : {}) as Record<string, unknown>;
    const here: Destination | null = p.location ? JSON.parse(p.location) : null;
    let target: Destination | null;
    let label: { name: string; address: string } | null;
    if (b.home === true) {
      if (!here) throw new GameError(409, 'Você já está em casa.');
      const lot = this.lot(p.lot_id);
      target = null;
      label = { name: 'Sua casa', address: formatAddress(lot) };
    } else {
      const { dest, name, address } = this.describe(viewer, b.destination);
      if (here && JSON.stringify(here) === JSON.stringify(dest)) throw new GameError(409, 'Você já está aqui.');
      target = dest;
      label = { name, address };
    }
    const route = planRoute(this.city, this.anchorOf(p, here), this.anchorOf(p, target));
    const row: TripRow = {
      id: randomUUID(), player_id: viewer, car: p.car, route: JSON.stringify(route), start_at: this.now(),
      duration_ms: routeDurationMs(route, vehicleSpeed(p.car)), destination: target ? JSON.stringify(target) : null,
      label: JSON.stringify(label), home: target ? 0 : 1,
    };
    transaction(this.db, () => {
      this.db.prepare(`INSERT INTO trips (id, player_id, car, route, start_at, duration_ms, destination, label, home)
        VALUES (@id, @player_id, @car, @route, @start_at, @duration_ms, @destination, @label, @home)`).run({ ...row });
      this.db.prepare('UPDATE players SET location = ? WHERE id = ?').run(row.destination, viewer);
      // Viagens antigas não servem mais para nada.
      this.db.prepare('DELETE FROM trips WHERE start_at + duration_ms < ?').run(this.now() - 60_000);
    });
    this.onTrip(row);
    return this.tripFor(row, viewer);
  }

  // ------------------------------------------------------------------ casa

  /** Guarda a cópia da decoração enviada pelo aparelho, já validada. */
  saveHouse(viewer: string, raw: unknown): void {
    const before = (this.db.prepare('SELECT house FROM players WHERE id = ?').get(viewer) as unknown as { house: string | null } | undefined)?.house ?? null;
    const house = parseHouse(raw);
    this.db.prepare('UPDATE players SET house = ? WHERE id = ?').run(JSON.stringify(house), viewer);
    // Cômodo novo muda a casa vista da rua: quem está na cidade vê na hora.
    if (roomsOfSaved(before).join() !== house.rooms.filter((id) => id !== 'quarto').join()) this.onCityChange();
  }

  /** Decoração de uma casa: a própria ou a de um amigo. O baú é só do dono. */
  houseOf(viewer: string, ownerId: string): HouseState {
    if (ownerId !== viewer && !this.areFriends(viewer, ownerId)) throw new GameError(404, UNAVAILABLE);
    const row = this.db.prepare('SELECT house FROM players WHERE id = ?').get(ownerId) as unknown as { house: string | null } | undefined;
    if (!row) throw new GameError(404, UNAVAILABLE);
    let house = initialHouse();
    try { if (row.house) house = parseHouse(JSON.parse(row.house)); } catch { /* cópia inválida: mostra a casa inicial */ }
    return ownerId === viewer ? house : { ...house, chest: [] };
  }

  /**
   * Visita: a casa de quem mora no lote, vista por dentro. Só para amigos (a mesma regra da viagem),
   * com o nome e o instrumento do dono e os acabamentos que ele comprou.
   */
  visit(viewer: string, lotId: unknown): FriendVisit {
    if (typeof lotId !== 'string') throw new GameError(404, UNAVAILABLE);
    const owner = this.db.prepare('SELECT id, name, lot_id, look, progress FROM players WHERE lot_id = ?').get(lotId) as unknown as
      { id: string; name: string; lot_id: string; look: string | null; progress: string | null } | undefined;
    if (!owner || owner.id === viewer || !this.areFriends(viewer, owner.id)) throw new GameError(404, UNAVAILABLE);
    const json = (s: string | null): unknown => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
    const progress = parsePlayerState(json(owner.progress));
    return {
      playerId: owner.id, name: owner.name, lotId: owner.lot_id, address: formatAddress(this.lot(owner.lot_id)),
      instrument: parseCharacterConfig(json(owner.look))?.instrumento ?? DEFAULT_INSTRUMENT,
      equipped: progress.career.equipped,
      house: this.houseOf(viewer, owner.id),
      // Os bichos do dono passeiam pela casa também para quem visita.
      pets: progress.pets,
    };
  }

  /**
   * Quem pode estar dentro da casa do lote (o dono ou um amigo dele) e como aparece para os outros:
   * nome, visual e jaqueta equipada. Lança se o lote não tem dono ou se não são amigos.
   */
  housePresence(player: string, lotId: unknown): { name: string; look: unknown; outer: string | null } {
    if (typeof lotId !== 'string' || lotId.length > 40) throw new GameError(404, UNAVAILABLE);
    const owner = this.db.prepare('SELECT id FROM players WHERE lot_id = ?').get(lotId) as unknown as { id: string } | undefined;
    if (!owner || (owner.id !== player && !this.areFriends(player, owner.id))) throw new GameError(404, UNAVAILABLE);
    const me = this.db.prepare('SELECT name, look, progress FROM players WHERE id = ?').get(player) as unknown as
      { name: string; look: string | null; progress: string | null } | undefined;
    if (!me) throw new GameError(404, UNAVAILABLE);
    const json = (s: string | null): unknown => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
    return { name: me.name, look: parseCharacterConfig(json(me.look)), outer: parsePlayerState(json(me.progress)).career.equipped.outer ?? null };
  }

  // ------------------------------------------------------------------ amizades

  areFriends(x: string, y: string): boolean {
    const [a, b] = pair(x, y);
    return Boolean(this.db.prepare(`SELECT 1 FROM friendships WHERE a = ? AND b = ? AND status = 'accepted'`).get(a, b));
  }

  // ---------------------------------------------------------------- convites

  /** Prêmio de quem convida e de quem foi convidado (chega pela caixa de entrada). */
  static readonly INVITE_BONUS = { dinheiro: 500, xp: 100 } as const;
  /** Quantos convites rendem prêmio para a mesma pessoa. */
  static readonly INVITE_LIMIT = 10;
  /** Paga um prêmio no progresso (ligado aos créditos dos shows em index.ts). */
  onReward: (player: string, delta: { dinheiro?: number; xp?: number }, message: string) => void = () => {};

  private ensureInvites(): void {
    const cols = this.db.prepare('PRAGMA table_info(accounts)').all() as unknown as { name: string }[];
    if (!cols.some((c) => c.name === 'invite_code')) this.db.exec('ALTER TABLE accounts ADD COLUMN invite_code TEXT');
    this.db.exec(`CREATE TABLE IF NOT EXISTS invites (
      invited_account TEXT PRIMARY KEY, inviter TEXT NOT NULL, invited_player TEXT NOT NULL, created_at INTEGER NOT NULL
    )`);
  }

  /** Cadastro feito por um link de convite: guarda o código de amigo de quem convidou. */
  private rememberInvite(accountId: string, raw: unknown): void {
    const code = typeof raw === 'string' ? raw.trim().toUpperCase().slice(0, 16) : '';
    if (!code) return;
    this.ensureInvites();
    if (!this.db.prepare('SELECT 1 FROM players WHERE friend_code = ?').get(code)) return;
    this.db.prepare('UPDATE accounts SET invite_code = ? WHERE id = ?').run(code, accountId);
  }

  /** Primeiro personagem de uma conta convidada: vira amigo de quem convidou e os dois ganham o prêmio. */
  private redeemInvite(accountId: string, playerId: string): void {
    this.ensureInvites();
    const acc = this.db.prepare('SELECT invite_code FROM accounts WHERE id = ?').get(accountId) as unknown as { invite_code: string | null } | undefined;
    if (!acc?.invite_code) return;
    if (this.db.prepare('SELECT 1 FROM invites WHERE invited_account = ?').get(accountId)) return;
    const inviter = this.db.prepare('SELECT id, name, account_id FROM players WHERE friend_code = ?').get(acc.invite_code) as unknown as { id: string; name: string; account_id: string | null } | undefined;
    if (!inviter || inviter.account_id === accountId) return;
    const used = this.db.prepare('SELECT COUNT(*) AS n FROM invites WHERE inviter = ?').get(inviter.id) as unknown as { n: number };
    this.db.prepare('INSERT INTO invites (invited_account, inviter, invited_player, created_at) VALUES (?, ?, ?, ?)').run(accountId, inviter.id, playerId, this.now());
    const [a, b] = pair(playerId, inviter.id);
    this.db.prepare(`INSERT INTO friendships (a, b, requested_by, status) VALUES (?, ?, ?, 'accepted')
      ON CONFLICT(a, b) DO UPDATE SET status = 'accepted'`).run(a, b, inviter.id);
    const name = (this.db.prepare('SELECT name FROM players WHERE id = ?').get(playerId) as unknown as { name: string }).name;
    const { dinheiro, xp } = Game.INVITE_BONUS;
    this.onReward(playerId, { dinheiro, xp }, `Convite de ${inviter.name}: vocês agora são amigos! +$ ${dinheiro} e +${xp} XP.`);
    if (used.n < Game.INVITE_LIMIT) this.onReward(inviter.id, { dinheiro, xp }, `${name} entrou no RockVita pelo seu convite! +$ ${dinheiro} e +${xp} XP.`);
  }

  // ---------------------------------------------------------------- amigos

  /** Amigos (aceitos) do personagem: id e nome. */
  friendIds(viewer: string): { id: string; name: string }[] {
    return this.friends(viewer).houses.map((h) => ({ id: h.playerId, name: h.name }));
  }

  friends(viewer: string): { houses: FriendHouse[]; incoming: FriendRequest[]; outgoing: FriendRequest[] } {
    const rows = this.db.prepare(`SELECT f.status, f.requested_by, p.id, p.name, p.lot_id FROM friendships f
      JOIN players p ON p.id = CASE WHEN f.a = ? THEN f.b ELSE f.a END
      WHERE f.a = ? OR f.b = ? ORDER BY p.name`).all(viewer, viewer, viewer) as
      { status: string; requested_by: string; id: string; name: string; lot_id: string }[];
    const houses: FriendHouse[] = [];
    const incoming: FriendRequest[] = [];
    const outgoing: FriendRequest[] = [];
    for (const r of rows) {
      if (r.status === 'accepted') {
        const lot = this.lot(r.lot_id);
        houses.push({ playerId: r.id, name: r.name, lotId: lot.id, street: lot.street, number: lot.number });
      } else (r.requested_by === viewer ? outgoing : incoming).push({ playerId: r.id, name: r.name });
    }
    return { houses, incoming, outgoing };
  }

  /** Pedido de amizade por código. Se o outro já tinha pedido, a amizade é confirmada. */
  requestFriend(viewer: string, code: unknown): 'pending' | 'accepted' {
    const clean = typeof code === 'string' ? code.trim().toUpperCase() : '';
    const other = this.db.prepare('SELECT id FROM players WHERE friend_code = ?').get(clean) as unknown as { id: string } | undefined;
    if (!other) throw new GameError(404, 'Código de amigo não encontrado.');
    if (other.id === viewer) throw new GameError(400, 'Esse é o seu próprio código.');
    const [a, b] = pair(viewer, other.id);
    const existing = this.db.prepare('SELECT * FROM friendships WHERE a = ? AND b = ?').get(a, b) as unknown as { status: string; requested_by: string } | undefined;
    if (existing?.status === 'accepted') return 'accepted';
    if (existing && existing.requested_by !== viewer) {
      this.db.prepare(`UPDATE friendships SET status = 'accepted' WHERE a = ? AND b = ?`).run(a, b);
      return 'accepted';
    }
    this.db.prepare(`INSERT OR IGNORE INTO friendships (a, b, requested_by, status) VALUES (?, ?, ?, 'pending')`).run(a, b, viewer);
    return 'pending';
  }

  acceptFriend(viewer: string, otherId: string): void {
    const [a, b] = pair(viewer, otherId);
    const res = this.db.prepare(`UPDATE friendships SET status = 'accepted' WHERE a = ? AND b = ? AND status = 'pending' AND requested_by != ?`).run(a, b, viewer);
    if (!res.changes) throw new GameError(404, 'Pedido de amizade não encontrado.');
  }

  removeFriend(viewer: string, otherId: string): void {
    const [a, b] = pair(viewer, otherId);
    this.db.prepare('DELETE FROM friendships WHERE a = ? AND b = ?').run(a, b);
  }
}
