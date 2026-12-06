#!/usr/bin/env bash
# Oracle Ubuntu 22.04 üçün ilkin qurulum
set -e

echo "== Sistem yenilənir =="
sudo apt update && sudo apt upgrade -y

echo "== Node.js 20 =="
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs git ufw

echo "== PM2 =="
sudo npm i -g pm2

echo "== Docker =="
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER" || true

echo "== Caddy =="
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy

echo "== Firewall =="
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 10000/udp
sudo ufw --force enable

echo "✅ Hazırdır. Layihəni /opt/repetitor_app-ə köçürün."
