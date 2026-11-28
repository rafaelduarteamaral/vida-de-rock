// Conversa com o servidor do jogo: conta anônima (token salvo no aparelho), API e tempo real.
import type { CityState, Destination, FriendHouse, FriendRequest, HouseState, Me, Trip } from '@vida-musical/shared';

const TOKEN_KEY = 'vidaMusicalConta';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

let token = (() => { try { return localStorage.getItem(TOKEN_KEY) ?? ''; } catch { return ''; } })();
let me: Me | null = null;
let pending: Promise<Me> | null = null;
/** Diferença entre o relógio do servidor e o deste aparelho, em ms. */
let clockOffset = 0;

export const serverNow = (): number => Date.now() + clockOffset;
const syncClock = (serverTime: number): void => { clockOffset = serverTime - Date.now(); };

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Sem conexão com a cidade. Tente de novo.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? 'Erro no servidor.');
  return data as T;
}

/** Garante a conta deste aparelho. No primeiro acesso o servidor cria a casa num lote livre. */
export function ensureSession(name: string): Promise<Me> {
  if (me) return Promise.resolve(me);
  pending ??= request<{ token: string; me: Me }>('POST', '/api/session', { token, name })
    .then((r) => {
      token = r.token;
      try { localStorage.setItem(TOKEN_KEY, token); } catch { /* sem armazenamento: conta vale só nesta aba */ }
      me = r.me;
      return r.me;
    })
    .finally(() => { pending = null; });
  return pending;
}

export const currentMe = (): Me | null => me;

export async function fetchStatus(): Promise<{ me: Me; trip: Trip | null; location: Destination | null }> {
  const r = await request<{ me: Me; trip: Trip | null; location: Destination | null; serverTime: number }>('GET', '/api/me');
  syncClock(r.serverTime);
  me = r.me;
  return r;
}

export async function fetchCity(): Promise<CityState> {
  const city = await request<CityState>('GET', '/api/city');
  syncClock(city.serverTime);
  return city;
}

export interface Friends { houses: FriendHouse[]; incoming: FriendRequest[]; outgoing: FriendRequest[] }
export const fetchFriends = (): Promise<Friends> => request('GET', '/api/friends');
export const requestFriend = (code: string): Promise<{ status: 'pending' | 'accepted' }> => request('POST', '/api/friends', { code });
export const acceptFriend = (id: string): Promise<unknown> => request('POST', `/api/friends/${encodeURIComponent(id)}/accept`);
export const removeFriend = (id: string): Promise<unknown> => request('DELETE', `/api/friends/${encodeURIComponent(id)}`);

export interface Resolved { destination: Destination; name: string; address: string }
export const resolveAddress = (query: string): Promise<Resolved> => request('POST', '/api/resolve', { query });

export const startTrip = (body: { destination: Destination } | { home: true }): Promise<Trip> => request('POST', '/api/trips', body);

/** Cópia da decoração no servidor, para a casa poder ser vista por amigos. Sem servidor, fica só no aparelho. */
export function pushHouse(house: HouseState): void {
  if (!token) return;
  request('PUT', '/api/house', { house }).catch(() => undefined);
}
/** Decoração da casa de um amigo. */
export const fetchFriendHouse = (playerId: string): Promise<{ house: HouseState }> => request('GET', `/api/house/${encodeURIComponent(playerId)}`);

export type LiveEvent = { type: 'city'; city: CityState } | { type: 'trip'; trip: Trip; serverTime: number };

/** Conexão em tempo real com reconexão automática. Devolve a função que fecha. */
export function connectLive(onEvent: (e: LiveEvent) => void, onState?: (online: boolean) => void): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let retry = 0;
  let timer = 0;
  const open = (): void => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(token)}`);
    ws.onopen = () => { retry = 0; onState?.(true); };
    ws.onmessage = (m) => {
      try {
        const e = JSON.parse(String(m.data)) as LiveEvent;
        if (e.type === 'city') syncClock(e.city.serverTime);
        onEvent(e);
      } catch { /* mensagem inválida: ignora */ }
    };
    ws.onclose = () => {
      onState?.(false);
      if (closed) return;
      timer = window.setTimeout(open, Math.min(10_000, 500 * 2 ** retry++));
    };
  };
  open();
  return () => { closed = true; clearTimeout(timer); ws?.close(); };
}
