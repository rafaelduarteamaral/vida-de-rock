// Monta os catálogos de idioma do jogo (apps/web/public/i18n/en.json e es.json) a partir das
// traduções em tools/i18n/tr-*.json (texto em português -> [inglês, espanhol]).
// Textos com variáveis ("Nível {0}") viram modelos; os outros, troca exata.
// Também lista os textos do jogo (tools/i18n/textos.json) que ainda estão sem tradução.
// Uso: node tools/i18n-build.mjs [--faltando]
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'tools/i18n');
const all = {};
for (const f of readdirSync(dir).filter((f) => /^tr-.*\.json$/.test(f)).sort()) {
  Object.assign(all, JSON.parse(readFileSync(join(dir, f), 'utf8')));
}
const LANGS = ['en', 'es'];
const out = Object.fromEntries(LANGS.map((l) => [l, { exact: {}, patterns: [] }]));
for (const [pt, tr] of Object.entries(all)) {
  LANGS.forEach((l, i) => {
    const to = tr[i];
    if (!to || to === pt) return;
    if (/\{\d+\}/.test(pt)) out[l].patterns.push([pt, to]);
    else out[l].exact[pt] = to;
  });
}
mkdirSync(join(root, 'apps/web/public/i18n'), { recursive: true });
for (const l of LANGS) writeFileSync(join(root, 'apps/web/public/i18n', `${l}.json`), JSON.stringify(out[l]));

const textos = JSON.parse(readFileSync(join(dir, 'textos.json'), 'utf8'));
const missing = textos.filter((e) => !(e.pt in all));
console.log(`${Object.keys(all).length} traduções · en: ${Object.keys(out.en.exact).length} exatas + ${out.en.patterns.length} modelos · es: ${Object.keys(out.es.exact).length} + ${out.es.patterns.length}`);
console.log(`${missing.length} textos do jogo sem tradução (nomes próprios e chaves internas ficam assim de propósito).`);
if (process.argv.includes('--faltando')) for (const e of missing) console.log(`${e.pt}\t[${e.files[0].split('/').pop()}]`);
