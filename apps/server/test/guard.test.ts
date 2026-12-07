import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CHARACTERS, classicLook, grantXp, initialPlayerState, toCharacterConfig } from '@vida-musical/shared';
import { openDb } from '../src/db';
import { Game } from '../src/game';
import { GAIN_LIMITS, allowGains, totalXp } from '../src/guard';

async function setup() {
  let clock = Date.now();
  const db = openDb(':memory:');
  const game = new Game(db, () => clock);
  const { token } = await game.register({ email: 'trava@teste.com', username: 'trava', password: 'senha-secreta' });
  const account = game.accountByToken(token)!;
  const id = game.createCharacter(account, toCharacterConfig(classicLook(), 'Trava')).id;
  const saved = () => game.characterData(id).progress;
  return { db, game, id, saved, tick: (ms: number) => { clock += ms; } };
}
void MAX_CHARACTERS;

test('trava de ganhos: quem joga normal passa; dinheiro e ✦ inventados no console são cortados', async () => {
  const w = await setup();
  const base = w.saved();
  // Primeira vez o balde está cheio: um ganho normal de jogo passa inteiro.
  const normal = structuredClone(base);
  normal.dinheiro += 400;
  grantXp(normal, 300);
  w.game.saveProgress(w.id, normal);
  assert.equal(w.saved().dinheiro, normal.dinheiro);
  assert.equal(totalXp(w.saved()), totalXp(normal));

  // Trapaça: um milhão de dinheiro e 999 ✦ de uma vez.
  w.tick(10_000);
  const cheat = structuredClone(w.saved());
  cheat.dinheiro += 1_000_000;
  cheat.especial += 999;
  grantXp(cheat, 500_000);
  w.game.saveProgress(w.id, cheat);
  const after = w.saved();
  assert.ok(after.dinheiro <= normal.dinheiro + GAIN_LIMITS.dinheiro.cap, `dinheiro ${after.dinheiro}`);
  assert.ok(after.especial <= base.especial + GAIN_LIMITS.especial.cap, `especial ${after.especial}`);
  assert.ok(after.nivel < 15, `nível ${after.nivel}`);

  // Logo em seguida o balde está vazio: quase nada passa.
  w.tick(1000);
  const again = structuredClone(after);
  again.dinheiro += 5000;
  w.game.saveProgress(w.id, again);
  assert.ok(w.saved().dinheiro - after.dinheiro <= GAIN_LIMITS.dinheiro.rate * 2);

  // Com o tempo o balde enche de novo (1 hora: até o teto).
  w.tick(3_600_000);
  const later = structuredClone(w.saved());
  later.dinheiro += 2000;
  w.game.saveProgress(w.id, later);
  assert.equal(w.saved().dinheiro, later.dinheiro);

  // Gastar nunca é limitado.
  const spend = structuredClone(w.saved());
  spend.dinheiro = 0;
  w.game.saveProgress(w.id, spend);
  assert.equal(w.saved().dinheiro, 0);
});

test('trava de ganhos: o que o servidor paga (show, ✦ comprado) passa mesmo com o balde vazio', async () => {
  const w = await setup();
  const p = w.saved();
  // Esvazia o balde de ✦.
  const drain = structuredClone(p);
  drain.especial += 1000;
  w.game.saveProgress(w.id, drain);
  const empty = w.saved();
  // O servidor creditou 500 ✦ (compra): o aparelho soma e salva.
  allowGains(w.db, w.id, { especial: 500 });
  const bought = structuredClone(empty);
  bought.especial += 500;
  w.game.saveProgress(w.id, bought);
  assert.equal(w.saved().especial, empty.especial + 500);
  void initialPlayerState;
});

test('excluir conta: pede a senha certa e apaga conta, personagens e sessões', async () => {
  const w = await setup();
  const account = w.game.characterData(w.id) && (w.db.prepare('SELECT account_id FROM players WHERE id = ?').get(w.id) as unknown as { account_id: string }).account_id;
  await assert.rejects(() => w.game.deleteAccount(account, 'errada'), { status: 403 });
  await w.game.deleteAccount(account, 'senha-secreta');
  assert.equal((w.db.prepare('SELECT COUNT(*) AS n FROM accounts').get() as unknown as { n: number }).n, 0);
  assert.equal((w.db.prepare('SELECT COUNT(*) AS n FROM players').get() as unknown as { n: number }).n, 0);
  assert.equal((w.db.prepare('SELECT COUNT(*) AS n FROM sessions').get() as unknown as { n: number }).n, 0);
});

test('chat: limpa o texto, bloqueia links, mascara palavrões e segura flood', async () => {
  const { Chat, cleanChat } = await import('../src/chat');
  assert.equal(cleanChat('  oi\n\n  galera  '), 'oi galera');
  assert.equal(cleanChat('entra em https://golpe.xyz/premio agora'), 'entra em [link] agora');
  assert.equal(cleanChat('que porra é essa'), 'que ***** é essa');
  assert.equal(cleanChat('cuidado com a puta'), 'cuidado com a ****');
  assert.equal(cleanChat('computador'), 'computador', 'não mascara pedaço de palavra');
  let clock = 1_000_000;
  const chat = new Chat(() => clock);
  const me = { id: 'p1', name: 'Ana' };
  chat.send(me, 'cidade', 'oi');
  assert.throws(() => chat.send(me, 'cidade', 'de novo'), { status: 429 });
  clock += 2000;
  chat.send(me, 'cidade', 'agora vai');
  assert.equal(chat.list('cidade').length, 2);
  assert.throws(() => chat.send(me, 'qualquer', 'x'), { status: 400 });
  clock += 2000;
  chat.send(me, 'geral', 'oi geral');
  assert.equal(chat.list('geral').length, 1);
  assert.throws(() => chat.send(me, 'cidade', '   '), { status: 400 });
  chat.forget(['p1']);
  assert.equal(chat.list('cidade').length, 0);
});

test('convite: quem entra pelo link vira amigo de quem convidou e os dois ganham o prêmio', async () => {
  const { Shows } = await import('../src/shows');
  const db = openDb(':memory:');
  const game = new Game(db);
  const shows = new Shows(db);
  game.onReward = (player, delta, message) => shows.gift(player, delta, message);
  const a = await game.register({ email: 'ana@teste.com', username: 'ana', password: 'senha-secreta' });
  const ana = game.createCharacter(game.accountByToken(a.token)!, toCharacterConfig(classicLook(), 'Ana')).id;
  const code = game.me(ana).friendCode;
  // A Ana não ganha convidando a si mesma (outro personagem da mesma conta).
  const b = await game.register({ email: 'bia@teste.com', username: 'bia', password: 'senha-secreta', invite: code.toLowerCase() });
  const bia = game.createCharacter(game.accountByToken(b.token)!, toCharacterConfig(classicLook(), 'Bia')).id;
  assert.deepEqual(game.friendIds(bia).map((f) => f.name), ['Ana']);
  const forBia = shows.claim(bia);
  const forAna = shows.claim(ana);
  assert.equal(forBia.dinheiro, Game.INVITE_BONUS.dinheiro);
  assert.equal(forAna.dinheiro, Game.INVITE_BONUS.dinheiro);
  // O segundo personagem da Bia não resgata de novo.
  const bia2 = game.createCharacter(game.accountByToken(b.token)!, toCharacterConfig(classicLook(), 'Bia2')).id;
  assert.equal(shows.claim(bia2).dinheiro, 0);
  assert.equal(shows.claim(ana).dinheiro, 0);
});

test('primeiros passos: marcados pelas ações, prêmio uma vez só; personagens antigos pulam', async () => {
  const s = await import('@vida-musical/shared');
  const p = s.initialPlayerState();
  assert.equal(p.tutorial.fim, false);
  // Progresso salvo antes do tutorial existir: pula.
  assert.equal(s.parsePlayerState({ dinheiro: 10 }).tutorial.fim, true);
  assert.ok(s.claimTutorial(p), 'não paga antes de terminar');
  s.markTutorial(p, 'andar');
  s.trackMission(p, 'praticar', 30);
  // Dormir: 5 segundos na cama bastam, mesmo com a energia cheia.
  p.stats.energia = 100;
  s.sleepTick(p, 3, 14);
  assert.ok(!p.tutorial.passos.includes('dormir'));
  s.sleepTick(p, 2.5, 14);
  assert.ok(p.tutorial.passos.includes('dormir'));
  s.trackMission(p, 'viagem', 1);
  const gig = s.todaysGigs(p)[0]!;
  p.stats.energia = 100;
  for (const k of ['criatividade', 'fama'] as const) p.stats[k] = 100;
  assert.equal(typeof s.doGig(p, gig.id), 'object');
  assert.ok(!s.tutorialDone(p), 'falta a primeira música e o primeiro show');
  s.trackMission(p, 'compor', 1);
  s.trackMission(p, 'show', 1);
  assert.ok(s.tutorialDone(p));
  const money = p.dinheiro;
  assert.equal(s.claimTutorial(p), null);
  assert.equal(p.dinheiro >= money + s.TUTORIAL_REWARD.dinheiro, true);
  assert.ok(s.claimTutorial(p), 'segunda vez não paga');
  // Sobrevive a salvar e carregar.
  assert.equal(s.parsePlayerState(JSON.parse(JSON.stringify(p))).tutorial.fim, true);
});

test('abertura com a Marina e os versos da primeira música', async () => {
  const s = await import('@vida-musical/shared');
  const p = s.initialPlayerState();
  assert.equal(p.tutorial.intro, false);
  s.seeTutorialIntro(p);
  assert.equal(s.parsePlayerState(JSON.parse(JSON.stringify(p))).tutorial.intro, true);
  // Quem estava no meio do tutorial antes da abertura existir não volta para a história.
  assert.equal(s.parsePlayerState({ tutorial: { passos: ['andar'], fim: false } }).tutorial.intro, true);
  assert.equal(s.parsePlayerState({ tutorial: { passos: [], fim: false } }).tutorial.intro, false);
  // Os versos só saem na vez da primeira música, uma vez.
  p.stats.criatividade = 5;
  assert.equal(s.giveTutorialVerses(p), false);
  for (const step of ['andar', 'praticar', 'dormir', 'bico'] as const) s.markTutorial(p, step);
  assert.equal(s.nextTutorialStep(p)?.id, 'musica');
  assert.equal(s.giveTutorialVerses(p), true);
  assert.equal(p.stats.criatividade, s.TUTORIAL_VERSES);
  p.stats.criatividade = 0;
  assert.equal(s.giveTutorialVerses(p), false);
  assert.equal(p.stats.criatividade, 0);
});

test('progresso com nível menor é recusado (aparelho que salvou o vazio antes de carregar): nada é apagado', async () => {
  const w = await setup();
  const leveled = structuredClone(w.saved());
  grantXp(leveled, 400);
  leveled.dinheiro += 300;
  w.game.saveProgress(w.id, leveled);
  const before = w.saved();
  assert.ok(before.nivel > 1, `subiu de nível: ${before.nivel}`);
  // O "vazio" do começo (nível 1): recusado com 409 e o salvo continua igual.
  assert.throws(() => w.game.saveProgress(w.id, initialPlayerState()), (err: { status?: number }) => err.status === 409);
  assert.deepEqual(w.saved(), before);
  // O mesmo nível (ou maior) continua sendo salvo normalmente.
  const spend = structuredClone(before);
  spend.dinheiro -= 100;
  w.game.saveProgress(w.id, spend);
  assert.equal(w.saved().dinheiro, before.dinheiro - 100);
  // Reset de propósito (prévia local) passa.
  w.game.saveProgress(w.id, initialPlayerState(), true);
  assert.equal(w.saved().nivel, 1);
});
