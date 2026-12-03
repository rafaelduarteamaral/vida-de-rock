// Diretor de som: escolhe a música e o ambiente de cada cena (e da hora do dia) e liga os efeitos aos
// acontecimentos do jogo sem espalhar chamadas pelo código: moedas e compras vêm das mudanças no
// progresso, janelas pelo showModal, cliques pelos botões e a partida do carro pelo início da viagem.
import { LEVEL_UNLOCKS, isNight, levelReward, type PlaceKind, type PlayerState } from '@vida-musical/shared';
import { toast } from '../ui/inbox';
import { gameHour } from '../core/daylight';
import { TRIP_STARTED } from '../core/net';
import { PLAYER_CHANGED, loadPlayer } from '../core/save';
import type { SceneName } from '../core/scene';
import { setAmbience } from './ambience';
import { setWeatherSound } from './weather-sound';
import { currentWeather } from '../core/weather';
import { playSong } from './music';
import { sfx } from './sfx';
import type { SongId } from './songs';

let scene: SceneName | null = null;
let placeKind: PlaceKind | null = null;
let sleeping = false;

/** Noite para a música: das 19h às 6h (o céu já escureceu). */
const nightNow = (): boolean => { const h = gameHour(); return h >= 19 || h < 6 || isNight(h); };

const PLACE_SONG: Record<PlaceKind, SongId> = {
  lanchonete: 'lanchonete', academia: 'academia', skate: 'skate', show: 'show', estudio: 'estudio', agencia: 'estudio',
  pets: 'pets', veiculos: 'garagem', bicicletas: 'garagem', decoracao: 'loja', instrumentos: 'loja', roupas: 'loja',
};
const CROWDED: readonly PlaceKind[] = ['lanchonete', 'show', 'skate', 'academia'];

/** Quanto do clima lá fora se ouve em cada cena. */
const WEATHER_EXPOSURE: Partial<Record<SceneName, number>> = { city: 1, room: 0.45, place: 0.25, shop: 0.25 };

function apply(): void {
  const night = nightNow();
  const weather = currentWeather().weather;
  setWeatherSound(scene ? weather : null, scene ? WEATHER_EXPOSURE[scene] ?? 0 : 0);
  switch (scene) {
    case 'room':
      playSong(sleeping ? 'sono' : night ? 'quartoNoite' : 'quarto');
      setAmbience('quarto', night);
      break;
    case 'city':
      playSong(night ? 'cidadeNoite' : 'cidade');
      setAmbience('cidade', night);
      break;
    case 'shop':
      playSong('loja');
      setAmbience('calmo', night);
      break;
    case 'place':
      playSong(placeKind ? PLACE_SONG[placeKind] : 'loja');
      setAmbience(placeKind && CROWDED.includes(placeKind) ? 'gente' : 'calmo', night);
      break;
    case 'account': case 'characters': case 'creator':
      playSong('tema');
      setAmbience(null, night);
      break;
    default:
      playSong(null);
      setAmbience(null, night);
  }
}

/** Cena aberta agora (as dicas usam para escolher o que sugerir). */
export const currentScene = (): SceneName | null => scene;

/** Chamado a cada troca de cena (main.ts). */
export function sceneChanged(next: SceneName, place?: PlaceKind | null): void {
  const prev = scene;
  scene = next;
  placeKind = place ?? null;
  if (next !== 'room') sleeping = false;
  if (prev === 'room' && next === 'city') sfx('door');
  if (prev === 'city' && (next === 'place' || next === 'room')) sfx('arrive');
  apply();
}

/** O quarto avisa quando o personagem deita e quando acorda. */
export function setSleeping(on: boolean): void {
  if (sleeping === on) return;
  sleeping = on;
  if (on) sfx('yawn');
  apply();
}

// A hora do dia muda a música (tarde → noite) sem precisar trocar de cena.
window.setInterval(apply, 30_000);

// ---------------------------------------------------------------- efeitos a partir do progresso

interface Snapshot { owner: PlayerState; dinheiro: number; especial: number; nivel: number; bebidas: number; missoes: number }
const snap = (p: PlayerState): Snapshot => ({
  owner: p, dinheiro: p.dinheiro, especial: p.especial, nivel: p.nivel,
  bebidas: Object.values(p.bebidas).reduce((a, b) => a + b, 0),
  missoes: p.missoes.resgatadas.length + (p.missoes.bonus ? 1 : 0),
});
let before: Snapshot | null = null;

addEventListener(PLAYER_CHANGED, () => {
  const p = loadPlayer();
  const now = snap(p);
  const b = before;
  before = now;
  // Trocou de personagem (ou primeira leitura): só guarda, sem tocar nada.
  if (!b || b.owner !== p) return;
  if (now.nivel > b.nivel) {
    sfx('levelup');
    // Aviso do nível novo: prêmio e o que ele libera.
    for (let l = b.nivel + 1; l <= now.nivel; l++) {
      toast(`Nível ${l}! +$ ${levelReward(l)}${LEVEL_UNLOCKS[l] ? ` · Liberado: ${LEVEL_UNLOCKS[l]}` : ''}`);
    }
  }
  else if (now.missoes > b.missoes) sfx('mission');
  else if (now.especial > b.especial) sfx('sparkle');
  else if (now.dinheiro >= b.dinheiro + 1) sfx('coin');
  if (now.dinheiro <= b.dinheiro - 1 || now.especial < b.especial) sfx('cash');
  if (now.bebidas < b.bebidas) sfx('gulp');
});

// Toda janela do jogo que abre faz um "vupt".
const showModal = HTMLDialogElement.prototype.showModal;
HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
  showModal.call(this);
  sfx('open');
};

// Clique suave em qualquer botão.
document.addEventListener('click', (e) => {
  const b = (e.target as Element | null)?.closest?.('button, [role="button"]');
  if (b && !(b as HTMLButtonElement).disabled) sfx('click');
}, { capture: true });

addEventListener(TRIP_STARTED, () => sfx('engine'));
