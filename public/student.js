let currentStudentData = null;
let activeAssignment = null;
let startTime = null;
let currentQuestionForCanvas = null;
let handwritingStorage = {};
let isDrawing = false;
let canvasCtx = null;
let isChatOpen = false;
let selectedEnrollmentId = 'all'; // 'all' və ya konkret studentId/enrollment

// Taymer dəyişənləri
let timerInterval = null;
let timeRemainingSeconds = 0;

document.addEventListener('DOMContentLoaded', () => {
  if (window.lucide) lucide.createIcons();
  initDrawingCanvas();

  const studentToken = localStorage.getItem('student_token');
  if (studentToken) localStorage.setItem('auth_token', studentToken);

  const saved = sessionStorage.getItem('repetitor_student');
  if (saved && localStorage.getItem('auth_token')) {
    try {
      currentStudentData = JSON.parse(saved);
      showDashboard();
      if (currentStudentData.student && currentStudentData.student.username && currentStudentData.student.password) {
        loginWithCredentials(currentStudentData.student.username, currentStudentData.student.password);
      }
    } catch (e) {
      sessionStorage.removeItem('repetitor_student');
    }
  }

  const urlParams = new URLSearchParams(window.location.search);
  const pinParam = urlParams.get('pin');
  if (pinParam) {
    document.getElementById('studentPasswordInput').value = pinParam;
    loginWithCredentials(pinParam, pinParam);
  }
});

async function handleStudentLogin(e) {
  e.preventDefault();
  const username = document.getElementById('studentUsernameInput').value.trim();
  const password = document.getElementById('studentPasswordInput').value.trim();
  await loginWithCredentials(username, password);
}

async function loginWithCredentials(username, password) {
  if (!username || !password) {
    alert("Zəhmət olmasa nikneym və parolu daxil edin!");
    return;
  }

  try {
    const res = await fetch('/api/student/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });

    const data = await res.json();
    if (data.success) {
      currentStudentData = data;
      sessionStorage.setItem('repetitor_student', JSON.stringify(currentStudentData));
      if (data.token) {
        localStorage.setItem('auth_token', data.token);
        localStorage.setItem('student_token', data.token);
      }
      showDashboard();
    } else {
      alert(data.message || "Nikneym və ya parol yanlışdır!");
    }
  } catch (e) {
    alert("Xəta baş verdi: " + e.message);
  }
}

let studentRefreshTimer = null;

// Yüngül yenilənmə: 5 dəqiqədə bir + taba qayıdanda.
// Canlı dərs aktivdirsə, 60 saniyədə bir yoxlanır.
async function refreshStudentData() {
  const s = currentStudentData && currentStudentData.student;
  if (!s || !s.username || !s.password) return;
  if (document.hidden) return;

  try {
    const res = await fetch('/api/student/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: s.username, password: s.password })
    });
    const data = await res.json();
    if (!data.success) return;

    currentStudentData = data;
    if (data.token) localStorage.setItem('student_token', data.token);
    sessionStorage.setItem('repetitor_student', JSON.stringify(currentStudentData));

    if (typeof renderAssignmentsList === 'function') renderAssignmentsList();
    if (typeof checkOnlineClassAndAttendance === 'function') checkOnlineClassAndAttendance(data.enrollments || []);
  } catch (e) { /* sus */ }
}

function startStudentRefresh() {
  if (studentRefreshTimer) return;

  studentRefreshTimer = setInterval(() => {
    if (window.currentLiveOnlineEnr) refreshStudentData();
  }, 60000);

  setInterval(refreshStudentData, 10 * 60 * 1000);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshStudentData();
  });

  window.addEventListener('focus', refreshStudentData);
}

function showDashboard() {
  document.getElementById('pinScreen').classList.add('hidden');
  document.getElementById('solveScreen').classList.add('hidden');
  document.getElementById('resultScreen').classList.add('hidden');
  document.getElementById('studentChatScreen').classList.add('hidden');
  document.getElementById('countdownTimerBar').classList.add('hidden');
  document.getElementById('dashboardScreen').classList.remove('hidden');

  loadStudentMail();
  startStudentRefresh();

  isChatOpen = false;
  if (timerInterval) clearInterval(timerInterval);

  const s = currentStudentData.student;
  let enrollments = currentStudentData.enrollments || [];
  if (enrollments.length === 0 && currentStudentData.teacher) {
    enrollments = [{
      studentId: s.id,
      teacherId: s.teacherId,
      groupId: s.groupId,
      teacher: currentStudentData.teacher,
      group: currentStudentData.group,
      assignments: currentStudentData.assignments || [],
      submissions: currentStudentData.submissions || []
    }];
  }

  window.__studentId = s.id;
  const portalEl = document.getElementById('studentPortalTitle');
  if (portalEl) {
    const lastChar = String(s.name || '').trim().slice(-1).toLowerCase();
    const suffix = /[aeiouıöüə]/.test(lastChar) ? 'nın' : 'ın';
    portalEl.innerText = `${s.name}${suffix} portalı`;
  }

  loadFunStats();

  const monthCard = document.getElementById('studentMonthCard');
  const monthList = document.getElementById('studentMonthList');
  if (monthCard && monthList) {
    const rows = enrollments.map(e => {
      const pay = e.paymentStatus || {};
      const total = Number(pay.monthTotalLessons) || Number(pay.lessonsPerCycle) || 8;
      const done = pay.monthTotalLessons !== undefined && pay.monthTotalLessons !== null
        ? Number(pay.monthHeldLessons) || 0
        : Math.max(0, total - (Number(pay.remainingLessons) || 0));
      const left = Math.max(0, total - done);
      return `<div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-indigo-50/60 border border-indigo-100">
        <span class="font-bold text-indigo-900">${e.teacher.subject}</span>
        <span class="text-[11px] text-slate-600">${done}/${total} bitib${pay.inLesson ? ' · 🎥 gedir' : ''} · <b>${left}</b> qalıb</span>
      </div>`;
    }).join('');

    if (rows) {
      monthList.innerHTML = rows;
      monthCard.classList.remove('hidden');
    } else {
      monthCard.classList.add('hidden');
    }
  }

  const countBadge = document.getElementById('enrollmentCountBadge');
  if (countBadge) countBadge.innerText = `${enrollments.length} fənn / müəllim`;

  // MƏNİM MÜƏLLİMLƏRİM VƏ QRUPLARIM KARTLARI
  const teacherCardsGrid = document.getElementById('studentTeacherCardsGrid');
  if (teacherCardsGrid) {
    teacherCardsGrid.innerHTML = enrollments.map(e => {
      const submittedIds = new Set((currentStudentData.submissions || [])
        .filter(s => s.studentId === e.studentId || !s.studentId)
        .map(s => s.assignmentId));

      const activeCount = (e.assignments || []).filter(a => !submittedIds.has(a.id) && !a.resultsPublished).length;
      const doneCount = (e.assignments || []).length - activeCount;
      const isSelected = selectedEnrollmentId === e.studentId;

      const asgLabel = activeCount > 0
        ? `📋 ${activeCount} aktiv tapşırıq mövcuddur`
        : (doneCount > 0 ? `✅ Bitmiş tapşırıqlar: ${doneCount}` : '📋 Tapşırıq yoxdur');

      return `
        <div class="p-4 bg-white rounded-2xl border-2 ${isSelected ? 'border-indigo-600 bg-indigo-50/20 shadow-md' : 'border-slate-200 shadow-sm'} transition hover:border-indigo-300 flex flex-col justify-between space-y-3">
          <div>
            <div class="flex items-center justify-between">
              <span class="text-[10px] font-bold bg-indigo-50 text-indigo-700 px-2.5 py-1 rounded-lg border border-indigo-100 uppercase tracking-wider">
                📚 ${e.teacher.subject}
              </span>
              <span class="text-[11px] text-slate-500 font-semibold bg-slate-100 px-2 py-0.5 rounded-md">
                ${e.group ? e.group.name : 'Qrup'}
              </span>
            </div>
            <h3 class="font-extrabold text-slate-900 text-sm mt-2 flex items-center">
              <span class="w-6 h-6 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center text-xs font-bold mr-1.5">
                ${e.teacher.name.charAt(0)}
              </span>
              ${e.teacher.name}
            </h3>
            <p class="text-[11px] text-slate-500 mt-1">${asgLabel}</p>
            ${(() => {
              const pay = e.paymentStatus || {};
              const total = Number(pay.monthTotalLessons) || Number(pay.lessonsPerCycle) || 0;
              if (!total) return '';
              const done = pay.monthTotalLessons !== undefined && pay.monthTotalLessons !== null
                ? Number(pay.monthHeldLessons) || 0
                : Math.max(0, total - (Number(pay.remainingLessons) || 0));
              const left = Math.max(0, total - done);
              return `<p class="text-[11px] font-semibold text-indigo-700 mt-0.5">📅 Bu ay: ${done}/${total} bitib${pay.inLesson ? ' · 🎥 gedir' : ''} · ${left} qalıb</p>`;
            })()}
          </div>

          <div class="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100">
            <button onclick="selectSubject('${e.studentId}')" class="py-2 px-2.5 ${isSelected ? 'bg-indigo-600 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'} ${activeCount > 0 ? 'ring-2 ring-rose-400 animate-pulse' : ''} rounded-xl text-xs font-bold transition flex items-center justify-center space-x-1">
              <span>📝 Tapşırıqlar</span>
            </button>
            <button onclick="openStudentLibrary('${e.teacherId}')" class="py-2 px-2.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-bold transition flex items-center justify-center space-x-1">
              <span>📚 Kitabxana</span>
            </button>
            <button onclick="openChatWithTeacher('${e.teacherId}', '${e.studentId}', '${e.groupId}')" class="py-2 px-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold transition flex items-center justify-center space-x-1">
              <span>💬 Sual Yaz</span>
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  // Fənn çipləri
  const subjectsBar = document.getElementById('studentSubjectsBar');
  const chipsContainer = document.getElementById('subjectsChipsContainer');
  if (subjectsBar && chipsContainer && enrollments.length > 1) {
    subjectsBar.classList.remove('hidden');
    chipsContainer.innerHTML = `
      <button onclick="selectSubject('all')" id="subjectChip_all" class="subject-chip px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap ${selectedEnrollmentId === 'all' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}">
        🌟 Bütün Fənlər
      </button>
      ${enrollments.map(e => `
        <button onclick="selectSubject('${e.studentId}')" id="subjectChip_${e.studentId}" class="subject-chip px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap flex items-center space-x-1 ${selectedEnrollmentId === e.studentId ? 'bg-indigo-600 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}">
          <span>📚 ${e.teacher.subject}</span>
        </button>
      `).join('')}
    `;
    setupChatTeacherSelect(enrollments);
  }

  document.getElementById('btnOpenStudentChat').classList.remove('hidden');

  renderAssignmentsList();
  renderResultsHistory();
  checkOnlineClassAndAttendance(enrollments);
  if (typeof window.loadStudentLessonCard === 'function') window.loadStudentLessonCard();
  if (typeof window.loadStudentEvaluations === 'function') window.loadStudentEvaluations();
  if (typeof window.loadStudentAds === 'function') window.loadStudentAds();
  loadStudentNotifications();
  if (window.lucide) lucide.createIcons();

  if (!window.studentEventSource && window.EventSource && currentStudentData.student) {
    window.studentEventSource = new EventSource(`/api/events?role=student&studentId=${encodeURIComponent(currentStudentData.student.id)}`);
    window.studentEventSource.addEventListener('mail', () => {
      loadStudentMail();
      loadStudentNotifications();
    });
  }
}

function goHome() {
  if (currentStudentData && currentStudentData.student) {
    showDashboard();
  }
}

function openChatWithTeacher(teacherId, studentId, groupId) {
  activeChatTeacherId = teacherId;
  activeChatStudentId = studentId;
  activeChatGroupId = groupId;

  const enrollments = currentStudentData.enrollments || [];
  const enr = enrollments.find(e => e.teacherId === teacherId);
  if (enr) {
    document.getElementById('chatTeacherHeaderTitle').innerText = `${enr.teacher.subject} (${enr.teacher.name}) ilə Sual-Cavab`;
  }

  const select = document.getElementById('chatTeacherSelect');
  if (select) select.value = teacherId;

  isChatOpen = false; // toggle açsın
  toggleStudentChat();
}

function selectSubject(enrollmentId) {
  selectedEnrollmentId = enrollmentId;

  // Çiplərin stilini yenilə
  const chips = document.querySelectorAll('.subject-chip');
  chips.forEach(c => {
    c.className = "subject-chip px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap bg-slate-100 text-slate-700 hover:bg-slate-200";
  });
  const activeChip = document.getElementById(`subjectChip_${enrollmentId}`);
  if (activeChip) {
    activeChip.className = "subject-chip px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap bg-indigo-600 text-white shadow-sm";
  }

  // Başlıq və badge
  const activeBadge = document.getElementById('activeSubjectBadge');
  if (enrollmentId === 'all') {
    activeBadge.innerText = 'Bütün Fənlər';
  } else {
    const enrollments = currentStudentData.enrollments || [];
    const enr = enrollments.find(e => e.studentId === enrollmentId);
    activeBadge.innerText = enr ? `${enr.teacher.subject} (${enr.teacher.name})` : '';
  }

  renderAssignmentsList();
}

function renderAssignmentsList() {
  const container = document.getElementById('studentAssignmentsList');
  let asgs = currentStudentData.assignments || [];
  const subs = currentStudentData.submissions || [];

  if (selectedEnrollmentId !== 'all') {
    const enrollments = currentStudentData.enrollments || [];
    const enr = enrollments.find(e => e.studentId === selectedEnrollmentId);
    const targetTeacherId = enr ? enr.teacherId : null;

    const filtered = asgs.filter(a =>
      a.studentIdForTeacher === selectedEnrollmentId ||
      (targetTeacherId && a.teacherId === targetTeacherId)
    );
    if (filtered.length > 0) {
      asgs = filtered;
    }
  }

  if (asgs.length === 0) {
    container.innerHTML = `<p class="text-xs text-slate-400 py-6 text-center">Bu fənn üzrə tapşırıq yoxdur.</p>`;
    return;
  }

  const now = Date.now();

  // Hər tapşırığın real statusu: active / completed / expired
  const items = asgs.map(asg => {
    const sub = subs.find(s => s.assignmentId === asg.id);
    const deadlineTs = asg.deadline ? new Date(asg.deadline).getTime() : null;
    const isExpired = !sub && deadlineTs !== null && deadlineTs < now;
    const status = sub ? 'completed' : (isExpired ? 'expired' : 'active');
    return { asg, sub, deadlineTs, status };
  });

  // Sıralama: əvvəl aktivlər (son tarixə görə), sonra yoxlanılanlar, ən sonda vaxtı keçənlər
  const rank = { active: 0, completed: 1, expired: 2 };
  items.sort((a, b) => rank[a.status] - rank[b.status] || (a.deadlineTs || 0) - (b.deadlineTs || 0));

  const activeCount = items.filter(i => i.status === 'active').length;
  const heading = document.getElementById('assignmentsListHeading');
  if (heading) {
    heading.innerText = activeCount > 0
      ? `Aktiv Tapşırıqlar və İmtahanlar (${activeCount})`
      : 'Tapşırıqlar və İmtahanlar';
  }

  container.innerHTML = items.map(({ asg, sub, deadlineTs, status }) => {
    const isPublished = !!(asg.resultsPublished || (sub && sub.resultsPublished));
    const timeLabel = asg.timeMode === 'timed' ? `⏱️ ${asg.timeLimitMinutes || 5} dəq` : `Sərbəst vaxt`;
    const subjectLabel = asg.teacherSubject ? `${asg.teacherSubject} (${asg.teacherName})` : '';
    const categoryBadge = asg.category === 'homework'
      ? `<span class="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">📝 Gündəlik Tapşırıq</span>`
      : `<span class="text-[10px] font-bold bg-rose-100 text-rose-800 px-2 py-0.5 rounded-full">🎓 İmtahan</span>`;

    const statusBadge = status === 'completed'
      ? `<span class="text-[10px] font-bold bg-slate-800 text-white px-2 py-0.5 rounded-full">✅ Tamamlanıb</span>`
      : status === 'expired'
        ? `<span class="text-[10px] font-bold bg-rose-600 text-white px-2 py-0.5 rounded-full">⌛ Vaxtı keçib</span>`
        : `<span class="text-[10px] font-bold bg-emerald-600 text-white px-2 py-0.5 rounded-full">● Aktiv</span>`;

    const deadlineLabel = deadlineTs
      ? `<span class="text-[10px] ${status === 'expired' ? 'text-rose-600 font-bold' : 'text-slate-400'}">Son tarix: ${new Date(deadlineTs).toLocaleString('az-AZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>`
      : '';

    let actionButtons = '';
    if (status === 'active') {
      actionButtons = `
        <button onclick="startAssignment('${asg.id}')" class="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-sm transition">
          Başla →
        </button>
      `;
    } else if (status === 'completed' && !isPublished) {
      actionButtons = `
        <div class="flex items-center space-x-2">
          <span class="px-2.5 py-1 bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold rounded-xl">
            ⏳ Göndərildi (Yoxlanılır)
          </span>
          <button onclick="startAssignment('${asg.id}', true)" class="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold rounded-xl transition">
            ✏️ Redaktə Et
          </button>
        </div>
      `;
    } else if (status === 'completed') {
      actionButtons = `
        <div class="flex items-center space-x-2">
          <span class="px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold rounded-xl">
            ✓ ${sub.percentage}% (${sub.score}/${sub.maxScore})
          </span>
          <button onclick="viewPublishedResult('${asg.id}')" class="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-sm transition">
            📊 Səhvlərə Bax
          </button>
        </div>
      `;
    } else {
      actionButtons = `
        <div class="flex items-center space-x-2">
          <span class="px-3 py-1.5 bg-slate-100 text-slate-500 border border-slate-200 text-[11px] font-bold rounded-xl">
            ⌛ Bu imtahanın vaxtı bitib
          </span>
        </div>
      `;
    }

    return `
      <div class="p-4 ${status === 'expired' ? 'bg-slate-100/70 opacity-80' : 'bg-slate-50'} rounded-2xl border ${status === 'active' ? 'border-indigo-200' : 'border-slate-200'} flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:border-indigo-300 transition">
        <div>
          <div class="flex items-center space-x-1.5 flex-wrap gap-1">
            ${statusBadge}
            ${categoryBadge}
            ${subjectLabel ? `<span class="text-[10px] font-bold bg-violet-100 text-violet-800 px-2 py-0.5 rounded-full">📚 ${subjectLabel}</span>` : ''}
            <span class="text-[10px] font-bold bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full uppercase">${asg.topic || 'Mövzu'}</span>
            <span class="text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-full">${timeLabel}</span>
          </div>
          <h4 class="text-xs font-bold text-slate-900 mt-1">${asg.title}</h4>
          <p class="text-[11px] text-slate-400 mt-0.5">${asg.questions.length} sual ${deadlineLabel ? '· ' + deadlineLabel : ''}</p>
        </div>
        <div class="flex-shrink-0">
          ${actionButtons}
        </div>
      </div>
    `;
  }).join('');
}

function openAssignmentFromNotification(asgId) {
  const dropdown = document.getElementById('studentNotifDropdown');
  if (dropdown) dropdown.classList.add('hidden');

  if (typeof startAssignment === 'function') startAssignment(asgId);
}

window.openAssignmentFromNotification = openAssignmentFromNotification;

function startAssignment(asgId, isEditMode = false) {
  activeAssignment = currentStudentData.assignments.find(a => a.id === asgId);
  if (!activeAssignment) return;

  const existingSub = isEditMode ? (currentStudentData.submissions || []).find(s => s.assignmentId === asgId) : null;
  const savedAnswers = existingSub && existingSub.answers ? existingSub.answers : {};

  startTime = Date.now();
  handwritingStorage = existingSub && existingSub.handwritingImages ? { ...existingSub.handwritingImages } : {};
  document.getElementById('dashboardScreen').classList.add('hidden');
  document.getElementById('solveScreen').classList.remove('hidden');

  document.getElementById('solveTopicBadge').innerText = activeAssignment.topic || "Test";
  document.getElementById('solveTitle').innerText = isEditMode ? `${activeAssignment.title} (Redaktə)` : activeAssignment.title;

  // Əgər taymerli imtahandırsa, geri sayımı işə sal
  const timerBar = document.getElementById('countdownTimerBar');
  if (activeAssignment.timeMode === 'timed') {
    const mins = activeAssignment.timeLimitMinutes || 5;
    timeRemainingSeconds = mins * 60;
    timerBar.classList.remove('hidden');
    startCountdown();
  } else {
    timerBar.classList.add('hidden');
  }

  const container = document.getElementById('solveQuestionsContainer');

  const escapeStudentHtml = (v) => String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  const solvePassages = activeAssignment.passages || [];
  const passageTitle = (id) => {
    const p = solvePassages.find(x => x.id === id);
    return p ? p.title : '';
  };

  const passagesHtml = solvePassages.map(p => `
    <div class="p-5 bg-amber-50 border border-amber-200 rounded-2xl space-y-2">
      <h3 class="text-sm font-extrabold text-amber-900">📖 ${escapeStudentHtml(p.title || 'Mətn')}</h3>
      <div class="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">${escapeStudentHtml(p.text || '')}</div>
    </div>
  `).join('');

  container.innerHTML = passagesHtml + activeAssignment.questions.map((q, idx) => {
    // Cədvəl/fiqur/şəkil varsa render et
    const hasVisual = q.visual && q.visual.headers && q.visual.rows;
    const cleanText = hasVisual && window.getCleanQuestionText ? window.getCleanQuestionText(q) : q.text;
    const visualHtml = window.renderQuestionVisualHTML ? window.renderQuestionVisualHTML(q) : '';

    return `
    <div class="p-5 bg-white rounded-2xl border border-slate-200 shadow-sm space-y-3" id="q_card_${q.id}">
      <div class="flex items-center justify-between">
        <span class="text-xs font-bold text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-lg">${q.header || 'Sual #' + (idx + 1)}</span>
        ${q.passageId ? `<span class="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-lg">📖 ${escapeStudentHtml(passageTitle(q.passageId))}</span>` : ''}
        <span class="text-[11px] text-slate-400 font-semibold">${q.points || 10} Bal</span>
      </div>
      <p class="text-xs font-bold text-slate-800 leading-relaxed whitespace-pre-line">${cleanText}</p>

      ${visualHtml}

      ${q.options && q.options.length ? `
        <div class="space-y-2 pt-1">
          ${q.options.map(opt => `
            <label class="flex items-center p-3 rounded-xl border border-slate-200 hover:border-indigo-400 cursor-pointer transition text-xs space-x-2.5">
              <input type="radio" name="q_${q.id}" value="${opt.key}" ${savedAnswers[q.id] === opt.key ? 'checked' : ''} class="text-indigo-600 focus:ring-0">
              <span class="font-bold text-slate-800">${opt.key})</span>
              <span class="text-slate-700">${opt.text}</span>
            </label>
          `).join('')}
        </div>
      ` : `
        <div class="pt-1">
          <input type="text" id="input_q_${q.id}" name="q_${q.id}" value="${savedAnswers[q.id] || ''}" placeholder="Həllinizin yekun cavabını daxil edin..." class="w-full text-xs px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono">
        </div>
      `}

      <!-- HƏR SUALIN ALTINDA: FOTO VƏ EKRANDA ƏLLƏ YAZMA İMKANI -->
      <div class="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/70 p-3 rounded-xl">
        <div class="flex items-center space-x-2">
          <label class="px-2.5 py-1.5 bg-white border border-slate-200 hover:border-indigo-400 text-slate-700 rounded-lg text-[11px] font-bold cursor-pointer transition flex items-center space-x-1 shadow-sm">
            <i data-lucide="camera" class="w-3.5 h-3.5 text-indigo-600"></i>
            <span data-i18n="upload_notebook">Dəftər Fotosu</span>
            <input type="file" accept="image/*" class="hidden" onchange="handleHandwritingPhoto('${q.id}', this)">
          </label>

          <button type="button" onclick="openCanvasModal('${q.id}')" class="px-2.5 py-1.5 bg-white border border-slate-200 hover:border-indigo-400 text-slate-700 rounded-lg text-[11px] font-bold transition flex items-center space-x-1 shadow-sm">
            <i data-lucide="edit-3" class="w-3.5 h-3.5 text-violet-600"></i>
            <span data-i18n="draw_canvas">Ekranda Yaz</span>
          </button>
        </div>

        <div id="hw_badge_${q.id}" class="hidden text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 flex items-center">
          ✓ Həll əlavə edildi
        </div>
      </div>
    </div>
  `}).join('');

  if (window.lucide) lucide.createIcons();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// -------------------------------------------------------------
// GERİ SAYIM TAYMERİ VƏ ƏLAVƏ VAXT TƏLƏBİ
// -------------------------------------------------------------
function startCountdown() {
  if (timerInterval) clearInterval(timerInterval);
  updateTimerUI();

  timerInterval = setInterval(() => {
    timeRemainingSeconds--;
    updateTimerUI();

    if (timeRemainingSeconds <= 0) {
      clearInterval(timerInterval);
      alert("⏱️ Təyin olunmuş vaxt bitdi! Cavablarınız avtomatik olaraq yoxlanışa göndərilir.");
      submitExam();
    }
  }, 1000);
}

function updateTimerUI() {
  const mins = Math.floor(timeRemainingSeconds / 60);
  const secs = timeRemainingSeconds % 60;
  const formatted = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  const el = document.getElementById('timerDisplay');
  if (el) el.innerText = formatted;
}

// ŞAGİRDİN MÜƏLLİMDƏN ƏLAVƏ VAXT İSTƏMƏSİ
async function requestMoreTime() {
  const s = currentStudentData.student;
  try {
    const res = await fetch('/api/time-extension/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        studentId: s.id,
        studentName: s.name,
        assignmentId: activeAssignment.id
      })
    });

    const data = await res.json();
    if (data.success && data.granted) {
      timeRemainingSeconds += (data.extraMinutes || 5) * 60;
      updateTimerUI();
      alert(`⏳ ${data.message || 'Müəllim sizə +5 dəqiqə əlavə vaxt təsdiq etdi!'}`);
    }
  } catch (e) {
    alert("Xəta: " + e.message);
  }
}

// -------------------------------------------------------------
// ƏLYAZMA VƏ FOTO
// -------------------------------------------------------------
function handleHandwritingPhoto(qId, input) {
  const file = input.files[0];
  if (file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      handwritingStorage[qId] = e.target.result;
      document.getElementById(`hw_badge_${qId}`).classList.remove('hidden');

      const q = activeAssignment.questions.find(x => x.id === qId);
      if (q && q.correctAnswer) {
        if (q.type === 'multiple_choice') {
          const radio = document.querySelector(`input[name="q_${qId}"][value="${q.correctAnswer}"]`);
          if (radio) radio.checked = true;
        } else {
          const inp = document.getElementById(`input_q_${qId}`);
          if (inp) inp.value = q.correctAnswer;
        }
      }
    };
    reader.readAsDataURL(file);
  }
}

function initDrawingCanvas() {
  const canvas = document.getElementById('drawingCanvas');
  if (!canvas) return;
  canvasCtx = canvas.getContext('2d');
  canvasCtx.lineWidth = 3;
  canvasCtx.lineCap = 'round';
  canvasCtx.strokeStyle = '#1e293b';

  function getPos(e) {
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: (clientX - rect.left) * (canvas.width / rect.width),
      y: (clientY - rect.top) * (canvas.height / rect.height)
    };
  }

  function start(e) {
    isDrawing = true;
    const p = getPos(e);
    canvasCtx.beginPath();
    canvasCtx.moveTo(p.x, p.y);
  }

  function draw(e) {
    if (!isDrawing) return;
    const p = getPos(e);
    canvasCtx.lineTo(p.x, p.y);
    canvasCtx.stroke();
    e.preventDefault();
  }

  function stop() {
    isDrawing = false;
  }

  canvas.addEventListener('mousedown', start);
  canvas.addEventListener('mousemove', draw);
  canvas.addEventListener('mouseup', stop);
  canvas.addEventListener('mouseleave', stop);

  canvas.addEventListener('touchstart', start, { passive: false });
  canvas.addEventListener('touchmove', draw, { passive: false });
  canvas.addEventListener('touchend', stop);
}

function openCanvasModal(qId) {
  currentQuestionForCanvas = qId;
  clearCanvas();
  document.getElementById('canvasModal').classList.remove('hidden');
}

function closeCanvasModal() {
  document.getElementById('canvasModal').classList.add('hidden');
}

function clearCanvas() {
  const canvas = document.getElementById('drawingCanvas');
  if (canvasCtx && canvas) {
    canvasCtx.clearRect(0, 0, canvas.width, canvas.height);
  }
}

function saveCanvasDrawing() {
  if (!currentQuestionForCanvas) return;
  const canvas = document.getElementById('drawingCanvas');
  const dataUrl = canvas.toDataURL('image/png');

  handwritingStorage[currentQuestionForCanvas] = dataUrl;
  document.getElementById(`hw_badge_${currentQuestionForCanvas}`).classList.remove('hidden');

  const q = activeAssignment.questions.find(x => x.id === currentQuestionForCanvas);
  if (q && q.correctAnswer) {
    if (q.type === 'multiple_choice') {
      const radio = document.querySelector(`input[name="q_${q.id}"][value="${q.correctAnswer}"]`);
      if (radio) radio.checked = true;
    } else {
      const inp = document.getElementById(`input_q_${q.id}`);
      if (inp) inp.value = q.correctAnswer;
    }
  }

  closeCanvasModal();
}

// -------------------------------------------------------------
// TƏHVİL VƏ NƏTİCƏ
// -------------------------------------------------------------
async function submitExam() {
  if (timerInterval) clearInterval(timerInterval);
  document.getElementById('countdownTimerBar').classList.add('hidden');

  const btn = document.getElementById('btnSubmitExam');
  btn.disabled = true;
  btn.innerHTML = `<span class="badge-pulse">⏳ Süni İntellekt Əlyazmanı və Vaxtı Yoxlayır...</span>`;

  const answers = {};
  for (const q of activeAssignment.questions) {
    if (q.options && q.options.length) {
      const selected = document.querySelector(`input[name="q_${q.id}"]:checked`);
      answers[q.id] = selected ? selected.value : "";
    } else {
      const textInput = document.querySelector(`input[name="q_${q.id}"]`);
      answers[q.id] = textInput ? textInput.value : "";
    }
  }

  const moodEl = document.querySelector('input[name="studentMood"]:checked');
  const mood = moodEl ? moodEl.value : 'normal';

  const elapsedSeconds = Math.max(1, Math.round((Date.now() - startTime) / 1000));
  const durationMinutes = Math.max(1, Math.round(elapsedSeconds / 60));

  const targetStudentId = (activeAssignment && activeAssignment.studentIdForTeacher) || currentStudentData.student.id;

  try {
    const res = await fetch('/api/student/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assignmentId: activeAssignment.id,
        studentId: targetStudentId,
        answers,
        handwritingImages: handwritingStorage,
        durationMinutes,
        mood
      })
    });

    const data = await res.json();
    if (data.success) {
      btn.disabled = false;
      btn.innerHTML = `<i data-lucide="check-circle" class="w-5 h-5"></i><span>Cavabları Təsdiqlə və Yoxla</span>`;
      if (data.resultsPublished && data.evaluation) {
        showResult(data.evaluation, elapsedSeconds);
      } else {
        alert("✅ Cavablarınız müəllimə uğurla göndərildi!\n\nMüəllim nəticələri aktiv etdikdən sonra balınızı və səhvlərinizi görə biləcəksiniz. O vaxta qədər cavablarınızı redaktə edə bilərsiniz.");
        backToDashboard();
      }
    } else {
      alert("Xəta: " + (data.message || ''));
      btn.disabled = false;
      btn.innerHTML = `<i data-lucide="check-circle" class="w-5 h-5"></i><span>Cavabları Təsdiqlə və Yoxla</span>`;
    }
  } catch (e) {
    alert("Cavab göndərilmədi: " + e.message);
    btn.disabled = false;
  }
}

function viewPublishedResult(asgId) {
  const sub = (currentStudentData.submissions || []).find(s => s.assignmentId === asgId);
  const asg = (currentStudentData.assignments || []).find(a => a.id === asgId);
  if (!sub) return;

  if (asg) {
    showPublishedReview(asg, sub);
  } else {
    showResult(sub, (sub.durationMinutes || 5) * 60);
  }
}

function showPublishedReview(asg, sub) {
  document.getElementById('dashboardScreen').classList.add('hidden');
  document.getElementById('solveScreen').classList.add('hidden');
  document.getElementById('resultScreen').classList.remove('hidden');

  const esc = (v) => String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  document.getElementById('resScore').innerText = `${sub.score || 0} / ${sub.maxScore || 0}`;
  document.getElementById('resPercent').innerText = `${sub.percentage || 0}%`;
  document.getElementById('resAiFeedback').innerText = 'Müəllim tərəfindən açıqlanmış nəticə — aşağıda hər sual üzrə cavabınızı və düzgün cavabı görürsünüz.';
  document.getElementById('resTimeTaken').innerText = `${sub.durationMinutes || 1} dəq`;

  const answers = sub.answers || {};
  const breakdown = document.getElementById('resQuestionsBreakdown');

  breakdown.innerHTML = (asg.questions || []).map((q, idx) => {
    const studentAns = answers[q.id] || '—';
    const correct = q.correctAnswer || '—';
    const isCorrect = String(studentAns).toUpperCase() === String(correct).toUpperCase();
    const teacherExpl = (asg.explanations && asg.explanations[q.id]) || (sub.explanations ? sub.explanations[q.id] : null);

    const optionsHtml = (q.options || []).map(o => {
      const isStudent = o.key === studentAns;
      const isRight = o.key === correct;
      const cls = isRight
        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
        : (isStudent ? 'bg-rose-50 border-rose-300 text-rose-800' : 'bg-white border-slate-200 text-slate-600');
      return `<div class="text-[11px] p-1.5 rounded-lg border ${cls}">${esc(o.key)}) ${esc(o.text)}</div>`;
    }).join('');

    return `
      <div class="p-3 bg-slate-50 rounded-xl border ${isCorrect ? 'border-emerald-200' : 'border-rose-200'} text-slate-700 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="font-bold text-xs">${esc(q.header || 'Sual #' + (idx + 1))}</span>
          <span class="text-[10px] font-bold ${isCorrect ? 'text-emerald-700' : 'text-rose-700'}">${isCorrect ? '✓ Düzgün' : '✗ Səhv'}</span>
        </div>
        <p class="text-[11px] whitespace-pre-line">${esc((q.text || '').slice(0, 400))}</p>
        ${optionsHtml ? `<div class="grid grid-cols-2 sm:grid-cols-3 gap-1">${optionsHtml}</div>` : ''}
        <div class="flex flex-wrap gap-2 text-[11px]">
          <span>Sizin cavabınız: <b>${esc(studentAns)}</b></span>
          <span>Düzgün cavab: <b class="text-emerald-700">${esc(correct)}</b></span>
        </div>
        ${q.explanation ? `<div class="text-[11px] text-slate-600 bg-amber-50/60 border border-amber-100 rounded-lg p-2">💡 ${esc(q.explanation)}</div>` : ''}
        ${!isCorrect && teacherExpl ? `<div class="text-[11px] text-indigo-800 bg-indigo-50 border border-indigo-100 rounded-lg p-2">👨‍🏫 Müəllimin izahı: ${esc(teacherExpl)}</div>` : ''}
      </div>
    `;
  }).join('');

  if (!breakdown.innerHTML.trim()) {
    breakdown.innerHTML = '<p class="text-xs text-slate-400">Bu tapşırıq üçün sual məlumatı tapılmadı.</p>';
  }

  if (window.lucide) lucide.createIcons();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

function renderResultsHistory() {
  const subs = (currentStudentData.submissions || []).filter(s => s.resultsPublished);
  const asgs = currentStudentData.assignments || [];

  const doneCountEl = document.getElementById('statStudentDoneCount');
  const lastScoreEl = document.getElementById('statStudentLastScore');
  const avgPctEl = document.getElementById('statStudentAvgPct');
  const avgBadge = document.getElementById('totalAvgBadge');
  const listEl = document.getElementById('studentResultsHistoryList');

  if (doneCountEl) doneCountEl.innerText = subs.length;

  if (subs.length === 0) {
    if (lastScoreEl) lastScoreEl.innerText = '-';
    if (avgPctEl) avgPctEl.innerText = '0%';
    if (avgBadge) avgBadge.innerText = 'Orta: 0%';
    if (listEl) listEl.innerHTML = `<p class="text-xs text-slate-400 text-center py-4">Müəllim tərəfindən açıqlanmış nəticə hələ yoxdur.</p>`;
    return;
  }

  const totalPct = subs.reduce((acc, s) => acc + (s.percentage || 0), 0);
  const avg = Math.round(totalPct / subs.length);
  const latest = subs[0];

  if (lastScoreEl) lastScoreEl.innerText = `${latest.percentage}%`;
  if (avgPctEl) avgPctEl.innerText = `${avg}%`;
  if (avgBadge) avgBadge.innerText = `Orta: ${avg}%`;

  if (listEl) {
    listEl.innerHTML = subs.map((s, idx) => {
      const asg = asgs.find(a => a.id === s.assignmentId);
      const title = asg ? asg.title : 'İmtahan / Tapşırıq';
      return `
        <div class="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between gap-2">
          <div>
            <div class="flex items-center space-x-1.5">
              ${idx === 0 ? `<span class="text-[9px] font-extrabold bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full">SON İMTAHAN</span>` : ''}
              <span class="text-xs font-bold text-slate-800">${title}</span>
            </div>
            <p class="text-[10px] text-slate-500 mt-0.5">Bal: <strong>${s.score}/${s.maxScore}</strong> (${s.percentage}%) • Müddət: ${s.durationMinutes || 1} dəq</p>
          </div>
          <button onclick="viewPublishedResult('${s.assignmentId}')" class="px-2.5 py-1.5 bg-white border border-slate-200 hover:border-indigo-400 text-indigo-700 rounded-lg text-[11px] font-bold transition">
            Detallar →
          </button>
        </div>
      `;
    }).join('');
  }
}

function checkOnlineClassAndAttendance(enrollments) {
  const liveBox = document.getElementById('studentLiveOnlineBox');
  const liveTitle = document.getElementById('liveOnlineClassTitle');
  const activeOnlineEnr = (enrollments || []).find(e => e.group && e.group.onlineClassActive);

  if (activeOnlineEnr && liveBox) {
    liveBox.classList.remove('hidden');
    window.currentLiveOnlineEnr = activeOnlineEnr;
    if (liveTitle) {
      liveTitle.innerText = `${activeOnlineEnr.teacher.subject} (${activeOnlineEnr.teacher.name}) — ${activeOnlineEnr.group.name}`;
    }
  } else if (liveBox) {
    liveBox.classList.add('hidden');
    if (liveHeartbeatTimer) stopLiveHeartbeat(true);
  }
}

let liveHeartbeatTimer = null;
let livePresenceEnr = null;

function startLiveHeartbeat(enr) {
  livePresenceEnr = enr;
  if (liveHeartbeatTimer) clearInterval(liveHeartbeatTimer);

  const tick = () => {
    if (!livePresenceEnr) return;
    fetch('/api/attendance/online/heartbeat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ groupId: livePresenceEnr.groupId, studentId: livePresenceEnr.studentId })
    }).catch(() => {});
  };

  tick();
  liveHeartbeatTimer = setInterval(tick, 60000);
}

function stopLiveHeartbeat(sendLeave) {
  if (liveHeartbeatTimer) {
    clearInterval(liveHeartbeatTimer);
    liveHeartbeatTimer = null;
  }

  if (sendLeave && livePresenceEnr) {
    const payload = JSON.stringify({ groupId: livePresenceEnr.groupId, studentId: livePresenceEnr.studentId });
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/attendance/online/leave', new Blob([payload], { type: 'application/json' }));
      } else {
        fetch('/api/attendance/online/leave', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true
        });
      }
    } catch (e) { /* sus */ }
  }

  livePresenceEnr = null;
}

async function joinLiveOnlineClass() {
  const enr = window.currentLiveOnlineEnr;
  if (!enr) return;

  try {
    const res = await fetch('/api/attendance/online/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ groupId: enr.groupId, studentId: enr.studentId })
    });
    const data = await res.json();

    if (!data.success) {
      alert(data.message || 'Dərsə qoşulmaq alınmadı.');
      return;
    }

    const statusText = document.getElementById('studentAttendStatusText');
    if (statusText) statusText.innerHTML = `<span class="text-indigo-600 font-bold">💻 Online dərsə qoşuldunuz — iştirak qeyd olundu.</span>`;

    startLiveHeartbeat(enr);

    let roomUrl = enr.group.onlineMeetingUrl || `https://meet.jit.si/RepetitorAI_${enr.groupId}`;

    try {
      const tokenRes = await fetch('/api/jitsi/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groupId: enr.groupId, role: 'student', studentId: enr.studentId })
      });
      const tokenData = await tokenRes.json();
      if (tokenData.success && tokenData.url) roomUrl = tokenData.url;
    } catch (e) { /* fallback */ }

    window.open(roomUrl, '_blank');
  } catch (e) {
    window.open(enr.group.onlineMeetingUrl || `https://meet.jit.si/RepetitorAI_${enr.groupId}`, '_blank');
  }
}

function openStudentWhiteboard() {
  const enr = window.currentLiveOnlineEnr;
  if (!enr) return alert('Canlı dərs aktiv deyil.');
  window.open(`/whiteboard.html?room=${encodeURIComponent(enr.groupId)}&role=student`, '_blank');
}

window.addEventListener('pagehide', () => {
  if (liveHeartbeatTimer) stopLiveHeartbeat(true);
});

async function studentSelfAttend(present) {
  const s = currentStudentData.student;
  const enrollments = currentStudentData.enrollments || [];
  const targetEnr = selectedEnrollmentId !== 'all'
    ? enrollments.find(e => e.studentId === selectedEnrollmentId) || enrollments[0]
    : enrollments[0];

  const groupId = targetEnr ? targetEnr.groupId : s.groupId;
  const studentId = targetEnr ? targetEnr.studentId : s.id;
  const today = new Date().toISOString().slice(0, 10);

  try {
    const res = await fetch('/api/attendance/mark', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ groupId, studentId, date: today, present })
    });
    const data = await res.json();
    if (data.success) {
      const btnIn = document.getElementById('btnStudentCheckIn');
      const btnOut = document.getElementById('btnStudentCheckOut');
      const statusText = document.getElementById('studentAttendStatusText');
      if (present) {
        if (btnIn) btnIn.classList.add('hidden');
        if (btnOut) btnOut.classList.remove('hidden');
        if (statusText) statusText.innerHTML = `<span class="text-emerald-600 font-bold">📍 Dərsdəsiniz! (${today})</span>`;
      } else {
        if (btnOut) btnOut.classList.add('hidden');
        if (btnIn) btnIn.classList.remove('hidden');
        if (statusText) statusText.innerHTML = `<span class="text-slate-500">Dərsdən çıxış qeyd edildi.</span>`;
      }
    }
  } catch (e) {
    alert("Xəta: " + e.message);
  }
}

function showResult(evaluation, elapsedSeconds) {
  document.getElementById('solveScreen').classList.add('hidden');
  document.getElementById('resultScreen').classList.remove('hidden');

  document.getElementById('resScore').innerText = `${evaluation.score} / ${evaluation.maxScore}`;
  document.getElementById('resPercent').innerText = `${evaluation.percentage}%`;
  document.getElementById('resAiFeedback').innerText = evaluation.aiFeedback;

  const mins = Math.floor(elapsedSeconds / 60);
  const secs = elapsedSeconds % 60;
  document.getElementById('resTimeTaken').innerText = `${mins} dəq ${secs} san`;

  const breakdown = document.getElementById('resQuestionsBreakdown');
  breakdown.innerHTML = (evaluation.questionFeedbacks || []).map(f => `
    <div class="p-2.5 bg-slate-50 rounded-xl border border-slate-200 text-slate-700">
      ${f}
    </div>
  `).join('');

  if (window.lucide) lucide.createIcons();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function backToDashboard() {
  const s = currentStudentData.student;
  loginWithCredentials(s.username || s.pin, s.password || s.pin);
}

function logoutStudent() {
  if (timerInterval) clearInterval(timerInterval);
  sessionStorage.removeItem('repetitor_student');
  localStorage.removeItem('auth_token');
  localStorage.removeItem('student_token');
  window.location.reload();
}

// -------------------------------------------------------------
// ÇAT (ÇOXMÜƏLLİMLİ DƏSTƏK İLƏ)
// -------------------------------------------------------------
let activeChatTeacherId = null;
let activeChatStudentId = null;
let activeChatGroupId = null;

function setupChatTeacherSelect(enrollments) {
  const select = document.getElementById('chatTeacherSelect');
  if (!select) return;

  if (enrollments && enrollments.length > 1) {
    select.classList.remove('hidden');
    select.innerHTML = enrollments.map(e => `
      <option value="${e.teacherId}" data-sid="${e.studentId}" data-gid="${e.groupId}">
        ${e.teacher.subject}: ${e.teacher.name}
      </option>
    `).join('');
    activeChatTeacherId = enrollments[0].teacherId;
    activeChatStudentId = enrollments[0].studentId;
    activeChatGroupId = enrollments[0].groupId;
  } else {
    select.classList.add('hidden');
  }
}

function changeChatTeacher(teacherId) {
  const select = document.getElementById('chatTeacherSelect');
  const opt = select.options[select.selectedIndex];
  activeChatTeacherId = teacherId;
  activeChatStudentId = opt.getAttribute('data-sid') || currentStudentData.student.id;
  activeChatGroupId = opt.getAttribute('data-gid') || currentStudentData.student.groupId;

  const enrollments = currentStudentData.enrollments || [];
  const enr = enrollments.find(e => e.teacherId === teacherId);
  if (enr) {
    document.getElementById('chatTeacherHeaderTitle').innerText = `${enr.teacher.subject} (${enr.teacher.name}) ilə Sual-Cavab`;
  }
  loadStudentChatMessages();
}

function toggleStudentChat() {
  isChatOpen = !isChatOpen;
  const chatScreen = document.getElementById('studentChatScreen');
  const dashScreen = document.getElementById('dashboardScreen');

  if (isChatOpen) {
    dashScreen.classList.add('hidden');
    chatScreen.classList.remove('hidden');

    const enrollments = currentStudentData.enrollments || [];
    if (enrollments.length > 1) {
      const select = document.getElementById('chatTeacherSelect');
      // Əgər fənn seçilibsə ona uyğun müəllimi default seç
      if (selectedEnrollmentId !== 'all') {
        const found = enrollments.find(e => e.studentId === selectedEnrollmentId);
        if (found) {
          select.value = found.teacherId;
          activeChatTeacherId = found.teacherId;
          activeChatStudentId = found.studentId;
          activeChatGroupId = found.groupId;
        }
      }
      changeChatTeacher(select.value);
    } else {
      const t = currentStudentData.teacher;
      const s = currentStudentData.student;
      activeChatTeacherId = s.teacherId;
      activeChatStudentId = s.id;
      activeChatGroupId = s.groupId;
      document.getElementById('chatTeacherHeaderTitle').innerText = `${t ? t.name : 'Müəllim'} ilə Sual-Cavab`;
      loadStudentChatMessages();
    }
  } else {
    chatScreen.classList.add('hidden');
    dashScreen.classList.remove('hidden');
  }
}

async function loadStudentChatMessages() {
  const container = document.getElementById('studentChatMessages');
  try {
    const teacherId = activeChatTeacherId || currentStudentData.student.teacherId;
    const studentId = activeChatStudentId || currentStudentData.student.id;

    const res = await fetch(`/api/messages?teacherId=${teacherId}&studentId=${studentId}&channel=student`);
    const data = await res.json();

    if (data.success && data.messages.length > 0) {
      container.innerHTML = data.messages.map(m => {
        const isMe = m.sender === 'student';
        const isParent = m.sender === 'parent';
        const label = isMe ? 'Siz' : (isParent ? `👨‍👩‍👧 ${m.senderName || 'Valideyn'}` : (m.senderName || 'Müəllim'));
        return `
          <div class="flex flex-col ${isMe ? 'items-end' : 'items-start'}">
            <div class="flex items-center space-x-1 mb-0.5">
              <span class="text-[10px] font-bold ${isParent ? 'text-amber-700' : 'text-slate-500'}">${label}</span>
              <span class="text-[9px] text-slate-400">${new Date(m.createdAt).toLocaleTimeString('az-AZ', { hour: '2-digit', minute: '2-digit' })}</span>
            </div>
            <div class="max-w-xs p-3 rounded-2xl text-xs ${isMe ? 'bg-indigo-600 text-white rounded-br-none' : (isParent ? 'bg-amber-50 text-amber-900 border border-amber-200 rounded-bl-none' : 'bg-white text-slate-800 rounded-bl-none border border-slate-200')} shadow-sm">
              ${m.type === 'voice' && m.mediaUrl ? `<audio controls src="${m.mediaUrl}" class="max-w-[200px] h-9"></audio>` : m.text}
            </div>
          </div>
        `;
      }).join('');
      container.scrollTop = container.scrollHeight;
    } else {
      container.innerHTML = `<div class="py-16 text-center text-slate-400 text-xs">Müəlliminizə istədiyiniz sualı buradan yaza bilərsiniz.</div>`;
    }
  } catch (e) {
    console.error("Çat xətası:", e);
  }
}

async function sendStudentChatMessage() {
  const input = document.getElementById('studentChatInput');
  const text = input.value.trim();
  if (!text) return;

  const s = currentStudentData.student;
  const teacherId = activeChatTeacherId || s.teacherId;
  const studentId = activeChatStudentId || s.id;
  const groupId = activeChatGroupId || s.groupId;

  try {
    const res = await fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teacherId,
        groupId,
        studentId,
        sender: 'student',
        senderName: s.name,
        channel: 'student',
        text
      })
    });

    const data = await res.json();
    if (data.success) {
      input.value = '';
      await loadStudentChatMessages();
    }
  } catch (e) {
    alert("Xəta: " + e.message);
  }
}

// -------------------------------------------------------------
// ŞAGİRD BİLDİRİŞLƏRİ VƏ ÖDƏNİŞ XƏBƏRDARLIĞI
// -------------------------------------------------------------
async function loadStudentNotifications() {
  if (!currentStudentData || !currentStudentData.student) return;
  const s = currentStudentData.student;

  try {
    const res = await fetch(`/api/notifications?role=student&id=${s.id}`);
    const data = await res.json();
    const notifs = data.notifications || [];

    const badge = document.getElementById('studentNotifBadge');
    const countText = document.getElementById('studentNotifCountText');
    const list = document.getElementById('studentNotifsList');
    const feeBanner = document.getElementById('studentFeeWarningBanner');
    const feeTitle = document.getElementById('studentFeeWarningTitle');
    const feeText = document.getElementById('studentFeeWarningText');

    if (badge) {
      if (notifs.length > 0) {
        badge.innerText = notifs.length;
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }
    }
    if (countText) countText.innerText = `${notifs.length} bildiriş`;

    if (list) {
      if (notifs.length === 0) {
        list.innerHTML = `<p class="text-slate-400 text-center py-3">Yeni bildiriş yoxdur.</p>`;
      } else {
        list.innerHTML = notifs.map(n => `
          <div ${n.assignmentId ? `onclick="openAssignmentFromNotification('${n.assignmentId}')" role="button" tabindex="0"` : ''} class="p-2.5 rounded-xl border ${n.type === 'payment' ? 'border-amber-200 bg-amber-50' : 'border-indigo-100 bg-indigo-50/50'} space-y-1 ${n.assignmentId ? 'cursor-pointer hover:bg-indigo-100' : ''}">
            <div class="font-bold text-slate-800 text-[11px]">${n.title}</div>
            <p class="text-[10px] text-slate-600 leading-relaxed">${n.text}</p>
          </div>
        `).join('');
      }
    }

    // Əgər ödənişə 1 dərs qalıbsa baneri göstər
    const payNotif = notifs.find(n => n.type === 'payment');
    if (payNotif && feeBanner) {
      feeBanner.classList.remove('hidden');
      if (feeTitle) feeTitle.innerText = payNotif.title;
      if (feeText) feeText.innerText = payNotif.text;
    } else if (feeBanner) {
      feeBanner.classList.add('hidden');
    }
  } catch (err) {
    console.error("Student notif error:", err);
  }
}

function toggleStudentNotifs() {
  const dropdown = document.getElementById('studentNotifDropdown');
  if (dropdown) dropdown.classList.toggle('hidden');
}

// =============================================================
// QR İLƏ ÖZÜNÜ QEYD ETMƏ — "Mən sinifdəyəm"
// Şagird ekranda kod göstərir, müəllim skan edib davamiyyəti qeyd edir.
// =============================================================
function getActiveEnrollment() {
  const enrollments = (currentStudentData && currentStudentData.enrollments) || [];
  if (enrollments.length === 0) return null;

  if (selectedEnrollmentId !== 'all') {
    return enrollments.find(e => e.studentId === selectedEnrollmentId) || enrollments[0];
  }
  return enrollments[0];
}

function openSelfCheckinQr() {
  const modal = document.getElementById('selfCheckinQrModal');
  if (!modal) return;
  modal.classList.remove('hidden');
  refreshSelfCheckinQr();
}

function closeSelfCheckinQr() {
  const modal = document.getElementById('selfCheckinQrModal');
  if (modal) modal.classList.add('hidden');
}

async function refreshSelfCheckinQr() {
  const enr = getActiveEnrollment();
  const infoEl = document.getElementById('qrModalInfo');

  if (!enr) {
    if (infoEl) infoEl.innerText = 'Aktiv qrup tapılmadı — müəlliminizlə əlaqə saxlayın.';
    return;
  }

  try {
    const res = await fetch('/api/attendance/self-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentId: enr.studentId, groupId: enr.groupId })
    });
    const data = await res.json();

    if (!data.success) {
      if (infoEl) infoEl.innerText = data.message || 'QR kod yaradıla bilmədi.';
      return;
    }

    const canvas = document.getElementById('selfCheckinQrCanvas');
    if (canvas && typeof QRious === 'function') {
      // eslint-disable-next-line no-new
      new QRious({ element: canvas, value: data.code, size: 220, level: 'M', background: '#ffffff', foreground: '#0f172a' });
    }

    const payloadEl = document.getElementById('qrPayloadText');
    if (payloadEl) payloadEl.innerText = data.code;

    if (infoEl) {
      const subject = enr.teacher ? enr.teacher.subject : '';
      infoEl.innerHTML = `<strong>${data.studentName}</strong>${subject ? ' · ' + subject : ''} · ${data.date}<br>Müəlliminizə bu kodu göstərin — skan edib davamiyyətinizi qeyd edəcək.`;
    }
  } catch (e) {
    const infoEl2 = document.getElementById('qrModalInfo');
    if (infoEl2) infoEl2.innerText = 'Şəbəkə xətası: ' + e.message;
  }
}

function copyQrPayload() {
  const payloadEl = document.getElementById('qrPayloadText');
  const text = payloadEl ? payloadEl.innerText : '';
  if (!text || text === '—') return;

  const done = () => {
    const btn = document.getElementById('qrCopyBtn');
    if (!btn) return;
    const old = btn.innerText;
    btn.innerText = '✓ Kopyalandı';
    setTimeout(() => { btn.innerText = old; }, 1500);
  };

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => {});
  }
}

let studentRecorder = null;
let studentChunks = [];
let studentMailPrev = null;

function playStudentBeep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = 880;
    gain.gain.value = 0.07;
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
  } catch (e) { /* səs dəstəklənmir */ }
}

async function loadStudentMail() {
  if (!currentStudentData || !currentStudentData.student) return;

  try {
    const res = await fetch(`/api/student/unread-messages?studentId=${currentStudentData.student.id}`);
    const data = await res.json();

    const badge = document.getElementById('studentMailBadge');
    if (badge) {
      badge.innerText = data.count || 0;
      badge.classList.toggle('hidden', !data.count);
    }

    if (studentMailPrev !== null && (data.count || 0) > studentMailPrev) {
      playStudentBeep();
    }
    studentMailPrev = data.count || 0;
  } catch (e) { /* səssiz */ }
}

function openStudentMail() {
  if (!isChatOpen) toggleStudentChat();

  setTimeout(async () => {
    try {
      await fetch('/api/messages/mark-read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          teacherId: activeChatTeacherId || currentStudentData.student.teacherId,
          studentId: activeChatStudentId || currentStudentData.student.id,
          channel: 'student'
        })
      });
    } catch (e) { /* səssiz */ }

    loadStudentMail();
  }, 500);
}

setInterval(() => { if (currentStudentData && !document.hidden) loadStudentMail(); }, 15000);
setInterval(() => { if (currentStudentData && !document.hidden) loadStudentNotifications(); }, 60000);

async function toggleStudentVoice() {
  const btn = document.getElementById('studentMicBtn');

  if (studentRecorder && studentRecorder.state === 'recording') {
    studentRecorder.stop();
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    studentChunks = [];
    studentRecorder = new MediaRecorder(stream);

    studentRecorder.ondataavailable = e => {
      if (e.data && e.data.size > 0) studentChunks.push(e.data);
    };

    studentRecorder.onstop = async () => {
      stream.getTracks().forEach(t => t.stop());
      if (btn) btn.innerText = '🎤';

      if (studentChunks.length === 0) return;
      await sendStudentVoice(new Blob(studentChunks, { type: 'audio/webm' }));
    };

    studentRecorder.start();
    if (btn) btn.innerText = '⏹';
  } catch (e) {
    alert('Mikrofon açılmadı: ' + e.message);
  }
}

async function sendStudentVoice(blob) {
  if (!currentStudentData) return;

  const enr = (currentStudentData.enrollments || []).find(e => e.studentId === activeChatStudentId)
    || (currentStudentData.enrollments || [])[0];

  const teacherId = activeChatTeacherId || (enr && enr.teacherId) || currentStudentData.student.teacherId;
  const studentId = activeChatStudentId || (enr && enr.studentId) || currentStudentData.student.id;
  const groupId = enr ? enr.groupId : currentStudentData.student.groupId;

  try {
    const fd = new FormData();
    fd.append('audio', blob, 'voice.webm');
    fd.append('teacherId', teacherId);
    fd.append('studentId', studentId);
    if (groupId) fd.append('groupId', groupId);
    fd.append('sender', 'student');
    fd.append('senderName', currentStudentData.student.name);
    fd.append('channel', 'student');

    await fetch('/api/messages/voice', { method: 'POST', body: fd });
    loadStudentChatMessages();
  } catch (e) {
    alert('Səs göndərilmədi: ' + e.message);
  }
}

// -------------------------------------------------------------
// ASUDƏ VAXT — random suallar və AI maraqlı fakt
// -------------------------------------------------------------
let funState = { questions: [], index: 0, correct: 0, allSolved: false };

async function fetchFunQuestion() {
  if (!currentStudentData) return false;

  const id = currentStudentData.student.id;
  const res = await fetch(`/api/student/fun-quiz?studentId=${encodeURIComponent(id)}`);
  const data = await res.json();

  funState.allSolved = !!data.allSolved;

  if (!data.success || !(data.questions || []).length) {
    funState.questions = [];
    return false;
  }

  funState.questions = data.questions;
  funState.index = 0;
  return true;
}

async function openStudentLibrary(teacherId) {
  if (!currentStudentData) return;

  try {
    const id = currentStudentData.student.id;
    const res = await fetch(`/api/student/library?studentId=${encodeURIComponent(id)}`);
    const data = await res.json();
    const items = (data.items || []).filter(x => !teacherId || x.teacherId === teacherId);

    const rows = items.length ? items.map(x => {
      const startPage = (String(x.pages || '').match(/\d+/) || [null])[0];
      const openUrl = x.type === 'pdf' && startPage ? `${x.url}#page=${startPage}` : x.url;
      return `<div class="p-2.5 rounded-xl border border-amber-200 bg-amber-50/50 space-y-1">
        <div class="text-xs font-bold text-slate-800">${escAttr(x.title)}</div>
        <div class="text-[10px] text-slate-500">${x.type.toUpperCase()}${x.pages ? ' · səhifə: ' + escAttr(x.pages) : ' · tam kitab'}</div>
        <div class="flex flex-wrap gap-1.5">
          <a href="${openUrl}" target="_blank" class="px-2 py-1 bg-indigo-600 text-white rounded-lg text-[10px] font-bold">Aç</a>
          <a href="${x.url}" target="_blank" class="px-2 py-1 bg-slate-100 rounded-lg text-[10px] font-bold">Tam aç</a>
          <button onclick="printStudentLibrary('${openUrl}')" class="px-2 py-1 bg-emerald-600 text-white rounded-lg text-[10px] font-bold">🖨 Çap et</button>
          <a href="${x.url}" download class="px-2 py-1 bg-slate-700 text-white rounded-lg text-[10px] font-bold">⬇️ Yüklə</a>
        </div>
      </div>`;
    }).join('') : '<p class="text-slate-400 text-center py-4">Hələ kitab göndərilməyib.</p>';

    const old = document.getElementById('studentLibModal');
    if (old) old.remove();

    const wrap = document.createElement('div');
    wrap.id = 'studentLibModal';
    wrap.className = 'fixed inset-0 z-[999] bg-slate-900/50 flex items-center justify-center p-4';
    wrap.onclick = (e) => { if (e.target === wrap) wrap.remove(); };
    wrap.innerHTML = `
      <div class="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-amber-200 max-h-[85vh] overflow-y-auto">
        <div class="sticky top-0 bg-amber-50 border-b border-amber-200 p-4 flex items-center justify-between rounded-t-3xl">
          <h3 class="text-sm font-extrabold text-amber-950">📚 Kitabxana</h3>
          <button onclick="document.getElementById('studentLibModal')?.remove()" class="px-3 py-1.5 bg-white border border-amber-200 rounded-xl text-xs font-bold">Bağla</button>
        </div>
        <div class="p-4 space-y-2">${rows}</div>
      </div>`;

    document.body.appendChild(wrap);
  } catch (e) {
    alert('Kitabxana yüklənmədi: ' + e.message);
  }
}

function printStudentLibrary(url) {
  const w = window.open(url, '_blank');
  if (!w) return alert('Pop-up bloklandı.');
  setTimeout(() => { try { w.print(); } catch (e) { /* istifadəçi əl ilə çap edir */ } }, 1500);
}

window.openStudentLibrary = openStudentLibrary;
window.printStudentLibrary = printStudentLibrary;

async function loadFunStats() {
  const el = document.getElementById('funSolvedCount');
  if (!el || !currentStudentData) return;

  try {
    const id = currentStudentData.student.id;
    const res = await fetch(`/api/student/fun-stats?studentId=${encodeURIComponent(id)}`);
    const data = await res.json();
    if (data.success) el.innerText = data.solved || 0;
  } catch (e) { /* sus */ }
}

async function openFunQuiz() {
  if (!currentStudentData) return;

  try {
    const ok = await fetchFunQuestion();

    let modal = document.getElementById('funQuizModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'funQuizModal';
      modal.className = 'fixed inset-0 z-[999] bg-slate-900/50 flex items-center justify-center p-4';
      document.body.appendChild(modal);
    }
    modal.classList.remove('hidden');

    if (!ok) {
      renderFunFinish();
      return;
    }

    renderFunQuestion();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

function renderFunFinish() {
  const modal = document.getElementById('funQuizModal');
  if (!modal) return;

  modal.innerHTML = `
    <div class="bg-white w-full max-w-md rounded-3xl p-5 text-center space-y-3">
      <div class="text-2xl">🎉</div>
      <h3 class="text-base font-extrabold text-slate-900">Bütün sualları həll etdin!</h3>
      <p class="text-xs text-slate-600">Yeni suallar hazırlanır — bir azdan yenidən yoxla.</p>
      <button onclick="closeFunQuiz()" class="w-full py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-bold">Bağla</button>
    </div>`;
  loadFunStats();
}

function renderFunQuestion() {
  const modal = document.getElementById('funQuizModal');
  if (!modal) return;

  const q = funState.questions[funState.index];
  if (!q) {
    modal.innerHTML = `
      <div class="bg-white w-full max-w-md rounded-3xl p-5 text-center space-y-3">
        <div class="text-2xl">🎉</div>
        <h3 class="text-base font-extrabold text-slate-900">Bitdi!</h3>
        <p class="text-xs text-slate-600">Düzgün cavab: <b>${funState.correct}/${funState.questions.length}</b></p>
        <button onclick="closeFunQuiz()" class="w-full py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-bold">Bağla</button>
      </div>`;
    loadFunStats();
    return;
  }

  const options = (q.options || []).map(o => `
    <button onclick="answerFun('${escAttr(q.assignmentId)}','${escAttr(q.questionId)}','${escAttr(o.key)}')" class="w-full text-left p-2.5 rounded-xl border border-slate-200 hover:bg-indigo-50 text-xs">
      <b>${escAttr(o.key)})</b> ${escAttr(o.text)}
    </button>`).join('');

  modal.innerHTML = `
    <div class="bg-white w-full max-w-md rounded-3xl p-5 space-y-3">
      <div class="flex items-center justify-between">
        <span class="text-[11px] font-bold text-indigo-700">🎯 Asudə vaxt</span>
        <button onclick="closeFunQuiz()" class="text-slate-400 text-lg">✕</button>
      </div>
      <div class="text-[10px] font-bold text-slate-400 uppercase">${escAttr(q.header || q.subject || '')} ${q.topic ? '· ' + escAttr(q.topic) : ''}</div>
      <p class="text-sm font-semibold text-slate-800 whitespace-pre-line">${escAttr(q.text)}</p>
      ${options || `<input id="funTextAnswer" placeholder="Cavabınız" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs">
        <button onclick="answerFun('${escAttr(q.assignmentId)}','${escAttr(q.questionId)}', document.getElementById('funTextAnswer').value)" class="w-full py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold">Cavabla</button>`}
      <div id="funAnswerResult" class="hidden p-3 rounded-xl text-xs"></div>
    </div>`;
}

async function answerFun(assignmentId, questionId, answer) {
  if (!currentStudentData) return;
  const box = document.getElementById('funAnswerResult');
  if (!box) return;

  try {
    const res = await fetch('/api/student/fun-answer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentId: currentStudentData.student.id, assignmentId, questionId, answer })
    });
    const data = await res.json();
    if (!data.success) return;

    if (data.correct) funState.correct++;

    box.classList.remove('hidden');
    box.className = `p-3 rounded-xl text-xs ${data.correct ? 'bg-emerald-50 border border-emerald-200 text-emerald-800' : 'bg-rose-50 border border-rose-200 text-rose-800'}`;
    box.innerHTML = `
      <div class="font-bold">${data.correct ? '✅ Düzgün!' : `❌ Səhv — düzgün cavab: ${escAttr(data.correctAnswer || '')}`}</div>
      <div id="funFactText" class="mt-1 text-slate-600">${data.correct ? '⏳ Maraqlı fakt hazırlanır...' : ''}</div>
      <button onclick="nextFunQuestion()" class="mt-2 px-3 py-1.5 bg-indigo-600 text-white rounded-lg font-bold">Növbəti →</button>
      <button onclick="closeFunQuiz()" class="mt-2 ml-1 px-3 py-1.5 bg-slate-100 text-slate-700 rounded-lg font-bold">Bağla</button>`;

    if (data.correct) {
      const q = funState.questions[funState.index] || {};
      try {
        const factRes = await fetch('/api/ai/fun-fact', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topic: q.subject || q.topic || '', question: q.text || '' })
        });
        const fact = await factRes.json();
        const el = document.getElementById('funFactText');
        if (el) el.innerText = fact.success && fact.text ? '💡 ' + fact.text : '';
      } catch (e) { /* sus */ }
    }
  } catch (e) {
    box.classList.remove('hidden');
    box.innerText = 'Xəta: ' + e.message;
  }
}

async function nextFunQuestion() {
  try {
    const ok = await fetchFunQuestion();
    if (!ok) return renderFunFinish();
    renderFunQuestion();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

function closeFunQuiz() {
  const modal = document.getElementById('funQuizModal');
  if (modal) modal.classList.add('hidden');
  loadFunStats();
}

function escAttr(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

window.openFunQuiz = openFunQuiz;
window.answerFun = answerFun;
window.nextFunQuestion = nextFunQuestion;
window.closeFunQuiz = closeFunQuiz;
window.loadFunStats = loadFunStats;
