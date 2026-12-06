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

## Token qənaəti (vacib)
- Böyük faylları **tam oxuma** — əvvəl `docs/CODE_MAP.md`-yə bax.
- Lazım olan funksiyanı `grep` ilə tap, sonra `read` ilə yalnız həmin sətir aralığını oxu.
- Dəyişikliyi `edit` ilə hədəflə; faylı yenidən yazmaqdan çəkin.
- Yeni kod yazanda **kiçik fayllar** yarat (100–300 sətir), monoliti böyütmə.
- Cavabları qısa yaz; uzun izahat yalnız istifadəçi istəyəndə.

## Repo
- Remote: GitHub (Natiqin hesabı, sonra Nasirin hesabına keçirilə bilər).
- Branch: `main`.
- Deploy: Coolify → GitHub webhook → avtomatik.
