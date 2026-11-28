#!/usr/bin/env bash
# Publica o Vida Musical num VPS já preparado por apps/server/deploy/setup-vps.sh.
# Uso: tools/deploy.sh root@IP
set -euo pipefail
HOST="${1:?informe root@IP}"
cd "$(dirname "$0")/.."
npm run build
npm test -w @vida-musical/server
rsync -az --delete \
  --exclude node_modules --exclude .git --exclude 'apps/server/data' --exclude 'tools/art-src' \
  --exclude '*.jpeg' --exclude '*.pdf' --exclude 'apps/web/public' \
  ./ "$HOST:/srv/vida-musical/"
ssh "$HOST" 'set -e
  cd /srv/vida-musical
  npm ci --omit=dev --no-audit --no-fund
  chown -R vidamusical: /srv/vida-musical
  cp apps/server/deploy/vida-musical.service /etc/systemd/system/
  sed "s/DOMINIO/$(cat /etc/vida-musical-domain)/" apps/server/deploy/Caddyfile > /etc/caddy/Caddyfile
  systemctl daemon-reload
  systemctl enable --now vida-musical
  systemctl restart vida-musical
  systemctl reload caddy
  sleep 2
  curl -fsS http://127.0.0.1:8787/api/health'
echo
echo "Publicado em https://$(ssh "$HOST" cat /etc/vida-musical-domain)"
