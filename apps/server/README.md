# Servidor do Vida Musical

Contas anônimas, casas e endereços, amizades e viagens pela cidade em tempo real.
Node 22.13+ (usa o `node:sqlite` embutido, sem módulo nativo), Fastify e WebSocket.

## Desenvolvimento

```bash
nvm use 24
npm run dev -w @vida-musical/server     # http://127.0.0.1:8787
npm test -w @vida-musical/server
```

O Vite (`apps/web`) repassa `/api` e `/ws` para a porta 8787.

Variáveis: `PORT` (8787), `HOST` (127.0.0.1), `DB_FILE` (`apps/server/data/vida-musical.db`),
`SIGNUPS_PER_HOUR` (30 contas novas por IP por hora), `LOG_LEVEL` (warn).

## Como funciona

- **Conta**: `POST /api/session` cria a conta no primeiro acesso e devolve um token (guardado no navegador;
  no banco fica só o hash). A casa vai para o primeiro lote livre. Sem lotes, o servidor gera uma quadra nova
  na borda direita do mapa (`expansions` na tabela `meta`). A cidade é montada por `buildCity()` em
  `packages/shared/src/city.ts`, igual no cliente e no servidor.
- **Amizade**: pedido por código de amigo; vale só depois de aceita. `POST /api/resolve` e `POST /api/trips`
  conferem a amizade. Qualquer recusa responde "Endereço indisponível para visita", sem dizer quem mora lá.
- **Viagem**: o servidor calcula a rota pelas ruas (`planRoute`) e guarda a hora de partida. Todos os clientes
  recebem a viagem pelo WebSocket e calculam a posição do carro pelo relógio. Os outros jogadores veem só o
  carro e a rota, sem nome nem destino.

## Produção (VPS)

Ainda não publicado. Os arquivos estão em `apps/server/deploy/` (Caddy com HTTPS, serviço `systemd`, backup diário).

1. Contrate um VPS com Ubuntu (o KVM 1 da Hostinger basta) e aponte o domínio para o IP dele (registro `A`).
2. Prepare o VPS uma vez (Node 24, Caddy, usuário, backup diário às 4h):

```bash
ssh root@IP 'bash -s' vidamusical.exemplo.com < apps/server/deploy/setup-vps.sh
```

3. Publique (e a cada atualização): compila o jogo, roda os testes, envia e reinicia o servidor.

```bash
tools/deploy.sh root@IP
```

O banco fica em `/var/lib/vida-musical/vida-musical.db`, fora da pasta do código; os backups em `/var/backups/vida-musical`.
