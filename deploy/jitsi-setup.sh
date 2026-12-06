#!/usr/bin/env bash
# Öz Jitsi serverini (Docker) JWT ilə qurur.
# İstifadə:
#   MEET_DOMAIN=meet-repetitorai.duckdns.org ./jitsi-setup.sh
set -e

MEET_DOMAIN="${MEET_DOMAIN:-meet.example.com}"
APP_ID="${JWT_APP_ID:-repetitorai}"
APP_SECRET="${JWT_APP_SECRET:-$(openssl rand -hex 32)}"
INSTALL_DIR="${INSTALL_DIR:-$HOME/jitsi}"

echo "== Jitsi docker-compose endirilir =="
mkdir -p "$INSTALL_DIR"
cd "$INSTALL_DIR"

if [ ! -f docker-compose.yml ]; then
  wget -q https://github.com/jitsi/docker-jitsi-meet/raw/stable/docker-compose.yml
  wget -q https://github.com/jitsi/docker-jitsi-meet/raw/stable/env.example -O .env
fi

echo "== Konfiqurasiya =="
sed -i "s|^#\?CONFIG=.*|CONFIG=$INSTALL_DIR/config|" .env
sed -i "s|^#\?PUBLIC_URL=.*|PUBLIC_URL=https://$MEET_DOMAIN|" .env
sed -i "s|^#\?ENABLE_AUTH=.*|ENABLE_AUTH=1|" .env
sed -i "s|^#\?AUTH_TYPE=.*|AUTH_TYPE=jwt|" .env
sed -i "s|^#\?JWT_APP_ID=.*|JWT_APP_ID=$APP_ID|" .env
sed -i "s|^#\?JWT_APP_SECRET=.*|JWT_APP_SECRET=$APP_SECRET|" .env
sed -i "s|^#\?ENABLE_GUESTS=.*|ENABLE_GUESTS=0|" .env

# Şifrələri yarat
if [ ! -f config/prosody/config/Prosody.cfg.lua ]; then
  ./gen-passwords.sh
fi

mkdir -p config/{web,crontabs,prosody/config,prosody/prosody-plugins-custom,jicofo,jvb,jigasi,jibri}

echo "== Konteynerlər başladılır =="
docker compose up -d

echo ""
echo "✅ Jitsi hazırdır: https://$MEET_DOMAIN"
echo "Admin paneldə Jitsi bölməsinə yazın:"
echo "  Domain:      $MEET_DOMAIN"
echo "  App ID:      $APP_ID"
echo "  JWT secret:  $APP_SECRET"
