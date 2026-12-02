// App "Moderação" do notebook (só para administradores): fila de denúncias do chat, agrupadas por
// quem escreveu, com as decisões (silenciar 24 h / 7 dias, banir do chat, tirar o silêncio, arquivar).
import { h } from '../core/dom';
import { fetchReports, modAction, type ReportGroup } from '../core/net';

interface Ctx { say: (t: string) => void; rerender: () => void }

let reports: ReportGroup[] | null = null;
let error = '';
let loading = false;

const when = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const errorText = (err: unknown): string => (err instanceof Error ? err.message : 'Algo deu errado.');

async function load(ctx: Ctx): Promise<void> {
  if (loading) return;
  loading = true;
  try { reports = await fetchReports(); error = ''; } catch (err) { error = errorText(err); }
  loading = false;
  ctx.rerender();
}

const ACTIONS = [
  ['mute24', 'Silenciar 24 h'], ['mute7d', 'Silenciar 7 dias'], ['ban', 'Banir do chat'], ['unmute', 'Tirar silêncio'], ['dismiss', 'Arquivar'],
] as const;

export function renderModeration(main: HTMLElement, ctx: Ctx): void {
  if (!reports && !error) void load(ctx);
  const refresh = h('button', { type: 'button', class: 'pc-wbtn', text: '↻ Atualizar' });
  refresh.onclick = () => void load(ctx);
  const head = h('div', { class: 'soc-head' },
    h('p', { class: 'pc-intro', text: 'Denúncias do chat, agrupadas por quem escreveu. Três contas diferentes denunciando em 24 h já silenciam a pessoa por 24 h automaticamente.' }),
    refresh);
  if (error) { main.replaceChildren(head, h('p', { class: 'pc-intro', text: error })); return; }
  if (!reports) { main.replaceChildren(head, h('p', { class: 'pc-intro', text: 'Carregando denúncias…' })); return; }
  if (!reports.length) { main.replaceChildren(head, h('p', { class: 'soc-empty', text: 'Nenhuma denúncia aberta. A cidade está tranquila. 🎸' })); return; }
  const now = Date.now();
  main.replaceChildren(head, h('ul', { class: 'soc-list' }, ...reports.map((g) => {
    const muted = g.mutedUntil > now ? (g.mutedUntil > now + 365 * 86_400_000 ? 'banido do chat' : `silenciado até ${when.format(g.mutedUntil)}`) : '';
    const buttons = ACTIONS.map(([action, label]) => {
      const b = h('button', { type: 'button', class: action === 'ban' ? 'soc-danger' : '', text: label });
      b.onclick = async () => {
        if (action === 'ban' && !confirm(`Banir ${g.name} do chat? Ele não poderá mais escrever.`)) return;
        b.disabled = true;
        try { await modAction(g.targetId, action); ctx.say(`${g.name}: ${label.toLowerCase()} feito.`); await load(ctx); }
        catch (err) { ctx.say(errorText(err)); b.disabled = false; }
      };
      return b;
    });
    return h('li', { class: 'soc-card' },
      h('div', { class: 'soc-row' }, h('strong', { text: g.name, translate: 'no' }),
        h('span', { class: 'pc-badge hot', text: `${g.reporters} ${g.reporters === 1 ? 'pessoa' : 'pessoas'} · ${g.reports} denúncias` }),
        muted ? h('span', { class: 'pc-badge', text: muted }) : ''),
      h('ul', { class: 'soc-quotes' }, ...g.messages.map((m) => h('li', {},
        h('q', { text: m.text, translate: 'no' }), h('small', { text: `${m.reason} · ${m.channel} · ${when.format(m.at)}` })))),
      h('div', { class: 'soc-actions' }, ...buttons));
  })));
}
