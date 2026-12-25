require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const multer = require('multer');

const db = require('./services/dbService');
const pg = require('./services/pgService');
const ai = require('./services/aiService');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.set('trust proxy', 1);

// Sadə rate limit (yaddaşda)
const rateBuckets = new Map();

function rateLimit(windowMs, max) {
  return (req, res, next) => {
    const key = `${req.ip || 'unknown'}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key) || { count: 0, reset: now + windowMs };

    if (now > bucket.reset) {
      bucket.count = 0;
      bucket.reset = now + windowMs;
    }

    bucket.count++;
    rateBuckets.set(key, bucket);

    if (bucket.count > max) {
      return res.status(429).json({ success: false, message: 'Çox sorğu göndərdiniz. Bir az sonra yoxlayın.' });
    }

    next();
  };
}

// Köhnə bucket-ləri təmizlə
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of rateBuckets) {
    if (now > bucket.reset) rateBuckets.delete(key);
  }
}, 5 * 60 * 1000);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use('/api', rateLimit(60 * 1000, 300));
app.use(['/api/admin/login', '/api/teachers/login', '/api/student/login'], rateLimit(60 * 1000, 15));
app.use(express.json({ limit: '50mb' }));

// Köhnə domenləri yeni domenə yönləndir
app.use((req, res, next) => {
  const host = String(req.headers.host || '').split(':')[0].toLowerCase();
  if (host === 'repetitor.avasu.org' || host === 'www.repetitor.avasu.org') {
    return res.redirect(301, 'https://repetitorai.com' + req.originalUrl);
  }
  next();
});
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

const UPLOADS_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const unique = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, `book_${unique}${ext}`);
  }
});
const upload = multer({ storage });

// UTF-8 charset header bütün statik fayllara
app.use((req, res, next) => {
  if (req.path.endsWith('.js') || req.path.endsWith('.html') || req.path.endsWith('.css')) {
    res.setHeader('Content-Type', 
      req.path.endsWith('.js') ? 'application/javascript; charset=utf-8' :
      req.path.endsWith('.css') ? 'text/css; charset=utf-8' :
      'text/html; charset=utf-8'
    );
  }
  next();
});
// Gizli admin yolu varsa, köhnə /admin ünvanlarını bağla
app.use((req, res, next) => {
  if (process.env.ADMIN_PATH && (req.path === '/admin.html' || req.path === '/admin')) {
    return res.status(404).type('text').send('Not found');
  }
  next();
});

app.use(express.static(path.join(__dirname, 'public'), { 
  setHeaders: (res, filePath) => {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.js') res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    else if (ext === '.html') res.setHeader('Content-Type', 'text/html; charset=utf-8');
    else if (ext === '.css') res.setHeader('Content-Type', 'text/css; charset=utf-8');
  }
}));
app.use('/uploads', express.static(UPLOADS_DIR));

// Admin istifadəçi adını .env-dən tətbiq et (bir dəfə)
try {
  const desiredAdmin = String(process.env.ADMIN_USERNAME || '').trim();
  const desiredPass = String(process.env.ADMIN_PASSWORD || '').trim();
  const patch = {};

  const current = db.getSettings() || {};
  if (desiredAdmin && current.superAdminUsername !== desiredAdmin) patch.superAdminUsername = desiredAdmin;
  if (desiredPass && current.superAdminPassword !== desiredPass) patch.superAdminPassword = desiredPass;

  if (Object.keys(patch).length > 0) {
    db.updateSettings(patch);
    console.log('Admin giriş məlumatları .env-dən yeniləndi.');
  }
} catch (e) {
  console.warn('Admin adı yenilənmədi:', e.message);
}

// Qısa yönləndirmələr
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.get('/teacher', (req, res) => res.sendFile(path.join(__dirname, 'public', 'teacher.html')));
app.get('/student', (req, res) => res.sendFile(path.join(__dirname, 'public', 'student.html')));
app.get(['/kurs', '/course-login'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'course-login.html')));
app.get('/course', (req, res) => res.sendFile(path.join(__dirname, 'public', 'course.html')));

function isStrongPassword(value) {
  const s = String(value || '');
  return s.length >= 6 && s.length <= 20 && /[A-Za-z]/.test(s) && /\d/.test(s);
}

function passwordPolicyMessage() {
  return 'Şifrə 6–20 simvol olmalı, ən azı bir hərf və bir rəqəm içerməlidir.';
}

app.get('/api/admin/openrouter-credits', async (req, res) => {
  const settings = db.getSettings() || {};
  const key = settings.openrouterApiKey || process.env.OPENROUTER_API_KEY || '';
  if (!key) return res.json({ success: false, message: 'OpenRouter açarı yoxdur' });

  try {
    const response = await fetch('https://openrouter.ai/api/v1/credits', {
      headers: { Authorization: `Bearer ${key}` }
    });

    if (!response.ok) {
      return res.status(response.status).json({ success: false, message: 'OpenRouter cavab vermədi (açar/kredit yoxlanılsın)' });
    }

    const data = await response.json();
    const total = Number(data.data && data.data.total_credits) || 0;
    const used = Number(data.data && data.data.total_usage) || 0;

    res.json({ success: true, total, used, remaining: round2(total - used) });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Xəta: ' + e.message });
  }
});

// -------------------------------------------------------------
// 1. GİRİŞ VƏ AUTENTİKASİYA
// -------------------------------------------------------------
// Server-Sent Events — mesaj/müraciət anında push (polling yükünü azaldır)
const sseClients = new Map();

function sseKey(role, id) {
  return `${role}:${id}`;
}

function sseBroadcast(role, id, event, payload) {
  const set = sseClients.get(sseKey(role, id));
  if (!set) return;
  const data = `event: ${event}\ndata: ${JSON.stringify(payload || {})}\n\n`;
  set.forEach(res => {
    try { res.write(data); } catch (e) { /* bağlanıb */ }
  });
}

app.get('/api/events', (req, res) => {
  const role = String(req.query.role || 'teacher');
  const id = String(req.query.teacherId || req.query.studentId || req.query.code || '');
  if (!id) return res.status(400).end();

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.write(`event: ready\ndata: {}\n\n`);

  const key = sseKey(role, id);
  if (!sseClients.has(key)) sseClients.set(key, new Set());
  sseClients.get(key).add(res);

  req.on('close', () => {
    const set = sseClients.get(key);
    if (set) {
      set.delete(res);
      if (!set.size) sseClients.delete(key);
    }
  });
});

setInterval(() => {
  sseClients.forEach(set => {
    set.forEach(res => { try { res.write(': ping\n\n'); } catch (e) { /* sus */ } });
  });
}, 25000).unref?.();

function authSecret() {
  return security.secret(process.env.AUTH_SECRET, 'authSecret');
}

function base64urlStr(value) {
  return Buffer.from(value).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function signAuth(payload) {
  const crypto = require('crypto');
  const body = base64urlStr(JSON.stringify({ ...payload, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 }));
  const sig = crypto.createHmac('sha256', authSecret()).update(body).digest('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${body}.${sig}`;
}

function verifyAuth(token) {
  try {
    if (!token || typeof token !== 'string' || !token.includes('.')) return null;
    const crypto = require('crypto');
    const [body, sig] = token.split('.');
    const expected = crypto.createHmac('sha256', authSecret()).update(body).digest('base64')
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

    if (sig !== expected) return null;

    const payload = JSON.parse(Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf-8'));
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch (e) {
    return null;
  }
}

// Məxfi sahələri təmizlə və girişsiz sorğuları dayandır (services/security.js)
const security = require('./services/security')({ db, verifyAuth });
app.use(security.scrubResponses);
app.use(security.guard);

// Yazışma, AI, kitabxana icazələri (services/access.js)
const access = require('./services/access')({ db, verifyAuth, siblingIds: (...a) => getSiblingStudentIds(...a) });

app.post('/api/admin/login', (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  const settings = db.getSettings() || {};

  const superUser = settings.superAdminUsername || 'admin';
  const superPass = settings.superAdminPassword || 'admin';

  if (username === superUser && password === superPass) {
    return res.json({
      success: true,
      message: 'Admin girişi uğurludur!',
      token: signAuth({ role: 'admin', id: 'super', username: superUser, permissions: ['*'] }),
      permissions: ['*'],
      adminPath: process.env.ADMIN_PATH || '/admin'
    });
  }

  const subs = Array.isArray(settings.subAdmins) ? settings.subAdmins : [];
  const sub = subs.find(s => s.active !== false && s.username === username && s.password === password);

  if (sub) {
    return res.json({
      success: true,
      message: 'Admin girişi uğurludur!',
      token: signAuth({ role: 'admin', id: sub.id, username: sub.username, permissions: sub.permissions || [] }),
      permissions: sub.permissions || [],
      adminPath: process.env.ADMIN_PATH || '/admin'
    });
  }

  res.status(401).json({ success: false, message: 'Admin istifadəçi adı və ya şifrəsi yanlışdır!' });
});

app.post('/api/teachers/login', (req, res) => {
  const { username, password } = req.body;
  const teacher = db.authenticateTeacher(username || "", password || "");
  if (teacher) {
    res.json({ success: true, teacher, token: signAuth({ role: 'teacher', id: teacher.id }) });
  } else {
    res.status(401).json({ success: false, message: "Müəllim istifadəçi adı və ya şifrəsi yanlışdır!" });
  }
});

app.post('/api/student/login', (req, res) => {
  const { username, password, pin } = req.body;
  const lookupUser = username || pin;
  const lookupPass = password || pin;
  if (!String(lookupUser || '').trim() || !String(lookupPass || '').trim()) {
    return res.status(400).json({ success: false, message: "Nikneym və parol yazılmalıdır" });
  }

  const allMatching = db.getAllStudentRecordsByUsername(lookupUser, lookupPass);
  if (!allMatching || allMatching.length === 0) {
    return res.status(401).json({ success: false, message: "Şagird nikneymi və ya parolu yanlışdır!" });
  }

  const primaryStudent = allMatching[0];

  // Bütün müəllimlər və qruplar üzrə enrollments hazırla
  const enrollments = allMatching.map(rec => {
    const teacher = db.getTeacherById(rec.teacherId);
    const groups = db.getGroups(rec.teacherId);
    let group = groups.find(g => g.id === rec.groupId);
    if (!group && groups.length > 0) {
      group = groups[0];
      rec.groupId = group.id;
    }
    // Yalnız bu şagirdin qrupuna aid (və ya qrupsuz ümumi) tapşırıqlar
    const teacherAsgs = db.getAssignments(rec.teacherId, null) || [];
    const asgs = teacherAsgs.filter(a => !a.groupId || a.groupId === rec.groupId);
    const rawSubs = db.getSubmissions(null, rec.id) || [];
    const subs = rawSubs.map(sub => {
      const matchingAsg = (asgs || []).find(a => a.id === sub.assignmentId);
      const isPublished = !!(matchingAsg && matchingAsg.resultsPublished);
      if (isPublished) {
        return { ...sub, resultsPublished: true };
      } else {
        return {
          id: sub.id,
          assignmentId: sub.assignmentId,
          studentId: sub.studentId,
          submittedAt: sub.submittedAt,
          updatedAt: sub.updatedAt,
          answers: sub.answers,
          handwritingImages: sub.handwritingImages,
          durationMinutes: sub.durationMinutes,
          resultsPublished: false
        };
      }
    });
    return {
      studentId: rec.id,
      teacherId: rec.teacherId,
      groupId: rec.groupId,
      teacher: teacher || { id: rec.teacherId, name: "Müəllim", subject: "Fənn" },
      group: group || { id: rec.groupId, name: "Qrup" },
      paymentStatus: db.getStudentPaymentStatus(rec.id, rec.groupId),
      assignments: access.forStudent(asgs, rawSubs),
      submissions: subs
    };
  });

  // Bütün unikal tapşırıqlar və təhvildər
  const allAssignments = enrollments.flatMap(e => e.assignments.map(a => ({
    ...a,
    teacherName: e.teacher.name,
    teacherSubject: e.teacher.subject,
    studentIdForTeacher: e.studentId
  })));
  const allSubmissions = enrollments.flatMap(e => e.submissions);

  res.json({
    success: true,
    student: primaryStudent,
    enrollments,
    teacher: enrollments[0]?.teacher,
    group: enrollments[0]?.group,
    assignments: allAssignments,
    submissions: allSubmissions,
    token: signAuth({ role: 'student', id: primaryStudent.id })
  });
});

// Admin əməliyyatlarını token ilə qoru
app.use((req, res, next) => {
  const p = req.path;
  const needsAdmin = (p.startsWith('/api/admin') && p !== '/api/admin/login')
    || (p === '/api/settings' && req.method !== 'GET');

  if (!needsAdmin) return next();

  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const user = verifyAuth(token);

  if (!user || user.role !== 'admin') {
    return res.status(401).json({ success: false, message: 'Admin girişi tələb olunur.' });
  }

  // Köməkçi adminlər üçün icazə yoxlaması
  if (user.id !== 'super') {
    const perm = (() => {
      if (p.includes('/api/admin/backups') || p.endsWith('/backup') || p.endsWith('/cleanup')) return 'system';
      if (p.includes('/api/admin/payment-requests') || p.includes('/api/admin/commission')
        || p.includes('/api/admin/payout') || p.includes('/api/admin/transactions') || p.includes('/api/admin/network')) return 'finance';
      if (p.includes('/api/admin/teachers')) return 'teachers';
      if (p.includes('/api/admin/ads')) return 'ads';
      if (p.includes('/api/admin/subadmins') || p.includes('/api/admin/account')) return 'settings';
      if (p === '/api/settings') return 'settings';
      return null;
    })();

    const allowed = (user.permissions || []).includes('*') || (perm && (user.permissions || []).includes(perm));
    if (perm && !allowed) {
      return res.status(403).json({ success: false, message: 'Bu əməliyyat üçün icazəniz yoxdur.' });
    }
  }

  req.admin = user;
  next();
});

// -------------------------------------------------------------
// 2. TƏNZİMLƏMƏLƏR VƏ SUPER-ADMIN
// -------------------------------------------------------------
app.get('/api/settings', (req, res) => {
  const settings = db.getSettings() || {};
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const user = verifyAuth(token);
  const isAdmin = user && user.role === 'admin';

  if (isAdmin) return res.json({ success: true, settings });

  res.json({ success: true, settings: security.publicSettings(settings) });
});

app.post('/api/settings', (req, res) => {
  const { geminiApiKey, openrouterApiKey, groqApiKey, aiProvider,
    epointEnabled, epointPublicKey, epointPrivateKey, epointApiUrl, epointCallbackSecret, epointCurrency } = req.body;
  const patch = {};

  if (geminiApiKey !== undefined) patch.geminiApiKey = String(geminiApiKey || "").trim();
  if (openrouterApiKey !== undefined) patch.openrouterApiKey = String(openrouterApiKey || "").trim();
  if (groqApiKey !== undefined) patch.groqApiKey = String(groqApiKey || "").trim();
  if (aiProvider !== undefined) patch.aiProvider = String(aiProvider || "auto").trim();
  if (req.body.openrouterModel !== undefined) patch.openrouterModel = String(req.body.openrouterModel || '').trim();

  if (req.body.jitsiDomain !== undefined) patch.jitsiDomain = String(req.body.jitsiDomain || '').trim();
  if (req.body.jitsiAppId !== undefined) patch.jitsiAppId = String(req.body.jitsiAppId || '').trim();
  if (req.body.jitsiKid !== undefined) patch.jitsiKid = String(req.body.jitsiKid || '').trim();
  if (req.body.jitsiPrivateKey !== undefined) patch.jitsiPrivateKey = String(req.body.jitsiPrivateKey || '').trim();
  if (req.body.jitsiJwtSecret !== undefined) patch.jitsiJwtSecret = String(req.body.jitsiJwtSecret || '').trim();

  if (epointEnabled !== undefined) patch.epointEnabled = !!epointEnabled;
  if (epointPublicKey !== undefined) patch.epointPublicKey = String(epointPublicKey || '').trim();
  if (epointPrivateKey !== undefined) patch.epointPrivateKey = String(epointPrivateKey || '').trim();
  if (epointApiUrl !== undefined) patch.epointApiUrl = String(epointApiUrl || '').trim();
  if (epointCallbackSecret !== undefined) patch.epointCallbackSecret = String(epointCallbackSecret || '').trim();
  if (epointCurrency !== undefined) patch.epointCurrency = String(epointCurrency || 'AZN').trim();
  if (req.body.subscriptionWarningDays !== undefined) {
    patch.subscriptionWarningDays = Math.min(60, Math.max(1, Number(req.body.subscriptionWarningDays) || 7));
  }

  const updated = db.updateSettings(patch);
  res.json({ success: true, settings: updated });
});

// -------------------------------------------------------------
// 3. MÜƏLLİMLƏR
// -------------------------------------------------------------
// Admin üçün tam tənzimləmələr (açarlar daxil)
app.get('/api/admin/settings', (req, res) => {
  res.json({ success: true, settings: db.getSettings() || {} });
});

// Admin öz hesabı
app.get('/api/admin/account', (req, res) => {
  const settings = db.getSettings() || {};
  res.json({
    success: true,
    username: settings.superAdminUsername || 'admin',
    isSuper: req.admin && req.admin.id === 'super',
    permissions: (req.admin && req.admin.permissions) || []
  });
});

app.post('/api/admin/account', (req, res) => {
  if (!req.admin || req.admin.id !== 'super') {
    return res.status(403).json({ success: false, message: 'Yalnız əsas admin hesabı dəyişə bilər.' });
  }

  const settings = db.getSettings() || {};
  const currentPassword = String(req.body.currentPassword || '');

  if (currentPassword !== (settings.superAdminPassword || 'admin')) {
    return res.status(403).json({ success: false, message: 'Cari şifrə yanlışdır.' });
  }

  const newUsername = String(req.body.username || '').trim();
  const newPassword = String(req.body.password || '').trim();

  const patch = {};
  if (newUsername) patch.superAdminUsername = newUsername;
  if (newPassword) {
    if (!isStrongPassword(newPassword)) {
      return res.status(400).json({ success: false, message: passwordPolicyMessage() });
    }
    patch.superAdminPassword = newPassword;
  }

  db.updateSettings(patch);
  res.json({ success: true, message: 'Admin hesabı yeniləndi.' });
});

// Köməkçi adminlər
app.get('/api/admin/subadmins', (req, res) => {
  const settings = db.getSettings() || {};
  const list = (settings.subAdmins || []).map(s => ({
    id: s.id, name: s.name, username: s.username, permissions: s.permissions || [], active: s.active !== false
  }));
  res.json({ success: true, subAdmins: list });
});

app.post('/api/admin/subadmins', (req, res) => {
  if (!req.admin || req.admin.id !== 'super') {
    return res.status(403).json({ success: false, message: 'Yalnız əsas admin köməkçi əlavə edə bilər.' });
  }

  const { name, username, password, permissions } = req.body;
  if (!name || !username || !password) {
    return res.status(400).json({ success: false, message: 'Ad, nikneym və şifrə tələb olunur.' });
  }

  const settings = db.getSettings() || {};
  const subAdmins = Array.isArray(settings.subAdmins) ? settings.subAdmins : [];

  if (subAdmins.some(s => s.username === String(username).trim().toLowerCase())) {
    return res.status(409).json({ success: false, message: 'Bu nikneym artıq mövcuddur.' });
  }

  const sub = {
    id: `sub_${Date.now()}`,
    name: String(name).trim(),
    username: String(username).trim().toLowerCase(),
    password: String(password),
    permissions: Array.isArray(permissions) ? permissions : [],
    active: true,
    createdAt: new Date().toISOString()
  };

  subAdmins.push(sub);
  db.updateSettings({ subAdmins });
  res.json({ success: true, subAdmin: sub });
});

app.delete('/api/admin/subadmins/:id', (req, res) => {
  if (!req.admin || req.admin.id !== 'super') {
    return res.status(403).json({ success: false, message: 'Yalnız əsas admin silə bilər.' });
  }

  const settings = db.getSettings() || {};
  const subAdmins = (settings.subAdmins || []).filter(s => s.id !== req.params.id);
  db.updateSettings({ subAdmins });

  res.json({ success: true });
});

// Müəllim/şagird API qoruması
function requireRoles(roles) {
  return (req, res, next) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const user = verifyAuth(token);

    if (!user) {
      return res.status(401).json({ success: false, message: 'Giriş tələb olunur.' });
    }

    if (user.role !== 'admin' && !roles.includes(user.role)) {
      return res.status(403).json({ success: false, message: 'Bu əməliyyat üçün icazəniz yoxdur.' });
    }

    req.user = user;
    next();
  };
}

app.use('/api/teacher', requireRoles(['teacher']));
app.use('/api/student', requireRoles(['student']));

app.use(['/api/groups', '/api/students', '/api/assignments'], (req, res, next) => {
  if (req.method === 'GET') return next();
  return requireRoles(['teacher'])(req, res, next);
});

app.use(['/api/attendance/mark', '/api/attendance/toggle', '/api/attendance/reset', '/api/attendance/online/all'], requireRoles(['teacher']));

app.get('/api/teachers', (req, res) => res.json({ success: true, teachers: db.getTeachers() }));

// Referal kodunu yoxla (qeydiyyat səhifəsi üçün)
app.get('/api/referral/:code', (req, res) => {
  const dbData = db.getDb();
  const upline = (dbData.teachers || []).find(t =>
    t.referralCode === req.params.code ||
    t.username === req.params.code ||
    ('ref_' + (t.username || t.id)) === req.params.code
  );

  if (!upline) return res.json({ success: false, valid: false });
  res.json({ success: true, valid: true, teacherName: upline.name, teacherSubject: upline.subject || '' });
});

// Müəllimin referal linki ilə özünü qeydiyyatı (avtomatik aktiv)
app.post('/api/teachers/register', (req, res) => {
  const { name, subject, phone, username, password, ref } = req.body;

  if (!name || !subject || !username || !password) {
    return res.status(400).json({ success: false, message: 'Ad, fənn, nikneym və şifrə mütləqdir.' });
  }

  const dbData = db.getDb();
  const cleanNick = String(username).trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');

  if (cleanNick.length < 3) {
    return res.status(400).json({ success: false, message: 'Nikneym ən azı 3 simvol olmalıdır.' });
  }

  const exists = (dbData.teachers || []).some(t => (t.username || '').toLowerCase() === cleanNick);
  if (exists) {
    return res.status(409).json({ success: false, message: 'Bu nikneym artıq mövcuddur.' });
  }

  const upline = ref
    ? (dbData.teachers || []).find(t =>
        t.referralCode === ref ||
        t.username === ref ||
        ('ref_' + (t.username || t.id)) === ref)
    : null;

  const trialDays = 14;
  const trialEnd = new Date(Date.now() + 86400000 * trialDays);

  const teacher = {
    id: `t_${Date.now()}`,
    username: cleanNick,
    name: String(name).trim(),
    subject: String(subject).trim(),
    phone: String(phone || '').trim(),
    email: `${cleanNick}@repetitor.az`,
    password: String(password),
    code: cleanNick,
    active: true,
    status: 'trial',
    subscriptionFee: 25,
    trialDays,
    trialExpiresAt: trialEnd.toISOString(),
    chargeDay: trialEnd.getDate(),
    referralCode: `ref_${cleanNick}_${Math.floor(1000 + Math.random() * 9000)}`,
    referredBy: upline ? upline.id : null,
    commissionRate: 0,
    walletBalance: 0,
    createdAt: new Date().toISOString()
  };

  db.addTeacher(teacher);
  res.json({ success: true, teacher, message: 'Hesabınız yaradıldı. Daxil ola bilərsiniz.' });
});

app.post('/api/teachers', (req, res) => {
  const { name, subject, phone, email, username, password, subscriptionFee, trialDays, status, referredBy } = req.body;
  if (!name || !subject) {
    return res.status(400).json({ success: false, message: "Müəllimin adı və fənni mütləqdir" });
  }

  const cleanNick = (username || name.toLowerCase().replace(/[^a-z0-9]/g, '')).toLowerCase();
  const assignedPassword = (password || "").toString();

  if (!isStrongPassword(assignedPassword)) {
    return res.status(400).json({ success: false, message: passwordPolicyMessage() });
  }
  const fee = Number(subscriptionFee) >= 0 ? Number(subscriptionFee) : 25;
  const trial = Number(trialDays) >= 0 ? Number(trialDays) : 14;

  const newTeacher = {
    id: `t_${Date.now()}`,
    username: cleanNick,
    name,
    subject,
    phone: phone || "",
    email: email || `${cleanNick}@repetitor.az`,
    password: assignedPassword,
    code: cleanNick,
    active: status !== "inactive",
    status: status || (trial > 0 ? "trial" : "active"),
    subscriptionFee: fee,
    trialDays: trial,
    trialExpiresAt: new Date(Date.now() + 86400000 * trial).toISOString(),
    referralCode: `ref_${cleanNick}_${Math.floor(1000 + Math.random() * 9000)}`,
    referredBy: referredBy || null,
    commissionRate: Number((db.getSettings() || {}).defaultCommissionRate) || 0,
    createdAt: new Date().toISOString()
  };

  db.addTeacher(newTeacher);
  res.json({ success: true, teacher: newTeacher, initialPassword: assignedPassword });
});

// Admin Müəllim İdarəetməsi (Status dəyişmə, Abunə & Sınaq, Hesabatlar)
app.post('/api/admin/teachers/:id/toggle-status', (req, res) => {
  const teacher = db.toggleTeacherActive(req.params.id);
  if (!teacher) return res.status(404).json({ success: false, message: "Müəllim tapılmadı" });
  res.json({ success: true, teacher });
});

app.post('/api/admin/teachers/:id/subscription', (req, res) => {
  const { subscriptionFee, status, trialDays } = req.body;
  const teacher = db.updateTeacherSubscription(req.params.id, { subscriptionFee, status, trialDays });
  if (!teacher) return res.status(404).json({ success: false, message: "Müəllim tapılmadı" });
  res.json({ success: true, teacher });
});

app.get('/api/admin/teachers/:id/report', (req, res) => {
  const report = db.getTeacherFullReport(req.params.id);
  if (!report) return res.status(404).json({ success: false, message: "Müəllim və ya hesabat tapılmadı" });
  res.json({ success: true, report });
});

app.post('/api/teachers/change-password', (req, res) => {
  const { teacherId, newPassword } = req.body;
  if (!isStrongPassword(newPassword)) {
    return res.status(400).json({ success: false, message: passwordPolicyMessage() });
  }
  const ok = db.updateTeacherPassword(teacherId, newPassword);
  res.json({ success: ok });
});

// -------------------------------------------------------------
// KİTABXANA — PDF / şəkil materialları
// -------------------------------------------------------------
app.get('/api/library', access.roles(['teacher'], true), (req, res) => {
  const teacherId = req.query.teacherId;
  const settings = db.getSettings() || {};
  const items = (Array.isArray(settings.libraryItems) ? settings.libraryItems : [])
    .filter(x => !teacherId || x.teacherId === teacherId);
  res.json({ success: true, items });
});

app.post('/api/library/upload', access.roles(['teacher']), upload.array('files', 10), access.roles(['teacher'], true), (req, res) => {
  const { teacherId, subject, title } = req.body;
  if (!teacherId) return res.status(400).json({ success: false, message: 'teacherId tələb olunur' });
  if (!req.files || !req.files.length) return res.status(400).json({ success: false, message: 'Fayl seçilmədi' });

  const settings = db.getSettings() || {};
  const items = Array.isArray(settings.libraryItems) ? settings.libraryItems : [];
  const created = [];

  req.files.forEach((file, i) => {
    const ext = String(path.extname(file.originalname || '')).toLowerCase();
    const type = ext === '.pdf' ? 'pdf' : 'image';
    const item = {
      id: `lib_${Date.now()}_${i}`,
      teacherId,
      title: String(title || file.originalname || `Material ${i + 1}`).slice(0, 200),
      subject: String(subject || 'Ümumi').slice(0, 80),
      type,
      url: `/uploads/${file.filename}`,
      originalName: String(file.originalname || '').slice(0, 200),
      createdAt: new Date().toISOString()
    };
    items.push(item);
    created.push(item);
  });

  db.updateSettings({ libraryItems: items.slice(-500) });
  res.json({ success: true, items: created });
});

app.post('/api/library/:id/update', access.ownLibraryItem, (req, res) => {
  const settings = db.getSettings() || {};
  const items = Array.isArray(settings.libraryItems) ? settings.libraryItems : [];
  const item = items.find(x => x.id === req.params.id);
  if (!item) return res.status(404).json({ success: false, message: 'Material tapılmadı' });

  if (req.body.title !== undefined && String(req.body.title).trim()) {
    item.title = String(req.body.title).trim().slice(0, 200);
  }
  if (req.body.subject !== undefined && String(req.body.subject).trim()) {
    item.subject = String(req.body.subject).trim().slice(0, 80);
  }

  db.updateSettings({ libraryItems: items });
  res.json({ success: true, item });
});

app.post('/api/library/:id/cover', access.ownLibraryItem, upload.single('cover'), (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, message: 'Şəkil seçilmədi' });
  const settings = db.getSettings() || {};
  const items = Array.isArray(settings.libraryItems) ? settings.libraryItems : [];
  const item = items.find(x => x.id === req.params.id);
  if (!item) return res.status(404).json({ success: false, message: 'Material tapılmadı' });

  item.coverUrl = `/uploads/${req.file.filename}`;
  db.updateSettings({ libraryItems: items });
  res.json({ success: true, coverUrl: item.coverUrl });
});

app.post('/api/library/send', access.roles(['teacher'], true), (req, res) => {
  const { teacherId, groupId, libraryId, pages } = req.body;
  if (!teacherId || !groupId || !libraryId) {
    return res.status(400).json({ success: false, message: 'Müəllim, qrup və material tələb olunur' });
  }

  const settings = db.getSettings() || {};
  const items = Array.isArray(settings.libraryItems) ? settings.libraryItems : [];
  const item = items.find(x => x.id === libraryId);
  if (!item) return res.status(404).json({ success: false, message: 'Material tapılmadı' });

  const sent = Array.isArray(settings.groupLibrary) ? settings.groupLibrary : [];
  sent.unshift({
    id: `gl_${Date.now()}`,
    teacherId,
    groupId,
    libraryId,
    title: item.title,
    url: item.url,
    type: item.type,
    pages: String(pages || '').trim(),
    createdAt: new Date().toISOString()
  });

  db.updateSettings({ groupLibrary: sent.slice(0, 500) });
  res.json({ success: true });
});

app.get('/api/student/library', (req, res) => {
  const studentId = req.query.studentId;
  const dbData = db.getDb();
  const student = (dbData.students || []).find(s => s.id === studentId || s.username === studentId);
  if (!student) return res.json({ success: true, items: [] });

  const records = (dbData.students || []).filter(s =>
    s.id === student.id ||
    (student.username && s.username && s.username.toLowerCase() === student.username.toLowerCase())
  );
  const groupIds = records.map(r => r.groupId).filter(Boolean);
  const teacherIds = records.map(r => r.teacherId).filter(Boolean);

  const settings = db.getSettings() || {};
  const sent = Array.isArray(settings.groupLibrary) ? settings.groupLibrary : [];

  const items = sent.filter(x => groupIds.includes(x.groupId) && teacherIds.includes(x.teacherId));
  res.json({ success: true, items });
});

app.delete('/api/library/:id', access.ownLibraryItem, (req, res) => {
  const settings = db.getSettings() || {};
  const items = (Array.isArray(settings.libraryItems) ? settings.libraryItems : [])
    .filter(x => x.id !== req.params.id);
  db.updateSettings({ libraryItems: items });
  res.json({ success: true });
});

// -------------------------------------------------------------
// KURSLAR — təşkilat hesabları, müəllimlər, abunə
// -------------------------------------------------------------
function getCourseList() {
  const s = db.getSettings() || {};
  return Array.isArray(s.courses) ? s.courses : [];
}

function saveCourseList(list) {
  db.updateSettings({ courses: list });
}

function courseTeacherCount(courseId) {
  const settings = db.getSettings() || {};
  return (Array.isArray(settings.courseTeachers) ? settings.courseTeachers : [])
    .filter(l => l.courseId === courseId).length;
}

function coursePublic(c) {
  const now = Date.now();
  const paidUntil = c.subscriptionPaidUntil ? new Date(c.subscriptionPaidUntil).getTime() : 0;
  const trialUntil = c.trialExpiresAt ? new Date(c.trialExpiresAt).getTime() : 0;
  const activeUntil = Math.max(paidUntil, trialUntil);
  const teacherCount = courseTeacherCount(c.id);
  const perTeacherFee = Number(c.perTeacherFee !== undefined ? c.perTeacherFee : (c.subscriptionFee !== undefined ? c.subscriptionFee : 20)) || 0;

  return {
    id: c.id,
    name: c.name,
    username: c.username,
    perTeacherFee,
    subscriptionFee: perTeacherFee,
    teacherCount,
    monthlyTotal: round2(perTeacherFee * teacherCount),
    trialDays: Number(c.trialDays) || 0,
    trialExpiresAt: c.trialExpiresAt || null,
    subscriptionPaidUntil: c.subscriptionPaidUntil || null,
    active: c.active !== false,
    createdAt: c.createdAt,
    activeNow: activeUntil > now,
    daysLeft: activeUntil > 0 ? Math.ceil((activeUntil - now) / 86400000) : null
  };
}

app.get('/api/admin/receivables', (req, res) => {
  const dbData = db.getDb();
  const now = Date.now();

  const teacherToActivate = [];
  const teacherDebtors = [];

  (dbData.teachers || []).forEach(t => {
    const fee = Number(t.subscriptionFee) || 25;
    const hasStudents = (dbData.students || []).some(s => s.teacherId === t.id);
    if (!hasStudents) return;

    const balance = Number(t.walletBalance) || 0;
    const paidTs = t.subscriptionPaidUntil ? new Date(t.subscriptionPaidUntil).getTime() : 0;
    const trialTs = t.trialExpiresAt ? new Date(t.trialExpiresAt).getTime() : 0;
    const activeNow = Math.max(paidTs, trialTs) > now;
    const paidNow = paidTs > now;
    const trialNow = trialTs > now;

    if (!activeNow || (trialNow && !paidNow)) {
      teacherToActivate.push({ id: t.id, name: t.name, amount: fee, reason: !activeNow ? 'Müddət bitib' : 'Sınaq müddəti' });
    } else if (balance < 0) {
      teacherDebtors.push({ id: t.id, name: t.name, amount: round2(Math.abs(balance)) });
    }
  });

  const courseToActivate = [];
  const courseDebtors = [];

  getCourseList().forEach(c => {
    const info = coursePublic(c);
    if (!info.teacherCount) return;

    const paidTs = c.subscriptionPaidUntil ? new Date(c.subscriptionPaidUntil).getTime() : 0;
    const trialTs = c.trialExpiresAt ? new Date(c.trialExpiresAt).getTime() : 0;
    const paidNow = paidTs > now;
    const trialNow = trialTs > now;

    if (!info.activeNow || (trialNow && !paidNow)) {
      courseToActivate.push({
        id: c.id,
        name: c.name,
        amount: info.monthlyTotal,
        teacherCount: info.teacherCount,
        reason: !info.activeNow ? 'Müddət bitib' : 'Sınaq müddəti'
      });
    }
  });

  const sum = (arr) => round2(arr.reduce((a, x) => a + (Number(x.amount) || 0), 0));

  res.json({
    success: true,
    teachers: { toActivate: teacherToActivate, debtors: teacherDebtors },
    courses: { toActivate: courseToActivate, debtors: courseDebtors },
    totals: {
      teachersToActivate: sum(teacherToActivate),
      teachersDebtors: sum(teacherDebtors),
      coursesToActivate: sum(courseToActivate),
      coursesDebtors: sum(courseDebtors)
    }
  });
});

app.get('/api/admin/courses', (req, res) => {
  res.json({ success: true, courses: getCourseList().map(coursePublic) });
});

app.post('/api/admin/courses', (req, res) => {
  const { name, username, password, subscriptionFee, trialDays } = req.body;
  if (!String(name || '').trim() || !String(username || '').trim()) {
    return res.status(400).json({ success: false, message: 'Kurs adı və nikneym tələb olunur' });
  }
  if (!isStrongPassword(password)) {
    return res.status(400).json({ success: false, message: passwordPolicyMessage() });
  }

  const list = getCourseList();
  const cleanUsername = String(username).trim().toLowerCase();
  if (list.some(c => String(c.username).toLowerCase() === cleanUsername)) {
    return res.status(400).json({ success: false, message: 'Bu nikneym artıq mövcuddur' });
  }

  const trial = Math.max(0, Number(trialDays) || 0);
  const course = {
    id: `course_${Date.now()}`,
    name: String(name).trim(),
    username: cleanUsername,
    password: String(password),
    perTeacherFee: Number(subscriptionFee) > 0 ? Number(subscriptionFee) : 20,
    subscriptionFee: Number(subscriptionFee) > 0 ? Number(subscriptionFee) : 20,
    trialDays: trial,
    trialExpiresAt: new Date(Date.now() + trial * 86400000).toISOString(),
    subscriptionPaidUntil: null,
    active: true,
    createdAt: new Date().toISOString()
  };

  list.push(course);
  saveCourseList(list);
  res.json({ success: true, course: coursePublic(course) });
});

app.post('/api/admin/courses/:id/update', (req, res) => {
  const list = getCourseList();
  const course = list.find(c => c.id === req.params.id);
  if (!course) return res.status(404).json({ success: false, message: 'Kurs tapılmadı' });

  if (req.body.name !== undefined) course.name = String(req.body.name).trim();
  if (req.body.perTeacherFee !== undefined) course.perTeacherFee = Number(req.body.perTeacherFee) || 0;
  if (req.body.subscriptionFee !== undefined) {
    course.perTeacherFee = Number(req.body.subscriptionFee) || 0;
    course.subscriptionFee = course.perTeacherFee;
  }
  if (req.body.trialDays !== undefined) {
    course.trialDays = Math.max(0, Number(req.body.trialDays) || 0);
    course.trialExpiresAt = new Date(Date.now() + course.trialDays * 86400000).toISOString();
  }
  if (req.body.active !== undefined) course.active = !!req.body.active;

  saveCourseList(list);
  res.json({ success: true, course: coursePublic(course) });
});

app.post('/api/admin/courses/:id/pay', (req, res) => {
  const months = Math.min(12, Math.max(1, Number(req.body.months) || 1));
  const list = getCourseList();
  const course = list.find(c => c.id === req.params.id);
  if (!course) return res.status(404).json({ success: false, message: 'Kurs tapılmadı' });

  const fees = coursePublic(course);
  const amount = round2((Number(fees.perTeacherFee) || 0) * (Number(fees.teacherCount) || 0) * months);
  const base = Math.max(
    new Date(course.subscriptionPaidUntil || 0).getTime(),
    new Date(course.trialExpiresAt || 0).getTime(),
    Date.now()
  );
  course.subscriptionPaidUntil = new Date(base + months * 30 * 86400000).toISOString();
  saveCourseList(list);

  const dbData = db.getDb();
  if (!dbData.subscriptionTransactions) dbData.subscriptionTransactions = [];
  dbData.subscriptionTransactions.unshift({
    id: `ctrx_${Date.now()}`,
    teacherId: course.id,
    teacherName: course.name,
    amount,
    months,
    type: 'course',
    status: 'paid',
    paidAt: new Date().toISOString(),
    createdAt: new Date().toISOString()
  });
  db.saveDb(dbData);

  res.json({ success: true, course: coursePublic(course), amount });
});

app.post('/api/course/register', (req, res) => {
  const name = String(req.body.name || '').trim();
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '').trim();

  if (!name || !username) {
    return res.status(400).json({ success: false, message: 'Kurs adı və nikneym tələb olunur' });
  }
  if (!isStrongPassword(password)) {
    return res.status(400).json({ success: false, message: passwordPolicyMessage() });
  }

  const list = getCourseList();
  if (list.some(c => String(c.username).toLowerCase() === username)) {
    return res.status(400).json({ success: false, message: 'Bu nikneym artıq mövcuddur' });
  }

  const trial = 14;
  const course = {
    id: `course_${Date.now()}`,
    name,
    username,
    password,
    perTeacherFee: 20,
    subscriptionFee: 20,
    trialDays: trial,
    trialExpiresAt: new Date(Date.now() + trial * 86400000).toISOString(),
    subscriptionPaidUntil: null,
    active: true,
    selfRegistered: true,
    createdAt: new Date().toISOString()
  };

  list.push(course);
  saveCourseList(list);

  const token = signAuth({ role: 'course', courseId: course.id, username: course.username });
  res.json({ success: true, token, course: coursePublic(course) });
});

app.post('/api/course/:id/pay-online', async (req, res) => {
  const months = Math.min(12, Math.max(1, Number(req.body.months) || 1));
  const list = getCourseList();
  const course = list.find(c => c.id === req.params.id);
  if (!course) return res.status(404).json({ success: false, message: 'Kurs tapılmadı' });

  const settings = db.getSettings() || {};
  if (!settings.epointEnabled || !settings.epointPublicKey) {
    return res.status(400).json({
      success: false,
      code: 'EPOINT_NOT_CONFIGURED',
      message: 'Onlayn ödəniş hələ aktiv deyil. Admin Epoint açarını əlavə etməlidir.'
    });
  }

  const info = coursePublic(course);
  const amount = round2((Number(info.monthlyTotal) || 0) * months);
  if (amount <= 0) {
    return res.status(400).json({ success: false, message: 'Ödəniləcək məbləğ yoxdur (müəllim sayı 0 ola bilər).' });
  }

  const orderId = `course_${course.id}_${Date.now()}`;

  if (!db.subscriptionTransactions) db.subscriptionTransactions = [];
  const dbData = db.getDb();
  if (!dbData.subscriptionTransactions) dbData.subscriptionTransactions = [];
  dbData.subscriptionTransactions.unshift({
    id: orderId,
    courseId: course.id,
    teacherId: course.id,
    teacherName: course.name,
    amount,
    months,
    type: 'course_subscription',
    status: 'pending',
    createdAt: new Date().toISOString()
  });
  db.saveDb(dbData);

  try {
    const result = await createEpointPayment(req, {
      amount,
      orderId,
      description: `${course.name} — kurs abunəliyi (${months} ay)`
    });

    const data = result.data || {};
    const payUrl = data.redirect_url || data.redirectUrl || data.payment_url || data.url;

    if (!result.ok || !payUrl) {
      return res.status(502).json({ success: false, message: data.message || data.error || 'Epoint ödəniş linki alınmadı.' });
    }

    res.json({ success: true, orderId, payUrl, amount });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Epoint xətası: ' + e.message });
  }
});

app.post('/api/course/login', (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '').trim();

  const course = getCourseList().find(c => String(c.username).toLowerCase() === username && c.active !== false);
  if (course && String(course.password) === password) {
    const token = signAuth({ role: 'course', courseId: course.id, username: course.username });
    return res.json({ success: true, token, course: coursePublic(course) });
  }

  // Kurs işçisi (kassir/köməkçi)
  const settings = db.getSettings() || {};
  const staffList = Array.isArray(settings.courseStaff) ? settings.courseStaff : [];
  const staff = staffList.find(s => String(s.username).toLowerCase() === username && s.active !== false && String(s.password) === password);
  if (staff) {
    const owner = getCourseList().find(c => c.id === staff.courseId);
    if (!owner) return res.status(401).json({ success: false, message: 'Kurs tapılmadı' });

    const token = signAuth({ role: 'course_staff', courseId: owner.id, staffId: staff.id, username: staff.username });
    return res.json({
      success: true,
      token,
      course: coursePublic(owner),
      staff: { id: staff.id, name: staff.name, permissions: staff.permissions || [] }
    });
  }

  return res.status(401).json({ success: false, message: 'Nikneym və ya şifrə yanlışdır' });
});

app.get('/api/course/:id/staff', (req, res) => {
  const settings = db.getSettings() || {};
  const list = (Array.isArray(settings.courseStaff) ? settings.courseStaff : [])
    .filter(s => s.courseId === req.params.id)
    .map(s => ({ id: s.id, name: s.name, username: s.username, permissions: s.permissions || [], active: s.active !== false }));
  res.json({ success: true, staff: list });
});

app.post('/api/course/:id/staff', (req, res) => {
  const name = String(req.body.name || '').trim();
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '').trim();
  const permissions = Array.isArray(req.body.permissions) ? req.body.permissions : [];

  if (!name || !username) return res.status(400).json({ success: false, message: 'Ad və nikneym tələb olunur' });
  if (!isStrongPassword(password)) return res.status(400).json({ success: false, message: passwordPolicyMessage() });

  const settings = db.getSettings() || {};
  const staffList = Array.isArray(settings.courseStaff) ? settings.courseStaff : [];
  if (staffList.some(s => String(s.username).toLowerCase() === username)) {
    return res.status(400).json({ success: false, message: 'Bu nikneym artıq işçi kimi mövcuddur' });
  }
  if (getCourseList().some(c => String(c.username).toLowerCase() === username)) {
    return res.status(400).json({ success: false, message: 'Bu nikneym kurs tərəfindən tutulub' });
  }

  const member = {
    id: `staff_${Date.now()}`,
    courseId: req.params.id,
    name,
    username,
    password,
    permissions,
    active: true,
    createdAt: new Date().toISOString()
  };

  staffList.push(member);
  db.updateSettings({ courseStaff: staffList });
  res.json({ success: true, staff: { id: member.id, name, username, permissions } });
});

app.post('/api/course/:id/staff/:staffId/update', (req, res) => {
  const settings = db.getSettings() || {};
  const staffList = Array.isArray(settings.courseStaff) ? settings.courseStaff : [];
  const member = staffList.find(s => s.courseId === req.params.id && s.id === req.params.staffId);
  if (!member) return res.status(404).json({ success: false, message: 'İşçi tapılmadı' });

  if (Array.isArray(req.body.permissions)) member.permissions = req.body.permissions;
  if (req.body.active !== undefined) member.active = !!req.body.active;
  if (req.body.name !== undefined) member.name = String(req.body.name).trim();
  if (req.body.password && String(req.body.password).trim()) {
    if (!isStrongPassword(req.body.password)) return res.status(400).json({ success: false, message: passwordPolicyMessage() });
    member.password = String(req.body.password).trim();
  }

  db.updateSettings({ courseStaff: staffList });
  res.json({ success: true });
});

app.post('/api/course/:id/staff/:staffId/remove', (req, res) => {
  const settings = db.getSettings() || {};
  const staffList = (Array.isArray(settings.courseStaff) ? settings.courseStaff : [])
    .filter(s => !(s.courseId === req.params.id && s.id === req.params.staffId));
  db.updateSettings({ courseStaff: staffList });
  res.json({ success: true });
});

app.get('/api/course/:id', (req, res) => {
  const course = getCourseList().find(c => c.id === req.params.id);
  if (!course) return res.status(404).json({ success: false, message: 'Kurs tapılmadı' });
  res.json({ success: true, course: coursePublic(course) });
});

app.get('/api/course/:id/teachers', (req, res) => {
  const settings = db.getSettings() || {};
  const links = (Array.isArray(settings.courseTeachers) ? settings.courseTeachers : []).filter(x => x.courseId === req.params.id);
  const dbData = db.getDb();

  const teachers = links.map(l => {
    const t = (dbData.teachers || []).find(x => x.id === l.teacherId);
    return {
      teacherId: l.teacherId,
      name: t ? t.name : 'Müəllim',
      subject: t ? t.subject : '',
      username: t ? t.username : '',
      payType: l.payType || 'percent',
      payValue: Number(l.payValue) || 0,
      joinedAt: l.joinedAt
    };
  });

  res.json({ success: true, teachers });
});

app.post('/api/course/:id/teachers', (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const payType = req.body.payType === 'salary' ? 'salary' : 'percent';
  const payValue = Math.max(0, Number(req.body.payValue) || 0);

  const dbData = db.getDb();
  const teacher = (dbData.teachers || []).find(t => String(t.username || '').toLowerCase() === username);
  if (!teacher) {
    return res.status(404).json({ success: false, message: 'Bu nikneymlə müəllim tapılmadı. Əvvəlcə qeydiyyatdan keçməlidir.' });
  }

  const settings = db.getSettings() || {};
  const links = Array.isArray(settings.courseTeachers) ? settings.courseTeachers : [];
  const existing = links.find(l => l.courseId === req.params.id && l.teacherId === teacher.id);

  if (existing) {
    existing.payType = payType;
    existing.payValue = payValue;
  } else {
    links.push({
      courseId: req.params.id,
      teacherId: teacher.id,
      payType,
      payValue,
      joinedAt: new Date().toISOString()
    });
  }

  db.updateSettings({ courseTeachers: links });
  res.json({ success: true, message: `${teacher.name} kursa əlavə olundu.` });
});

app.post('/api/course/:id/teachers/:teacherId/remove', (req, res) => {
  const settings = db.getSettings() || {};
  const links = (Array.isArray(settings.courseTeachers) ? settings.courseTeachers : [])
    .filter(l => !(l.courseId === req.params.id && l.teacherId === req.params.teacherId));
  db.updateSettings({ courseTeachers: links });
  res.json({ success: true });
});

app.get('/api/teacher/courses', (req, res) => {
  const teacherId = req.query.teacherId;
  const settings = db.getSettings() || {};
  const links = (Array.isArray(settings.courseTeachers) ? settings.courseTeachers : [])
    .filter(l => l.teacherId === teacherId);

  const courses = getCourseList()
    .filter(c => c.active !== false && links.some(l => l.courseId === c.id))
    .map(coursePublic);

  res.json({ success: true, courses });
});

app.get('/api/course/:id/students', (req, res) => {
  const settings = db.getSettings() || {};
  const links = (Array.isArray(settings.courseTeachers) ? settings.courseTeachers : []).filter(l => l.courseId === req.params.id);
  const teacherIds = links.map(l => l.teacherId);
  const dbData = db.getDb();

  const groups = (dbData.groups || []).filter(g => g.courseId === req.params.id);
  const groupIds = groups.map(g => g.id);
  const students = (dbData.students || [])
    .filter(s => groupIds.includes(s.groupId))
    .map(s => {
      const pay = db.getStudentPaymentStatus(s.id, s.groupId);
      const group = groups.find(g => g.id === s.groupId);
      const teacher = (dbData.teachers || []).find(t => t.id === s.teacherId);
      return {
        id: s.id,
        name: s.name,
        groupId: s.groupId,
        groupName: group ? group.name : '',
        teacherName: teacher ? teacher.name : '',
        paymentStatus: pay ? {
          statusLabel: pay.statusLabel,
          remainingLessons: pay.remainingLessons,
          debtAmount: pay.debtAmount,
          totalAmountPaid: pay.totalAmountPaid,
          monthTotalLessons: pay.monthTotalLessons,
          monthHeldLessons: pay.monthHeldLessons
        } : null
      };
    });

  res.json({ success: true, groups: groups.map(g => ({ id: g.id, name: g.name, teacherId: g.teacherId })), students });
});

// Kurs maliyyəsi — gəlir, xərc, müəllim ödənişləri
function courseFinancials(courseId) {
  const dbData = db.getDb();
  const settings = db.getSettings() || {};
  const groups = (dbData.groups || []).filter(g => g.courseId === courseId);
  const groupIds = new Set(groups.map(g => g.id));
  const teacherIds = new Set(groups.map(g => g.teacherId));

  const payments = (dbData.payments || []).filter(p => groupIds.has(p.groupId));
  const income = round2(payments.reduce((a, p) => a + (Number(p.amount) || 0), 0));

  const expenses = (Array.isArray(settings.courseExpenses) ? settings.courseExpenses : []).filter(e => e.courseId === courseId);
  const payouts = (Array.isArray(settings.coursePayouts) ? settings.coursePayouts : []).filter(p => p.courseId === courseId);

  const totalExpenses = round2(expenses.reduce((a, e) => a + (Number(e.amount) || 0), 0));
  const totalPayouts = round2(payouts.reduce((a, p) => a + (Number(p.amount) || 0), 0));
  const net = round2(income - totalExpenses - totalPayouts);

  const byTeacher = {};
  groups.forEach(g => {
    const t = (dbData.teachers || []).find(x => x.id === g.teacherId);
    if (!byTeacher[g.teacherId]) {
      byTeacher[g.teacherId] = {
        teacherId: g.teacherId,
        name: t ? t.name : 'Müəllim',
        subject: t ? t.subject : '',
        income: 0,
        paid: 0
      };
    }
    const gi = round2(payments.filter(p => p.groupId === g.id).reduce((a, p) => a + (Number(p.amount) || 0), 0));
    byTeacher[g.teacherId].income = round2(byTeacher[g.teacherId].income + gi);
  });

  payouts.forEach(p => {
    if (byTeacher[p.teacherId]) byTeacher[p.teacherId].paid = round2(byTeacher[p.teacherId].paid + (Number(p.amount) || 0));
  });

  return { income, expenses, payouts, totalExpenses, totalPayouts, net, byTeacher: Object.values(byTeacher) };
}

app.get('/api/course/:id/finance', (req, res) => {
  const f = courseFinancials(req.params.id);
  res.json({ success: true, finance: f });
});

app.get('/api/course/:id/expenses', (req, res) => {
  const settings = db.getSettings() || {};
  const list = (Array.isArray(settings.courseExpenses) ? settings.courseExpenses : []).filter(e => e.courseId === req.params.id);
  res.json({ success: true, expenses: list });
});

app.post('/api/course/:id/expenses', (req, res) => {
  const value = round2(Number(req.body.amount) || 0);
  if (value <= 0) return res.status(400).json({ success: false, message: 'Məbləğ düzgün deyil' });

  const settings = db.getSettings() || {};
  const list = Array.isArray(settings.courseExpenses) ? settings.courseExpenses : [];
  list.unshift({
    id: `cexp_${Date.now()}`,
    courseId: req.params.id,
    amount: value,
    category: String(req.body.category || 'Digər').slice(0, 60),
    note: String(req.body.note || '').slice(0, 200),
    date: String(req.body.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
    createdAt: new Date().toISOString()
  });
  db.updateSettings({ courseExpenses: list.slice(0, 1000) });
  res.json({ success: true });
});

app.delete('/api/course/:id/expenses/:expenseId', (req, res) => {
  const settings = db.getSettings() || {};
  const list = (Array.isArray(settings.courseExpenses) ? settings.courseExpenses : [])
    .filter(e => !(e.courseId === req.params.id && e.id === req.params.expenseId));
  db.updateSettings({ courseExpenses: list });
  res.json({ success: true });
});

app.post('/api/course/:id/payouts', (req, res) => {
  const { teacherId, amount, note } = req.body;
  const value = round2(Number(amount) || 0);
  if (value <= 0) return res.status(400).json({ success: false, message: 'Məbləğ düzgün deyil' });

  const settings = db.getSettings() || {};
  const links = Array.isArray(settings.courseTeachers) ? settings.courseTeachers : [];
  const link = links.find(l => l.courseId === req.params.id && l.teacherId === teacherId);
  if (!link) return res.status(400).json({ success: false, message: 'Müəllim bu kursa aid deyil' });

  const dbData = db.getDb();
  const teacher = (dbData.teachers || []).find(t => t.id === teacherId);
  const course = getCourseList().find(c => c.id === req.params.id);

  const list = Array.isArray(settings.coursePayouts) ? settings.coursePayouts : [];
  list.unshift({
    id: `cpayout_${Date.now()}`,
    courseId: req.params.id,
    courseName: course ? course.name : 'Kurs',
    teacherId,
    teacherName: teacher ? teacher.name : 'Müəllim',
    amount: value,
    note: String(note || '').slice(0, 200),
    createdAt: new Date().toISOString()
  });
  db.updateSettings({ coursePayouts: list.slice(0, 1000) });
  res.json({ success: true });
});

app.delete('/api/course/:id/payouts/:payoutId', (req, res) => {
  const settings = db.getSettings() || {};
  const list = (Array.isArray(settings.coursePayouts) ? settings.coursePayouts : [])
    .filter(p => !(p.courseId === req.params.id && p.id === req.params.payoutId));
  db.updateSettings({ coursePayouts: list });
  res.json({ success: true });
});

app.post('/api/course/:id/payment', (req, res) => {
  const { studentId, amount, note, lessonsAdded } = req.body;
  const dbData = db.getDb();
  const student = (dbData.students || []).find(s => s.id === studentId);
  if (!student) return res.status(404).json({ success: false, message: 'Şagird tapılmadı' });

  const group = (dbData.groups || []).find(g => g.id === student.groupId);
  if (!group || group.courseId !== req.params.id) {
    return res.status(400).json({ success: false, message: 'Şagird bu kursa aid deyil' });
  }

  const value = round2(Number(amount) || 0);
  if (value <= 0) return res.status(400).json({ success: false, message: 'Məbləğ düzgün deyil' });

  if (!dbData.payments) dbData.payments = [];
  dbData.payments.unshift({
    id: `pay_${Date.now()}`,
    studentId: student.id,
    teacherId: student.teacherId,
    groupId: student.groupId,
    amount: value,
    date: new Date().toISOString().slice(0, 10),
    method: 'cash',
    lessonsAdded: Number(lessonsAdded) || Number(group.lessonCount) || 8,
    note: String(note || 'Kurs ödənişi').slice(0, 200),
    courseId: req.params.id,
    createdAt: new Date().toISOString()
  });

  db.saveDb(dbData);
  res.json({ success: true });
});

// -------------------------------------------------------------
// 4. QRUPLAR
// -------------------------------------------------------------
app.get('/api/groups', (req, res) => {
  const teacherId = req.query.teacherId;
  const groups = db.getGroups(teacherId);
  const students = db.getStudents(teacherId);

  const enriched = groups.map(g => {
    const count = students.filter(s => s.groupId === g.id).length;
    const max = Number(g.maxStudents) || 8;
    return { ...g, ...computeGroupMonthStats(g), maxStudents: max, studentCount: count, freeSeats: Math.max(0, max - count) };
  });

  res.json({ success: true, groups: enriched });
});

app.post('/api/groups', (req, res) => {
  const { teacherId, name, subject, days, daySchedules, time, schedule, feeType, feeAmount, lessonCount, lessonDuration, perLessonPrice, maxStudents, area, routes, lat, lng, isPublic, showSeats, showPrice, showPhoto, paymentMode, paymentDueDay, courseId } = req.body;
  const selectedDays = Array.isArray(days) ? days : [];

  let scheduleText;
  if (daySchedules && Object.keys(daySchedules).length > 0) {
    scheduleText = Object.entries(daySchedules).map(([d, t]) => `${d} — ${t}`).join(', ');
  } else {
    scheduleText = schedule || (selectedDays.length > 0 ? `${selectedDays.join(', ')} — ${time || '15:00'}` : 'Təyin olunmayıb');
  }

  const capacity = Math.min(50, Math.max(1, Number(maxStudents) || 8));

  const newGroup = {
    id: `g_${Date.now()}`,
    teacherId,
    name,
    subject: subject || "Ümumi",
    days: selectedDays,
    daySchedules: daySchedules || {},
    time: time || (daySchedules ? Object.values(daySchedules)[0] : '15:00') || '15:00',
    schedule: scheduleText,
    feeType: feeType || "monthly",
    feeAmount: Number(feeAmount) || 0,
    lessonCount: lessonCount ? Number(lessonCount) : null,
    lessonDuration: lessonDuration || null,
    perLessonPrice: perLessonPrice ? Number(perLessonPrice) : null,
    maxStudents: capacity,
    area: String(area || (db.getTeacherById(teacherId) && db.getTeacherById(teacherId).address) || '').trim(),
    routes: String(routes || '').trim(),
    lat: lat !== undefined && lat !== null && lat !== '' ? Number(lat) : ((db.getTeacherById(teacherId) || {}).lat || null),
    lng: lng !== undefined && lng !== null && lng !== '' ? Number(lng) : ((db.getTeacherById(teacherId) || {}).lng || null),
    isPublic: !!isPublic,
    showSeats: showSeats !== false,
    showPrice: showPrice !== false,
    showPhoto: showPhoto !== false,
    paymentMode: paymentMode === 'postpaid' ? 'postpaid' : 'advance',
    paymentDueDay: Math.min(28, Math.max(1, Number(paymentDueDay) || 5)),
    courseId: courseId || null,
    createdAt: new Date().toISOString()
  };

  db.addGroup(newGroup);
  res.json({ success: true, group: newGroup });
});

app.delete('/api/groups/:id', (req, res) => {
  db.deleteGroup(req.params.id);
  res.json({ success: true });
});

// Qrupun maksimum şagird tutumunu dəyiş
app.post('/api/groups/:id/capacity', (req, res) => {
  const dbData = db.getDb();
  const group = (dbData.groups || []).find(g => g.id === req.params.id);
  if (!group) return res.status(404).json({ success: false, message: 'Qrup tapılmadı' });

  const count = (dbData.students || []).filter(s => s.groupId === group.id).length;
  const max = Math.min(50, Math.max(1, Number(req.body.maxStudents) || 8));

  if (max < count) {
    return res.status(400).json({
      success: false,
      message: `Qrupda artıq ${count} şagird var — tutum ${count}-dən az ola bilməz.`
    });
  }

  group.maxStudents = max;
  db.saveDb(dbData);
  res.json({ success: true, group: { ...group, studentCount: count, freeSeats: Math.max(0, max - count) } });
});

// Qrupu axtarışda göstər / gizlət
app.post('/api/groups/:id/publish', (req, res) => {
  const dbData = db.getDb();
  const group = (dbData.groups || []).find(g => g.id === req.params.id);
  if (!group) return res.status(404).json({ success: false, message: 'Qrup tapılmadı' });

  group.isPublic = !!req.body.isPublic;
  db.saveDb(dbData);
  res.json({ success: true, group });
});

// Axtarışda nə görünsün: yer sayı, qiymət, müəllim şəkli
app.post('/api/groups/:id/display', (req, res) => {
  const dbData = db.getDb();
  const group = (dbData.groups || []).find(g => g.id === req.params.id);
  if (!group) return res.status(404).json({ success: false, message: 'Qrup tapılmadı' });

  group.showSeats = req.body.showSeats !== false;
  group.showPrice = req.body.showPrice !== false;
  group.showPhoto = req.body.showPhoto !== false;

  db.saveDb(dbData);
  res.json({ success: true, group });
});

// --- AĞILLI AXTARIŞ: səhv yazılış, hərf uyğunsuzluğu və sinonimlər ---
const AZ_FOLD = { 'ə': 'e', 'ö': 'o', 'ü': 'u', 'ğ': 'g', 'ş': 's', 'ç': 'c', 'ı': 'i' };

function azNorm(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[əöüğşçı]/g, ch => AZ_FOLD[ch])
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function editDistance(a, b) {
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;

  const dp = [];
  for (let i = 0; i <= m; i++) {
    dp[i] = [i];
    for (let j = 1; j <= n; j++) dp[i][j] = 0;
  }
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }
  return dp[m][n];
}

function fuzzyIncludes(haystackNorm, needleNorm, maxDist) {
  if (!needleNorm) return true;

  const hay = String(haystackNorm || '');
  const needle = String(needleNorm || '');
  if (hay.includes(needle)) return true;

  const words = hay.split(' ').filter(Boolean);
  if (words.some(w => needle.length >= 3 && w.startsWith(needle))) return true;

  const limit = maxDist == null ? (needle.length <= 4 ? 1 : 2) : maxDist;
  return words.some(w => Math.abs(w.length - needle.length) <= limit && editDistance(w, needle) <= limit);
}

const SUBJECT_SYNONYMS = [
  { canonical: 'riyaziyyat', label: 'Riyaziyyat', words: ['riyaziyyat', 'riyaziyat', 'riyaz', 'matematika', 'math', 'matematik'] },
  { canonical: 'fizika', label: 'Fizika', words: ['fizika', 'fizik', 'physics'] },
  { canonical: 'kimya', label: 'Kimya', words: ['kimya', 'ximya', 'chemistry'] },
  { canonical: 'biologiya', label: 'Biologiya', words: ['biologiya', 'bio', 'biology'] },
  { canonical: 'tarix', label: 'Tarix', words: ['tarix', 'history'] },
  { canonical: 'edebiyyat', label: 'Ədəbiyyat', words: ['edebiyyat', 'edebiyat', 'literature'] },
  { canonical: 'azerbaycan dili', label: 'Azərbaycan dili', words: ['azerbaycan dili', 'az dili', 'azerbaycan', 'azerbaijani'] },
  { canonical: 'ingilis dili', label: 'İngilis dili', words: ['ingilis dili', 'ingilis', 'ingiliz', 'english'] },
  { canonical: 'rus dili', label: 'Rus dili', words: ['rus dili', 'rus', 'russian'] },
  { canonical: 'informatika', label: 'İnformatika', words: ['informatika', 'it', 'komputer', 'computer', 'proqramlasdirma'] },
  { canonical: 'cografiya', label: 'Coğrafiya', words: ['cografiya', 'geography'] },
  { canonical: 'hendese', label: 'Həndəsə', words: ['hendese', 'geometry'] }
];

function matchSubject(queryNorm) {
  const q = azNorm(queryNorm);
  if (!q) return null;

  for (const s of SUBJECT_SYNONYMS) {
    if (s.words.some(w => azNorm(w) === q)) return s;
  }
  for (const s of SUBJECT_SYNONYMS) {
    if (s.words.some(w => fuzzyIncludes(azNorm(w), q, 2))) return s;
  }
  return null;
}

function subjectCanonical(subjectName) {
  const n = azNorm(subjectName);
  if (!n) return '';

  for (const s of SUBJECT_SYNONYMS) {
    if (s.words.some(w => azNorm(w) === n || n.includes(azNorm(w)))) return s.canonical;
  }

  const m = matchSubject(n);
  return m ? m.canonical : n;
}

function extractRouteNumber(queryNorm) {
  const q = azNorm(queryNorm);
  const m = q.match(/(?:avtobus|marsrut|nomreli|nomre)\s*(\d{1,3})/) || q.match(/(\d{1,3})\s*(?:avtobus|marsrut|nomreli|nomre)/);
  return m ? m[1] : null;
}

function suggestSubjects(queryNorm) {
  const tokens = azNorm(queryNorm).split(' ').filter(t => t.length >= 3);
  if (tokens.length === 0) return [];

  const scored = SUBJECT_SYNONYMS.map(s => {
    let best = 99;
    s.words.forEach(w => {
      const wn = azNorm(w);
      tokens.forEach(t => {
        const d = editDistance(wn, t);
        if (d < best) best = d;
      });
    });
    return { label: s.label, dist: best };
  });

  return scored
    .filter(x => x.dist <= 3)
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 3)
    .map(x => x.label);
}

// İCTİMAİ KATALOQ: yalnız paylaşılan qruplar (şəxsi məlumat yoxdur)
app.get('/api/public/groups', (req, res) => {
  const dbData = db.getDb();
  const subjectRaw = String(req.query.subject || '').trim();
  const qRaw = String(req.query.q || '').trim();
  const day = String(req.query.day || '').trim().toLowerCase();
  const onlyFree = String(req.query.onlyFree || '') === '1';

  const qNorm = azNorm(qRaw);
  const subjNorm = azNorm(subjectRaw);
  const subjMatch = subjNorm ? matchSubject(subjNorm) : null;
  const subjCanon = subjNorm ? (subjMatch ? subjMatch.canonical : subjNorm) : '';
  const routeNumber = extractRouteNumber(qRaw);

  const stopWords = ['avtobus', 'marsrut', 'nomreli', 'nomre', 'yaxin', 'yani', 'civarinda'];

  const result = (dbData.groups || [])
    .filter(g => g.isPublic)
    .map(g => {
      const teacher = (dbData.teachers || []).find(t => t.id === g.teacherId);
      const count = (dbData.students || []).filter(s => s.groupId === g.id).length;
      const max = Number(g.maxStudents) || 8;
      const subject = (teacher && teacher.subject) || g.subject || 'Fənn';

      const syn = SUBJECT_SYNONYMS.find(s => s.canonical === subjectCanonical(subject));
      const haystack = azNorm([
        g.name, subject, g.area, g.routes, teacher && teacher.name,
        g.schedule, (g.days || []).join(' '), syn ? syn.words.join(' ') : ''
      ].join(' '));

      const actualFree = Math.max(0, max - count);
      const vis = (teacher && teacher.visibility) || {};
      const showSeats = g.showSeats !== false && vis.seats !== false;
      const showPrice = g.showPrice !== false && vis.price !== false;
      const showPhoto = g.showPhoto !== false;
      const showMap = vis.map !== false;

      return {
        id: g.id,
        teacherId: g.teacherId,
        name: g.name,
        subject,
        schedule: g.schedule || '',
        days: g.days || [],
        area: showMap ? (g.area || '') : '',
        routes: showMap ? (g.routes || '') : '',
        feeType: g.feeType || 'monthly',
        feeAmount: showPrice ? (Number(g.feeAmount) || 0) : null,
        priceHidden: !showPrice,
        teacherName: teacher ? teacher.name : 'Müəllim',
        teacherPhone: (teacher && teacher.showPhone === true) ? (teacher.phone || '') : '',
        photoUrl: (teacher && showPhoto) ? (teacher.photoUrl || '') : '',
        showSeats,
        showPrice,
        showPhoto,
        studentCount: showSeats ? count : null,
        maxStudents: showSeats ? max : null,
        freeSeats: showSeats ? actualFree : null,
        _freeSeats: actualFree,
        _publicVisible: !teacher || !teacher.visibility || teacher.visibility.public !== false,
        _haystack: haystack,
        _subjectCanon: subjectCanonical(subject),
        _routesNorm: azNorm(g.routes)
      };
    })
    .filter(g => {
      if (!g._publicVisible) return false;
      if (subjCanon && g._subjectCanon !== subjCanon) return false;

      if (day) {
        const hay = (g.schedule + ' ' + (g.days || []).join(' ')).toLowerCase();
        if (!hay.includes(day)) return false;
      }

      if (onlyFree && g._freeSeats <= 0) return false;

      if (qNorm) {
        if (routeNumber && !g._routesNorm.split(' ').includes(routeNumber)) return false;

        const tokens = qNorm.split(' ').filter(t => t.length >= 3 && stopWords.indexOf(t) === -1);
        const allMatch = tokens.every(t => fuzzyIncludes(g._haystack, t, t.length <= 4 ? 1 : 2));
        if (!allMatch) return false;
      }

      return true;
    })
    .sort((a, b) => b._freeSeats - a._freeSeats || String(a.subject).localeCompare(String(b.subject), 'az'));

  const suggestions = result.length === 0 ? suggestSubjects(qNorm) : [];

  const cleaned = result.map(g => {
    const copy = { ...g };
    delete copy._haystack;
    delete copy._subjectCanon;
    delete copy._routesNorm;
    delete copy._freeSeats;
    return copy;
  });

  res.json({
    success: true,
    count: cleaned.length,
    groups: cleaned,
    meta: {
      query: qRaw,
      subject: subjMatch ? subjMatch.label : (subjectRaw || null),
      routeNumber: routeNumber || null,
      suggestions
    }
  });
});

// İctimai müraciət (valideyn saytdan yazır)
app.post('/api/public/inquiry', (req, res) => {
  const { groupId, name, phone, message } = req.body;
  if (!groupId || !name || !phone) {
    return res.status(400).json({ success: false, message: 'Ad, telefon və qrup tələb olunur' });
  }

  const dbData = db.getDb();
  const group = (dbData.groups || []).find(g => g.id === groupId);
  if (!group) return res.status(404).json({ success: false, message: 'Qrup tapılmadı' });

  if (!dbData.leads) dbData.leads = [];
  const lead = {
    id: `lead_${Date.now()}`,
    groupId,
    groupName: group.name,
    teacherId: group.teacherId,
    name: String(name).trim().slice(0, 80),
    phone: String(phone).trim().slice(0, 30),
    message: String(message || '').trim().slice(0, 500),
    status: 'new',
    createdAt: new Date().toISOString()
  };
  dbData.leads.unshift(lead);
  db.saveDb(dbData);

  sseBroadcast('teacher', group.teacherId, 'lead', { id: lead.id });

  res.json({ success: true, lead });
});

// Müəllimin gələn müraciətləri
app.get('/api/teacher/leads', (req, res) => {
  const teacherId = req.query.teacherId;
  if (!teacherId) return res.json({ success: true, leads: [] });

  const dbData = db.getDb();
  const leads = (dbData.leads || [])
    .filter(l => l.teacherId === teacherId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  res.json({ success: true, leads });
});

// Axtarış səhifəsi
app.get('/search', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'search.html'));
});

// -------------------------------------------------------------
// 5. ŞAGİRDLƏR
// -------------------------------------------------------------
app.get('/api/students', (req, res) => {
  const { groupId } = req.query;
  const teacherId = security.ownTeacherId(req, req.query.teacherId); // müəllim yalnız öz şagirdlərini görür
  const rawStudents = db.getStudents(teacherId, groupId);
  const students = rawStudents.map(s => {
    const paymentStatus = db.getStudentPaymentStatus(s.id, s.groupId);
    return { ...s, paymentStatus };
  });
  res.json({ success: true, students });
});

// Qlobal şagird axtarışı (mövcud hesabı olan şagirdi tapmaq)
app.get('/api/students/search', (req, res) => {
  const { q } = req.query;
  if (!q) return res.json({ success: true, found: false });

  const result = db.searchStudentGlobally(q);
  if (!result) {
    return res.json({ success: true, found: false, message: "Bu nikneym və ya nömrə ilə şagird tapılmadı" });
  }

  res.json({
    success: true,
    found: true,
    student: result.student,
    teachersInfo: result.teachersInfo
  });
});

// Mövcud RepetitorAI hesabı olan şagirdi müəllimin qrupuna qoşmaq
app.post('/api/students/enroll-existing', (req, res) => {
  const { teacherId, groupId, studentUsername, notes, feeAmount } = req.body;
  if (!teacherId || !groupId || !studentUsername) {
    return res.status(400).json({ success: false, message: "Müəllim, qrup və şagird nikneymi tələb olunur" });
  }

  const result = db.searchStudentGlobally(studentUsername);
  if (!result || !result.student) {
    return res.status(404).json({ success: false, message: "Şagird tapılmadı" });
  }

  const s = result.student;

  // Tutum yoxlaması
  const enrollGroup = (db.getGroups(teacherId) || []).find(g => g.id === groupId);
  if (enrollGroup) {
    const currentCount = db.getStudents(teacherId, groupId).length;
    const maxCount = Number(enrollGroup.maxStudents) || 8;
    if (currentCount >= maxCount) {
      return res.status(409).json({
        success: false,
        code: 'GROUP_FULL',
        message: `Qrupda boş yer yoxdur (${currentCount}/${maxCount}). Əvvəlcə qrupun tutumunu artırın.`
      });
    }
  }

  // Yoxla: bu müəllimin bu qrupunda artıq varmı?
  const existingForTeacher = db.getStudents(teacherId, groupId).find(st => 
    st.username && st.username.toLowerCase() === s.username.toLowerCase()
  );
  if (existingForTeacher) {
    return res.status(400).json({ success: false, message: `Bu şagird artıq bu qrupdadır!` });
  }

  const enrolledStudent = {
    id: `s_${Date.now()}`,
    teacherId,
    groupId,
    name: s.name,
    username: s.username,
    password: s.password, // Eyni nikneym və şifrə!
    pin: s.pin,
    studentCode: s.studentCode || s.username,
    parentName: s.parentName || "Valideyn",
    parentPhone: s.parentPhone || "",
    targetScore: Number(s.targetScore) || 600,
    feeAmount: Number(feeAmount) > 0 ? Number(feeAmount) : null,
    notes: notes || "Mövcud hesabla əlavə edildi",
    createdAt: new Date().toISOString()
  };

  db.addStudent(enrolledStudent);
  res.json({ success: true, student: enrolledStudent });
});

app.post('/api/students', (req, res) => {
  const { teacherId, groupId, name, username, password, parentName, parentPhone, targetScore, notes, feeAmount } = req.body;

  const newStudentGroup = (db.getGroups(teacherId) || []).find(g => g.id === groupId);
  if (newStudentGroup) {
    const cnt = db.getStudents(teacherId, groupId).length;
    const mx = Number(newStudentGroup.maxStudents) || 8;
    if (cnt >= mx) {
      return res.status(409).json({
        success: false,
        code: 'GROUP_FULL',
        message: `Qrupda boş yer yoxdur (${cnt}/${mx}). Əvvəlcə qrupun tutumunu artırın.`
      });
    }
  }

  const randomPin = Math.floor(1000 + Math.random() * 9000).toString();

  // Təkrar qeydiyyat yoxlaması (eyni müəllimdə eyni şagird)
  const newPhoneDigits = normPhoneDigits(parentPhone);
  const duplicate = db.getStudents(teacherId).find(st => {
    const sameUsername = username && st.username &&
      st.username.toLowerCase() === String(username).trim().toLowerCase();
    const samePhone = newPhoneDigits.length >= 7 && normPhoneDigits(st.parentPhone) === newPhoneDigits;
    const sameName = name && st.name &&
      String(st.name).trim().toLowerCase() === String(name).trim().toLowerCase();
    return sameUsername || (samePhone && sameName);
  });

  if (duplicate) {
    return res.status(409).json({
      success: false,
      code: 'STUDENT_EXISTS',
      message: `Bu şagird artıq qeydiyyatdadır: ${duplicate.name} (${duplicate.username}). Təkrar əlavə etmək olmaz.`
    });
  }

  const phoneDigits = String(parentPhone || '').replace(/[^0-9]/g, '');
  const baseNick = ((username || name.toLowerCase().replace(/[^a-z0-9]/g, '')).toLowerCase()) || 'telebe';
  const suffix = phoneDigits.length >= 4
    ? phoneDigits.slice(-4)
    : String(Math.floor(10 + Math.random() * 90));

  let nick = `${baseNick}${suffix}`;
  const nickExists = db.getStudents(teacherId).some(st => (st.username || '').toLowerCase() === nick.toLowerCase());
  if (nickExists) nick = `${baseNick}${suffix}${Math.floor(Math.random() * 9) + 1}`;

  const pass = (password || randomPin).toString();

  const newStudent = {
    id: `s_${Date.now()}`,
    teacherId,
    groupId: groupId || "",
    name,
    username: nick,
    password: pass,
    pin: randomPin,
    studentCode: nick,
    parentName: parentName || "Valideyn",
    parentPhone: parentPhone || "",
    targetScore: Number(targetScore) || 600,
    feeAmount: Number(feeAmount) > 0 ? Number(feeAmount) : null,
    notes: notes || "",
    createdAt: new Date().toISOString()
  };

  // İlk şagird qeydiyyatı — abunə haqqı bu gündən hesablanır
  try {
    const all = db.getDb();
    const teacher = (all.teachers || []).find(t => t.id === teacherId);
    const hasAnyStudent = (all.students || []).some(s => s.teacherId === teacherId);

    if (teacher && !hasAnyStudent) {
      teacher.billingStartAt = newStudent.createdAt;
      teacher.chargeDay = new Date(newStudent.createdAt).getDate();
      db.saveDb(all);
    }
  } catch (e) { /* sus */ }

  db.addStudent(newStudent);
  res.json({ success: true, student: newStudent });
});

// Şagirdi silmək (qrupdan çıxarmaq)
app.delete('/api/students/:id', (req, res) => {
  db.deleteStudent(req.params.id);
  res.json({ success: true });
});

// -------------------------------------------------------------
// DƏSTƏK & MÜƏLLİM-ADMİN MÜRACİƏTLƏRİ
// -------------------------------------------------------------
app.get('/api/support/tickets', access.roles(['teacher'], true), (req, res) => {
  const { teacherId } = req.query;
  const tickets = db.getSupportTickets(teacherId);
  res.json({ success: true, tickets });
});

app.post('/api/support/tickets', access.roles(['teacher'], true), (req, res) => {
  const { teacherId, teacherName, subject, message } = req.body;
  if (!teacherId || !message) {
    return res.status(400).json({ success: false, message: "Məlumat çatışmır" });
  }
  const ticket = db.addSupportTicket({ teacherId, teacherName, subject, message });
  res.json({ success: true, ticket });
});

app.post('/api/support/tickets/:id/reply', access.roles([]), (req, res) => {
  const { replyText } = req.body;
  const ticket = db.replySupportTicket(req.params.id, replyText);
  if (!ticket) return res.status(404).json({ success: false, message: "Sual tapılmadı" });
  res.json({ success: true, ticket });
});

// -------------------------------------------------------------
// BİLDİRİŞLƏR (ÖDƏNİŞƏ 1 DƏRS QALMIŞ VƏ ÇAT XƏBƏRDARLIQLARI)
// -------------------------------------------------------------
// Ay sonu rejimində xəbərdarlıq yalnız ödəniş günü çatandan sonra göstərilir
function paymentAlertDue(payStatus) {
  if (!payStatus) return false;
  if (payStatus.paymentMode !== 'postpaid') return true;
  const day = Number(payStatus.paymentDueDay) || 5;
  return new Date().getDate() >= day;
}

app.get('/api/notifications', access.notifications, (req, res) => {
  const { role, id } = req.query; // role: student, teacher, parent, admin
  const dbData = db.getDb();
  const notifications = [];

  if (role === 'student' && id) {
    // 1. Oxunmamış müəllim mesajları
    const unreadMsgs = (dbData.messages || []).filter(m => m.studentId === id && m.sender === 'teacher' && !m.readAt);
    if (unreadMsgs.length > 0) {
      notifications.push({
        id: 'notif_msg_' + unreadMsgs[0].id,
        type: 'chat',
        title: '💬 Yeni Müəllim Mesajı',
        text: `${unreadMsgs[0].senderName}: "${unreadMsgs[0].text.slice(0, 50)}..."`,
        unreadCount: unreadMsgs.length
      });
    }

    // 2. Dərs paketi / Ödəniş xəbərdarlığı
    const stRecord = (dbData.students || []).find(s => s.id === id);
    if (stRecord) {
      const payStatus = db.getStudentPaymentStatus(stRecord.id, stRecord.groupId);
      if (payStatus) {
        const postpaid = payStatus.paymentMode === 'postpaid';

        if (payStatus.status === 'overdue' && paymentAlertDue(payStatus)) {
          notifications.push({
            id: 'notif_fee_overdue_' + id,
            type: 'payment',
            title: postpaid ? '🧾 Ay sonu ödənişi' : '🚨 Təhsil Haqqı Ödəniş Vaxtıdır',
            text: postpaid
              ? `Hörmətli ${stRecord.name}, bu ay ${payStatus.consumedLessons} dərs keçirilib. Ödənilməli məbləğ: ${payStatus.debtAmount} AZN.`
              : `Hörmətli ${stRecord.name}, cari dərslər paketiniz tamamlanıb (${payStatus.attendedLessons} dərs iştirak). Zəhmət olmasa növbəti dövr üçün ödənişi təmin edin.`
          });
        } else if (payStatus.status === 'due_soon' && !postpaid) {
          notifications.push({
            id: 'notif_fee_soon_' + id,
            type: 'payment',
            title: '⚠️ Təhsil Haqqı Xatırlatması',
            text: `Hörmətli ${stRecord.name}, cari dərslər paketinizin bitməsinə cəmi 1 dərs qaldı! Növbəti ay/paket ödənişi: ${payStatus.feeAmount} AZN.`
          });
        }
      }
    }
    // 3. Yeni tapşırıqlar / imtahanlar
    if (stRecord) {
      const submittedIds = new Set((dbData.submissions || [])
        .filter(x => x.studentId === stRecord.id)
        .map(x => x.assignmentId));

      const recentLimit = Date.now() - 14 * 86400000;
      const fresh = (dbData.assignments || [])
        .filter(a => a.teacherId === stRecord.teacherId &&
          (!a.groupId || a.groupId === stRecord.groupId) &&
          !submittedIds.has(a.id) &&
          (!a.createdAt || new Date(a.createdAt).getTime() > recentLimit))
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
        .slice(0, 5);

      fresh.forEach(a => {
        notifications.push({
          id: 'notif_asg_' + a.id,
          type: 'assignment',
          assignmentId: a.id,
          title: `📝 Yeni tapşırıq: ${a.title || 'Tapşırıq'}`,
          text: `${a.subject || ''}${a.topic ? ' · ' + a.topic : ''} — hələ təhvil verməmisiniz.`
        });
      });
    }
  } else if (role === 'parent' && id) {
    // Valideyn üçün (studentCode və ya studentId)
    const stRecord = (dbData.students || []).find(s => s.id === id || s.studentCode === id || s.username === id);
    if (stRecord) {
      const payStatus = db.getStudentPaymentStatus(stRecord.id, stRecord.groupId);
      if (payStatus) {
        const postpaidParent = payStatus.paymentMode === 'postpaid';

        if (payStatus.status === 'overdue' && paymentAlertDue(payStatus)) {
          notifications.push({
            id: 'notif_parent_fee_overdue_' + stRecord.id,
            type: 'payment',
            title: postpaidParent ? '🧾 Ay sonu ödənişi' : '🚨 Təhsil Haqqı Ödəniş Vaxtıdır',
            text: postpaidParent
              ? `Hörmətli ${stRecord.parentName || 'Valideyn'}, ${stRecord.name} üçün bu ay ${payStatus.consumedLessons} dərs keçirilib. Ödənilməli məbləğ: ${payStatus.debtAmount} AZN.`
              : `Hörmətli ${stRecord.parentName || 'Valideyn'}, ${stRecord.name} üçün cari təhsil paketi bitib. Yeni dərslər üçün ${payStatus.feeAmount} AZN ödəniş tələb olunur.`
          });
        } else if (payStatus.status === 'due_soon' && !postpaidParent) {
          notifications.push({
            id: 'notif_parent_fee_soon_' + stRecord.id,
            type: 'payment',
            title: '⚠️ Təhsil Haqqı Xatırlatması',
            text: `Hörmətli ${stRecord.parentName || 'Valideyn'}, ${stRecord.name} üçün təhsil paketinin bitməsinə cəmi 1 dərs qaldı. Növbəti ay/paket ödənişi: ${payStatus.feeAmount} AZN.`
          });
        }
      }
    }
  } else if (role === 'teacher' && id) {
    // Müəllim üçün: Ödəniş vaxtı gəlmiş və ya 1 dərs qalmış şagirdlər
    const myGroups = (dbData.groups || []).filter(g => g.teacherId === id);
    myGroups.forEach(grp => {
      const gStudents = (dbData.students || []).filter(s => s.groupId === grp.id);
      gStudents.forEach(st => {
        const payStatus = db.getStudentPaymentStatus(st.id, grp.id);
        if (payStatus) {
          const postpaidTeacher = payStatus.paymentMode === 'postpaid';

          if (payStatus.status === 'overdue' && paymentAlertDue(payStatus)) {
            notifications.push({
              id: 'notif_teacher_overdue_' + st.id,
              type: 'payment',
              title: postpaidTeacher ? `🧾 Ay sonu ödənişi: ${st.name}` : `🚨 Ödəniş Gecikir: ${st.name}`,
              text: postpaidTeacher
                ? `${st.name} (${grp.name}) üzrə ${payStatus.consumedLessons} dərs keçilib, ödənilməli: ${payStatus.debtAmount} AZN.`
                : `${st.name} (${grp.name}) paketini bitirib (${payStatus.attendedLessons} dərs). Ödəniş məbləği: ${payStatus.feeAmount} AZN.`
            });
          } else if (payStatus.status === 'due_soon' && !postpaidTeacher) {
            notifications.push({
              id: 'notif_teacher_due_' + st.id,
              type: 'payment',
              title: `⚠️ 1 Dərs Qalıb: ${st.name}`,
              text: `${st.name} (${grp.name}) üçün paketdə cəmi 1 dərs qalıb.`
            });
          }
        }
      });
    });

    // Admin cavabları
    const tickets = (dbData.supportTickets || []).filter(t => t.teacherId === id && t.status === 'answered');
    if (tickets.length > 0) {
      notifications.push({
        id: 'notif_admin_reply_' + tickets[0].id,
        type: 'support',
        title: '👑 Super-Admin Cavab Yazdı',
        text: `Mövzu: ${tickets[0].subject} — "${tickets[0].replies.slice(-1)[0]?.text || ''}"`
      });
    }
  } else if (role === 'admin') {
    // Admin üçün: Açıq müəllim sualları
    const openTickets = (dbData.supportTickets || []).filter(t => t.status === 'open');
    openTickets.forEach(t => {
      notifications.push({
        id: 'notif_open_ticket_' + t.id,
        type: 'support',
        title: `📩 ${t.teacherName} (${t.subject})`,
        text: t.message
      });
    });
  }

  res.json({ success: true, notifications });
});

// -------------------------------------------------------------
// 6. SÜNİ İNTELLEKTLƏ ŞƏKİLDƏN TEST VƏ YA AI İLƏ SUAL TƏRTİBATI
// -------------------------------------------------------------
app.post('/api/ai/extract-tasks', access.roles(['teacher']), upload.single('bookImage'), async (req, res) => {
  try {
    const { instruction, subject } = req.body;
    const imagePath = req.file ? req.file.path : null;

    const extractedData = await ai.extractTasksFromImage({
      imagePath,
      instruction,
      subject
    });

    res.json({
      success: true,
      data: extractedData,
      imageUrl: req.file ? `/uploads/${req.file.filename}` : null
    });
  } catch (err) {
    console.error("AI extraction error:", err);
    res.status(500).json({ success: false, message: "AI təhlil xətası: " + err.message });
  }
});

// Cavab kartı şəklindən cavabları oxu
app.post('/api/ai/draw-figure', access.roles(['teacher']), upload.single('bookImage'), async (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, message: 'Şəkil yoxdur' });
  try {
    const figure = await require('./services/figureService').describeFigure({ imagePath: req.file.path });
    res.json(figure ? { success: true, figure } : { success: false, message: 'Fiqur çəkilmədi' });
  } catch (e) {
    const busy = e.status === 429 || e.status === 503;
    res.status(busy ? 503 : 500).json({ success: false, busy, message: busy ? 'AI hazırda çox yüklüdür (' + e.status + ')' : 'Fiqur xətası: ' + e.message });
  } finally {
    require('fs').unlink(req.file.path, () => {}); // kəsilmiş şəkil serverdə qalmır
  }
});

app.post('/api/ai/extract-answer-key', access.roles(['teacher']), upload.single('bookImage'), async (req, res) => {
  try {
    const imagePath = req.file ? req.file.path : null;
    const result = await ai.extractAnswerKeyFromImage({ imagePath });
    res.json({ success: true, answers: result.answers || [] });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Cavab kartı xətası: ' + e.message });
  }
});

function computeGroupMonthStats(group, nowDate = new Date()) {
  if (!group) return { monthTotalLessons: 0, monthHeldLessons: 0, inLesson: false };

  const dayMap = { 'B.e': 1, 'Ç.a': 2, 'Ç': 3, 'C.a': 4, 'C': 5, 'Ş': 6, 'B': 0 };
  const monthStart = new Date(nowDate.getFullYear(), nowDate.getMonth(), 1);
  const monthEnd = new Date(nowDate.getFullYear(), nowDate.getMonth() + 1, 0, 23, 59, 59);
  const fromTs = Math.max(monthStart.getTime(), group.createdAt ? new Date(group.createdAt).getTime() : 0);

  let total = 0;
  if (Array.isArray(group.days) && group.days.length) {
    for (let d = new Date(fromTs); d <= monthEnd; d.setDate(d.getDate() + 1)) {
      if (d.getTime() < monthStart.getTime()) continue;
      const code = Object.keys(dayMap).find(k => dayMap[k] === d.getDay());
      if (group.days.includes(code)) total++;
    }
  }

  const held = (Array.isArray(group.lessonSessions) ? group.lessonSessions : [])
    .filter(s => s && s.startedAt && new Date(s.startedAt).getTime() >= fromTs && new Date(s.startedAt).getTime() <= monthEnd.getTime())
    .length;

  // Bitirilməsi unudulan dərs günlərlə "dərs gedir" görünməsin
  const startedTs = group.lessonStartedAt ? new Date(group.lessonStartedAt).getTime() : 0;
  const inLesson = startedTs > 0 && !group.lessonEndedAt && nowDate.getTime() - startedTs < 6 * 60 * 60 * 1000;

  return { monthTotalLessons: total, monthHeldLessons: held, inLesson };
}

function computeStudentRank(dbData, studentId) {
  const student = (dbData.students || []).find(s => s.id === studentId);
  if (!student || !student.groupId) return { rank: null, groupSize: 0 };

  const peers = (dbData.students || []).filter(s => s.groupId === student.groupId);
  const subs = dbData.submissions || [];

  const avgOf = (id) => {
    const list = subs.filter(x => x.studentId === id && Number(x.percentage) >= 0);
    if (!list.length) return null;
    return list.reduce((a, x) => a + (Number(x.percentage) || 0), 0) / list.length;
  };

  const scored = peers.map(p => ({ id: p.id, avg: avgOf(p.id) })).filter(x => x.avg !== null);
  const mine = scored.find(x => x.id === studentId);
  if (!mine) return { rank: null, groupSize: scored.length };

  const rank = 1 + scored.filter(x => x.avg > mine.avg).length;
  return { rank, groupSize: scored.length };
}

function buildStudentTimingContext(dbData, studentId, assignmentId) {
  const student = (dbData.students || []).find(s => s.id === studentId);
  if (!student) return '';

  const lines = [];
  const records = (dbData.students || []).filter(s =>
    s.id === student.id ||
    (student.username && s.username && s.username.toLowerCase() === student.username.toLowerCase()) ||
    (student.studentCode && s.studentCode && s.studentCode === student.studentCode)
  );

  records.forEach(rec => {
    const group = (dbData.groups || []).find(g => g.id === rec.groupId);
    const teacher = (dbData.teachers || []).find(t => t.id === rec.teacherId);
    if (!group) return;
    lines.push(`${teacher ? teacher.subject : 'Fənn'} — qrup: ${group.name || '—'}, cədvəl: ${group.schedule || group.time || '—'}`);
  });

  const asg = (dbData.assignments || []).find(a => a.id === assignmentId);
  if (asg) {
    const created = asg.createdAt ? new Date(asg.createdAt).toLocaleString('az-AZ') : '—';
    lines.push(`Tapşırıq verilib: ${created}`);
  }

  const subs = (dbData.submissions || [])
    .filter(s => s.studentId === student.id)
    .sort((a, b) => new Date(b.submittedAt || 0) - new Date(a.submittedAt || 0))
    .slice(0, 8);

  if (subs.length) {
    lines.push('Son təhvillər:');
    subs.forEach(s => {
      const at = s.submittedAt ? new Date(s.submittedAt) : null;
      const day = at ? at.toLocaleDateString('az-AZ', { weekday: 'long' }) : '—';
      const time = at ? at.toLocaleTimeString('az-AZ', { hour: '2-digit', minute: '2-digit' }) : '—';
      lines.push(`- ${day} ${time}, müddət ${s.durationMinutes || 0} dəq, nəticə ${s.percentage || 0}%`);
    });
  }

  return lines.join('\n');
}

// Şagirdin imtahan davranışı üzrə AI təhlili
app.post('/api/ai/behavior', access.roles(['teacher']), async (req, res) => {
  try {
    const body = req.body || {};
    let timingContext = '';

    if (body.submissionId) {
      const dbData = db.getDb();
      const sub = (dbData.submissions || []).find(s => s.id === body.submissionId);
      if (sub) timingContext = buildStudentTimingContext(dbData, sub.studentId, sub.assignmentId);
    }

    const text = await ai.analyzeBehaviorWithAI({ ...body, timingContext });
    if (!text) return res.status(502).json({ success: false, message: 'AI cavab vermədi.' });
    res.json({ success: true, text });
  } catch (e) {
    res.status(500).json({ success: false, message: 'AI xətası: ' + e.message });
  }
});

// Sualların cavablarını AI ilə ikinci mərhələdə yoxla
app.post('/api/ai/verify', access.roles(['teacher']), async (req, res) => {
  try {
    const { questions, passages, subject } = req.body;
    const result = await ai.verifyQuestionsWithAI({
      questions: questions || [],
      passages: passages || [],
      subject: subject || ''
    });

    res.json({ success: true, verified: result.verified, questions: result.questions });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Yoxlama xətası: ' + e.message });
  }
});

// Sualları həll edib düzgün cavabı təyin et
app.post('/api/ai/solve', access.roles(['teacher']), upload.single('bookImage'), async (req, res) => {
  try {
    const read = v => { try { const x = JSON.parse(v || '[]'); return Array.isArray(x) ? x : []; } catch (e) { return []; } };
    const questions = read(req.body.questions).filter(q => q && q.id).slice(0, 6);
    if (!questions.length) return res.status(400).json({ success: false, message: 'Sual yoxdur' });
    const answers = await require('./services/solveService').solve({
      imagePath: req.file ? req.file.path : null, questions, passages: read(req.body.passages), subject: String(req.body.subject || '').slice(0, 100)
    });
    res.json({ success: true, answers });
  } catch (e) {
    res.status(e.status === 429 || e.status === 503 ? 503 : 500).json({ success: false, message: 'Həll xətası: ' + e.message });
  } finally {
    if (req.file) require('fs').unlink(req.file.path, () => {});
  }
});

// Admin: AI modellərini eyni suallarda müqayisə et
app.post('/api/ai/solve-test', access.roles([]), upload.single('bookImage'), async (req, res) => {
  try {
    const questions = JSON.parse(req.body.questions || '[]').filter(q => q && q.id).slice(0, 6);
    const model = String(req.body.model || '');
    if (!questions.length || !/^[\w./:-]{3,80}$/.test(model)) return res.status(400).json({ success: false, message: 'Sual və ya model yoxdur' });
    res.json({ success: true, ...await require('./services/solveService').trySolver({ imagePath: req.file ? req.file.path : null, questions, model, subject: String(req.body.subject || '').slice(0, 100) }) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  } finally {
    if (req.file) require('fs').unlink(req.file.path, () => {});
  }
});

// Yalnız mətn / passage çıxarma (mövzu şəkilləri üçün)
app.post('/api/ai/extract-passages', access.roles(['teacher']), upload.single('bookImage'), async (req, res) => {
  try {
    const { subject } = req.body;
    const imagePath = req.file ? req.file.path : null;
    const result = await ai.extractPassagesFromImage({ imagePath, subject });

    res.json({
      success: true,
      passages: result.passages || [],
      imageUrl: req.file ? `/uploads/${req.file.filename}` : null
    });
  } catch (err) {
    console.error('Passage extraction error:', err);
    res.status(500).json({ success: false, message: 'Mətn çıxarma xətası: ' + err.message });
  }
});

// AI ilə adi lövhə şəklini rəqəmsal lövhəyə çevir
app.post('/api/whiteboard/digitize', access.roles(['teacher', 'student']), upload.single('boardImage'), async (req, res) => {
  try {
    const imagePath = req.file ? req.file.path : null;
    const result = await ai.digitizeBoardImage({ imagePath });
    res.json({ success: true, lines: result.lines || [] });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lövhə oxunmadı: ' + err.message });
  }
});

// AI şəkildəki rəsmi özü yenidən çəkir (vektor xətlər)
app.post('/api/whiteboard/redraw', access.roles(['teacher', 'student']), upload.single('boardImage'), async (req, res) => {
  try {
    const imagePath = req.file ? req.file.path : null;
    const result = await ai.redrawBoardImage({ imagePath });
    res.json({ success: true, paths: result.paths || [] });
  } catch (err) {
    res.status(500).json({ success: false, message: 'AI rəsm çəkə bilmədi: ' + err.message });
  }
});

// AI açarını yoxla (admin üçün)
app.post('/api/ai/test', access.roles([]), async (req, res) => {
  const settings = db.getSettings() || {};
  const key = String(settings.geminiApiKey || '').trim();

  if (!key) {
    return res.json({ success: false, message: 'Gemini API açarı boşdur. Admin paneldən daxil edin.' });
  }

  const models = await ai.resolveGeminiModels(key).catch(() => []);
  const candidates = models.length ? models.slice(0, 4) : ['gemini-flash-latest', 'gemini-3.1-flash-lite', 'gemini-3-flash-preview'];

  let lastError = null;

  for (const model of candidates) {
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Cavab olaraq yalnız OK yaz.' }] }],
          generationConfig: { temperature: 0 }
        })
      });

      const text = await response.text();

      if (!response.ok) {
        lastError = { status: response.status, message: text.slice(0, 400), model };
        continue;
      }

      let data = null;
      try { data = JSON.parse(text); } catch (e) { /* ignore */ }
      const answer = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';

      return res.json({ success: true, model, answer: answer.trim() });
    } catch (e) {
      lastError = { message: 'Şəbəkə xətası: ' + e.message, model };
    }
  }

  // Gemini alınmadısa, OpenRouter (Claude) yoxla
  const orKey = String(settings.openrouterApiKey || '').trim();
  if (orKey) {
    const orModel = String(settings.openrouterModel || '').trim() || 'anthropic/claude-sonnet-5.5';
    try {
      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${orKey}`,
          'HTTP-Referer': 'http://localhost:3000',
          'X-Title': 'RepetitorAI'
        },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          model: orModel,
          messages: [{ role: 'user', content: 'Cavab olaraq yalnız OK yaz.' }],
          max_tokens: 10
        })
      });

      const text = await response.text();

      if (response.ok) {
        let data = null;
        try { data = JSON.parse(text); } catch (e) { /* ignore */ }
        const answer = data?.choices?.[0]?.message?.content || 'OK';
        return res.json({ success: true, provider: 'OpenRouter', model: orModel, answer: String(answer).trim() });
      }

      return res.json({ success: false, provider: 'OpenRouter', status: response.status, message: text.slice(0, 400) });
    } catch (e) {
      return res.json({ success: false, provider: 'OpenRouter', message: 'Şəbəkə xətası: ' + e.message });
    }
  }

  // OpenRouter da alınmadısa, Groq yoxla
  const groqKey = String(settings.groqApiKey || '').trim();
  if (groqKey) {
    try {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${groqKey}`
        },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          model: 'meta-llama/llama-4-scout-17b-16e-instruct',
          messages: [{ role: 'user', content: 'Cavab olaraq yalnız OK yaz.' }],
          max_tokens: 10
        })
      });

      const text = await response.text();

      if (response.ok) {
        let data = null;
        try { data = JSON.parse(text); } catch (e) { /* ignore */ }
        const answer = data?.choices?.[0]?.message?.content || 'OK';
        return res.json({ success: true, provider: 'Groq', model: 'llama-4-scout', answer: String(answer).trim() });
      }

      return res.json({ success: false, provider: 'Groq', status: response.status, message: text.slice(0, 400) });
    } catch (e) {
      return res.json({ success: false, provider: 'Groq', message: 'Şəbəkə xətası: ' + e.message });
    }
  }

  return res.json({
    success: false,
    status: lastError ? lastError.status : undefined,
    message: lastError ? lastError.message : 'Model tapılmadı',
    model: lastError ? lastError.model : undefined
  });
});

// AI ilə yeni suallar tərtib etmə
app.post('/api/ai/generate-questions', access.roles(['teacher']), async (req, res) => {
  const { topic, count, referenceQuestions } = req.body;
  const questions = await ai.generateAIQuestionsByTopic({ topic, count: Number(count) || 2, referenceQuestions: referenceQuestions || [] });
  res.json({ success: true, questions });
});

// -------------------------------------------------------------
// 7. TAPŞIRIQ VƏ İMTAHANLAR (ZAMANLA VƏ SƏRBƏST)
// -------------------------------------------------------------
app.get('/api/assignments', access.roles(['teacher'], true), (req, res) => {
  const { teacherId, groupId } = req.query;
  res.json({ success: true, assignments: db.getAssignments(teacherId, groupId) });
});

// Qrupa yalnız hər sualının cavabı olan tapşırıq göndərilir
const lacksAnswer = questions => !Array.isArray(questions) || !questions.length || questions.some(q => !q || q.needsReview || !q.correctAnswer);

app.post('/api/assignments', (req, res) => {
  const isDraft = !!req.body.isDraft;
  if (!isDraft && lacksAnswer(req.body.questions)) return res.status(400).json({ success: false, message: 'Bəzi sualların düzgün cavabı yoxdur.' });
  const { teacherId, groupId, title, category, topic, instructions, deadline, questions, timeMode, timeLimitMinutes, sourceImage, passages } = req.body;

  const newAsg = {
    id: `asg_${Date.now()}`,
    teacherId,
    groupId: isDraft ? 'draft' : (groupId || ""),
    isDraft,
    title,
    category: category || 'exam',
    topic: topic || "Ümumi",
    subject: String(req.body.subject || topic || '').trim(),
    instructions: instructions || "Sualları diqqətlə cavablandırın.",
    deadline: deadline || new Date(Date.now() + 86400000 * 2).toISOString(),
    timeMode: timeMode || "free", // "free" və ya "timed"
    timeLimitMinutes: Number(timeLimitMinutes) || 0,
    questions,
    passages: Array.isArray(passages) ? passages : [],
    sourceImage: sourceImage || "",
    createdAt: new Date().toISOString()
  };

  db.addAssignment(newAsg);
  res.json({ success: true, assignment: newAsg });
});

// Canlı əlavə vaxt tələbləri (in-memory)
const activeTimeExtensionRequests = {};

app.post('/api/time-extension/request', (req, res) => {
  const { studentId, studentName, assignmentId } = req.body;
  const key = `${studentId}_${assignmentId}`;
  activeTimeExtensionRequests[key] = {
    studentId,
    studentName,
    assignmentId,
    requestedAt: Date.now(),
    status: 'granted', // Demo və test üçün dərhal qəbul edilir
    extraMinutes: 5
  };
  res.json({ success: true, granted: true, extraMinutes: 5, message: "Müəllim +5 dəqiqə əlavə vaxt təsdiq etdi!" });
});

app.post('/api/assignments/:id/update', (req, res) => {
  const dbData = db.getDb();
  const asg = (dbData.assignments || []).find(a => a.id === req.params.id);
  if (!asg) return res.status(404).json({ success: false, message: 'Tapşırıq tapılmadı' });

  const { title, subject, topic, passages, questions, category, timeMode, timeLimitMinutes, groupId } = req.body;
  const isDraft = req.body.isDraft !== undefined ? !!req.body.isDraft : (!!asg.isDraft && !groupId);
  if (!isDraft && (questions !== undefined || groupId !== undefined) && lacksAnswer(questions !== undefined ? questions : asg.questions)) {
    return res.status(400).json({ success: false, message: 'Bəzi sualların düzgün cavabı yoxdur. Əvvəlcə redaktə edin.' });
  }
  if (title !== undefined && String(title).trim()) asg.title = String(title).trim();
  if (subject !== undefined) asg.subject = String(subject).trim();
  if (topic !== undefined) asg.topic = String(topic).trim();
  if (category !== undefined) asg.category = category;
  if (timeMode !== undefined) asg.timeMode = timeMode;
  if (timeLimitMinutes !== undefined) asg.timeLimitMinutes = Number(timeLimitMinutes) || 0;
  if (Array.isArray(passages)) asg.passages = passages;
  if (Array.isArray(questions)) asg.questions = questions;
  const nextGroup = isDraft ? 'draft' : (groupId !== undefined ? (groupId || null) : asg.groupId);
  if ((nextGroup || null) !== (asg.groupId || null)) {
    asg.groupId = nextGroup;
    asg.resultsPublished = false;
  }
  if (asg.isDraft && !isDraft) {
    asg.createdAt = new Date().toISOString(); // şagird üçün yeni tapşırıqdır
    asg.deadline = new Date(Date.now() + 86400000 * 2).toISOString();
  }
  asg.isDraft = isDraft;
  asg.updatedAt = new Date().toISOString();

  db.saveDb(dbData);
  res.json({ success: true, assignment: asg });
});

app.delete('/api/assignments/:id', (req, res) => {
  const dbData = db.getDb();
  dbData.assignments = (dbData.assignments || []).filter(a => a.id !== req.params.id);
  dbData.submissions = (dbData.submissions || []).filter(s => s.assignmentId !== req.params.id);
  db.saveDb(dbData);
  res.json({ success: true });
});

app.post('/api/assignments/:id/publish-results', (req, res) => {
  const { published } = req.body;
  const asg = db.updateAssignmentPublishStatus(req.params.id, published);
  if (!asg) return res.status(404).json({ success: false, message: "Tapşırıq tapılmadı" });
  res.json({ success: true, assignment: asg });
});

// Asudə vaxt — random suallar
let funPoolRefilling = false;

async function refillFunPool() {
  if (funPoolRefilling) return;
  funPoolRefilling = true;

  try {
    const list = await ai.generateFunQuestions({ count: 20 });
    if (!Array.isArray(list) || !list.length) return;

    const settings = db.getSettings() || {};
    const existing = Array.isArray(settings.funQuestions) ? settings.funQuestions : [];
    const added = [];

    list.forEach((q, i) => {
      const text = String(q.text || '').trim();
      const options = Array.isArray(q.options) ? q.options.filter(o => o && o.key && o.text) : [];
      if (!text || options.length < 2) return;
      if (!q.correctAnswer) return;

      added.push({
        id: `fun_${Date.now()}_${i}_${Math.floor(Math.random() * 1000)}`,
        text,
        options,
        correctAnswer: String(q.correctAnswer).trim().toUpperCase(),
        subject: String(q.subject || 'Ümumi'),
        usedCount: 0,
        createdAt: new Date().toISOString()
      });
    });

    if (added.length) {
      db.updateSettings({ funQuestions: [...existing, ...added].slice(-400) });
    }
  } catch (e) {
    console.warn('Fun pool yenilənmədi:', e.message);
  } finally {
    funPoolRefilling = false;
  }
}

const HELP_FALLBACKS = {
  teacher: [
    { keys: ['tapşırıq', 'test', 'sual yarat'], answer: 'Müəllim panelində “Tapşırıq yarat” bölməsinə keçin, şəkilləri yükləyin və “Sual yarat (AI)” düyməsini basın. Hazır sualları yoxlayıb qrupu seçərək göndərin.' },
    { keys: ['kitab', 'pdf', 'kitabxana'], answer: '“Kitab və tapşırıq rəfi” bölməsində “📚 Kitab rəfi”ni açın. PDF yükləyə, şəkildən kitab yarada və ya səhifə aralığı verib tapşırıq hazırlaya bilərsiniz.' },
    { keys: ['ödəniş', 'balans', 'abunə'], answer: 'Müəllim üçün: Maliyyə → “+ Balans artır” ilə kassanı artırın, “Aylığını ödə” ilə abunəni ödəyin. Borc varsa əvvəlcə onu bağlayın.' },
    { keys: ['qr', 'davamiyyət', 'iştirak'], answer: 'Dərs Panelində şagirdi seçib “QR skan” və ya “Əl ilə iştirak” ilə davamiyyəti qeyd edin.' },
    { keys: ['whatsapp', 'valideyn'], answer: '“Valideynə WhatsApp Hesabatı” bölməsində şagirdi seçin, mətni redaktə edin və “Göndər”ə basın. “Hamısı” seçimi ilə bütün qrup valideynlərinə göndərilir.' }
  ],
  student: [
    { keys: ['tapşırıq', 'test'], answer: 'Şagird panelində “Tapşırıqlar” düyməsinə basın, tapşırığı seçin və cavabları doldurub göndərin. Nəticəni “İmtahan Nəticələri”ndən görəcəksiniz.' },
    { keys: ['kitab', 'pdf', 'kitabxana'], answer: 'Müəllim kartındaki “📚 Kitabxana” düyməsinə basın. Göndərilən kitabı aça, yükləyə və ya çap edə bilərsiniz.' },
    { keys: ['asudə', 'sual', 'random'], answer: '“Asudə vaxt” düyməsi ilə random suallar həll edin. Düzgün cavabda maraqlı fakt görəcəksiniz.' },
    { keys: ['qr', 'iştirak', 'davamiyyət'], answer: 'Dərsdə “Mən sinifdəyəm (QR)” düyməsini basıb kodu müəllimə göstərin — iştirakınız qeyd olunacaq.' },
    { keys: ['ödəniş', 'borc'], answer: 'Şagird ödənişi valideyn tərəfindən edilir. Ödəniş vəziyyətini əsas səhifədəki ödəniş kartından görə bilərsiniz.' }
  ],
  parent: [
    { keys: ['nəticə', 'bal', 'imtahan'], answer: 'Valideyn panelində “Nəticələr” bölməsindən övladınızın son nəticələrini, fənn üzrə ortalamasını və qrupdaki yerini görə bilərsiniz.' },
    { keys: ['ödəniş', 'borc', 'balans'], answer: 'Ödəniş kartında qalan dərs, borc və ödənilmiş məbləğ görünür. Ödənişi müəllimlə əlaqə saxlayaraq edirsiniz.' },
    { keys: ['davamiyyət', 'iştirak', 'dərs'], answer: '“Dərsə Giriş / Davamiyyət” kartında övladınızın iştirak faizi və son dərs məlumatı göstərilir.' },
    { keys: ['kitab', 'pdf'], answer: 'Övladınızın şagird panelindəki “📚 Kitabxana” bölməsindən müəllimin göndərdiyi kitabları görmək olar. Valideyn panelində kitabxana yoxdur.' },
    { keys: ['whatsapp', 'müəllim'], answer: 'Müəllimlə əlaqə üçün kartdaki “Müəllimə Yaz” düyməsindən istifadə edin.' }
  ]
};

app.post('/api/help', rateLimit(60 * 1000, 40), access.help, async (req, res) => {
  const body = req.body || {};
  const question = String(body.question || '').slice(0, 500);
  const role = ['student', 'parent', 'teacher'].includes(body.role) ? body.role : 'teacher';

  let context = '';

  try {
    const dbData = db.getDb();
    const subs = dbData.submissions || [];

    if (role === 'teacher' && body.teacherId) {
      const students = (dbData.students || []).filter(s => s.teacherId === body.teacherId);
      const qLower = question.toLowerCase();

      const rows = students.map(s => {
        const list = subs.filter(x => x.studentId === s.id && Number(x.percentage) >= 0);
        const avg = list.length ? Math.round(list.reduce((a, x) => a + Number(x.percentage), 0) / list.length) : null;
        return { name: s.name, avg, count: list.length, groupId: s.groupId };
      });

      const named = students.find(s => qLower.includes(String(s.name).toLowerCase()));
      if (named) {
        const row = rows.find(r => r.name === named.name);
        const att = (dbData.attendance || []).filter(a => a.studentId === named.id);
        const attended = att.filter(a => a.present).length;
        const pay = db.getStudentPaymentStatus(named.id, named.groupId);
        const last = subs.filter(x => x.studentId === named.id).sort((a, b) => new Date(b.submittedAt || 0) - new Date(a.submittedAt || 0))[0];

        context = `Şagird: ${named.name}. Orta nəticə: ${row.avg === null ? 'nəticə yoxdur' : row.avg + '%'} (${row.count} sınaq). Davamiyyət: ${attended}/${att.length} dərs. Ödəniş: ${pay ? pay.statusLabel : 'məlum deyil'}. Son sınaq: ${last ? (last.percentage + '%') : 'yoxdur'}.`;
      } else if (rows.length) {
        context = 'Müəllimin şagirdləri: ' + rows.slice(0, 20).map(r => `${r.name} (${r.avg === null ? 'nəticə yox' : r.avg + '%'})`).join(', ');
      }
    } else if (role === 'student' && body.studentId) {
      const s = (dbData.students || []).find(x => x.id === body.studentId);
      if (s) {
        const list = subs.filter(x => x.studentId === s.id);
        const avg = list.length ? Math.round(list.reduce((a, x) => a + Number(x.percentage || 0), 0) / list.length) : null;
        context = `Şagird: ${s.name}. Orta nəticə: ${avg === null ? 'yoxdur' : avg + '%'}. Sınaq sayı: ${list.length}.`;
      }
    } else if (role === 'parent' && body.code) {
      const s = (dbData.students || []).find(x => x.studentCode === body.code || x.id === body.code || x.username === body.code);
      if (s) {
        const list = subs.filter(x => x.studentId === s.id);
        const avg = list.length ? Math.round(list.reduce((a, x) => a + Number(x.percentage || 0), 0) / list.length) : null;
        const pay = db.getStudentPaymentStatus(s.id, s.groupId);
        const rank = computeStudentRank(dbData, s.id);
        context = `Şagird: ${s.name}. Orta nəticə: ${avg === null ? 'yoxdur' : avg + '%'}. Qrupda yeri: ${rank.rank || '—'}/${rank.groupSize}. Ödəniş: ${pay ? pay.statusLabel : 'məlum deyil'}.`;
      }
    }
  } catch (e) { /* kontekst yoxdur */ }

  try {
    const aiAnswer = req.aiAllowed && await ai.generateHelpAnswer({ question, role, context });
    if (aiAnswer) return res.json({ success: true, answer: aiAnswer });
  } catch (e) { /* fallback */ }

  const q = question.toLowerCase();
  const list = HELP_FALLBACKS[role] || HELP_FALLBACKS.teacher;
  const hit = list.find(f => f.keys.some(k => q.includes(k)));
  res.json({
    success: true,
    answer: hit ? hit.answer : 'Bu sual üçün dəqiq cavab tapa bilmədim. Zəhmət olmasa “Dəstək / Adminə Sual” bölməsindən yazın.'
  });
});

app.get('/api/student/fun-quiz', async (req, res) => {
  const studentId = req.query.studentId;
  const dbData = db.getDb();
  const seed = (dbData.students || []).find(s => s.id === studentId || s.username === studentId);
  if (!seed) return res.json({ success: true, questions: [] });

  let settings = db.getSettings() || {};
  let pool = Array.isArray(settings.funQuestions) ? settings.funQuestions : [];

  if (!pool.length) {
    await refillFunPool();
    settings = db.getSettings() || {};
    pool = Array.isArray(settings.funQuestions) ? settings.funQuestions : [];
  }

  const solvedIds = (seed.funStats && Array.isArray(seed.funStats.solvedIds)) ? seed.funStats.solvedIds : [];

  // Əvvəlcə şagirdin tapşırıqlarda səhv etdiyi suallar
  const missed = [];
  (dbData.submissions || [])
    .filter(sub => sub.studentId === seed.id)
    .forEach(sub => {
      const asg = (dbData.assignments || []).find(a => a.id === sub.assignmentId);
      if (!asg) return;
      (asg.questions || []).forEach(q => {
        const ans = sub.answers ? sub.answers[q.id] : null;
        if (!ans) return;
        const isCorrect = String(ans).trim().toUpperCase() === String(q.correctAnswer || '').trim().toUpperCase();
        const key = `asg:${asg.id}:${q.id}`;
        if (!isCorrect && !solvedIds.includes(key)) {
          missed.push({ asg, q, key });
        }
      });
    });

  if (missed.length) {
    const pick = missed[Math.floor(Math.random() * missed.length)];
    return res.json({
      success: true,
      source: 'missed',
      questions: [{
        assignmentId: pick.asg.id,
        questionId: pick.q.id,
        text: pick.q.text,
        header: `Səhv etdiyin sual · ${pick.asg.subject || ''}`,
        options: pick.q.options || [],
        subject: pick.asg.subject || '',
        topic: pick.asg.topic || pick.asg.title || ''
      }]
    });
  }

  const available = pool.filter(q => !solvedIds.includes(q.id));

  if (!available.length) {
    return res.json({ success: true, questions: [], allSolved: true, solved: solvedIds.length });
  }

  const unused = available.filter(q => !q.usedCount);
  const chosen = (unused.length ? unused : available)
    .slice()
    .sort(() => Math.random() - 0.5)
    .slice(0, 1);

  chosen.forEach(q => { q.usedCount = (q.usedCount || 0) + 1; });
  if (chosen.length) db.updateSettings({ funQuestions: pool.slice(-400) });

  const questions = chosen.map(q => ({
    assignmentId: '__fun__',
    questionId: q.id,
    text: q.text,
    header: q.subject || '',
    options: q.options,
    subject: q.subject || '',
    topic: q.subject || ''
  }));

  if (unused.length < 5) {
    setTimeout(() => { refillFunPool(); }, 50);
  }

  res.json({ success: true, questions });
});

app.get('/api/student/fun-stats', (req, res) => {
  const dbData = db.getDb();
  const s = (dbData.students || []).find(x => x.id === req.query.studentId || x.username === req.query.studentId);
  if (!s) return res.json({ success: true, solved: 0, correct: 0 });
  const stats = s.funStats || { solved: 0, correct: 0 };
  const solvedIds = Array.isArray(stats.solvedIds) ? stats.solvedIds : [];
  res.json({ success: true, solved: solvedIds.length || stats.solved || 0, correct: stats.correct || 0 });
});

app.post('/api/student/fun-answer', (req, res) => {
  const { studentId, assignmentId, questionId, answer } = req.body;
  const dbData = db.getDb();
  const s = (dbData.students || []).find(x => x.id === studentId || x.username === studentId);
  if (!s) return res.status(404).json({ success: false });

  let q = null;
  if (assignmentId === '__fun__') {
    const settings = db.getSettings() || {};
    q = (Array.isArray(settings.funQuestions) ? settings.funQuestions : []).find(x => x.id === questionId);
  } else {
    const asg = (dbData.assignments || []).find(a => a.id === assignmentId);
    q = asg && (asg.questions || []).find(x => x.id === questionId);
  }
  if (!q) return res.status(404).json({ success: false, message: 'Sual tapılmadı' });

  const isCorrect = String(answer || '').trim().toUpperCase() === String(q.correctAnswer || '').trim().toUpperCase();

  if (!s.funStats) s.funStats = { solved: 0, correct: 0, solvedIds: [] };
  if (!Array.isArray(s.funStats.solvedIds)) s.funStats.solvedIds = [];
  s.funStats.solved = (s.funStats.solved || 0) + 1;
  if (isCorrect) {
    s.funStats.correct = (s.funStats.correct || 0) + 1;
    const solvedKey = assignmentId === '__fun__' ? questionId : `asg:${assignmentId}:${questionId}`;
    if (!s.funStats.solvedIds.includes(solvedKey)) s.funStats.solvedIds.push(solvedKey);
  }

  db.saveDb(dbData);
  res.json({
    success: true,
    correct: isCorrect,
    correctAnswer: q.correctAnswer,
    solved: s.funStats.solved,
    solvedUnique: s.funStats.solvedIds.length,
    totalCorrect: s.funStats.correct
  });
});

const FUN_FACTS = [
  'Bal arıları rəqs edərək bir-birinə çiçəyin yerini bildirir.',
  'Oktopusların üç ürəyi və mavi qanı var.',
  'Dünyanın ən uzun çayı Nil deyil — Amazon daha uzundur (bəzi ölçmələrə görə).',
  'İnsan beyni oyanıq halda təxminən 20 vat enerji sərf edir.',
  'Ayda atmosfer olmadığı üçün səs yayılmır.',
  'Bir damcı dəniz suyunda minlərlə canlı orqanizm ola bilər.',
  'Yer kürəsinin ən dərin nöqtəsi Mariana çökəkliyindədir — təxminən 11 km.',
  'Şimşək günəş səthindən 5 dəfə isti ola bilər.',
  'Pinqvinlər dəniz suyunu içmir — duzu xüsusi vəziyyətlə ayırırlar.',
  'İnsan bədənindəki atomların çoxu ulduz tozundan yaranıb.',
  'Bir gün gələcəkdə Venusda bir gün ilindən uzun olacaq.',
  'Kolibrilər geriyə uça bilən yeganə quşlardır.',
  'Dünyada 7000-dən çox dil var, amma hər iki həftədə biri yox olur.',
  'Bambuk gündə 90 sm-ə qədər böyüyə bilər.',
  'Nəhəng ağaclar suyu köklərindən 100 metr yuxarı qaldırır.',
  'İnsan gözü təxminən 10 milyon rəng çalarını ayırd edə bilir.',
  'Dəniz atları erkəkləri balalarını daşıyır.',
  'Bir qaşıq torpaqda Yer üzündəki insan sayından çox mikroorqanizm var.',
  'Kosmik stansiya gündə 16 dəfə Günəşin doğuşunu görür.',
  'Almaniyada 1500-dən çox pivə növü istehsal olunur.',
  'Dünyanın ən qədim universiteti Bolonyadadır (1088).',
  'Pi ədədi sonsuzdur — heç vaxt təkrarlanmır.',
  'Səhrada gündüz 50°C, gecə 0°C ola bilər.',
  'İnsan ürəyi gündə təxminən 100 min dəfə döyünür.',
  'Eynəksiz gözlə insan Yerdən təxminən 5000 ulduz görə bilir.',
  'Böyük Çin səddi təxminən 21 min km uzunluğundadır.',
  'Dünyanın ən kiçik quşu arı-kolibridir — 2 qramdan az.',
  'Su 4°C-də ən sıx olur, ona görə göllər altdan donmur.',
  'İnsan DNT-sinin 60%-i bananla eynidir (təxmini).',
  'Neptunda bir il 165 Yer ili çəkir.',
  'İldırım dəydikdə hava 30 min °C-yə qədər qızdıra bilər.',
  'Dünyada ən böyük səhra Antarktikadır (soyuq səhra).',
  'Arılar insan üzünü tanıya bilir.',
  'Bir litr dəniz suyunda təxminən 35 qram duz var.',
  'Yer kürəsi Günəş ətrafında saatda 107 min km sürətlə hərəkət edir.',
  'İnsanın kiçik bağırsağı 6-7 metr uzunluğundadır.',
  'Kaktuslar suyu gövdəsində saxlayır və illərlə susuz qala bilər.',
  'Ən sürətli quru heyvanı geparddır — 100 km/saatdan çox.',
  'Kitabları oxuyarkən göz sətirləri təxminən dəqiqədə 200 dəfə sıçrayır.',
  'Dünyada ən çox danışılan dil — Çin dilidir.',
  'Roma imperiyası dövründə beton artıq istifadə olunurdu.'
];

app.post('/api/ai/fun-fact', (req, res) => {
  const fact = FUN_FACTS[Math.floor(Math.random() * FUN_FACTS.length)];
  res.json({ success: true, text: fact });
});

app.get('/api/teacher/submissions', access.roles(['teacher'], true), (req, res) => {
  const { teacherId } = req.query;
  if (!teacherId) return res.json({ success: true, submissions: [] });
  const submissions = db.getSubmissionsByTeacher(teacherId);
  res.json({ success: true, submissions });
});

// Müəllim səhv cavaba izah yazır — yalnız həmin şagird görür
app.post('/api/teacher/submissions/:id/explain', (req, res) => {
  const { questionId, text } = req.body;
  if (!questionId) return res.status(400).json({ success: false, message: 'Sual ID tələb olunur' });

  const dbData = db.getDb();
  const sub = (dbData.submissions || []).find(s => s.id === req.params.id);
  if (!sub) return res.status(404).json({ success: false, message: 'Cavab tapılmadı' });

  const owner = (dbData.assignments || []).find(a => a.id === sub.assignmentId);
  const user = verifyAuth((req.headers.authorization || '').replace(/^Bearer /, ''));
  if (user && user.role === 'teacher' && owner && owner.teacherId !== user.id) return res.status(403).json({ success: false, message: 'Bu cavab sizə aid deyil' });

  if (!sub.explanations) sub.explanations = {};
  sub.explanations[questionId] = String(text || '').slice(0, 1000);

  // İzah tapşırığa bağlanır — həmin sualı səhv edən bütün şagirdlər görür
  const asg = (dbData.assignments || []).find(a => a.id === sub.assignmentId);
  if (asg) {
    if (!asg.explanations) asg.explanations = {};
    asg.explanations[questionId] = String(text || '').slice(0, 1000);
  }

  db.saveDb(dbData);
  res.json({ success: true });
});

app.post('/api/groups/:id/online-class', (req, res) => {
  const { active, meetingUrl } = req.body;
  const dbData = db.getDb();
  const group = (dbData.groups || []).find(g => g.id === req.params.id);
  if (!group) return res.status(404).json({ success: false, message: 'Qrup tapılmadı' });

  const now = new Date();

  if (active) {
    group.onlineClassActive = true;
    group.onlineClassStartedAt = now.toISOString();
    if (meetingUrl) group.onlineMeetingUrl = meetingUrl;
    if (!group.onlineMeetingUrl) {
      group.onlineMeetingUrl = `https://meet.jit.si/RepetitorAI_${group.id}`;
    }
  } else {
    group.onlineClassActive = false;

    const startedAt = group.onlineClassStartedAt ? new Date(group.onlineClassStartedAt) : null;
    const durationMin = startedAt ? Math.round((now.getTime() - startedAt.getTime()) / 60000) : 0;
    const date = now.toISOString().slice(0, 10);
    const hasTodaySession = (group.lessonSessions || []).some(s => s.date === date);

    // Ən azı 5 dəqiqə davam edibsə və bu gün üçün dərs yazılmayıbsa — jurnala sal
    if (startedAt && durationMin >= 5 && !hasTodaySession) {
      if (!Array.isArray(group.lessonSessions)) group.lessonSessions = [];
      group.lessonSessions.push({
        id: `ls_${Date.now()}`,
        date,
        startedAt: startedAt.toISOString(),
        endedAt: now.toISOString(),
        durationMin,
        source: 'online'
      });

      group.lessonStartedAt = startedAt.toISOString();
      group.lessonEndedAt = now.toISOString();
      group.lessonDurationMin = durationMin;
      group.lessonDate = date;
      group.lessonActive = false;
      group.lastLesson = {
        date,
        startedAt: startedAt.toISOString(),
        endedAt: now.toISOString(),
        durationMin,
        isFullLesson: durationMin >= 40,
        autoMarkedOnline: 0
      };
    }

    group.onlineClassStartedAt = null;
  }

  db.saveDb(dbData);

  const count = (dbData.students || []).filter(s => s.groupId === group.id).length;
  res.json({ success: true, group: { ...group, studentCount: count } });
});

app.post('/api/attendance/online-join', access.studentRecord(req => (req.body || {}).studentId), (req, res) => {
  const { groupId, studentId } = req.body;
  if (!groupId || !studentId) return res.status(400).json({ success: false });
  const today = new Date().toISOString().slice(0, 10);
  const record = db.markAttendance(groupId, studentId, today, true, 'online');
  res.json({ success: true, record });
});

// -------------------------------------------------------------
// 8. ŞAGİRD TƏHVİLİ VƏ QİYMƏTLƏNDİRMƏ
// -------------------------------------------------------------
app.post('/api/student/submit', async (req, res) => {
  const { assignmentId, studentId, answers, handwritingImages, durationMinutes, mood } = req.body;
  const assignment = db.getAssignmentById(assignmentId);
  if (!assignment) {
    return res.status(404).json({ success: false, message: "Tapşırıq tapılmadı" });
  }

  // Əgər müəllim artıq cavabları açıqlayıbsa, redaktəyə icazə verilmir
  if (assignment.resultsPublished) {
    return res.status(403).json({ success: false, message: "Müəllim artıq cavabları açıqladığı üçün redaktə etmək mümkün deyil." });
  }

  const evaluation = ai.gradeSubmission({
    assignment,
    studentAnswers: answers || {},
    handwritingImages: handwritingImages || {},
    durationMinutes: Number(durationMinutes) || 1,
    mood: mood || "confident",
    timeMode: assignment.timeMode || "free",
    timeLimitMinutes: assignment.timeLimitMinutes || 0
  });

  // AI ilə fənnə uyğun dəqiq təhlil (şablonu əvəz edir)
  try {
    const aiAnalysis = await ai.analyzeSubmissionWithAI({
      assignment,
      studentAnswers: answers || {},
      evaluation
    });

    if (aiAnalysis) {
      evaluation.detailedAnalytics = {
        ...(evaluation.detailedAnalytics || {}),
        ...(aiAnalysis.generalAnalysis || {}),
        parentExplanation: aiAnalysis.parentExplanation || evaluation.detailedAnalytics?.parentExplanation
      };

      if (aiAnalysis.parentExplanation) {
        evaluation.aiFeedback = aiAnalysis.parentExplanation;
      }
    }
  } catch (e) {
    console.warn('AI təhlil alınmadı:', e.message);
  }

  const newSub = {
    id: `sub_${Date.now()}`,
    assignmentId,
    studentId,
    submittedAt: new Date().toISOString(),
    score: evaluation.score,
    maxScore: evaluation.maxScore,
    percentage: evaluation.percentage,
    durationMinutes: Number(durationMinutes) || 1,
    timeMode: assignment.timeMode || "free",
    answers: answers || {},
    handwritingImages: handwritingImages || {},
    aiFeedback: evaluation.aiFeedback,
    questionFeedbacks: evaluation.questionFeedbacks,
    detailedAnalytics: evaluation.detailedAnalytics,
    psychologicalStatus: evaluation.psychologicalStatus
  };

  const savedSub = db.upsertSubmission(newSub);
  res.json({
    success: true,
    resultsPublished: !!assignment.resultsPublished,
    submission: assignment.resultsPublished ? savedSub : access.hiddenResult(savedSub),
    evaluation: assignment.resultsPublished ? evaluation : null
  });
});

// -------------------------------------------------------------
// 9. ÇAT
// -------------------------------------------------------------
app.get('/api/messages', access.messages, (req, res) => {
  const { teacherId, groupId, studentId, channel } = req.query;
  let messages = db.getMessages({ teacherId, groupId, studentId });

  if (channel) {
    messages = messages.filter(m => (m.channel || 'student') === channel);
  }

  res.json({ success: true, messages });
});

app.post('/api/messages', access.messages, (req, res) => {
  const { teacherId, groupId, studentId, sender, senderName, text, channel, type, mediaUrl } = req.body;
  const msg = db.addMessage({
    teacherId,
    groupId: groupId || null,
    studentId: studentId || null,
    sender: sender || "student",
    senderName: senderName || "İstifadəçi",
    text: (text || "").trim(),
    channel: channel || (sender === 'parent' ? 'parent' : 'student'),
    type: type || 'text',
    mediaUrl: mediaUrl || null
  });

  if (sender !== 'teacher') sseBroadcast('teacher', teacherId, 'mail');
  if (sender === 'teacher' && studentId) sseBroadcast('student', studentId, 'mail');

  res.json({ success: true, message: msg });
});

// Səsli mesaj yükləmə
app.post('/api/messages/voice', access.known, upload.single('audio'), access.messages, (req, res) => {
  const { teacherId, groupId, studentId, sender, senderName, channel } = req.body;
  if (!req.file) return res.status(400).json({ success: false, message: 'Səs faylı yoxdur' });

  const msg = db.addMessage({
    teacherId,
    groupId: groupId || null,
    studentId: studentId || null,
    sender: sender || 'student',
    senderName: senderName || 'İstifadəçi',
    text: '',
    channel: channel || (sender === 'parent' ? 'parent' : 'student'),
    type: 'voice',
    mediaUrl: `/uploads/${req.file.filename}`
  });

  if (sender !== 'teacher') sseBroadcast('teacher', teacherId, 'mail');
  if (sender === 'teacher' && studentId) sseBroadcast('student', studentId, 'mail');

  res.json({ success: true, message: msg });
});

// -------------------------------------------------------------
// 10. VALİDEYN VƏ WHATSAPP
// -------------------------------------------------------------
app.get('/api/parent/student/:code', (req, res) => {
  const student = db.getStudentByCode(req.params.code);
  if (!student) return res.status(404).json({ success: false, message: "Şagird tapılmadı" });

  const teacher = db.getTeacherById(student.teacherId);
  const groups = db.getGroups(student.teacherId);
  const group = groups.find(g => g.id === student.groupId);
  const submissions = db.getSubmissions(null, student.id);
  const assignments = db.getAssignments(student.teacherId, student.groupId);
  const attendance = db.getStudentAttendance(student.id);

  // Ödəniş və balans vəziyyəti
  const paymentStatus = db.getStudentPaymentStatus(student.id, student.groupId);

  // Əvvəlki köhnə submissions üçün detailedAnalytics tamamlama
  submissions.forEach(sub => {
    if (!sub.detailedAnalytics) {
      const asg = assignments.find(a => a.id === sub.assignmentId) || { questions: [] };
      const reEval = ai.gradeSubmission({
        assignment: asg,
        studentAnswers: sub.answers || {},
        durationMinutes: sub.durationMinutes || 1,
        timeMode: sub.timeMode || "free"
      });
      sub.detailedAnalytics = reEval.detailedAnalytics;
      if (!sub.psychologicalStatus || !sub.psychologicalStatus.timeEvaluation) {
        sub.psychologicalStatus = reEval.psychologicalStatus;
      }
    }
  });

  // Şagirdin ümumi inkişaf, meyl və tələskənlik profili
  const aiStudentProfile = ai.generateComprehensiveStudentProfile({
    student,
    submissions,
    assignments,
    attendance,
    paymentStatus
  });

  res.json({
    success: true,
    student,
    teacher,
    group,
    submissions,
    assignments: access.forStudent(assignments, submissions),
    attendance,
    paymentStatus,
    aiStudentProfile
  });
});

app.get('/api/reports/whatsapp', access.roles(['teacher'], true), (req, res) => {
  const { teacherId, studentId } = req.query;
  const teacher = db.getTeacherById(teacherId);
  const student = db.getStudentByCode(studentId);
  if (!teacher || !student) return res.status(404).json({ success: false });

  const groups = db.getGroups(teacher.id);
  const group = groups.find(g => g.id === student.groupId);
  const studentSubs = db.getSubmissions(null, student.id);
  const recentSubmission = studentSubs.length > 0 ? studentSubs[0] : null;
  const paymentStatus = db.getStudentPaymentStatus(student.id, student.groupId);

  const rankInfo = computeStudentRank(db.getDb(), student.id);

  const encodedMsg = ai.buildParentWhatsAppMessage({
    teacher, student, group, recentSubmission, paymentStatus,
    rankInfo,
    baseUrl: `${req.protocol}://${req.get('host')}`
  });

  // Telefonu beynəlxalq formatа gətir (Azərbaycan: 994...)
  let rawPhone = (student.parentPhone || '').replace(/[^0-9]/g, '');
  if (rawPhone.startsWith('00')) rawPhone = rawPhone.slice(2);
  if (rawPhone.startsWith('0')) rawPhone = '994' + rawPhone.slice(1);
  else if (rawPhone.length === 9) rawPhone = '994' + rawPhone;

  const waUrl = rawPhone ? `https://wa.me/${rawPhone}?text=${encodedMsg}` : `https://wa.me/?text=${encodedMsg}`;

  res.json({ success: true, waUrl, previewText: decodeURIComponent(encodedMsg) });
});

// -------------------------------------------------------------
// ÖDƏNİŞ VƏ BALANS API ENDPOİNTLƏRİ
// -------------------------------------------------------------
app.post('/api/payments', (req, res) => {
  const { studentId, teacherId, groupId, amount, lessonsAdded, date, note } = req.body;
  if (!studentId || !teacherId) {
    return res.status(400).json({ success: false, message: "Şagird və müəllim ID tələb olunur" });
  }

  const payment = db.recordPayment({
    studentId,
    teacherId,
    groupId,
    amount: Number(amount) || 0,
    lessonsAdded: Number(lessonsAdded) || 8,
    date,
    note
  });

  const paymentStatus = db.getStudentPaymentStatus(studentId, groupId);
  res.json({ success: true, payment, paymentStatus });
});

app.get('/api/payments/status/:studentId', access.ownStudent(req => req.params.studentId), (req, res) => {
  const { groupId } = req.query;
  const paymentStatus = db.getStudentPaymentStatus(req.params.studentId, groupId);
  if (!paymentStatus) return res.status(404).json({ success: false, message: "Məlumat tapılmadı" });
  res.json({ success: true, paymentStatus });
});

app.get('/api/payments/history/:studentId', access.ownStudent(req => req.params.studentId), (req, res) => {
  const payments = db.getPayments({ studentId: req.params.studentId });
  res.json({ success: true, payments });
});

// -------------------------------------------------------------
// 11. DAVAMIYYƏT (ATTENDANCE)
// -------------------------------------------------------------
const crypto = require('crypto');
const attendSecret = () => security.secret(process.env.ATTEND_SECRET, 'attendSecret');

function getAttendToken(groupId, date) {
  return crypto.createHash('sha256')
    .update(groupId + date + attendSecret())
    .digest('hex').slice(0, 12);
}

// Dərs hazırda aktivdir? (başlayıb, bitməyib, bu gün)
function isLessonActiveNow(group) {
  if (!group || !group.lessonStartedAt || group.lessonEndedAt) return false;
  const today = new Date().toISOString().slice(0, 10);
  return new Date(group.lessonStartedAt).toISOString().slice(0, 10) === today;
}

// Şagird hazırda başqa müəllimin aktiv dərsindədir?
function findActiveLessonForStudent(dbData, studentId) {
  const rec = (dbData.students || []).find(s => s.id === studentId);
  if (!rec) return null;

  const recs = (dbData.students || []).filter(s =>
    s.id === rec.id ||
    (rec.username && s.username && s.username.toLowerCase() === rec.username.toLowerCase())
  );

  for (const r of recs) {
    const g = (dbData.groups || []).find(x => x.id === r.groupId);
    if (!g || !isLessonActiveNow(g)) continue;

    const t = (dbData.teachers || []).find(x => x.id === r.teacherId);
    return {
      groupId: g.id,
      groupName: g.name,
      subject: (t && t.subject) || g.subject || 'Fənn',
      teacherName: t ? t.name : '',
      startedAt: g.lessonStartedAt
    };
  }
  return null;
}

// Davamiyyəti qeyd et (müəllim tərəfindən)
app.post('/api/attendance/mark', (req, res) => {
  const { groupId, studentId, date, present } = req.body;
  if (!groupId || !studentId || !date) return res.status(400).json({ success: false, message: 'Məlumat çatışmır' });

  const dbData = db.getDb();
  const group = (dbData.groups || []).find(g => g.id === groupId);
  if (!group) return res.status(404).json({ success: false, message: 'Qrup tapılmadı' });

  if (present) {
    const today = new Date().toISOString().slice(0, 10);
    if (date === today && !isLessonActiveNow(group)) {
      return res.status(409).json({
        success: false,
        code: 'LESSON_NOT_ACTIVE',
        message: 'Bu qrupda dərs başlamayıb. Əvvəlcə "Dərs başladı" düyməsini basın.'
      });
    }

    const busy = findActiveLessonForStudent(dbData, studentId);
    if (busy && busy.groupId !== groupId) {
      return res.status(409).json({
        success: false,
        code: 'STUDENT_IN_OTHER_LESSON',
        message: `Şagird hazırda ${busy.subject} dərsindədir (${busy.teacherName}). Eyni anda iki dərsdə iştirak qeyd edilə bilməz.`
      });
    }
  }

  const record = db.markAttendance(groupId, studentId, date, present, 'teacher');
  res.json({ success: true, record });
});

// Qrupun bir günkü davamiyyəti
app.get('/api/attendance/:groupId/:date', access.ownGroup(req => req.params.groupId), (req, res) => {
  const { groupId, date } = req.params;
  const records = db.getAttendance(groupId, date);
  res.json({ success: true, records });
});

// Şagirdin bütün davamiyyəti
app.get('/api/attendance/student/:studentId', (req, res) => {
  const records = db.getStudentAttendance(req.params.studentId);
  res.json({ success: true, records });
});

// QR kod ilə şagirdin özü giriş qeyd edir
app.get('/api/attend', (req, res) => {
  const { g: groupId, d: date, t: token, pin } = req.query;
  if (!groupId || !date || !token) {
    return res.status(400).send('<html><body style="font-family:sans-serif;text-align:center;padding:40px"><h2>❌ Keçərsiz link</h2></body></html>');
  }
  const expectedToken = getAttendToken(groupId, date);
  if (token !== expectedToken) {
    return res.status(403).send('<html><body style="font-family:sans-serif;text-align:center;padding:40px"><h2>❌ Token yanlışdır</h2><p>Müəlliminizdən yeni QR kod istəyin.</p></body></html>');
  }
  const dbData = db.getDb();
  const students = (dbData.students || []).filter(s => s.groupId === groupId);

  if (!pin) {
    // PIN daxil etmə forması göstər
    const studentOptions = students.map(s =>
      `<option value="${s.id}">${s.name}</option>`
    ).join('');
    return res.send(`<!DOCTYPE html>
<html lang="az"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Davamiyyət — RepetitorAI</title>
<style>
  body{font-family:system-ui,sans-serif;background:#f1f5f9;display:flex;justify-content:center;align-items:center;min-height:100vh;margin:0}
  .card{background:#fff;border-radius:20px;padding:32px;max-width:360px;width:100%;box-shadow:0 8px 32px rgba(0,0,0,.1);text-align:center}
  h2{font-size:1.4rem;margin-bottom:4px;color:#1e293b}
  p{color:#64748b;font-size:.9rem;margin-bottom:20px}
  select,input{width:100%;padding:12px;border:1.5px solid #e2e8f0;border-radius:12px;font-size:1rem;margin-bottom:12px;box-sizing:border-box}
  button{width:100%;padding:14px;background:#4f46e5;color:#fff;border:none;border-radius:12px;font-size:1rem;font-weight:700;cursor:pointer}
  button:hover{background:#4338ca}
  .logo{font-size:2.5rem;margin-bottom:8px}
</style></head>
<body><div class="card">
  <div class="logo">📋</div>
  <h2>Davamiyyət Sistemi</h2>
  <p>Dərsə gəldiyinizi qeyd edin (${date})</p>
  <form method="GET" action="/api/attend">
    <input type="hidden" name="g" value="${groupId}">
    <input type="hidden" name="d" value="${date}">
    <input type="hidden" name="t" value="${token}">
    <select name="sid" required>
      <option value="">— Adınızı seçin —</option>
      ${studentOptions}
    </select>
    <input type="password" name="pin" placeholder="PIN şifrəniz (giriş parolu)" required>
    <button type="submit">✅ Dərsə Gəldim</button>
  </form>
</div></body></html>`);
  }

  // PIN yoxla
  const studentId = req.query.sid;
  const student = students.find(s => s.id === studentId);
  if (!student) {
    return res.send('<html><body style="font-family:sans-serif;text-align:center;padding:40px"><h2>❌ Şagird tapılmadı</h2></body></html>');
  }
  if (student.password !== pin && student.code !== pin) {
    return res.send('<html><body style="font-family:sans-serif;text-align:center;padding:40px"><h2>❌ PIN yanlışdır</h2><p>Müəlliminizdən köməklik istəyin.</p></body></html>');
  }

  db.markAttendance(groupId, studentId, date, true, 'qr');
  return res.send(`<!DOCTYPE html>
<html lang="az"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>✅ Davamiyyət — RepetitorAI</title>
<style>
  body{font-family:system-ui,sans-serif;background:#f0fdf4;display:flex;justify-content:center;align-items:center;min-height:100vh;margin:0}
  .card{background:#fff;border-radius:20px;padding:40px;max-width:360px;width:100%;box-shadow:0 8px 32px rgba(0,0,0,.08);text-align:center}
  h2{color:#15803d;font-size:1.6rem;margin-bottom:8px}
  p{color:#64748b;font-size:.95rem}
  .icon{font-size:4rem;margin-bottom:12px}
</style></head>
<body><div class="card">
  <div class="icon">✅</div>
  <h2>Dərsə gəldiyiniz qeyd edildi!</h2>
  <p>Salam, <strong>${student.name}</strong>!<br>Bugünkü (${date}) davamiyyətiniz uğurla qeyd edildi.</p>
  <p style="margin-top:20px;color:#94a3b8;font-size:.8rem">Bu səhifəni bağlaya bilərsiniz.</p>
</div></body></html>`);
});

// Mesajları oxunmuş kimi işarələ
app.post('/api/messages/mark-read', access.messages, (req, res) => {
  const { teacherId, studentId, groupId, channel, onlyIncoming } = req.body;
  const dbData = db.getDb();
  const now = new Date().toISOString();

  (dbData.messages || []).forEach(m => {
    if (teacherId && m.teacherId !== teacherId) return;
    if (studentId && m.studentId !== studentId) return;
    if (groupId && m.groupId !== groupId) return;
    if (channel && (m.channel || 'student') !== channel) return;
    if (onlyIncoming && m.sender === 'teacher') return;
    m.readAt = now;
  });

  db.saveDb(dbData);
  res.json({ success: true });
});

// Valideyn üçün oxunmamış müəllim mesajları
app.get('/api/parent/unread-messages', (req, res) => {
  const code = req.query.code;
  if (!code) return res.json({ success: true, count: 0, messages: [] });

  const dbData = db.getDb();
  const seed = (dbData.students || []).find(s =>
    s.studentCode === code || s.id === code || s.username === code
  );
  if (!seed) return res.json({ success: true, count: 0, messages: [] });

  const ids = getSiblingStudentIds(dbData, seed.id);

  const messages = (dbData.messages || [])
    .filter(m => ids.indexOf(m.studentId) !== -1 && (m.channel || 'student') === 'parent' && m.sender === 'teacher' && !m.readAt)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 30)
    .map(m => {
      const teacher = (dbData.teachers || []).find(t => t.id === m.teacherId);
      const student = (dbData.students || []).find(s => s.id === m.studentId);
      return {
        id: m.id,
        teacherId: m.teacherId,
        teacherName: teacher ? teacher.name : '',
        studentId: m.studentId,
        studentName: student ? student.name : '',
        parentName: student ? (student.parentName || 'Valideyn') : 'Valideyn',
        groupId: student ? student.groupId : m.groupId,
        text: m.text,
        type: m.type || 'text',
        createdAt: m.createdAt
      };
    });

  res.json({ success: true, count: messages.length, messages });
});

// QR token əldə et
app.get('/api/attendance/qr-token/:groupId/:date', access.ownGroup(req => req.params.groupId), (req, res) => {
  const { groupId, date } = req.params;
  const token = getAttendToken(groupId, date);
  const url = `${req.protocol}://${req.get('host')}/api/attend?g=${groupId}&d=${date}&t=${token}`;
  res.json({ success: true, token, url });
});

// -------------------------------------------------------------
// 12. VALİDEYN KABİNETİ: ÇOXUŞAQ, REDAKTƏ VƏ QR ÖZÜNÜ QEYD ETMƏ
// -------------------------------------------------------------

// Bir valideynin bir neçə uşağını bir sorğuda gətir: /api/parent/children?codes=a,b,c
app.get('/api/parent/children', (req, res) => {
  const codes = (req.query.codes || "")
    .split(',')
    .map(c => c.trim())
    .filter(Boolean)
    .slice(0, 12);

  if (codes.length === 0) return res.json({ success: true, children: [] });

  const dbData = db.getDb();
  const children = [];
  const seenChildKeys = new Set();

  codes.forEach(code => {
    const seed = (dbData.students || []).find(s =>
      s.studentCode === code || s.id === code || s.username === code
    );
    if (!seed) return;

    // Valideynin bütün uşaqları: telefon (yoxdursa valideyn adı) üzrə
    const seedPhone = normPhoneDigits(seed.parentPhone);
    const parentNameKey = String(seed.parentName || '').trim().toLowerCase();

    const family = (dbData.students || []).filter(s => {
      if (s.id === seed.id) return true;

      const phone = normPhoneDigits(s.parentPhone);
      const otherParentName = String(s.parentName || '').trim().toLowerCase();

      if (parentNameKey && otherParentName && parentNameKey !== otherParentName) return false;

      if (seedPhone.length >= 7) return phone === seedPhone;

      if (parentNameKey && otherParentName === parentNameKey) return true;

      return (seed.username && s.username && s.username.toLowerCase() === seed.username.toLowerCase()) ||
        (seed.studentCode && s.studentCode === seed.studentCode);
    });

    // Qardaş-bacıları ayır: eyni telefon + adın ilk sözü
    const byChild = new Map();
    family.forEach(rec => {
      const key = seedPhone.length >= 7
        ? `${seedPhone}:${firstNameKey(rec.name) || rec.id}`
        : `u:${(rec.username || rec.id)}`;

      if (!byChild.has(key)) byChild.set(key, []);
      byChild.get(key).push(rec);
    });

    byChild.forEach(recs => {
      const childSeed = recs.find(r => r.id === seed.id) || recs[0];
      const childKey = seedPhone.length >= 7
        ? `${seedPhone}:${firstNameKey(childSeed.name)}`
        : `c:${childSeed.id}`;

      if (seenChildKeys.has(childKey)) return;
      seenChildKeys.add(childKey);

      const subjects = [];
      const teacherNames = [];
      const groupNames = [];
      const subjectDetails = [];
      let currentLesson = null;
      const payList = [];
      let totalRemaining = 0;
      let totalDebt = 0;
      let totalPaid = 0;

      recs.forEach(rec => {
        const teacher = (dbData.teachers || []).find(t => t.id === rec.teacherId);
        const group = (dbData.groups || []).find(g => g.id === rec.groupId);
        const pay = db.getStudentPaymentStatus(rec.id, rec.groupId);

        const subject = (teacher && teacher.subject) || (group && group.subject) || '';
        if (subject && subjects.indexOf(subject) === -1) subjects.push(subject);
        if (teacher && teacher.name && teacherNames.indexOf(teacher.name) === -1) teacherNames.push(teacher.name);
        if (group && group.name && groupNames.indexOf(group.name) === -1) groupNames.push(group.name);

        if (pay) {
          payList.push(pay);
          totalRemaining += pay.remainingLessons || 0;
          totalDebt += pay.debtAmount || 0;
          totalPaid += pay.totalAmountPaid || 0;
        }

        subjectDetails.push({
          subject,
          teacherName: teacher ? teacher.name : '',
          groupName: group ? group.name : '',
          remainingLessons: pay ? pay.remainingLessons : null,
          debtAmount: pay ? pay.debtAmount || 0 : 0,
          status: pay ? pay.status : 'paid',
          monthTotalLessons: pay ? (pay.monthTotalLessons || pay.lessonsPerCycle || 0) : 0,
          monthHeldLessons: pay ? (pay.monthTotalLessons !== null && pay.monthTotalLessons !== undefined
            ? (pay.monthHeldLessons || 0)
            : Math.max(0, (pay.lessonsPerCycle || 0) - (pay.remainingLessons || 0))) : 0,
          inLesson: pay ? !!pay.inLesson : false,
          studentRecordId: rec.id
        });

        const act = getEffectivePresence(dbData, rec.id);
        if (act && !currentLesson) currentLesson = act;
      });

      const order = ['overdue', 'due_soon', 'paid', 'advance'];
      let worst = 'paid';
      for (let i = 0; i < order.length; i++) {
        if (payList.some(p => p.status === order[i])) { worst = order[i]; break; }
      }

      let statusLabel = `Ödənilib (${totalRemaining} dərs)`;
      if (worst === 'overdue') statusLabel = totalDebt > 0 ? `${totalDebt} AZN borc` : 'Paket bitib';
      else if (worst === 'due_soon') statusLabel = '1 dərs qalıb';
      else if (worst === 'advance') statusLabel = `Qabaqcadan ödənilib (+${totalRemaining} dərs)`;

      children.push({
        code: childSeed.studentCode || childSeed.id,
        studentId: childSeed.id,
        name: childSeed.name,
        subjectCount: subjects.length || 1,
        subjectDetails,
        currentLesson,
        subjectsLabel: subjects.join(', '),
        teachersLabel: teacherNames.join(', '),
        teacherName: teacherNames[0] || "Müəllim",
        teacherSubject: subjects.join(', '),
        groupName: groupNames.join(', '),
        groupLabel: groupNames.join(', '),
        totalRemaining,
        totalDebt,
        totalPaid,
        paymentStatus: {
          status: worst,
          statusLabel,
          remainingLessons: totalRemaining,
          debtAmount: totalDebt,
          monthTotalLessons: subjectDetails.reduce((a, s) => a + (s.monthTotalLessons || 0), 0),
          monthHeldLessons: subjectDetails.reduce((a, s) => a + (s.monthHeldLessons || 0), 0),
          inLesson: subjectDetails.some(s => s.inLesson)
        }
      });
    });
  });

  res.json({ success: true, children });
});

// Valideyn şagird məlumatını redaktə edir (hədəf DİM balı, qeydlər, əlaqə)
app.post('/api/parent/update/:code', (req, res) => {
  // Ad və telefonu yalnız müəllim dəyişir
  const { targetScore, notes } = req.body;
  const dbData = db.getDb();

  const target = (dbData.students || []).find(s =>
    s.studentCode === req.params.code || s.id === req.params.code || s.username === req.params.code
  );
  if (!target) {
    return res.status(404).json({ success: false, message: "Şagird tapılmadı" });
  }

  const patch = {};
  if (targetScore !== undefined && targetScore !== "") {
    patch.targetScore = Math.max(0, Math.min(700, Number(targetScore) || 0));
  }
  if (notes !== undefined) patch.notes = String(notes).slice(0, 500);

  // Şagird bir neçə müəllimdədirsə, bütün qeydləri sinxron yenilə
  let updatedCount = 0;
  (dbData.students || []).forEach(s => {
    const sameStudent = s.id === target.id ||
      (s.username && target.username && s.username.toLowerCase() === target.username.toLowerCase());
    if (sameStudent) {
      Object.assign(s, patch, { updatedAt: new Date().toISOString() });
      updatedCount++;
    }
  });

  db.saveDb(dbData);
  res.json({ success: true, updatedCount, student: target });
});

// Şagirdin öz telefonunda göstərdiyi QR kodun imzası
function getSelfCheckinSignature(studentId, groupId, date) {
  return crypto.createHash('sha256')
    .update(`self|${studentId}|${groupId}|${date}|${attendSecret()}`)
    .digest('hex')
    .slice(0, 12);
}

// Şagird "Mən sinifdəyəm" düyməsi ilə QR kod yaradır
app.post('/api/attendance/self-token', access.studentRecord(req => (req.body || {}).studentId), (req, res) => {
  const { studentId, groupId, date } = req.body;
  if (!studentId || !groupId) {
    return res.status(400).json({ success: false, message: "studentId və groupId tələb olunur" });
  }

  const dbData = db.getDb();
  const student = (dbData.students || []).find(s => s.id === studentId);
  if (!student) return res.status(404).json({ success: false, message: "Şagird tapılmadı" });
  if (student.groupId && student.groupId !== groupId) {
    return res.status(403).json({ success: false, message: "Şagird bu qrupda qeydiyyatda deyil" });
  }

  const d = date || new Date().toISOString().slice(0, 10);
  const code = `RPA:${studentId}:${groupId}:${d}:${getSelfCheckinSignature(studentId, groupId, d)}`;
  res.json({ success: true, code, studentId, groupId, date: d, studentName: student.name });
});

// Müəllim skan etdiyi QR kodu bu endpoint ilə təsdiqləyir
// -------------------------------------------------------------
// CANLI İŞTİRAK (PRESENCE): giriş/çıxış eyni düymə ilə
// -------------------------------------------------------------
function normPhoneDigits(value) {
  return String(value || '').replace(/[^0-9]/g, '');
}

function firstNameKey(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9əöüğşçı ]/g, '')
    .trim()
    .split(/\s+/)[0] || '';
}

// Şəxsiyyət açarı: telefon + adın ilk sözü; yoxsa nikneym.
// Yalnız AD üzrə uyğunlaşdırma etmirik — fərqli şagirdlər qarışmasın.
function getPersonKey(student) {
  if (!student) return '';

  const phone = normPhoneDigits(student.parentPhone);
  const firstName = firstNameKey(student.name);

  if (phone.length >= 7 && firstName) return `p:${phone}:${firstName}`;
  if (student.username) return `u:${String(student.username).toLowerCase()}`;
  return `id:${student.id}`;
}

function getSiblingStudentIds(dbData, studentId) {
  const student = (dbData.students || []).find(s => s.id === studentId);
  if (!student) return [studentId];

  const key = getPersonKey(student);
  const ids = [student.id];

  (dbData.students || []).forEach(other => {
    if (other.id !== student.id && getPersonKey(other) === key) {
      ids.push(other.id);
    }
  });

  return ids;
}

function isPresenceFresh(presence) {
  if (!presence || !presence.active || !presence.inAt) return false;

  if (presence.method === 'online') {
    const last = presence.lastSeenAt || presence.inAt;
    return Date.now() - new Date(last).getTime() < 5 * 60 * 1000;
  }

  return Date.now() - new Date(presence.inAt).getTime() < 3 * 60 * 60 * 1000;
}

function isPresenceConsistent(dbData, presence) {
  const record = (dbData.students || []).find(s => s.id === presence.studentId);
  return !!(record && record.groupId === presence.groupId);
}

function getActivePresence(dbData, studentId) {
  const ids = getSiblingStudentIds(dbData, studentId);
  const today = new Date().toISOString().slice(0, 10);
  const p = (dbData.presence || []).find(x =>
    ids.indexOf(x.studentId) !== -1 && isPresenceFresh(x) && x.date === today && isPresenceConsistent(dbData, x)
  );
  if (!p) return null;

  const teacher = (dbData.teachers || []).find(t => t.id === p.teacherId);
  const group = (dbData.groups || []).find(g => g.id === p.groupId);

  return {
    groupId: p.groupId,
    groupName: group ? group.name : '',
    subject: (teacher && teacher.subject) || (group && group.subject) || 'Fənn',
    teacherName: teacher ? teacher.name : '',
    startedAt: p.inAt,
    studentRecordId: p.studentId
  };
}

function getEffectivePresence(dbData, studentId) {
  const active = getActivePresence(dbData, studentId);
  if (active) return active;

  const ids = getSiblingStudentIds(dbData, studentId);
  const today = new Date().toISOString().slice(0, 10);
  const hasPresenceToday = (dbData.presence || []).some(p => ids.indexOf(p.studentId) !== -1 && p.date === today);
  if (hasPresenceToday) return null;

  const att = (dbData.attendance || [])
    .filter(a => ids.indexOf(a.studentId) !== -1 && a.date === today && a.present)
    .pop();

  if (!att) return null;

  const group = (dbData.groups || []).find(g => g.id === att.groupId);
  const teacher = group ? (dbData.teachers || []).find(t => t.id === group.teacherId) : null;

  return {
    groupId: att.groupId,
    groupName: group ? group.name : '',
    subject: (teacher && teacher.subject) || (group && group.subject) || 'Fənn',
    teacherName: teacher ? teacher.name : '',
    startedAt: att.markedAt || null,
    legacy: true
  };
}

function toggleStudentPresence(dbData, groupId, studentId, method) {
  const student = (dbData.students || []).find(s => s.id === studentId);
  if (!student) return { ok: false, status: 404, message: 'Şagird tapılmadı' };

  const group = (dbData.groups || []).find(g => g.id === groupId);
  if (!group) return { ok: false, status: 404, message: 'Qrup tapılmadı' };

  if (student.groupId && student.groupId !== groupId) {
    return { ok: false, status: 403, message: 'Şagird bu qrupda qeydiyyatda deyil' };
  }

  if (!dbData.presence) dbData.presence = [];

  const siblingIds = getSiblingStudentIds(dbData, studentId);
  const now = new Date().toISOString();
  const date = now.slice(0, 10);

  // Təkrar skan qarşısı: son əməliyyatdan 1 dəqiqə keçməyibsə, dəyişiklik etmirik
  const lastChange = (dbData.presence || [])
    .filter(p => siblingIds.indexOf(p.studentId) !== -1)
    .sort((a, b) => new Date(b.outAt || b.inAt || 0) - new Date(a.outAt || a.inAt || 0))[0];

  if (lastChange) {
    const lastTime = new Date(lastChange.outAt || lastChange.inAt).getTime();
    if (Date.now() - lastTime < 60000) {
      return {
        ok: true,
        ignored: true,
        state: lastChange.active ? 'in' : 'out',
        presence: lastChange,
        studentName: student.name,
        message: 'Təkrar qeyd üçün 1 dəqiqə gözləyin.'
      };
    }
  }

  const active = dbData.presence.find(p =>
    siblingIds.indexOf(p.studentId) !== -1 && isPresenceFresh(p) && p.date === date && isPresenceConsistent(dbData, p)
  );

  // Köhnə davamiyyət qeydi varsa (presence yoxdursa) — onu giriş kimi qəbul edirik
  if (!active) {
    const hasPresenceToday = dbData.presence.some(p => siblingIds.indexOf(p.studentId) !== -1 && p.date === date);
    const legacyAtt = (dbData.attendance || []).find(a =>
      siblingIds.indexOf(a.studentId) !== -1 && a.groupId === groupId && a.date === date && a.present
    );

    if (legacyAtt && !hasPresenceToday) {
      const legacyRec = {
        id: `pr_${Date.now()}`,
        studentId,
        teacherId: group.teacherId,
        groupId,
        date,
        inAt: legacyAtt.markedAt || now,
        outAt: null,
        active: true,
        method: 'legacy'
      };

      dbData.presence.unshift(legacyRec);
      db.saveDb(dbData);

      return {
        ok: true,
        state: 'in',
        presence: legacyRec,
        studentName: student.name,
        message: 'Giriş qeyd olundu'
      };
    }
  }

  if (active && active.groupId !== groupId) {
    const teacher = (dbData.teachers || []).find(t => t.id === active.teacherId);
    const activeGroup = (dbData.groups || []).find(g => g.id === active.groupId);
    return {
      ok: false,
      status: 409,
      code: 'STUDENT_IN_OTHER_LESSON',
      message: `Şagird hazırda ${(teacher && teacher.subject) || (activeGroup && activeGroup.subject) || 'başqa'} dərsindədir (${teacher ? teacher.name : ''}).`
    };
  }

  if (active && active.groupId === groupId) {
    // Eyni şəxsin bütün aktiv qeydlərini bağlayırıq
    dbData.presence
      .filter(p => siblingIds.indexOf(p.studentId) !== -1 && p.active)
      .forEach(p => {
        p.active = false;
        p.outAt = now;
      });

    db.saveDb(dbData);
    return { ok: true, state: 'out', presence: active, studentName: student.name };
  }

  const rec = {
    id: `pr_${Date.now()}`,
    studentId,
    teacherId: group.teacherId,
    groupId,
    date,
    inAt: now,
    outAt: null,
    active: true,
    method: method === 'qr' ? 'qr' : 'manual'
  };

  dbData.presence.unshift(rec);
  db.saveDb(dbData);

  // Hesabat üçün davamiyyət qeydi
  db.markAttendance(groupId, studentId, date, true, method === 'qr' ? 'qr' : 'teacher');

  return { ok: true, state: 'in', presence: rec, studentName: student.name };
}

// Qrupun bugünkü iştirak vəziyyətini sıfırla (səhv qeydləri təmizləmək üçün)
app.post('/api/attendance/reset', (req, res) => {
  const { groupId } = req.body;
  if (!groupId) return res.status(400).json({ success: false, message: 'Qrup tələb olunur' });

  const dbData = db.getDb();
  const ids = (dbData.students || []).filter(s => s.groupId === groupId).map(s => s.id);
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();

  (dbData.presence || []).forEach(p => {
    if (ids.indexOf(p.studentId) !== -1 && p.active) {
      p.active = false;
      p.outAt = now;
      p.cancelled = true;
    }
  });

  (dbData.attendance || []).forEach(a => {
    if (a.groupId === groupId && a.date === today) a.present = false;
  });

  db.saveDb(dbData);
  res.json({ success: true });
});

// Müəllim və ya QR: giriş/çıxış (eyni endpoint)
app.post('/api/attendance/toggle', (req, res) => {
  const { groupId, studentId, method } = req.body;
  if (!groupId || !studentId) {
    return res.status(400).json({ success: false, message: 'Qrup və şagird tələb olunur' });
  }

  const dbData = db.getDb();
  const result = toggleStudentPresence(dbData, groupId, studentId, method);

  if (!result.ok) {
    return res.status(result.status || 400).json({ success: false, code: result.code, message: result.message });
  }

  res.json({
    success: true,
    state: result.state,
    ignored: !!result.ignored,
    presence: result.presence,
    studentName: result.studentName,
    message: result.message || (result.state === 'in' ? 'Dərsə giriş qeyd olundu' : 'Dərsdən çıxış qeyd olundu')
  });
});

app.post('/api/attendance/qr-checkin', access.roles(['teacher']), (req, res) => {
  const { code, groupId: requestedGroupId } = req.body;
  if (!code || typeof code !== "string") {
    return res.status(400).json({ success: false, message: "QR kod boşdur" });
  }

  const parts = code.trim().split(':');
  if (parts.length !== 5 || parts[0] !== 'RPA') {
    return res.status(400).json({ success: false, message: "QR kod formatı yanlışdır (RPA:... gözlənilir)" });
  }

  const [, studentId, groupId, date, sig] = parts;
  if (sig !== getSelfCheckinSignature(studentId, groupId, date)) {
    return res.status(403).json({ success: false, message: "QR kodun imzası yanlışdır — kod saxtalaşdırılıb" });
  }

  const today = new Date().toISOString().slice(0, 10);
  if (date !== today) {
    return res.status(410).json({
      success: false,
      message: `QR kod ${date} tarixinə aiddir, bu gün ${today}-dir. Şagird yeni kod yaratmalıdır.`
    });
  }

  const dbData = db.getDb();
  const tokenStudent = (dbData.students || []).find(s => s.id === studentId);
  if (!tokenStudent) {
    return res.status(404).json({ success: false, message: "Şagird tapılmadı" });
  }

  // Müəllim öz panelində hansı qrupdadırsa, qeyd həmin qrupa yazılır.
  // Şagirdin QR-ı başqa qrupa aiddirsə, eyni şəxsi həmin qrupdakı qeydlə uyğunlaşdırırıq.
  let targetGroupId = groupId;
  let targetStudentId = studentId;

  if (requestedGroupId && requestedGroupId !== groupId) {
    const targetGroup = (dbData.groups || []).find(g => g.id === requestedGroupId);
    if (!targetGroup) {
      return res.status(404).json({ success: false, message: 'Qrup tapılmadı' });
    }

    const tokenKey = getPersonKey(tokenStudent);
    const samePerson = (dbData.students || []).find(s =>
      s.groupId === requestedGroupId && getPersonKey(s) === tokenKey
    );

    if (!samePerson) {
      return res.status(409).json({
        success: false,
        message: 'Şagird bu qrupda qeydiyyatda deyil — əvvəlcə qrupa əlavə edin.'
      });
    }

    targetGroupId = requestedGroupId;
    targetStudentId = samePerson.id;
  }

  const result = toggleStudentPresence(dbData, targetGroupId, targetStudentId, 'qr');
  if (!result.ok) {
    return res.status(result.status || 400).json({
      success: false,
      code: result.code,
      message: result.message
    });
  }

  res.json({
    success: true,
    state: result.state,
    ignored: !!result.ignored,
    presence: result.presence,
    record: result.presence,
    studentName: result.studentName,
    message: result.message || (result.state === 'in' ? 'Giriş qeyd olundu' : 'Çıxış qeyd olundu')
  });
});

// -------------------------------------------------------------
// 13. DƏRSİN BAŞLAMA / BİTMƏ VƏZİYYƏTİ
// -------------------------------------------------------------
app.post('/api/groups/:id/lesson/start', (req, res) => {
  const dbData = db.getDb();
  const group = (dbData.groups || []).find(g => g.id === req.params.id);
  if (!group) return res.status(404).json({ success: false, message: "Qrup tapılmadı" });

  if (group.lessonStartedAt && !group.lessonEndedAt) {
    return res.json({ success: true, alreadyRunning: true, group });
  }

  group.lessonStartedAt = new Date().toISOString();
  group.lessonEndedAt = null;
  group.lessonActive = true;
  db.saveDb(dbData);
  res.json({ success: true, group });
});

app.post('/api/groups/:id/lesson/end', (req, res) => {
  const dbData = db.getDb();
  const group = (dbData.groups || []).find(g => g.id === req.params.id);
  if (!group) return res.status(404).json({ success: false, message: "Qrup tapılmadı" });
  if (!group.lessonStartedAt) {
    return res.status(400).json({ success: false, message: "Dərs hələ başlamayıb" });
  }

  const startedAt = new Date(group.lessonStartedAt);
  const elapsedMinutes = (Date.now() - startedAt.getTime()) / 60000;
  if (elapsedMinutes < 5) {
    return res.status(400).json({
      success: false,
      message: `Dərsi bitirmək üçün ən azı 5 dəqiqə keçməlidir (keçib: ${Math.floor(elapsedMinutes)} dəq).`
    });
  }

  const date = startedAt.toISOString().slice(0, 10);
  const durationMin = Math.round(elapsedMinutes);

  // QAYDA: dərs 50 dəqiqədən uzun olubsa, online dərsə qoşulanlar avtomatik iştirak sayılır
  let autoMarkedOnline = 0;
  if (durationMin >= 50) {
    (dbData.attendance || []).forEach(r => {
      if (r.groupId === group.id && r.date === date && r.markedBy === 'online') {
        r.present = true;
        r.autoCounted = true;
        autoMarkedOnline++;
      }
    });
  }

  group.lessonEndedAt = new Date().toISOString();
  group.lessonActive = false;
  group.onlineClassActive = false;
  group.lessonDurationMin = durationMin;
  group.lessonDate = date;

  // Keçirilmiş dərslərin jurnalı — şagird gəlməsə də bu dərs balansdan çıxır
  if (!Array.isArray(group.lessonSessions)) group.lessonSessions = [];
  group.lessonSessions.push({
    id: `ls_${Date.now()}`,
    date,
    startedAt: group.lessonStartedAt,
    endedAt: group.lessonEndedAt,
    durationMin
  });

  group.lastLesson = {
    date,
    startedAt: group.lessonStartedAt,
    endedAt: group.lessonEndedAt,
    durationMin,
    isFullLesson: durationMin >= 50,
    autoMarkedOnline
  };
  db.saveDb(dbData);
  res.json({ success: true, group, durationMin, autoMarkedOnline });
});

// -------------------------------------------------------------
// 15. DƏRS HESABATI
// -------------------------------------------------------------
function buildLessonReportData(groupId, date) {
  const dbData = db.getDb();
  const group = (dbData.groups || []).find(g => g.id === groupId);
  if (!group) return null;

  const students = (dbData.students || []).filter(s => s.groupId === groupId);
  const records = (dbData.attendance || []).filter(a => a.groupId === groupId && a.date === date);
  const byStudent = {};
  records.forEach(r => { byStudent[r.studentId] = r; });

  const rows = students.map(s => {
    const rec = byStudent[s.id];
    return {
      studentId: s.id,
      name: s.name,
      present: !!(rec && rec.present),
      method: rec ? (rec.markedBy || 'teacher') : null,
      markedAt: rec ? rec.markedAt : null
    };
  });

  const startedOnDate = group.lessonStartedAt
    ? new Date(group.lessonStartedAt).toISOString().slice(0, 10) === date
    : false;

  const startedAt = startedOnDate ? group.lessonStartedAt : null;
  const endedAt = startedOnDate ? group.lessonEndedAt : null;
  const durationMin = (startedAt && endedAt)
    ? Math.round((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 60000)
    : null;

  return {
    group: { id: group.id, name: group.name, subject: group.subject },
    date,
    startedAt,
    endedAt,
    durationMin,
    isFullLesson: durationMin !== null && durationMin >= 50,
    onlineCount: rows.filter(r => r.method === 'online' || r.method === 'qr').length,
    present: rows.filter(r => r.present),
    absent: rows.filter(r => !r.present),
    rows
  };
}

app.get('/api/groups/:id/lesson/report', access.ownGroup(req => req.params.id), (req, res) => {
  const date = req.query.date || new Date().toISOString().slice(0, 10);
  const report = buildLessonReportData(req.params.id, date);
  if (!report) return res.status(404).json({ success: false, message: "Qrup tapılmadı" });
  res.json({ success: true, report });
});

// Qrupun canlı vəziyyəti: dərs aktivdir? hansı şagird başqa dərsdədir?
app.get('/api/groups/:id/lesson/state', access.ownGroup(req => req.params.id), (req, res) => {
  const dbData = db.getDb();
  const group = (dbData.groups || []).find(g => g.id === req.params.id);
  if (!group) return res.status(404).json({ success: false, message: 'Qrup tapılmadı' });

  const students = (dbData.students || []).filter(s => s.groupId === group.id);

  const todayStr = new Date().toISOString().slice(0, 10);
  const presenceToday = (dbData.presence || []).filter(p =>
    p.date === todayStr && isPresenceConsistent(dbData, p)
  );
  const presenceList = presenceToday.filter(p => isPresenceFresh(p));
  const attToday = (dbData.attendance || []).filter(a =>
    a.groupId === group.id && a.date === todayStr && a.present
  );

  res.json({
    success: true,
    lesson: {
      active: isLessonActiveNow(group),
      startedAt: group.lessonStartedAt || null,
      endedAt: group.lessonEndedAt || null,
      durationMin: group.lessonDurationMin || null,
      date: group.lessonStartedAt ? new Date(group.lessonStartedAt).toISOString().slice(0, 10) : null
    },
    students: students.map(s => {
      const siblingIds = getSiblingStudentIds(dbData, s.id);
      const p = presenceList.find(x => siblingIds.indexOf(x.studentId) !== -1);

      if (!p) {
        const hasPresenceToday = presenceToday.some(x => siblingIds.indexOf(x.studentId) !== -1);
        if (!hasPresenceToday) {
          const att = attToday.find(a => siblingIds.indexOf(a.studentId) !== -1);
          if (att) {
            return { id: s.id, present: true, inAt: att.markedAt || null, busy: null, legacy: true };
          }
        }
        return {
          id: s.id,
          present: false,
          inAt: null,
          busy: null,
          exited: presenceToday.some(x =>
            siblingIds.indexOf(x.studentId) !== -1 && !x.active && !x.cancelled
          )
        };
      }

      const t = (dbData.teachers || []).find(x => x.id === p.teacherId);
      const g = (dbData.groups || []).find(x => x.id === p.groupId);

      return {
        id: s.id,
        present: p.groupId === group.id,
        exited: p.groupId === group.id ? false : presenceToday.some(x =>
          siblingIds.indexOf(x.studentId) !== -1 && !x.active && !x.cancelled
        ),
        inAt: p.inAt,
        busy: p.groupId === group.id ? null : {
          groupId: p.groupId,
          groupName: g ? g.name : '',
          subject: (t && t.subject) || (g && g.subject) || 'Fənn',
          teacherName: t ? t.name : '',
          startedAt: p.inAt
        }
      };
    })
  });
});

// Şagird üçün son dərs hesabatı
app.get('/api/student/lesson-report/:studentId', (req, res) => {
  const dbData = db.getDb();
  const student = (dbData.students || []).find(s => s.id === req.params.studentId);
  if (!student) return res.status(404).json({ success: false, message: "Şagird tapılmadı" });

  const group = (dbData.groups || []).find(g => g.id === student.groupId);
  if (!group) return res.status(404).json({ success: false, message: "Qrup tapılmadı" });

  const date = (group.lessonStartedAt
    ? new Date(group.lessonStartedAt).toISOString().slice(0, 10)
    : new Date().toISOString().slice(0, 10));

  const report = buildLessonReportData(group.id, date);
  const me = report ? report.rows.find(r => r.studentId === student.id) : null;

  const history = (dbData.attendance || [])
    .filter(a => a.studentId === student.id)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 10);

  res.json({
    success: true,
    lesson: report ? {
      date: report.date,
      startedAt: report.startedAt,
      endedAt: report.endedAt,
      durationMin: report.durationMin,
      isFullLesson: report.isFullLesson,
      groupName: report.group.name,
      presentCount: report.present.length,
      absentCount: report.absent.length
    } : null,
    me,
    history
  });
});

// -------------------------------------------------------------
// 14. ŞAGİRD ÜZRƏ SƏRT MÜƏLLİM ANALİTİKASI
// -------------------------------------------------------------
function buildStrictStudentAnalysis({ student, group, teacher, submissions, assignments, attendance, payment, unreadMessages }) {
  const subs = (submissions || []).slice().sort((a, b) => new Date(b.submittedAt || 0) - new Date(a.submittedAt || 0));
  const asgs = assignments || [];
  const att = attendance || [];

  const finished = subs.length;
  const avg = finished ? Math.round(subs.reduce((a, s) => a + (Number(s.percentage) || 0), 0) / finished) : 0;
  const totalMinutes = subs.reduce((a, s) => a + (Number(s.durationMinutes) || 0), 0);
  const avgMinutes = finished ? Math.round(totalMinutes / finished) : 0;

  const presentLessons = att.filter(a => a.present).length;
  const attendanceRate = att.length ? Math.round((presentLessons / att.length) * 100) : null;

  const missingAssignments = Math.max(0, asgs.length - finished);
  const lastSubmission = finished ? new Date(subs[0].submittedAt || Date.now()) : null;
  const daysSinceLast = lastSubmission ? Math.floor((Date.now() - lastSubmission.getTime()) / 86400000) : null;

  const paymentStatus = payment ? payment.status : "unknown";
  const remainingLessons = payment ? payment.remainingLessons : 0;
  const debtAmount = payment ? payment.debtAmount : 0;

  // Qiymətləndirmə səviyyəsi
  let level = "kritik";
  let levelLabel = "Kritik vəziyyət";
  if (finished === 0) { level = "melumat_yoxdur"; levelLabel = "Məlumat yoxdur"; }
  else if (avg >= 85) { level = "yaxsi"; levelLabel = "Yaxşı səviyyə"; }
  else if (avg >= 70) { level = "orta"; levelLabel = "Orta səviyyə"; }
  else if (avg >= 50) { level = "zehif"; levelLabel = "Zəif səviyyə"; }

  // Sərt müəllim dili üçün faktlar
  const facts = [];
  const risks = [];
  const strengths = [];

  if (finished === 0) {
    facts.push(`Övladınız ${student.name} bu günə qədər heç bir sınaq təhvil verməyib.`);
    risks.push("Ümumiyyətlə ölçülə bilən nəticə yoxdur.");
  } else {
    facts.push(`Orta nəticə ${avg}%-dir (${finished} sınaq).`);
    facts.push(`Sınaqlara orta hesabla ${avgMinutes} dəqiqə sərf edib.`);
    if (avg >= 85) strengths.push(`Nəticə sabitdir: orta ${avg}%.`);
    if (avg < 50) risks.push(`Orta nəticə ${avg}% — bu, qəbuledilməz səviyyədir.`);
    if (avgMinutes > 0 && avgMinutes < 4 && avg >= 50) {
      risks.push(`Sınaqları həddindən artıq tez (orta ${avgMinutes} dəq) bitirir — tələskənlik xətaları ehtimallıdır.`);
    }
  }

  if (missingAssignments > 0) {
    risks.push(`${missingAssignments} tapşırıq təhvil verilməyib.`);
  }

  if (attendanceRate === null) {
    facts.push("Davamiyyət qeydə alınmayıb.");
  } else {
    facts.push(`Davamiyyət: ${att.length} qeyddən ${presentLessons}-i iştirak (${attendanceRate}%).`);
    if (attendanceRate < 60) risks.push(`Davamiyyət ${attendanceRate}% — dərslərin yarısından çoxu buraxılıb.`);
  }

  if (paymentStatus === "overdue") {
    risks.push(`Ödəniş gecikir: ${debtAmount} AZN / ${Math.abs(remainingLessons)} dərs borc.`);
  } else if (paymentStatus === "due_soon") {
    risks.push("Paketdə cəmi 1 dərs qalıb — ödəniş vaxtı keçirilməməlidir.");
  }

  if (daysSinceLast !== null && daysSinceLast > 10) {
    risks.push(`Son təhvil ${daysSinceLast} gün əvvəl olub — uzun fasilə var.`);
  }

  if (unreadMessages > 0) {
    facts.push(`${unreadMessages} oxunmamış müəllim mesajı var.`);
  }

  let recommendation = "";
  if (level === "kritik" || level === "melumat_yoxdur") {
    recommendation = "Bu şagirdlə ayrıca görüş təyin edin. Valideynlə danışın, ev tapşırıqlarına nəzarət tələb olunur. Növbəti dərsə qədər ən azı 2 sınaq təhvil verməlidir.";
  } else if (level === "zehif") {
    recommendation = "Həftədə ən azı 2 əlavə sınaq və davamiyyətin tam bərpası tələb olunur. Zəif mövzular üzrə fərdi tapşırıq verin.";
  } else if (level === "orta") {
    recommendation = "Nəticə orta səviyyədədir. Səhvlərin izahına fokuslanın, həftədə 1 əlavə sınaq kifayətdir.";
  } else {
    recommendation = "Yaxşı nəticədir. Temp saxlanılmalı, mürəkkəb tapşırıqlarla yüklənməlidir.";
  }

  if (risks.length === 0) risks.push("Ciddi risk aşkarlanmayıb.");

  return {
    student: { id: student.id, name: student.name, groupName: group ? group.name : "", teacherName: teacher ? teacher.name : "" },
    metrics: {
      avgPercentage: avg,
      finishedTests: finished,
      totalAssignments: asgs.length,
      missingAssignments,
      totalMinutes,
      avgMinutes,
      attendanceRate,
      presentLessons,
      attendanceRecords: att.length,
      paymentStatus,
      remainingLessons,
      debtAmount,
      daysSinceLast,
      unreadMessages
    },
    verdict: { level, label: levelLabel },
    facts,
    strengths,
    risks,
    recommendation
  };
}

app.get('/api/teacher/students/:id/analysis', (req, res) => {
  const dbData = db.getDb();
  const student = (dbData.students || []).find(s => s.id === req.params.id);
  if (!student) return res.status(404).json({ success: false, message: "Şagird tapılmadı" });

  const teacher = (dbData.teachers || []).find(t => t.id === student.teacherId);
  const group = (dbData.groups || []).find(g => g.id === student.groupId);

  const submissions = (dbData.submissions || []).filter(s => s.studentId === student.id);
  const assignments = (dbData.assignments || []).filter(a => !a.groupId || a.groupId === student.groupId);
  const attendance = (dbData.attendance || []).filter(a => a.studentId === student.id);
  const payment = db.getStudentPaymentStatus(student.id, student.groupId);
  const unreadMessages = (dbData.messages || []).filter(m => m.studentId === student.id && m.sender !== 'teacher' && !m.readAt).length;

  const analysis = buildStrictStudentAnalysis({
    student, group, teacher, submissions, assignments, attendance, payment, unreadMessages
  });

  // Dərs qiymətləndirmələri (hazırlıq / davranış)
  const evaluations = (dbData.lessonEvaluations || [])
    .filter(e => e.studentId === student.id)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 10);

  if (evaluations.length > 0) {
    const readinessAvg = Math.round(evaluations.reduce((a, e) => a + (Number(e.readiness) || 0), 0) / evaluations.length * 10) / 10;
    const behaviorAvg = Math.round(evaluations.reduce((a, e) => a + (Number(e.behavior) || 0), 0) / evaluations.length * 10) / 10;

    analysis.evaluations = evaluations;
    analysis.metrics.readinessAvg = readinessAvg;
    analysis.metrics.behaviorAvg = behaviorAvg;

    analysis.facts.push(`Dərs hazırlığı orta balı: ${readinessAvg}/10, davranış: ${behaviorAvg}/10 (${evaluations.length} dərs).`);

    if (readinessAvg < 6) analysis.risks.push('Dərsə hazırlıq səviyyəsi aşağıdır — ev tapşırıqlarına nəzarət lazımdır.');
    if (behaviorAvg < 6) analysis.risks.push('Davranış balı aşağıdır — dərs intizamı pozulur.');

    const lastEval = evaluations[0];
    if (lastEval && lastEval.note) {
      analysis.facts.push(`Son dərs qeydi: "${lastEval.note}"`);
    }
  }

  res.json({ success: true, analysis });
});

// -------------------------------------------------------------
// 16. SAĞLAMLIQ YOXLAMASI VƏ API 404 (HTML yerinə JSON)
// -------------------------------------------------------------
// -------------------------------------------------------------
// 17. VALİDEYN PORTALI — BÜTÜN MÜƏLLİMLƏR ÜZRƏ AGGREQASİYA
// -------------------------------------------------------------
const WORLD_PRACTICES = {
  retrieval: {
    title: 'Aktiv xatırlama (retrieval practice)',
    text: 'Mövzunu oxuduqdan sonra kitaba baxmadan 5 sual cavablandırın. Passiv oxumaqdan 2-3 dəfə effektivdir.'
  },
  spaced: {
    title: 'Aralıqlı təkrar (spaced repetition)',
    text: 'Yeni mövzunu 1-ci, 3-cü, 7-ci və 21-ci gün qısa təkrar edin — unutma əyrisini sındırır.'
  },
  interleave: {
    title: 'Qarışıq məşq (interleaving)',
    text: 'Bir gündə tək mövzu yox, 2-3 mövzudan qarışıq suallar həll edin — real imtahanda məhz belə olur.'
  },
  errorlog: {
    title: 'Səhv dəftəri',
    text: 'Hər səhvin səbəbini bir sətirdə yazın (diqqətsizlik / bilik boşluğu / vaxt). Həftədə bir dəfə nəzərdən keçirin.'
  },
  pastpaper: {
    title: 'Real imtahan formatı',
    text: 'Həftədə 1 dəfə DİM formatında, taymerlə tam sınaq həll edin.'
  },
  pomodoro: {
    title: 'Pomodoro 25/5',
    text: '25 dəqiqə fokus + 5 dəqiqə fasilə; 4 dövrədən sonra 20 dəqiqə uzun fasilə.'
  },
  feynman: {
    title: 'Feynman üsulu',
    text: 'Mövzunu valideynə sadə dildə izah etsin. İzah edə bilmirsə, həmin hissəni bilmir.'
  },
  sleep: {
    title: 'Yuxu və gündəlik rejim',
    text: 'Gündə 8 saat yuxu və dərsə eyni saatda başlamaq yaddaşı 20-30% gücləndirir.'
  }
};

function buildParentSubjectAnalysis({ studentName, subject, avg, tests, attRate, debtAmount, remainingLessons, daysSinceLast }) {
  const facts = [];
  const risks = [];
  const actions = [];
  const practiceKeys = [];

  if (tests === 0) {
    facts.push(`${studentName} ${subject} fənni üzrə hələ bir dəfə də sınaq təhvil verməyib.`);
    risks.push('Ölçülə bilən nəticə yoxdur — hazırlıq səviyyəsi bilinmir.');
    actions.push('Növbəti 3 gün ərzində diaqnostik sınaq keçirin və nəticəni müəllimlə müzakirə edin.');
    practiceKeys.push('retrieval', 'errorlog');
  } else {
    facts.push(`${subject} üzrə orta nəticə ${avg}%-dir (${tests} sınaq).`);
    if (avg >= 85) {
      facts.push('Nəticə sabit və yüksəkdir.');
    } else if (avg >= 70) {
      facts.push('Nəticə yaxşıdır, lakin sabitlik üçün iş tələb olunur.');
      practiceKeys.push('errorlog', 'pastpaper');
    } else if (avg >= 50) {
      risks.push(`Orta nəticə ${avg}% — qənaətbəxş deyil, əsas bilik boşluqları var.`);
      actions.push('Həftədə 2 əlavə sınaq + səhvlərin müəllimlə izahı.');
      practiceKeys.push('retrieval', 'spaced', 'errorlog');
    } else {
      risks.push(`Orta nəticə ${avg}% — kritik səviyyə. Bu vəziyyətdə davam etmək faydasızdır, əsaslı təkrar lazımdır.`);
      actions.push('Fənn üzrə əsas mövzular sıfırdan təkrarlanmalı, həftədə 3 qısa sessiya təyin edilməlidir.');
      actions.push('Valideyn hər sessiyadan sonra 5 dəqiqə nəticəni yoxlamalıdır.');
      practiceKeys.push('feynman', 'retrieval', 'spaced');
    }
  }

  if (attRate === null) {
    facts.push('Davamiyyət qeydə alınmayıb.');
  } else {
    facts.push(`Davamiyyət: ${attRate}% (${subject} dərsləri).`);
    if (attRate < 70) {
      risks.push(`Davamiyyət ${attRate}% — dərslərin ${100 - attRate}%-i buraxılıb.`);
      actions.push('Dərsə buraxılma hallarını dayandırın; hər buraxılmış dərs 2 ev tapşırığı ilə kompensasiya olunsun.');
    }
  }

  if (debtAmount && debtAmount > 0) {
    risks.push(`Ödəniş üzrə borc: ${debtAmount} AZN.`);
    actions.push('Ödənişi növbəti dərsə qədər tamamlayın — dərslərin fasiləsizliyi nəticəyə birbaşa təsir edir.');
  } else if (remainingLessons !== null && remainingLessons <= 1) {
    risks.push('Paketdə cəmi 1 dərs qalıb.');
    actions.push('Növbəti paketin ödənişini əvvəlcədən planlaşdırın ki, dərslər kəsilməsin.');
  }

  if (daysSinceLast !== null && daysSinceLast > 14) {
    risks.push(`Son sınaqdan ${daysSinceLast} gün keçib — uzun fasilə bilik itkisinə səbəb olur.`);
    actions.push('Ən gec bu həftə sonuna qədər yeni sınaq təhvil verilməlidir.');
  }

  practiceKeys.push('sleep');

  const uniquePractices = [];
  const seen = {};
  practiceKeys.forEach(k => {
    if (!seen[k] && WORLD_PRACTICES[k]) {
      seen[k] = true;
      uniquePractices.push(WORLD_PRACTICES[k]);
    }
  });

  let level = 'kritik';
  let label = 'Kritik';
  if (tests === 0) { level = 'melumat_yoxdur'; label = 'Məlumat yoxdur'; }
  else if (avg >= 85) { level = 'yaxsi'; label = 'Güclü'; }
  else if (avg >= 70) { level = 'orta'; label = 'Yaxşı'; }
  else if (avg >= 50) { level = 'zehif'; label = 'Zəif'; }

  return { subject, level, label, facts, risks, actions, practices: uniquePractices };
}

function buildParentOverallAnalysis({ studentName, subjects, attendanceRate, totalDebt, totalRemaining, totalPaid }) {
  const facts = [];
  const risks = [];
  const actions = [];

  const withTests = subjects.filter(s => s.stats.tests > 0);
  const avgAll = withTests.length
    ? Math.round(withTests.reduce((a, s) => a + s.stats.avgPercentage, 0) / withTests.length)
    : 0;

  const sorted = withTests.slice().sort((a, b) => a.stats.avgPercentage - b.stats.avgPercentage);
  const weakest = sorted[0] || null;
  const strongest = sorted[sorted.length - 1] || null;

  facts.push(`${studentName} ${subjects.length} fənn/müəllim üzrə hazırlaşır.`);
  facts.push(`Bütün fənlər üzrə orta nəticə ${avgAll}%-dir (${withTests.reduce((a, s) => a + s.stats.tests, 0)} sınaq).`);

  if (sorted.length > 2) {
    const weakThree = sorted.slice(0, 3).map(s => `${s.subject} (${s.stats.avgPercentage}%)`).join(', ');
    facts.push(`Ən zəif üç fənn: ${weakThree}.`);
  }

  const criticalCount = withTests.filter(s => s.stats.avgPercentage < 50).length;
  if (criticalCount > 0) {
    risks.push(`${criticalCount} fənn üzrə nəticə 50%-dən aşağıdır.`);
  }

  if (weakest && strongest && sorted.length > 1) {
    const gap = strongest.stats.avgPercentage - weakest.stats.avgPercentage;
    facts.push(`Ən güclü fənn: ${strongest.subject} (${strongest.stats.avgPercentage}%), ən zəif: ${weakest.subject} (${weakest.stats.avgPercentage}%).`);
    if (gap >= 25) {
      risks.push(`Fənlər arasında ${gap} bal fərq var — hazırlıq balanssızdır.`);
      actions.push(`${weakest.subject} fənninə həftədə ən azı 2 əlavə sessiya ayrılmalıdır.`);
    }
  }

  if (weakest && weakest.stats.avgPercentage < 50) {
    risks.push(`${weakest.subject} üzrə nəticə ${weakest.stats.avgPercentage}% — bu fənn ümumi nəticəni aşağı çəkir.`);
  }

  if (attendanceRate !== null && attendanceRate < 70) {
    risks.push(`Ümumi davamiyyət ${attendanceRate}% — intizam problemi var.`);
    actions.push('Dərs cədvəlini evdə görünən yerə asın və hər dərsə çıxışı yoxlayın.');
  }

  if (totalDebt > 0) {
    risks.push(`Ümumi ödəniş borcu: ${totalDebt} AZN.`);
    actions.push('Borc ödənilməsə dərslər dayana bilər — 1 həftəlik ödəniş planı tərtib edin.');
  }

  if (avgAll > 0 && avgAll < 60) {
    actions.push('Həftəlik plan: 3 gün əsas fənn, 2 gün zəif fənn, 1 gün tam sınaq, 1 gün istirahət.');
    actions.push('Valideyn həftədə bir dəfə bütün müəllimlərlə 5 dəqiqəlik yazışma aparmalıdır.');
  } else if (avgAll >= 60) {
    actions.push('Temp saxlanmalıdır: həftədə bir tam sınaq və səhvlərin təhlili kifayətdir.');
  }

  if (risks.length === 0) risks.push('Ciddi risk aşkarlanmayıb.');

  let label = 'Kritik';
  if (avgAll >= 85) label = 'Güclü';
  else if (avgAll >= 70) label = 'Yaxşı';
  else if (avgAll >= 50) label = 'Zəif';

  return {
    avgAll,
    label,
    facts,
    risks,
    actions,
    strongest: strongest ? { subject: strongest.subject, avg: strongest.stats.avgPercentage } : null,
    weakest: weakest ? { subject: weakest.subject, avg: weakest.stats.avgPercentage } : null,
    totalPaid,
    totalDebt,
    totalRemaining,
    attendanceRate
  };
}

app.get('/api/parent/portal/:code', (req, res) => {
  const code = req.params.code;
  const dbData = db.getDb();

  const seed = (dbData.students || []).find(s =>
    s.studentCode === code || s.id === code || s.username === code
  );
  if (!seed) {
    return res.status(404).json({ success: false, message: "Şagird tapılmadı" });
  }

  // Eyni şagirdin bütün müəllim qeydləri (nikneym və ya kod üzrə)
  const records = (dbData.students || []).filter(s => {
    if (s.id === seed.id) return true;
    if (seed.username && s.username && s.username.toLowerCase() === seed.username.toLowerCase()) return true;
    if (seed.studentCode && s.studentCode && s.studentCode === seed.studentCode) return true;
    return false;
  });

  const primary = records[0];
  const now = Date.now();
  const subjects = [];
  let totalPaid = 0;
  let totalDebt = 0;
  let totalRemaining = 0;
  let totalPaidLessons = 0;
  let attendedAll = 0;
  let attRecordsAll = 0;

  const allPayments = [];

  records.forEach(rec => {
    const teacher = (dbData.teachers || []).find(t => t.id === rec.teacherId);
    const group = (dbData.groups || []).find(g => g.id === rec.groupId);
    const pay = db.getStudentPaymentStatus(rec.id, rec.groupId);

    const rawSubs = (dbData.submissions || []).filter(s => s.studentId === rec.id);
    const groupAssignments = (dbData.assignments || []).filter(a => !rec.groupId || a.groupId === rec.groupId || a.groupId === '');

    const subs = rawSubs.map(s => {
      const asg = groupAssignments.find(a => a.id === s.assignmentId) || {};
      return {
        id: s.id,
        assignmentId: s.assignmentId,
        title: asg.title || 'Sınaq',
        topic: asg.topic || '',
        score: s.score || 0,
        maxScore: s.maxScore || 0,
        percentage: Math.round(s.percentage || 0),
        durationMinutes: s.durationMinutes || 0,
        submittedAt: s.submittedAt,
        aiFeedback: s.aiFeedback || '',
        parentExplanation: (s.detailedAnalytics && s.detailedAnalytics.parentExplanation) || ''
      };
    }).sort((a, b) => new Date(b.submittedAt || 0) - new Date(a.submittedAt || 0));

    const att = (dbData.attendance || []).filter(a => a.studentId === rec.id);
    const present = att.filter(a => a.present).length;
    const attRate = att.length ? Math.round((present / att.length) * 100) : null;

    const tests = subs.length;
    const avg = tests ? Math.round(subs.reduce((a, s) => a + s.percentage, 0) / tests) : 0;
    const last = subs[0] || null;
    const daysSinceLast = last && last.submittedAt
      ? Math.floor((now - new Date(last.submittedAt).getTime()) / 86400000)
      : null;

    const subjectName = (teacher && teacher.subject) || (group && group.subject) || 'Fənn';

    const analysis = buildParentSubjectAnalysis({
      studentName: rec.name,
      subject: subjectName,
      avg,
      tests,
      attRate,
      debtAmount: pay ? pay.debtAmount : 0,
      remainingLessons: pay ? pay.remainingLessons : null,
      daysSinceLast
    });

    totalPaid += pay ? pay.totalAmountPaid || 0 : 0;
    totalDebt += pay ? pay.debtAmount || 0 : 0;
    totalRemaining += pay ? pay.remainingLessons || 0 : 0;
    totalPaidLessons += pay ? pay.totalPaidLessons || 0 : 0;
    attendedAll += present;
    attRecordsAll += att.length;

    const recPayments = (dbData.payments || []).filter(p => p.studentId === rec.id);
    recPayments.forEach(p => allPayments.push({ ...p, subject: subjectName }));

    const activePresence = getActivePresence(dbData, rec.id);
    const currentForThisSubject = activePresence && activePresence.groupId === rec.groupId ? activePresence : null;

    const evaluations = (dbData.lessonEvaluations || [])
      .filter(e => e.studentId === rec.id)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)))
      .slice(0, 10);

    subjects.push({
      studentRecordId: rec.id,
      teacherId: rec.teacherId,
      teacher: teacher ? { id: teacher.id, name: teacher.name, phone: teacher.phone || '', subject: teacher.subject || '' } : null,
      subject: subjectName,
      group: group ? { id: group.id, name: group.name, feeType: group.feeType, feeAmount: group.feeAmount, lessonCount: group.lessonCount, schedule: group.schedule } : null,
      paymentStatus: pay,
      stats: { tests, avgPercentage: avg, lastPercentage: last ? last.percentage : null, lastAt: last ? last.submittedAt : null, daysSinceLast },
      attendance: { records: att.length, present, rate: attRate },
      submissions: subs.slice(0, 10),
      evaluations,
      currentLesson: currentForThisSubject,
      analysis
    });
  });

  subjects.sort((a, b) => a.stats.avgPercentage - b.stats.avgPercentage);

  const activeLessonNow = subjects.map(s => s.currentLesson).find(Boolean) || null;

  const attendanceRate = attRecordsAll ? Math.round((attendedAll / attRecordsAll) * 100) : null;
  const overall = buildParentOverallAnalysis({
    studentName: primary.name,
    subjects,
    attendanceRate,
    totalDebt,
    totalRemaining,
    totalPaid
  });

  const mergedPayments = allPayments.sort((a, b) =>
    new Date(b.date || b.createdAt) - new Date(a.date || a.createdAt)
  );

  res.json({
    success: true,
    rankInfo: computeStudentRank(dbData, primary.id),
    student: {
      id: primary.id,
      name: primary.name,
      username: primary.username,
      studentCode: primary.studentCode,
      parentName: primary.parentName,
      parentPhone: primary.parentPhone,
      targetScore: primary.targetScore,
      notes: primary.notes
    },
    subjects,
    overall,
    payments: mergedPayments,
    currentLesson: activeLessonNow,
    totals: { totalPaid, totalDebt, totalRemaining, totalPaidLessons, attendedLessons: attendedAll, attendanceRate }
  });
});

// -------------------------------------------------------------
// 18. MÜƏLLİM PROFİLİ — GENİŞ BIOQRAFİYA, KİTABLAR, VİDEOLAR
// -------------------------------------------------------------
function sanitizeProfileText(value, max) {
  return String(value == null ? '' : value).slice(0, max).trim();
}

app.get('/api/teachers/:id/public-profile', (req, res) => {
  const dbData = db.getDb();
  const teacher = (dbData.teachers || []).find(t => t.id === req.params.id);
  if (!teacher) return res.status(404).json({ success: false, message: 'Müəllim tapılmadı' });
  if (teacher.visibility && teacher.visibility.public === false) {
    return res.status(404).json({ success: false, message: 'Bu profil gizlidir.' });
  }

  const vis = teacher.visibility || {};
  const show = (key) => vis[key] !== false;

  const groups = (dbData.groups || [])
    .filter(g => g.teacherId === teacher.id && g.isPublic)
    .map(g => {
      const count = (dbData.students || []).filter(s => s.groupId === g.id).length;
      const max = Number(g.maxStudents) || 8;
      const showSeats = g.showSeats !== false && show('seats');
      const showPrice = g.showPrice !== false && show('price');
      const showMap = show('map');

      return {
        id: g.id,
        name: g.name,
        subject: teacher.subject || g.subject || 'Fənn',
        schedule: g.schedule || '',
        area: showMap ? (g.area || '') : '',
        routes: showMap ? (g.routes || '') : '',
        feeType: g.feeType || 'monthly',
        feeAmount: showPrice ? (Number(g.feeAmount) || 0) : null,
        priceHidden: !showPrice,
        showSeats,
        studentCount: showSeats ? count : null,
        maxStudents: showSeats ? max : null,
        freeSeats: showSeats ? Math.max(0, max - count) : null
      };
    });


  res.json({
    success: true,
    teacher: {
      id: teacher.id,
      name: teacher.name,
      fullName: teacher.fullName || teacher.name,
      subject: teacher.subject,
      email: (vis.email === true) ? (teacher.email || '') : '',
      phone: (teacher.showPhone === true && vis.phone !== false) ? (teacher.phone || '') : '',
      showPhone: teacher.showPhone === true && vis.phone !== false,
      bio: show('bio') ? (teacher.bio || '') : '',
      education: show('education') ? (teacher.education || '') : '',
      workplaces: teacher.workplaces || '',
      certificates: teacher.certificates || '',
      experienceYears: teacher.experienceYears || '',
      achievements: teacher.achievements || '',
      books: teacher.books || '',
      youtubeLinks: teacher.youtubeLinks || '',
      methods: teacher.methods || '',
      languages: teacher.languages || '',
      telegram: show('social') ? (teacher.telegram || '') : '',
      instagram: show('social') ? (teacher.instagram || '') : '',
      website: show('social') ? (teacher.website || '') : '',
      photoUrl: teacher.photoUrl || '',
      address: show('address') ? (teacher.address || '') : '',
      lat: show('address') && teacher.lat !== undefined && teacher.lat !== null ? Number(teacher.lat) : null,
      lng: show('address') && teacher.lng !== undefined && teacher.lng !== null ? Number(teacher.lng) : null,
      createdAt: teacher.createdAt || null
    },
    groups
  });
});

app.post('/api/teachers/profile', (req, res) => {
  const { teacherId } = req.body;
  if (!teacherId) return res.status(400).json({ success: false, message: 'teacherId tələb olunur' });

  const dbData = db.getDb();
  const teacher = (dbData.teachers || []).find(t => t.id === teacherId || t.username === teacherId);
  if (!teacher) return res.status(404).json({ success: false, message: 'Müəllim tapılmadı' });

  teacher.fullName = sanitizeProfileText(req.body.fullName, 200);
  teacher.bio = sanitizeProfileText(req.body.bio, 4000);
  teacher.education = sanitizeProfileText(req.body.education, 1500);
  teacher.workplaces = sanitizeProfileText(req.body.workplaces, 2000);
  teacher.certificates = sanitizeProfileText(req.body.certificates, 2000);
  teacher.achievements = sanitizeProfileText(req.body.achievements, 2000);
  teacher.books = sanitizeProfileText(req.body.books, 2000);
  teacher.youtubeLinks = sanitizeProfileText(req.body.youtubeLinks, 2000);
  teacher.methods = sanitizeProfileText(req.body.methods, 1500);
  teacher.languages = sanitizeProfileText(req.body.languages, 200);
  teacher.telegram = sanitizeProfileText(req.body.telegram, 200);
  teacher.instagram = sanitizeProfileText(req.body.instagram, 200);
  teacher.website = sanitizeProfileText(req.body.website, 300);
  teacher.photoUrl = sanitizeProfileText(req.body.photoUrl, 500);
  teacher.phone = sanitizeProfileText(req.body.phone, 30);
  teacher.showPhone = !!req.body.showPhone;
  teacher.experienceYears = sanitizeProfileText(req.body.experienceYears, 10);
  teacher.address = sanitizeProfileText(req.body.address, 300);
  teacher.lat = req.body.lat !== undefined && req.body.lat !== '' ? Number(req.body.lat) : null;
  teacher.lng = req.body.lng !== undefined && req.body.lng !== '' ? Number(req.body.lng) : null;
  teacher.profileUpdatedAt = new Date().toISOString();

  const v = req.body.visibility || {};
  teacher.visibility = {
    public: v.public !== false,
    phone: !!v.phone,
    email: !!v.email,
    address: !!v.address,
    bio: v.bio !== false,
    education: v.education !== false,
    social: v.social !== false,
    price: v.price !== false,
    map: v.map !== false,
    seats: v.seats !== false
  };

  db.saveDb(dbData);

  const safe = { ...teacher };
  delete safe.password;

  res.json({ success: true, teacher: safe });
});

// Müəllim şəklini yaddaşdan (fayldan) yüklə
app.post('/api/teachers/photo', upload.single('photo'), (req, res) => {
  const auth = verifyAuth(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  const teacherId = auth && auth.role === 'teacher' ? auth.id : req.body.teacherId;
  if (!req.file) return res.status(400).json({ success: false, message: 'Şəkil yüklənmədi' });

  const dbData = db.getDb();
  const teacher = (dbData.teachers || []).find(t => t.id === teacherId || t.username === teacherId);
  if (!teacher) return res.status(404).json({ success: false, message: 'Müəllim tapılmadı' });

  const url = `/uploads/${req.file.filename}`;
  teacher.photoUrl = url;
  db.saveDb(dbData);

  res.json({ success: true, photoUrl: url });
});

// -------------------------------------------------------------
// 19. REKLAM BANNERLƏRİ (admin idarə edir, auditoriya üzrə göstərilir)
// -------------------------------------------------------------
app.get('/api/ads', (req, res) => {
  const audience = String(req.query.audience || '').trim();
  const placement = String(req.query.placement || '').trim();
  const dbData = db.getDb();

  const ads = (dbData.ads || [])
    .filter(a => a.active !== false)
    .filter(a => !audience || a.audience === 'all' || a.audience === audience)
    .filter(a => !placement || !a.placement || a.placement === 'all' || a.placement === placement)
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
    .slice(0, 5);

  res.json({ success: true, ads });
});

app.get('/api/admin/ads', (req, res) => {
  const dbData = db.getDb();
  res.json({ success: true, ads: dbData.ads || [] });
});

app.post('/api/admin/ads', (req, res) => {
  const { title, text, mediaUrl, linkUrl, audience, placement } = req.body;
  if (!title || !String(title).trim()) {
    return res.status(400).json({ success: false, message: 'Reklam başlığı tələb olunur' });
  }

  const dbData = db.getDb();
  if (!dbData.ads) dbData.ads = [];

  const ad = {
    id: `ad_${Date.now()}`,
    title: String(title).trim().slice(0, 120),
    text: String(text || '').trim().slice(0, 300),
    mediaUrl: String(mediaUrl || '').trim().slice(0, 500),
    linkUrl: String(linkUrl || '').trim().slice(0, 500),
    audience: ['all', 'parent', 'teacher', 'student'].includes(audience) ? audience : 'all',
    placement: ['all', 'search', 'profile', 'teacher', 'student'].includes(placement) ? placement : 'all',
    active: true,
    createdAt: new Date().toISOString()
  };

  dbData.ads.unshift(ad);
  db.saveDb(dbData);
  res.json({ success: true, ad });
});

app.post('/api/admin/ads/:id/toggle', (req, res) => {
  const dbData = db.getDb();
  const ad = (dbData.ads || []).find(a => a.id === req.params.id);
  if (!ad) return res.status(404).json({ success: false, message: 'Reklam tapılmadı' });

  ad.active = !(ad.active !== false);
  db.saveDb(dbData);
  res.json({ success: true, ad });
});

app.delete('/api/admin/ads/:id', (req, res) => {
  const dbData = db.getDb();
  dbData.ads = (dbData.ads || []).filter(a => a.id !== req.params.id);
  db.saveDb(dbData);
  res.json({ success: true });
});

// İctimai müəllim profili səhifəsi
app.get('/teacher-profile', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'teacher-profile.html'));
});

// -------------------------------------------------------------
// 20. MÜƏLLİM MALİYYƏSİ: XƏRCLƏR, KASSA, HESABAT
// -------------------------------------------------------------
app.post('/api/teacher/expenses', (req, res) => {
  const { teacherId, amount, category, note, date, type } = req.body;
  if (!teacherId || !(Number(amount) > 0)) {
    return res.status(400).json({ success: false, message: 'Müəllim və məbləğ tələb olunur' });
  }

  const value = round2(Number(amount));
  const payMethod = ['cash', 'platform', 'external'].includes(req.body.payMethod) ? req.body.payMethod : 'cash';

  const dbData = db.getDb();
  const teacher = (dbData.teachers || []).find(t => t.id === teacherId);
  if (!teacher) return res.status(404).json({ success: false, message: 'Müəllim tapılmadı' });

  if (payMethod === 'platform') {
    if ((Number(teacher.walletBalance) || 0) < value) {
      return res.status(400).json({ success: false, message: 'Platform balansında kifayət qədər pul yoxdur.' });
    }
    teacher.walletBalance = round2((teacher.walletBalance || 0) - value);
    addLedger(dbData, teacher.id, -value, 'expense', `Xərc: ${category || 'Digər'}`);
  }

  if (!dbData.expenses) dbData.expenses = [];

  const expense = {
    id: `exp_${Date.now()}`,
    teacherId,
    amount: value,
    category: String(category || 'Digər').slice(0, 80),
    note: String(note || '').slice(0, 300),
    date: date || new Date().toISOString().slice(0, 10),
    type: type === 'withdrawal' ? 'withdrawal' : 'expense',
    payMethod,
    createdAt: new Date().toISOString()
  };

  dbData.expenses.unshift(expense);
  db.saveDb(dbData);
  res.json({ success: true, expense });
});

app.get('/api/teacher/expenses', (req, res) => {
  const teacherId = req.query.teacherId;
  if (!teacherId) return res.json({ success: true, expenses: [] });

  const dbData = db.getDb();
  const expenses = (dbData.expenses || [])
    .filter(e => e.teacherId === teacherId)
    .sort((a, b) => new Date(b.date || b.createdAt) - new Date(a.date || a.createdAt));

  res.json({ success: true, expenses });
});

app.delete('/api/teacher/expenses/:id', (req, res) => {
  const dbData = db.getDb();
  const expense = (dbData.expenses || []).find(e => e.id === req.params.id);

  if (expense && expense.payMethod === 'platform') {
    const teacher = (dbData.teachers || []).find(t => t.id === expense.teacherId);
    if (teacher) {
      teacher.walletBalance = round2((teacher.walletBalance || 0) + (Number(expense.amount) || 0));
      addLedger(dbData, teacher.id, Number(expense.amount) || 0, 'expense_refund', 'Xərc ləğvi (balansa qaytarıldı)');
    }
  }

  dbData.expenses = (dbData.expenses || []).filter(e => e.id !== req.params.id);
  db.saveDb(dbData);
  res.json({ success: true });
});

app.get('/api/teacher/finance', (req, res) => {
  const teacherId = req.query.teacherId;
  if (!teacherId) return res.status(400).json({ success: false, message: 'teacherId tələb olunur' });

  const dbData = db.getDb();
  const sum = (arr) => arr.reduce((acc, x) => acc + (Number(x.amount) || 0), 0);

  const courseGroupIds = new Set((dbData.groups || []).filter(g => g.courseId).map(g => g.id));
  const payments = (dbData.payments || []).filter(p => p.teacherId === teacherId && !courseGroupIds.has(p.groupId));
  const expenses = (dbData.expenses || []).filter(e => e.teacherId === teacherId);
  const payouts = (dbData.payouts || []).filter(p => p.teacherId === teacherId);
  const commissions = (dbData.walletLedger || []).filter(l => l.teacherId === teacherId && l.type === 'commission');
  const ledger = (dbData.walletLedger || []).filter(l => l.teacherId === teacherId);

  // Kassa = balans (kart yükləmələri + komissiyalar − abunə − çıxarışlar)
  const positives = ledger.filter(l => Number(l.amount) > 0);
  const negatives = ledger.filter(l => Number(l.amount) < 0);
  const coursePayouts = ((db.getSettings() || {}).coursePayouts || []).filter(p => p.teacherId === teacherId);
  const coursePayoutTotal = round2(coursePayouts.reduce((a, p) => a + (Number(p.amount) || 0), 0));
  const income = round2(positives.reduce((a, l) => a + (Number(l.amount) || 0), 0) + coursePayoutTotal);
  const spent = round2(Math.abs(negatives.reduce((a, l) => a + (Number(l.amount) || 0), 0)));
  const walletBalanceVal = Number((dbData.teachers || []).find(t => t.id === teacherId)?.walletBalance);
  const cash = round2(Number.isFinite(walletBalanceVal) ? walletBalanceVal : (income - spent - coursePayoutTotal));

  const month = new Date().toISOString().slice(0, 7);
  const monthIncome = round2(positives
    .filter(l => String(l.createdAt || l.date).slice(0, 7) === month)
    .reduce((a, l) => a + (Number(l.amount) || 0), 0)
    + coursePayouts.filter(p => String(p.createdAt || '').slice(0, 7) === month)
      .reduce((a, p) => a + (Number(p.amount) || 0), 0));
  const monthExpense = round2(Math.abs(negatives
    .filter(l => String(l.createdAt || l.date).slice(0, 7) === month)
    .reduce((a, l) => a + (Number(l.amount) || 0), 0)));

  const courseGroupIdsForFinance = new Set((dbData.groups || []).filter(g => g.courseId).map(g => g.id));
  const students = (dbData.students || []).filter(s => s.teacherId === teacherId && !courseGroupIdsForFinance.has(s.groupId));
  const statuses = students.map(s => db.getStudentPaymentStatus(s.id, s.groupId)).filter(Boolean);

  const totalDebt = statuses.reduce((acc, s) => acc + (Number(s.debtAmount) || 0), 0);
  const advanceAmount = statuses
    .filter(s => s.status === 'advance')
    .reduce((acc, s) => acc + (Number(s.advancePaidLessons) || 0) * (Number(s.perLessonPrice) || 0), 0);
  const dueSoonCount = statuses.filter(s => s.status === 'due_soon').length;

  const studentName = (id) => {
    const s = students.find(x => x.id === id);
    return s ? s.name : '';
  };

  const ops = [
    ...ledger.map(l => ({
      type: Number(l.amount) >= 0 ? 'income' : 'expense',
      date: l.createdAt || l.date,
      amount: Math.abs(Number(l.amount) || 0),
      note: (l.extra && l.extra.note) || l.type
    })),
    ...coursePayouts.map(p => ({
      type: 'income',
      date: p.createdAt || p.date,
      amount: Number(p.amount) || 0,
      note: `Kurs ödənişi: ${p.courseName || 'Kurs'}${p.note ? ' · ' + p.note : ''}`
    }))
  ]
    .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))
    .slice(0, 20);

  const cashIncome = round2(payments
    .filter(p => (p.method || 'cash') !== 'card')
    .reduce((a, p) => a + (Number(p.amount) || 0), 0) + coursePayoutTotal);
  const cashSpent = round2(expenses
    .filter(e => (e.payMethod || 'cash') === 'cash')
    .reduce((a, e) => a + (Number(e.amount) || 0), 0));
  const cashBalance = round2(cashIncome - cashSpent);

  // Şəbəkədən qazanılan faiz (aşağı müəllimlərin abunə ödənişlərindən)
  const allTeachers = dbData.teachers || [];
  const subPaidOf = (id) => (dbData.walletLedger || [])
    .filter(l => l.teacherId === id && l.type === 'monthly_charge' && Number(l.amount) < 0)
    .reduce((a, l) => a + Math.abs(Number(l.amount) || 0), 0);

  const calcCommission = (id, depth = 0) => {
    if (depth > 8) return 0;
    const t = allTeachers.find(x => x.id === id);
    if (!t) return 0;

    const rate = (Number(t.commissionRate) || 0) / 100;
    if (rate <= 0) return 0;

    const kids = allTeachers.filter(x => x.referredBy === id);
    const base = kids.reduce((a, c) => a + subPaidOf(c.id) + calcCommission(c.id, depth + 1), 0);

    return round2(base * rate);
  };

  const myRate = (Number(allTeachers.find(t => t.id === teacherId)?.commissionRate) || 0) / 100;
  const availableCommission = computeTeacherCommission(dbData, teacherId);
  const networkOps = allTeachers
    .filter(x => x.referredBy === teacherId)
    .map(c => ({
      date: new Date().toISOString(),
      amount: round2((subPaidOf(c.id) + calcCommission(c.id, 1)) * myRate),
      note: `${c.name} — aşağıdan gələn abunə ödənişindən`
    }))
    .filter(x => x.amount > 0.001);

  res.json({
    success: true,
    finance: {
      income,
      spent,
      cash,
      monthIncome,
      monthExpense,
      monthBalance: monthIncome - monthExpense,
      totalDebt,
      advanceAmount,
      dueSoonCount,
      studentCount: students.length,
      cashBalance,
      cashIncome,
      cashSpent,
      networkIncome: availableCommission,
      networkOps: availableCommission > 0.01 ? networkOps : [],
      courseIncome: coursePayoutTotal,
      operations: ops
    }
  });
});

// Şagird məlumatlarını redaktə et (müəllim)
app.post('/api/students/:id/update', (req, res) => {
  const { name, groupId, username, password, parentName, parentPhone, targetScore, feeAmount, notes } = req.body;
  const dbData = db.getDb();
  const student = (dbData.students || []).find(s => s.id === req.params.id);
  if (!student) return res.status(404).json({ success: false, message: 'Şagird tapılmadı' });

  if (name !== undefined && String(name).trim()) student.name = String(name).trim();
  if (groupId !== undefined) student.groupId = groupId;
  if (username !== undefined && String(username).trim()) student.username = String(username).trim().toLowerCase();
  if (password !== undefined && String(password).trim()) student.password = String(password).trim();
  if (parentName !== undefined) student.parentName = String(parentName).trim();
  if (parentPhone !== undefined) student.parentPhone = String(parentPhone).trim();
  if (targetScore !== undefined) student.targetScore = Number(targetScore) || 600;
  if (feeAmount !== undefined) student.feeAmount = Number(feeAmount) > 0 ? Number(feeAmount) : null;
  if (notes !== undefined) student.notes = String(notes).slice(0, 500);

  student.updatedAt = new Date().toISOString();
  db.saveDb(dbData);

  res.json({ success: true, student });
});

// Qrup məlumatlarını redaktə et (müəllim)
app.post('/api/groups/:id/update', (req, res) => {
  const { name, feeAmount, maxStudents, paymentMode, paymentDueDay, area, routes, feeType, lessonCount, perLessonPrice } = req.body;
  const dbData = db.getDb();
  const group = (dbData.groups || []).find(g => g.id === req.params.id);
  if (!group) return res.status(404).json({ success: false, message: 'Qrup tapılmadı' });

  const count = (dbData.students || []).filter(s => s.groupId === group.id).length;

  if (name !== undefined && String(name).trim()) group.name = String(name).trim();
  if (feeAmount !== undefined) group.feeAmount = Number(feeAmount) || 0;
  if (feeType !== undefined) group.feeType = feeType === 'per_lesson' ? 'per_lesson' : 'monthly';
  if (lessonCount !== undefined) group.lessonCount = Number(lessonCount) || null;
  if (perLessonPrice !== undefined) group.perLessonPrice = Number(perLessonPrice) || null;

  if (maxStudents !== undefined) {
    const max = Math.min(50, Math.max(1, Number(maxStudents) || 8));
    if (max < count) {
      return res.status(400).json({
        success: false,
        message: `Qrupda artıq ${count} şagird var — tutum ${count}-dən az ola bilməz.`
      });
    }
    group.maxStudents = max;
  }

  if (paymentMode !== undefined) group.paymentMode = paymentMode === 'postpaid' ? 'postpaid' : 'advance';
  if (paymentDueDay !== undefined) group.paymentDueDay = Math.min(28, Math.max(1, Number(paymentDueDay) || 5));
  if (area !== undefined) group.area = String(area).trim();
  if (routes !== undefined) group.routes = String(routes).trim();
  if (req.body.lat !== undefined) group.lat = req.body.lat === '' || req.body.lat === null ? null : Number(req.body.lat);
  if (req.body.lng !== undefined) group.lng = req.body.lng === '' || req.body.lng === null ? null : Number(req.body.lng);
  if (req.body.courseId !== undefined) group.courseId = req.body.courseId || null;

  db.saveDb(dbData);
  res.json({ success: true, group });
});

// Admin: müəllimi redaktə et
app.post('/api/admin/teachers/:id/update', (req, res) => {
  const { name, subject, phone, email, username, password, subscriptionFee, status, trialDays } = req.body;
  const dbData = db.getDb();
  const teacher = (dbData.teachers || []).find(t => t.id === req.params.id);
  if (!teacher) return res.status(404).json({ success: false, message: 'Müəllim tapılmadı' });

  if (name !== undefined && String(name).trim()) teacher.name = String(name).trim();
  if (subject !== undefined && String(subject).trim()) teacher.subject = String(subject).trim();
  if (phone !== undefined) teacher.phone = String(phone).trim();
  if (email !== undefined) teacher.email = String(email).trim();
  if (username !== undefined && String(username).trim()) teacher.username = String(username).trim().toLowerCase();
  if (password !== undefined && String(password).trim()) {
    if (!isStrongPassword(password)) {
      return res.status(400).json({ success: false, message: passwordPolicyMessage() });
    }
    teacher.password = String(password).trim();
  }
  if (subscriptionFee !== undefined) teacher.subscriptionFee = Number(subscriptionFee) || 0;
  if (status !== undefined) {
    teacher.status = status;
    teacher.active = status !== 'inactive';
  }
  if (trialDays !== undefined) {
    teacher.trialDays = Number(trialDays) || 0;
    teacher.trialExpiresAt = new Date(Date.now() + 86400000 * teacher.trialDays).toISOString();
  }

  if (req.body.walletBalance !== undefined) teacher.walletBalance = round2(Number(req.body.walletBalance) || 0);
  if (req.body.paidUntil !== undefined) {
    teacher.subscriptionPaidUntil = req.body.paidUntil ? new Date(req.body.paidUntil).toISOString() : null;
  }

  db.saveDb(dbData);
  res.json({ success: true, teacher });
});

// Admin: müəllimi və ona aid bütün məlumatları sil
app.delete('/api/admin/teachers/:id', (req, res) => {
  const dbData = db.getDb();
  const teacher = (dbData.teachers || []).find(t => t.id === req.params.id);
  if (!teacher) return res.status(404).json({ success: false, message: 'Müəllim tapılmadı' });

  const groupIds = new Set((dbData.groups || []).filter(g => g.teacherId === teacher.id).map(g => g.id));
  const studentIds = new Set((dbData.students || [])
    .filter(s => s.teacherId === teacher.id || groupIds.has(s.groupId))
    .map(s => s.id));

  dbData.groups = (dbData.groups || []).filter(g => !groupIds.has(g.id));
  dbData.students = (dbData.students || []).filter(s => !studentIds.has(s.id));
  dbData.assignments = (dbData.assignments || []).filter(a => a.teacherId !== teacher.id);
  dbData.submissions = (dbData.submissions || []).filter(s => !studentIds.has(s.studentId));
  dbData.attendance = (dbData.attendance || []).filter(a => !studentIds.has(a.studentId) && !groupIds.has(a.groupId));
  dbData.payments = (dbData.payments || []).filter(p => p.teacherId !== teacher.id && !studentIds.has(p.studentId));
  dbData.messages = (dbData.messages || []).filter(m => m.teacherId !== teacher.id);
  dbData.leads = (dbData.leads || []).filter(l => l.teacherId !== teacher.id);
  dbData.expenses = (dbData.expenses || []).filter(e => e.teacherId !== teacher.id);
  dbData.teachers = (dbData.teachers || []).filter(t => t.id !== teacher.id);

  db.saveDb(dbData);
  res.json({ success: true });
});

// -------------------------------------------------------------
// 21. DƏRS QİYMƏTLƏNDİRMƏSİ (hazırlıq, davranış, qeyd)
// -------------------------------------------------------------
app.post('/api/lesson-evaluations', access.ownStudent(req => (req.body || {}).studentId), (req, res) => {
  const { studentId, groupId, date, readiness, behavior, note } = req.body;
  if (!studentId) return res.status(400).json({ success: false, message: 'Şagird tələb olunur' });

  const dbData = db.getDb();
  const student = (dbData.students || []).find(s => s.id === studentId);
  if (!student) return res.status(404).json({ success: false, message: 'Şagird tapılmadı' });

  if (!dbData.lessonEvaluations) dbData.lessonEvaluations = [];

  const d = date || new Date().toISOString().slice(0, 10);
  const gid = groupId || student.groupId;
  const clamp = (v) => Math.min(10, Math.max(1, Number(v) || 5));

  const existing = dbData.lessonEvaluations.find(e =>
    e.studentId === studentId && e.date === d && e.groupId === gid
  );

  const record = existing || {
    id: `le_${Date.now()}`,
    studentId,
    groupId: gid,
    teacherId: student.teacherId,
    date: d,
    createdAt: new Date().toISOString()
  };

  record.readiness = clamp(readiness);
  record.behavior = clamp(behavior);
  record.note = String(note || '').slice(0, 500);
  record.updatedAt = new Date().toISOString();

  if (!existing) dbData.lessonEvaluations.unshift(record);

  db.saveDb(dbData);
  res.json({ success: true, evaluation: record });
});

app.get('/api/lesson-evaluations/:studentId', access.studentRecord(req => req.params.studentId), (req, res) => {
  const dbData = db.getDb();
  const siblingIds = getSiblingStudentIds(dbData, req.params.studentId);

  const evaluations = (dbData.lessonEvaluations || [])
    .filter(e => siblingIds.indexOf(e.studentId) !== -1)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 30);

  const readinessAvg = evaluations.length
    ? Math.round(evaluations.reduce((a, e) => a + (Number(e.readiness) || 0), 0) / evaluations.length * 10) / 10
    : null;
  const behaviorAvg = evaluations.length
    ? Math.round(evaluations.reduce((a, e) => a + (Number(e.behavior) || 0), 0) / evaluations.length * 10) / 10
    : null;

  res.json({ success: true, evaluations, readinessAvg, behaviorAvg });
});

app.get('/api/teacher/unread-messages', (req, res) => {
  const { teacherId } = req.query;
  if (!teacherId) return res.json({ success: true, count: 0, messages: [] });

  const dbData = db.getDb();
  const messages = (dbData.messages || [])
    .filter(m => m.teacherId === teacherId && m.sender !== 'teacher' && !m.readAt)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 30)
    .map(m => {
      const student = (dbData.students || []).find(s => s.id === m.studentId);
      return {
        id: m.id,
        studentId: m.studentId,
        studentName: student ? student.name : '',
        groupId: student ? student.groupId : m.groupId,
        sender: m.sender,
        senderName: m.senderName,
        channel: m.channel || 'student',
        text: m.text,
        createdAt: m.createdAt
      };
    });

  res.json({ success: true, count: messages.length, messages });
});

app.get('/api/student/unread-messages', (req, res) => {
  const id = req.query.studentId;
  if (!id) return res.json({ success: true, count: 0 });

  const dbData = db.getDb();
  const ids = getSiblingStudentIds(dbData, id);

  const count = (dbData.messages || []).filter(m =>
    ids.indexOf(m.studentId) !== -1 &&
    (m.channel || 'student') === 'student' &&
    m.sender !== 'student' &&
    !m.readAt
  ).length;

  res.json({ success: true, count });
});

// -------------------------------------------------------------
// 22. MÜƏLLİM ABUNƏ ÖDƏNİŞİ (EPOINT) VƏ İLLİK SIFIRLAMA
// -------------------------------------------------------------
function getBaseUrl(req) {
  return `${req.protocol}://${req.get('host')}`;
}

async function createEpointPayment(req, { amount, orderId, description }) {
  const settings = db.getSettings() || {};
  const url = settings.epointApiUrl || 'https://epoint.az/api/1/request';
  const baseUrl = getBaseUrl(req);

  const payload = {
    public_key: settings.epointPublicKey || '',
    amount: Number(amount).toFixed(2),
    currency: settings.epointCurrency || 'AZN',
    language: 'az',
    order_id: orderId,
    description,
    success_redirect_url: `${baseUrl}/payment-success`,
    error_redirect_url: `${baseUrl}/payment-error`,
    callback_url: `${baseUrl}/api/epoint/callback`
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch (e) { data = { raw: text }; }

  return { ok: response.ok, data };
}

app.post('/api/teacher/subscription/pay', async (req, res) => {
  const { teacherId, months } = req.body;
  const teacher = (db.getDb().teachers || []).find(t => t.id === teacherId);
  if (!teacher) return res.status(404).json({ success: false, message: 'Müəllim tapılmadı' });

  const monthCount = Math.min(12, Math.max(1, Number(months) || 1));
  const monthlyFee = Number(teacher.subscriptionFee) || 25;
  const amount = monthlyFee * monthCount;

  const settings = db.getSettings() || {};
  if (!settings.epointEnabled || !settings.epointPublicKey) {
    return res.status(400).json({
      success: false,
      code: 'EPOINT_NOT_CONFIGURED',
      message: 'Epoint ödənişi hələ konfiqurasiya edilməyib. Admin paneldən parametrləri daxil edin.'
    });
  }

  const dbData = db.getDb();
  if (!dbData.subscriptionTransactions) dbData.subscriptionTransactions = [];

  const txn = {
    id: `sub_${Date.now()}`,
    teacherId: teacher.id,
    teacherName: teacher.name,
    months: monthCount,
    amount,
    status: 'pending',
    createdAt: new Date().toISOString()
  };
  dbData.subscriptionTransactions.unshift(txn);
  db.saveDb(dbData);

  try {
    const result = await createEpointPayment(req, {
      amount,
      orderId: txn.id,
      description: `${teacher.name} — ${monthCount} aylıq abunə`
    });

    const redirectUrl = result.data && (result.data.redirect_url || result.data.redirectUrl || result.data.url);
    if (!redirectUrl) {
      return res.status(502).json({
        success: false,
        message: 'Epoint cavabı gözlənilməzdir. Parametrləri yoxlayın.',
        detail: result.data
      });
    }

    txn.status = 'redirected';
    db.saveDb(dbData);
    res.json({ success: true, redirectUrl, transactionId: txn.id });
  } catch (e) {
    res.status(502).json({ success: false, message: 'Epoint ilə əlaqə alınmadı: ' + e.message });
  }
});

app.post('/api/epoint/callback', (req, res) => {
  const body = req.body || {};
  const orderId = body.order_id || body.orderId || body.order;
  const status = String(body.status || body.payment_status || '').toLowerCase();

  const dbData = db.getDb();
  const txn = (dbData.subscriptionTransactions || []).find(t => t.id === orderId);
  if (!txn) return res.json({ success: false, message: 'Tranzaksiya tapılmadı' });

  const isPaid = ['success', 'paid', 'completed', '1'].includes(status);

  if (isPaid) {
    txn.status = 'paid';
    txn.paidAt = new Date().toISOString();

    const teacher = (dbData.teachers || []).find(t => t.id === txn.teacherId);

    if (txn.type === 'course_subscription') {
      const list = getCourseList();
      const course = list.find(c => c.id === txn.courseId);
      if (course) {
        const baseTs = Math.max(
          new Date(course.subscriptionPaidUntil || 0).getTime(),
          new Date(course.trialExpiresAt || 0).getTime(),
          Date.now()
        );
        course.subscriptionPaidUntil = new Date(baseTs + (Number(txn.months) || 1) * 30 * 86400000).toISOString();
        saveCourseList(list);
      }
    } else if (teacher) {
      if (txn.type === 'topup') {
        // Yalnız kassaya balans artırma
        teacher.walletBalance = round2((teacher.walletBalance || 0) + (Number(txn.amount) || 0));
        addLedger(dbData, teacher.id, Number(txn.amount) || 0, 'topup', 'Epoint ilə balans artırma');
      } else {
        const base = teacher.subscriptionPaidUntil ? new Date(teacher.subscriptionPaidUntil) : new Date();
        base.setMonth(base.getMonth() + (Number(txn.months) || 1));
        teacher.subscriptionPaidUntil = base.toISOString();
        teacher.status = 'active';

        // Ödənişi balansa yaz və yuxarı səviyyələrə komissiya paylaşdır
        teacher.walletBalance = round2((teacher.walletBalance || 0) + (Number(txn.amount) || 0));
        addLedger(dbData, teacher.id, Number(txn.amount) || 0, 'payment', `${txn.months} aylıq Epoint ödənişi`);
        cascadeCommission(dbData, teacher.id, Number(txn.amount) || 0);
      }
    }
  } else {
    txn.status = 'failed';
    txn.callback = body;
  }

  db.saveDb(dbData);
  res.json({ success: true });
});

app.get('/api/admin/transactions', (req, res) => {
  const dbData = db.getDb();
  res.json({ success: true, transactions: dbData.subscriptionTransactions || [] });
});

// İllik sıfırlama — kod 8989, borc yoxdursa
app.post('/api/teacher/reset-year', (req, res) => {
  const { teacherId, code } = req.body;
  if (String(code || '') !== '8989') {
    return res.status(403).json({ success: false, message: 'Sıfırlama kodu yanlışdır.' });
  }

  const dbData = db.getDb();
  const teacher = (dbData.teachers || []).find(t => t.id === teacherId);
  if (!teacher) return res.status(404).json({ success: false, message: 'Müəllim tapılmadı' });

  const myStudents = (dbData.students || []).filter(s => s.teacherId === teacher.id);
  let totalDebt = 0;
  myStudents.forEach(s => {
    const pay = db.getStudentPaymentStatus(s.id, s.groupId);
    if (pay) totalDebt += Number(pay.debtAmount) || 0;
  });

  if (totalDebt > 0) {
    return res.status(409).json({
      success: false,
      code: 'STUDENT_DEBT',
      message: `Şagirdlərin ümumi borcu ${totalDebt} AZN-dir. Sıfırlamaq üçün əvvəlcə borcları bağlayın.`,
      debt: totalDebt
    });
  }

  const now = Date.now();
  const paidUntil = teacher.subscriptionPaidUntil ? new Date(teacher.subscriptionPaidUntil).getTime() : 0;
  const trialUntil = teacher.trialExpiresAt ? new Date(teacher.trialExpiresAt).getTime() : 0;

  if (Math.max(paidUntil, trialUntil) < now && teacher.status !== 'active') {
    return res.status(409).json({
      success: false,
      code: 'PLATFORM_DEBT',
      message: 'Platformaya abunə ödənişi yoxdur/bitib. Sıfırlamaq üçün əvvəlcə abunəni yeniləyin.'
    });
  }

  const myGroups = (dbData.groups || []).filter(g => g.teacherId === teacher.id);
  const groupIds = new Set(myGroups.map(g => g.id));
  const studentIds = new Set(myStudents.map(s => s.id));

  const payments = (dbData.payments || []).filter(p => p.teacherId === teacher.id || studentIds.has(p.studentId));
  const expenses = (dbData.expenses || []).filter(e => e.teacherId === teacher.id);
  const income = payments.reduce((a, p) => a + (Number(p.amount) || 0), 0);
  const spent = expenses.reduce((a, e) => a + (Number(e.amount) || 0), 0);
  const lessons = myGroups.reduce((a, g) => a + ((g.lessonSessions || []).length), 0);
  const attendance = (dbData.attendance || []).filter(a => groupIds.has(a.groupId) || studentIds.has(a.studentId));
  const evaluations = (dbData.lessonEvaluations || []).filter(e => studentIds.has(e.studentId));

  const report = {
    id: `rep_${Date.now()}`,
    teacherId: teacher.id,
    teacherName: teacher.name,
    year: new Date().getFullYear(),
    createdAt: new Date().toISOString(),
    stats: {
      groups: myGroups.length,
      students: myStudents.length,
      income,
      expenses: spent,
      net: income - spent,
      lessons,
      presentCount: attendance.filter(a => a.present).length,
      evaluations: evaluations.length
    }
  };

  if (!dbData.annualReports) dbData.annualReports = [];
  dbData.annualReports.unshift(report);

  dbData.groups = (dbData.groups || []).filter(g => !groupIds.has(g.id));
  dbData.students = (dbData.students || []).filter(s => !studentIds.has(s.id));
  dbData.assignments = (dbData.assignments || []).filter(a => a.teacherId !== teacher.id);
  dbData.submissions = (dbData.submissions || []).filter(s => !studentIds.has(s.studentId));
  dbData.attendance = (dbData.attendance || []).filter(a => !groupIds.has(a.groupId) && !studentIds.has(a.studentId));
  dbData.payments = (dbData.payments || []).filter(p => p.teacherId !== teacher.id && !studentIds.has(p.studentId));
  dbData.messages = (dbData.messages || []).filter(m => m.teacherId !== teacher.id);
  dbData.presence = (dbData.presence || []).filter(p => !studentIds.has(p.studentId));
  dbData.lessonEvaluations = (dbData.lessonEvaluations || []).filter(e => !studentIds.has(e.studentId));
  dbData.expenses = (dbData.expenses || []).filter(e => e.teacherId !== teacher.id);
  dbData.leads = (dbData.leads || []).filter(l => l.teacherId !== teacher.id);

  // Yeni tədris ili: abunə dövrü sıfırlanır, ilk şagirdlə yenidən başlayır
  teacher.billingStartAt = null;
  teacher.subscriptionPaidUntil = null;
  teacher.lastChargeMonth = null;
  teacher.chargeDay = null;
  teacher.billingPaused = true;

  db.saveDb(dbData);
  res.json({ success: true, report });
});

// 1 aydan köhnə tapşırıqları və şəkillərini sil
function cleanupOldAssignments() {
  try {
    const dbData = db.getDb();
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const isOld = (v) => v && new Date(v).getTime() < cutoff;

    const oldAssignments = (dbData.assignments || []).filter(a => isOld(a.createdAt));
    if (oldAssignments.length === 0) return;

    const oldIds = new Set(oldAssignments.map(a => a.id));
    const oldSubs = (dbData.submissions || []).filter(s => oldIds.has(s.assignmentId));

    oldSubs.forEach(sub => {
      (sub.handwritingImages || []).forEach(img => {
        if (!img) return;
        const fileName = path.basename(String(img));
        const full = path.join(UPLOADS_DIR, fileName);
        try { if (fs.existsSync(full)) fs.unlinkSync(full); } catch (e) { /* sus */ }
      });
    });

    dbData.assignments = (dbData.assignments || []).filter(a => !oldIds.has(a.id));
    dbData.submissions = (dbData.submissions || []).filter(s => !oldIds.has(s.assignmentId));
    db.saveDb(dbData);
  } catch (e) {
    console.warn('Köhnə tapşırıqlar təmizlənmədi:', e.message);
  }
}

cleanupOldAssignments();
setInterval(cleanupOldAssignments, 24 * 60 * 60 * 1000);

// Online dərs iştirakı (link + heartbeat)
app.post('/api/attendance/online/join', (req, res) => {
  const { groupId, studentId } = req.body;
  if (!groupId || !studentId) return res.status(400).json({ success: false, message: 'Qrup və şagird tələb olunur' });

  const dbData = db.getDb();
  const student = (dbData.students || []).find(s => s.id === studentId);
  const group = (dbData.groups || []).find(g => g.id === groupId);
  if (!student || !group || student.groupId !== group.id) return res.status(404).json({ success: false, message: 'Şagird/qrup tapılmadı' });

  if (!dbData.presence) dbData.presence = [];
  const now = new Date().toISOString();
  const date = now.slice(0, 10);
  const siblingIds = getSiblingStudentIds(dbData, studentId);
  const active = dbData.presence.find(p => siblingIds.indexOf(p.studentId) !== -1 && p.active && p.date === date);

  if (active && active.groupId !== groupId) {
    return res.status(409).json({
      success: false,
      message: 'Şagird hazırda başqa dərsdədir. Əvvəlcə oradan çıxmalıdır.'
    });
  }

  if (active) {
    active.lastSeenAt = now;
    active.method = 'online';
    db.saveDb(dbData);
    return res.json({ success: true, state: 'in', presence: active });
  }

  const rec = {
    id: `pr_${Date.now()}`,
    studentId,
    teacherId: group.teacherId,
    groupId,
    date,
    inAt: now,
    lastSeenAt: now,
    outAt: null,
    active: true,
    method: 'online'
  };
  dbData.presence.unshift(rec);
  db.saveDb(dbData);

  res.json({ success: true, state: 'in', presence: rec });
});

app.post('/api/attendance/online/heartbeat', (req, res) => {
  const { groupId, studentId } = req.body;
  const dbData = db.getDb();
  const now = new Date().toISOString();
  const rec = (dbData.presence || []).find(p =>
    p.studentId === studentId && p.groupId === groupId && p.active
  );
  if (rec) {
    rec.lastSeenAt = now;
    db.saveDb(dbData);
  }
  res.json({ success: true });
});

app.post('/api/attendance/online/leave', (req, res) => {
  const { groupId, studentId } = req.body;
  const dbData = db.getDb();
  const now = new Date().toISOString();
  let closed = 0;

  (dbData.presence || []).forEach(p => {
    if (p.studentId === studentId && p.groupId === groupId && p.active) {
      p.active = false;
      p.outAt = now;
      closed++;
    }
  });

  if (closed) db.saveDb(dbData);
  res.json({ success: true });
});

// Müəllim: qrupdakı hamını online qeyd et
app.post('/api/attendance/online/all', (req, res) => {
  const { groupId } = req.body;
  const dbData = db.getDb();
  const group = (dbData.groups || []).find(g => g.id === groupId);
  if (!group) return res.status(404).json({ success: false, message: 'Qrup tapılmadı' });

  if (!dbData.presence) dbData.presence = [];
  const now = new Date().toISOString();
  const date = now.slice(0, 10);
  const students = (dbData.students || []).filter(s => s.groupId === groupId);
  let added = 0;

  students.forEach(s => {
    const siblingIds = getSiblingStudentIds(dbData, s.id);
    const active = dbData.presence.find(p => siblingIds.indexOf(p.studentId) !== -1 && p.active && p.date === date);
    if (active) return;

    dbData.presence.unshift({
      id: `pr_${Date.now()}_${s.id}`,
      studentId: s.id,
      teacherId: group.teacherId,
      groupId,
      date,
      inAt: now,
      lastSeenAt: now,
      outAt: null,
      active: true,
      method: 'online'
    });
    added++;
  });

  db.saveDb(dbData);
  res.json({ success: true, added });
});

// Online iştirakda 2.5 dəqiqə siqnal gəlməzsə avtomatik çıxış
setInterval(() => {
  try {
    const dbData = db.getDb();
    const cutoff = Date.now() - 5 * 60 * 1000;
    let changed = 0;

    (dbData.presence || []).forEach(p => {
      if (p.active && p.method === 'online') {
        const last = new Date(p.lastSeenAt || p.inAt || 0).getTime();
        if (last < cutoff) {
          p.active = false;
          p.outAt = new Date().toISOString();
          changed++;
        }
      }
    });

    if (changed) db.saveDb(dbData);
  } catch (e) { /* sus */ }
}, 60000);

app.post('/api/admin/cleanup', (req, res) => {
  const { action } = req.body;
  const dbData = db.getDb();

  if (action === 'empty_groups') {
    const counts = {};
    (dbData.students || []).forEach(s => { counts[s.groupId] = (counts[s.groupId] || 0) + 1; });

    const removable = (dbData.groups || []).filter(g => !counts[g.id]);
    const ids = new Set(removable.map(g => g.id));

    dbData.groups = (dbData.groups || []).filter(g => !ids.has(g.id));
    dbData.attendance = (dbData.attendance || []).filter(a => !ids.has(a.groupId));
    db.saveDb(dbData);

    return res.json({ success: true, removed: removable.length, groups: removable.map(g => g.name) });
  }

  if (action === 'unused_teachers') {
    const groupCounts = {};
    (dbData.groups || []).forEach(g => { groupCounts[g.teacherId] = (groupCounts[g.teacherId] || 0) + 1; });
    const studentCounts = {};
    (dbData.students || []).forEach(s => { studentCounts[s.teacherId] = (studentCounts[s.teacherId] || 0) + 1; });

    const removable = (dbData.teachers || []).filter(t => !groupCounts[t.id] && !studentCounts[t.id]);
    const ids = new Set(removable.map(t => t.id));

    dbData.teachers = (dbData.teachers || []).filter(t => !ids.has(t.id));
    db.saveDb(dbData);

    return res.json({ success: true, removed: removable.length, teachers: removable.map(t => t.name) });
  }

  res.status(400).json({ success: false, message: 'Naməlum əməliyyat' });
});

// Borclu şagirdlərin siyahısı (xatırlatma üçün)
app.get('/api/teacher/debtors', (req, res) => {
  const { teacherId } = req.query;
  const dbData = db.getDb();
  const students = (dbData.students || []).filter(s => s.teacherId === teacherId);
  const debtors = [];

  students.forEach(s => {
    const pay = db.getStudentPaymentStatus(s.id, s.groupId);
    if (pay && pay.debtAmount > 0) {
      const group = (dbData.groups || []).find(g => g.id === s.groupId);
      debtors.push({
        studentId: s.id,
        name: s.name,
        parentName: s.parentName || 'Valideyn',
        groupId: s.groupId,
        groupName: group ? group.name : '',
        debtAmount: pay.debtAmount
      });
    }
  });

  res.json({ success: true, debtors });
});

// -------------------------------------------------------------
// 23. REFERAL ŞƏBƏKƏSİ (müəllim → müəllim)
// -------------------------------------------------------------
function computeActiveMonths(dbData, teacherId) {
  return (dbData.subscriptionTransactions || [])
    .filter(t => t.teacherId === teacherId && t.status === 'paid')
    .reduce((a, t) => a + (Number(t.months) || 1), 0);
}

// Admin: müəllimlərin abunə/borc icmalı
app.get('/api/admin/teachers-billing', (req, res) => {
  const dbData = db.getDb();
  const warningDays = Number((db.getSettings() || {}).subscriptionWarningDays) || 7;
  const now = Date.now();

  const teachers = (dbData.teachers || []).map(t => {
    const fee = Number(t.subscriptionFee) || 25;
    const balance = round2(Number(t.walletBalance) || 0);
    const trialTs = t.trialExpiresAt ? new Date(t.trialExpiresAt).getTime() : 0;
    const paidTs = t.subscriptionPaidUntil ? new Date(t.subscriptionPaidUntil).getTime() : 0;
    const activeUntil = Math.max(trialTs || 0, paidTs || 0);
    const hasStudents = (dbData.students || []).some(s => s.teacherId === t.id);
    const activeNow = activeUntil > now;
    const daysLeft = activeUntil > 0 ? Math.ceil((activeUntil - now) / 86400000) : null;

    let debt = 0;
    if (hasStudents) {
      if (balance < 0) debt = Math.abs(balance);
      else if (!activeNow) debt = fee;
    }

    // Abunə üçün ödənilmiş artıq aylar (cari ay çıxılmaqla)
    const monthsAhead = paidTs > now ? Math.ceil((paidTs - now) / (30 * 86400000)) : 0;
    const overpaid = hasStudents && debt <= 0.01 ? round2(Math.max(0, (monthsAhead - 1) * fee)) : 0;

    // Nəğd kassa: şagirddən nağd gəlir − nağd xərclər (platformaya aid deyil)
    const cashIncome = round2((dbData.payments || [])
      .filter(p => p.teacherId === t.id && (p.method || 'cash') !== 'card')
      .reduce((a, p) => a + (Number(p.amount) || 0), 0));
    const cashSpent = round2((dbData.expenses || [])
      .filter(e => e.teacherId === t.id && (e.payMethod || 'cash') === 'cash')
      .reduce((a, e) => a + (Number(e.amount) || 0), 0));
    const cashBalance = round2(cashIncome - cashSpent);

    const paidNow = paidTs > now;
    const trialNow = trialTs > now;

    let state = 'paid';
    if (!hasStudents) state = 'no_students';
    else if (debt > 0.01) state = 'debt';
    else if (overpaid > 0.01) state = 'prepaid';
    else if (balance > 0.01) state = 'credit';
    else if (paidNow) state = 'paid';
    else if (trialNow || (daysLeft !== null && daysLeft > 0)) state = 'trial';
    else state = 'expired';

    return {
      id: t.id,
      fee,
      balance,
      hasStudents,
      debt,
      overpaid,
      cashBalance,
      daysLeft,
      activeUntil: activeUntil ? new Date(activeUntil).toISOString() : null,
      trialExpiresAt: t.trialExpiresAt || null,
      subscriptionPaidUntil: t.subscriptionPaidUntil || null,
      state
    };
  });

  res.json({ success: true, warningDays, teachers });
});

// -------------------------------------------------------------
// VİRTUAL BİZNES KARTI (dövriyyə / kassa)
// -------------------------------------------------------------
app.get('/api/admin/business-card', (req, res) => {
  const dbData = db.getDb();
  const settings = db.getSettings() || {};
  const card = settings.businessCard || {};

  const sum = (arr) => round2(arr.reduce((a, x) => a + (Number(x.amount) || 0), 0));

  const topups = (dbData.walletLedger || []).filter(l => l.type === 'topup');
  const epointSubs = (dbData.subscriptionTransactions || []).filter(t => (t.status === 'paid' || t.paid === true) && t.type !== 'topup');
  const payouts = dbData.payouts || [];
  const expenses = dbData.platformExpenses || [];

  const inflow = round2(sum(topups) + sum(epointSubs));
  // Müəllim ödənişləri platform xərcləri içindədir — iki dəfə çıxmırıq
  const outflow = round2(sum(expenses));
  const balance = round2(inflow - outflow);

  // Müəllimlərin hesabında görünən pul (bizim ona borcumuz)
  const teacherFunds = round2((dbData.teachers || [])
    .reduce((a, t) => a + Math.max(0, Number(t.walletBalance) || 0), 0));
  const personal = round2(balance - teacherFunds);

  res.json({
    success: true,
    card: {
      holder: card.holder || 'RepetitorAI (TEST)',
      bank: card.bank || 'Virtual Bank',
      number: card.number || '0000 0000 0000 0000',
      expiry: card.expiry || '12/30',
      currency: card.currency || 'AZN',
      note: card.note || 'Müvəqqəti test kartı — Epoint bağlananda real biznes kartı ilə əvəz olunacaq.'
    },
    totals: { inflow, outflow, balance, personal, teacherFunds, topups: sum(topups), subscriptions: sum(epointSubs), payouts: sum(payouts), expenses: sum(expenses) }
  });
});

app.post('/api/admin/business-card', (req, res) => {
  const patch = {
    businessCard: {
      holder: String(req.body.holder || 'RepetitorAI').slice(0, 100),
      bank: String(req.body.bank || '').slice(0, 100),
      number: String(req.body.number || '').slice(0, 40),
      expiry: String(req.body.expiry || '').slice(0, 10),
      currency: String(req.body.currency || 'AZN').slice(0, 5),
      note: String(req.body.note || '').slice(0, 300)
    }
  };

  db.updateSettings(patch);
  res.json({ success: true, card: patch.businessCard });
});

// Admin: müəllim şəbəkəsi
app.get('/api/admin/network', (req, res) => {
  const dbData = db.getDb();
  const teachers = dbData.teachers || [];
  const ledger = dbData.commissionLedger || [];
  const payouts = dbData.payouts || [];

  let changed = false;
  teachers.forEach(t => {
    if (!t.referralCode) {
      t.referralCode = `ref_${t.username || t.id}_${Math.floor(1000 + Math.random() * 9000)}`;
      changed = true;
    }
  });
  if (changed) db.saveDb(dbData);

  const walletLedger = dbData.walletLedger || [];

  // Abunə ödənişləri (kassa yox) — faiz hesabı üçün baza
  const subPaidOf = (teacherId) => walletLedger
    .filter(l => l.teacherId === teacherId && l.type === 'monthly_charge' && Number(l.amount) < 0)
    .reduce((a, l) => a + Math.abs(Number(l.amount) || 0), 0);

  // Aşağıdan gələn pul + aşağı müəllimin öz komissiyası → yuxarı faiz
  const calcCommission = (teacherId, depth = 0) => {
    if (depth > 8) return 0;
    const t = teachers.find(x => x.id === teacherId);
    if (!t) return 0;

    const rate = (Number(t.commissionRate) || 0) / 100;
    if (rate <= 0) return 0;

    const children = teachers.filter(x => x.referredBy === teacherId);
    const base = children.reduce((a, c) => a + subPaidOf(c.id) + calcCommission(c.id, depth + 1), 0);

    return round2(base * rate);
  };

  const nodes = teachers.map(t => {
    const accrued = computeTeacherCommission(dbData, t.id);
    const paid = payouts.filter(p => p.teacherId === t.id).reduce((a, p) => a + (Number(p.amount) || 0), 0);
    const children = teachers.filter(x => x.referredBy === t.id).map(x => x.id);

    return {
      id: t.id,
      name: t.name,
      username: t.username || '',
      subject: t.subject || '',
      referredBy: t.referredBy || null,
      referralCode: t.referralCode || '',
      commissionRate: Number(t.commissionRate) || 0,
      walletBalance: Number(t.walletBalance) || 0,
      activeMonths: computeActiveMonths(dbData, t.id),
      children,
      accrued,
      paid,
      balance: accrued - paid
    };
  });

  res.json({ success: true, teachers: nodes, ledger, payouts, defaultRate: Number((db.getSettings() || {}).defaultCommissionRate) || 0 });
});

// Standart komissiya faizi — yeni müəllimlərə avtomatik tətbiq olunur
app.get('/api/admin/commission-default', (req, res) => {
  const settings = db.getSettings() || {};
  res.json({ success: true, rate: Number(settings.defaultCommissionRate) || 0 });
});

app.post('/api/admin/commission-default', (req, res) => {
  const rate = Math.min(90, Math.max(0, Number(req.body.rate) || 0));
  db.updateSettings({ defaultCommissionRate: rate });
  res.json({ success: true, rate });
});

app.post('/api/admin/commission', (req, res) => {  const { teacherId, rate } = req.body;
  const dbData = db.getDb();
  const teacher = (dbData.teachers || []).find(t => t.id === teacherId);
  if (!teacher) return res.status(404).json({ success: false, message: 'Müəllim tapılmadı' });

  teacher.commissionRate = Math.min(90, Math.max(0, Number(rate) || 0));
  db.saveDb(dbData);
  res.json({ success: true, commissionRate: teacher.commissionRate });
});

app.post('/api/admin/payout', (req, res) => {
  const { teacherId, amount, note } = req.body;
  const dbData = db.getDb();
  const teacher = (dbData.teachers || []).find(t => t.id === teacherId);
  if (!teacher) return res.status(404).json({ success: false, message: 'Müəllim tapılmadı' });

  const paid = round2(Number(amount) || 0);
  if (paid <= 0) return res.status(400).json({ success: false, message: 'Məbləğ düzgün deyil.' });

  if (!dbData.payouts) dbData.payouts = [];
  const payout = {
    id: `pay_${Date.now()}`,
    teacherId,
    teacherName: teacher.name,
    amount: paid,
    note: String(note || ''),
    createdAt: new Date().toISOString()
  };
  dbData.payouts.unshift(payout);

  // Müəllimin balansından çıxarış
  teacher.walletBalance = round2((teacher.walletBalance || 0) - paid);

  // Platformanın xərci kimi qeyd
  if (!dbData.platformExpenses) dbData.platformExpenses = [];
  dbData.platformExpenses.unshift({
    id: `pexp_${Date.now()}`,
    amount: paid,
    category: 'Müəllim ödənişi',
    note: `${teacher.name}${note ? ' · ' + note : ''}`,
    date: new Date().toISOString().slice(0, 10),
    createdAt: new Date().toISOString()
  });

  db.saveDb(dbData);
  res.json({ success: true, payout, walletBalance: teacher.walletBalance });
});

app.get('/api/teacher/network', (req, res) => {
  const { teacherId } = req.query;
  const dbData = db.getDb();
  const all = dbData.teachers || [];

  const children = [];
  const walk = (id, level) => {
    all.filter(t => t.referredBy === id).forEach(t => {
      children.push({
        id: t.id,
        name: t.name,
        subject: t.subject || '',
        level,
        activeMonths: computeActiveMonths(dbData, t.id),
        joinedAt: t.createdAt || null
      });
      walk(t.id, level + 1);
    });
  };
  walk(teacherId, 1);

  const me = all.find(t => t.id === teacherId);
  const upline = me && me.referredBy ? all.find(t => t.id === me.referredBy) : null;

  res.json({
    success: true,
    children,
    upline: upline ? { id: upline.id, name: upline.name, subject: upline.subject || '' } : null
  });
});

// -------------------------------------------------------------
// 24. MÜƏLLİM BALANSI, KOMİSSİYA KASKADI VƏ AYLIK ÖDƏNİŞ
// -------------------------------------------------------------
function round2(v) { return Math.round((Number(v) || 0) * 100) / 100; }

function addLedger(dbData, teacherId, amount, type, note) {
  if (!dbData.walletLedger) dbData.walletLedger = [];
  dbData.walletLedger.unshift({
    id: `wl_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    teacherId,
    amount: round2(amount),
    type,
    note: note || '',
    createdAt: new Date().toISOString()
  });
  if (dbData.walletLedger.length > 5000) dbData.walletLedger.length = 5000;
}

// Ödənişdən yuxarı səviyyələrə faiz paylaşdırır (kaskad)
function cascadeCommission(dbData, fromTeacherId, baseAmount) {
  let base = round2(baseAmount);
  let current = (dbData.teachers || []).find(t => t.id === fromTeacherId);
  let depth = 0;

  while (current && current.referredBy && depth < 10) {
    const upline = (dbData.teachers || []).find(t => t.id === current.referredBy);
    if (!upline) break;

    // Faiz yuxarı (upline) müəllimin faizidir — alt müəllimin ödənişindən tutulur
    const rate = Number(upline.commissionRate) || 0;
    if (rate <= 0) break;

    const commission = round2(base * rate / 100);
    upline.walletBalance = round2((upline.walletBalance || 0) + commission);

    addLedger(dbData, upline.id, commission, 'commission',
      `${current.name} ödənişindən ${rate}% komissiya`);

    base = commission;
    current = upline;
    depth++;
  }
}

// Müəllimin komandadan qazandığı (istifadə olunmamış) faiz
function computeTeacherCommission(dbData, teacherId) {
  const teachers = dbData.teachers || [];
  const ledger = dbData.walletLedger || [];

  const subPaidOf = (id) => ledger
    .filter(l => l.teacherId === id && l.type === 'monthly_charge' && Number(l.amount) < 0)
    .reduce((a, l) => a + Math.abs(Number(l.amount) || 0), 0);

  const calc = (id, depth = 0) => {
    if (depth > 8) return 0;
    const t = teachers.find(x => x.id === id);
    if (!t) return 0;

    const rate = (Number(t.commissionRate) || 0) / 100;
    if (rate <= 0) return 0;

    const kids = teachers.filter(x => x.referredBy === id);
    const base = kids.reduce((a, c) => a + subPaidOf(c.id) + calc(c.id, depth + 1), 0);

    return round2(base * rate);
  };

  const used = round2(ledger
    .filter(l => l.teacherId === teacherId && l.type === 'commission_use')
    .reduce((a, l) => a + Math.abs(Number(l.amount) || 0), 0));

  return round2(Math.max(0, calc(teacherId) - used));
}

// Aylıq haqqı balansa yazır (güzəşt bitəndən sonra, qeydiyyat gününə uyğun)
function chargeMonthlyFees() {
  try {
    const dbData = db.getDb();
    const now = new Date();
    const monthKey = now.toISOString().slice(0, 7);
    let changed = false;

    (dbData.teachers || []).forEach(t => {
      const trialEnd = t.trialExpiresAt ? new Date(t.trialExpiresAt) : null;
      const billingStart = t.billingStartAt ? new Date(t.billingStartAt) : trialEnd;
      if (!billingStart || now < billingStart) return;
      if (t.lastChargeMonth === monthKey) return;

      // Aktiv qrupu və ya şagirdi olmayan müəllimdən aylıq haqq tutulmur
      const hasStudents = (dbData.students || []).some(s => s.teacherId === t.id);
      if (!hasStudents) {
        if (t.billingPaused !== true) {
          t.billingPaused = true;
          changed = true;
        }
        return;
      }

      if (t.billingPaused) {
        t.billingPaused = false;
        changed = true;
      }

      const chargeDay = Number(t.chargeDay) || billingStart.getDate();
      if (now.getDate() < chargeDay) return;

      const fee = Number(t.subscriptionFee) || 0;
      if (fee <= 0 || t.status === 'free' || t.freeAccess === true) {
        if (t.billingPaused !== true) {
          t.billingPaused = true;
          changed = true;
        }
        return;
      }

      t.walletBalance = round2((t.walletBalance || 0) - fee);
      t.lastChargeMonth = monthKey;
      addLedger(dbData, t.id, -fee, 'monthly_charge', 'Aylıq abunə haqqı');
      changed = true;
    });

    if (changed) db.saveDb(dbData);
  } catch (e) { /* sus */ }
}

chargeMonthlyFees();
setInterval(chargeMonthlyFees, 6 * 60 * 60 * 1000);

// Müəllimin cari borcu / krediti
app.get('/api/teacher/wallet', (req, res) => {
  const { teacherId, months } = req.query;
  const dbData = db.getDb();
  const teacher = (dbData.teachers || []).find(t => t.id === teacherId);
  if (!teacher) return res.status(404).json({ success: false, message: 'Müəllim tapılmadı' });

  const fee = Number(teacher.subscriptionFee) || 25;
  const monthCount = Math.min(12, Math.max(1, Number(months) || 1));
  const gross = round2(fee * monthCount);
  const balance = round2(teacher.walletBalance || 0);
  const credit = balance > 0 ? balance : 0;
  const due = round2(Math.max(0, gross - credit));
  const overpay = round2(Math.max(0, credit - gross));

  const now = Date.now();
  const trialTs = teacher.trialExpiresAt ? new Date(teacher.trialExpiresAt).getTime() : 0;
  const paidTs = teacher.subscriptionPaidUntil ? new Date(teacher.subscriptionPaidUntil).getTime() : 0;
  const activeUntil = Math.max(trialTs || 0, paidTs || 0);
  const warningDays = Number((db.getSettings() || {}).subscriptionWarningDays) || 7;

  const isFreeTeacher = fee <= 0 || teacher.status === 'free' || teacher.freeAccess === true;
  const hasStudents = (dbData.students || []).some(s => s.teacherId === teacherId);

  // Şagirdi olmayan müəllimdən abunə haqqı tutulmur
  const graceEnd = activeUntil > 0 ? activeUntil + warningDays * 86400000 : 0;
  const expired = (isFreeTeacher || !hasStudents) ? false : (activeUntil > 0 ? now > graceEnd : false);
  const daysLeft = (isFreeTeacher || !hasStudents || activeUntil <= 0) ? null : Math.ceil((activeUntil - now) / 86400000);

  const activeNow = activeUntil > now;
  let debt = 0;
  if (hasStudents && !isFreeTeacher) {
    if (balance < 0) debt = Math.abs(balance);
    else if (!activeNow) debt = gross;
  }

  res.json({
    success: true,
    balance,
    gross,
    credit,
    due,
    overpay,
    monthlyFee: fee,
    months: monthCount,
    registeredAt: teacher.createdAt || null,
    billingStartAt: teacher.billingStartAt || null,
    trialExpiresAt: teacher.trialExpiresAt || null,
    subscriptionPaidUntil: teacher.subscriptionPaidUntil || null,
    expired,
    daysLeft,
    warningDays,
    hasStudents,
    debt,
    ledger: (dbData.walletLedger || []).filter(l => l.teacherId === teacherId).slice(0, 30)
  });
});

app.post('/api/teacher/payment-request', (req, res) => {
  const { teacherId, months } = req.body;
  const dbData = db.getDb();
  const teacher = (dbData.teachers || []).find(t => t.id === teacherId);
  if (!teacher) return res.status(404).json({ success: false, message: 'Müəllim tapılmadı' });

  const fee = Number(teacher.subscriptionFee) || 25;
  const monthCount = Math.min(12, Math.max(1, Number(months) || 1));
  const gross = round2(fee * monthCount);
  const credit = Math.max(0, Number(teacher.walletBalance) || 0);
  const due = round2(Math.max(0, gross - credit));

  if (!dbData.paymentRequests) dbData.paymentRequests = [];
  const request = {
    id: `req_${Date.now()}`,
    teacherId,
    teacherName: teacher.name,
    months: monthCount,
    gross,
    credit,
    due,
    status: 'pending',
    createdAt: new Date().toISOString()
  };
  dbData.paymentRequests.unshift(request);
  db.saveDb(dbData);

  res.json({
    success: true,
    request,
    message: 'Müraciətiniz qeydə alındı. 48 saat ərzində sizinlə əlaqə saxlanacaq.'
  });
});

// Müəllim borcunu ödəmək üçün sorğu (admin təsdiqləyəndə balans sıfıra düşür)
app.post('/api/teacher/wallet/pay-debt', (req, res) => {
  const { teacherId } = req.body;
  const dbData = db.getDb();
  const teacher = (dbData.teachers || []).find(t => t.id === teacherId);
  if (!teacher) return res.status(404).json({ success: false, message: 'Müəllim tapılmadı' });

  const debt = round2(Math.max(0, -(Number(teacher.walletBalance) || 0)));
  if (debt <= 0) return res.json({ success: false, message: 'Borc yoxdur.' });

  if (!dbData.paymentRequests) dbData.paymentRequests = [];

  const request = {
    id: `req_${Date.now()}`,
    teacherId,
    teacherName: teacher.name,
    months: 0,
    type: 'debt',
    gross: debt,
    credit: 0,
    due: debt,
    status: 'pending',
    createdAt: new Date().toISOString()
  };

  dbData.paymentRequests.unshift(request);
  db.saveDb(dbData);

  res.json({
    success: true,
    request,
    message: `Borciniz: ${debt} AZN. Ödəniş sorğusu yaradıldı; admin təsdiqləyəndə balans sıfırlanacaq.`
  });
});

// Balansı yalnız Epoint (kart) ilə artırmaq
app.post('/api/teacher/wallet/topup', async (req, res) => {
  const { teacherId, amount } = req.body;
  const dbData = db.getDb();
  const teacher = (dbData.teachers || []).find(t => t.id === teacherId);
  if (!teacher) return res.status(404).json({ success: false, message: 'Müəllim tapılmadı' });

  const value = round2(Number(amount) || 0);
  if (value <= 0) return res.status(400).json({ success: false, message: 'Məbləğ düzgün deyil.' });

  const settings = db.getSettings() || {};
  if (!settings.epointEnabled || !settings.epointPublicKey) {
    // Epoint hələ yoxdur — müvəqqəti virtual kart ilə yükləmə
    teacher.walletBalance = round2((teacher.walletBalance || 0) + value);
    addLedger(dbData, teacher.id, value, 'topup', 'Virtual kart (test) yükləməsi');
    db.saveDb(dbData);

    return res.json({
      success: true,
      virtual: true,
      walletBalance: teacher.walletBalance,
      message: `${value} AZN virtual karta yükləndi və kassaya əlavə olundu (test rejimi).`
    });
  }

  const orderId = `topup_${teacher.id}_${Date.now()}`;

  if (!dbData.subscriptionTransactions) dbData.subscriptionTransactions = [];
  dbData.subscriptionTransactions.unshift({
    id: orderId,
    teacherId: teacher.id,
    teacherName: teacher.name,
    amount: value,
    months: 0,
    type: 'topup',
    status: 'pending',
    createdAt: new Date().toISOString()
  });
  db.saveDb(dbData);

  try {
    const result = await createEpointPayment(req, {
      amount: value,
      orderId,
      description: `${teacher.name} — balans artırma`
    });

    const data = result.data || {};
    const payUrl = data.redirect_url || data.redirectUrl || data.payment_url || data.url;

    if (!result.ok || !payUrl) {
      return res.status(502).json({
        success: false,
        message: data.message || data.error || 'Epoint ödəniş linki alınmadı.'
      });
    }

    res.json({ success: true, orderId, payUrl });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Epoint xətası: ' + e.message });
  }
});

// Abunə haqqını balansdan ödə
app.post('/api/teacher/wallet/pay-subscription', (req, res) => {
  const { teacherId } = req.body;
  const months = Math.min(12, Math.max(1, Number(req.body.months) || 1));

  const dbData = db.getDb();
  const teacher = (dbData.teachers || []).find(t => t.id === teacherId);
  if (!teacher) return res.status(404).json({ success: false, message: 'Müəllim tapılmadı' });

  const fee = Number(teacher.subscriptionFee) || 25;
  const gross = round2(fee * months);
  const balance = round2(Number(teacher.walletBalance) || 0);
  const commission = computeTeacherCommission(dbData, teacher.id);
  const totalAvailable = round2(balance + commission);

  if (totalAvailable < gross) {
    const needed = round2(gross - totalAvailable);
    return res.status(400).json({
      success: false,
      code: 'INSUFFICIENT_BALANCE',
      needed,
      message: `Kassada kifayət qədər pul yoxdur. Lazım: ${needed} AZN (abunə ${gross} AZN, platforma ${balance} AZN, komanda ${commission} AZN). Əvvəlcə balansı artırın.`
    });
  }

  // Əvvəlcə komandadan gələn faiz xərclənir, çatmayan platforma balansından
  const useCommission = round2(Math.min(commission, gross));
  const fromWallet = round2(gross - useCommission);

  if (useCommission > 0) {
    addLedger(dbData, teacher.id, useCommission, 'commission', 'Komandadan gələn faiz (abunəyə)');
    addLedger(dbData, teacher.id, -useCommission, 'commission_use', 'Komandadan gələn faiz abunəyə xərcləndi');
  }

  teacher.walletBalance = round2(balance - fromWallet);
  teacher.lastChargeMonth = new Date().toISOString().slice(0, 7);
  addLedger(dbData, teacher.id, -fromWallet, 'monthly_charge', `${months} aylıq abunə ödənişi`);

  const anchorTs = Math.max(
    new Date(teacher.subscriptionPaidUntil || 0).getTime(),
    new Date(teacher.billingStartAt || 0).getTime(),
    new Date(teacher.trialExpiresAt || 0).getTime(),
    Date.now()
  );
  teacher.subscriptionPaidUntil = new Date(anchorTs + months * 30 * 86400000).toISOString();

  db.saveDb(dbData);
  res.json({
    success: true,
    walletBalance: teacher.walletBalance,
    subscriptionPaidUntil: teacher.subscriptionPaidUntil,
    breakdown: { gross, commission: useCommission, wallet: fromWallet },
    message: `${months} aylıq abunə ödənildi: komandadan ${useCommission} AZN, şəxsi balansdan ${fromWallet} AZN.`
  });
});

// Müəllim balansdan pul çıxarmaq istəyəndə sorğu
app.post('/api/teacher/wallet/withdraw', (req, res) => {
  const { teacherId } = req.body;
  const dbData = db.getDb();
  const teacher = (dbData.teachers || []).find(t => t.id === teacherId);
  if (!teacher) return res.status(404).json({ success: false, message: 'Müəllim tapılmadı' });

  const commission = computeTeacherCommission(dbData, teacher.id);
  if (commission <= 0.01) {
    return res.json({ success: false, message: 'Komandadan gələn faiz yoxdur — çıxarış edilə bilməz.' });
  }

  const requested = round2(Number(req.body.amount) || 0);
  const amount = requested > 0 ? Math.min(requested, commission) : commission;

  if (!dbData.paymentRequests) dbData.paymentRequests = [];

  const request = {
    id: `req_${Date.now()}`,
    teacherId,
    teacherName: teacher.name,
    months: 0,
    type: 'withdraw',
    gross: amount,
    credit: 0,
    due: amount,
    status: 'pending',
    createdAt: new Date().toISOString()
  };

  dbData.paymentRequests.unshift(request);
  db.saveDb(dbData);

  res.json({
    success: true,
    request,
    message: `Balansınızdan ${amount} AZN çıxarma sorğusu yaradıldı. Admin təsdiqləyəndə ödəniləcək.`
  });
});

// -------------------------------------------------------------
// ADMIN MALİYYƏ / MÜHASİBAT
// -------------------------------------------------------------
app.get('/api/admin/finance', (req, res) => {
  const dbData = db.getDb();
  const now = new Date();
  const defaultFrom = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);

  const from = String(req.query.from || defaultFrom);
  const to = String(req.query.to || now.toISOString().slice(0, 10));

  const inRange = (dateStr) => {
    const d = String(dateStr || '').slice(0, 10);
    return d && d >= from && d <= to;
  };

  const payments = (dbData.paymentRequests || [])
    .filter(r => r.status === 'paid' && r.type !== 'withdraw' && r.type !== 'topup' && inRange(r.paidAt || r.createdAt))
    .map(r => ({
      id: r.id,
      date: String(r.paidAt || r.createdAt).slice(0, 10),
      teacherName: r.teacherName,
      type: r.type === 'debt' ? 'Borc ödənişi' : `${r.months || 1} aylıq abunə`,
      amount: Number(r.paidAmount || r.due || 0)
    }));

  const subscriptions = (dbData.subscriptionTransactions || [])
    .filter(t => (t.status === 'paid' || t.paid === true) && inRange(t.paidAt || t.createdAt))
    .map(t => ({
      id: t.id,
      date: String(t.paidAt || t.createdAt).slice(0, 10),
      teacherName: t.teacherName || t.teacherId || 'Müəllim',
      type: 'Onlayn ödəniş',
      amount: Number(t.amount) || 0
    }));

  const kassaPayments = (dbData.walletLedger || [])
    .filter(l => l.type === 'monthly_charge' && Number(l.amount) < 0 && inRange(l.createdAt || l.date))
    .map(l => {
      const teacher = (dbData.teachers || []).find(t => t.id === l.teacherId);
      return {
        id: l.id,
        date: String(l.createdAt || l.date).slice(0, 10),
        teacherName: teacher ? teacher.name : (l.teacherId || 'Müəllim'),
        type: 'Kassa abunə ödənişi',
        amount: Math.abs(Number(l.amount) || 0)
      };
    });

  const commissionUse = (dbData.walletLedger || [])
    .filter(l => l.type === 'commission_use' && Number(l.amount) < 0 && inRange(l.createdAt || l.date))
    .map(l => {
      const teacher = (dbData.teachers || []).find(t => t.id === l.teacherId);
      return {
        id: l.id,
        date: String(l.createdAt || l.date).slice(0, 10),
        teacherName: teacher ? teacher.name : (l.teacherId || 'Müəllim'),
        amount: Math.abs(Number(l.amount) || 0)
      };
    });

  const commissionIncome = commissionUse.map(c => ({
    id: 'ci_' + c.id,
    date: c.date,
    teacherName: c.teacherName,
    type: 'Abunə (komissiya ilə)',
    amount: c.amount
  }));

  const commissionExpenses = commissionUse.map(c => ({
    id: 'ce_' + c.id,
    date: c.date,
    category: 'Referal komissiyası',
    note: `${c.teacherName} — abunəyə silindi`,
    amount: c.amount,
    virtual: true
  }));

  const expenses = (dbData.platformExpenses || [])
    .filter(e => inRange(e.date || e.createdAt))
    .map(e => ({
      id: e.id,
      date: String(e.date || e.createdAt).slice(0, 10),
      category: e.category || 'Digər',
      note: e.note || '',
      amount: Number(e.amount) || 0
    }));

  const payouts = (dbData.payouts || [])
    .filter(p => inRange(p.createdAt || p.date))
    .map(p => ({
      id: p.id,
      date: String(p.createdAt || p.date).slice(0, 10),
      teacherName: p.teacherName || p.teacherId || 'Müəllim',
      amount: Number(p.amount) || 0
    }));

  const incomeList = [...payments, ...subscriptions, ...kassaPayments, ...commissionIncome];
  const allExpenses = [...expenses, ...commissionExpenses];
  const totalIncome = round2(incomeList.reduce((a, x) => a + x.amount, 0));
  const totalExpenses = round2(allExpenses.reduce((a, x) => a + x.amount, 0));
  const totalPayouts = round2(payouts.reduce((a, x) => a + x.amount, 0));
  // Müəllim ödənişləri artıq platform xərclərinə də yazılır — iki dəfə çıxmırıq
  const net = round2(totalIncome - totalExpenses);

  const byMonth = {};
  const addMonth = (dateStr, key, amount) => {
    const m = String(dateStr || '').slice(0, 7) || '—';
    if (!byMonth[m]) byMonth[m] = { month: m, income: 0, expense: 0, payout: 0, net: 0 };
    byMonth[m][key] = round2(byMonth[m][key] + amount);
    byMonth[m].net = round2(byMonth[m].income - byMonth[m].expense);
  };

  incomeList.forEach(x => addMonth(x.date, 'income', x.amount));
  allExpenses.forEach(x => addMonth(x.date, 'expense', x.amount));
  payouts.forEach(x => addMonth(x.date, 'payout', x.amount));

  res.json({
    success: true,
    from,
    to,
    totals: { income: totalIncome, expenses: totalExpenses, payouts: totalPayouts, net },
    income: incomeList.sort((a, b) => b.date.localeCompare(a.date)),
    expenses: allExpenses,
    payouts,
    byMonth: Object.values(byMonth).sort((a, b) => b.month.localeCompare(a.month))
  });
});

app.get('/api/admin/platform-expenses', (req, res) => {
  const dbData = db.getDb();
  res.json({ success: true, expenses: (dbData.platformExpenses || []).slice(0, 200) });
});

app.post('/api/admin/platform-expenses', (req, res) => {
  const { amount, category, note, date } = req.body;
  if (!(Number(amount) > 0)) {
    return res.status(400).json({ success: false, message: 'Məbləğ düzgün deyil.' });
  }

  const dbData = db.getDb();
  if (!dbData.platformExpenses) dbData.platformExpenses = [];

  const expense = {
    id: `pexp_${Date.now()}`,
    amount: round2(Number(amount)),
    category: String(category || 'Digər').slice(0, 60),
    note: String(note || '').slice(0, 300),
    date: String(date || new Date().toISOString().slice(0, 10)),
    createdAt: new Date().toISOString()
  };

  dbData.platformExpenses.unshift(expense);
  db.saveDb(dbData);
  res.json({ success: true, expense });
});

app.put('/api/admin/platform-expenses/:id', (req, res) => {
  const dbData = db.getDb();
  const expense = (dbData.platformExpenses || []).find(e => e.id === req.params.id);
  if (!expense) return res.status(404).json({ success: false, message: 'Xərc tapılmadı' });

  if (req.body.amount !== undefined && Number(req.body.amount) > 0) expense.amount = round2(Number(req.body.amount));
  if (req.body.category !== undefined) expense.category = String(req.body.category || 'Digər').slice(0, 60);
  if (req.body.note !== undefined) expense.note = String(req.body.note || '').slice(0, 300);
  if (req.body.date !== undefined && req.body.date) expense.date = String(req.body.date).slice(0, 10);

  db.saveDb(dbData);
  res.json({ success: true, expense });
});

app.delete('/api/admin/platform-expenses/:id', (req, res) => {
  const dbData = db.getDb();
  const before = (dbData.platformExpenses || []).length;
  dbData.platformExpenses = (dbData.platformExpenses || []).filter(e => e.id !== req.params.id);
  db.saveDb(dbData);
  res.json({ success: true, removed: before - dbData.platformExpenses.length });
});

app.delete('/api/admin/wallet-ledger/:id', (req, res) => {
  const dbData = db.getDb();
  const before = (dbData.walletLedger || []).length;
  dbData.walletLedger = (dbData.walletLedger || []).filter(l => l.id !== req.params.id);
  db.saveDb(dbData);
  res.json({ success: true, removed: before - dbData.walletLedger.length });
});

app.post('/api/admin/wallet-adjust', (req, res) => {
  const { teacherId, amount, note, type } = req.body;
  const dbData = db.getDb();
  const teacher = (dbData.teachers || []).find(t => t.id === teacherId);
  if (!teacher) return res.status(404).json({ success: false, message: 'Müəllim tapılmadı' });

  const value = round2(Number(amount) || 0);
  teacher.walletBalance = round2((teacher.walletBalance || 0) + value);
  addLedger(dbData, teacher.id, value, type || 'adjustment', note || 'Admin düzəlişi');
  db.saveDb(dbData);

  res.json({ success: true, walletBalance: teacher.walletBalance });
});

// Yalnız ledger düzəlişi (balansa toxunmadan) — uçot uyğunluğu üçün
app.post('/api/admin/ledger-adjust', (req, res) => {
  const { teacherId, amount, note } = req.body;
  const dbData = db.getDb();
  const teacher = (dbData.teachers || []).find(t => t.id === teacherId);
  if (!teacher) return res.status(404).json({ success: false, message: 'Müəllim tapılmadı' });

  const value = round2(Number(amount) || 0);
  if (!value) return res.status(400).json({ success: false, message: 'Məbləğ sıfırdır' });

  addLedger(dbData, teacher.id, value, 'adjustment', note || 'Uçot düzəlişi');
  db.saveDb(dbData);
  res.json({ success: true });
});

// Bütün ödəniş/qaimə tarixçəsini təmizlə (test məlumatları üçün)
app.post('/api/admin/clear-payments', (req, res) => {
  const dbData = db.getDb();

  dbData.paymentRequests = [];
  dbData.payouts = [];
  dbData.subscriptionTransactions = [];
  dbData.walletLedger = [];
  dbData.commissionLedger = [];
  dbData.payments = [];
  dbData.expenses = [];
  dbData.platformExpenses = [];

  (dbData.teachers || []).forEach(t => {
    t.walletBalance = 0;
    t.lastChargeMonth = null;
    t.subscriptionPaidUntil = null;
  });

  db.saveDb(dbData);
  res.json({ success: true, message: 'Bütün ödənişlər və balanslar təmizləndi.' });
});

// Admin: ödəniş sorğuları
app.get('/api/admin/payment-requests', (req, res) => {
  const dbData = db.getDb();
  res.json({ success: true, requests: dbData.paymentRequests || [] });
});

// Admin: ödənişi təsdiqlə — balansa yaz və komissiyanı paylaşdır
app.post('/api/admin/payment-requests/:id/confirm', (req, res) => {
  const { amount } = req.body;
  const dbData = db.getDb();
  const request = (dbData.paymentRequests || []).find(r => r.id === req.params.id);
  if (!request) return res.status(404).json({ success: false, message: 'Sorğu tapılmadı' });

  const paid = round2(amount !== undefined ? amount : request.due);
  const teacher = (dbData.teachers || []).find(t => t.id === request.teacherId);
  if (!teacher) return res.status(404).json({ success: false, message: 'Müəllim tapılmadı' });

  if (request.type === 'topup') {
    teacher.walletBalance = round2((teacher.walletBalance || 0) + paid);
    addLedger(dbData, teacher.id, paid, 'topup', 'Balans artırma');
  } else if (request.type === 'withdraw') {
    addLedger(dbData, teacher.id, -paid, 'commission_use', 'Komandadan gələn faiz çıxarıldı');

    if (!dbData.payouts) dbData.payouts = [];
    dbData.payouts.unshift({
      id: `pay_${Date.now()}`,
      teacherId: teacher.id,
      teacherName: teacher.name,
      amount: paid,
      note: 'Balansdan çıxarış',
      createdAt: new Date().toISOString()
    });
  } else if (request.type === 'subscription') {
    const months = Math.max(1, Number(request.months) || 1);
    const gross = round2((Number(teacher.subscriptionFee) || 25) * months);

    if ((Number(teacher.walletBalance) || 0) < gross) {
      return res.status(400).json({ success: false, message: 'Müəllimin kassasında kifayət qədər pul yoxdur.' });
    }

    teacher.walletBalance = round2((teacher.walletBalance || 0) - gross);
    addLedger(dbData, teacher.id, -gross, 'monthly_charge', `${months} aylıq abunə ödənişi`);

    const anchorTs = Math.max(
      new Date(teacher.subscriptionPaidUntil || 0).getTime(),
      new Date(teacher.billingStartAt || 0).getTime(),
      new Date(teacher.trialExpiresAt || 0).getTime(),
      Date.now()
    );
    teacher.subscriptionPaidUntil = new Date(anchorTs + months * 30 * 86400000).toISOString();
  } else {
    const months = Math.max(1, Number(request.months) || 1);
    const fee = Number(teacher.subscriptionFee) || 25;
    const gross = round2(fee * months);
    const monthKey = new Date().toISOString().slice(0, 7);

    // Əgər bu ay üçün aylıq haqq hələ balansdan çıxmayıbsa, çıx
    if (teacher.lastChargeMonth !== monthKey) {
      teacher.walletBalance = round2((teacher.walletBalance || 0) - gross);
      teacher.lastChargeMonth = monthKey;
      addLedger(dbData, teacher.id, -gross, 'monthly_charge', `${months} aylıq abunə haqqı`);
    }

    teacher.walletBalance = round2((teacher.walletBalance || 0) + paid);

    // Ödəniş təsdiqlənəndə abunə müddətini uzat (gecikmə halında da dövr başlanğıcından)
    const anchorTs = Math.max(
      new Date(teacher.subscriptionPaidUntil || 0).getTime(),
      new Date(teacher.billingStartAt || 0).getTime(),
      new Date(teacher.trialExpiresAt || 0).getTime()
    );
    teacher.subscriptionPaidUntil = new Date(anchorTs + months * 30 * 86400000).toISOString();

    addLedger(dbData, teacher.id, paid, 'payment', `${months} aylıq ödəniş`);
    cascadeCommission(dbData, teacher.id, paid);
  }

  request.status = 'paid';
  request.paidAt = new Date().toISOString();
  request.paidAmount = paid;

  db.saveDb(dbData);
  res.json({ success: true, request });
});

// -------------------------------------------------------------
// 25. ORTAQ LÖVHƏ (whiteboard) — real vaxta yaxın, yaddaşda
// -------------------------------------------------------------
const whiteboards = {};

function getWhiteboard(room) {
  if (!whiteboards[room]) whiteboards[room] = { seq: 0, strokes: [] };
  return whiteboards[room];
}

app.get('/api/whiteboard/:room', (req, res) => {
  const room = String(req.params.room || '').slice(0, 80);
  const after = Number(req.query.after) || 0;
  const board = getWhiteboard(room);

  res.json({
    success: true,
    seq: board.seq,
    strokes: board.strokes.filter(s => s.seq > after)
  });
});

app.post('/api/whiteboard/:room', access.roles(['teacher', 'student']), (req, res) => {
  const room = String(req.params.room || '').slice(0, 80);
  const board = getWhiteboard(room);
  const incoming = Array.isArray(req.body.strokes) ? req.body.strokes : [];

  incoming.forEach(stroke => {
    if (!stroke) return;

    // Mətn obyekti (AI ilə çevrilmiş yazı)
    if (stroke.type === 'text' && String(stroke.text || '').trim()) {
      board.seq++;
      board.strokes.push({
        seq: board.seq,
        type: 'text',
        text: String(stroke.text).slice(0, 500),
        x: Number(stroke.x) || 0,
        y: Number(stroke.y) || 0,
        size: Number(stroke.size) || 24,
        color: String(stroke.color || '#1e293b').slice(0, 20)
      });
      return;
    }

    if (!Array.isArray(stroke.points) || stroke.points.length < 2) return;
    board.seq++;
    board.strokes.push({
      seq: board.seq,
      color: String(stroke.color || '#1e293b').slice(0, 20),
      width: Number(stroke.width) || 3,
      points: stroke.points.slice(0, 2000)
    });
  });

  if (board.strokes.length > 5000) {
    board.strokes = board.strokes.slice(-5000);
  }

  res.json({ success: true, seq: board.seq });
});

app.post('/api/whiteboard/:room/clear', access.roles(['teacher']), (req, res) => {
  const room = String(req.params.room || '').slice(0, 80);
  whiteboards[room] = { seq: 0, strokes: [] };
  res.json({ success: true });
});

// -------------------------------------------------------------
// 26. JITSI JWT — otağa yalnız qrup üzvləri girsin
// -------------------------------------------------------------
function b64url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function createJitsiJwt({ appId, kid, privateKey, secret, domain, room, name, moderator, email }) {
  const now = Math.floor(Date.now() / 1000);

  const payload = {
    aud: 'jitsi',
    iss: secret ? appId : 'chat',
    sub: secret ? String(domain || appId) : appId,
    room,
    exp: now + 7200,
    context: {
      user: {
        name: String(name || 'İstifadəçi').slice(0, 60),
        email: String(email || ''),
        moderator: !!moderator
      }
    }
  };

  if (secret) {
    const header = { alg: 'HS256', typ: 'JWT' };
    const data = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
    const signature = crypto.createHmac('sha256', secret).update(data).digest('base64')
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return `${data}.${signature}`;
  }

  const header = { alg: 'RS256', kid, typ: 'JWT' };
  const data = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(data);
  const signature = signer.sign(privateKey);
  return `${data}.${b64url(signature)}`;
}

app.post('/api/jitsi/token', access.onlineRoom, (req, res) => {
  const { groupId, role, studentId } = req.body;
  const dbData = db.getDb();
  const settings = db.getSettings() || {};

  const group = (dbData.groups || []).find(g => g.id === groupId);
  if (!group) return res.status(404).json({ success: false, message: 'Qrup tapılmadı' });

  const room = `RepetitorAI_${group.id}`;
  const domain = String(settings.jitsiDomain || '').trim();
  const appId = String(settings.jitsiAppId || '').trim();
  const kid = String(settings.jitsiKid || '').trim();
  const privateKeyRaw = String(settings.jitsiPrivateKey || '').trim();
  const jwtSecret = String(settings.jitsiJwtSecret || '').trim();

  // JWT konfiqurasiya yoxdursa — adi Jitsi linki
  if (!domain || !appId || (!jwtSecret && (!kid || !privateKeyRaw))) {
    return res.json({
      success: true,
      jwt: false,
      url: `https://meet.jit.si/${room}`
    });
  }

  const teacher = (dbData.teachers || []).find(t => t.id === group.teacherId);
  let name = teacher ? teacher.name : 'Müəllim';
  let email = teacher ? (teacher.email || '') : '';

  if (role === 'student') {
    const student = (dbData.students || []).find(s => s.id === studentId);
    if (!student || student.groupId !== group.id) {
      return res.status(403).json({ success: false, message: 'Bu otağa yalnız qrup üzvləri girə bilər.' });
    }
    name = student.name;
    email = `${student.username || student.id}@student.repetitorai`;
  }

  try {
    const privateKey = privateKeyRaw ? privateKeyRaw.replace(/\\n/g, '\n') : '';
    const jwt = createJitsiJwt({
      appId,
      kid,
      privateKey,
      secret: jwtSecret,
      domain,
      room,
      name,
      moderator: role !== 'student',
      email
    });

    const base = domain.includes('8x8.vc')
      ? `https://${domain}/${appId}/${room}`
      : `https://${domain}/${room}`;

    res.json({ success: true, jwt: true, url: `${base}?jwt=${jwt}` });
  } catch (e) {
    res.status(500).json({ success: false, message: 'JWT yaradıla bilmədi: ' + e.message });
  }
});

// -------------------------------------------------------------
// 27. AVTOMATİK BAZA BACKUP (heç nə itməsin)
// -------------------------------------------------------------
const BACKUP_DIR = path.join(__dirname, 'data', 'backups');

// Son 120 nüsxə saxlanılır, köhnələri silinir
function pruneBackups() {
  const files = fs.readdirSync(BACKUP_DIR)
    .filter(f => f.startsWith('db-') && f.endsWith('.json'))
    .map(f => ({ f, at: fs.statSync(path.join(BACKUP_DIR, f)).mtimeMs }))
    .sort((a, b) => a.at - b.at);
  files.slice(0, Math.max(0, files.length - 120)).forEach(({ f }) => {
    try { fs.unlinkSync(path.join(BACKUP_DIR, f)); } catch (e) { /* sus */ }
  });
}

function createDbBackup(reason = 'auto') {
  try {
    if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');

    // Postgres rejimində cədvəlləri JSON kimi dump et
    if (pg.isEnabled()) {
      const name = `db-pg-${stamp}-${reason}.json`;
      pg.dumpAll()
        .then(data => {
          fs.writeFileSync(path.join(BACKUP_DIR, name), JSON.stringify(data, null, 2), 'utf-8');
          pruneBackups();
        })
        .catch(e => console.warn('Postgres backup xətası:', e.message));
      return name;
    }

    const dbPath = path.join(__dirname, 'data', 'db.json');
    if (!fs.existsSync(dbPath)) return null;

    const name = `db-${stamp}-${reason}.json`;
    fs.copyFileSync(dbPath, path.join(BACKUP_DIR, name));

    pruneBackups();

    return name;
  } catch (e) {
    console.warn('Backup alınmadı:', e.message);
    return null;
  }
}

app.get('/api/admin/backups', (req, res) => {
  try {
    if (!fs.existsSync(BACKUP_DIR)) return res.json({ success: true, backups: [] });

    const backups = fs.readdirSync(BACKUP_DIR)
      .filter(f => f.startsWith('db-') && f.endsWith('.json'))
      .sort()
      .reverse()
      .slice(0, 50)
      .map(f => {
        const stat = fs.statSync(path.join(BACKUP_DIR, f));
        return { name: f, sizeKb: Math.round(stat.size / 1024), at: stat.mtime.toISOString() };
      });

    res.json({ success: true, backups });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// Nüsxəni endir: içində bütün parollar və açarlar var, yalnız əsas admin üçün
app.get('/api/admin/backups/:name', (req, res) => {
  const user = verifyAuth(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  if (!user || user.id !== 'super') return res.status(403).json({ success: false, message: 'Nüsxəni yalnız əsas admin endirə bilər.' });
  const name = String(req.params.name || '');
  const file = path.join(BACKUP_DIR, name);
  if (!/^db-[\w-]+\.json$/.test(name) || !fs.existsSync(file)) return res.status(404).json({ success: false, message: 'Nüsxə tapılmadı' });
  res.setHeader('Cache-Control', 'no-store');
  res.download(file, name);
});

app.post('/api/admin/backup', (req, res) => {
  const name = createDbBackup('manual');
  res.json({ success: !!name, name });
});

createDbBackup('startup');
setInterval(() => createDbBackup('auto'), 12 * 60 * 60 * 1000);

// Gizli admin yolu (istəyə bağlı): .env-də ADMIN_PATH=/yonetim-8f3c2
const ADMIN_SECRET_PATH = String(process.env.ADMIN_PATH || '').trim();
if (ADMIN_SECRET_PATH) {
  app.get(ADMIN_SECRET_PATH, (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'admin.html'));
  });
}

app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    version: 'v3.1-2026-12-01',
    storage: typeof db.getStorageMode === 'function' ? db.getStorageMode() : 'json',
    uptimeSeconds: Math.round(process.uptime()),
    startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString()
  });
});

app.use('/api', (req, res) => {
  res.status(404).json({
    success: false,
    code: 'API_NOT_FOUND',
    message: `Bu API endpoint serverdə yoxdur: ${req.method} ${req.originalUrl}. Node prosesi köhnə versiyadadır — terminalda Ctrl+C edib "npm start" ilə yenidən başladın.`
  });
});

(async () => {
  try {
    await pg.init();
  } catch (e) {
    console.warn('Postgres başlatıla bilmədi — JSON/SQLite ilə davam:', e.message);
  }

  app.listen(PORT, () => {
    console.log(`🚀 RepetitorAI Server aktivdir: http://localhost:${PORT}`);
  });
})();
