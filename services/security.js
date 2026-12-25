// Giriş yoxlaması və məxfi sahələrin cavablardan təmizlənməsi.
const crypto = require('crypto');

const SECRET_KEYS = new Set([
  'password', 'pin', 'superAdminPassword', 'superAdminUsername', 'authSecret', 'attendSecret'
]);

// Sənədlərdə və açıq kodda görünən dəyərlər məxfi sayılmır
const KNOWN_PLACEHOLDERS = new Set([
  'uzun-tesadufi-soz', 'repetitorai_auth_2026_change_me', 'repetitorai_attend_2024'
]);

module.exports = function createSecurity({ db, verifyAuth }) {
  // .env-dəki açar; yoxdursa və ya hamıya məlumdursa, bazada saxlanan təsadüfi açar
  function secret(envValue, settingKey) {
    const fromEnv = String(envValue || '').trim();
    if (fromEnv.length >= 16 && !KNOWN_PLACEHOLDERS.has(fromEnv) && !/change|example|tesaduf/i.test(fromEnv)) return fromEnv;
    const saved = (db.getSettings() || {})[settingKey];
    if (saved) return saved;
    const fresh = crypto.randomBytes(32).toString('hex');
    db.updateSettings({ [settingKey]: fresh });
    return fresh;
  }

  function currentUser(req) {
    if (req._authUser === undefined) {
      const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      req._authUser = (token && verifyAuth(token)) || null;
    }
    return req._authUser;
  }

  // Bütün JSON cavablarından parolları çıxarır. İstisna: müəllim öz şagirdinin,
  // şagird isə girişdə özünün yazdığı parolu görür. Əsas admin (köməkçi yox) müəllim
  // siyahısında parolları görür: bu, sayt sahibinin qərarıdır.
  function scrubResponses(req, res, next) {
    const sendJson = res.json.bind(res);
    res.json = body => {
      if (body === null || typeof body !== 'object') return sendJson(body);
      const user = currentUser(req);
      const ownerSeesTeachers = !!user && user.role === 'admin' && user.id === 'super'
        && req.method === 'GET' && req.originalUrl.split('?')[0] === '/api/teachers';
      const isStudentLogin = req.originalUrl.split('?')[0] === '/api/student/login';
      const typed = isStudentLogin && req.body ? String(req.body.password || req.body.pin || '') : '';

      const text = JSON.stringify(body, function (key, value) {
        if (!SECRET_KEYS.has(key)) return value;
        if (key === 'password' && ownerSeesTeachers) return value;
        if ((key === 'password' || key === 'pin') && this.teacherId) {
          if (user && user.role === 'teacher' && this.teacherId === user.id) return value;
          if (typed && String(value) === typed) return value;
        }
        return undefined;
      });
      return sendJson(JSON.parse(text));
    };
    next();
  }

  const deny = (res, code, message) => res.status(code).json({ success: false, message });

  function guard(req, res, next) {
    const p = req.path.replace(/\/+$/, '').toLowerCase();
    const user = currentUser(req);
    const isAdmin = !!user && user.role === 'admin';
    const isTeacher = !!user && user.role === 'teacher';

    // Müəllim siyahısı və yeni müəllim əlavə etmək: yalnız admin
    if (p === '/api/teachers') {
      if (!isAdmin) return deny(res, user ? 403 : 401, 'Admin girişi tələb olunur.');
      return next();
    }

    // Müəllimin öz məlumatları və şagirdləri
    const own = p === '/api/teachers/change-password' || p === '/api/teachers/profile' || p === '/api/teachers/photo'
      || p === '/api/students' || p.startsWith('/api/students/')
      || (p === '/api/payments' && req.method === 'POST')
      || ((p === '/api/groups' || p.startsWith('/api/groups/') || p === '/api/assignments' || p.startsWith('/api/assignments/')) && req.method !== 'GET');

    if (own) {
      if (isAdmin) return next();
      if (!isTeacher) return deny(res, user ? 403 : 401, 'Müəllim girişi tələb olunur.');

      if (req.body && typeof req.body === 'object' && (req.body.teacherId !== undefined || p.startsWith('/api/teachers/'))) {
        req.body.teacherId = user.id;
      }

      const m = p.match(/^\/api\/(students|groups|assignments)\/([^/]+)/);
      if (m) {
        const id = decodeURIComponent(req.path.split('/')[3]);
        const record = (db.getDb()[m[1]] || []).find(x => x.id === id);
        if (record && record.teacherId && record.teacherId !== user.id) {
          return deny(res, 403, 'Bu qeyd başqa müəllimə aiddir.');
        }
      }
      if (p === '/api/payments') {
        const student = (db.getDb().students || []).find(s => s.id === (req.body || {}).studentId);
        if (!student || student.teacherId !== user.id) return deny(res, 403, 'Bu şagird sizə aid deyil.');
      }
      return next();
    }

    // Kurs kabineti: yalnız həmin kursun hesabı və ya işçisi
    const course = req.path.match(/^\/api\/course\/([^/]+)/i);
    if (course && !['login', 'register'].includes(course[1].toLowerCase())) {
      const mine = user && ['course', 'course_staff'].includes(user.role) && user.courseId === decodeURIComponent(course[1]);
      if (!isAdmin && !mine) return deny(res, user ? 403 : 401, 'Kurs girişi tələb olunur.');
    }
    next();
  }

  // Müəllimdirsə həmişə öz id-si, admindirsə istədiyi müəllim
  function ownTeacherId(req, asked) {
    const user = currentUser(req);
    return user && user.role === 'teacher' ? user.id : asked;
  }

  // Admin olmayanlara tənzimləmələrdən yalnız bunlar lazımdır
  function publicSettings(settings) {
    const s = settings || {};
    return { aiProvider: s.aiProvider, epointEnabled: !!s.epointEnabled, epointCurrency: s.epointCurrency };
  }

  return { secret, scrubResponses, guard, ownTeacherId, publicSettings };
};
