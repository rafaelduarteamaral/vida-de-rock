import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const PORT = Number(process.env.GAME_SERVER_PORT ?? 8787);
const ROOT = fileURLToPath(new URL('../..', import.meta.url));

const version = (v: string): number[] => v.replace(/^v/, '').split('.').map(Number);
/** O servidor usa node:sqlite, que só existe a partir do Node 22.13. */
const recent = (v: string): boolean => { const [major = 0, minor = 0] = version(v); return major > 22 || (major === 22 && minor >= 13); };

/** O Node que roda o servidor: o do próprio Vite se for novo o bastante; senão o mais novo do nvm. */
function serverNode(): string | null {
  if (recent(process.versions.node)) return process.execPath;
  const nvm = `${process.env.NVM_DIR ?? `${homedir()}/.nvm`}/versions/node`;
  if (!existsSync(nvm)) return null;
  const best = readdirSync(nvm).filter(recent)
    .sort((a, b) => { const [x, y] = [version(a), version(b)]; return (y[0]! - x[0]!) || (y[1]! - x[1]!) || (y[2]! - x[2]!); })[0];
  return best ? `${nvm}/${best}/bin/node` : null;
}

const listening = (): Promise<boolean> => new Promise((resolve) => {
  const socket = connect(PORT, '127.0.0.1');
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});

/**
 * `npm run dev` sobe também o servidor do jogo (apps/server), já com LOCAL_LOGIN=1: no computador de
 * quem desenvolve o jogo entra direto, sem tela de login. Se já houver um servidor na porta, usa esse.
 * GAME_SERVER=off desliga.
 */
function gameServer(): Plugin {
  return {
    name: 'vida-musical-game-server',
    apply: 'serve',
    async configureServer(vite) {
      if (process.env.GAME_SERVER === 'off' || await listening()) return;
      const node = serverNode();
      if (!node) {
        vite.config.logger.warn(`Servidor do jogo não iniciado: é preciso Node 22.13 ou mais novo (este é o ${process.versions.node}).`);
        return;
      }
      const child = spawn(node, ['--disable-warning=ExperimentalWarning', 'node_modules/tsx/dist/cli.mjs', 'watch', 'apps/server/src/index.ts'], {
        cwd: ROOT, stdio: 'inherit', env: { ...process.env, PORT: String(PORT), LOCAL_LOGIN: '1' },
      });
      const stop = (): void => { child.kill(); };
      vite.httpServer?.once('close', stop);
      process.once('exit', stop);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [gameServer()],
  server: {
    port: 5173,
    // Servidor do jogo (apps/server) em desenvolvimento.
    proxy: {
      '/api': `http://127.0.0.1:${PORT}`,
      '/ws': { target: `ws://127.0.0.1:${PORT}`, ws: true },
    },
  },
});
