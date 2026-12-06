# Kod xəritəsi (AI üçün qısa bələdçi)

> Hər dəfə böyük faylları oxumaq əvəzinə əvvəl bu fayla bax. Lazım olan hissəni `grep`/`read` ilə hədəflə.

## Backend
| Fayl | Nə edir |
|---|---|
| `server.js` | Bütün API-lər (auth, teachers, groups, students, assignments, AI, attendance, messages, payments, referral, admin, backups, Jitsi, whiteboard). ~4.9k sətir — **tam oxuma**. Bölmələr şərhlərlə ayrılıb. |
| `services/dbService.js` | Baza API-si (sync): getDb/saveDb + domain funksiyaları. |
| `services/pgService.js` | PostgreSQL relational qat (cədvəllər, yaddaş keşi, yazma). |
| `services/sqliteService.js` | SQLite fallback. |
| `services/aiService.js` | Gemini/OpenRouter/Groq, sual çıxarma, yoxlama. |

## Frontend (public/)
| Fayl | Nə edir |
|---|---|
| `index.html` + `landing.js` | Ana səhifə. |
| `login.html` | Rol seçimi (admin gizlidir). |
| `teacher.html` + `teacher.js` + `teacher-v3.js` | Müəllim kabineti (v3 overlay: profil, maliyyə, şəbəkə, davamiyyət). |
| `student.html` + `student.js` + `student-v3.js` | Şagird portalı. |
| `parent.html` + `parent.js` + `parent-v2.js` | Valideyn portalı. |
| `admin.html` + `admin.js` | Admin paneli (gizli URL). |
| `teacher-register.html/.js` | Referalla qeydiyyat. |
| `teacher-profile.html/.js` | Public müəllim profili. |
| `search.html/.js` | Müəllim axtarışı. |
| `join.html/.js` | Online dərsə linklə qoşulma. |
| `whiteboard.html/.js` | Ortaq lövhə. |
| `payment-success/error.html` | Ödəniş nəticəsi. |
| `i18n.js` | Dil dəyişmə (Google Translate). |
| `auth-client.js` | Tokenı fetch-ə avtomatik əlavə edir. |
| `questionVisual.js` | Sual şəkilləri. |

## Deploy
| Fayl | Nə edir |
|---|---|
| `Dockerfile`, `docker-compose.yml` | App + PostgreSQL. |
| `scripts/pg-schema.sql` | Relational sxem. |
| `AGENTS.md` | Agent qaydaları (deploy + token qənaəti). |
| `docs/` | Plan və təkliflər. |

## Tez-tez lazım olan endpoint-lər
- `POST /api/admin/login`, `/api/teachers/login`, `/api/student/login`
- `GET/POST /api/groups`, `/api/students`, `/api/assignments`
- `POST /api/ai/extract-tasks`, `/api/ai/extract-passages`, `/api/ai/extract-answer-key`, `/api/ai/verify`
- `POST /api/groups/:id/online-class`, `/api/jitsi/token`
- `POST /api/attendance/online/join|heartbeat|leave`
- `GET /api/whiteboard/:room`, `POST /api/whiteboard/:room`
- `GET /api/health` (storage: postgres/sqlite/json)
