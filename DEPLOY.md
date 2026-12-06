# RepetitorAI — Oracle Cloud (Always Free) serverinə qurulum

Bu sənəd **pulsuz** başlamaq üçün nəzərdə tutulub. Limitə çatanda yuxarı paketə keçirik.

## 1. Server
- Oracle Cloud → **Always Free** VM (Ubuntu 22.04, 4 OCPU / 24 GB RAM ARM və ya 1 GB AMD).
- **200 GB** blok yaddaş (boot + data).
- Təhlükəsizlik siyahısında **80/443** portlarını aç.

## 2. Node.js və PM2
```bash
sudo apt update && sudo apt install -y curl git
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm i -g pm2
```

## 3. Layihə
```bash
cd /opt
sudo git clone <repo-url> repetitor_app   # və ya scp ilə köçür
sudo chown -R $USER:$USER repetitor_app
cd repetitor_app
npm install
```

`.env`:
```
PORT=3000
ATTEND_SECRET=uzun-tesadufi-soz
```

## 4. SQLite keçidi (tövsiyə olunur)
```bash
npm install
node scripts/migrate-to-sqlite.js
```
Köçürmə `data/db.json`-u dəyişmir; `data/repetitor.db` yaranır. Server avtomatik SQLite ilə işləyir (`/api/health` → `"storage":"sqlite"`).

Geri qaytarmaq lazım olsa: `repetitor.db`-ni sil → server yenidən JSON ilə işləyəcək.

## 5. PM2 ilə işə salma
```bash
pm2 start ecosystem.config.js
pm2 save
pm2 startup
```

## 6. Domen və HTTPS (Caddy)
```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy
```

`/etc/caddy/Caddyfile` (domeni sonra əlavə edəcəyik):
```
:80 {
    reverse_proxy 127.0.0.1:3000
}
```
Domen alındıqdan sonra:
```
repetitorai.az {
    encode gzip
    reverse_proxy 127.0.0.1:3000
}
```

## 7. Backup (heç nə itməsin)
Server özü hər 12 saatda `data/backups/`-a nüsxə götürür (son 120).
Əlavə olaraq gündəlik **offsite** nüsxə:
```bash
# crontab -e
0 3 * * * cp /opt/repetitor_app/data/repetitor.db /opt/repetitor_app/data/backups/offsite-$(date +\%F).db
```
Oracle Object Storage (10 GB pulsuz) və ya Cloudflare R2 (10 GB pulsuz) ilə uzağa göndərmək olar.

## 8. Limit siqnalları (yüksəltmə vaxtı)
- `/api/health` gecikməsi > 300 ms
- `repetitor.db` > 200 MB və ya disk > 70%
- Aylıq trafik/CPU pulsuz limitə yaxınlaşır
- AI gündəlik kvotası dolur

Bu zaman: VM gücləndirilir → PostgreSQL-ə keçid → obyekt yaddaşı (R2/S3).
