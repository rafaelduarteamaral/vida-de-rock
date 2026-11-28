// Regras do servidor: contas anônimas, casas e endereços, amizades e viagens.
import { transaction, type Db } from './db';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  buildCity, findLotByAddress, initialHouse, parseHouse, findPlaceByAddress, formatAddress, lotAnchor, placeAnchor, planRoute, routeDurationMs,
  CAR_COUNT, NAME_MAX_LENGTH,
  type City, type CityState, type Destination, type FriendHouse, type FriendRequest, type HouseState, type Me, type Trip,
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

export class Game {
  private city: City;

  constructor(private db: Db, private now: () => number = Date.now) {
    this.city = buildCity(this.expansions());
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

  /** Entra com o token salvo no aparelho ou cria uma conta nova com casa num lote livre. */
  session(token: unknown, name: unknown): { token: string; me: Me } {
    if (typeof token === 'string' && token) {
      const player = this.playerByToken(token);
      if (player) {
        if (typeof name === 'string' && name.trim()) this.db.prepare('UPDATE players SET name = ? WHERE id = ?').run(cleanName(name), player.id);
        return { token, me: this.me(player.id) };
      }
    }
    const fresh = randomBytes(32).toString('base64url');
    const id = randomUUID();
    transaction(this.db, () => {
      const lot = this.claimLot();
      let code = newFriendCode();
      while (this.db.prepare('SELECT 1 FROM players WHERE friend_code = ?').get(code)) code = newFriendCode();
      this.db.prepare(`INSERT INTO players (id, token_hash, name, friend_code, car, lot_id, location, created_at)
        VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`)
        .run(id, hashToken(fresh), cleanName(name), code, Math.floor(Math.random() * CAR_COUNT), lot, this.now());
    });
    this.onCityChange();
    return { token: fresh, me: this.me(id) };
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

  playerByToken(token: string): PlayerRow | undefined {
    return this.db.prepare('SELECT * FROM players WHERE token_hash = ?').get(hashToken(token)) as unknown as PlayerRow | undefined;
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
    const houses = (this.db.prepare('SELECT lot_id FROM players').all() as unknown as { lot_id: string }[]).map((r) => r.lot_id);
    return { expansions: this.city.expansions, houses, trips: this.activeTrips().map((t) => this.tripFor(t, viewer)), serverTime: this.now() };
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
      duration_ms: routeDurationMs(route), destination: target ? JSON.stringify(target) : null,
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
    this.db.prepare('UPDATE players SET house = ? WHERE id = ?').run(JSON.stringify(parseHouse(raw)), viewer);
  }

  /** Decoração de uma casa: a própria ou a de um amigo. O baú é só do dono. */
  houseOf(viewer: string, ownerId: string): HouseState {
    if (ownerId !== viewer && !this.areFriends(viewer, ownerId)) throw new GameError(404, UNAVAILABLE);
    const row = this.db.prepare('SELECT house FROM players WHERE id = ?').get(ownerId) as unknown as { house: string | null } | undefined;
    if (!row) throw new GameError(404, UNAVAILABLE);
    let house = initialHouse();
    try { if (row.house) house = parseHouse(JSON.parse(row.house)); } catch { /* cópia inválida: mostra a casa inicial */ }
    return ownerId === viewer ? house : { placed: house.placed, chest: [] };
  }

  // ------------------------------------------------------------------ amizades

  areFriends(x: string, y: string): boolean {
    const [a, b] = pair(x, y);
    return Boolean(this.db.prepare(`SELECT 1 FROM friendships WHERE a = ? AND b = ? AND status = 'accepted'`).get(a, b));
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
