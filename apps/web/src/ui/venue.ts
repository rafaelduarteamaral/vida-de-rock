import { PRODUCTS, INSTRUMENTS, VEHICLES, PETS, PET_FOODS, PET_ITEMS, adoptPet, ownsPet, type VehicleKind, addPractice, isInstrument, type InstrumentId, type Place, type PlayerState, type Product } from '@vida-musical/shared';
import { h } from '../core/dom';
import { savePlayer, saveCharacter } from '../core/save';
import type { Game } from '../core/scene';
import { assetUrl } from '../core/assets';
import { foodIcon, petItemUrl, petThumb } from './pet-art';
import { currentVehicle, ownsVehicle, takeVehicle, vehicleThumb } from './vehicles';

const notes = ['Dó','Ré','Mi','Fá','Sol','Lá','Si','Dó ↑'];
const frequencies = [261.63,293.66,329.63,349.23,392,440,493.88,523.25];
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
  let sound: AudioContext | undefined;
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
  function silence() { if (sound) void sound.close(); sound = undefined; }
  dialog.onclose = () => { finishPractice(); silence(); dialog.classList.remove('recording-booth'); };
  function tone(n: number, delay = 0) {
    sound ??= new AudioContext();
    void sound.resume();
    const osc = sound.createOscillator(), gain = sound.createGain();
    const t = sound.currentTime + delay;
    const waves: Record<InstrumentId, OscillatorType> = { baixo:'triangle', guitarra:'sawtooth', violao:'triangle', teclado:'sine', vocal:'sine', bateria:'triangle' };
    osc.type = waves[practice ?? 'teclado'];
    osc.frequency.value = frequencies[n]! * (practice === 'baixo' ? .5 : 1);
    if (practice === 'bateria') osc.frequency.exponentialRampToValueAtTime(45,t+.12);
    gain.gain.setValueAtTime(.001,t); gain.gain.exponentialRampToValueAtTime(.16,t+.015);
    gain.gain.exponentialRampToValueAtTime(.001,t+.38);
    osc.connect(gain); gain.connect(sound.destination); osc.start(t); osc.stop(t+.4);
  }
  function shelf(items: Product[]) {
    body.replaceChildren();
    for (const item of items) {
      const owned = career.owned.includes(item.id);
      const equipped = career.equipped[item.slot] === item.value;
      const b = action(equipped ? 'Em uso' : owned ? 'Equipar' : 'Comprar · $ '+item.price, () => {
        if (!owned && player.dinheiro < item.price) { notice.textContent='Saldo insuficiente.'; return; }
        if (!owned) { player.dinheiro -= item.price; career.owned.push(item.id); }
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
      body.append(h('div',{class:'venue-row'},h('strong',{text:item.name}),b));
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
      const owned = pets.items.some(i => i.id === item.id);
      const b = action(owned ? 'No seu quarto' : 'Comprar · $ '+item.price, () => {
        if (!pay(item.price)) return;
        pets.items.push({ id: item.id, x: item.homeX });
        savePlayer(player); refresh(); petItemShelf();
        notice.textContent = item.name+' entregue no seu quarto. Clique na peça para mudar de lugar.';
      });
      b.disabled = owned;
      body.append(petRow(h('img',{class:'pet-thumb',src:petItemUrl(item.id),alt:''}), item.name, item.about, b));
    }
  }
  function agency() {
    body.replaceChildren(h('p',{text:'Sou a Marina, sua agente. Escolha uma apresentação e marque o horário no Palco da Praça da Sé.'}));
    const date = h('input',{type:'datetime-local','aria-label':'Data e hora'});
    const next = new Date(Date.now()+120000);
    date.value = new Date(+next-next.getTimezoneOffset()*60000).toISOString().slice(0,16);
    body.append(date);
    for (const name of ['Show autoral','Evento acústico']) body.append(action('Agendar '+name,()=>{
      const at = Date.parse(date.value);
      if (!(at>Date.now())) {notice.textContent='Escolha um horário futuro.';return;}
      if (career.gigs.some(g=>!g.paid && Math.abs(g.at-at)<60000)) {notice.textContent='Já há uma apresentação nesse horário.';return;}
      career.gigs.push({name,at,paid:false});savePlayer(player);agency();notice.textContent='Apresentação agendada.';
    }));
    for (const gig of career.gigs) body.append(h('p',{text: gig.name+' · '+new Date(gig.at).toLocaleString('pt-BR')+(gig.paid?' · Realizado':'')}));
  }
  function stage() {
    body.replaceChildren();
    for (const gig of career.gigs.filter(g=>!g.paid)) {
      const b=action(gig.name+' · '+new Date(gig.at).toLocaleString('pt-BR'),()=>{
        if (Date.now()<gig.at) {notice.textContent='A apresentação ainda não começou.';return;}
        gig.paid=true;player.dinheiro+=150;savePlayer(player);refresh();stage();notice.textContent='Apresentação realizada · cachê $ 150.';
      });body.append(b);
    }
    if (!body.children.length) body.append(h('p',{text:'Sua agenda está livre.'}));
  }
  function studio(record: boolean) {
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
        career.songs.push({name:name.value.trim(),notes:take.slice(),times:times.slice()});savePlayer(player);studio(true);notice.textContent='Faixa salva.';
      }));
      for(const song of career.songs) body.append(action('▶ '+song.name,()=>{silence();song.notes.forEach((n,i)=>tone(n,song.times?.[i] ?? i*.28));}));
    }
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
  if(place.kind==='agencia')station(1100,'Conversar com Marina',agency);
  if(place.kind==='estudio'){station(540,'Ensaiar instrumentos',()=>studio(false));station(1130,'Produtor · cabine de gravação',()=>studio(true));}
  if(place.id==='2.0')station(800,'Apresentações agendadas',stage);
  return {dialog,stations,close(){finishPractice();silence();}};
}
