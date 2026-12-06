# Frontend planı (Papa ilə müzakirə üçün)

## Məqsəd
Köhnə vanilla JS səhifələrini tədricən **Next.js (React) + komponentlərə** keçirmək.
Əsas qazanc: kiçik fayllar → AI az kontekst oxuyur → az token xərci.

## Prinsiplər
- Hər komponent 100–300 sətir.
- Səhifə = layout + komponentlər + API çağırışları.
- Dizayn sistemi: Tailwind + ortaq `components/ui` (Button, Card, Modal, Input).
- Köhnə səhifələr işləməyə davam edir; yeni səhifələr Next.js-də.

## Mərhələlər
1. **Landing + login** — Next.js-də yeni səhifələr (köhnəyə toxunmadan).
2. **Müəllim paneli** — Dashboard, qruplar, şagirdlər komponentlərə bölünür.
3. **Şagird paneli** — tapşırıqlar, nəticələr, çat.
4. **Admin paneli** — cədvəllər, parametrlər.
5. Köhnə `public/` səhifələrini sil.

## Təxmini vaxt
- Landing + login: 3–5 gün
- Müəllim paneli: 1–2 həftə
- Şagird + admin: 1–2 həftə

## Risklər
- İki sistem paralel işləyəcək (auth/API uyğunluğu).
- Keçid dövründə test yükü artır.

## Qərar
Pul/vaxt olduqda 1-ci mərhələdən başla. İndi yalnız **yeni** səhifələri komponent kimi yazmaqla başlaya bilərik.
