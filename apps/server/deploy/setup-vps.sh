#!/usr/bin/env bash
# Prepara um VPS Ubuntu/Debian novo (rodar uma vez, como root): Node 24, Caddy, usuário e pastas.
# Uso: ssh root@IP 'bash -s' DOMINIO < apps/server/deploy/setup-vps.sh
set -euo pipefail
DOMINIO="${1:?informe o domínio}"
apt-get update
apt-get install -y curl rsync sqlite3 debian-keyring debian-archive-keyring apt-transport-https gnupg
curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
apt-get install -y nodejs
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
apt-get update && apt-get install -y caddy
id vidamusical >/dev/null 2>&1 || useradd --system --home /srv/vida-musical --shell /usr/sbin/nologin vidamusical
mkdir -p /srv/vida-musical /var/lib/vida-musical /var/backups/vida-musical
chown vidamusical: /var/lib/vida-musical
# Backup diário do banco às 4h, guardando 14 dias.
cat > /etc/cron.d/vida-musical-backup <<CRON
0 4 * * * root sqlite3 /var/lib/vida-musical/vida-musical.db ".backup /var/backups/vida-musical/db-\$(date +\%F).db" && find /var/backups/vida-musical -name 'db-*.db' -mtime +14 -delete
CRON
echo "$DOMINIO" > /etc/vida-musical-domain
command -v ufw >/dev/null && ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable || true
echo "VPS pronto. Agora rode tools/deploy.sh no Mac."
