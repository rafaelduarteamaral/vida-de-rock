// Idiomas do jogo: português (o texto do código), inglês e espanhol.
// O jogo é escrito em português; em outro idioma, um tradutor troca o texto na hora em que ele aparece:
// textos da tela (DOM), placeholders e rótulos, o que é desenhado no canvas (cidade, popups) e as
// janelas de confirmação. O catálogo (public/i18n/<idioma>.json) é gerado por tools/i18n-build.mjs a
// partir de tools/i18n/textos.json; textos com variáveis viram modelos ("Nível {0}" -> "Level {0}").
// Conteúdo dos jogadores (chat, nomes) fica em elementos com translate="no" e não é traduzido.

export type Lang = 'pt' | 'en' | 'es';
export const LANGS: readonly { id: Lang; label: string; flag: string }[] = [
  { id: 'pt', label: 'Português', flag: '🇧🇷' },
  { id: 'en', label: 'English', flag: '🇺🇸' },
  { id: 'es', label: 'Español', flag: '🇪🇸' },
];
const KEY = 'rockvita:idioma';

function detect(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'pt' || saved === 'en' || saved === 'es') return saved;
  } catch { /* sem armazenamento */ }
  const nav = (navigator.language || 'pt').toLowerCase();
  return nav.startsWith('es') ? 'es' : nav.startsWith('en') ? 'en' : 'pt';
}

export let lang: Lang = detect();

/** Localidade de datas e números do idioma escolhido. */
export const LOCALE = lang === 'en' ? 'en-US' : lang === 'es' ? 'es-ES' : 'pt-BR';

// Datas e números: o código pede 'pt-BR'; em outro idioma, vira a localidade dele. Feito já ao
// carregar este módulo (importado antes dos outros), porque vários formatadores são criados no início.
if (lang !== 'pt') {
  const fix = (loc: unknown): unknown => (loc === 'pt-BR' ? LOCALE : loc);
  const D = Intl.DateTimeFormat, N = Intl.NumberFormat;
  const DateFmt = function (loc?: string | string[], opts?: Intl.DateTimeFormatOptions) { return new D(fix(loc) as string, opts); } as unknown as typeof Intl.DateTimeFormat;
  DateFmt.supportedLocalesOf = D.supportedLocalesOf;
  const NumFmt = function (loc?: string | string[], opts?: Intl.NumberFormatOptions) { return new N(fix(loc) as string, opts); } as unknown as typeof Intl.NumberFormat;
  NumFmt.supportedLocalesOf = N.supportedLocalesOf;
  Intl.DateTimeFormat = DateFmt;
  Intl.NumberFormat = NumFmt;
  const proto = Date.prototype;
  const { toLocaleString, toLocaleDateString, toLocaleTimeString } = proto;
  proto.toLocaleString = function (loc?: string | string[], opts?: Intl.DateTimeFormatOptions) { return toLocaleString.call(this, fix(loc) as string, opts); };
  proto.toLocaleDateString = function (loc?: string | string[], opts?: Intl.DateTimeFormatOptions) { return toLocaleDateString.call(this, fix(loc) as string, opts); };
  proto.toLocaleTimeString = function (loc?: string | string[], opts?: Intl.DateTimeFormatOptions) { return toLocaleTimeString.call(this, fix(loc) as string, opts); };
  const numLocale = Number.prototype.toLocaleString;
  Number.prototype.toLocaleString = function (loc?: string | string[], opts?: Intl.NumberFormatOptions) { return numLocale.call(this, fix(loc) as string, opts); };
}

/** Troca o idioma: guarda a escolha e recarrega o jogo já no idioma novo. */
export function setLang(next: Lang): void {
  try { localStorage.setItem(KEY, next); } catch { /* sem armazenamento */ }
  location.reload();
}

interface Catalog { exact: Record<string, string>; patterns: [string, string][] }
const exact = new Map<string, string>();
const patterns: { re: RegExp; to: string }[] = [];
/** Trechos com várias palavras, do maior para o menor, para traduzir frases montadas no código. */
let phrases: [string, string][] = [];
const memo = new Map<string, string>();

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function translateCore(text: string, depth = 0): string | null {
  const hit = exact.get(text);
  if (hit !== undefined) return hit;
  for (const p of patterns) {
    const m = p.re.exec(text);
    if (!m) continue;
    // As partes variáveis também podem ser textos do jogo (ex.: nome de um lugar).
    return p.to.replace(/\{(\d+)\}/g, (_, i: string) => {
      const part = m[Number(i) + 1] ?? '';
      if (depth >= 4 || !part.trim()) return part;
      const core = part.trim();
      const tr = translateCore(core, depth + 1);
      return tr === null ? part : part.slice(0, part.indexOf(core)) + tr + part.slice(part.indexOf(core) + core.length);
    });
  }
  return null;
}

/** Traduz um texto (com memória). Devolve o próprio texto quando não há tradução. */
export function t(text: string): string {
  if (lang === 'pt' || !text) return text;
  const cached = memo.get(text);
  if (cached !== undefined) return cached;
  const lead = text.match(/^\s*/)![0];
  const trail = text.match(/\s*$/)![0];
  const core = text.trim();
  let out = core ? translateCore(core) : core;
  if (out === null) {
    // Frases montadas: tenta por partes separadas por " · ", " — ", quebras de linha e ": ".
    for (const sep of [' · ', ' — ', '\n', ': ', '. ']) {
      if (!core.includes(sep)) continue;
      const parts = core.split(sep);
      const done = parts.map((part) => translateCore(part.trim()) ?? null);
      if (done.some((d) => d !== null)) { out = parts.map((part, i) => done[i] ?? part).join(sep); break; }
    }
  }
  if (out === null) {
    // Último recurso: troca os trechos conhecidos (com duas palavras ou mais) dentro do texto.
    let s = core;
    for (const [from, to] of phrases) if (s.includes(from)) s = s.split(from).join(to);
    out = s;
  }
  const result = lead + out + trail;
  if (memo.size > 5000) memo.clear();
  memo.set(text, result);
  return result;
}

// ------------------------------------------------------------------ aplicação na tela

const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'] as const;
const LEGAL = /^\/(termos|privacidade)\.html$/;

const skipped = (el: Element | null): boolean => Boolean(el?.closest('[translate="no"], script, style, textarea, code'));

function translateText(node: Text): void {
  const v = node.nodeValue;
  if (!v || !/[A-Za-zÀ-ÿ]/.test(v) || skipped(node.parentElement)) return;
  const tr = t(v);
  if (tr !== v) node.nodeValue = tr;
}

function translateElement(el: Element): void {
  if (skipped(el)) return;
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (v && /[A-Za-zÀ-ÿ]/.test(v)) { const tr = t(v); if (tr !== v) el.setAttribute(a, tr); }
  }
  // Termos e privacidade têm uma versão em cada idioma.
  if (el instanceof HTMLAnchorElement) {
    const href = el.getAttribute('href') ?? '';
    if (LEGAL.test(href)) el.setAttribute('href', href.replace('.html', `.${lang}.html`));
  }
}

function translateTree(root: Node): void {
  if (root.nodeType === Node.TEXT_NODE) { translateText(root as Text); return; }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE) {
    if (skipped(root as Element)) return;
    translateElement(root as Element);
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) => (n.nodeType === Node.ELEMENT_NODE && (n as Element).getAttribute('translate') === 'no' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) translateText(n as Text);
    else translateElement(n as Element);
  }
}

function patchCanvas(): void {
  const proto = CanvasRenderingContext2D.prototype;
  const fill = proto.fillText, stroke = proto.strokeText, measure = proto.measureText;
  proto.fillText = function (text: string, ...rest: [number, number, number?]) { return fill.call(this, t(String(text)), ...rest); };
  proto.strokeText = function (text: string, ...rest: [number, number, number?]) { return stroke.call(this, t(String(text)), ...rest); };
  proto.measureText = function (text: string) { return measure.call(this, t(String(text))); };
  const confirm = window.confirm.bind(window), alert = window.alert.bind(window);
  window.confirm = (msg?: string) => confirm(msg === undefined ? msg : t(String(msg)));
  window.alert = (msg?: string) => alert(msg === undefined ? msg : t(String(msg)));
}

/** Carrega o catálogo do idioma e liga o tradutor. Em português não faz nada. */
export async function initI18n(): Promise<void> {
  document.documentElement.lang = lang === 'pt' ? 'pt-BR' : lang;
  if (lang === 'pt') return;
  try {
    const res = await fetch(`/i18n/${lang}.json`, { cache: 'no-cache' });
    const cat = (await res.json()) as Catalog;
    for (const [k, v] of Object.entries(cat.exact)) exact.set(k, v);
    for (const [from, to] of cat.patterns) {
      const re = new RegExp('^' + from.split(/\{\d+\}/).map(escapeRe).join('(.+?)') + '$', 's');
      // O modelo de destino usa a ordem das variáveis do modelo de origem.
      patterns.push({ re, to });
    }
    // Modelos mais específicos (mais texto fixo) primeiro.
    patterns.sort((a, b) => b.re.source.replace(/\(\.\+\?\)/g, '').length - a.re.source.replace(/\(\.\+\?\)/g, '').length);
    phrases = [...exact.entries()].filter(([k]) => k.split(' ').length >= 2 && k.length >= 8).sort((a, b) => b[0].length - a[0].length);
  } catch {
    return; // sem catálogo: o jogo segue em português
  }
  patchCanvas();
  document.title = t(document.title);
  translateTree(document.body);
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'characterData') translateText(r.target as Text);
      else if (r.type === 'attributes') translateElement(r.target as Element);
      else r.addedNodes.forEach(translateTree);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS, 'href'] });
}
