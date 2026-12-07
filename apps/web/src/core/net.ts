// Conversa com o servidor do jogo: conta (token salvo no aparelho), personagem em jogo, API e tempo real.
import type {
  AccountInfo, CharacterConfig, InstrumentId, MarketEntry, MarketListing, MarketMe, MarketSale, OwnedRare, CharacterSummary, CityState, Destination, EarningsClaim, FriendHouse, FriendRequest, FriendVisit, HouseState, Me, PlayerState, PublicShow, PublicSingle, ShowCategory, Trip, VipStatus,
} from '@vida-musical/shared';

const SESSION_KEY = 'vidaMusicalSessao';
const CHARACTER_KEY = 'vidaMusicalPersonagemAtivo';
/** Token da época das contas anônimas: usado uma vez, no cadastro, para levar o jogador antigo para a conta. */
export const LEGACY_TOKEN_KEY = 'vidaMusicalConta';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const stored = (key: string): string => { try { return localStorage.getItem(key) ?? ''; } catch { return ''; } };
const store = (key: string, value: string): void => {
  try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch { /* sem armazenamento: vale só nesta aba */ }
};

let token = stored(SESSION_KEY);
let characterId = stored(CHARACTER_KEY);
let me: Me | null = null;

export const hasSession = (): boolean => Boolean(token);
export const activeCharacterId = (): string => characterId;

/** Escolhe o personagem em jogo (vazio = nenhum). */
export function setActiveCharacter(id: string): void {
  characterId = id;
  me = null;
  store(CHARACTER_KEY, id);
}

function clearSession(): void {
  token = '';
  store(SESSION_KEY, '');
  setActiveCharacter('');
}

/** Chamado quando o servidor recusa o token (sessão expirada ou encerrada em outro lugar). */
let onSessionLost: () => void = () => {};
export const whenSessionLost = (fn: () => void): void => { onSessionLost = fn; };
/** Diferença entre o relógio do servidor e o deste aparelho, em ms. */
let clockOffset = 0;

export const serverNow = (): number => Date.now() + clockOffset;
const syncClock = (serverTime: number): void => { clockOffset = serverTime - Date.now(); };

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(characterId ? { 'x-personagem': characterId } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      keepalive: method !== 'GET' && JSON.stringify(body ?? '').length < 60_000,
    });
  } catch {
    throw new ApiError(0, 'Sem conexão com a cidade. Tente de novo.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) {
    clearSession();
    onSessionLost();
  }
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? 'Erro no servidor.');
  return data as T;
}

// ------------------------------------------------------------------ conta e personagens

function startSession(r: { token: string; account: AccountInfo }): AccountInfo {
  token = r.token;
  store(SESSION_KEY, token);
  setActiveCharacter('');
  return r.account;
}

/** Entra com usuário ou e-mail. */
export const login = async (login: string, password: string): Promise<AccountInfo> =>
  startSession(await request('POST', '/api/login', { login, password }));

/** Cadastro. `legacy` leva o jogador anônimo deste aparelho (versão antiga do jogo) para a conta nova. */
export async function register(data: { email: string; username: string; password: string; legacy?: unknown; invite?: string }): Promise<AccountInfo> {
  const account = startSession(await request('POST', '/api/register', data));
  store(LEGACY_TOKEN_KEY, '');
  return account;
}

/**
 * Ambiente local: o servidor de desenvolvimento entra sem senha na conta deste computador
 * (ver Game.localLogin). Devolve `false` quando o servidor não oferece isso.
 */
export async function localLogin(): Promise<boolean> {
  const chosen = characterId;
  // O servidor sobe junto com o Vite e pode demorar alguns segundos: enquanto não responde, insiste.
  for (let attempt = 0; ; attempt++) {
    try {
      startSession(await request('POST', '/api/local-login'));
      break;
    } catch (err) {
      const down = err instanceof ApiError && [0, 500, 502, 503, 504].includes(err.status);
      if (!down || attempt >= 20) return false;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  // A conta é a mesma de antes: o personagem escolhido continua valendo.
  if (chosen) setActiveCharacter(chosen);
  return true;
}

/** Pede o link de troca de senha por e-mail (a resposta é a mesma exista ou não a conta). */
export const forgotPassword = (email: string): Promise<unknown> => request('POST', '/api/password/forgot', { email });
/** Troca a senha com o código do link do e-mail. */
export const resetPassword = (token: string, password: string): Promise<unknown> => request('POST', '/api/password/reset', { token, password });

/** Exclui a conta e todos os personagens dela (pede a senha). */
export async function deleteAccount(password: string): Promise<void> {
  await request('POST', '/api/account/delete', { password });
  clearSession();
}

export async function logout(): Promise<void> {
  await request('POST', '/api/logout').catch(() => undefined);
  clearSession();
}

/** Quantos jogadores de verdade estão com o jogo aberto agora (e avisa que este está). */
export interface OnlineInfo {
  online: number;
  /** Amigos com o jogo aberto agora (só com um personagem em jogo). */
  friends?: { id: string; name: string }[];
  /** Shows de amigos ao vivo agora. */
  live?: { id: string; title: string; performer: string }[];
}
export const fetchOnline = (): Promise<OnlineInfo> => request('GET', '/api/online');
export const fetchAccount = (): Promise<AccountInfo> => request('GET', '/api/account');
export const createCharacter = (look: CharacterConfig): Promise<CharacterSummary> => request('POST', '/api/characters', { look });
export const updateCharacter = (id: string, look: CharacterConfig): Promise<unknown> => request('PUT', `/api/characters/${encodeURIComponent(id)}`, { look });
export const deleteCharacter = (id: string): Promise<unknown> => request('DELETE', `/api/characters/${encodeURIComponent(id)}`);

/** Visual, progresso e casa do personagem em jogo. */
export const fetchCharacterData = (): Promise<{ look: CharacterConfig | null; progress: PlayerState; house: HouseState }> =>
  request('GET', '/api/character');
/** Valores que o servidor corrigiu (ganho acima do limite por tempo); ausente quando aceitou tudo. */
export interface ProgressCorrection { dinheiro: number; especial: number; nivel: number; xp: number; fama: number }
export const pushProgress = (progress: PlayerState, reset = false): Promise<{ ok: boolean; corrected?: ProgressCorrection }> =>
  request('PUT', '/api/progress', reset ? { progress, reset: true } : { progress });

/** Dados do personagem em jogo no servidor (casa, código de amigo...). */
export function ensureSession(): Promise<Me> {
  if (me) return Promise.resolve(me);
  return fetchStatus().then((s) => s.me);
}

export const currentMe = (): Me | null => me;

export async function fetchStatus(): Promise<{ me: Me; trip: Trip | null; location: Destination | null }> {
  const r = await request<{ me: Me; trip: Trip | null; location: Destination | null; serverTime: number }>('GET', '/api/me');
  syncClock(r.serverTime);
  me = r.me;
  return r;
}

/** Troca o veículo usado na rua. O servidor guarda; as próximas viagens já saem com ele. */
export async function setVehicle(car: number): Promise<void> {
  await request('PUT', '/api/vehicle', { car });
  if (me) me = { ...me, car };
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

/** Avisado quando uma viagem do jogador começa (conta para as missões diárias). */
export const TRIP_STARTED = 'rockvita:viagem';
export async function startTrip(body: { destination: Destination } | { home: true }): Promise<Trip> {
  const trip = await request<Trip>('POST', '/api/trips', body);
  window.dispatchEvent(new Event(TRIP_STARTED));
  return trip;
}

/** Cópia da decoração no servidor, para a casa poder ser vista por amigos. Sem servidor, fica só no aparelho. */
export function pushHouse(house: HouseState): void {
  if (!token || !characterId) return;
  request('PUT', '/api/house', { house }).catch(() => undefined);
}
/** Decoração da casa de um amigo. */
export const fetchFriendHouse = (playerId: string): Promise<{ house: HouseState }> => request('GET', `/api/house/${encodeURIComponent(playerId)}`);
/** Casa de amigo vista por dentro, pelo lote de destino da viagem (só para amigos). */
export const fetchVisit = (lotId: string): Promise<FriendVisit> => request('GET', `/api/visit/${encodeURIComponent(lotId)}`);

/** Outro jogador dentro da mesma casa (dono ou visita): onde está e como aparece. */
export interface Housemate { id: string; name: string; look: CharacterConfig | null; outer: string | null; x: number; dir: number; walk: boolean }
export type LiveEvent = { type: 'city'; city: CityState } | { type: 'trip'; trip: Trip; serverTime: number } | { type: 'chat'; message: ChatLine }
  | ({ type: 'housemate' } & Housemate) | { type: 'housemate-left'; id: string }
  | { type: 'housemate-act'; from: string; to: string; act: HouseAct };
/** Gestos entre jogadores na mesma casa. */
export type HouseAct = 'acenar' | 'abracar' | 'tocaaqui' | 'dancar';

/** Mensagem do chat ao vivo (cidade ou show). `self`: escrita por este personagem. */
export interface ChatLine { id: string; channel: string; name: string; text: string; at: number; self?: boolean }
export const fetchChat = (channel: string): Promise<ChatLine[]> => request('GET', `/api/chat?channel=${encodeURIComponent(channel)}`);
export const sendChat = (channel: string, text: string): Promise<ChatLine> => request('POST', '/api/chat', { channel, text });
/** Silencia o autor da mensagem (só para mim). */
export const blockChatAuthor = (messageId: string): Promise<unknown> => request('POST', `/api/chat/${encodeURIComponent(messageId)}/block`, {});
/** Denuncia a mensagem (o autor também fica silenciado para mim). */
export const reportChat = (messageId: string, reason: string): Promise<unknown> => request('POST', `/api/chat/${encodeURIComponent(messageId)}/report`, { reason });
export const fetchBlocked = (): Promise<{ id: string; name: string }[]> => request('GET', '/api/chat/blocked');
export const unblockPlayer = (id: string): Promise<unknown> => request('DELETE', `/api/chat/blocked/${encodeURIComponent(id)}`);
export interface ReportGroup { targetId: string; name: string; reports: number; reporters: number; mutedUntil: number; messages: { text: string; channel: string; at: number; reason: string }[] }
// ------------------------------------------------------------------ perfil, paradas, festival e bandas
export interface PublicProfile {
  id: string; name: string; look: CharacterConfig | null; nivel: number; fama: number;
  conquistas: { id: string; at: number }[]; totalConquistas: number;
  contadores: { bicos: number; bicosOtimos: number; showsFeitos: number; showsVistos: number };
  melhorSequencia: number; musicas: number; singles: { title: string; plays: number; weekPlays: number }[];
  banda: string | null; medalhas: { key: string; place: number }[]; friend: boolean; me: boolean;
}
export const fetchProfile = (id: string): Promise<PublicProfile> => request('GET', `/api/profile/${encodeURIComponent(id)}`);
export const fetchChatProfile = (messageId: string): Promise<PublicProfile> => request('GET', `/api/chat/${encodeURIComponent(messageId)}/profile`);
export interface ChartEntry { id: string; name: string; plays: number; band?: string }
export interface Charts {
  since: number;
  singles: { id: string; title: string; artist: string; artistId: string; genre: string; plays: number }[];
  artists: ChartEntry[];
  bands: { id: string; name: string; plays: number; members: number }[];
  festival: { start: number; end: number; live: boolean; standings: ChartEntry[]; last: { key: string; podium: ChartEntry[] } | null; prizes: { dinheiro: number; especial: number; fama: number }[] };
}
export const fetchCharts = (): Promise<Charts> => request('GET', '/api/charts');
export interface BandMember { id: string; name: string; instrument: InstrumentId; leader: boolean; online?: boolean }
export interface BandInfo { id: string; name: string; members: BandMember[]; pending: { id: string; name: string }[]; rehearsedToday: boolean }
export interface BandInvite { bandId: string; bandName: string; members: string[] }
export const fetchBand = (): Promise<{ band: BandInfo | null; invites: BandInvite[] }> => request('GET', '/api/band');
export const createBand = (name: string): Promise<BandInfo> => request('POST', '/api/band', { name });
export const inviteToBand = (friendId: string): Promise<unknown> => request('POST', '/api/band/invite', { friendId });
export const acceptBand = (bandId: string): Promise<BandInfo> => request('POST', `/api/band/${encodeURIComponent(bandId)}/accept`, {});
export const declineBand = (bandId: string): Promise<unknown> => request('POST', `/api/band/${encodeURIComponent(bandId)}/decline`, {});
export const leaveBand = (): Promise<unknown> => request('POST', '/api/band/leave', {});
export const kickFromBand = (id: string): Promise<unknown> => request('POST', '/api/band/kick', { id });
export const rehearseBand = (): Promise<{ rewarded: string[] }> => request('POST', '/api/band/rehearse', {});
export const fetchModMe = (): Promise<{ admin: boolean }> => request('GET', '/api/mod/me');
export const fetchReports = (): Promise<ReportGroup[]> => request('GET', '/api/mod/reports');
export const modAction = (target: string, action: 'mute24' | 'mute7d' | 'ban' | 'unmute' | 'dismiss'): Promise<unknown> => request('POST', '/api/mod/action', { target, action });

/**
 * Conexão em tempo real com reconexão automática. Devolve a função que fecha, com `send` para mandar
 * uma mensagem (ignorada enquanto a conexão não está aberta).
 */
export function connectLive(onEvent: (e: LiveEvent) => void, onState?: (online: boolean) => void): (() => void) & { send: (msg: object) => void } {
  let ws: WebSocket | null = null;
  let closed = false;
  let retry = 0;
  let timer = 0;
  const open = (): void => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(token)}&personagem=${encodeURIComponent(characterId)}`);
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
  const close = (): void => { closed = true; clearTimeout(timer); ws?.close(); };
  return Object.assign(close, { send: (msg: object) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg)); } });
}

// ------------------------------------------------------------------ loja ✦ (dinheiro de verdade, pelo Stripe)

export interface PremiumInfo { enabled: boolean }
export const fetchPremium = (): Promise<PremiumInfo> => request('GET', '/api/premium');
/** Abre o pagamento do pacote: devolve o endereço do Stripe Checkout. */
export const startCheckout = (pack: string): Promise<{ url: string }> => request('POST', '/api/premium/checkout', { pack });
/** Pagamentos confirmados que ainda não viraram ✦ no personagem. */
export const claimPremium = (): Promise<{ coins: number; walletCents?: number }> => request('POST', '/api/premium/claim', {});

// ------------------------------------------------------------------ VIP (assinatura mensal, pelo Stripe)

export const fetchVip = (): Promise<VipStatus> => request('GET', '/api/vip');
/** Abre o pagamento da assinatura: devolve o endereço do Stripe Checkout. */
export const startVipCheckout = (): Promise<{ url: string }> => request('POST', '/api/vip/checkout', {});
/** Confere a assinatura no Stripe agora (volta do pagamento ou do portal). */
export const refreshVip = (): Promise<VipStatus> => request('POST', '/api/vip/refresh', {});
/** Portal do Stripe para trocar o cartão ou cancelar. */
export const openVipPortal = (): Promise<{ url: string }> => request('POST', '/api/vip/portal', {});

// ------------------------------------------------------------------ shows públicos (computador)

export interface ShowList { upcoming: PublicShow[]; mine: PublicShow[]; tickets: PublicShow[] }
export interface LiveCrowd { audience: string[]; cheers: number }
export const fetchShows = (): Promise<ShowList> => request('GET', '/api/shows');
export const createShow = (data: { title: string; category: ShowCategory; startsAt: number; price: number; vipPrice: number }): Promise<{ show: PublicShow; rent: number }> =>
  request('POST', '/api/shows', data);
export const cancelShow = (id: string): Promise<unknown> => request('DELETE', `/api/shows/${encodeURIComponent(id)}`);
export const buyTicket = (id: string, kind: 'normal' | 'vip'): Promise<{ show: PublicShow; paid: number; kind: 'normal' | 'vip' }> =>
  request('POST', `/api/shows/${encodeURIComponent(id)}/tickets`, { kind });
export const boostShow = (id: string): Promise<{ show: PublicShow; cost: number }> => request('POST', `/api/shows/${encodeURIComponent(id)}/boost`, {});
export const attendShow = (id: string): Promise<LiveCrowd & { show: PublicShow; first: boolean }> => request('POST', `/api/shows/${encodeURIComponent(id)}/attend`, {});
export const cheerShow = (id: string): Promise<LiveCrowd> => request('POST', `/api/shows/${encodeURIComponent(id)}/cheer`, {});
export const goOnStage = (id: string): Promise<LiveCrowd & { show: PublicShow }> => request('POST', `/api/shows/${encodeURIComponent(id)}/perform`, {});
export const claimEarnings = (): Promise<EarningsClaim> => request('POST', '/api/earnings/claim', {});

// ------------------------------------------------------------------ singles e ranking (laptop → Músicas)

export interface SingleList { top: PublicSingle[]; recent: PublicSingle[]; mine: PublicSingle[] }
export const fetchSingles = (): Promise<SingleList> => request('GET', '/api/singles');
export const publishSingle = (songId: string): Promise<PublicSingle> => request('POST', '/api/singles', { songId });
export const unpublishSingle = (id: string): Promise<unknown> => request('DELETE', `/api/singles/${encodeURIComponent(id)}`);
export const playSingle = (id: string): Promise<{ counted: boolean; plays: number }> => request('POST', `/api/singles/${encodeURIComponent(id)}/play`, {});

// ------------------------------------------------------------------ mercado da comunidade (itens raros, Saldo RockVita)

export const fetchMarket = (): Promise<MarketEntry[]> => request('GET', '/api/market');
export const fetchMarketMe = (): Promise<MarketMe> => request('GET', '/api/market/me');
export const fetchMarketItem = (def: string): Promise<{ listings: MarketListing[]; sales: MarketSale[] }> => request('GET', `/api/market/items/${encodeURIComponent(def)}`);
export const listRare = (itemId: string, priceCents: number): Promise<MarketListing> => request('POST', '/api/market/listings', { itemId, priceCents });
export const cancelListing = (id: string): Promise<unknown> => request('DELETE', `/api/market/listings/${encodeURIComponent(id)}`);
export const buyListing = (id: string): Promise<OwnedRare> => request('POST', `/api/market/listings/${encodeURIComponent(id)}/buy`, {});
export const claimWeeklyDrop = (): Promise<{ item: OwnedRare | null }> => request('POST', '/api/market/drop', {});
