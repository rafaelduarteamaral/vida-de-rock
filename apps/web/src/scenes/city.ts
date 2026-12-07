// Cena da cidade: o carro do jogador sai de casa, percorre as ruas em tempo real e estaciona no destino.
// Os carros na rua são só as viagens dos jogadores de verdade (recebidas do servidor).
import { BLOCK, buildCity, formatAddress, lotAnchor, placeAnchor, type City, type CityState, type Destination, type Trip } from '@vida-musical/shared';
import { drawBirds, drawExhaust, drawForest, drawStageNotes, loadLifeArt, type LifeArt, type Sprite } from '../city/life';
import { carBox, carPose, drawCar, drawCity, drawMarker, loadCityArt, type CityArt, type View } from '../city/render';
import { createClock, drawDaylight, gameHour } from '../core/daylight';
import { WeatherLayer, currentWeather, snowCover } from '../core/weather';
import { drawPlow, drawRoadSnow, plowPoses } from '../city/plow';
import { drawLampPosts, drawNightLights, nightLevel } from '../city/night';
import { drawChristmasDecor, drawChristmasLights, drawSanta, isChristmasSeason } from '../city/christmas';
import { h } from '../core/dom';
import { hideLoading } from '../ui/loading';
import { createChatBox } from '../ui/chat';
import { connectLive, currentMe, ensureSession, fetchCity, fetchStatus, fetchVisit, serverNow, startTrip } from '../core/net';
import type { Scene } from '../core/scene';
import { createDestinationDialog } from '../ui/destinations';

/**
 * Medição do desenho da cidade (só na prévia local, com `?perf` no endereço): a cada 3 s mostra no
 * console quanto cada parte levou em média por quadro.
 */
const prof = ((): { start(): void; mark(name: string): void; end(): void } => {
  const on = import.meta.env.DEV && new URLSearchParams(location.search).has('perf');
  if (!on) return { start() {}, mark() {}, end() {} };
  const sum = new Map<string, number>();
  let last = 0, frames = 0, since = performance.now();
  return {
    start() { last = performance.now(); },
    mark(name) { const now = performance.now(); sum.set(name, (sum.get(name) ?? 0) + now - last); last = now; },
    end() {
      frames++;
      if (performance.now() - since < 3000) return;
      const avg = Object.fromEntries([...sum].map(([k, v]) => [k, Math.round((v / frames) * 100) / 100]));
      console.log('[perf cidade] ms/quadro', JSON.stringify(avg), 'fps', Math.round(frames / ((performance.now() - since) / 1000)));
      sum.clear(); frames = 0; since = performance.now();
    },
  };
})();

/** Carros de outros jogadores ficam parados no destino por alguns segundos antes de sumir. */
const PARKED_MS = 6000;
const MIN_SCALE = 0.12;
const MAX_SCALE = 1.4;

export const cityScene: Scene = (root, game) => {
  const events = new AbortController();
  let city: City = buildCity(0);
  let houses = new Set<string>();
  let upgrades: CityState['upgrades'] = {};
  const trips = new Map<string, Trip>();
  let mine: Trip | null = game.trip ?? null;
  game.trip = undefined;
  let location: Destination | null = mine?.home ? null : mine?.destination ?? null;
  let art: CityArt | null = null;
  let life: LifeArt | null = null;
  let follow = true;
  /** Na primeira vez a câmera vai direto ao carro; depois acompanha suavemente. */
  let snapped = false;
  let raf = 0;
  let dpr = 1;
  let view: View = { x: 0, y: 0, scale: 0.7, w: 1, h: 1 };
  let arrivedShown = false;
  /** Só decide a chegada depois de saber, pelo servidor, onde o jogador está. */
  let ready = false;
  let online = false;
  let closeLive: () => void = () => {};

  const canvas = h('canvas', { class: 'city-canvas', 'aria-label': 'Mapa da cidade' });
  const ctx = canvas.getContext('2d')!;
  const panelTitle = h('h2', { text: 'Saindo de casa…' });
  const panelText = h('p');
  const progress = h('div', { class: 'city-progress', role: 'progressbar', 'aria-label': 'Progresso da viagem', 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('div'));
  const actions = h('div', { class: 'room-info-actions' });
  const panel = h('section', { class: 'city-panel', 'aria-live': 'polite' }, panelTitle, panelText, progress, actions);
  const zoomIn = h('button', { type: 'button', 'aria-label': 'Aproximar', text: '+' });
  const zoomOut = h('button', { type: 'button', 'aria-label': 'Afastar', text: '−' });
  const followButton = h('button', { type: 'button', 'aria-label': 'Seguir meu carro', title: 'Seguir meu carro', text: '◎' });
  const onlineBadge = h('div', { class: 'city-online', text: 'Conectando…' });
  const dialog = createDestinationDialog((trip) => beginTrip(trip), () => location);
  const clock = createClock();
  const weather = new WeatherLayer();
  clock.el.classList.add('city-clock');
  // Chat da cidade: todo mundo que está na cidade conversa aqui (fechado no começo, no celular ocupa pouco).
  const chat = createChatBox([{ id: 'cidade', label: 'Cidade' }, { id: 'geral', label: 'Geral' }], { title: 'Chat', collapsed: window.innerWidth < 760 });
  const screen = h('div', { class: 'city-screen' }, canvas, panel, h('div', { class: 'city-tools' }, zoomOut, zoomIn, followButton), onlineBadge, clock.el, dialog.el, chat.el);

  const button = (text: string, primary: boolean, onClick: () => void): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: primary ? 'room-info-confirm' : undefined, text });
    b.onclick = onClick;
    return b;
  };

  function beginTrip(trip: Trip): void {
    mine = trip;
    trips.set(trip.id, trip);
    location = trip.home ? null : trip.destination ?? null;
    arrivedShown = false;
    follow = true;
    updatePanel();
  }

  async function goHome(): Promise<void> {
    try {
      beginTrip(await startTrip({ home: true }));
    } catch (err) {
      panelText.textContent = err instanceof Error ? err.message : 'Não foi possível sair agora.';
    }
  }

  function updatePanel(): void {
    const now = serverNow();
    const traveling = mine && now < mine.startAt + mine.durationMs;
    if (traveling && mine) {
      const left = Math.ceil((mine.startAt + mine.durationMs - now) / 1000);
      panelTitle.textContent = mine.home ? 'Voltando para casa' : `A caminho: ${mine.label?.name ?? ''}`;
      panelText.textContent = `${mine.label?.address ?? ''} · chega em ${left} s`;
      const p = Math.round(Math.min(1, (now - mine.startAt) / mine.durationMs) * 100);
      progress.hidden = false;
      progress.setAttribute('aria-valuenow', String(p));
      (progress.firstElementChild as HTMLElement).style.setProperty('--p', `${p}%`);
      if (actions.childElementCount) actions.replaceChildren();
      return;
    }
    if (arrivedShown || !ready) return;
    arrivedShown = true;
    progress.hidden = true;
    if (mine?.home || !location) {
      panelTitle.textContent = 'Você chegou em casa';
      panelText.textContent = mine?.label?.address ?? '';
      actions.replaceChildren();
      // O carro estaciona e o jogador entra no quarto.
      window.setTimeout(() => { if (!events.signal.aborted) game.go('room'); }, 1200);
      return;
    }
    const at = location;
    const place = at.kind === 'place' ? city.places.find((pl) => pl.id === at.id) : undefined;
    if (place) {
      // Igual à chegada em casa: o carro some e o personagem aparece dentro do local.
      panelTitle.textContent = `Você chegou: ${place.name}`;
      panelText.textContent = formatAddress(place);
      actions.replaceChildren();
      window.setTimeout(() => { if (!events.signal.aborted) { game.place = place; game.go('place'); } }, 1200);
      return;
    }
    const label = mine?.label ?? locationLabel(location);
    panelTitle.textContent = `Você chegou: ${label.name}`;
    panelText.textContent = label.address;
    if (at.kind === 'house') {
      // Casa de amigo: como num local, o carro some e o visitante aparece dentro da casa dele.
      actions.replaceChildren();
      const shown = Date.now();
      fetchVisit(at.lotId)
        .then((visit) => {
          if (events.signal.aborted || location !== at) return;
          window.setTimeout(() => { if (!events.signal.aborted && location === at) { game.visit = visit; game.go('visit'); } }, Math.max(0, 1200 - (Date.now() - shown)));
        })
        .catch((err: unknown) => {
          // Amizade desfeita (ou casa indisponível): fica na rua, em frente ao lote, para escolher outro destino.
          if (events.signal.aborted || location !== at) return;
          panelText.textContent = err instanceof Error ? err.message : label.address;
          showStreetActions();
        });
      return;
    }
    showStreetActions();
  }

  /** Parado na rua sem poder entrar: voltar para casa ou escolher outro destino. */
  function showStreetActions(): void {
    const home = button('Voltar para casa', true, () => void goHome());
    actions.replaceChildren(button('Ir para outro lugar', false, () => dialog.open()), home);
    home.focus({ preventScroll: true });
  }

  /** Nome e endereço do lugar onde o jogador está (quando a viagem já terminou antes de abrir a cena). */
  function locationLabel(at: Destination): { name: string; address: string } {
    if (at.kind === 'place') {
      const p = city.places.find((pl) => pl.id === at.id);
      return p ? { name: p.name, address: formatAddress(p) } : { name: 'Destino', address: '' };
    }
    const lot = city.lots.find((l) => l.id === at.lotId);
    return { name: 'Casa de amigo', address: lot ? formatAddress(lot) : '' };
  }

  function resize(): void {
    dpr = window.devicePixelRatio || 1;
    const r = screen.getBoundingClientRect();
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    view.w = r.width;
    view.h = r.height;
  }

  /** Ponto onde a câmera deve olhar: o próprio carro, ou o lugar onde o jogador está. */
  function focusPoint(): { x: number; y: number } | null {
    const now = serverNow();
    if (mine) return carPose(mine, now);
    const me = currentMe();
    const lot = me && city.lots.find((l) => l.id === me.house.lotId);
    const at = location;
    if (at?.kind === 'place') {
      const p = city.places.find((pl) => pl.id === at.id);
      if (p) return placeAnchor(p).curb;
    }
    if (at?.kind === 'house') {
      const l = city.lots.find((x) => x.id === at.lotId);
      if (l) return lotAnchor(l).curb;
    }
    return lot ? lotAnchor(lot).curb : null;
  }

  function destinationPoint(): { x: number; y: number } | null {
    if (!mine) return null;
    return mine.route[mine.route.length - 1] ?? null;
  }

  function clampView(): void {
    const vw = view.w / view.scale;
    const vh = view.h / view.scale;
    const margin = BLOCK / 2;
    view.x = vw > city.width + 2 * margin ? (city.width - vw) / 2 : Math.max(-margin, Math.min(city.width + margin - vw, view.x));
    view.y = vh > city.height + 2 * margin ? (city.height - vh) / 2 : Math.max(-margin, Math.min(city.height + margin - vh, view.y));
  }

  function frame(t: number): void {
    raf = requestAnimationFrame(frame);
    if (!art) return;
    const now = serverNow();
    if (follow) {
      const f = focusPoint();
      if (f) {
        const tx = f.x - view.w / view.scale / 2;
        const ty = f.y - view.h / view.scale / 2;
        const k = snapped ? 0.12 : 1;
        snapped = true;
        view.x += (tx - view.x) * k;
        view.y += (ty - view.y) * k;
      }
    }
    clampView();
    const v = view;
    ctx.save();
    // Animações da cidade andam pelo relógio do servidor, então todos os jogadores veem a mesma cena.
    const time = (now % 86_400_000) / 1000;
    const sv = scaled(v);
    const hour = gameHour();
    const night = nightLevel(hour);
    // Neve acumulada (0 a 1): telhados, árvores, gramado e ruas ficam brancos aos poucos.
    prof.start();
    const snow = snowCover();
    prof.mark('neve-calc');
    drawCity(ctx, art, city, houses, upgrades, sv, time, snow);
    prof.mark('cidade');
    // Enquanto neva, dois caminhões limpa-neve rodam a cidade; a rua fica limpa por onde passam.
    const plowing = currentWeather().weather === 'neve';
    drawRoadSnow(ctx, city, sv, snow, plowing, now);
    prof.mark('ruas-neve');
    if (life) drawForest(ctx, life, city, sv, snow);
    prof.mark('mata');
    drawLampPosts(ctx, city, sv, night);
    prof.mark('postes');
    const christmas = isChristmasSeason();
    if (christmas) drawChristmasDecor(ctx, city, sv, time, snow > 0.25);
    prof.mark('natal');
    /** Veículos andando agora: à noite ganham faróis. */
    const moving: ReturnType<typeof carBox>[] = [];
    // Carros de cima para baixo: quem está mais perto cobre quem está atrás. Só jogadores de verdade, sem pedestres de enfeite.
    const sprites: Sprite[] = [];
    for (const [id, trip] of trips) {
      const pose = carPose(trip, now);
      if (trip !== mine && now > trip.startAt + trip.durationMs + PARKED_MS) { trips.delete(id); continue; }
      if (!pose.done) moving.push(carBox(art, trip.car, pose, pose.angle));
      sprites.push({ y: pose.y + 24, draw: () => { drawExhaust(ctx, sv, trip, now - trip.startAt); drawCar(ctx, art!, sv, trip.car, pose, pose.angle); } });
    }
    if (plowing) for (const p of plowPoses(city, now)) sprites.push({ y: p.y + 30, draw: () => drawPlow(ctx, sv, p, now) });
    if (!mine) {
      // Sem viagem: o carro do jogador aparece estacionado onde ele está.
      const f = focusPoint();
      const me = currentMe();
      if (f && me) sprites.push({ y: f.y + 24, draw: () => drawCar(ctx, art!, sv, me.car, f, 0) });
    }
    sprites.sort((a, b) => a.y - b.y);
    for (const s of sprites) s.draw();
    prof.mark('carros');
    drawStageNotes(ctx, city, sv, time);
    if (life) drawBirds(ctx, life, city, sv, time);
    prof.mark('notas-passaros');
    // Céu de Brasília por cima da cidade; as etiquetas vêm depois, para continuarem legíveis à noite.
    drawDaylight(ctx, canvas.width, canvas.height, hour);
    prof.mark('ceu');
    weather.draw(ctx, canvas.width, canvas.height, { outdoor: true });
    prof.mark('clima');
    drawNightLights(ctx, city, houses, sv, moving, night, time);
    prof.mark('luzes-noite');
    if (christmas) {
      drawChristmasLights(ctx, city, sv, night, time);
      drawSanta(ctx, canvas.width, canvas.height, now, dpr);
    }
    prof.mark('luzes-natal');
    prof.end();
    const dest = destinationPoint();
    const bob = Math.round(Math.sin(t / 220) * 3);
    if (dest && mine && now < mine.startAt + mine.durationMs) drawMarkerScaled(v, dest, mine.label?.name ?? '', '#7ee07e', bob);
    const f = focusPoint();
    // A etiqueta sobe junto com o zoom, para não cobrir o teto do carro.
    if (f) drawMarkerScaled(v, { x: f.x, y: f.y - 30 }, 'Você', '#ffbd46', 0);
    ctx.restore();
    updatePanel();
  }

  // As funções de desenho trabalham em pixels CSS; o dpr entra multiplicando a escala.
  const scaled = (v: View): View => ({ ...v, scale: v.scale * dpr, w: v.w * dpr, h: v.h * dpr });
  const drawMarkerScaled = (v: View, p: { x: number; y: number }, label: string, color: string, bob: number): void =>
    drawMarker(ctx, (p.x - v.x) * v.scale, (p.y - v.y) * v.scale, label, color, bob, dpr);

  // ---------------------------------------------------------------- controles da câmera
  function zoom(factor: number, cx = view.w / 2, cy = view.h / 2): void {
    const wx = view.x + cx / view.scale;
    const wy = view.y + cy / view.scale;
    view.scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, view.scale * factor));
    view.x = wx - cx / view.scale;
    view.y = wy - cy / view.scale;
  }
  zoomIn.onclick = () => zoom(1.25);
  zoomOut.onclick = () => zoom(0.8);
  followButton.onclick = () => { follow = true; };
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    zoom(e.deltaY < 0 ? 1.12 : 0.89, e.clientX - r.left, e.clientY - r.top);
  }, { passive: false, signal: events.signal });
  // Arrastar (mouse ou um dedo) move o mapa; pinça com dois dedos dá zoom.
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); }, { signal: events.signal });
  canvas.addEventListener('pointermove', (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, cur);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) zoom(d / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch = d;
      return;
    }
    if (Math.hypot(cur.x - prev.x, cur.y - prev.y) > 0) follow = false;
    view.x -= (cur.x - prev.x) / view.scale;
    view.y -= (cur.y - prev.y) / view.scale;
  }, { signal: events.signal });
  const release = (e: PointerEvent): void => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch = 0; };
  canvas.addEventListener('pointerup', release, { signal: events.signal });
  canvas.addEventListener('pointercancel', release, { signal: events.signal });
  window.addEventListener('keydown', (e) => {
    if (dialog.el.open || (e.target as HTMLElement).closest('input')) return;
    const step = 60 / view.scale;
    const k = e.key.toLowerCase();
    if (k === '+' || k === '=') zoom(1.25);
    else if (k === '-') zoom(0.8);
    else if (k === 'arrowleft' || k === 'a') { view.x -= step; follow = false; }
    else if (k === 'arrowright' || k === 'd') { view.x += step; follow = false; }
    else if (k === 'arrowup' || k === 'w') { view.y -= step; follow = false; }
    else if (k === 'arrowdown' || k === 's') { view.y += step; follow = false; }
    else if (k === 'c') follow = true;
    else return;
    e.preventDefault();
  }, { signal: events.signal });

  // ---------------------------------------------------------------- dados
  function applyCity(state: Pick<CityState, 'expansions' | 'houses' | 'upgrades' | 'trips'>): void {
    city = buildCity(state.expansions);
    houses = new Set(state.houses);
    upgrades = state.upgrades ?? {};
    for (const t of state.trips) {
      trips.set(t.id, t);
      if (t.mine) mine = t;
    }
  }

  root.append(screen);
  const observer = new ResizeObserver(resize);
  observer.observe(screen);
  resize();
  if (mine) trips.set(mine.id, mine);
  updatePanel();
  raf = requestAnimationFrame(frame);

  void (async () => {
    try {
      const [loaded] = await Promise.all([loadCityArt(), ensureSession()]);
      if (events.signal.aborted) return;
      art = loaded;
      hideLoading();
      // A vida da cidade (mata, pedestres, pássaros) entra quando carregar; o mapa não espera por ela.
      void loadLifeArt().then((l) => { if (!events.signal.aborted) life = l; }).catch(() => {});
      const [status, state] = await Promise.all([fetchStatus(), fetchCity()]);
      if (events.signal.aborted) return;
      applyCity(state);
      if (status.trip) beginTrip(status.trip);
      else if (!mine || mine.startAt + mine.durationMs <= serverNow()) { location = status.location; arrivedShown = false; }
      ready = true;
      chat.load().catch(() => undefined);
      closeLive = connectLive((e) => {
        if (e.type === 'city') applyCity(e.city);
        else if (e.type === 'chat') chat.add(e.message);
        else if (e.type === 'trip' && !e.trip.mine) trips.set(e.trip.id, e.trip);
      }, (on) => {
        online = on;
        onlineBadge.textContent = online ? 'Ao vivo · só jogadores de verdade' : 'Reconectando…';
      });
    } catch (err) {
      hideLoading();
      panelTitle.textContent = 'Sem conexão com a cidade';
      panelText.textContent = err instanceof Error ? err.message : '';
      actions.replaceChildren(button('Voltar ao quarto', true, () => game.go('room')));
    }
  })();

  return () => {
    clock.stop();
    cancelAnimationFrame(raf);
    events.abort();
    observer.disconnect();
    closeLive();
    chat.destroy();
    dialog.close();
    screen.remove();
  };
};
