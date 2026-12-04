import { ACTIVITIES, SIDE_QUESTS, activitiesAt, activityWait, claimQuest, doActivity, questStatus, questsAt, rewardText, LIBRARY, genreLabel, produceSong, AGENTS, DRINKS, GAME_TIME_ZONE, MAX_CHARISMA_BET, SHOW_DEFS, buildCity, buyDrink, currentAgent, drink, feeDue, hireAgent, missionDay, offeredCategories, payFee, performShow, trackMission, PRODUCTS, INSTRUMENTS, VEHICLES, PETS, PET_FOODS, PET_ITEMS, HOUSE, adoptPet, ownsFurniture, ownsPet, type VehicleKind, addPractice, isInstrument, type InstrumentId, type Place, type PlayerState, type Product } from '@vida-musical/shared';
import { h } from '../core/dom';
import { productThumb } from './product-thumb';
import { audio, route } from '../audio/engine';
import { duckMusic } from '../audio/music';
import { drum, voice, type DrumName, type VoiceName } from '../audio/voices';
import { loadHouse, saveHouse, savePlayer, saveCharacter } from '../core/save';
import { pushHouse } from '../core/net';
import type { Game } from '../core/scene';
import { assetUrl } from '../core/assets';
import { foodIcon, petItemUrl, petThumb } from './pet-art';
import { drinkIcon } from './drink-art';
import { currentVehicle, ownsVehicle, takeVehicle, vehicleThumb } from './vehicles';

const notes = ['Dó','Ré','Mi','Fá','Sol','Lá','Si','Dó ↑'];
/** Teclas do estúdio: escala de dó maior (MIDI). */
const STUDIO_SCALE = [60, 62, 64, 65, 67, 69, 71, 72];
const action = (label: string, fn: () => void) => {
  const b = h('button', {type:'button',text:label}); b.onclick = fn; return b;
};
export function createVenue(place: Place, player: PlayerState, game: Game, refresh: () => void) {
  const stock = PRODUCTS.filter(p => p.shop === place.kind);
  const career = player.career;
  // As peças que o músico já trouxe do criador continuam disponíveis para reequipar.
  if (game.character) {
    for (const item of stock) {
      const slot = item.slot;
      if (slot !== 'instrumento' && slot !== 'outer' && slot !== 'top' && slot !== 'bottom' && slot !== 'shoes') continue;
      if (item.value !== game.character[slot] || career.equipped[slot]) continue;
      if (!career.owned.includes(item.id)) career.owned.push(item.id);
      career.equipped[slot] = item.value;
    }
  }
  const title = h('h2', {id:'venue-heading'});
  const body = h('div', {class:'venue-body'});
  const notice = h('p', {role:'status'});
  const dialog = h('dialog', {class:'room-info venue-dialog','aria-labelledby':title.id}, title, body, notice, action('Voltar à sala',()=>dialog.close()));
  let practice: InstrumentId | undefined;
  let started = 0;
  function finishPractice() {
    if (!practice) return;
    const elapsed = Math.max(0,(performance.now()-started)/1000);
    addPractice(player, practice, elapsed);
    practice = undefined;
    savePlayer(player);
    refresh();
  }
  // Estúdio: as teclas tocam no motor de som do jogo (respeita o volume e o "silenciar").
  let studioOut: GainNode | null = null;
  function silence() { studioOut?.disconnect(); studioOut = null; }
  dialog.onclose = () => { finishPractice(); silence(); duckMusic(false); dialog.classList.remove('recording-booth'); };
  const STUDIO_DRUMS: DrumName[] = ['kick', 'snare', 'hat', 'openhat', 'tom', 'clap', 'rim', 'crash'];
  const STUDIO_VOICE: Record<InstrumentId, VoiceName> = { guitarra: 'guitar', violao: 'pluck', baixo: 'bass', teclado: 'epiano', vocal: 'vocal', bateria: 'marimba' };
  function tone(n: number, delay = 0) {
    const e = audio();
    if (!e) return;
    if (!studioOut) { studioOut = e.ctx.createGain(); route(e, studioOut, 'sfx'); }
    const inst = practice ?? game.character?.instrumento ?? 'teclado';
    const t = e.ctx.currentTime + 0.01 + delay;
    if (inst === 'bateria') { drum(e, studioOut, STUDIO_DRUMS[n]!, t, 0.9); return; }
    voice(e, studioOut, STUDIO_VOICE[inst], { t, midi: STUDIO_SCALE[n]! - (inst === 'baixo' ? 24 : 0), dur: 0.35, vel: 0.8 });
  }
  function shelf(items: Product[]) {
    body.replaceChildren();
    for (const item of items) {
      const owned = career.owned.includes(item.id);
      const equipped = career.equipped[item.slot] === item.value;
      const b = action(equipped ? 'Em uso' : owned ? 'Equipar' : 'Comprar · $ '+item.price, () => {
        if (!owned && player.dinheiro < item.price) { notice.textContent='Saldo insuficiente.'; return; }
        if (!owned) { player.dinheiro -= item.price; career.owned.push(item.id); trackMission(player, 'compra', 1); }
        career.equipped[item.slot] = item.value;
        if (game.character) {
          const instrument = item.value === 'guitarra-rubi' ? 'guitarra' : item.value;
          if (item.slot === 'instrumento' && isInstrument(instrument)) game.character.instrumento = instrument;
          if (item.slot === 'top' || item.slot === 'outer' || item.slot === 'bottom' || item.slot === 'shoes')
            game.character[item.slot] = item.value.startsWith('jaqueta-') ? 'jaqueta_couro' : item.value;
          saveCharacter(game.character);
        }
        savePlayer(player); refresh(); shelf(items); notice.textContent=item.name+' em uso.';
      });
      b.disabled = equipped;
      body.append(h('div',{class:'venue-row'},productThumb(item),h('strong',{text:item.name}),b));
    }
    body.prepend(h('p',{text:'Saldo · $ '+player.dinheiro}));
  }
  /** Vitrine da concessionária e da bicicletaria: cada veículo com a arte, o preço e o botão de comprar ou usar. */
  function garage(kind: VehicleKind) {
    let busy = false;
    body.replaceChildren(h('p',{text:'Saldo · $ '+Math.floor(player.dinheiro)+' · Em uso: '+currentVehicle().name}));
    for (const v of VEHICLES.filter(x => x.kind === kind)) {
      const owned = ownsVehicle(player, v);
      const inUse = currentVehicle().index === v.index;
      const b = action(inUse ? 'Em uso' : owned ? 'Usar' : 'Comprar · $ '+v.price, () => {
        if (busy) return;
        busy = true;
        takeVehicle(player, v)
          .then(message => { refresh(); garage(kind); notice.textContent = message; })
          .catch((err: unknown) => { notice.textContent = err instanceof Error ? err.message : 'Não foi possível trocar de veículo.'; })
          .finally(() => { busy = false; });
      });
      b.disabled = inUse;
      body.append(h('div',{class:'venue-row vehicle-row'}, vehicleThumb(v),
        h('div',{class:'vehicle-info'},h('strong',{text:v.name}),h('span',{text:v.about})), b));
    }
  }
  // ---------------------------------------------------------------- pet shop
  const pets = player.pets;
  const petRow = (art: HTMLElement, name: string, about: string, button: HTMLButtonElement) =>
    h('div',{class:'venue-row vehicle-row'}, art, h('div',{class:'vehicle-info'},h('strong',{text:name}),h('span',{text:about})), button);
  const balance = () => h('p',{text:'Saldo · $ '+Math.floor(player.dinheiro)});
  /** Paga `price` se o saldo der; avisa se não der. */
  const pay = (price: number): boolean => {
    if (player.dinheiro < price) { notice.textContent='Saldo insuficiente.'; return false; }
    player.dinheiro -= price;
    trackMission(player, 'compra', 1);
    return true;
  };
  function petShelf() {
    body.replaceChildren(balance());
    for (const pet of PETS) {
      const owned = ownsPet(pets, pet.id);
      const b = action(owned ? 'Já é seu' : 'Levar para casa · $ '+pet.price, () => {
        if (!pay(pet.price)) return;
        adoptPet(pets, pet.id, Date.now());
        savePlayer(player); refresh(); petShelf();
        notice.textContent = pet.defaultName+' foi para a sua casa. Compre comida antes de sair!';
      });
      b.disabled = owned;
      body.append(petRow(petThumb(pet.id), pet.species, pet.about, b));
    }
  }
  function foodShelf() {
    body.replaceChildren(balance());
    if (!pets.owned.length) body.append(h('p',{text:'Você ainda não tem nenhum bicho. A comida fica guardada para quando tiver.'}));
    for (const food of PET_FOODS) {
      const b = action('Comprar · $ '+food.price, () => {
        if (pets.food[food.id] >= 99) { notice.textContent='A despensa já está cheia desse item.'; return; }
        if (!pay(food.price)) return;
        pets.food[food.id] += 1;
        savePlayer(player); refresh(); foodShelf();
        notice.textContent = food.name+' na despensa: '+pets.food[food.id]+'.';
      });
      body.append(petRow(foodIcon(food.id), food.name+' · você tem '+pets.food[food.id], food.about, b));
    }
  }
  function petItemShelf() {
    body.replaceChildren(balance());
    for (const item of PET_ITEMS) {
      // Móvel de pet é peça da casa: vai para o baú e é posto no quarto pelo Baú, como os outros.
      const owned = pets.items.some(i => i.id === item.id) || ownsFurniture(loadHouse(), item.id);
      const b = action(owned ? 'Já está na sua casa' : 'Comprar · $ '+item.price, () => {
        // O save é relido na hora: outra aba pode ter mexido no baú.
        const house = loadHouse();
        if (ownsFurniture(house, item.id) || house.chest.length >= HOUSE.maxChest) { petItemShelf(); return; }
        if (!pay(item.price)) return;
        house.chest.push(item.id);
        savePlayer(player); saveHouse(house); pushHouse(house); refresh(); petItemShelf();
        notice.textContent = item.name+' comprado e guardado no baú. No quarto, abra o Baú para colocar.';
      });
      b.disabled = owned;
      body.append(petRow(h('img',{class:'pet-thumb',src:petItemUrl(item.id),alt:''}), item.name, item.about, b));
    }
  }
  // ---------------------------------------------------------------- agentes e shows
  const city = buildCity(0);
  const venueName = (id: string) => city.places.find(p => p.id === id)?.name ?? 'Palco';
  const when = (at: number) => new Date(at).toLocaleString('pt-BR', { timeZone: GAME_TIME_ZONE, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const section = (text: string) => h('h3', { class: 'venue-section', text });
  /** Agência: agente atual, mensalidade, shows de hoje para agendar, agenda e outros agentes. */
  function agency() {
    const now = Date.now();
    const agent = currentAgent(player);
    const due = feeDue(player, now);
    body.replaceChildren(
      h('div', { class: 'agent-card current' },
        h('strong', { text: `Seu agente: ${agent.name} · ${agent.office}` }),
        h('span', { text: agent.about }),
        h('small', { text: `Comissão ${Math.round(agent.comissao * 100)}% do cachê` + (agent.semanal ? ` · mensalidade $ ${agent.semanal}/semana` : ' · sem mensalidade') })),
    );
    if (due) {
      body.append(h('p', { class: 'agent-due', text: `Mensalidade atrasada: $ ${due}. Sem pagar, ${agent.name} não marca shows novos.` }),
        action(`Pagar $ ${due}`, () => { const err = payFee(player); notice.textContent = err ?? 'Mensalidade em dia.'; if (!err) { savePlayer(player); refresh(); agency(); } }));
    }
    // Shows de hoje: o agente oferece as categorias dele (a Marina às vezes arruma um bar).
    body.append(section('Shows disponíveis'));
    const date = h('input', { type: 'datetime-local', 'aria-label': 'Data e hora do show' });
    const next = new Date(now + 120_000);
    date.value = new Date(+next - next.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    body.append(h('label', { class: 'venue-field' }, h('span', { text: 'Quando' }), date));
    for (const cat of offeredCategories(player, missionDay(now))) {
      const def = SHOW_DEFS[cat];
      const fame = Math.floor(player.career.fama[cat]);
      const b = action('Agendar', () => {
        if (feeDue(player)) { notice.textContent = 'Pague a mensalidade do agente primeiro.'; return; }
        const at = Date.parse(date.value);
        if (!(at > Date.now())) { notice.textContent = 'Escolha um horário futuro.'; return; }
        if (career.gigs.some(g => !g.paid && Math.abs(g.at - at) < 30 * 60_000)) { notice.textContent = 'Você já tem um show perto desse horário.'; return; }
        if (career.gigs.filter(g => !g.paid).length >= 5) { notice.textContent = 'A agenda está cheia: faça os shows marcados primeiro.'; return; }
        career.gigs.push({ name: `${def.label} em ${venueName(def.venue)}`, at, paid: false, categoria: cat, local: def.venue });
        savePlayer(player); agency(); notice.textContent = `Show marcado em ${venueName(def.venue)}, ${when(at)}.`;
      });
      body.append(h('div', { class: 'venue-row agent-offer' },
        h('div', { class: 'vehicle-info' }, h('strong', { text: `${def.label} · ${venueName(def.venue)}` }),
          h('span', { text: `Cachê a partir de $ ${def.cache} · gasta ${def.energia} de energia · fama na categoria ${fame}/100` })), b));
    }
    const upcoming = career.gigs.filter(g => !g.paid).sort((a, b) => a.at - b.at);
    body.append(section('Sua agenda'));
    if (!upcoming.length) body.append(h('p', { text: 'Nenhum show marcado.' }));
    for (const gig of upcoming) body.append(h('p', { class: 'agent-gig', text: `${gig.name} · ${when(gig.at)}` + (gig.at <= now ? ' · já pode tocar: vá até o palco' : '') }));
    // Outros agentes: abrem bares, boates e o palco grande.
    body.append(section('Outros agentes'));
    for (const a of AGENTS.filter(x => x.id !== agent.id)) {
      const locked = player.nivel < a.nivel;
      const cost = a.contrato + a.semanal;
      const b = action(locked ? `Nível ${a.nivel}` : `Contratar · $ ${cost}`, () => {
        const err = hireAgent(player, a.id);
        notice.textContent = err ?? `${a.name} agora é seu agente!`;
        if (!err) { savePlayer(player); refresh(); agency(); }
      });
      b.disabled = locked;
      body.append(h('div', { class: 'venue-row agent-card' },
        h('div', { class: 'vehicle-info' }, h('strong', { text: `${a.name} · ${a.office}` }),
          h('span', { text: a.about }),
          h('small', { text: `Shows: ${a.categorias.map(c => SHOW_DEFS[c].label).join(', ')} · comissão ${Math.round(a.comissao * 100)}%` + (a.semanal ? ` · $ ${a.semanal}/semana` : '') })), b));
    }
  }
  /** Palco: shows marcados para este local. Na hora, sobe ao palco (energia + carisma opcional) e recebe o relatório. */
  function stage() {
    const now = Date.now();
    const gigs = career.gigs.filter(g => !g.paid && g.local === place.id).sort((a, b) => a.at - b.at);
    body.replaceChildren();
    if (!gigs.length) {
      body.append(h('p', { text: `Nenhum show seu marcado em ${place.name}. Marque com seu agente na Agência Panorama.` }));
      return;
    }
    for (const gig of gigs) {
      const def = SHOW_DEFS[gig.categoria];
      if (gig.at > now) { body.append(h('p', { class: 'agent-gig', text: `${gig.name} · ${when(gig.at)} · ainda não começou` })); continue; }
      const max = Math.min(MAX_CHARISMA_BET, Math.floor(player.stats.carisma));
      const bet = h('input', { type: 'range', min: 0, max, value: Math.min(10, max), 'aria-label': 'Carisma investido' });
      const betLabel = h('span');
      const showBet = () => { betLabel.textContent = `Carisma investido: ${bet.value} (+${bet.value}% cachê)`; };
      bet.oninput = showBet; showBet();
      const play = action(`Subir ao palco · ${def.energia} de energia`, () => {
        const instrument = game.character?.instrumento ?? 'guitarra';
        const result = performShow(player, gig.categoria, Number(bet.value), player.afinidade[instrument].nivel);
        if (typeof result === 'string') { notice.textContent = result; return; }
        gig.paid = true;
        savePlayer(player); refresh();
        body.replaceChildren(h('div', { class: 'show-report' },
          h('strong', { text: `${gig.name}: show feito! 🎸` }),
          h('span', { text: `Cachê bruto $ ${result.bruto} · comissão do agente $ ${result.comissao}` }),
          h('span', { class: 'show-net', text: `Você recebeu $ ${result.liquido} · +${result.xp} XP` }),
          h('span', { text: `Fama em ${def.label}: +${result.fama} · energia −${result.energia}` + (result.carisma ? ` · carisma −${result.carisma}` : '') })));
        notice.textContent = '';
      });
      play.classList.add('room-info-confirm');
      body.append(h('div', { class: 'show-ready' }, h('strong', { text: gig.name }), betLabel, bet, play));
    }
  }
  /** Balcão da lanchonete: bebidas que dão energia, guardadas na mochila. */
  function counter() {
    body.replaceChildren(h('p', { text: `Saldo · $ ${Math.floor(player.dinheiro)} · energia ${Math.floor(player.stats.energia)}/100. As bebidas vão para a mochila: tome quando quiser clicando na barra de energia.` }));
    for (const d of DRINKS) {
      const buy = action(`Comprar · $ ${d.price}`, () => {
        const err = buyDrink(player, d.id);
        if (err) { notice.textContent = err; return; }
        savePlayer(player); refresh(); counter(); notice.textContent = `${d.name} na mochila (${player.bebidas[d.id]}).`;
      });
      const now = action('Beber agora', () => {
        const err = drink(player, d.id);
        if (err) { notice.textContent = err; return; }
        savePlayer(player); refresh(); counter(); notice.textContent = `${d.name}: +${d.energia} de energia.`;
      });
      now.disabled = player.bebidas[d.id] <= 0;
      const extra = d.extra ? ` · +${d.extra.value} ${d.extra.stat}` : '';
      body.append(h('div', { class: 'venue-row vehicle-row' }, drinkIcon(d.id),
        h('div', { class: 'vehicle-info' }, h('strong', { text: `${d.name} · na mochila: ${player.bebidas[d.id]}` }), h('span', { text: `+${d.energia} de energia${extra}. ${d.about}` })),
        h('div', { class: 'drink-buttons' }, buy, now)));
    }
  }
  function studio(record: boolean) {
    // No estúdio a música do lugar abaixa para o ensaio e a gravação ficarem limpos.
    duckMusic(true);
    dialog.classList.toggle('recording-booth',record);
    if (record) dialog.style.setProperty('--booth-art', 'url("' + assetUrl('places/estudio.png') + '")');
    const take: number[]=[];
    const times: number[]=[];
    let firstNote = 0;
    body.replaceChildren(h('p',{text:record?'Produtor: entre na cabine, dê um nome à faixa e toque sua melodia.':'Escolha um instrumento para começar o ensaio.'}));
    const name=h('input',{placeholder:'Nome da música',maxlength:48,'aria-label':'Nome da música'});
    if (record) body.append(name);
    else {
      const select=h('select',{'aria-label':'Instrumento'},...INSTRUMENTS.map(([id,label])=>h('option',{value:id,text:label})));
      select.value=game.character?.instrumento ?? 'guitarra';
      body.append(select, action('Iniciar ensaio',()=>{finishPractice(); if(isInstrument(select.value)) practice=select.value; started=performance.now();notice.textContent='Ensaio em andamento · a afinidade aumenta com o tempo.';}));
    }
    const keys=h('div',{class:'studio-keys'});
    notes.forEach((label,i)=>keys.append(action(label,()=>{
      if (!record && !practice) {notice.textContent='Inicie o ensaio primeiro.';return;}
      tone(i);
      if(record && take.length<128) {
        if (!take.length) firstNote = performance.now();
        times.push((performance.now()-firstNote)/1000);
        take.push(i);
        notice.textContent=take.length+' notas gravadas';
      }
    }))); body.append(keys);
    if(record) {
      body.append(action('Salvar gravação',()=>{
        if(!name.value.trim() || !take.length){notice.textContent='Dê um nome e toque pelo menos uma nota.';return;}
        career.songs.push({id:'e'+Date.now().toString(36),name:name.value.trim().slice(0,48),notes:take.slice(),times:times.slice(),createdAt:Date.now()});savePlayer(player);studio(true);notice.textContent='Faixa salva.';
      }));
      for(const song of career.songs) body.append(action('▶ '+song.name,()=>{silence();song.notes.forEach((n,i)=>tone(n,song.times?.[i] ?? i*.28));}));
    }
  }
  /** Produção profissional (GDD 14): paga em dinheiro padrão; a faixa mantém título e histórico. */
  function produce() {
    duckMusic(true);
    const songs = career.songs;
    body.replaceChildren(h('p', { text: songs.length
      ? `Escolha uma faixa da sua biblioteca. A produção custa $ ${LIBRARY.proPrice}, não gasta criatividade e deixa a música profissional: mais cachê nos shows (+5% por faixa, até +20%) e streaming 1,5×.`
      : 'Sua biblioteca está vazia. Crie uma música no laptop do quarto ou grave na cabine.' }));
    for (const song of [...songs].reverse()) {
      const pro = song.quality === 'pro';
      const b = action(pro ? 'Profissional ✓' : `Produzir · $ ${LIBRARY.proPrice}`, () => {
        const err = produceSong(player, song.id!);
        if (err) { notice.textContent = err; return; }
        savePlayer(player);
        notice.textContent = `"${song.name}" agora tem produção profissional!`;
        produce();
      });
      b.disabled = pro || player.dinheiro < LIBRARY.proPrice;
      body.append(h('div', { class: 'venue-row vehicle-row' },
        h('div', { class: 'vehicle-info' }, h('strong', { text: song.name }), h('span', { text: `${genreLabel(song.genre)} · ${pro ? 'profissional' : 'independente'}` })), b));
    }
  }
  /**
   * Atividades do lugar e missões do morador (side quests): o que fazer aqui, quanto custa de energia,
   * o que rende, e as missões com história, progresso e recompensa.
   */
  function activities() {
    duckMusic(false);
    const now = Date.now();
    const acts = activitiesAt(place.kind).map((a) => {
      const wait = activityWait(player, a, now);
      const b = action(wait ? `Volte em ${wait} min` : `Fazer · −${a.energia} energia`, () => {
        const r = doActivity(player, a.id);
        if (typeof r === 'string') { notice.textContent = r; return; }
        savePlayer(player); refresh();
        const parts = [`${a.name}: +${a.xp} XP`];
        if (r.money) parts.push(`+$ ${r.money}`);
        for (const [k, v] of Object.entries(a.stats ?? {})) parts.push(`+${v} ${k}`);
        notice.textContent = parts.join(' · ') + (r.lucky ? ` · ${r.lucky}` : '') + (r.quests.length ? ` · Missão pronta: ${r.quests.map((q) => q.title).join(', ')}!` : '');
        activities();
      });
      b.classList.add('room-info-confirm');
      b.disabled = wait > 0 || player.stats.energia < a.energia;
      return h('div', { class: 'act-row' },
        h('div', { class: 'act-text' }, h('strong', { text: a.name }), h('span', { text: a.about }), h('small', { text: rewardText(a) + (a.lucky ? ' · chance de bônus' : '') })), b);
    });
    const quests = questsAt(place.kind).map((q) => {
      const st = questStatus(player, q);
      const prog = player.cidade.progresso[q.id] ?? {};
      const steps = Object.entries(q.needs).map(([id, n]) => {
        const act = ACTIVITIES.find((x) => x.id === id);
        const done = st === 'done' ? n : Math.min(n, prog[id] ?? 0);
        const bar = h('div', { class: 'act-bar' }, h('div'));
        (bar.firstElementChild as HTMLElement).style.width = `${(done / n) * 100}%`;
        return h('li', {}, h('span', { text: `${act?.name ?? id} · ${done}/${n}` }), bar);
      });
      const card = h('div', { class: `quest-card ${st}` },
        h('div', { class: 'quest-head' }, h('span', { class: 'quest-giver', text: q.giver }), h('span', { class: 'quest-state', text: st === 'done' ? 'Entregue ✓' : st === 'ready' ? 'Pronta!' : st === 'locked' ? 'Em breve' : 'Em andamento' })),
        h('strong', { text: q.title }),
        h('p', { text: st === 'locked' ? (q.after ? `Termine "${SIDE_QUESTS.find((x) => x.id === q.after)?.title}" para liberar.` : 'Ainda não liberada.') : q.story }),
        st === 'locked' ? '' : h('ul', { class: 'quest-steps' }, ...steps),
        h('small', { class: 'quest-reward', text: `Recompensa: ${rewardText(q.reward)}` }));
      if (st === 'ready') {
        const b = action('Entregar e receber', () => {
          const err = claimQuest(player, q.id);
          if (err) { notice.textContent = err; return; }
          savePlayer(player); refresh();
          notice.textContent = `${q.giver}: "Valeu demais!" · ${rewardText(q.reward)}`;
          activities();
        });
        b.classList.add('room-info-confirm');
        card.append(b);
      }
      return card;
    });
    body.replaceChildren(
      h('p', { class: 'act-intro', text: `Energia: ${Math.floor(player.stats.energia)}/100. Cada atividade tem um tempo de espera para repetir.` }),
      ...acts,
      quests.length ? h('h3', { class: 'act-title', text: 'Missões da cidade' }) : '',
      ...quests);
  }
  const stations: {x:number;label:string;open:()=>void}[]=[];
  const station=(x:number,label:string,fn:()=>void)=>stations.push({x,label,open:()=>{title.textContent=label;notice.textContent='';fn();dialog.showModal();}});
  if(place.kind==='pets'){station(560,'Pets',petShelf);station(890,'Comida',foodShelf);station(1255,'Móveis de pet',petItemShelf);}
  else if(place.kind==='bicicletas')station(875,'Bicicletas',()=>garage('bike'));
  else if(place.kind==='veiculos'){station(700,'Carros',()=>garage('carro'));station(1230,'Motos',()=>garage('moto'));}
  else if(stock.length) {
    const groups=place.kind==='decoracao'?[['parede','piso'],['mesa','cama']]:place.kind==='instrumentos'?[['instrumento'],['amp']]:[['top','outer'],['bottom','shoes']];
    const labels=place.kind==='decoracao'?['Revestimentos','Móveis']:place.kind==='instrumentos'?['Instrumentos','Amplificadores']:['Camisetas e jaquetas','Calças e calçados'];
    groups.forEach((slots,i)=>station(540+i*510,labels[i]!,()=>shelf(stock.filter(p=>slots.includes(p.slot)))));
  }
  if(place.kind==='agencia')station(1100,'Agentes e shows',agency);
  if(place.kind==='estudio'){station(540,'Ensaiar instrumentos',()=>studio(false));station(835,'Mesa de produção · faixas profissionais',produce);station(1130,'Produtor · cabine de gravação',()=>studio(true));}
  // Todo palco da cidade recebe os shows marcados para ele (garagem, bar, boate, palco grande).
  if(place.kind==='show')station(800,'Palco · seus shows',stage);
  if(place.kind==='lanchonete')station(900,'Balcão · bebidas',counter);
  // Atividades e missões do morador, em todo lugar da cidade (num ponto livre do cenário).
  const ACT_X: Record<Place['kind'], number> = { academia: 940, skate: 900, lanchonete: 1350, show: 1300, decoracao: 1380, instrumentos: 1380, roupas: 1380,
    agencia: 600, estudio: 1400, veiculos: 960, bicicletas: 1300, pets: 1450 };
  const giver = questsAt(place.kind)[0]?.giver;
  station(ACT_X[place.kind], giver ? `Atividades · ${giver}` : 'Atividades', activities);
  return {dialog,stations,close(){finishPractice();silence();}};
}
