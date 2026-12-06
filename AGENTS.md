# RepetitorAI — Agent iş qaydası

## Deploy qaydası (Coolify CI/CD)

Serverə yerləşdirmə **Coolify** ilə avtomatikdir:
GitHub `main` branch-inə push → Coolify avtomatik build edib deploy edir.

### Agent üçün qayda
- İstifadəçi **“serverə göndər”**, **“deploy et”**, **“push et”** və ya buna bənzər desə:
  1. Dəyişiklikləri yoxla (`git status`).
  2. `git add` + mənalı mesajla `git commit`.
  3. `git push origin main`.
  4. Push uğurludursa, istifadəçiyə qısa cavab: **“GitHub-a göndərildi, Coolify deploy edir.”**
- Serverdə əl ilə heç nə etmək lazım deyil — Coolify özü çəkir.
- `.env`, baza faylları, `uploads`, `*.key` **heç vaxt** commit olunmamalıdır.
- Push alınmasa (auth/remote yoxdur), səbəbi qısa yaz və istifadəçidən repo URL / giriş tələb et.

## Repo
- Remote: GitHub (Natiqin hesabı, sonra Nasirin hesabına keçirilə bilər).
- Branch: `main`.
- Deploy: Coolify → GitHub webhook → avtomatik.
