# Texnologiya modernizasiyası — təklif (Papa üçün)

## Hazırkı vəziyyət
- **Backend:** `server.js` ~4 800 sətir, bütün API-lər bir faylda.
- **Frontend:** vanilla JS faylları 1 000–3 000 sətir (`teacher.js`, `student.js`, `admin.js`).
- **Baza:** PostgreSQL, amma sorğular əl ilə SQL və sync keş qatı ilə.
- **Nəticə:** hər kiçik dəyişiklik üçün AI böyük faylları oxuyur → çox token, yüksək xərc və səhv riski.

## Təklif olunan stack
1. **Next.js (React)** — frontend framework.
   - Səhifələr komponentlərə bölünür (hər fayl 100–300 sətir).
   - Routing, SSR, API routes hazır gəlir.
2. **Drizzle ORM** — PostgreSQL üçün typed sxem və miqrasiya.
   - Cədvəllər TypeScript/JS ilə təyin olunur.
   - `drizzle-kit` miqrasiyaları avtomatik yaradır.
   - SQL səhvləri azalır, kod qısalır.
3. **PostgreSQL** — qalır.
4. **Tailwind** — qalır.

## Nə üçün bu, token xərcini azaldır
- AI hər dəyişiklikdə **bütün monoliti deyil, yalnız kiçik faylı** oxuyur.
- Drizzle sxemi özü sənəddir: cədvəl/əlaqələr aydın olur, təkrar izahat lazım deyil.
- Komponent strukturu → dəyişikliklər lokallaşır, kontekst kiçilir.
- Miqrasiyalar tarixçə saxlayır → bazanın vəziyyətini AI-ya izah etmək lazım qalmır.

## Risklər / xərclər
- Tam keçid **böyük refaktordur** (təxmini 4–8 həftə).
- Komanda/agent yeni strukturu öyrənməlidir.
- Keçid dövründə iki sistem paralel işləyəcək.

## Mərhələli plan (tövsiyə)
1. **Drizzle + miqrasiyalar** mövcud Postgres üzərində (app dəyişmir).
2. API-ləri fayllara böl: `routes/teachers.js`, `routes/payments.js`...
3. Next.js ilə **yeni səhifələr** (landing, qeydiyyat) — köhnə ilə paralel.
4. Şagird/müəllim panellərini komponentlərə köçür.
5. Köhnə `public/` və monolit serveri söndür.

## Tövsiyə
- **İndi** pul yoxdursa, tam keçidi təxirə sal.
- **Ancaq** yeni funksiyaları artıq modul şəklində yaz (kiçik fayllar), köhnəni tədricən böl.
- Gəlir görünəndə 1-ci mərhələdən (Drizzle) başla — bu, ən az riskli və ən çox qazanc gətirən addımdır.
