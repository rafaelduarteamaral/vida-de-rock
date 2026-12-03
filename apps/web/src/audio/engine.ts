// Motor de áudio do RockVita: tudo é sintetizado na hora pelo Web Audio (nenhum arquivo de som).
// Três canais com volume próprio (música, efeitos, ambiente) passam por um compressor e um reverb.
// O navegador só libera som depois de um toque ou tecla: o contexto nasce no primeiro gesto.

export type Bus = 'music' | 'sfx' | 'ambience';
export interface SoundSettings { music: number; sfx: number; ambience: number; muted: boolean }

const KEY = 'rockvitaSom';
const DEFAULTS: SoundSettings = { music: 0.55, sfx: 0.8, ambience: 0.6, muted: false };

function readSettings(): SoundSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<SoundSettings> | null;
    if (!raw || typeof raw !== 'object') return { ...DEFAULTS };
    const v = (x: unknown, d: number): number => (typeof x === 'number' && x >= 0 && x <= 1 ? x : d);
    return { music: v(raw.music, DEFAULTS.music), sfx: v(raw.sfx, DEFAULTS.sfx), ambience: v(raw.ambience, DEFAULTS.ambience), muted: raw.muted === true };
  } catch {
    return { ...DEFAULTS };
  }
}

let settings = readSettings();
export const soundSettings = (): SoundSettings => ({ ...settings });

export interface Engine {
  ctx: AudioContext;
  bus: Record<Bus, GainNode>;
  /** Envio para o reverb (sala), um por canal: o eco obedece ao mesmo volume do canal de onde veio. */
  wet: Record<Bus, GainNode>;
  /** De qual canal é cada saída intermediária (ver `route`). */
  routes: WeakMap<AudioNode, Bus>;
  noise: AudioBuffer;
}

let engine: Engine | null = null;
const readyCallbacks: ((e: Engine) => void)[] = [];

/** Volume de cada canal (com curva, para o controle deslizante soar natural). */
const level = (bus: Bus): number => (settings.muted ? 0 : settings[bus] ** 1.6);

export function setSound(next: Partial<SoundSettings>): void {
  settings = { ...settings, ...next };
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* sem armazenamento */ }
  if (!engine) return;
  const t = engine.ctx.currentTime;
  for (const b of ['music', 'sfx', 'ambience'] as const) {
    engine.bus[b].gain.setTargetAtTime(level(b), t, 0.08);
    engine.wet[b].gain.setTargetAtTime(level(b), t, 0.08);
  }
}

/** Liga uma saída intermediária a um canal e anota de qual canal ela é (para o reverb achar o volume certo). */
export function route(e: Engine, node: AudioNode, bus: Bus): void {
  node.connect(e.bus[bus]);
  e.routes.set(node, bus);
}

/** Entrada do reverb para um som que sai por `out`: segue o volume (e o "silenciar") daquele canal. */
export const reverbFor = (e: Engine, out: AudioNode): AudioNode => e.wet[e.routes.get(out) ?? 'sfx'];

/** Reverb de sala: resposta ao impulso gerada com ruído que decai. */
function makeImpulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** decay;
  }
  return buf;
}

// 'balanced': um pouco mais de folga no buffer que 'interactive'; em aparelhos mais fracos o modo
// interativo picotava o som quando a página pesava.
function create(): Engine {
  const ctx = new AudioContext({ latencyHint: 'balanced' });
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.ratio.value = 3.5;
  comp.attack.value = 0.004;
  comp.release.value = 0.2;
  const master = ctx.createGain();
  master.gain.value = 0.9;
  comp.connect(master).connect(ctx.destination);
  const convolver = ctx.createConvolver();
  convolver.buffer = makeImpulse(ctx, 2.4, 2.6);
  const reverb = ctx.createGain();
  reverb.gain.value = 0.32;
  reverb.connect(convolver).connect(comp);
  const bus = {} as Record<Bus, GainNode>;
  const wet = {} as Record<Bus, GainNode>;
  const routes = new WeakMap<AudioNode, Bus>();
  for (const b of ['music', 'sfx', 'ambience'] as const) {
    bus[b] = ctx.createGain();
    bus[b].gain.value = level(b);
    bus[b].connect(comp);
    wet[b] = ctx.createGain();
    wet[b].gain.value = level(b);
    wet[b].connect(reverb);
    routes.set(bus[b], b);
  }
  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  return { ctx, bus, wet, routes, noise };
}

/** Motor, se já foi liberado por um gesto. */
export const audio = (): Engine | null => engine;

/** Roda `fn` assim que o som estiver liberado (na hora, se já estiver). */
export function whenAudio(fn: (e: Engine) => void): void {
  if (engine) fn(engine); else readyCallbacks.push(fn);
}

function unlock(): void {
  if (!engine) {
    try { engine = create(); } catch { return; }
    for (const fn of readyCallbacks.splice(0)) fn(engine);
  }
  if (engine.ctx.state === 'suspended' && !document.hidden) void engine.ctx.resume();
}
for (const type of ['pointerdown', 'keydown', 'touchstart'] as const) addEventListener(type, unlock, { capture: true, passive: true });

// Aba escondida: pausa tudo (não gasta bateria nem toca no fundo).
document.addEventListener('visibilitychange', () => {
  if (!engine) return;
  if (document.hidden) void engine.ctx.suspend(); else void engine.ctx.resume();
});

/** Nota MIDI → frequência. */
export const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
