// Limpa o serrilhado que sobrou do recorte dos móveis (apps/web/public/assets/house/<peça>.png):
// farpas no contorno, pontinhos de piso/grama grudados na borda, ilhas soltas e buracos no meio da peça.
//
// Uso: node tools/clean-outline.mjs            (aplica a lista PECAS abaixo)
//      node tools/clean-outline.mjs caminha     (só essa peça)
// Operações por peça:
//   ilhas     apaga pedacinhos soltos (menos de 40 px) longe do corpo da peça;
//   farpas    apaga pontas de 1 px que saem do contorno (3 passadas);
//   contorno  refaz a silhueta: pega o corpo (tudo que não é contorno escuro), fecha os buracos,
//             alisa e redesenha um contorno escuro de espessura uniforme em volta (para peças
//             "cheias", como a caminha e o tapete redondo);
//   {apagar}  apaga um retângulo de fundo que ficou colado na peça;
//   buracos   tapa buracos transparentes fechados no meio da peça, puxando a cor da mesma linha.
// É idempotente: rodar de novo numa peça já limpa quase não muda nada.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const PECAS = {
  caminha: ['contorno'],
  comedouro: ['buracos', 'contorno'],
  tapete_redondo: ['contorno'],
  puff: ['ilhas', 'farpas', { apagar: [76, 76, 80, 79] }],
  poleiro: ['ilhas', 'farpas'],
  arranhador: ['ilhas', 'farpas'],
  casinha: ['ilhas', 'linhas', 'farpas'],
  cama: ['ilhas', 'farpas'],
  churrasqueira: ['borda', 'linhas', { apagar: [114, 91, 125, 162] }, { apagar: [120, 60, 125, 90] }, 'ilhas', 'farpas'],
  laranjeira: ['borda', 'linhas', 'ilhas', 'farpas'],
  mesa_jardim: ['ilhas', 'farpas'],
  rede: ['borda', 'ilhas', 'farpas'],
  vaso_flores: ['ilhas', 'farpas'],
};

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const only = process.argv[2];
const DARK = 120; // soma r+g+b abaixo disso = tinta do contorno

for (const [name, ops] of Object.entries(PECAS)) {
  if (only && name !== only) continue;
  const file = path.join(ROOT, 'apps/web/public/assets/house', `${name}.png`);
  const png = PNG.sync.read(fs.readFileSync(file));
  const { width: W, height: H, data } = png;
  const N = W * H;
  const opaque = (k) => data[k * 4 + 3] > 0;
  const dark = (k) => opaque(k) && data[k * 4] + data[k * 4 + 1] + data[k * 4 + 2] < DARK;
  const clear = (k) => { data.fill(0, k * 4, k * 4 + 4); };
  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const log = [];

  /** Componentes 4-conexos dos pixels em que test(k) é verdadeiro. */
  function components(test) {
    const label = new Int32Array(N).fill(-1);
    const out = [];
    for (let s = 0; s < N; s++) {
      if (label[s] >= 0 || !test(s)) continue;
      const pixels = [s]; label[s] = out.length;
      for (let j = 0; j < pixels.length; j++) {
        const k = pixels[j], x = k % W, y = (k / W) | 0;
        for (const [dx, dy] of N4) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const kk = yy * W + xx;
          if (label[kk] < 0 && test(kk)) { label[kk] = out.length; pixels.push(kk); }
        }
      }
      out.push(pixels);
    }
    return out;
  }
  const touchesEdge = (pixels) => pixels.some((k) => { const x = k % W, y = (k / W) | 0; return x === 0 || y === 0 || x === W - 1 || y === H - 1; });

  function morph(src, r, grow) {
    const out = new Uint8Array(N);
    const R = Math.ceil(r);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let hit = !grow;
      for (let dy = -R; dy <= R && hit !== grow; dy++) for (let dx = -R; dx <= R; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const xx = x + dx, yy = y + dy;
        const v = xx >= 0 && yy >= 0 && xx < W && yy < H ? src[yy * W + xx] : 0;
        if (grow && v) { hit = true; break; }
        if (!grow && !v) { hit = false; break; }
      }
      out[y * W + x] = hit ? 1 : 0;
    }
    return out;
  }

  for (const op of ops) {
    if (typeof op === 'object') {
      // Retângulo de fundo que sobrou colado na peça: [x0, y0, x1, y1] (inclusive).
      const [x0, y0, x1, y1] = op.apagar;
      let n = 0;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const k = y * W + x; if (opaque(k)) { clear(k); n++; } }
      log.push(`apagar −${n}`);
    } else if (op === 'ilhas') {
      const parts = components(opaque);
      const biggest = Math.max(...parts.map((p) => p.length));
      let n = 0;
      for (const p of parts) if (p.length < 40 && p.length < biggest) { p.forEach(clear); n += p.length; }
      log.push(`ilhas −${n}`);
    } else if (op === 'farpas') {
      let n = 0;
      for (let pass = 0; pass < 3; pass++) {
        const kill = [];
        for (let k = 0; k < N; k++) {
          if (!opaque(k)) continue;
          const x = k % W, y = (k / W) | 0;
          let around = 0;
          for (const [dx, dy] of N4) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && opaque(yy * W + xx)) around++; }
          if (around <= 1) kill.push(k);
        }
        kill.forEach(clear); n += kill.length;
      }
      log.push(`farpas −${n}`);
    } else if (op === 'borda') {
      // Fiapos de fundo (céu, grama, piso) por fora do contorno escuro: pixel claro na borda cujo
      // vizinho do lado oposto ao vazio é tinta. Duas passadas.
      let n = 0;
      for (let pass = 0; pass < 2; pass++) {
        const kill = [];
        for (let k = 0; k < N; k++) {
          if (!opaque(k) || dark(k)) continue;
          const x = k % W, y = (k / W) | 0;
          for (const [dx, dy] of N4) {
            const ox = x + dx, oy = y + dy, ix = x - dx, iy = y - dy;
            const empty = ox < 0 || oy < 0 || ox >= W || oy >= H || !opaque(oy * W + ox);
            if (!empty || ix < 0 || iy < 0 || ix >= W || iy >= H) continue;
            if (dark(iy * W + ix)) { kill.push(k); break; }
          }
        }
        kill.forEach(clear); n += kill.length;
      }
      log.push(`borda −${n}`);
    } else if (op === 'linhas') {
      // Riscos de 1 px de largura (vazio dos dois lados), em pé ou deitados. Duas passadas.
      let n = 0;
      const empty = (x, y) => x < 0 || y < 0 || x >= W || y >= H || !opaque(y * W + x);
      for (let pass = 0; pass < 2; pass++) {
        const kill = [];
        for (let k = 0; k < N; k++) {
          if (!opaque(k)) continue;
          const x = k % W, y = (k / W) | 0;
          if ((empty(x - 1, y) && empty(x + 1, y)) || (empty(x, y - 1) && empty(x, y + 1))) kill.push(k);
        }
        kill.forEach(clear); n += kill.length;
      }
      log.push(`linhas −${n}`);
    } else if (op === 'buracos') {
      const holes = components((k) => !opaque(k)).filter((p) => !touchesEdge(p));
      let n = 0;
      for (const hole of holes) for (const k of hole) {
        // Cor da mesma linha: média do primeiro pixel não-escuro à esquerda e à direita.
        const x = k % W, y = (k / W) | 0;
        const pick = (step) => { for (let xx = x + step; xx >= 0 && xx < W; xx += step) { const kk = y * W + xx; if (opaque(kk) && !dark(kk)) return kk; } return -1; };
        const a = pick(-1), b = pick(1);
        const src = [a, b].filter((v) => v >= 0);
        if (!src.length) continue;
        for (let c = 0; c < 3; c++) data[k * 4 + c] = Math.round(src.reduce((s, v) => s + data[v * 4 + c], 0) / src.length);
        data[k * 4 + 3] = 255; n++;
      }
      log.push(`buracos +${n}`);
    } else if (op === 'contorno') {
      const body = new Uint8Array(N);
      for (let k = 0; k < N; k++) if (opaque(k) && !dark(k)) body[k] = 1;
      // Fecha os buracos: tudo que o lado de fora não alcança passando por fora do corpo.
      const outsideParts = components((k) => !body[k]).filter(touchesEdge);
      let shape = new Uint8Array(N).fill(1);
      for (const p of outsideParts) for (const k of p) shape[k] = 0;
      shape = morph(morph(shape, 1.5, true), 1.5, false); // fecha reentrâncias
      shape = morph(morph(shape, 1.5, false), 1.5, true); // corta pontas de 1–2 px
      // Espessura do contorno original: mediana, na vertical, da tinta acima do corpo.
      const runs = [];
      for (let x = 0; x < W; x++) {
        let y = 0; while (y < H && !shape[y * W + x]) y++;
        let t = 0; for (let yy = y - 1; yy >= 0 && dark(yy * W + x); yy--) t++;
        if (y < H && t) runs.push(t);
      }
      runs.sort((p, q) => p - q);
      const thick = Math.min(4, Math.max(2, runs[runs.length >> 1] ?? 3)) + 0.5;
      const silhouette = morph(shape, thick, true);
      const inks = [];
      for (let k = 0; k < N; k++) if (silhouette[k] && !shape[k] && dark(k)) inks.push(k);
      inks.sort((p, q) => data[p * 4] + data[p * 4 + 1] + data[p * 4 + 2] - (data[q * 4] + data[q * 4 + 1] + data[q * 4 + 2]));
      const ink = inks.length ? [0, 1, 2].map((c) => data[inks[inks.length >> 1] * 4 + c]) : [23, 8, 8];
      let cut = 0, painted = 0;
      for (let k = 0; k < N; k++) {
        if (!silhouette[k]) { if (opaque(k)) cut++; clear(k); continue; }
        if (shape[k] && opaque(k)) continue;
        if (!dark(k)) { data[k * 4] = ink[0]; data[k * 4 + 1] = ink[1]; data[k * 4 + 2] = ink[2]; data[k * 4 + 3] = 255; painted++; }
      }
      log.push(`contorno ${thick - 0.5}px: −${cut} fora, ${painted} repintados`);
    }
  }
  fs.writeFileSync(file, PNG.sync.write(png));
  console.log(`${name}: ${log.join(' · ')}`);
}
