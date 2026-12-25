// Yazışma, AI, kitabxana və dəstək bölmələri: kim nəyi görə və yaza bilər.
// Valideynin hesabı yoxdur: linkindəki kodu X-Parent-Code başlığında göndərir.
const fs = require('fs');

module.exports = function createAccess({ db, verifyAuth, siblingIds }) {
  const deny = (res, code, message) => res.status(code).json({ success: false, message });

  function userOf(req) {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    return (token && verifyAuth(token)) || null;
  }

  function parentStudent(code) {
    const c = String(code || '').trim();
    if (!c) return null;
    // Daxili id yalnız kodu olmayan köhnə qeydlər üçün keçərlidir
    return (db.getDb().students || []).find(s =>
      s.studentCode === c || s.username === c || (!s.studentCode && !s.username && s.id === c)) || null;
  }

  function parentCode(req) {
    try { return decodeURIComponent(String(req.headers['x-parent-code'] || '')); } catch (e) { return ''; }
  }

  // Şagirdin öz qeydləri (bir neçə müəllimdə ola bilər)
  function ownIds(student) {
    const data = db.getDb();
    const ids = new Set(siblingIds(data, student.id));
    if (student.username) {
      (data.students || []).forEach(s => {
        if (s.username === student.username && s.password === student.password) ids.add(s.id);
      });
    }
    return [...ids];
  }

  // Sorğunu göndərən: { role, ids | teacherId }. Valideyn kodu varsa, valideyn sayılır.
  function actor(req) {
    const student = parentStudent(parentCode(req));
    if (student) return { role: 'parent', ids: ownIds(student) };
    const user = userOf(req);
    if (!user) return null;
    if (user.role === 'admin') return { role: 'admin' };
    if (user.role === 'teacher') return { role: 'teacher', teacherId: user.id };
    if (user.role === 'student') {
      const me = (db.getDb().students || []).find(s => s.id === user.id);
      return me ? { role: 'student', ids: ownIds(me) } : null;
    }
    return null;
  }

  function cleanUpload(req) {
    if (req.file) fs.unlink(req.file.path, () => {});
  }

  // Fayl yüklənməzdən əvvəl: heç olmasa tanınan istifadəçi olsun
  function known(req, res, next) {
    if (!actor(req)) return deny(res, 401, 'Giriş tələb olunur.');
    next();
  }

  function messages(req, res, next) {
    const who = actor(req);
    const isRead = req.method === 'GET';
    const data = isRead ? req.query : (req.body || {});
    const refuse = (code, text) => { cleanUpload(req); return deny(res, code, text); };

    if (!who) return refuse(401, 'Giriş tələb olunur.');
    if (who.role === 'admin') return next();

    const students = db.getDb().students || [];
    const student = data.studentId ? students.find(s => s.id === data.studentId) : null;

    if (who.role === 'teacher') {
      if (data.teacherId !== who.teacherId) return refuse(403, 'Bu yazışma sizə aid deyil.');
      if (student && student.teacherId !== who.teacherId) return refuse(403, 'Bu şagird sizə aid deyil.');
    } else {
      if (!student || !who.ids.includes(student.id)) return refuse(403, 'Bu yazışma sizə aid deyil.');
      if (data.channel !== who.role) return refuse(403, 'Bu yazışma sizə aid deyil.');
      if (data.groupId && data.groupId !== student.groupId) return refuse(403, 'Bu qrup sizə aid deyil.');
      if (!isRead && data.teacherId && data.teacherId !== student.teacherId) return refuse(403, 'Bu müəllim sizə aid deyil.');
    }

    if (!isRead) req.body.sender = who.role; // başqasının adından yazmaq olmaz
    next();
  }

  // Rola görə giriş; own: teacherId göndərilibsə, özününkü olmalıdır
  function roles(list, own) {
    return (req, res, next) => {
      const user = userOf(req);
      if (!user) return deny(res, 401, 'Giriş tələb olunur.');
      if (user.role === 'admin') return next();
      if (!list.includes(user.role)) return deny(res, 403, 'Bu əməliyyat üçün icazəniz yoxdur.');
      if (own && user.role === 'teacher') {
        const asked = req.method === 'GET' ? req.query.teacherId : (req.body || {}).teacherId;
        if (asked !== user.id) return deny(res, 403, 'Bu məlumat sizə aid deyil.');
      }
      next();
    };
  }

  function ownStudent(pick) {
    return (req, res, next) => {
      const user = userOf(req);
      if (!user) return deny(res, 401, 'Müəllim girişi tələb olunur.');
      if (user.role === 'admin') return next();
      const student = (db.getDb().students || []).find(s => s.id === pick(req));
      if (user.role !== 'teacher' || !student || student.teacherId !== user.id) {
        return deny(res, 403, 'Bu şagird sizə aid deyil.');
      }
      next();
    };
  }

  // Şagirdin qeydi: öz müəllimi, şagirdin özü və ya valideyni
  function studentRecord(pick) {
    return (req, res, next) => {
      const who = actor(req);
      if (!who) return deny(res, 401, 'Giriş tələb olunur.');
      const id = pick(req);
      const student = (db.getDb().students || []).find(s => s.id === id);
      const ok = who.role === 'admin' || (who.role === 'teacher' ? !!student && student.teacherId === who.teacherId : who.ids.includes(id));
      if (!ok) return deny(res, 403, 'Bu məlumat sizə aid deyil.');
      next();
    };
  }

  function ownGroup(pick) {
    return (req, res, next) => {
      const user = userOf(req);
      if (!user) return deny(res, 401, 'Müəllim girişi tələb olunur.');
      if (user.role === 'admin') return next();
      const group = (db.getDb().groups || []).find(g => g.id === pick(req));
      if (user.role !== 'teacher' || !group || group.teacherId !== user.id) return deny(res, 403, 'Bu qrup sizə aid deyil.');
      next();
    };
  }

  // Online otaq: müəllim öz qrupuna moderator, şagird iştirakçı kimi girir
  function onlineRoom(req, res, next) {
    const user = userOf(req);
    const student = user && user.role === 'student';
    return (student ? studentRecord(q => (q.body || {}).studentId) : ownGroup(q => (q.body || {}).groupId))(req, res, () => {
      req.body.role = student ? 'student' : 'teacher';
      next();
    });
  }

  function ownLibraryItem(req, res, next) {
    const user = userOf(req);
    if (!user) return deny(res, 401, 'Müəllim girişi tələb olunur.');
    if (user.role === 'admin') return next();
    const items = (db.getSettings() || {}).libraryItems;
    const item = (Array.isArray(items) ? items : []).find(x => x.id === req.params.id);
    if (user.role !== 'teacher' || (item && item.teacherId !== user.id)) return deny(res, 403, 'Bu material sizə aid deyil.');
    next();
  }

  function notifications(req, res, next) {
    const { role, id } = req.query;
    const who = actor(req);
    if (!who) return deny(res, 401, 'Giriş tələb olunur.');
    const ok = who.role === 'admin'
      || (who.role === 'teacher' && role === 'teacher' && id === who.teacherId)
      || (who.role === 'student' && role === 'student' && who.ids.includes(id))
      || (who.role === 'parent' && role === 'parent' && (id === parentCode(req) || who.ids.includes(id)));
    if (!ok) return deny(res, 403, 'Bu bildirişlər sizə aid deyil.');
    next();
  }

  // Köməkçi: AI yalnız tanınan istifadəçiyə. Digərləri pulsuz hazır cavab alır.
  function help(req, res, next) {
    const body = req.body || (req.body = {});
    const user = userOf(req);
    req.aiAllowed = false;
    if (body.role === 'parent') {
      req.aiAllowed = !!parentStudent(body.code);
      if (!req.aiAllowed) body.code = null;
    } else if (user && user.role === 'teacher') {
      Object.assign(body, { role: 'teacher', teacherId: user.id });
      req.aiAllowed = true;
    } else if (user && user.role === 'student') {
      Object.assign(body, { role: 'student', studentId: user.id });
      req.aiAllowed = true;
    } else {
      Object.assign(body, { teacherId: null, studentId: null, code: null });
    }
    next();
  }

  // Şagird və valideynə: qaralama getmir, düzgün cavab yalnız nəticə açıqlanandan sonra gedir
  // Müəllimin şərhi yalnız həmin sualı səhv edən şagirdə gedir
  function ownNotes(a, sub) {
    const notes = {};
    if (sub) (a.questions || []).forEach(q => {
      const text = (a.explanations || {})[q.id];
      const right = String((sub.answers || {})[q.id] || '').trim().toUpperCase() === String(q.correctAnswer || '').trim().toUpperCase();
      if (text && !right) notes[q.id] = text;
    });
    return notes;
  }

  function forStudent(list, subs) {
    return (list || []).filter(a => !a.isDraft).map(a => a.resultsPublished ? { ...a, explanations: ownNotes(a, (subs || []).find(s => s.assignmentId === a.id)) } : {
      ...a,
      questions: (a.questions || []).map(({ correctAnswer, explanation, answerFromKey, aiConfidence, aiUnsure, needsReview, checked, ...q }) => q),
      explanations: undefined
    });
  }

  // Açıqlanmamış nəticə: bal və düzgün cavab göstərilmir
  function hiddenResult(sub) {
    const { id, assignmentId, studentId, submittedAt, updatedAt, answers, handwritingImages, durationMinutes } = sub;
    return { id, assignmentId, studentId, submittedAt, updatedAt, answers, handwritingImages, durationMinutes, resultsPublished: false };
  }

  return { known, forStudent, hiddenResult, messages, roles, ownStudent, studentRecord, ownGroup, onlineRoom, ownLibraryItem, notifications, help };
};
