---
name: deploy-to-server
description: RepetitorAI kodunu GitHub-a push edib Coolify vasitəsilə serverə avtomatik deploy etmək üçün istifadə olunur. İstifadəçi "serverə göndər", "deploy et", "push et" və ya buna bənzər desə, bu skill işə salınır.
---

# Deploy to server (GitHub + Coolify)

Bu layihədə serverə yerləşdirmə Coolify CI/CD ilə avtomatikdir.
Kod GitHub `main` branch-inə push olunan kimi Coolify build edib deploy edir.

## Addımlar

1. Layihə qovluğuna keç: `D:\Nasir\video yarat\repetitor_app`
2. Vəziyyəti yoxla:
   ```
   git status --short
   ```
3. Dəyişiklikləri əlavə et və commit et:
   ```
   git add .
   git commit -m "<qısa mənalı mesaj>"
   ```
4. Push et:
   ```
   git push origin main
   ```
5. İstifadəçiyə qısa cavab ver: **“GitHub-a göndərildi, Coolify deploy edir.”**

## Qadağalar
- `.env`, `data/*.db`, `data/backups`, `uploads`, `*.key` commit etmə.
- Serverdə əl ilə deploy etməyə çalışma — Coolify özü edir.
- Push alınmırsa, səbəbi (auth, remote, konflikt) qısa izah et və repo URL / giriş istə.

## Lazım olan
- `origin` remote GitHub repo-suna baxmalıdır.
- Branch: `main`.
- Push hüququ olan token/SSH açarı konfiqurasiya olunmalıdır.
