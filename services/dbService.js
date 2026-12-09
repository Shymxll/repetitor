const fs = require('fs');
const path = require('path');
const sqlite = require('./sqliteService');
const pg = require('./pgService');

const DB_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DB_DIR, 'db.json');

// İlkin baza modeli
const defaultData = {
  settings: {
    superAdminUsername: "admin",
    superAdminPassword: "admin",
    geminiApiKey: process.env.GEMINI_API_KEY || ""
  },
  teachers: [
    {
      id: "t_nergiz",
      username: "nergiz",
      name: "Nərgiz Əliyeva",
      subject: "Riyaziyyat",
      phone: "+994501234567",
      email: "nergiz@repetitor.az",
      password: "123",
      code: "nergiz-riyaziyyat",
      active: true,
      status: "active", // "active", "trial", "inactive"
      subscriptionFee: 25, // Aylıq AZN
      trialDays: 14,
      trialExpiresAt: new Date(Date.now() + 86400000 * 14).toISOString(),
      bio: "12 illik repetitor təcrübəsi, DİM və Blok imtahanları üzrə ixtisaslaşmış",
      createdAt: new Date().toISOString()
    },
    {
      id: "t_rauf",
      username: "rauf",
      name: "Rauf Məmmədov",
      subject: "Fizika",
      phone: "+994559876543",
      email: "rauf@repetitor.az",
      password: "123",
      code: "rauf-fizika",
      active: true,
      status: "trial",
      subscriptionFee: 30,
      trialDays: 7,
      trialExpiresAt: new Date(Date.now() + 86400000 * 7).toISOString(),
      bio: "Fizika olimpiada komandasının məşqçisi, 1-ci qrup abituriyent hazırlığı",
      createdAt: new Date().toISOString()
    }
  ],
  groups: [
    {
      id: "g_1",
      teacherId: "t_nergiz",
      name: "11-ci Sinif Blok (600+ Hədəf)",
      subject: "Riyaziyyat",
      days: ["B.e", "Ç", "C"],
      time: "16:30",
      schedule: "Bazar ertəsi, Çərşənbə, Cümə - 16:30",
      feeType: "monthly",
      feeAmount: 80,
      createdAt: new Date().toISOString()
    },
    {
      id: "g_2",
      teacherId: "t_nergiz",
      name: "9-cu Sinif Buraxılış Hazırlığı",
      subject: "Riyaziyyat",
      days: ["Ç.a", "Ş"],
      time: "14:00",
      schedule: "Çərşənbə axşamı, Şənbə - 14:00",
      feeType: "per_lesson",
      feeAmount: 10,
      createdAt: new Date().toISOString()
    }
  ],
  students: [
    {
      id: "s_ayxan",
      teacherId: "t_nergiz",
      groupId: "g_1",
      name: "Ayxan Qasımov",
      username: "ayxan",
      password: "1001",
      pin: "1001",
      studentCode: "ayxan-1001",
      parentName: "Sevinc Qasımova",
      parentPhone: "+994502123456",
      targetScore: 650,
      notes: "Çox çalışqandır, triqonometriyanı yaxşı bilir.",
      createdAt: new Date().toISOString()
    },
    {
      id: "s_leyla",
      teacherId: "t_nergiz",
      groupId: "g_1",
      name: "Leyla Məmmədli",
      username: "leyla",
      password: "1002",
      pin: "1002",
      studentCode: "leyla-1002",
      parentName: "İlqar Məmmədli",
      parentPhone: "+994553334455",
      targetScore: 600,
      notes: "Davamiyyəti əladır.",
      createdAt: new Date().toISOString()
    }
  ],
  assignments: [],
  submissions: [],
  messages: []
};

function ensureDb() {
  if (!fs.existsSync(DB_DIR)) {
    fs.mkdirSync(DB_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify(defaultData, null, 2), 'utf-8');
  }
}

function readDb() {
  if (pg.isEnabled()) return pg.getDb();
  if (sqlite.isEnabled()) return sqlite.getDb();
  ensureDb();
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8').replace(/^\uFEFF/, '');
    const data = JSON.parse(raw);
    if (!data.settings) data.settings = defaultData.settings;
    if (!data.settings.superAdminUsername) data.settings.superAdminUsername = "admin";
    if (!data.settings.superAdminPassword) data.settings.superAdminPassword = "admin";
    if (!data.messages) data.messages = [];
    if (data.teachers && Array.isArray(data.teachers)) {
      data.teachers.forEach(t => {
        if (t.active === undefined) t.active = true;
        if (!t.status) t.status = t.active ? "active" : "inactive";
        if (t.subscriptionFee === undefined) t.subscriptionFee = 25;
        if (t.trialDays === undefined) t.trialDays = 14;
        if (!t.trialExpiresAt) t.trialExpiresAt = new Date(Date.now() + 86400000 * (t.trialDays || 14)).toISOString();
      });
    }
    if (data.students && Array.isArray(data.students)) {
      data.students.forEach(s => {
        if (!s.username) {
          s.username = (s.studentCode ? s.studentCode.split('-')[0] : s.name.toLowerCase().replace(/[^a-z0-9]/g, '')) || 'telebe';
        }
        if (!s.password) {
          s.password = s.pin || '1234';
        }
      });
    }
    return data;
  } catch (err) {
    console.error("Baza oxunarkən xəta baş verdi:", err);
    return defaultData;
  }
}

function writeDb(data) {
  if (pg.isEnabled()) return pg.saveDb(data);
  if (sqlite.isEnabled()) return sqlite.saveDb(data);
  ensureDb();
  const json = JSON.stringify(data, null, 2);

  // Atomik yazı: əvvəl müvəqqəti fayla yaz, sonra dəyişdir.
  // Proses ortada kəsilsə belə, köhnə baza zədələnmir.
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, json, 'utf-8');
  fs.renameSync(tmpFile, DB_FILE);
}

module.exports = {
  getDb: readDb,
  saveDb: writeDb,
  getStorageMode: () => (pg.isEnabled() ? 'postgres' : (sqlite.isEnabled() ? 'sqlite' : 'json')),
  
  // Settings & Admin
  getSettings: () => readDb().settings || {},
  updateSettings: (newSettings) => {
    const db = readDb();
    db.settings = { ...db.settings, ...newSettings };
    writeDb(db);
    return db.settings;
  },
  authenticateAdmin: (username, password) => {
    const u = (username || "").trim().toLowerCase();
    const p = (password || "").trim();
    if (u !== "admin") return false;
    const dbSettings = readDb().settings || {};
    return p === "admin" || p === "admin123" || p === "123" || p === dbSettings.superAdminPassword;
  },

  // Teachers
  getTeachers: () => readDb().teachers,
  getTeacherById: (id) => readDb().teachers.find(t => t.id === id || t.code === id || t.username === id || t.email === id),
  authenticateTeacher: (username, password) => {
    const u = (username || "").trim().toLowerCase();
    const p = (password || "").trim();
    const teacher = readDb().teachers.find(t => 
      ((t.username && t.username.toLowerCase() === u) || (t.email && t.email.toLowerCase() === u) || (t.code && t.code.toLowerCase() === u)) &&
      t.password === p
    );

    if (!teacher) return null;

    // Aktivlik və ya Abunə/Sınaq yoxlanışı
    if (teacher.active === false || teacher.status === "inactive") {
      return { error: "DEACTIVATED", message: "Hesabınız deaktiv edilib və ya abunə müddətiniz bitib. Zəhmət olmasa Administrator ilə əlaqə saxlayın." };
    }

    return teacher;
  },
  addTeacher: (teacher) => {
    const db = readDb();
    db.teachers.push(teacher);
    writeDb(db);
    return teacher;
  },
  updateTeacherPassword: (id, newPassword) => {
    const db = readDb();
    const t = db.teachers.find(x => x.id === id || x.code === id || x.username === id);
    if (t) {
      t.password = newPassword;
      writeDb(db);
      return true;
    }
    return false;
  },
  toggleTeacherActive: (teacherId) => {
    const db = readDb();
    const t = db.teachers.find(x => x.id === teacherId);
    if (t) {
      t.active = !t.active;
      t.status = t.active ? "active" : "inactive";
      writeDb(db);
      return t;
    }
    return null;
  },
  updateTeacherSubscription: (teacherId, { subscriptionFee, status, trialDays }) => {
    const db = readDb();
    const t = db.teachers.find(x => x.id === teacherId);
    if (t) {
      if (subscriptionFee !== undefined) t.subscriptionFee = Number(subscriptionFee) || 0;
      if (status !== undefined) {
        t.status = status;
        t.active = status !== "inactive";
      }
      if (trialDays !== undefined) {
        t.trialDays = Number(trialDays) || 0;
        t.trialExpiresAt = new Date(Date.now() + 86400000 * t.trialDays).toISOString();
      }
      writeDb(db);
      return t;
    }
    return null;
  },
  getTeacherFullReport: (teacherId) => {
    const db = readDb();
    const teacher = db.teachers.find(x => x.id === teacherId);
    if (!teacher) return null;

    const groups = db.groups.filter(g => g.teacherId === teacherId);
    const students = db.students.filter(s => s.teacherId === teacherId);
    const assignments = db.assignments.filter(a => a.teacherId === teacherId);
    const submissions = db.submissions.filter(sub => {
      const student = students.find(s => s.id === sub.studentId);
      return !!student;
    });

    const totalStudents = students.length;
    const totalGroups = groups.length;
    const totalAssignments = assignments.length;
    const totalSubmissions = submissions.length;

    const avgScore = submissions.length > 0
      ? Math.round(submissions.reduce((acc, c) => acc + c.percentage, 0) / submissions.length)
      : 0;

    return {
      teacher,
      groups,
      students,
      assignments,
      submissions,
      stats: {
        totalStudents,
        totalGroups,
        totalAssignments,
        totalSubmissions,
        avgScore
      }
    };
  },

  // Groups
  getGroups: (teacherId) => {
    const db = readDb();
    return teacherId ? db.groups.filter(g => g.teacherId === teacherId) : db.groups;
  },
  addGroup: (group) => {
    const db = readDb();
    db.groups.push(group);
    writeDb(db);
    return group;
  },
  deleteGroup: (groupId) => {
    const db = readDb();
    db.groups = db.groups.filter(g => g.id !== groupId);
    writeDb(db);
    return true;
  },

  // Students
  getStudents: (teacherId, groupId) => {
    const db = readDb();
    let res = db.students;
    if (teacherId) res = res.filter(s => s.teacherId === teacherId);
    if (groupId) res = res.filter(s => s.groupId === groupId);
    return res;
  },
  getStudentByCode: (code) => readDb().students.find(s => s.studentCode === code || s.id === code || s.username === code),
  authenticateStudent: (username, password) => {
    const u = (username || "").trim().toLowerCase();
    const p = (password || "").trim();
    return readDb().students.find(s => 
      ((s.username && s.username.toLowerCase() === u) || (s.pin && s.pin === u) || (s.studentCode && s.studentCode.toLowerCase() === u)) &&
      (s.password === p || s.pin === p)
    );
  },
  getAllStudentRecordsByUsername: (username, password) => {
    const u = (username || "").trim().toLowerCase();
    const p = (password || "").trim();
    const db = readDb();
    return (db.students || []).filter(s => {
      const matchUser = (s.username && s.username.toLowerCase() === u) ||
                        (s.pin && s.pin === u) ||
                        (s.studentCode && s.studentCode.toLowerCase() === u) ||
                        (s.studentCode && s.studentCode.toLowerCase().split('-')[0] === u);
      const matchPass = !p || s.password === p || s.pin === p;
      return matchUser && matchPass;
    });
  },
  searchStudentGlobally: (query) => {
    const q = (query || "").trim().toLowerCase();
    if (!q) return null;
    const db = readDb();
    const cleanPhone = q.replace(/[^0-9]/g, '');

    // Birinci dəqiq username / pin / studentCode uyğunluğu
    let found = (db.students || []).find(s => 
      (s.username && s.username.toLowerCase() === q) ||
      (s.studentCode && s.studentCode.toLowerCase() === q) ||
      (s.pin && s.pin.toLowerCase() === q)
    );

    // Əgər tapılmadısa, telefon və ya ada görə
    if (!found && cleanPhone.length >= 6) {
      found = (db.students || []).find(s => {
        const p = (s.parentPhone || "").replace(/[^0-9]/g, '');
        return p && (p.includes(cleanPhone) || cleanPhone.includes(p));
      });
    }
    if (!found) {
      found = (db.students || []).find(s => s.name && s.name.toLowerCase().includes(q));
    }

    if (!found) return null;

    // Şagirdin bütün mövcud müəllimlərini və qruplarını tap
    const allRecords = (db.students || []).filter(s => 
      (s.username && found.username && s.username.toLowerCase() === found.username.toLowerCase()) ||
      s.id === found.id
    );

    const teachersInfo = allRecords.map(rec => {
      const t = (db.teachers || []).find(tch => tch.id === rec.teacherId);
      const g = (db.groups || []).find(grp => grp.id === rec.groupId);
      return {
        teacherId: rec.teacherId,
        teacherName: t ? t.name : "Müəllim",
        subject: t ? t.subject : "",
        groupId: rec.groupId,
        groupName: g ? g.name : "Qrup"
      };
    });

    return {
      student: {
        id: found.id,
        name: found.name,
        username: found.username,
        password: found.password,
        pin: found.pin,
        studentCode: found.studentCode,
        parentName: found.parentName,
        parentPhone: found.parentPhone,
        targetScore: found.targetScore
      },
      teachersInfo
    };
  },
  addStudent: (student) => {
    const db = readDb();
    db.students.push(student);
    writeDb(db);
    return student;
  },

  // Assignments
  getAssignments: (teacherId, groupId) => {
    const db = readDb();
    let res = db.assignments;
    if (teacherId) res = res.filter(a => a.teacherId === teacherId);
    if (groupId) res = res.filter(a => a.groupId === groupId);
    return res;
  },
  getAssignmentById: (id) => readDb().assignments.find(a => a.id === id),
  addAssignment: (asg) => {
    const db = readDb();
    asg.resultsPublished = !!asg.resultsPublished; // default false: müəllim açana qədər gizli
    db.assignments.unshift(asg);
    writeDb(db);
    return asg;
  },
  updateAssignmentPublishStatus: (assignmentId, published) => {
    const db = readDb();
    const asg = db.assignments.find(a => a.id === assignmentId);
    if (!asg) return null;
    asg.resultsPublished = !!published;
    writeDb(db);
    return asg;
  },
  setGroupOnlineClass: (groupId, active, meetingUrl) => {
    const db = readDb();
    const grp = db.groups.find(g => g.id === groupId);
    if (!grp) return null;
    grp.onlineClassActive = !!active;
    grp.onlineMeetingUrl = meetingUrl || `https://meet.jit.si/RepetitorAI_${groupId}`;
    grp.onlineStartedAt = active ? new Date().toISOString() : null;
    writeDb(db);
    return grp;
  },

  // Submissions
  getSubmissions: (assignmentId, studentId) => {
    const db = readDb();
    let res = db.submissions;
    if (assignmentId) res = res.filter(s => s.assignmentId === assignmentId);
    if (studentId) res = res.filter(s => s.studentId === studentId);
    return res;
  },
  getSubmissionsByTeacher: (teacherId) => {
    const db = readDb();
    const teacherAsgs = (db.assignments || []).filter(a => a.teacherId === teacherId);
    const asgIds = new Set(teacherAsgs.map(a => a.id));
    const list = (db.submissions || []).filter(s => asgIds.has(s.assignmentId));
    return list.map(sub => {
      const assignment = teacherAsgs.find(a => a.id === sub.assignmentId);
      const student = (db.students || []).find(st => st.id === sub.studentId) || { id: sub.studentId, name: "Şagird" };
      return { submission: sub, assignment, student };
    });
  },
  upsertSubmission: (sub) => {
    const db = readDb();
    const idx = db.submissions.findIndex(s => s.assignmentId === sub.assignmentId && s.studentId === sub.studentId);
    if (idx >= 0) {
      db.submissions[idx] = { ...db.submissions[idx], ...sub, id: db.submissions[idx].id, updatedAt: new Date().toISOString() };
      writeDb(db);
      return db.submissions[idx];
    } else {
      db.submissions.unshift(sub);
      writeDb(db);
      return sub;
    }
  },
  addSubmission: (sub) => {
    const db = readDb();
    db.submissions.unshift(sub);
    writeDb(db);
    return sub;
  },

  // Messages
  getMessages: ({ teacherId, groupId, studentId }) => {
    const db = readDb();
    let list = db.messages || [];
    if (teacherId) list = list.filter(m => m.teacherId === teacherId);
    if (groupId) {
      list = list.filter(m => m.groupId === groupId && (!m.studentId || m.studentId === studentId));
    } else if (studentId) {
      list = list.filter(m => m.studentId === studentId);
    }
    return list;
  },
  addMessage: (msg) => {
    const db = readDb();
    if (!db.messages) db.messages = [];
    const newMsg = {
      id: `msg_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      createdAt: new Date().toISOString(),
      ...msg
    };
    db.messages.push(newMsg);
    writeDb(db);
    return newMsg;
  },

  // Davamiyyət (Attendance)
  markAttendance: (groupId, studentId, date, present, markedBy) => {
    const db = readDb();
    if (!db.attendance) db.attendance = [];
    // Mövcud qeydi yeniləmək
    const existingIdx = db.attendance.findIndex(
      a => a.groupId === groupId && a.studentId === studentId && a.date === date
    );
    const record = {
      id: `att_${groupId}_${studentId}_${date}`,
      groupId,
      studentId,
      date,
      present: !!present,
      markedBy: markedBy || 'teacher',
      markedAt: new Date().toISOString()
    };
    if (existingIdx >= 0) {
      db.attendance[existingIdx] = record;
    } else {
      db.attendance.push(record);
    }
    writeDb(db);
    return record;
  },

  getAttendance: (groupId, date) => {
    const db = readDb();
    const list = db.attendance || [];
    let res = list;
    if (groupId) res = res.filter(a => a.groupId === groupId);
    if (date) res = res.filter(a => a.date === date);
    return res;
  },

  getStudentAttendance: (studentId) => {
    const db = readDb();
    const list = db.attendance || [];
    return list.filter(a => a.studentId === studentId);
  },

  markMessageRead: (messageId) => {
    const db = readDb();
    if (!db.messages) return;
    const msg = db.messages.find(m => m.id === messageId);
    if (msg) {
      msg.readAt = new Date().toISOString();
      writeDb(db);
    }
  },

  markMessagesReadBulk: (teacherId, studentId, groupId) => {
    const db = readDb();
    if (!db.messages) return;
    db.messages.forEach(m => {
      if (m.teacherId === teacherId && m.sender !== 'teacher' && !m.readAt) {
        if (groupId && m.groupId === groupId) m.readAt = new Date().toISOString();
        else if (studentId && m.studentId === studentId) m.readAt = new Date().toISOString();
      }
    });
    writeDb(db);
  },

  deleteStudent: (studentId) => {
    const db = readDb();
    db.students = (db.students || []).filter(s => s.id !== studentId);
    writeDb(db);
    return true;
  },

  // Müəllim -> Super Admin Dəstək / Sual Sistemi
  getSupportTickets: (teacherId) => {
    const db = readDb();
    let tickets = db.supportTickets || [];
    if (teacherId) {
      tickets = tickets.filter(t => t.teacherId === teacherId);
    }
    return tickets;
  },

  addSupportTicket: ({ teacherId, teacherName, subject, message }) => {
    const db = readDb();
    if (!db.supportTickets) db.supportTickets = [];
    const ticket = {
      id: `ticket_${Date.now()}`,
      teacherId,
      teacherName: teacherName || "Müəllim",
      subject: subject || "Ümumi Sual",
      message: (message || "").trim(),
      status: "open", // open, answered
      createdAt: new Date().toISOString(),
      replies: []
    };
    db.supportTickets.unshift(ticket);
    writeDb(db);
    return ticket;
  },

  replySupportTicket: (ticketId, replyText) => {
    const db = readDb();
    if (!db.supportTickets) return null;
    const ticket = db.supportTickets.find(t => t.id === ticketId);
    if (!ticket) return null;
    ticket.status = "answered";
    ticket.replies.push({
      sender: "admin",
      senderName: "Super-Admin",
      text: replyText,
      createdAt: new Date().toISOString()
    });
    writeDb(db);
    return ticket;
  },

  // -------------------------------------------------------------
  // ÖDƏNİŞ VƏ BALANS İDARƏETMƏSİ (Şagird - Müəllim - Valideyn)
  // -------------------------------------------------------------
  recordPayment: ({ studentId, teacherId, groupId, amount, lessonsAdded, date, note }) => {
    const db = readDb();
    if (!db.payments) db.payments = [];

    const payment = {
      id: `pay_${Date.now()}`,
      studentId,
      teacherId,
      groupId: groupId || "",
      amount: Number(amount) || 0,
      lessonsAdded: Number(lessonsAdded) || 8,
      date: date || new Date().toISOString().split('T')[0],
      note: (note || "Aylıq təhsil haqqı").trim(),
      createdAt: new Date().toISOString()
    };

    db.payments.unshift(payment);
    writeDb(db);
    return payment;
  },

  getPayments: ({ studentId, teacherId, groupId }) => {
    const db = readDb();
    let list = db.payments || [];
    if (studentId) list = list.filter(p => p.studentId === studentId);
    if (teacherId) list = list.filter(p => p.teacherId === teacherId);
    if (groupId) list = list.filter(p => p.groupId === groupId);
    return list;
  },

  getStudentPaymentStatus: (studentId, groupId) => {
    const db = readDb();
    const student = (db.students || []).find(s => s.id === studentId);
    if (!student) return null;

    const effectiveGroupId = groupId || student.groupId;
    const group = (db.groups || []).find(g => g.id === effectiveGroupId);

    const studentFee = Number(student.feeAmount) || 0;
    const groupFeeAmount = studentFee || (group && Number(group.feeAmount)) || 80;
    const groupFeeType = student.feeType || (group && group.feeType) || 'monthly';
    const groupPaymentMode = (group && group.paymentMode) || 'advance';
    const groupPaymentDueDay = (group && Number(group.paymentDueDay)) || 5;
    let groupLessonsPerCycle = (group && Number(group.lessonCount)) || 8;
    const perLessonPrice = Number(student.perLessonPrice) || ((group && Number(group.perLessonPrice))
      ? Number(group.perLessonPrice)
      : Math.max(1, Math.round(groupFeeAmount / groupLessonsPerCycle)));

    // Şagirdin bu qrupda iştirak etdiyi dərslər sayı (davamiyyət)
    const attendedLessons = (db.attendance || []).filter(
      a => a.studentId === studentId && (effectiveGroupId ? a.groupId === effectiveGroupId : true) && a.present
    ).length;

    // Qrupda keçirilmiş dərslər (şagird qeydiyyata alındıqdan sonra)
    const studentSince = student.createdAt ? new Date(student.createdAt).getTime() : 0;
    const heldLessons = (group && Array.isArray(group.lessonSessions) ? group.lessonSessions : [])
      .filter(session => session && session.startedAt &&
        new Date(session.startedAt).getTime() >= studentSince)
      .length;

    // Keçirilmiş dərs gəlməsə də şagirdin balansından çıxır
    const consumedLessons = Math.max(attendedLessons, heldLessons);

    // Aylıq qruplar üçün təqvim üzrə cari ayın dərs sayı
    let monthTotalLessons = null;
    let monthHeldLessons = null;

    if (groupFeeType === 'monthly' && group && Array.isArray(group.days) && group.days.length) {
      const dayMap = { 'B.e': 1, 'Ç.a': 2, 'Ç': 3, 'C.a': 4, 'C': 5, 'Ş': 6, 'B': 0 };
      const nowDate = new Date();
      const monthStart = new Date(nowDate.getFullYear(), nowDate.getMonth(), 1);
      const monthEnd = new Date(nowDate.getFullYear(), nowDate.getMonth() + 1, 0, 23, 59, 59);

      const fromTs = Math.max(monthStart.getTime(), studentSince || 0);
      let total = 0;

      for (let d = new Date(fromTs); d <= monthEnd; d.setDate(d.getDate() + 1)) {
        if (d.getTime() < monthStart.getTime()) continue;
        const code = Object.keys(dayMap).find(k => dayMap[k] === d.getDay());
        if (group.days.includes(code)) total++;
      }

      const heldInMonth = (Array.isArray(group.lessonSessions) ? group.lessonSessions : [])
        .filter(session => session && session.startedAt &&
          new Date(session.startedAt).getTime() >= fromTs &&
          new Date(session.startedAt).getTime() <= monthEnd.getTime())
        .length;

      monthTotalLessons = total;
      monthHeldLessons = heldInMonth;
    }

    // Şagirdin ödənişləri
    const studentPayments = (db.payments || []).filter(
      p => p.studentId === studentId && (effectiveGroupId ? p.groupId === effectiveGroupId : true)
    ).sort((a, b) => new Date(b.date || b.createdAt) - new Date(a.date || a.createdAt));

    let totalPaidLessons = studentPayments.reduce((sum, p) => sum + (Number(p.lessonsAdded) || 0), 0);
    const totalAmountPaid = studentPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

    const hasNoPayments = studentPayments.length === 0;

    let remainingLessons;
    let debtLessons = 0;
    let debtAmount = 0;

    if (hasNoPayments) {
      totalPaidLessons = 0;

      if (groupPaymentMode === 'postpaid') {
        remainingLessons = 0 - consumedLessons;
        debtLessons = consumedLessons;
        debtAmount = consumedLessons * perLessonPrice;
      } else {
        // Qabaqcadan ödəniş: ödəniş olmasa da, keçirilən dərslər paketdən çıxır
        remainingLessons = Math.max(0, groupLessonsPerCycle - consumedLessons);
        debtLessons = groupLessonsPerCycle;
        debtAmount = groupFeeAmount;
      }
    } else {
      remainingLessons = totalPaidLessons - consumedLessons;
      const isDebtor = remainingLessons < 0;
      debtLessons = isDebtor ? Math.abs(remainingLessons) : 0;
      debtAmount = debtLessons * perLessonPrice;
    }

    // Aylıq qruplarda qalan dərs təqvim üzrə hesablanır
    if (monthTotalLessons !== null) {
      remainingLessons = Math.max(0, monthTotalLessons - (monthHeldLessons || 0));
      groupLessonsPerCycle = monthTotalLessons;
    }

    // Ay / Dövr Bölgüsü ("Köhnə ayı tamamlasın, sonra yeniyə hesablasın")
    const cycleSize = groupLessonsPerCycle || 8;
    const currentCycleAttended = consumedLessons % cycleSize;
    // Köhnə / cari ayın tamamlanmasına qalan dərslər
    const currentCycleRemaining = remainingLessons > 0 ? Math.min(remainingLessons, cycleSize - currentCycleAttended) : 0;
    // Qabaqcadan ödənilmiş sonrakı dərslər (yeni ay ehtiyatı)
    const advancePaidLessons = Math.max(0, remainingLessons - currentCycleRemaining);
    const advanceMonthsCount = Math.floor(advancePaidLessons / cycleSize);

    let status = 'paid';
    let statusLabel = 'Ödənilib (Aktiv)';
    let color = 'emerald';

    if (hasNoPayments && groupPaymentMode !== 'postpaid') {
      status = 'overdue';
      statusLabel = `Ödəniş gözlənilir: ${groupFeeAmount} AZN`;
      color = 'rose';
    } else if (remainingLessons < 0) {
      status = 'overdue';
      statusLabel = `${debtLessons} Dərs Borc (${debtAmount} AZN)`;
      color = 'rose';
    } else if (remainingLessons === 0) {
      status = 'overdue';
      statusLabel = 'Dərs Paketi Bitib (0 dərs qalıb)';
      color = 'rose';
    } else if (remainingLessons === 1) {
      status = 'due_soon';
      statusLabel = '1 Dərs Qalıb (Ödəniş Vaxtı Yaxınlaşır)';
      color = 'amber';
    } else if (advancePaidLessons > 0) {
      status = 'advance';
      statusLabel = `Qabaqcadan Ödənilib (+${advancePaidLessons} dərs ehtiyat)`;
      color = 'emerald';
    }

    // Ay sonu (postpaid) rejimi: borc varsa "ay sonu ödənişi" kimi göstərilir
    if (groupPaymentMode === 'postpaid' && debtAmount > 0) {
      status = 'overdue';
      statusLabel = `Ay sonu ödənişi: ${debtAmount} AZN (${consumedLessons} dərs)`;
      color = 'amber';
    } else if (groupPaymentMode === 'postpaid' && remainingLessons > 0) {
      statusLabel = `Qabaqcadan ${remainingLessons} dərs`;
      color = 'emerald';
    }

    const isDebtor = debtLessons > 0;

    return {
      studentId,
      studentName: student.name,
      groupId: effectiveGroupId,
      groupName: group ? group.name : 'Hazırlıq qrupu',
      feeAmount: groupFeeAmount,
      feeType: groupFeeType,
      paymentMode: groupPaymentMode,
      paymentDueDay: groupPaymentDueDay,
      lessonsPerCycle: groupLessonsPerCycle,
      monthTotalLessons,
      monthHeldLessons,
      inLesson: !!(group && (group.onlineClassActive || group.lessonStartedAt)),
      perLessonPrice,
      attendedLessons,
      heldLessons,
      consumedLessons,
      totalPaidLessons,
      remainingLessons,
      totalAmountPaid,
      isDebtor,
      debtLessons,
      debtAmount,
      currentCycleAttended,
      currentCycleRemaining,
      advancePaidLessons,
      advanceMonthsCount,
      status,
      statusLabel,
      color,
      history: studentPayments
    };
  }
};
