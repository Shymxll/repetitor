# Pulsuz başlanğıc planı (Oracle Always Free)

Məqsəd: **0 AZN** ilə başlamaq, gəlir artdıqca yüksəltmək.

## Arxitektura (mərhələ 1)
```
İstifadəçi → Caddy (HTTPS) → Node (RepetitorAI, SQLite)
                           → Jitsi Meet (öz serverimiz, JWT)
```
- **Oracle Always Free VM**: 4 OCPU ARM / 24 GB RAM (və ya 1 GB AMD).
- **Pulsuz DNS**: DuckDNS (`repetitorai.duckdns.org` və `meet-repetitorai.duckdns.org`).
- **Caddy**: avtomatik Let's Encrypt SSL.
- **Jitsi**: öz serverdə, JWT ilə qapalı otaqlar (95 dəqiqə limiti yoxdur).
- **Backup**: hər 12 saatda lokal + gündəlik Oracle Object Storage (10 GB pulsuz).

## Addımlar
1. Oracle VM yarat (Ubuntu 22.04), 80/443 TCP və **10000 UDP** aç.
2. DuckDNS-də iki subdomen yarat, VM-in public IP-sinə yönləndir.
3. `deploy/server-setup.sh` işə sal (Node, PM2, Caddy, Docker).
4. Layihəni `/opt/repetitor_app`-ə köçür, `npm install`, `node scripts/migrate-to-sqlite.js`.
5. `deploy/jitsi-setup.sh` işə sal (Jitsi + JWT).
6. `deploy/Caddyfile.example`-i `/etc/caddy/Caddyfile`-a köçür, domenləri dəyiş.
7. Admin → Jitsi: domain `meet-repetitorai.duckdns.org`, App ID və JWT secret (skript çap edəcək).
8. PM2: `pm2 start ecosystem.config.js && pm2 save`.

## Gəlir artdıqca yüksəltmə
| Limit siqnalı | Nə etməli |
|---|---|
| DB > 200 MB / yavaşlama | PostgreSQL-ə keçid |
| Disk > 70% / uploads > 10 GB | Cloudflare R2 (10 GB pulsuz) və ya Oracle Object Storage |
| CPU/RAM dolur | Oracle paid VM və ya ikinci VM + load balancer |
| Jitsi yükü artır | JVB üçün ayrıca VM |
| Domen lazım | `repetitorai.com` al, DuckDNS-i əvəz et |
