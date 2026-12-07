// Servidor do Vida Musical: contas anônimas, casas, amizades e viagens pela cidade em tempo real.
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import websocket from '@fastify/websocket';
import type { WebSocket } from 'ws';
import { fileURLToPath } from 'node:url';
import { openDb } from './db';
import { Game, GameError } from './game';
import { Premium } from './premium';
import { Market } from './market';
import { configuredMailer } from './mail';
import { Shows } from './shows';
import { Singles } from './singles';
import { Chat, type ChatMessage } from './chat';
import { Moderation } from './moderation';
import { Bands } from './bands';
import { Charts } from './charts';
import { Vip } from './vip';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '127.0.0.1';
const DB_FILE = process.env.DB_FILE ?? fileURLToPath(new URL('../data/vida-musical.db', import.meta.url));

const db = openDb(DB_FILE);
const game = new Game(db);
const market = new Market(db);
const premium = new Premium(db, process.env.STRIPE_SECRET_KEY ?? '', market);
const shows = new Shows(db);
const singles = new Singles(db);
const chat = new Chat();
const moderation = new Moderation(db, process.env.ADMIN_USERNAMES ?? '');
game.onReward = (player, delta, message) => shows.gift(player, delta, message);
const bands = new Bands(db, (a, b) => game.areFriends(a, b));
bands.reward = (player, delta, message) => shows.gift(player, delta, message);
shows.bandOf = (player) => {
  const id = bands.bandIdOf(player);
  return id ? { id, name: bands.nameOf(id), members: bands.members(id).map((m) => ({ id: m.id, name: m.name, instrument: m.instrument })) } : null;
};
const charts = new Charts(db, (player) => { const id = bands.bandIdOf(player); return id ? { id, name: bands.nameOf(id) } : null; }, (a, b) => game.areFriends(a, b));
charts.reward = (player, delta, message) => shows.gift(player, delta, message);
// VIP: assinatura mensal; o personagem joga sozinho com o navegador fechado.
const vip = new Vip(db, process.env.STRIPE_SECRET_KEY ?? '', (player, delta, message) => shows.gift(player, delta, message));
// Log em "warn": o token do WebSocket vai na URL e os logs de requisição (nível info) a registrariam.
const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'warn' }, trustProxy: true, bodyLimit: 16_384 });
await app.register(websocket);

/** Limite simples de contas novas por IP, para ninguém ocupar todos os lotes. */
const signups = new Map<string, number[]>();
function allowSignup(ip: string): boolean {
  const now = Date.now();
  const recent = (signups.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= Number(process.env.SIGNUPS_PER_HOUR ?? 30)) return false;
  recent.push(now);
  signups.set(ip, recent);
  return true;
}

/** Erros de senha por IP: depois de 10 em 15 minutos, o login fica bloqueado por um tempo. */
const loginFailures = new Map<string, number[]>();
function loginBlocked(ip: string): boolean {
  const now = Date.now();
  const recent = (loginFailures.get(ip) ?? []).filter((t) => now - t < 15 * 60_000);
  if (recent.length) loginFailures.set(ip, recent); else loginFailures.delete(ip);
  return recent.length >= 10;
}
const loginFailed = (ip: string): void => { loginFailures.set(ip, [...(loginFailures.get(ip) ?? []), Date.now()]); };

const bearer = (req: FastifyRequest): string => {
  const auth = req.headers.authorization ?? '';
  return auth.startsWith('Bearer ') ? auth.slice(7) : '';
};

/** Contas que usaram o jogo há pouco (qualquer pedido com sessão): base do contador de jogadores online. */
const ONLINE_MS = 90_000;
const lastSeen = new Map<string, number>();
function onlineCount(): number {
  const now = Date.now();
  for (const [id, at] of lastSeen) if (now - at > ONLINE_MS) lastSeen.delete(id);
  return lastSeen.size;
}

/** Conta do token enviado. */
function accountOf(req: FastifyRequest): string {
  const token = bearer(req);
  const account = token ? game.accountByToken(token) : undefined;
  if (!account) throw new GameError(401, 'Sessão inválida.');
  lastSeen.set(account, Date.now());
  vip.touch(account);
  return account;
}

/** Personagem em jogo (cabeçalho x-personagem), conferindo que é da conta. */
function viewer(req: FastifyRequest): string {
  const id = game.characterOf(accountOf(req), req.headers['x-personagem']);
  playerSeen.set(id, Date.now());
  return id;
}
/** Personagens com o jogo aberto há pouco (para avisar os amigos). */
const playerSeen = new Map<string, number>();
const playerOnline = (id: string): boolean => Date.now() - (playerSeen.get(id) ?? 0) < ONLINE_MS;
bands.online = playerOnline;

app.setErrorHandler((err, _req, reply: FastifyReply) => {
  if (err instanceof GameError) return reply.status(err.status).send({ error: err.message });
  app.log.error(err);
  return reply.status(500).send({ error: 'Erro no servidor.' });
});

type Body = Record<string, unknown> | null;
const body = (req: FastifyRequest): Record<string, unknown> => (req.body as Body) ?? {};

app.post('/api/register', async (req) => {
  if (!allowSignup(req.ip)) throw new GameError(429, 'Muitas contas novas daqui. Tente mais tarde.');
  return game.register(body(req));
});
app.post('/api/login', async (req) => {
  if (loginBlocked(req.ip)) throw new GameError(429, 'Muitas tentativas. Espere alguns minutos e tente de novo.');
  const b = body(req);
  try {
    return await game.login(b.login ?? b.username, b.password);
  } catch (err) {
    if (err instanceof GameError && err.status === 403) loginFailed(req.ip);
    throw err;
  }
});
// Só no computador de quem desenvolve: o Vite sobe este servidor com LOCAL_LOGIN=1 e o jogo entra direto.
if (process.env.LOCAL_LOGIN === '1') app.post('/api/local-login', async () => game.localLogin());
// Recuperação de senha por e-mail. A resposta é sempre a mesma (não revela quais e-mails têm conta).
const mailer = configuredMailer();
const resetRequests = new Map<string, number[]>();
app.post('/api/password/forgot', async (req) => {
  if (!mailer.enabled) throw new GameError(503, 'A recuperação de senha por e-mail ainda não está disponível. Fale com o suporte.');
  const now = Date.now();
  const recent = (resetRequests.get(req.ip) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= 10) throw new GameError(429, 'Muitos pedidos. Tente mais tarde.');
  resetRequests.set(req.ip, [...recent, now]);
  const r = game.requestPasswordReset(body(req).email);
  if (r) {
    const base = (process.env.PUBLIC_URL || `${req.protocol}://${req.host}`).replace(/\/+$/, '');
    const link = `${base}/?redefinir=${encodeURIComponent(r.token)}`;
    await mailer.send(r.email, 'RockVita · Recuperar senha',
      `<p>Oi, ${r.username}!</p><p>Recebemos um pedido para trocar a senha da sua conta no RockVita.</p><p><a href="${link}">Clique aqui para criar uma senha nova</a> (vale por 1 hora).</p><p>Se não foi você, ignore este e-mail: sua senha continua a mesma.</p>`,
      `Oi, ${r.username}! Para criar uma senha nova no RockVita, abra: ${link} (vale por 1 hora). Se não foi você, ignore este e-mail.`);
  }
  return { ok: true };
});
app.post('/api/password/reset', async (req) => { await game.resetPassword(body(req).token, body(req).password); return { ok: true }; });
app.post('/api/logout', async (req) => { const token = bearer(req); if (token) game.logout(token); return { ok: true }; });
app.get('/api/account', async (req) => game.account(accountOf(req)));
// Excluir a conta de vez (pede a senha de novo).
app.post('/api/account/delete', async (req) => {
  const account = accountOf(req);
  const ids = game.account(account).characters.map((c) => c.id);
  await game.deleteAccount(account, body(req).password);
  chat.forget(ids);
  return { ok: true };
});

// Chat ao vivo da cidade e dos shows. `self` marca as mensagens do próprio personagem.
const forViewer = (m: ChatMessage, viewerId: string) => ({ id: m.id, channel: m.channel, name: m.name, text: m.text, at: m.at, ...(m.from === viewerId ? { self: true } : {}) });
app.get<{ Querystring: { channel?: string } }>('/api/chat', async (req) => {
  const me = viewer(req);
  const blocked = moderation.blockedBy(me);
  return chat.list(req.query.channel).filter((m) => !blocked.has(m.from)).map((m) => forViewer(m, me));
});
app.post('/api/chat', async (req) => {
  const me = viewer(req);
  moderation.assertCanTalk(me);
  const msg = chat.send({ id: me, name: game.me(me).name }, body(req).channel, body(req).text);
  for (const [socket, id] of sockets) {
    // Quem silenciou o autor não recebe a mensagem.
    if (id !== me && moderation.blockedBy(id).has(me)) continue;
    socket.send(JSON.stringify({ type: 'chat', message: forViewer(msg, id) }));
  }
  return forViewer(msg, me);
});
// Moderação: silenciar o autor de uma mensagem (só para mim) e denunciar.
const chatAuthor = (id: string): ChatMessage => {
  const m = chat.find(id);
  if (!m) throw new GameError(404, 'Essa mensagem não está mais no chat.');
  return m;
};
app.post<{ Params: { id: string } }>('/api/chat/:id/block', async (req) => { moderation.block(viewer(req), chatAuthor(req.params.id).from); return { ok: true }; });
app.post<{ Params: { id: string } }>('/api/chat/:id/report', async (req) => {
  const m = chatAuthor(req.params.id);
  const r = moderation.report(viewer(req), m, body(req).reason);
  if (r.muted) chat.forget([m.from]);
  return { ok: true };
});
app.get<{ Params: { id: string } }>('/api/chat/:id/profile', async (req) => charts.profile(viewer(req), chatAuthor(req.params.id).from));
app.get('/api/chat/blocked', async (req) => moderation.blockedList(viewer(req)));
app.delete<{ Params: { id: string } }>('/api/chat/blocked/:id', async (req) => { moderation.unblock(viewer(req), req.params.id); return { ok: true }; });
app.get('/api/mod/me', async (req) => ({ admin: moderation.isAdmin(accountOf(req)) }));
app.get('/api/mod/reports', async (req) => {
  if (!moderation.isAdmin(accountOf(req))) throw new GameError(403, 'Só a moderação pode ver isso.');
  return moderation.queue();
});
app.post('/api/mod/action', async (req) => {
  const target = String(body(req).target ?? '');
  const r = moderation.act(accountOf(req), target, body(req).action);
  if (r.silenced) chat.forget([target]);
  return { ok: true };
});
app.post('/api/characters', async (req) => game.createCharacter(accountOf(req), body(req).look));
app.put<{ Params: { id: string } }>('/api/characters/:id', async (req) => { game.updateCharacter(accountOf(req), req.params.id, body(req).look); return { ok: true }; });
app.delete<{ Params: { id: string } }>('/api/characters/:id', async (req) => { game.deleteCharacter(accountOf(req), req.params.id); return { ok: true }; });
app.get('/api/character', async (req) => game.characterData(viewer(req)));
app.put('/api/progress', async (req) => {
  // "Resetar partida" da prévia local é o único envio que pode baixar o nível (só com LOCAL_LOGIN).
  const reset = process.env.LOCAL_LOGIN === '1' && body(req).reset === true;
  const corrected = game.saveProgress(viewer(req), body(req).progress, reset);
  return corrected ? { ok: true, corrected } : { ok: true };
});
app.put('/api/vehicle', async (req) => { game.setVehicle(viewer(req), body(req).car); return { ok: true }; });
app.get('/api/me', async (req) => game.status(viewer(req)));
app.get('/api/city', async (req) => game.cityState(viewer(req)));
app.post('/api/resolve', async (req) => game.resolve(viewer(req), (req.body as { query?: unknown } | null)?.query));
app.post('/api/trips', async (req) => game.startTrip(viewer(req), req.body));
app.get('/api/friends', async (req) => game.friends(viewer(req)));
app.post('/api/friends', async (req) => ({ status: game.requestFriend(viewer(req), (req.body as { code?: unknown } | null)?.code) }));
app.post<{ Params: { id: string } }>('/api/friends/:id/accept', async (req) => { game.acceptFriend(viewer(req), req.params.id); return { ok: true }; });
app.delete<{ Params: { id: string } }>('/api/friends/:id', async (req) => { game.removeFriend(viewer(req), req.params.id); return { ok: true }; });
app.put('/api/house', async (req) => { game.saveHouse(viewer(req), (req.body as { house?: unknown } | null)?.house); return { ok: true }; });
app.get<{ Params: { id: string } }>('/api/house/:id', async (req) => ({ house: game.houseOf(viewer(req), req.params.id) }));
app.get<{ Params: { lotId: string } }>('/api/visit/:lotId', async (req) => game.visit(viewer(req), req.params.lotId));
app.get('/api/premium', async () => premium.info());
app.post('/api/premium/checkout', async (req) => premium.checkout(viewer(req), body(req).pack, `${req.protocol}://${req.host}`));
app.post('/api/premium/claim', async (req) => premium.claim(viewer(req)));
// Shows públicos entre jogadores (computador do quarto) e a caixa de entrada de créditos.
app.get('/api/shows', async (req) => shows.list(viewer(req)));
app.post('/api/shows', async (req) => shows.create(viewer(req), req.body));
app.delete<{ Params: { id: string } }>('/api/shows/:id', async (req) => { shows.cancel(viewer(req), req.params.id); return { ok: true }; });
app.post<{ Params: { id: string } }>('/api/shows/:id/tickets', async (req) => shows.buy(viewer(req), req.params.id, body(req).kind));
app.post<{ Params: { id: string } }>('/api/shows/:id/boost', async (req) => shows.boost(viewer(req), req.params.id));
app.post<{ Params: { id: string } }>('/api/shows/:id/attend', async (req) => shows.attend(viewer(req), req.params.id));
app.post<{ Params: { id: string } }>('/api/shows/:id/cheer', async (req) => shows.cheer(viewer(req), req.params.id));
app.post<{ Params: { id: string } }>('/api/shows/:id/perform', async (req) => {
  const r = shows.perform(viewer(req), req.params.id);
  // Subir ao palco tem uma chance pequena de render um item raro para o mercado.
  let drop = null;
  try { drop = market.showDrop(viewer(req)); } catch { drop = null; }
  return { ...r, drop };
});
// Singles publicados e ranking da cidade (laptop → Músicas).
app.get('/api/singles', async (req) => singles.list(viewer(req)));
app.post('/api/singles', async (req) => singles.publish(viewer(req), body(req).songId));
app.delete<{ Params: { id: string } }>('/api/singles/:id', async (req) => { singles.unpublish(viewer(req), req.params.id); return { ok: true }; });
app.post<{ Params: { id: string } }>('/api/singles/:id/play', async (req) => singles.play(viewer(req), req.params.id));
// Mercado da comunidade (itens raros e Saldo RockVita).
app.get('/api/market', async () => market.catalog());
app.get('/api/market/me', async (req) => market.me(viewer(req)));
app.get<{ Params: { def: string } }>('/api/market/items/:def', async (req) => market.item(viewer(req), req.params.def));
app.post('/api/market/listings', async (req) => market.list(viewer(req), body(req).itemId, body(req).priceCents));
app.delete<{ Params: { id: string } }>('/api/market/listings/:id', async (req) => { market.cancel(viewer(req), req.params.id); return { ok: true }; });
app.post<{ Params: { id: string } }>('/api/market/listings/:id/buy', async (req) => market.buy(viewer(req), req.params.id));
app.post('/api/market/drop', async (req) => ({ item: market.claimDrop(viewer(req)) }));
app.post('/api/earnings/claim', async (req) => {
  const player = viewer(req);
  // VIP: o que o personagem fez com o jogo fechado entra na caixa antes da entrega.
  await vip.settleFor(player);
  return shows.claim(player);
});
// Assinatura VIP (vale para a conta toda).
app.get('/api/vip', async (req) => vip.status(accountOf(req)));
app.post('/api/vip/checkout', async (req) => vip.checkout(accountOf(req), `${req.protocol}://${req.host}`));
app.post('/api/vip/refresh', async (req) => vip.refresh(accountOf(req), true));
app.post('/api/vip/portal', async (req) => vip.portal(accountOf(req), `${req.protocol}://${req.host}`));
// Bandas com amigos.
app.get('/api/band', async (req) => bands.mine(viewer(req)));
app.post('/api/band', async (req) => bands.create(viewer(req), body(req).name));
app.post('/api/band/invite', async (req) => { bands.invite(viewer(req), body(req).friendId); return { ok: true }; });
app.post<{ Params: { id: string } }>('/api/band/:id/accept', async (req) => bands.accept(viewer(req), req.params.id));
app.post<{ Params: { id: string } }>('/api/band/:id/decline', async (req) => { bands.decline(viewer(req), req.params.id); return { ok: true }; });
app.post('/api/band/leave', async (req) => { bands.leave(viewer(req)); return { ok: true }; });
app.post('/api/band/kick', async (req) => { bands.kick(viewer(req), body(req).id); return { ok: true }; });
app.post('/api/band/rehearse', async (req) => bands.rehearse(viewer(req)));
// Paradas da semana, festival e perfil público.
app.get('/api/charts', async (req) => { viewer(req); return { ...charts.weekly(), festival: charts.festival() }; });
app.get<{ Params: { id: string } }>('/api/profile/:id', async (req) => charts.profile(viewer(req), req.params.id === 'me' ? viewer(req) : req.params.id));
app.get('/api/health', async () => ({ ok: true }));
// Contador de jogadores online (contas de verdade com o jogo aberto). Chamar já conta quem chamou.
app.get('/api/online', async (req) => {
  accountOf(req);
  // Com um personagem em jogo: quais amigos estão online e quais estão fazendo show agora.
  let me: string | null = null;
  try { if (req.headers['x-personagem']) me = viewer(req); } catch { me = null; }
  if (!me) return { online: onlineCount() };
  const friends = game.friendIds(me);
  const on = friends.filter((f) => playerOnline(f.id));
  const names = new Map(friends.map((f) => [f.id, f.name]));
  const live = shows.liveBy(friends.map((f) => f.id)).map((s) => ({ id: s.id, title: s.title, performer: names.get(s.performerId) ?? 'Amigo' }));
  return { online: onlineCount(), friends: on, live };
});

// Tempo real: cada cliente recebe as viagens que começam e as mudanças da cidade.
const sockets = new Map<WebSocket, string>();
app.get('/ws', { websocket: true }, (socket, req) => {
  const params = new URL(req.url, 'http://x').searchParams;
  const account = game.accountByToken(params.get('token') ?? '');
  let player: string;
  try {
    if (!account) throw new GameError(401, 'Sessão inválida.');
    player = game.characterOf(account, params.get('personagem'));
  } catch {
    socket.close(4001, 'Sessão inválida');
    return;
  }
  sockets.set(socket, player);
  socket.send(JSON.stringify({ type: 'city', city: game.cityState(player) }));
  socket.on('message', (raw: Buffer) => { if (raw.length <= 512) onHouseMessage(socket, player, raw); });
  socket.on('close', () => { leaveHouse(socket); lastAct.delete(socket); sockets.delete(socket); });
});

// ------------------------------------------------------------------ quem está em cada casa
// Dentro de uma casa (o dono no quarto dele, amigos de visita) cada um manda onde está andando e o
// servidor repassa para quem está na mesma casa, para todo mundo se ver. O nome e o visual saem do
// servidor, não do aparelho.
interface Inside { player: string; lotId: string; name: string; look: unknown; outer: string | null; x: number; dir: number; walk: boolean; at: number }
const inside = new Map<WebSocket, Inside>();
const mate = (p: Inside): object => ({ id: p.player, name: p.name, look: p.look, outer: p.outer, x: p.x, dir: p.dir, walk: p.walk });
const toHouse = (lotId: string, except: WebSocket, msg: object): void => {
  const text = JSON.stringify(msg);
  for (const [s, p] of inside) if (s !== except && p.lotId === lotId) s.send(text);
};
function leaveHouse(socket: WebSocket): void {
  const was = inside.get(socket);
  if (!was) return;
  inside.delete(socket);
  // Outra aba do mesmo personagem ainda na casa: ele continua lá.
  if (![...inside.values()].some((p) => p.player === was.player && p.lotId === was.lotId)) toHouse(was.lotId, socket, { type: 'housemate-left', id: was.player });
}
/** Gestos entre jogadores na mesma casa (acenar, abraçar...): o servidor só repassa, para todos verem. */
const HOUSE_ACTS = new Set(['acenar', 'abracar', 'tocaaqui', 'dancar']);
const lastAct = new Map<WebSocket, number>();
function onHouseMessage(socket: WebSocket, player: string, raw: Buffer): void {
  let m: { type?: unknown; lotId?: unknown; x?: unknown; dir?: unknown; walk?: unknown; to?: unknown; act?: unknown };
  try { m = JSON.parse(raw.toString('utf8')) as typeof m; } catch { return; }
  if (m.type === 'house-act') {
    const me = inside.get(socket);
    if (!me || typeof m.act !== 'string' || !HOUSE_ACTS.has(m.act) || typeof m.to !== 'string' || m.to === player) return;
    const target = [...inside.values()].some((q) => q.player === m.to && q.lotId === me.lotId);
    if (!target || Date.now() - (lastAct.get(socket) ?? 0) < 700) return;
    lastAct.set(socket, Date.now());
    const text = JSON.stringify({ type: 'housemate-act', from: player, to: m.to, act: m.act });
    for (const [s, q] of inside) if (q.lotId === me.lotId) s.send(text);
    return;
  }
  if (m.type !== 'house') return;
  const now = Date.now();
  if (m.lotId === null) { leaveHouse(socket); return; }
  let p = inside.get(socket);
  if (!p || p.lotId !== m.lotId) {
    leaveHouse(socket);
    let info: ReturnType<Game['housePresence']>;
    try { info = game.housePresence(player, m.lotId); } catch { return; }
    p = { player, lotId: m.lotId as string, ...info, x: 0, dir: 1, walk: false, at: 0 };
    inside.set(socket, p);
    // Quem chega recebe quem já está lá.
    const seen = new Set<string>([player]);
    for (const [s, q] of inside) if (s !== socket && q.lotId === p.lotId && !seen.has(q.player)) { seen.add(q.player); socket.send(JSON.stringify({ type: 'housemate', ...mate(q) })); }
  } else if (now - p.at < 60) return; // no máximo ~16 avisos por segundo
  p.at = now;
  p.x = typeof m.x === 'number' && Number.isFinite(m.x) ? Math.max(-500, Math.min(20_000, m.x)) : p.x;
  p.dir = m.dir === -1 ? -1 : 1;
  p.walk = m.walk === true;
  toHouse(p.lotId, socket, { type: 'housemate', ...mate(p) });
}

game.onTrip = (row) => {
  for (const [socket, id] of sockets) socket.send(JSON.stringify({ type: 'trip', trip: game.tripFor(row, id), serverTime: Date.now() }));
};
game.onCityChange = () => {
  for (const [socket, id] of sockets) socket.send(JSON.stringify({ type: 'city', city: game.cityState(id) }));
};

await app.listen({ port: PORT, host: HOST });
console.log(`Servidor do Vida Musical em http://${HOST}:${PORT}`);
