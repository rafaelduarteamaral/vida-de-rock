// Servidor do Vida Musical: contas anônimas, casas, amizades e viagens pela cidade em tempo real.
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import websocket from '@fastify/websocket';
import type { WebSocket } from 'ws';
import { fileURLToPath } from 'node:url';
import { openDb } from './db';
import { Game, GameError } from './game';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '127.0.0.1';
const DB_FILE = process.env.DB_FILE ?? fileURLToPath(new URL('../data/vida-musical.db', import.meta.url));

const game = new Game(openDb(DB_FILE));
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

function viewer(req: FastifyRequest): string {
  const auth = req.headers.authorization ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const player = token ? game.playerByToken(token) : undefined;
  if (!player) throw new GameError(401, 'Sessão inválida.');
  return player.id;
}

app.setErrorHandler((err, _req, reply: FastifyReply) => {
  if (err instanceof GameError) return reply.status(err.status).send({ error: err.message });
  app.log.error(err);
  return reply.status(500).send({ error: 'Erro no servidor.' });
});

app.post('/api/session', async (req) => {
  const body = (req.body ?? {}) as { token?: unknown; name?: unknown };
  const known = typeof body.token === 'string' && game.playerByToken(body.token);
  if (!known && !allowSignup(req.ip)) throw new GameError(429, 'Muitas contas novas daqui. Tente mais tarde.');
  return game.session(body.token, body.name);
});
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
app.get('/api/health', async () => ({ ok: true }));

// Tempo real: cada cliente recebe as viagens que começam e as mudanças da cidade.
const sockets = new Map<WebSocket, string>();
app.get('/ws', { websocket: true }, (socket, req) => {
  const token = new URL(req.url, 'http://x').searchParams.get('token') ?? '';
  const player = game.playerByToken(token);
  if (!player) { socket.close(4001, 'Sessão inválida'); return; }
  sockets.set(socket, player.id);
  socket.send(JSON.stringify({ type: 'city', city: game.cityState(player.id) }));
  socket.on('close', () => sockets.delete(socket));
});

game.onTrip = (row) => {
  for (const [socket, id] of sockets) socket.send(JSON.stringify({ type: 'trip', trip: game.tripFor(row, id), serverTime: Date.now() }));
};
game.onCityChange = () => {
  for (const [socket, id] of sockets) socket.send(JSON.stringify({ type: 'city', city: game.cityState(id) }));
};

await app.listen({ port: PORT, host: HOST });
console.log(`Servidor do Vida Musical em http://${HOST}:${PORT}`);
