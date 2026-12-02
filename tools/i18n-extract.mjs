// Extrai os textos do jogo (em português) para o catálogo de tradução.
// Um leitor simples de TypeScript acha os textos fixos ('Entrar') e os textos com variáveis
// (`Nível ${n}` vira o modelo "Nível {0}"), pulando comentários, expressões regulares e chaves internas.
// Gera tools/i18n/textos.json com a lista, sem duplicatas.
// Uso: node tools/i18n-extract.mjs
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIRS = ['apps/web/src', 'packages/shared/src', 'apps/server/src'];
// Arquivos sem texto de tela (desenhos de ícones em letras, etc.).
const SKIP_FILES = /interaction-icon\.ts$/;

function* files(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else if (e.name.endsWith('.ts') && !e.name.endsWith('.d.ts')) yield p;
  }
}

/** Lê os literais de texto de um arquivo: { text, template, before } (before = código logo antes). */
export function literals(code) {
  const found = [];
  let i = 0;
  const n = code.length;
  let lastSignificant = ''; // último caractere não branco fora de literal (para saber se "/" é regex)
  const readString = (q) => {
    let s = '';
    i++;
    while (i < n && code[i] !== q) {
      if (code[i] === '\\') { s += code[i + 1] === 'n' ? '\n' : code[i + 1]; i += 2; continue; }
      if (code[i] === '\n') break;
      s += code[i++];
    }
    i++;
    return s;
  };
  // Template: devolve o modelo com {0}, {1}... e lê as expressões internas recursivamente.
  const readTemplate = () => {
    let model = '';
    let k = 0;
    i++;
    while (i < n && code[i] !== '`') {
      if (code[i] === '\\') { model += code[i + 1]; i += 2; continue; }
      if (code[i] === '$' && code[i + 1] === '{') {
        i += 2;
        const start = i;
        let depth = 1;
        while (i < n && depth) {
          const c = code[i];
          if (c === '{') depth++;
          else if (c === '}') { depth--; if (!depth) break; }
          else if (c === "'" || c === '"') { readString(c); continue; }
          else if (c === '`') { const inner = readTemplate(); found.push({ ...inner, before: '${' }); continue; }
          i++;
        }
        // Literais dentro da expressão também contam (ex.: ternário com dois textos).
        for (const sub of literals(code.slice(start, i))) found.push(sub);
        i++;
        model += `{${k++}}`;
        continue;
      }
      model += code[i++];
    }
    i++;
    return { text: model, template: k > 0 };
  };
  while (i < n) {
    const c = code[i];
    if (c === '/' && code[i + 1] === '/') { while (i < n && code[i] !== '\n') i++; continue; }
    if (c === '/' && code[i + 1] === '*') { i = code.indexOf('*/', i + 2); i = i < 0 ? n : i + 2; continue; }
    if (c === '/' && (lastSignificant === '' || '(,=:[!&|?{};+-*%<>~^'.includes(lastSignificant) || /\breturn$/.test(code.slice(Math.max(0, i - 8), i).trimEnd()))) {
      // Expressão regular: pula até a barra de fechamento.
      i++;
      let cls = false;
      while (i < n && (code[i] !== '/' || cls)) {
        if (code[i] === '\\') { i += 2; continue; }
        if (code[i] === '[') cls = true; else if (code[i] === ']') cls = false;
        if (code[i] === '\n') break;
        i++;
      }
      i++;
      while (/[a-z]/i.test(code[i] ?? '')) i++;
      lastSignificant = 'x';
      continue;
    }
    if (c === "'" || c === '"') {
      const start = i;
      const text = readString(c);
      found.push({ text, template: false, before: code.slice(Math.max(0, start - 40), start) });
      lastSignificant = 'x';
      continue;
    }
    if (c === '`') {
      const start = i;
      const t = readTemplate();
      found.push({ ...t, before: code.slice(Math.max(0, start - 40), start) });
      lastSignificant = 'x';
      continue;
    }
    if (!/\s/.test(c)) lastSignificant = c;
    i++;
  }
  return found;
}

// Parece texto para gente ler? (e não chave interna, classe CSS, caminho, cor...)
const LETTER = /[A-Za-zÀ-ÿ]/;
function isHuman(s) {
  const t = s.replace(/\{\d+\}/g, '').trim();
  if (t.length < 2 || !LETTER.test(t)) return false;
  if (/\.(png|json|svg|mp3|ogg|wav|ts|js|css|html|webp)\b|^https?:|^\/|^#[0-9a-f]{3,8}$|^rgba?\(|^hsl|\bpx\b|=>|^[\s{}[\]]|^@|^--|::|^\w+\s*\(/i.test(t)) return false;
  if (/^(GET|POST|PUT|DELETE|PATCH)$|^application\/|^content-type$|^Bearer|^SELECT|^INSERT|^UPDATE|^DELETE|^CREATE|^ALTER|^PRAGMA|^WITH /i.test(t)) return false;
  if (/^[A-Z0-9_]+$/.test(t)) return false; // CONSTANTE
  if (/^[\w.:/#-]+$/.test(t) && !/[A-ZÀ-ÿ]/.test(t[0]) && !/[À-ÿ]/.test(t)) return false; // id, chave, classe
  if (/^[a-z-]+(\s[a-z-]+)*$/.test(t) && t.split(' ').every((w) => w.includes('-'))) return false; // "pc-badge npc"
  if (/^(\d+(px|em|%|s|ms)?\s*)+$/.test(t)) return false;
  if (/<\/?[a-z][^>]*>|=["']|\bAND\b|\bWHERE\b|= \?|^\.|:not\(|\b\d+px\b|^\d{3} \d|system-ui|sans-serif/.test(t)) return false; // HTML, SQL, CSS
  if (/^[a-z ]+$/.test(t) && !/[aeiou]{1}[a-z]*\s|[aeiou]$/.test(t)) return false;
  // "Desenhos" de pixel art feitos de letras (ícones): palavras sem vogal ou só letras repetidas.
  if (/^[a-z ]+$/.test(t) && t.split(' ').filter(Boolean).every((w) => !/[aeiouáéíóú]/.test(w) || /^(.)\1*$|^[a-z]{1,2}$/.test(w) || /(.)\1\1/.test(w))) return false;
  return true;
}

// Código logo antes do texto que indica chave interna, não texto da tela.
const NOT_UI_BEFORE = /(querySelector(All)?|getElementById|addEventListener|removeEventListener|setAttribute|getAttribute|getItem|setItem|removeItem|prepare|exec|loadImage|assetUrl|fetch|request|classList\.(add|remove|toggle|contains)|startsWith|endsWith|includes|split|replace(All)?|match|closest|matches|setProperty|createElement|new Event|new CustomEvent|console\.\w+|sfx|createHash|\.get|\.set|\.has|\.delete|import|from|require|SceneName|game\.go|localeCompare|keys\.has|key ===|key !==)\s*\(?\s*$|\b(class|className|id|type|role|href|src|rel|target|method|autocomplete|inputmode|enterkeyhint|kind|slot|event|unit|icon|art|sprite|sheet|path|key|channel|skill|stat|place|category|genre|instrument|instrumento|after|quality|status|mode|room|shop|scene|color|light|edge|font|textAlign|textBaseline|lineJoin|cursor|display|position|background|direction|value|model|look|sex|set|anim|frame|origin|giver_id|code|referrerPolicy|loading|decoding)\s*:\s*$|(===|!==|==|!=)\s*$|\bcase\s*$|\[\s*$/;

const out = new Map();
for (const dir of DIRS) for (const file of files(join(root, dir))) {
  if (SKIP_FILES.test(file)) continue;
  const rel = relative(root, file).replaceAll('\\', '/');
  for (const lit of literals(readFileSync(file, 'utf8'))) {
    const text = lit.text.replace(/\s+/g, ' ').trim();
    if (!text || !isHuman(text)) continue;
    if (lit.before && NOT_UI_BEFORE.test(lit.before)) continue;
    const cur = out.get(text) ?? { files: new Set(), template: lit.template };
    cur.files.add(rel);
    out.set(text, cur);
  }
}

const list = [...out.entries()].map(([pt, v]) => ({ pt, files: [...v.files] }))
  .sort((a, b) => a.files[0].localeCompare(b.files[0]) || a.pt.localeCompare(b.pt));
mkdirSync(join(root, 'tools/i18n'), { recursive: true });
writeFileSync(join(root, 'tools/i18n/textos.json'), JSON.stringify(list, null, 1));
const byFile = {};
for (const e of list) byFile[e.files[0]] = (byFile[e.files[0]] ?? 0) + 1;
console.log(`${list.length} textos (${list.filter((e) => /\{\d+\}/.test(e.pt)).length} com variáveis)`);
console.log(Object.entries(byFile).sort((a, b) => b[1] - a[1]).map(([f, n]) => `${n}\t${f}`).join('\n'));
