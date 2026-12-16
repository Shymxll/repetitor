/* =============================================================
   RepetitorAI — Müəllim paneli v3
   1) Axtarış və filtr (borclu / 1 dərs qalan / aşağı nəticə / əlac)
   2) Sinif paneli: dərsin başlaması/bitməsi, rənglər
   3) QR kiosk rejimi (qapıda kamera), əl ilə qeyd (siyahıdan)
   4) Şagird analitikası (sərt müəllim raportu) və qrup çatı
   ============================================================= */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const todayStr = () => new Date().toISOString().slice(0, 10);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  // =============================================================
  // 1. AXTARIŞ VƏ FİLTRLƏR
  // =============================================================
  let tv3Query = '';
  let tv3Filter = 'all';
  let tv3GroupFilter = 'all';
  let tv3StudentSubs = [];

  function dayIndexFromName(name) {
    const n = String(name || '').toLowerCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
    if (n.startsWith('bazar ert') || n === 'b e' || n === 'be') return 1;
    if (n.startsWith('çərşənbə axşam') || n === 'ç a' || n === 'ça') return 2;
    if (n.startsWith('çərşənbə') || n === 'çərş' || n === 'ç') return 3;
    if (n.startsWith('cümə axşam') || n === 'c a' || n === 'ca') return 4;
    if (n.startsWith('cümə') || n === 'c') return 5;
    if (n.startsWith('şənbə') || n === 'ş') return 6;
    if (n.startsWith('bazar') || n === 'b') return 0;
    return -1;
  }

  function avgScoreFor(studentId) {
    const subs = tv3StudentSubs.filter(r => r.student && r.student.id === studentId && r.submission);
    if (subs.length === 0) return { avg: null, count: 0 };
    const sum = subs.reduce((a, r) => a + (Number(r.submission.percentage) || 0), 0);
    return { avg: Math.round(sum / subs.length), count: subs.length };
  }

  async function loadStudentSubmissions() {
    try {
      const res = await fetch(`/api/teacher/submissions?teacherId=${activeTeacher.id}`);
      const data = await res.json();
      tv3StudentSubs = data.submissions || [];
    } catch (e) {
      tv3StudentSubs = [];
    }
  }

  function matchesFilter(s) {
    const pay = s.paymentStatus || {};
    const score = avgScoreFor(s.id);

    if (tv3Filter === 'debtor') return pay.status === 'overdue' || Number(pay.debtLessons) > 0;
    if (tv3Filter === 'due_soon') return pay.status === 'due_soon';
    if (tv3Filter === 'low_score') return score.avg !== null && score.avg < 60;
    if (tv3Filter === 'urgent') {
      return pay.status === 'overdue' || Number(pay.debtLessons) > 0 ||
        pay.status === 'due_soon' ||
        (score.avg !== null && score.avg < 50);
    }
    return true;
  }

  function matchesSearch(s) {
    if (!tv3Query) return true;
    const grp = (currentGroups || []).find(g => g.id === s.groupId);
    const hay = [s.name, s.username, s.studentCode, s.parentName, s.parentPhone, grp ? grp.name : '']
      .join(' ').toLowerCase();
    return hay.includes(tv3Query);
  }

  function paymentBadge(pay) {
    const p = pay || {};
    if (p.status === 'advance') {
      return `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">🟢 ${p.remainingLessons} dərs (+${p.advancePaidLessons || 0})</span>`;
    }
    if (p.status === 'paid') {
      return `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">🟢 ${p.remainingLessons} dərs qalıb</span>`;
    }
    if (p.status === 'due_soon') {
      return `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">🟡 1 dərs qalıb</span>`;
    }
    if (Number(p.debtLessons) > 0) {
      return `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800">🔴 ${p.debtLessons} dərs borc (${p.debtAmount} AZN)</span>`;
    }
    return `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800">🔴 Paket bitib</span>`;
  }

  function renderStudentsTable() {
    const tbody = $('studentsTableBody');
    if (!tbody) return;

    const all = currentStudents || [];
    const filtered = all.filter(s => {
      if (tv3GroupFilter !== 'all' && s.groupId !== tv3GroupFilter) return false;
      return matchesSearch(s) && matchesFilter(s);
    });

    const badge = $('studentCountBadge');
    if (badge) {
      badge.innerText = (tv3Query || tv3Filter !== 'all' || tv3GroupFilter !== 'all')
        ? `${filtered.length} / ${all.length} şagird`
        : `${all.length} şagird`;
    }

    const summary = $('studentFilterSummary');
    if (summary) {
      const labels = {
        all: 'Bütün şagirdlər',
        debtor: 'Pul verməyənlər (borclu)',
        due_soon: 'Ödənişinə 1 dərs qalanlar',
        low_score: 'Aşağı nəticə göstərənlər (orta < 60%)',
        urgent: 'Əlaclar (borc / 1 dərs / nəticə < 50%)'
      };
      summary.innerText = `${labels[tv3Filter] || ''} — ${filtered.length} nəticə`;
    }

    if (all.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9" class="py-8 text-center text-slate-400">Bu müəllimin qeydiyyatında hələ şagird yoxdur. "+ Yeni Şagird" düyməsinə basaraq əlavə edin.</td></tr>`;
      return;
    }

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9" class="py-8 text-center text-slate-400">Filtrə uyğun şagird tapılmadı. Axtarışı təmizləyin və ya başqa filtr seçin.</td></tr>`;
      return;
    }

    const rank = (s) => {
      const p = s.paymentStatus || {};
      if (p.status === 'overdue' || Number(p.debtLessons) > 0) return 0;
      if (p.status === 'due_soon') return 1;
      return 2;
    };
    const sorted = filtered.slice().sort((a, b) => rank(a) - rank(b) || String(a.name).localeCompare(String(b.name), 'az'));

    tbody.innerHTML = sorted.map(s => {
      const grp = (currentGroups || []).find(g => g.id === s.groupId);
      const groupName = grp ? grp.name : 'Təyin edilməyib';
      const studentLink = `${window.location.origin}/student.html?pin=${s.password || s.pin}`;
      const pay = s.paymentStatus || {};
      const score = avgScoreFor(s.id);
      const scoreLabel = score.avg === null
        ? '<span class="text-[10px] text-slate-400">Nəticə yoxdur</span>'
        : `<span class="text-[11px] font-bold ${score.avg >= 70 ? 'text-emerald-700' : score.avg >= 50 ? 'text-amber-700' : 'text-rose-700'}">${score.avg}%</span> <span class="text-[10px] text-slate-400">(${score.count} sınaq)</span>`;

      return `
        <tr class="hover:bg-slate-50 transition">
          <td class="py-3 px-4 font-bold text-slate-800">
            <div class="flex items-center">
              <span class="w-7 h-7 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-xs mr-2">${esc(String(s.name || '?').charAt(0))}</span>
              <div>
                <div>${esc(s.name)}</div>
                <div class="text-[10px] font-normal text-slate-400">Nəticə: ${scoreLabel}</div>
              </div>
            </div>
          </td>
          <td class="py-3 px-4 text-slate-600">${esc(groupName)}</td>
          <td class="py-3 px-4">
            <span class="bg-indigo-50 text-indigo-700 font-mono font-bold px-2 py-0.5 rounded text-xs border border-indigo-200">${esc(s.username || s.studentCode)}</span>
          </td>
          <td class="py-3 px-4 font-mono font-bold text-amber-700">${esc(s.password || s.pin)}</td>
          <td class="py-3 px-4">
            <div class="text-slate-800 font-medium">${esc(s.parentName || '-')}</div>
            <div class="text-slate-400 text-[11px]">${esc(s.parentPhone || '-')}</div>
          </td>
          <td class="py-3 px-4">
            <div class="space-y-1">
              <div>${paymentBadge(pay)}</div>
              ${(() => {
                const total = Number(pay.monthTotalLessons) || Number(pay.lessonsPerCycle) || 8;
                const done = pay.monthTotalLessons !== undefined && pay.monthTotalLessons !== null
                  ? Number(pay.monthHeldLessons) || 0
                  : Math.max(0, total - (Number(pay.remainingLessons) || 0));
                const left = Math.max(0, total - done);
                return `<div class="text-[10px] font-semibold text-indigo-700">📅 Bu ay: ${done}/${total} bitib${pay.inLesson ? ' · 🎥 gedir' : ''} · ${left} qalıb</div>`;
              })()}
              <div class="text-[10px] text-slate-500 font-medium">${grp && grp.feeType === 'per_lesson'
                ? `Dərs sayı ilə: ${pay.perLessonPrice || 10} AZN/dərs`
                : `Aylıq: ${pay.feeAmount || 80} AZN (${pay.lessonsPerCycle || 8} dərs)`}</div>
              <div class="text-[10px] text-slate-400">Ödənilib: <span class="font-bold text-slate-700">${pay.totalAmountPaid || 0} AZN</span></div>
              ${grp && grp.courseId
                ? `<button disabled title="Bu qrup kursa aiddir — ödənişi kurs kabinetindən edin" class="px-2 py-0.5 bg-slate-100 text-slate-400 font-bold rounded text-[10px] inline-flex items-center gap-1 border border-slate-200 cursor-not-allowed">🔒 Ödəniş (kurs)</button>`
                : `<button onclick="openPaymentModal('${s.id}')" class="px-2 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold rounded text-[10px] inline-flex items-center gap-1 border border-indigo-200 transition">💳 Ödəniş</button>`}
            </div>
          </td>
          <td class="py-3 px-4">
            <div class="flex items-center space-x-1">
              <input type="text" readonly value="${esc(studentLink)}" class="bg-slate-100 border border-slate-200 text-[11px] px-2 py-1 rounded w-32 text-slate-600 truncate">
              <button onclick="copyToClipboard('${esc(studentLink)}')" title="Linki Kopyala" class="p-1 hover:bg-slate-200 rounded text-slate-600">📋</button>
            </div>
          </td>
          <td class="py-3 px-4 text-right">
            <a href="/parent.html?code=${esc(s.studentCode)}" target="_blank" class="text-xs text-indigo-600 hover:text-indigo-800 font-semibold underline">Valideyn Paneli →</a>
          </td>
          <td class="py-3 px-4 text-center">
            <button onclick="openEditStudent('${s.id}')" title="Redaktə et" class="p-1.5 text-indigo-500 hover:text-indigo-700 hover:bg-indigo-50 rounded-lg transition">✏️</button>
            <button onclick="deleteStudent('${s.id}', '${esc(String(s.name).replace(/'/g, "\\'"))}')" title="Şagirdi Sil" class="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition font-bold">🗑️</button>
          </td>
        </tr>
      `;
    }).join('');

    const reportSelect = $('reportStudentSelect');
    if (reportSelect) {
      fillReportGroupOptions();
      fillReportStudentOptions(all);
    }

    if (window.lucide) lucide.createIcons();
  }

  function fillReportGroupOptions() {
    const sel = $('reportGroupSelect');
    if (!sel) return;

    const current = sel.value || 'all';
    sel.innerHTML = `<option value="all">Bütün qruplar</option>` +
      (currentGroups || []).map(g => `<option value="${g.id}">${esc(g.name)}</option>`).join('');
    sel.value = currentGroups && currentGroups.some(g => g.id === current) ? current : 'all';
  }

  function fillReportStudentOptions(list) {
    const sel = $('reportStudentSelect');
    if (!sel) return;

    const source = list || currentStudents || [];
    const groupVal = $('reportGroupSelect') ? $('reportGroupSelect').value : 'all';
    const filtered = groupVal === 'all' ? source : source.filter(s => s.groupId === groupVal);

    sel.innerHTML = `<option value="__all__">Hamısı (${groupVal === 'all' ? 'bütün valideynlər' : 'qrupdakı valideynlər'})</option>` +
      filtered.map(s => `<option value="${s.id}">${esc(s.name)} (${esc(s.parentName || 'Valideyn')})</option>`).join('');
  }

  function onReportGroupChange() {
    fillReportStudentOptions();
    generateReportPreview();
  }

  window.onReportGroupChange = onReportGroupChange;

  function fillGroupFilter() {
    const sel = $('groupFilterSelect');
    if (!sel) return;
    const current = sel.value || 'all';
    sel.innerHTML = `<option value="all">Bütün qruplar</option>` +
      (currentGroups || []).map(g => `<option value="${g.id}">${esc(g.name)}</option>`).join('');
    sel.value = currentGroups && currentGroups.some(g => g.id === current) ? current : 'all';
    tv3GroupFilter = sel.value;
  }

  async function loadStudentsV3() {
    if (!activeTeacher) return;
    try {
      const res = await fetch(`/api/students?teacherId=${activeTeacher.id}`);
      const data = await res.json();
      currentStudents = data.students || [];
      await loadStudentSubmissions();
      fillGroupFilter();
      renderStudentsTable();
    } catch (e) {
      console.error('Şagirdlər xətası:', e);
    }
  }

  function handleStudentSearch(value) {
    tv3Query = String(value || '').trim().toLowerCase();
    renderStudentsTable();

    const container = $('groupsCardsContainer');
    if (container) {
      let visible = 0;
      Array.from(container.children).forEach(card => {
        if (!card.querySelector('h4')) return;
        const match = !tv3Query || (card.textContent || '').toLowerCase().includes(tv3Query);
        card.classList.toggle('hidden', !match);
        if (match) visible++;
      });
      const gb = $('groupCountBadge');
      if (gb) gb.innerText = tv3Query ? `${visible} / ${(currentGroups || []).length} qrup` : `${(currentGroups || []).length} qrup`;
    }
  }

  function setStudentFilter(filter) {
    tv3Filter = filter || 'all';
    document.querySelectorAll('[data-st-filter]').forEach(btn => {
      const active = btn.getAttribute('data-st-filter') === tv3Filter;
      btn.className = 'px-3 py-1.5 rounded-xl text-[11px] font-bold border transition ' +
        (active
          ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100');
    });
    renderStudentsTable();
  }

  function handleGroupFilterChange(value) {
    tv3GroupFilter = value || 'all';
    renderStudentsTable();
  }

  window.loadStudents = loadStudentsV3;
  window.handleStudentSearch = handleStudentSearch;
  window.setStudentFilter = setStudentFilter;
  window.handleGroupFilterChange = handleGroupFilterChange;

  // =============================================================
  // 2. SİNİF PANELİ — DƏRSİN BAŞLAMASI / BİTMƏSİ
  // =============================================================
  let tv3Messages = [];
  let tv3Busy = {};
  let tv3Exited = {};
  let tv3LessonTimer = null;
  let tv3Kiosk = { stream: null, raf: null, lastScan: {}, busy: false, checkedIn: 0 };

  function currentGroup() {
    return (currentGroups || []).find(g => g.id === selectedClassroomId) || null;
  }

  function lessonState() {
    const g = currentGroup();
    if (!g || !g.lessonStartedAt) return { started: false, active: false, ended: false, elapsedMin: 0 };

    const started = new Date(g.lessonStartedAt);
    // Dünənki (bitirilməmiş) dərs bu günə keçməsin
    if (started.toDateString() !== new Date().toDateString()) {
      return { started: false, active: false, ended: false, elapsedMin: 0 };
    }

    const elapsedMin = Math.floor((Date.now() - started.getTime()) / 60000);
    const ended = !!g.lessonEndedAt;
    return { started: true, active: !ended, ended, elapsedMin };
  }

  async function loadClassroomPanelV3() {
    const groupSelect = $('classroomGroupSelect');
    const dateInput = $('classroomDateInput');
    const groupId = groupSelect ? groupSelect.value : null;
    const date = dateInput && dateInput.value ? dateInput.value : todayStr();

    if (dateInput && !dateInput.value) dateInput.value = date;
    if (!groupId || !activeTeacher) return;

    selectedClassroomId = groupId;

    try {
      const [sRes, aRes, subRes, attRes, msgRes, stateRes] = await Promise.all([
        fetch(`/api/students?teacherId=${activeTeacher.id}&groupId=${groupId}`),
        fetch(`/api/assignments?teacherId=${activeTeacher.id}`),
        fetch(`/api/teacher/submissions?teacherId=${activeTeacher.id}`),
        fetch(`/api/attendance/${groupId}/${date}`),
        fetch(`/api/messages?teacherId=${activeTeacher.id}&groupId=${groupId}`),
        fetch(`/api/groups/${groupId}/lesson/state`)
      ]);

      const sData = await sRes.json();
      const aData = await aRes.json();
      const subData = await subRes.json();
      const attData = await attRes.json();
      const msgData = await msgRes.json();
      const stateData = await stateRes.json();

      tv3Busy = {};
      if (stateData && stateData.success) {
        (stateData.students || []).forEach(st => {
          if (st.busy) tv3Busy[st.id] = st.busy;
        });
      }

      currentClassroomStudents = sData.students || [];
      teacherAssignments = aData.assignments || [];
      teacherResults = subData.submissions || [];
      tv3Messages = msgData.messages || [];

      // Canlı iştirak: giriş edənlər dərhal görünür (dərs başlamasa da)
      currentClassroomAttendance = {};
      tv3Exited = {};
      (stateData.students || []).forEach(st => {
        if (st.present) currentClassroomAttendance[st.id] = 'present';
        if (st.exited) tv3Exited[st.id] = true;
      });

      try {
        updateOnlineClassButtonUI(groupId);
      } catch (e) {
        console.warn('Online dərs düyməsi yenilənmədi:', e);
      }
      renderLessonBar();
      renderClassroomStudentListV3();

      if (currentSelectedStudent) {
        updateDetailAttendanceBadge(!!currentClassroomAttendance[currentSelectedStudent.id]);
      }

      if (currentClassroomStudents.length > 0 &&
        (!currentSelectedStudent || !currentClassroomStudents.some(s => s.id === currentSelectedStudent.id))) {
        selectClassroomStudent(currentClassroomStudents[0].id);
      }
    } catch (err) {
      console.error('Sinif paneli xətası:', err);
    }
  }

  function renderLessonBar() {
    const bar = $('lessonBar');
    const badges = $('classroomStatsBadges');
    const g = currentGroup();
    if (!bar) return;

    if (!g) {
      bar.innerHTML = `<span class="text-xs text-slate-400">Qrup seçin</span>`;
      return;
    }

    const st = lessonState();
    const presentCount = currentClassroomStudents.filter(s => currentClassroomAttendance[s.id] && !tv3Busy[s.id]).length;

    let lessonButton = '';
    if (!st.started || st.ended) {
      const timeReached = isScheduledTimeReached(g);
      const btnCls = timeReached
        ? 'bg-emerald-600 hover:bg-emerald-700 text-white ring-4 ring-emerald-300/60 animate-pulse'
        : 'bg-emerald-600 hover:bg-emerald-700 text-white';

      lessonButton = `<button onclick="startLesson()" class="px-3.5 py-2 ${btnCls} rounded-xl text-xs font-bold shadow-sm transition flex items-center space-x-1.5">
        <span>▶</span><span>${timeReached ? 'Dərs vaxtıdır — başlat' : 'Dərs başladı'}</span>
      </button>`;
    } else {
      const remain = Math.max(0, 5 - st.elapsedMin);
      lessonButton = `<button onclick="endLesson()" ${remain > 0 ? 'disabled' : ''} class="px-3.5 py-2 rounded-xl text-xs font-bold shadow-sm transition flex items-center space-x-1.5 ${remain > 0 ? 'bg-slate-200 text-slate-500 cursor-not-allowed' : 'bg-rose-600 hover:bg-rose-700 text-white'}">
        <span>⏹</span><span>Dərsi bitir${remain > 0 ? ` (${remain} dəq sonra)` : ''}</span>
      </button>`;
    }

    bar.innerHTML = `
      <div class="flex items-center gap-2 flex-wrap">
        ${lessonButton}
        <button onclick="openLessonReport()" class="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold border border-slate-200 transition">📊 Hesabat</button>
        ${st.active ? `<span class="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">● Dərs davam edir — ${st.elapsedMin} dəq</span>` : ''}
        ${(!st.started || st.ended) && isScheduledTimeReached(g) ? `<span class="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 animate-pulse">⏰ Dərs vaxtı çatıb — başlatmağı unutmayın</span>` : ''}
        ${st.ended ? `<span class="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-slate-100 text-slate-600 border border-slate-200">Dərs bitib</span>` : ''}
      </div>
    `;

    if (badges) {
      badges.innerHTML = `
        <span class="text-xs font-bold px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl">📍 Qoşulan: ${presentCount}</span>
        <span class="text-xs font-bold px-2.5 py-1 bg-rose-50 text-rose-700 border border-rose-200 rounded-xl">Qalan: ${Math.max(0, currentClassroomStudents.length - presentCount)}</span>
        <span class="text-xs font-bold px-2.5 py-1 bg-slate-100 text-slate-600 rounded-xl">Qrup: ${currentClassroomStudents.length} şagird</span>
      `;
    }
  }

  async function apiJson(url, options) {
    const res = await fetch(url, options);
    const raw = await res.text();
    try {
      return JSON.parse(raw);
    } catch (e) {
      throw new Error('Server cavabı JSON deyil — Node prosesi köhnə versiyadadır. Terminalda Ctrl+C edib "npm start" ilə yenidən başladın.');
    }
  }

  async function startLesson() {
    if (!selectedClassroomId) return;
    try {
      const data = await apiJson(`/api/groups/${selectedClassroomId}/lesson/start`, { method: 'POST' });
      if (!data.success) return alert(data.message || 'Dərs başladıla bilmədi');
      applyGroupUpdate(data.group);
      renderLessonBar();
      renderClassroomStudentListV3();
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  async function endLesson() {
    if (!selectedClassroomId) return;
    if (!confirm('Dərsi bitirmək istədiyinizə əminsiniz?')) return;

    try {
      const data = await apiJson(`/api/groups/${selectedClassroomId}/lesson/end`, { method: 'POST' });
      if (!data.success) return alert(data.message || 'Dərs bitirilə bilmədi');
      applyGroupUpdate(data.group);
      renderLessonBar();
      renderClassroomStudentListV3();

      if (data.autoMarkedOnline > 0) {
        alert(`ℹ️ Dərs 50 dəqiqədən çox davam etdi — online qoşulan ${data.autoMarkedOnline} şagird avtomatik iştirak sayıldı.`);
      }
      openLessonReport();
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  function applyGroupUpdate(group) {
    const idx = (currentGroups || []).findIndex(g => g.id === group.id);
    if (idx >= 0) currentGroups[idx] = group;
  }

  // -------------------------------------------------------------
  // DƏRS HESABATI
  // -------------------------------------------------------------
  async function openLessonReport() {
    if (!selectedClassroomId) return;
    const dateInput = $('classroomDateInput');
    const date = dateInput && dateInput.value ? dateInput.value : todayStr();

    ensureModal('tv3ReportModal', `
      <div class="bg-white w-full max-w-lg rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
        <div class="p-4 border-b border-slate-100 flex items-center justify-between">
          <h3 class="text-sm font-bold text-slate-900">📊 Dərs hesabatı</h3>
          <button onclick="closeLessonReport()" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">Bağla</button>
        </div>
        <div id="tv3ReportBody" class="p-4 text-xs text-slate-500">Yüklənir...</div>
      </div>
    `);

    try {
      const data = await apiJson(`/api/groups/${selectedClassroomId}/lesson/report?date=${encodeURIComponent(date)}`);
      if (!data.success) {
        $('tv3ReportBody').innerText = data.message || 'Hesabat alınmadı';
        return;
      }

      const r = data.report;
      const fmt = (iso) => iso ? new Date(iso).toLocaleTimeString('az-AZ', { hour: '2-digit', minute: '2-digit' }) : '—';
      const methodLabel = (m) => m === 'qr' ? 'QR' : m === 'online' ? 'Online' : m === 'teacher' ? 'Əl ilə' : '—';

      const rows = (r.rows || []).map(row => `
        <tr class="border-b border-slate-100">
          <td class="py-2 pr-2 font-bold text-slate-800">${esc(row.name)}</td>
          <td class="py-2 pr-2">
            ${row.present
              ? '<span class="text-emerald-700 font-bold">✅ Gəlib</span>'
              : '<span class="text-rose-600 font-bold">❌ Gəlməyib</span>'}
          </td>
          <td class="py-2 pr-2 text-slate-500">${row.present ? methodLabel(row.method) : '—'}</td>
          <td class="py-2 text-slate-400">${row.markedAt ? new Date(row.markedAt).toLocaleTimeString('az-AZ', { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
        </tr>
      `).join('');

      $('tv3ReportBody').innerHTML = `
        <div class="space-y-3">
          <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
            <div class="text-xs font-bold text-slate-900">${esc(r.group.name)} — ${r.date}</div>
            <div class="text-[11px] text-slate-600">
              Başlama: <b>${fmt(r.startedAt)}</b> · Bitmə: <b>${fmt(r.endedAt)}</b> ·
              Müddət: <b>${r.durationMin === null ? '—' : r.durationMin + ' dəq'}</b>
            </div>
            ${r.isFullLesson
              ? '<div class="text-[10px] font-bold text-emerald-700">● Tam dərs (50+ dəqiqə) — online qoşulanlar avtomatik sayılır</div>'
              : '<div class="text-[10px] font-bold text-amber-700">● Qısa dərs (50 dəqiqədən az)</div>'}
          </div>

          <div class="grid grid-cols-3 gap-2">
            <div class="p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-center">
              <div class="text-[10px] text-emerald-700 font-bold">Gəlib</div>
              <div class="text-lg font-extrabold text-emerald-800">${r.present.length}</div>
            </div>
            <div class="p-2 rounded-xl bg-rose-50 border border-rose-200 text-center">
              <div class="text-[10px] text-rose-700 font-bold">Gəlməyib</div>
              <div class="text-lg font-extrabold text-rose-800">${r.absent.length}</div>
            </div>
            <div class="p-2 rounded-xl bg-indigo-50 border border-indigo-200 text-center">
              <div class="text-[10px] text-indigo-700 font-bold">Online/QR</div>
              <div class="text-lg font-extrabold text-indigo-800">${r.onlineCount}</div>
            </div>
          </div>

          <table class="w-full text-[11px]">
            <thead>
              <tr class="text-slate-400 uppercase text-[9px] text-left">
                <th class="pb-1">Şagird</th>
                <th class="pb-1">İştirak</th>
                <th class="pb-1">Üsul</th>
                <th class="pb-1">Vaxt</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      `;
    } catch (e) {
      $('tv3ReportBody').innerText = 'Xəta: ' + e.message;
    }
  }

  function closeLessonReport() { closeModal('tv3ReportModal'); }

  function scheduledTimeForToday(group) {
    if (!group) return null;
    const entries = (group.daySchedules && Object.keys(group.daySchedules).length > 0)
      ? Object.entries(group.daySchedules)
      : (group.days || []).map(d => [d, group.time || '15:00']);

    const today = new Date().getDay();
    for (const entry of entries) {
      const dayName = entry[0];
      const time = entry[1];
      if (dayIndexFromName(dayName) === today && /^\d{1,2}:\d{2}$/.test(String(time))) {
        return String(time);
      }
    }
    return null;
  }

  async function checkAutoStart() {
    // Dərs AVTOMATİK başlamır — yalnız vaxtı çatanda düymə yanıb-sönür.
    if (!activeTeacher) return;
    const group = currentGroup();
    if (!group) return;
    renderLessonBar();
  }

  function isScheduledTimeReached(group) {
    const scheduled = scheduledTimeForToday(group);
    if (!scheduled) return false;

    const now = new Date();
    const parts = scheduled.split(':');
    const scheduledToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(parts[0]), Number(parts[1]), 0, 0);
    const diffMin = (now - scheduledToday) / 60000;

    return diffMin >= 0 && diffMin <= 90;
  }

  // =============================================================
  // 3. ŞAGİRD SİYAHISI (sinif paneli)
  // =============================================================
  function renderClassroomStudentListV3() {
    const list = $('classroomStudentList');
    const statText = $('attendanceStatText');
    if (!list) return;

    const total = currentClassroomStudents.length;
    const presentCount = currentClassroomStudents.filter(s => currentClassroomAttendance[s.id] && !tv3Busy[s.id]).length;

    if (statText) statText.innerText = `${total} şagirddən ${presentCount}-i dərsdədir`;

    if (total === 0) {
      list.innerHTML = `<div class="p-6 text-center text-xs text-slate-400">Bu qrupda hələ şagird yoxdur.</div>`;
      return;
    }

    list.innerHTML = currentClassroomStudents.map(s => {
      const busy = tv3Busy[s.id];
      const att = currentClassroomAttendance[s.id];
      const isPresent = !busy && !!att;
      const isSelected = currentSelectedStudent && currentSelectedStudent.id === s.id;

      const subs = teacherResults.filter(r => r.student && r.student.id === s.id);
      const asgCount = teacherAssignments.filter(a => a.groupId === selectedClassroomId || !a.groupId).length;
      const missing = Math.max(0, asgCount - subs.length);

      const unread = tv3Messages.filter(m => m.studentId === s.id && m.sender !== 'teacher' && !m.readAt).length;

      let nameCls = 'text-slate-900';
      let statusChip = '';

      if (busy) {
        nameCls = 'text-indigo-700';
        statusChip = `<span class="text-[10px] font-bold text-indigo-700">📚 ${esc(busy.subject)} dərsindədir</span>`;
      } else if (isPresent) {
        nameCls = 'text-emerald-700';
        statusChip = `<span class="text-[10px] font-bold text-emerald-700">🟢 Girdi</span>`;
      } else if (tv3Exited[s.id]) {
        statusChip = `<span class="text-[10px] font-bold text-slate-500">⚪ Çıxdı</span>`;
      } else {
        statusChip = `<span class="text-[10px] text-slate-400">—</span>`;
      }

      const taskBadge = subs.length >= asgCount && asgCount > 0
        ? `<span class="text-[10px] font-bold text-emerald-700">✅ ${subs.length}/${asgCount}</span>`
        : `<span class="text-[10px] font-bold ${subs.length > 0 ? 'text-amber-700' : 'text-rose-600'}">📋 ${subs.length}/${asgCount}${missing > 0 ? ` · ${missing} gözləyir` : ''}</span>`;

      return `
        <div data-student-row="${s.id}" onclick="selectClassroomStudent('${s.id}')" class="p-3 hover:bg-slate-50 cursor-pointer transition flex items-center justify-between gap-2 ${isSelected ? 'bg-indigo-50/70 border-l-4 border-indigo-600' : ''}">
          <div class="flex items-center space-x-2.5 min-w-0">
            <div class="w-8 h-8 rounded-xl ${isPresent ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-600'} flex items-center justify-center font-bold text-xs flex-shrink-0">
              ${esc(String(s.name || '?').charAt(0))}
            </div>
            <div class="min-w-0">
              <h4 class="text-xs font-bold truncate ${nameCls}">${esc(s.name)}${unread > 0 ? ` <span class="ml-1 inline-flex items-center justify-center w-4 h-4 rounded-full bg-rose-500 text-white text-[9px]">${unread}</span>` : ''}</h4>
              <div class="flex items-center space-x-1.5 text-[10px] text-slate-400 mt-0.5">
                ${taskBadge}
                <span>•</span>
                ${statusChip}
              </div>
            </div>
          </div>

          <div class="flex items-center gap-1 flex-shrink-0" onclick="event.stopPropagation()">
            <button onclick="copyOnlineLink('${s.id}')" title="Online dərs linki" class="px-2 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-[10px] font-bold transition">🔗</button>
            <button onclick="openStudentAnalysis('${s.id}')" title="AI analitika" class="px-2 py-1 rounded-lg bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 text-[10px] font-bold transition">🧠</button>
            <button onclick="openStudentChat('${s.id}')" title="Şagirdə yaz" class="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[10px] font-bold transition">💬</button>
          </div>
        </div>
      `;
    }).join('');
  }

  function openStudentChat(studentId) {
    selectClassroomStudent(studentId);
    switchDetailTab('chat');

    if (activeTeacher) {
      fetch('/api/messages/mark-read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teacherId: activeTeacher.id, studentId, onlyIncoming: true })
      }).then(() => loadTeacherMail()).catch(() => {});
    }
  }

  // =============================================================
  // 4. MODAL SİSTEMİ
  // =============================================================
  function ensureModal(id, innerHtml) {
    let modal = $(id);
    if (!modal) {
      modal = document.createElement('div');
      modal.id = id;
      modal.className = 'fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-sm hidden items-center justify-center p-4';
      document.body.appendChild(modal);
    }
    modal.innerHTML = innerHtml;
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    return modal;
  }

  function closeModal(id) {
    const modal = $(id);
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }
  }

  // =============================================================
  // 5. QR KIOSK — qapıda davamlı skan
  // =============================================================
  function openKiosk() {
    const group = currentGroup();
    if (!group) return alert('Əvvəlcə qrup seçin.');

    ensureModal('tv3KioskModal', `
      <div class="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
        <div class="p-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 class="text-sm font-bold text-slate-900">📷 Qapı rejimi</h3>
            <p class="text-[11px] text-slate-500">${esc(group.name)} — şagirdlər növbə ilə QR göstərsin</p>
          </div>
          <button onclick="closeKiosk()" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">Bağla</button>
        </div>

        <div class="relative bg-black">
          <video id="tv3KioskVideo" class="w-full h-64 object-cover" playsinline muted></video>
          <div class="absolute inset-x-0 bottom-0 p-2 bg-black/60 text-white text-xs" id="tv3KioskLast">Kamera hazırlanır...</div>
        </div>

        <div class="p-4 space-y-3">
          <div class="flex items-center justify-between">
            <span class="text-[11px] font-bold text-slate-600">Qeydə alınan: <span id="tv3KioskCount">0</span></span>
            <span class="text-[10px] text-slate-400">Kod avtomatik oxunur</span>
          </div>
          <div id="tv3KioskLog" class="max-h-28 overflow-y-auto space-y-1 text-[11px]"></div>
          <div id="tv3KioskError" class="hidden text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2 leading-relaxed"></div>
        </div>
      </div>
    `);

    startKioskCamera();
  }

  function closeKiosk() {
    stopKioskCamera();
    closeModal('tv3KioskModal');
  }

  async function startKioskCamera() {
    const video = $('tv3KioskVideo');
    const errBox = $('tv3KioskError');
    const lastBox = $('tv3KioskLast');

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (errBox) {
        errBox.classList.remove('hidden');
        errBox.innerText = 'Bu brauzer kameranı dəstəkləmir. Chrome/Edge-in son versiyasını istifadə edin.';
      }
      return;
    }

    try {
      tv3Kiosk.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }, audio: false
      });
      video.srcObject = tv3Kiosk.stream;
      await video.play();
      if (lastBox) lastBox.innerText = 'Kamera aktivdir — QR göstərin';
      startKioskLoop(video);
    } catch (e) {
      if (errBox) {
        errBox.classList.remove('hidden');
        errBox.innerHTML = `Kamera açılmadı: <b>${esc(e.message)}</b><br>
          Chrome/Edge-də ünvan çubuğundaki qıfıl və ya kamera işarəsinə basıb "Kamera" icazəsini <b>Allow</b> edin, sonra yenidən cəhd edin.`;
      }
      if (lastBox) lastBox.innerText = 'Kamera icazəsi verilməyib';
    }
  }

  function stopKioskCamera() {
    if (tv3Kiosk.raf) cancelAnimationFrame(tv3Kiosk.raf);
    tv3Kiosk.raf = null;
    if (tv3Kiosk.stream) {
      tv3Kiosk.stream.getTracks().forEach(t => t.stop());
      tv3Kiosk.stream = null;
    }
  }

  function kioskLog(text, ok) {
    const log = $('tv3KioskLog');
    if (!log) return;
    const div = document.createElement('div');
    div.className = 'px-2 py-1 rounded-lg ' + (ok
      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
      : 'bg-rose-50 text-rose-800 border border-rose-200');
    div.innerText = text;
    log.prepend(div);
    while (log.children.length > 8) log.removeChild(log.lastChild);
  }

  function startKioskLoop(video) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let detector = null;
    if ('BarcodeDetector' in window) {
      try { detector = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { detector = null; }
    }

    const tick = async () => {
      if (!tv3Kiosk.stream) return;

      if (video.readyState >= 2 && !tv3Kiosk.busy) {
        canvas.width = video.videoWidth || 320;
        canvas.height = video.videoHeight || 240;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        let code = '';
        if (detector) {
          try {
            const found = await detector.detect(canvas);
            if (found && found.length > 0) code = found[0].rawValue || '';
          } catch (e) { /* jsQR-a keç */ }
        }
        if (!code && typeof window.jsQR === 'function') {
          const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const qr = window.jsQR(frame.data, frame.width, frame.height, { inversionAttempts: 'dontInvert' });
          if (qr && qr.data) code = qr.data;
        }

        if (code && code.indexOf('RPA:') === 0) {
          const parts = code.split(':');
          const sid = parts[1] || '';
          const now = Date.now();
          if (!tv3Kiosk.lastScan[sid] || now - tv3Kiosk.lastScan[sid] > 60000) {
            tv3Kiosk.lastScan[sid] = now;
            tv3Kiosk.busy = true;
            await kioskCheckIn(code);
            tv3Kiosk.busy = false;
          }
        }
      }

      tv3Kiosk.raf = requestAnimationFrame(tick);
    };

    tv3Kiosk.raf = requestAnimationFrame(tick);
  }

  async function kioskCheckIn(code) {
    const lastBox = $('tv3KioskLast');
    try {
      const res = await fetch('/api/attendance/qr-checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, groupId: selectedClassroomId })
      });
      const data = await res.json();

      if (!data.success) {
        kioskLog(`❌ ${data.message || 'Qəbul edilmədi'}`, false);
        if (lastBox) lastBox.innerText = data.message || 'Xəta';
        return;
      }

      if (data.ignored) {
        kioskLog(`ℹ️ ${data.studentName}: ${data.message || 'Təkrar qeyd gözlədilir'}`, true);
        if (lastBox) lastBox.innerText = data.message || '1 dəqiqə gözləyin';
        return;
      }

      await loadClassroomPanelV3();

      tv3Kiosk.checkedIn += 1;
      const countEl = $('tv3KioskCount');
      if (countEl) countEl.innerText = tv3Kiosk.checkedIn;
      if (lastBox) lastBox.innerText = `${data.state === 'in' ? '✅ Giriş' : '🚪 Çıxış'}: ${data.studentName}`;
      kioskLog(`${data.state === 'in' ? '➡️ Giriş' : '🚪 Çıxış'}: ${data.studentName}`, true);
    } catch (e) {
      kioskLog(`❌ Şəbəkə xətası: ${e.message}`, false);
    }
  }

  // =============================================================
  // 6. ƏL İLƏ QEYD — siyahıdan seçmə
  // =============================================================
  function openManualAttendance() {
    const group = currentGroup();
    if (!group) return alert('Əvvəlcə qrup seçin.');

    const rows = currentClassroomStudents.map(s => {
      const present = !!currentClassroomAttendance[s.id];
      const busy = tv3Busy[s.id];

      const note = busy
        ? `<span class="text-[10px] font-bold text-indigo-700">📚 ${esc(busy.subject)} dərsindədir</span>`
        : (present ? '<span class="text-[10px] font-bold text-emerald-700">Dərsdədir</span>' : '');

      return `
        <div class="flex items-center justify-between p-2.5 rounded-xl border ${present ? 'bg-emerald-50 border-emerald-200' : busy ? 'bg-indigo-50/60 border-indigo-200' : 'bg-white border-slate-200'}">
          <span class="flex items-center gap-2">
            <span class="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center text-xs font-bold">${esc(String(s.name).charAt(0))}</span>
            <span class="text-xs font-bold text-slate-800">${esc(s.name)}</span>
          </span>
          <span class="flex items-center gap-2">
            ${note}
            ${busy ? '' : `<button onclick="togglePresenceFromModal('${s.id}')" class="px-3 py-1.5 rounded-lg border text-[11px] font-bold ${present ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-emerald-600 text-white border-emerald-600'}">${present ? '🚪 Çıxış' : '➡️ Giriş'}</button>`}
          </span>
        </div>
      `;
    }).join('') || '<p class="text-xs text-slate-400 text-center py-4">Bu qrupda şagird yoxdur.</p>';

    ensureModal('tv3ManualModal', `
      <div class="bg-white w-full max-w-sm rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
        <div class="p-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 class="text-sm font-bold text-slate-900">✍️ Əl ilə giriş / çıxış</h3>
            <p class="text-[11px] text-slate-500">${esc(group.name)} — yalnız bu qrupun şagirdləri</p>
          </div>
          <button onclick="closeManualAttendance()" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">Bağla</button>
        </div>
        <div class="p-4 space-y-2 max-h-80 overflow-y-auto">${rows}</div>
        <div class="p-4 border-t border-slate-100 space-y-2">
          <button onclick="resetGroupAttendance()" class="w-full py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold">🧹 Bugünkü iştirakı sıfırla</button>
          <button onclick="closeManualAttendance()" class="w-full py-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">Bağla</button>
        </div>
      </div>
    `);
  }

  function closeManualAttendance() { closeModal('tv3ManualModal'); }

  async function togglePresenceFromModal(studentId) {
    await togglePresence(studentId);
    const modal = $('tv3ManualModal');
    if (modal && !modal.classList.contains('hidden')) openManualAttendance();
  }

  async function saveManualAttendance() {
    const dateInput = $('classroomDateInput');
    const date = dateInput && dateInput.value ? dateInput.value : todayStr();
    const checks = Array.from(document.querySelectorAll('.tv3ManualCheck:checked:not(:disabled)'));

    if (checks.length === 0) {
      alert('Ən azı bir şagird seçin.');
      return;
    }

    let done = 0;
    const errors = [];

    for (const cb of checks) {
      try {
        const res = await fetch('/api/attendance/mark', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ groupId: selectedClassroomId, studentId: cb.value, date, present: true })
        });
        const data = await res.json();
        if (data.success) {
          currentClassroomAttendance[cb.value] = 'teacher';
          done++;
        } else if (data.message && errors.indexOf(data.message) === -1) {
          errors.push(data.message);
        }
      } catch (e) {
        if (errors.indexOf(e.message) === -1) errors.push(e.message);
      }
    }

    closeManualAttendance();
    renderClassroomStudentListV3();
    renderLessonBar();

    if (done > 0) alert(`✅ ${done} şagird üçün iştirak qeyd olundu.`);
    if (errors.length > 0) alert('⚠️ ' + errors.join('\n'));
  }

  // =============================================================
  // 7. ŞAGİRD ANALİTİKASI (sərt müəllim raportu)
  // =============================================================
  async function openStudentAnalysis(studentId) {
    const student = currentClassroomStudents.find(s => s.id === studentId);
    if (!student) return;

    ensureModal('tv3AnalysisModal', `
      <div class="bg-white w-full max-w-lg rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
        <div class="p-4 border-b border-slate-100 flex items-center justify-between">
          <h3 class="text-sm font-bold text-slate-900">🧠 ${esc(student.name)} — analitika</h3>
          <button onclick="closeStudentAnalysis()" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">Bağla</button>
        </div>
        <div id="tv3AnalysisBody" class="p-4 text-xs text-slate-500">Yüklənir...</div>
      </div>
    `);

    try {
      const res = await fetch(`/api/teacher/students/${studentId}/analysis`);
      const data = await res.json();
      if (!data.success) {
        $('tv3AnalysisBody').innerText = data.message || 'Analitika alınmadı';
        return;
      }

      const a = data.analysis;
      const m = a.metrics;
      const color = a.verdict.level === 'yaxsi' ? 'emerald'
        : a.verdict.level === 'orta' ? 'amber' : 'rose';

      const metric = (label, value) => `
        <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
          <div class="text-[10px] text-slate-400 font-bold uppercase">${label}</div>
          <div class="text-sm font-extrabold text-slate-800 mt-0.5">${value}</div>
        </div>`;

      $('tv3AnalysisBody').innerHTML = `
        <div class="space-y-3">
          <div class="p-3 rounded-2xl bg-${color}-50 border border-${color}-200">
            <div class="text-[11px] font-bold text-${color}-800">${esc(a.verdict.label)}</div>
            <p class="text-[11px] text-slate-600 mt-1">${esc(a.recommendation)}</p>
          </div>

          <div class="grid grid-cols-2 gap-2">
            ${metric('Orta nəticə', (m.avgPercentage || 0) + '%')}
            ${metric('Sınaqlar', `${m.finishedTests}/${m.totalAssignments}`)}
            ${metric('Davamiyyət', m.attendanceRate === null ? 'Qeyd yox' : m.attendanceRate + '%')}
            ${metric('Sərf olunan vaxt', m.totalMinutes + ' dəq')}
            ${metric('Ödəniş', m.paymentStatus === 'overdue' ? 'Borc var' : m.paymentStatus === 'due_soon' ? '1 dərs qalıb' : 'Qaydasında')}
            ${metric('Oxunmamış mesaj', m.unreadMessages)}
          </div>

          <div>
            <div class="text-[11px] font-bold text-slate-700 mb-1">Faktlar</div>
            <ul class="space-y-1">${(a.facts || []).map(f => `<li class="text-[11px] text-slate-600">• ${esc(f)}</li>`).join('')}</ul>
          </div>

          <div>
            <div class="text-[11px] font-bold text-rose-700 mb-1">Risklər</div>
            <ul class="space-y-1">${(a.risks || []).map(r => `<li class="text-[11px] text-rose-700">▲ ${esc(r)}</li>`).join('')}</ul>
          </div>

          <div class="p-2.5 rounded-xl bg-slate-900 text-slate-100">
            <div class="text-[10px] font-bold text-amber-300 uppercase mb-1">Müəllim üçün qərar</div>
            <p class="text-[11px] leading-relaxed">${esc(a.recommendation)}</p>
          </div>
        </div>
      `;
    } catch (e) {
      $('tv3AnalysisBody').innerText = 'Xəta: ' + e.message;
    }
  }

  function closeStudentAnalysis() { closeModal('tv3AnalysisModal'); }

  // =============================================================
  // 8. QRUP MESAJI
  // =============================================================
  function openGroupMessage() {
    const group = currentGroup();
    if (!group) return alert('Əvvəlcə qrup seçin.');

    ensureModal('tv3GroupMsgModal', `
      <div class="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
        <div class="p-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 class="text-sm font-bold text-slate-900">💬 Qrupa mesaj</h3>
            <p class="text-[11px] text-slate-500">${esc(group.name)} — bütün şagirdlər görəcək</p>
          </div>
          <button onclick="closeGroupMessage()" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">Bağla</button>
        </div>
        <div class="p-4 space-y-2">
          <textarea id="tv3GroupMsgText" rows="4" placeholder="Mesajınızı yazın..." class="w-full text-xs px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"></textarea>
          <button onclick="sendGroupMessage()" class="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold">Göndər</button>
        </div>
      </div>
    `);
  }

  function closeGroupMessage() { closeModal('tv3GroupMsgModal'); }

  async function sendGroupMessage() {
    const text = ($('tv3GroupMsgText').value || '').trim();
    if (!text) return;

    try {
      const res = await fetch('/api/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          teacherId: activeTeacher.id,
          groupId: selectedClassroomId,
          sender: 'teacher',
          senderName: activeTeacher.name,
          text
        })
      });
      const data = await res.json();
      if (data.success) {
        tv3Messages.push(data.message);
        closeGroupMessage();
        loadClassroomPanelV3();
      }
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  // =============================================================
  // 9. İNİTİALİZASİYA
  // =============================================================
  async function refreshBusyState() {
    if (!selectedClassroomId) return;
    try {
      const res = await fetch(`/api/groups/${selectedClassroomId}/lesson/state`);
      const data = await res.json();
      if (!data.success) return;
      const next = {};
      (data.students || []).forEach(st => {
        if (st.busy) next[st.id] = st.busy;
      });
      tv3Busy = next;

      // Başqa dərsdə olan şagird bu dərsdə iştirak sayılmır
      Object.keys(tv3Busy).forEach(id => {
        if (currentClassroomAttendance[id]) delete currentClassroomAttendance[id];
      });
    } catch (e) { /* səssiz */ }
  }

  async function toggleGroupPublic(groupId, makePublic) {
    try {
      const res = await fetch(`/api/groups/${groupId}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPublic: !!makePublic })
      });
      const data = await res.json();
      if (!data.success) return alert(data.message || 'Alınmadı');
      await loadGroups();
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  async function editGroupCapacity(groupId) {
    const group = (currentGroups || []).find(g => g.id === groupId);
    if (!group) return;

    const current = Number(group.maxStudents) || 8;
    const value = prompt(`"${group.name}" üçün maksimum şagird sayı (1-50):`, current);
    if (value === null) return;

    const max = Number(value);
    if (!max || max < 1 || max > 50) return alert('1 ilə 50 arasında rəqəm daxil edin.');

    try {
      const res = await fetch(`/api/groups/${groupId}/capacity`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ maxStudents: max })
      });
      const data = await res.json();
      if (!data.success) return alert(data.message || 'Alınmadı');
      await loadGroups();
      if (groupId === selectedClassroomId) loadClassroomPanelV3();
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  async function openGroupDisplay(groupId) {
    const group = (currentGroups || []).find(g => g.id === groupId);
    if (!group) return;

    const showSeats = group.showSeats !== false;
    const showPrice = group.showPrice !== false;
    const showPhoto = group.showPhoto !== false;

    ensureModal('tv3DisplayModal', `
      <div class="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
        <div class="p-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 class="text-sm font-bold text-slate-900">🎛 Axtarışda nə görünsün?</h3>
            <p class="text-[11px] text-slate-500">${esc(group.name)}</p>
          </div>
          <button onclick="closeGroupDisplay()" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">Bağla</button>
        </div>

        <div class="p-4 space-y-2 text-xs">
          <label class="flex items-center justify-between p-3 rounded-xl border border-slate-200 cursor-pointer">
            <span class="font-bold text-slate-700">👥 Boş yer sayı görünsün</span>
            <input id="dispSeats" type="checkbox" class="text-indigo-600 rounded" ${showSeats ? 'checked' : ''}>
          </label>
          <label class="flex items-center justify-between p-3 rounded-xl border border-slate-200 cursor-pointer">
            <span class="font-bold text-slate-700">💰 Qiymət görünsün</span>
            <input id="dispPrice" type="checkbox" class="text-indigo-600 rounded" ${showPrice ? 'checked' : ''}>
          </label>
          <label class="flex items-center justify-between p-3 rounded-xl border border-slate-200 cursor-pointer">
            <span class="font-bold text-slate-700">🖼️ Profil şəklim görünsün</span>
            <input id="dispPhoto" type="checkbox" class="text-indigo-600 rounded" ${showPhoto ? 'checked' : ''}>
          </label>

          <p class="text-[10px] text-slate-400 leading-relaxed">
            Söndürsəniz, həmin məlumat axtarış kartında göstərilməyəcək. "Yer var" filtri yenə işləyəcək.
          </p>
        </div>

        <div class="p-4 border-t border-slate-100 flex gap-2">
          <button onclick="closeGroupDisplay()" class="flex-1 py-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">İmtina</button>
          <button onclick="saveGroupDisplay('${group.id}')" class="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold">Yadda saxla</button>
        </div>
      </div>
    `);
  }

  function closeGroupDisplay() { closeModal('tv3DisplayModal'); }

  async function saveGroupDisplay(groupId) {
    try {
      const res = await fetch(`/api/groups/${groupId}/display`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          showSeats: $('dispSeats').checked,
          showPrice: $('dispPrice').checked,
          showPhoto: $('dispPhoto').checked
        })
      });
      const data = await res.json();
      if (!data.success) return alert(data.message || 'Alınmadı');
      closeGroupDisplay();
      await loadGroups();
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  window.openGroupDisplay = openGroupDisplay;
  window.closeGroupDisplay = closeGroupDisplay;
  window.saveGroupDisplay = saveGroupDisplay;

  window.toggleGroupPublic = toggleGroupPublic;
  window.editGroupCapacity = editGroupCapacity;

  async function refreshLeadsBadge() {
    if (!activeTeacher) return;

    try {
      const res = await fetch(`/api/teacher/leads?teacherId=${activeTeacher.id}`);
      const data = await res.json();
      const count = (data.leads || []).length;
      const badge = $('leadsCountBadge');
      if (badge) {
        badge.innerText = count;
        badge.classList.toggle('bg-rose-600', count > 0);
        badge.classList.toggle('bg-emerald-600', count === 0);
      }
    } catch (e) { /* sus */ }
  }

  window.refreshLeadsBadge = refreshLeadsBadge;

  async function openTeacherLeads() {
    ensureModal('tv3LeadsModal', `
      <div class="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
        <div class="p-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 class="text-sm font-bold text-slate-900">📨 Gələn müraciətlər</h3>
            <p class="text-[11px] text-slate-500">Axtarış saytından yazıblar</p>
          </div>
          <button onclick="closeTeacherLeads()" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">Bağla</button>
        </div>
        <div id="tv3LeadsBody" class="p-4 space-y-2 max-h-96 overflow-y-auto text-xs text-slate-500">Yüklənir...</div>
      </div>
    `);

    try {
      const res = await fetch(`/api/teacher/leads?teacherId=${activeTeacher.id}`);
      const data = await res.json();
      const leads = data.leads || [];

      const badge = $('leadsCountBadge');
      if (badge) badge.innerText = leads.length;

      $('tv3LeadsBody').innerHTML = leads.length
        ? leads.map(l => `
            <div class="p-3 rounded-2xl border border-slate-200 space-y-1">
              <div class="flex items-center justify-between gap-2">
                <b class="text-slate-800">${esc(l.name)}</b>
                <span class="text-[10px] text-slate-400">${new Date(l.createdAt).toLocaleString('az-AZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
              </div>
              <div class="text-[11px] text-slate-500">${esc(l.groupName || '')}</div>
              <a href="tel:${esc(l.phone)}" class="inline-block text-[11px] font-bold text-indigo-700">${esc(l.phone)}</a>
              ${l.message ? `<p class="text-[11px] text-slate-600">${esc(l.message)}</p>` : ''}
            </div>
          `).join('')
        : '<p class="text-xs text-slate-400 text-center py-4">Hələ müraciət yoxdur.</p>';
    } catch (e) {
      const body = $('tv3LeadsBody');
      if (body) body.innerText = 'Xəta: ' + e.message;
    }
  }

  function closeTeacherLeads() { closeModal('tv3LeadsModal'); }

  window.openTeacherLeads = openTeacherLeads;
  window.closeTeacherLeads = closeTeacherLeads;

  // -------------------------------------------------------------
  // MÜƏLLİM PROFİLİ (ictimai bioqrafiya, kitablar, videolar)
  // -------------------------------------------------------------
  let tpMapInstance = null;
  let tpMapMarker = null;

  function initTeacherMap(lat, lng) {
    const el = $('tpMap');
    if (!el) return;

    if (!window.L) {
      el.innerHTML = '<p class="p-3 text-[11px] text-slate-400">Xəritə yüklənmədi (internet yoxdur).</p>';
      return;
    }

    const la = Number(lat) || 40.4093;
    const ln = Number(lng) || 49.8671;

    if (tpMapInstance) {
      tpMapInstance.remove();
      tpMapInstance = null;
      tpMapMarker = null;
    }

    tpMapInstance = L.map(el).setView([la, ln], (Number(lat) && Number(lng)) ? 14 : 11);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap'
    }).addTo(tpMapInstance);

    if (Number(lat) && Number(lng)) {
      tpMapMarker = L.marker([la, ln]).addTo(tpMapInstance);
    }

    tpMapInstance.on('click', (e) => {
      const p = e.latlng;
      if ($('tpLat')) $('tpLat').value = p.lat;
      if ($('tpLng')) $('tpLng').value = p.lng;

      if (tpMapMarker) tpMapMarker.setLatLng(p);
      else tpMapMarker = L.marker(p).addTo(tpMapInstance);
    });

    setTimeout(() => { if (tpMapInstance) tpMapInstance.invalidateSize(); }, 250);
  }

  async function openTeacherProfile() {
    if (!activeTeacher) return;

    ensureModal('tv3ProfileModal', `
      <div class="bg-white w-full max-w-2xl rounded-3xl shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
        <div class="p-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 class="text-sm font-bold text-slate-900">🪪 Müəllim profili</h3>
            <p class="text-[11px] text-slate-500">Bu məlumat axtarış saytında ictimai profil kimi görünəcək</p>
          </div>
          <button onclick="closeTeacherProfile()" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">Bağla</button>
        </div>

        <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
          <div>
            <label class="block font-bold text-slate-600 mb-1">Ad, Soyad</label>
            <input id="tpFullName" type="text" placeholder="Məs: Nərgiz Əliyeva" class="w-full px-3 py-2 rounded-xl border border-slate-200">
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label class="block font-bold text-slate-600 mb-1">Təcrübə (il)</label>
              <input id="tpExperience" type="text" placeholder="Məs: 12" class="w-full px-3 py-2 rounded-xl border border-slate-200">
            </div>
            <div>
              <label class="block font-bold text-slate-600 mb-1">Dillər</label>
              <input id="tpLanguages" type="text" placeholder="Azərbaycan, Rus, İngilis" class="w-full px-3 py-2 rounded-xl border border-slate-200">
            </div>
            <div>
              <label class="block font-bold text-slate-600 mb-1">Foto</label>
              <div class="flex items-center gap-2">
                <img id="tpPhotoPreview" class="w-10 h-10 rounded-xl object-cover border border-slate-200 hidden" alt="">
                <label class="px-3 py-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-[11px] font-bold cursor-pointer">
                  📁 Yaddaşdan yüklə
                  <input id="tpPhotoFile" type="file" accept="image/*" class="hidden" onchange="uploadTeacherPhoto(this)">
                </label>
              </div>
              <input id="tpPhoto" type="hidden">
            </div>
          </div>

          <div>
            <label class="block font-bold text-slate-600 mb-1">Haqqımda (geniş bioqrafiya)</label>
            <textarea id="tpBio" rows="5" placeholder="Təhsil, təcrübə, dərs metodunuz, nəticələriniz..." class="w-full px-3 py-2 rounded-xl border border-slate-200"></textarea>
          </div>

          <div>
            <label class="block font-bold text-slate-600 mb-1">Təhsil</label>
            <textarea id="tpEducation" rows="2" placeholder="BDU, Riyaziyyat fakültəsi (2008-2012)" class="w-full px-3 py-2 rounded-xl border border-slate-200"></textarea>
          </div>

          <div>
            <label class="block font-bold text-slate-600 mb-1">İş yerləri / təcrübə (hər sətirdə bir)</label>
            <textarea id="tpWorkplaces" rows="3" placeholder="132 nömrəli məktəb — riyaziyyat müəllimi (2012-2018)&#10;Fərdi repetitor (2018-indiyədək)" class="w-full px-3 py-2 rounded-xl border border-slate-200"></textarea>
          </div>

          <div>
            <label class="block font-bold text-slate-600 mb-1">Sertifikatlar / kurslar (hər sətirdə bir)</label>
            <textarea id="tpCertificates" rows="2" placeholder="DİM müəllim sertifikatı — 2021&#10;Google Classroom kursu" class="w-full px-3 py-2 rounded-xl border border-slate-200"></textarea>
          </div>

          <div>
            <label class="block font-bold text-slate-600 mb-1">Nailiyyətlər / nəticələr</label>
            <textarea id="tpAchievements" rows="2" placeholder="Hər il 10+ şagird 600+ bal toplayır..." class="w-full px-3 py-2 rounded-xl border border-slate-200"></textarea>
          </div>

          <div>
            <label class="block font-bold text-slate-600 mb-1">İstifadə etdiyim kitablar (hər sətirdə bir)</label>
            <textarea id="tpBooks" rows="3" placeholder="Master Məntiq — R. Hüseynov&#10;DİM Riyaziyyat toplusu — 2024" class="w-full px-3 py-2 rounded-xl border border-slate-200"></textarea>
          </div>

          <div>
            <label class="block font-bold text-slate-600 mb-1">YouTube linkləri (hər sətirdə bir)</label>
            <textarea id="tpYoutube" rows="3" placeholder="https://youtube.com/watch?v=..." class="w-full px-3 py-2 rounded-xl border border-slate-200"></textarea>
          </div>

          <div>
            <label class="block font-bold text-slate-600 mb-1">Tədris metodu</label>
            <textarea id="tpMethods" rows="2" placeholder="Test-analiz, hər səhvin izahı, həftəlik sınaq..." class="w-full px-3 py-2 rounded-xl border border-slate-200"></textarea>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label class="block font-bold text-slate-600 mb-1">Telegram</label>
              <input id="tpTelegram" type="text" placeholder="@username" class="w-full px-3 py-2 rounded-xl border border-slate-200">
            </div>
            <div>
              <label class="block font-bold text-slate-600 mb-1">Instagram</label>
              <input id="tpInstagram" type="text" placeholder="@username" class="w-full px-3 py-2 rounded-xl border border-slate-200">
            </div>
            <div>
              <label class="block font-bold text-slate-600 mb-1">Veb sayt</label>
              <input id="tpWebsite" type="text" placeholder="https://..." class="w-full px-3 py-2 rounded-xl border border-slate-200">
            </div>
          </div>

          <div class="flex items-end gap-2">
            <div class="flex-1">
              <label class="block font-bold text-slate-600 mb-1">Telefon (ictimai)</label>
              <input id="tpPhone" type="tel" placeholder="+994 50 123 45 67" class="w-full px-3 py-2 rounded-xl border border-slate-200">
            </div>
          </div>

          <div>
            <label class="block font-bold text-slate-600 mb-1">Ünvan (şəhər, rayon, küçə)</label>
            <input id="tpAddress" type="text" placeholder="Məs: Bakı, Nərimanov, Təbriz küç. 12" class="w-full px-3 py-2 rounded-xl border border-slate-200">
            <div id="tpMap" class="w-full h-44 rounded-xl border border-slate-200 mt-2"></div>
            <input type="hidden" id="tpLat">
            <input type="hidden" id="tpLng">
            <p class="text-[10px] text-slate-400 mt-1">Xəritəyə klikləyin — dərs keçdiyiniz məntəqə qeyd olunur.</p>
          </div>

          <div class="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
            <p class="text-[11px] font-bold text-slate-700">İctimai profildə nə görünsün?</p>

            <label class="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 cursor-pointer">
              <span class="text-[11px] font-extrabold text-slate-800">Məni hamı görsün (axtarışda)</span>
              <input id="tpVisPublic" type="checkbox" class="rounded" checked onchange="toggleVisibilityOptions()">
            </label>

            <div id="tpVisOptions" class="grid grid-cols-2 gap-2 text-[11px] font-semibold text-slate-600">
              <label class="flex items-center gap-1"><input id="tpVisPhone" type="checkbox" class="rounded"> Telefon</label>
              <label class="flex items-center gap-1"><input id="tpVisEmail" type="checkbox" class="rounded"> E-poçt</label>
              <label class="flex items-center gap-1"><input id="tpVisAddress" type="checkbox" class="rounded" checked> Ünvan</label>
              <label class="flex items-center gap-1"><input id="tpVisBio" type="checkbox" class="rounded" checked> Tanıtım</label>
              <label class="flex items-center gap-1"><input id="tpVisEducation" type="checkbox" class="rounded" checked> Təhsil</label>
              <label class="flex items-center gap-1"><input id="tpVisSocial" type="checkbox" class="rounded" checked> Sosial şəbəkə</label>
              <label class="flex items-center gap-1"><input id="tpVisPrice" type="checkbox" class="rounded" checked> Qiymət</label>
              <label class="flex items-center gap-1"><input id="tpVisMap" type="checkbox" class="rounded" checked> Xəritə / ünvan</label>
              <label class="flex items-center gap-1"><input id="tpVisSeats" type="checkbox" class="rounded" checked> Boş yerlər</label>
            </div>
          </div>

          <p id="tpError" class="hidden text-[11px] text-rose-600"></p>
        </div>

        <div class="px-4 pb-3">
          <div class="p-3 rounded-2xl border border-indigo-100 bg-indigo-50/40 space-y-2">
            <div class="text-[10px] font-bold text-indigo-700">📱 Mobil sürətli giriş</div>
            <div class="flex gap-2">
              <button onclick="setMobilePin()" class="flex-1 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold">4 rəqəmli PIN təyin et</button>
              <button onclick="setupBiometric()" class="flex-1 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold">👆 Biometriya qoş</button>
            </div>
            <p class="text-[10px] text-slate-500">PIN/biometriya yalnız bu cihazda işləyir.</p>
          </div>
        </div>

        <div class="px-4 pb-3">
          <div class="p-3 rounded-2xl border border-rose-100 bg-rose-50/50">
            <div class="text-[10px] font-bold text-rose-700 mb-1">Təhlükəli zona</div>
            <button onclick="openYearReset()" class="w-full py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold">🧨 İli sıfırla (8989)</button>
          </div>
        </div>

        <div class="p-4 border-t border-slate-100 flex items-center justify-between gap-2 flex-shrink-0">
          <a id="tpPublicLink" href="#" target="_blank" class="text-[11px] font-bold text-indigo-700 hover:underline">İctimai profili aç →</a>
          <div class="flex gap-2">
            <button onclick="closeTeacherProfile()" class="px-4 py-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">İmtina</button>
            <button onclick="saveTeacherProfile()" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold">Yadda saxla</button>
          </div>
        </div>
      </div>
    `);

    const link = $('tpPublicLink');
    if (link) link.href = `/teacher-profile?id=${encodeURIComponent(activeTeacher.id)}`;

    refreshTeacherWallet();

    try {
      const res = await fetch(`/api/teachers/${activeTeacher.id}/public-profile`);
      const data = await res.json();
      if (!data.success) return;
      const t = data.teacher;

      const set = (id, value) => { const el = $(id); if (el) el.value = value || ''; };
      set('tpFullName', t.fullName);
      set('tpExperience', t.experienceYears);
      set('tpLanguages', t.languages);
      set('tpPhoto', t.photoUrl);
      set('tpBio', t.bio);
      set('tpEducation', t.education);
      set('tpWorkplaces', t.workplaces);
      set('tpCertificates', t.certificates);
      set('tpAchievements', t.achievements);
      set('tpBooks', t.books);
      set('tpYoutube', t.youtubeLinks);
      set('tpMethods', t.methods);
      set('tpTelegram', t.telegram);
      set('tpInstagram', t.instagram);
      set('tpWebsite', t.website);
      set('tpPhone', t.phone);
      set('tpAddress', t.address || '');

      if (t.lat !== null && t.lat !== undefined) set('tpLat', t.lat);
      if (t.lng !== null && t.lng !== undefined) set('tpLng', t.lng);

      setTimeout(() => initTeacherMap(t.lat, t.lng), 150);

      const showPhoneEl = $('tpShowPhone');
      if (showPhoneEl) showPhoneEl.checked = t.showPhone === true;

      const vis = (activeTeacher && activeTeacher.visibility) || {};
      const setVis = (id, key, def) => {
        const el = $(id);
        if (el) el.checked = vis[key] !== undefined ? !!vis[key] : def;
      };
      setVis('tpVisPhone', 'phone', false);
      setVis('tpVisEmail', 'email', false);
      setVis('tpVisAddress', 'address', true);
      setVis('tpVisBio', 'bio', true);
      setVis('tpVisEducation', 'education', true);
      setVis('tpVisSocial', 'social', true);
      setVis('tpVisPrice', 'price', true);
      setVis('tpVisMap', 'map', true);
      setVis('tpVisSeats', 'seats', true);

      const pubEl = $('tpVisPublic');
      if (pubEl) pubEl.checked = vis.public !== false;
      toggleVisibilityOptions();

      const preview = $('tpPhotoPreview');
      if (preview && t.photoUrl) {
        preview.src = t.photoUrl;
        preview.classList.remove('hidden');
      }
    } catch (e) {
      console.warn('Profil yüklənmədi:', e);
    }
  }

  function toggleVisibilityOptions() {
    const master = $('tpVisPublic');
    const box = $('tpVisOptions');
    if (!master || !box) return;

    box.querySelectorAll('input').forEach(input => {
      input.disabled = !master.checked;
    });

    box.style.opacity = master.checked ? '1' : '0.45';
  }

  window.toggleVisibilityOptions = toggleVisibilityOptions;

  function closeTeacherProfile() { closeModal('tv3ProfileModal'); }

  async function saveTeacherProfile() {
    const val = (id) => ($(id) ? $(id).value : '');
    const payload = {
      teacherId: activeTeacher.id,
      fullName: val('tpFullName'),
      experienceYears: val('tpExperience'),
      languages: val('tpLanguages'),
      photoUrl: val('tpPhoto'),
      bio: val('tpBio'),
      education: val('tpEducation'),
      workplaces: val('tpWorkplaces'),
      certificates: val('tpCertificates'),
      achievements: val('tpAchievements'),
      books: val('tpBooks'),
      youtubeLinks: val('tpYoutube'),
      methods: val('tpMethods'),
      telegram: val('tpTelegram'),
      instagram: val('tpInstagram'),
      website: val('tpWebsite'),
      address: val('tpAddress'),
      lat: val('tpLat'),
      lng: val('tpLng'),
      phone: val('tpPhone'),
      showPhone: true,
      visibility: {
        public: $('tpVisPublic') ? $('tpVisPublic').checked : true,
        phone: $('tpVisPhone') ? $('tpVisPhone').checked : false,
        email: $('tpVisEmail') ? $('tpVisEmail').checked : false,
        address: $('tpVisAddress') ? $('tpVisAddress').checked : true,
        bio: $('tpVisBio') ? $('tpVisBio').checked : true,
        education: $('tpVisEducation') ? $('tpVisEducation').checked : true,
        social: $('tpVisSocial') ? $('tpVisSocial').checked : true,
        price: $('tpVisPrice') ? $('tpVisPrice').checked : true,
        map: $('tpVisMap') ? $('tpVisMap').checked : true,
        seats: $('tpVisSeats') ? $('tpVisSeats').checked : true
      }
    };

    try {
      const res = await fetch('/api/teachers/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (!data.success) {
        const err = $('tpError');
        if (err) { err.innerText = data.message || 'Yadda saxlanıla bilmədi'; err.classList.remove('hidden'); }
        return;
      }

      if (data.teacher) {
        activeTeacher = { ...activeTeacher, ...data.teacher };
        sessionStorage.setItem('repetitor_teacher', JSON.stringify(activeTeacher));
      }

      alert('✅ Profil yadda saxlanıldı. Axtarış saytında ictimai profiliniz yeniləndi.');
      closeTeacherProfile();
    } catch (e) {
      const err = $('tpError');
      if (err) { err.innerText = 'Xəta: ' + e.message; err.classList.remove('hidden'); }
    }
  }

  async function uploadTeacherPhoto(input) {
    const file = input.files && input.files[0];
    if (!file || !activeTeacher) return;

    const form = new FormData();
    form.append('photo', file);
    form.append('teacherId', activeTeacher.id);

    try {
      const res = await fetch('/api/teachers/photo', { method: 'POST', body: form });
      const data = await res.json();
      if (!data.success) return alert(data.message || 'Şəkil yüklənmədi');

      const hidden = $('tpPhoto');
      if (hidden) hidden.value = data.photoUrl;

      const preview = $('tpPhotoPreview');
      if (preview) {
        preview.src = data.photoUrl;
        preview.classList.remove('hidden');
      }
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  // -------------------------------------------------------------
  // MALİYYƏ: XƏRCLƏR VƏ KASSA
  // -------------------------------------------------------------
  function prefillStudentFee() {
    const gid = $('modalStudentGroup') ? $('modalStudentGroup').value : '';
    const group = (currentGroups || []).find(g => g.id === gid);
    const input = $('modalStudentFeeAmount');
    if (!group || !input) return;

    let fee = Number(group.feeAmount) || 0;
    if (group.feeType === 'per_lesson' && Number(group.perLessonPrice)) {
      fee = Number(group.perLessonPrice) * (Number(group.lessonCount) || 8);
    }

    if (fee > 0) input.value = Math.round(fee);
  }

  (function hookStudentModal() {
    if (typeof window.openNewStudentModal === 'function') {
      const original = window.openNewStudentModal;
      window.openNewStudentModal = function () {
        original.apply(this, arguments);
        setTimeout(prefillStudentFee, 80);
      };
    }
  })();

  async function openTeacherExpenses() {
    if (!activeTeacher) return;

    ensureModal('tv3ExpenseModal', `
      <div class="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
        <div class="p-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 class="text-sm font-bold text-slate-900">💸 Xərclərim</h3>
            <p class="text-[11px] text-slate-500">Xərclər avtomatik kassadan çıxılır</p>
          </div>
          <button onclick="closeTeacherExpenses()" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">Bağla</button>
        </div>

        <div class="p-4 space-y-2 text-xs">
          <div class="grid grid-cols-2 gap-2">
            <input id="expAmount" type="number" min="0" step="0.01" placeholder="Məbləğ (AZN)" class="px-3 py-2 rounded-xl border border-slate-200 font-bold">
            <input id="expDate" type="date" class="px-3 py-2 rounded-xl border border-slate-200">
          </div>
          <div class="grid grid-cols-2 gap-2">
            <select id="expType" class="px-3 py-2 rounded-xl border border-slate-200 font-semibold">
              <option value="expense">Xərc</option>
              <option value="withdrawal">Kassadan pul götürmə</option>
            </select>
            <select id="expCategory" class="px-3 py-2 rounded-xl border border-slate-200 font-semibold">
              <option>Dərs materialı</option>
              <option>Nəqliyyat</option>
              <option>İcarə</option>
              <option>Reklam</option>
              <option>Kommunal</option>
              <option>Digər</option>
            </select>
          </div>
          <select id="expPayMethod" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold">
            <option value="cash">💵 Nağd (cibimdən)</option>
            <option value="platform">💳 Platform balansından</option>
            <option value="external">🏦 Kənar kartdan</option>
          </select>
          <input id="expNote" type="text" placeholder="Qeyd (ixtiyari)" class="w-full px-3 py-2 rounded-xl border border-slate-200">
          <button onclick="saveTeacherExpense()" class="w-full py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold">+ Xərc əlavə et</button>
        </div>

        <div class="p-4 border-t border-slate-100">
          <div class="text-[11px] font-bold text-slate-700 mb-2">Son xərclər</div>
          <div id="expList" class="max-h-52 overflow-y-auto space-y-1 text-[11px] text-slate-500">Yüklənir...</div>
        </div>
      </div>
    `);

    const dateInput = $('expDate');
    if (dateInput) dateInput.value = todayStr();

    loadTeacherExpenses();
  }

  function closeTeacherExpenses() { closeModal('tv3ExpenseModal'); }

  async function loadTeacherExpenses() {
    const box = $('expList');
    if (!box || !activeTeacher) return;

    try {
      const res = await fetch(`/api/teacher/expenses?teacherId=${activeTeacher.id}`);
      const data = await res.json();
      const list = data.expenses || [];

      if (list.length === 0) {
        box.innerHTML = '<p class="text-slate-400">Hələ xərc qeydə alınmayıb.</p>';
        return;
      }

      box.innerHTML = list.map(e => `
        <div class="flex items-center justify-between gap-2 p-2 rounded-lg border border-slate-200 bg-slate-50">
          <div class="min-w-0">
            <div class="font-bold text-slate-800 truncate">${esc(e.category)}${e.note ? ' — ' + esc(e.note) : ''}</div>
            <div class="text-[10px] text-slate-400">${esc(e.date || '')} · ${e.type === 'withdrawal' ? 'Kassadan götürmə' : 'Xərc'}</div>
          </div>
          <div class="flex items-center gap-1">
            <span class="font-extrabold text-rose-600 whitespace-nowrap">−${e.amount} AZN</span>
            <button onclick="deleteTeacherExpense('${e.id}')" class="text-rose-400 hover:text-rose-700">✕</button>
          </div>
        </div>
      `).join('');
    } catch (e) {
      box.innerHTML = `<p class="text-rose-600">Xəta: ${e.message}</p>`;
    }
  }

  async function saveTeacherExpense() {
    if (!activeTeacher) return;
    const amount = Number($('expAmount').value);
    if (!(amount > 0)) return alert('Məbləği düzgün daxil edin.');

    try {
      const res = await fetch('/api/teacher/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          teacherId: activeTeacher.id,
          amount,
          category: $('expCategory').value,
          type: $('expType').value,
          note: $('expNote').value.trim(),
          payMethod: $('expPayMethod') ? $('expPayMethod').value : 'cash',
          date: $('expDate').value || todayStr()
        })
      });
      const data = await res.json();
      if (!data.success) return alert(data.message || 'Əlavə edilə bilmədi');

      $('expAmount').value = '';
      $('expNote').value = '';
      loadTeacherExpenses();
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  async function deleteTeacherExpense(id) {
    if (!confirm('Bu xərci silmək istəyirsiniz?')) return;
    try {
      await fetch(`/api/teacher/expenses/${id}`, { method: 'DELETE' });
      loadTeacherExpenses();
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  async function openTeacherFinance() {
    if (!activeTeacher) return;
    const round2Ui = (v) => (Number(v) || 0).toFixed(2);

    ensureModal('tv3FinanceModal', `
      <div class="bg-white w-full max-w-lg rounded-3xl shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
        <div class="p-4 border-b border-slate-100 flex items-center justify-between flex-shrink-0">
          <div>
            <h3 class="text-sm font-bold text-slate-900">📊 Maliyyə</h3>
            <p class="text-[11px] text-slate-500">Kassa, ödənişlər və xərclər</p>
          </div>
          <button onclick="closeTeacherFinance()" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">Bağla</button>
        </div>
        <div id="finBody" class="p-4 text-xs text-slate-500 overflow-y-auto">Yüklənir...</div>
      </div>
    `);

    try {
      const res = await fetch(`/api/teacher/finance?teacherId=${activeTeacher.id}`);
      const data = await res.json();
      if (!data.success) {
        $('finBody').innerText = data.message || 'Maliyyə məlumatı alınmadı';
        return;
      }

      const f = data.finance;
      window.teacherNetworkIncome = Number(f.networkIncome) || 0;
      const card = (label, value, color) => `
        <div class="p-3 rounded-2xl border border-slate-200 bg-slate-50">
          <div class="text-[10px] font-bold text-slate-400 uppercase">${label}</div>
          <div class="text-lg font-extrabold ${color}">${value}</div>
        </div>`;

      const ops = (f.operations || []).map(op => `
        <div class="flex items-center justify-between py-1.5 border-b border-slate-100 last:border-0">
          <div class="min-w-0">
            <div class="text-[11px] font-semibold text-slate-700 truncate">${esc(op.note)}</div>
            <div class="text-[10px] text-slate-400">${esc(String(op.date || '').slice(0, 10))}</div>
          </div>
          <span class="text-[11px] font-extrabold ${op.type === 'income' ? 'text-emerald-700' : 'text-rose-600'} whitespace-nowrap">
            ${op.type === 'income' ? '+' : '−'}${Number(op.amount || 0).toFixed(2)} AZN
          </span>
        </div>
      `).join('') || '<p class="text-slate-400">Əməliyyat yoxdur.</p>';

      $('finBody').innerHTML = `
        <div class="space-y-3">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div class="p-4 rounded-2xl bg-gradient-to-br from-slate-900 to-indigo-900 text-white">
              <div class="text-[10px] font-bold text-indigo-200 uppercase">Sizin platforma balansınız</div>
              <div class="text-2xl font-extrabold">${round2Ui(f.cash)} AZN</div>
              <div class="text-[10px] text-indigo-200 mt-1">Komandadan ayrıca: ${round2Ui(f.networkIncome)} AZN</div>
            </div>

            <div class="p-4 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 text-white">
              <div class="text-[10px] font-bold text-amber-100 uppercase">Nəğd kassa (cibinizdə)</div>
              <div class="text-2xl font-extrabold">${(Number(f.cashBalance) || 0).toFixed(2)} AZN</div>
              <div class="text-[10px] text-amber-100 mt-1">Nağd gəlir ${(Number(f.cashIncome) || 0).toFixed(2)} − nağd xərc ${(Number(f.cashSpent) || 0).toFixed(2)}</div>
            </div>
          </div>

          <div class="p-3 rounded-2xl border border-indigo-100 bg-indigo-50/50 space-y-2">
            <div class="flex items-center justify-between">
              <span class="font-bold text-slate-700">💳 Abunə və kassa</span>
              <span id="tpWalletMeta" class="text-[10px] text-slate-500"></span>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <select id="tpMonths" onchange="refreshTeacherWallet()" class="px-2 py-2 rounded-xl border border-slate-200 font-bold">
                <option value="1">1 ay</option>
                <option value="3">3 ay</option>
                <option value="6">6 ay</option>
                <option value="12">12 ay</option>
              </select>
              <button onclick="paySubscriptionFromBalance()" class="flex-1 min-w-[120px] py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold">💳 Aylığını ödə</button>
              <button onclick="topUpBalance()" class="flex-1 min-w-[120px] py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold">+ Balansı artır</button>
            </div>

            <div id="tpWalletLine" class="hidden text-[11px] text-slate-600"></div>
            <div id="tpGraceBox" class="hidden p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-800"></div>

            <button onclick="openTeacherExpenses()" class="w-full py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl font-bold">💸 Xərclərim / Xərc əlavə et</button>

            <div class="flex gap-2">
              <button onclick="openTeacherNetwork()" class="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl font-bold">👥 Komandam</button>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-2">
            ${card('Bu ay platforma kassasına gələn', f.monthIncome + ' AZN', 'text-emerald-700')}
            ${card('Bu ay çıxan', f.monthExpense + ' AZN', 'text-rose-600')}
            ${card('Qabaqcadan ödəniş', f.advanceAmount + ' AZN', 'text-indigo-700')}
            ${card('Ümumi borc', f.totalDebt + ' AZN', 'text-rose-700')}
            ${card('1 dərs qalan', f.dueSoonCount + ' şagird', 'text-amber-700')}
            ${card('Şagird sayı', f.studentCount, 'text-slate-800')}
            ${card('Komandadan gəlir', (Number(f.networkIncome) || 0).toFixed(2) + ' AZN', 'text-emerald-700')}
            ${card('Kurslardan gəlir', (Number(f.courseIncome) || 0).toFixed(2) + ' AZN', 'text-emerald-700')}
            <div class="p-3 rounded-2xl border border-slate-200 bg-slate-50 flex items-center justify-center">
              <button id="tpWithdrawBtn" onclick="withdrawBalance()" ${(Number(f.networkIncome) || 0) > 0.01 ? '' : 'disabled'} class="w-full py-2 rounded-xl text-xs font-bold ${(Number(f.networkIncome) || 0) > 0.01 ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : 'bg-slate-200 text-slate-400 cursor-not-allowed'}">💸 Pul tələb et</button>
            </div>
          </div>

          <div>
            <div class="text-[11px] font-bold text-slate-800 mb-1">👥 Komandadan gələn pullar</div>
            <div class="max-h-40 overflow-y-auto">
              ${(f.networkOps || []).length
                ? f.networkOps.map(op => `
                  <div class="flex items-center justify-between py-1.5 border-b border-slate-100 last:border-0">
                    <div class="min-w-0">
                      <div class="text-[11px] font-semibold text-slate-700 truncate">${esc(op.note)}</div>
                      <div class="text-[10px] text-slate-400">${esc(String(op.date || '').slice(0, 10))}</div>
                    </div>
                    <span class="text-[11px] font-extrabold text-emerald-700 whitespace-nowrap">+${Number(op.amount || 0).toFixed(2)} AZN</span>
                  </div>`).join('')
                : '<p class="text-slate-400">Hələ komissiya gəlməyib.</p>'}
            </div>
          </div>

          <div>
            <div class="text-[11px] font-bold text-slate-800 mb-1">Son əməliyyatlar</div>
            <div class="max-h-52 overflow-y-auto">${ops}</div>
          </div>

          <button onclick="remindDebtors()" class="w-full py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-bold">📢 Borclu valideynlərə xatırlatma göndər</button>
        </div>
      `;

      refreshTeacherWallet();
    } catch (e) {
      $('finBody').innerText = 'Xəta: ' + e.message;
    }
  }

  function closeTeacherFinance() { closeModal('tv3FinanceModal'); }

  function togglePaymentDueDay() {
    const mode = $('modalGroupPaymentMode') ? $('modalGroupPaymentMode').value : 'advance';
    const box = $('paymentDueDayBox');
    if (!box) return;

    if (mode === 'postpaid') {
      box.classList.remove('hidden');
      box.classList.add('flex');
    } else {
      box.classList.add('hidden');
      box.classList.remove('flex');
    }
  }

  // -------------------------------------------------------------
  // ŞAGİRD VƏ QRUP REDAKTƏSİ
  // -------------------------------------------------------------
  function openEditStudent(studentId) {
    const s = (currentStudents || []).find(x => x.id === studentId);
    if (!s) return;

    const group = (currentGroups || []).find(g => g.id === s.groupId);
    const defaultFee = Number(s.feeAmount) > 0
      ? Number(s.feeAmount)
      : (group ? Number(group.feeAmount) || 0 : 0);

    const groupOptions = (currentGroups || []).map(g =>
      `<option value="${g.id}" ${g.id === s.groupId ? 'selected' : ''}>${esc(g.name)}</option>`
    ).join('');

    ensureModal('tv3StudentEditModal', `
      <div class="bg-white w-full max-w-lg rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
        <div class="p-4 border-b border-slate-100 flex items-center justify-between">
          <h3 class="text-sm font-bold text-slate-900">✏️ Şagirdi redaktə et</h3>
          <button onclick="closeEditStudent()" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">Bağla</button>
        </div>

        <div class="p-4 space-y-2 text-xs max-h-[70vh] overflow-y-auto">
          <div>
            <label class="block font-bold text-slate-600 mb-1">Ad, Soyad</label>
            <input id="seName" value="${esc(s.name)}" class="w-full px-3 py-2 rounded-xl border border-slate-200">
          </div>
          <div>
            <label class="block font-bold text-slate-600 mb-1">Qrup</label>
            <select id="seGroup" class="w-full px-3 py-2 rounded-xl border border-slate-200">${groupOptions}</select>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block font-bold text-slate-600 mb-1">Nikneym</label>
              <input id="seUsername" value="${esc(s.username || '')}" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono">
            </div>
            <div>
              <label class="block font-bold text-slate-600 mb-1">Parol</label>
              <input id="sePassword" value="${esc(s.password || '')}" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono">
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block font-bold text-slate-600 mb-1">Valideyn</label>
              <input id="seParent" value="${esc(s.parentName || '')}" class="w-full px-3 py-2 rounded-xl border border-slate-200">
            </div>
            <div>
              <label class="block font-bold text-slate-600 mb-1">Telefon</label>
              <input id="sePhone" value="${esc(s.parentPhone || '')}" class="w-full px-3 py-2 rounded-xl border border-slate-200">
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block font-bold text-slate-600 mb-1">Hədəf bal</label>
              <input id="seTarget" type="number" value="${Number(s.targetScore) || 600}" class="w-full px-3 py-2 rounded-xl border border-slate-200">
            </div>
            <div>
              <label class="block font-bold text-slate-600 mb-1">Aylıq ödəniş (AZN)</label>
              <input id="seFee" type="number" min="0" value="${defaultFee}" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold">
            </div>
          </div>
          <div>
            <label class="block font-bold text-slate-600 mb-1">Qeydlər</label>
            <textarea id="seNotes" rows="2" class="w-full px-3 py-2 rounded-xl border border-slate-200">${esc(s.notes || '')}</textarea>
          </div>
        </div>

        <div class="p-4 border-t border-slate-100 flex gap-2">
          <button onclick="closeEditStudent()" class="flex-1 py-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">İmtina</button>
          <button onclick="saveEditStudentModal('${s.id}')" class="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold">Yadda saxla</button>
        </div>
      </div>
    `);
  }

  function closeEditStudent() { closeModal('tv3StudentEditModal'); }

  async function saveEditStudentModal(studentId) {
    const payload = {
      name: $('seName').value,
      groupId: $('seGroup').value,
      username: $('seUsername').value,
      password: $('sePassword').value,
      parentName: $('seParent').value,
      parentPhone: $('sePhone').value,
      targetScore: $('seTarget').value,
      feeAmount: $('seFee').value,
      notes: $('seNotes').value
    };

    try {
      const res = await fetch(`/api/students/${studentId}/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!data.success) return alert(data.message || 'Yadda saxlanıla bilmədi');

      closeEditStudent();
      await loadStudents();
      await loadGroups();
      if (selectedClassroomId) loadClassroomPanelV3();
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  function openGroupEdit(groupId) {
    const g = (currentGroups || []).find(x => x.id === groupId);
    if (!g) return;

    ensureModal('tv3GroupEditModal', `
      <div class="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
        <div class="p-4 border-b border-slate-100 flex items-center justify-between">
          <h3 class="text-sm font-bold text-slate-900">✏️ Qrupu redaktə et</h3>
          <button onclick="closeGroupEdit()" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">Bağla</button>
        </div>

        <div class="p-4 space-y-2 text-xs">
          <div>
            <label class="block font-bold text-slate-600 mb-1">Qrupun adı</label>
            <input id="geName" value="${esc(g.name)}" class="w-full px-3 py-2 rounded-xl border border-slate-200">
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block font-bold text-slate-600 mb-1">Aylıq haqq (AZN)</label>
              <input id="geFee" type="number" min="0" value="${Number(g.feeAmount) || 0}" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold">
            </div>
            <div>
              <label class="block font-bold text-slate-600 mb-1">Maksimum şagird</label>
              <input id="geMax" type="number" min="1" max="50" value="${Number(g.maxStudents) || 8}" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold">
            </div>
          </div>
          <div>
            <label class="block font-bold text-slate-600 mb-1">Ödəniş sistemi</label>
            <select id="geMode" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold">
              <option value="advance" ${g.paymentMode !== 'postpaid' ? 'selected' : ''}>💳 Qabaqcadan</option>
              <option value="postpaid" ${g.paymentMode === 'postpaid' ? 'selected' : ''}>🧾 Ay sonu</option>
            </select>
          </div>
          <div>
            <label class="block font-bold text-slate-600 mb-1">Ödəniş günü (ay sonu üçün)</label>
            <input id="geDue" type="number" min="1" max="28" value="${Number(g.paymentDueDay) || 5}" class="w-full px-3 py-2 rounded-xl border border-slate-200">
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block font-bold text-slate-600 mb-1">Ərazi / mekan</label>
              <input id="geArea" value="${esc(g.area || '')}" class="w-full px-3 py-2 rounded-xl border border-slate-200">
            </div>
            <div>
              <label class="block font-bold text-slate-600 mb-1">Marşrut</label>
              <input id="geRoutes" value="${esc(g.routes || '')}" class="w-full px-3 py-2 rounded-xl border border-slate-200">
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block font-bold text-slate-600 mb-1">Enlik (lat)</label>
              <input id="geLat" value="${g.lat !== undefined && g.lat !== null ? g.lat : ''}" placeholder="40.4093" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono">
            </div>
            <div>
              <label class="block font-bold text-slate-600 mb-1">Uzunluq (lng)</label>
              <input id="geLng" value="${g.lng !== undefined && g.lng !== null ? g.lng : ''}" placeholder="49.8671" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono">
            </div>
          </div>
        </div>

        <div class="p-4 border-t border-slate-100 flex gap-2">
          <button onclick="closeGroupEdit()" class="flex-1 py-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">İmtina</button>
          <button onclick="saveGroupEditModal('${g.id}')" class="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold">Yadda saxla</button>
        </div>
      </div>
    `);
  }

  function closeGroupEdit() { closeModal('tv3GroupEditModal'); }

  async function saveGroupEditModal(groupId) {
    try {
      const res = await fetch(`/api/groups/${groupId}/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: $('geName').value,
          feeAmount: $('geFee').value,
          maxStudents: $('geMax').value,
          paymentMode: $('geMode').value,
          paymentDueDay: $('geDue').value,
          area: $('geArea').value,
          routes: $('geRoutes').value,
          lat: $('geLat') ? $('geLat').value : undefined,
          lng: $('geLng') ? $('geLng').value : undefined
        })
      });
      const data = await res.json();
      if (!data.success) return alert(data.message || 'Yadda saxlanıla bilmədi');

      closeGroupEdit();
      await loadGroups();
      if (groupId === selectedClassroomId) loadClassroomPanelV3();
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  window.openEditStudent = openEditStudent;
  window.closeEditStudent = closeEditStudent;
  window.saveEditStudentModal = saveEditStudentModal;
  window.openGroupEdit = openGroupEdit;
  window.closeGroupEdit = closeGroupEdit;
  window.saveGroupEditModal = saveGroupEditModal;

  // -------------------------------------------------------------
  // GƏLƏN MƏKTUBLAR (valideyn / şagird)
  // -------------------------------------------------------------
  let teacherMailCache = [];
  let teacherMailPrev = null;

  function playMailBeep() {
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

  async function loadTeacherMail() {
    if (!activeTeacher) return;

    try {
      const res = await fetch(`/api/teacher/unread-messages?teacherId=${activeTeacher.id}`);
      const data = await res.json();
      teacherMailCache = data.messages || [];

      const badge = $('teacherMailBadge');
      if (badge) {
        badge.innerText = data.count || 0;
        badge.classList.toggle('hidden', !data.count);

        if (data.count > 0) {
          badge.classList.add('ring-2', 'ring-rose-400');
          setTimeout(() => badge.classList.remove('ring-2', 'ring-rose-400'), 3000);
        }
      }

      if (teacherMailPrev !== null && (data.count || 0) > teacherMailPrev) {
        playMailBeep();
      }
      teacherMailPrev = data.count || 0;
    } catch (e) { /* səssiz */ }
  }

  async function openTeacherMail() {
    await loadTeacherMail();

    let leads = [];
    try {
      const leadRes = await fetch(`/api/teacher/leads?teacherId=${activeTeacher.id}`);
      const leadData = await leadRes.json();
      leads = leadData.leads || [];
    } catch (e) { /* sus */ }

    const leadRows = leads.length
      ? leads.map(l => `
        <div class="p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/60">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-bold text-emerald-800">📨 Sorğu — ${esc(l.name || 'Valideyn')}</span>
            <span class="text-[9px] text-slate-400 whitespace-nowrap">${new Date(l.createdAt).toLocaleString('az-AZ')}</span>
          </div>
          <div class="text-[11px] text-slate-700 mt-0.5">📞 ${esc(l.phone || '')}</div>
          ${l.message ? `<div class="text-[11px] text-slate-600 mt-0.5">${esc(l.message)}</div>` : ''}
        </div>
      `).join('')
      : '';

    const rows = teacherMailCache.length
      ? teacherMailCache.map(m => `
        <button onclick="openMailItem('${m.groupId || ''}', '${m.studentId}', '${m.channel || 'student'}')" class="w-full text-left p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 transition">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-bold ${m.sender === 'parent' ? 'text-amber-700' : 'text-indigo-700'}">
              ${m.sender === 'parent' ? '👨‍👩‍👧 Valideyndən' : '🎓 Şagirddən'} — ${esc(m.studentName || '')}
            </span>
            <span class="text-[9px] text-slate-400 whitespace-nowrap">${new Date(m.createdAt).toLocaleString('az-AZ')}</span>
          </div>
          <div class="text-[11px] text-slate-600 truncate mt-0.5">${esc(m.senderName || '')}: ${esc(m.text || '')}</div>
        </button>
      `).join('')
      : '<p class="text-xs text-slate-400 text-center py-6">Yeni məktub yoxdur.</p>';

    ensureModal('tv3MailModal', `
      <div class="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
        <div class="p-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 class="text-sm font-bold text-slate-900">✉️ Gələn məktublar</h3>
            <p class="text-[11px] text-slate-500">${teacherMailCache.length} mesaj · ${leads.length} sorğu</p>
          </div>
          <button onclick="closeTeacherMail()" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">Bağla</button>
        </div>
        <div class="p-3 space-y-1.5 max-h-80 overflow-y-auto">
          ${leadRows ? `<div class="text-[10px] font-bold text-emerald-700 uppercase pb-1">Sorğular</div>${leadRows}` : ''}
          ${teacherMailCache.length ? `<div class="text-[10px] font-bold text-indigo-700 uppercase pt-2 pb-1">Mesajlar</div>` : ''}
          ${rows}
        </div>
      </div>
    `);

    // Açılan məktubları oxunmuş kimi işarələ
    const unread = teacherMailCache.filter(m => m.sender !== 'teacher');
    if (unread.length > 0) {
      Promise.all(unread.map(m => fetch('/api/messages/mark-read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          teacherId: activeTeacher.id,
          studentId: m.studentId,
          channel: m.channel || 'student',
          onlyIncoming: true
        })
      }).catch(() => {}))).then(() => {
        setTimeout(loadTeacherMail, 400);
      });
    }
  }

  function closeTeacherMail() { closeModal('tv3MailModal'); }

  async function openMailItem(groupId, studentId, channel) {
    closeTeacherMail();

    const select = $('classroomGroupSelect');
    if (select && groupId && select.value !== groupId) {
      select.value = groupId;
      await loadClassroomPanelV3();
    }

    if (typeof setClassroomChatChannel === 'function') {
      setClassroomChatChannel(channel === 'parent' ? 'parent' : 'student');
    }

    selectClassroomStudent(studentId);
    if (typeof switchDetailTab === 'function') switchDetailTab('chat');

    try {
      await fetch('/api/messages/mark-read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teacherId: activeTeacher.id, studentId, channel: channel || 'student', onlyIncoming: true })
      });
      loadTeacherMail();
    } catch (e) { /* səssiz */ }
  }

  window.loadTeacherMail = loadTeacherMail;
  window.openTeacherMail = openTeacherMail;
  window.closeTeacherMail = closeTeacherMail;
  window.openMailItem = openMailItem;

  setInterval(() => { loadTeacherMail(); }, 10000);

  window.togglePaymentDueDay = togglePaymentDueDay;
  window.openTeacherExpenses = openTeacherExpenses;
  window.closeTeacherExpenses = closeTeacherExpenses;
  window.saveTeacherExpense = saveTeacherExpense;
  window.deleteTeacherExpense = deleteTeacherExpense;
  window.openTeacherFinance = openTeacherFinance;
  window.closeTeacherFinance = closeTeacherFinance;
  window.prefillStudentFee = prefillStudentFee;

  window.uploadTeacherPhoto = uploadTeacherPhoto;
  window.openTeacherProfile = openTeacherProfile;
  window.closeTeacherProfile = closeTeacherProfile;
  window.saveTeacherProfile = saveTeacherProfile;

  async function loadTeacherAds() {
    const tab = $('tab-groups');
    if (!tab || $('teacherAds')) return;

    const box = document.createElement('div');
    box.id = 'teacherAds';
    box.className = 'space-y-2';
    tab.prepend(box);

    try {
      const res = await fetch('/api/ads?audience=teacher&placement=teacher');
      const data = await res.json();
      const ads = data.ads || [];
      if (ads.length === 0) { box.remove(); return; }

      box.innerHTML = ads.map(ad => `
        <div class="bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3">
          <span class="text-lg">📣</span>
          <div class="min-w-0 flex-1">
            <div class="text-[10px] font-bold text-amber-700 uppercase">Reklam</div>
            <div class="text-xs font-extrabold text-slate-900">${esc(ad.title)}</div>
            ${ad.text ? `<p class="text-[11px] text-slate-600">${esc(ad.text)}</p>` : ''}
            ${ad.linkUrl ? `<a href="${esc(ad.linkUrl)}" target="_blank" rel="noopener" class="text-[11px] font-bold text-indigo-700 hover:underline">Ətraflı →</a>` : ''}
          </div>
        </div>
      `).join('');
    } catch (e) {
      box.remove();
    }
  }

  window.loadTeacherAds = loadTeacherAds;

  window.loadClassroomPanel = loadClassroomPanelV3;
  window.renderClassroomStudentList = renderClassroomStudentListV3;
  window.openLessonReport = openLessonReport;
  window.closeLessonReport = closeLessonReport;
  window.startLesson = startLesson;
  window.endLesson = endLesson;
  window.openKiosk = openKiosk;
  window.closeKiosk = closeKiosk;
  window.openManualAttendance = openManualAttendance;
  window.closeManualAttendance = closeManualAttendance;
  window.saveManualAttendance = saveManualAttendance;
  async function unmarkAttendance(studentId) {
    const dateInput = $('classroomDateInput');
    const date = dateInput && dateInput.value ? dateInput.value : todayStr();

    try {
      const res = await fetch('/api/attendance/mark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groupId: selectedClassroomId, studentId, date, present: false })
      });
      const data = await res.json();
      if (!data.success) return alert(data.message || 'İştirak ləğv edilə bilmədi');

      delete currentClassroomAttendance[studentId];
      renderClassroomStudentListV3();
      renderLessonBar();
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  async function togglePresence(studentId) {
    try {
      const res = await fetch('/api/attendance/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groupId: selectedClassroomId, studentId, method: 'manual' })
      });
      const data = await res.json();
      if (!data.success) return alert(data.message || 'Qeyd edilə bilmədi');

      await loadClassroomPanelV3();
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  async function openLessonEvaluation() {
    const s = currentSelectedStudent;
    if (!s) return alert('Əvvəlcə şagird seçin.');

    const today = todayStr();
    let existing = null;

    try {
      const res = await fetch(`/api/lesson-evaluations/${s.id}`);
      const data = await res.json();
      existing = (data.evaluations || []).find(e =>
        e.date === today && (!e.groupId || e.groupId === selectedClassroomId)
      );
    } catch (e) { /* mövcud qiymət yoxdur */ }

    ensureModal('tv3EvalModal', `
      <div class="bg-white w-full max-w-sm rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
        <div class="p-4 border-b border-slate-100 flex items-start justify-between">
          <div>
            <h3 class="text-sm font-bold text-slate-900">📝 Dərs qiymətləndirməsi</h3>
            <p class="text-[11px] text-slate-500">${esc(s.name)} · ${today}</p>
          </div>
          <button onclick="closeLessonEvaluation()" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">Bağla</button>
        </div>

        <div class="p-4 space-y-3 text-xs">
          <div>
            <label class="block font-bold text-slate-600 mb-1">Dərsə hazırlıq (1–10)</label>
            <input id="evalReadiness" type="number" min="1" max="10" value="${Number(existing && existing.readiness) || 5}" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold text-center text-lg">
          </div>
          <div>
            <label class="block font-bold text-slate-600 mb-1">Davranış (1–10)</label>
            <input id="evalBehavior" type="number" min="1" max="10" value="${Number(existing && existing.behavior) || 5}" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold text-center text-lg">
          </div>
          <div>
            <label class="block font-bold text-slate-600 mb-1">Qeyd (bu günkü dərs haqqında)</label>
            <textarea id="evalNote" rows="3" placeholder="Məsələn: mövzunu yaxşı başa düşdü, ev tapşırığını yerinə yetirdi..." class="w-full px-3 py-2 rounded-xl border border-slate-200">${esc(existing ? existing.note : '')}</textarea>
          </div>
          <p class="text-[10px] text-slate-400">Bu qiymət şagirdə və valideynə görünür, tarixçədə qalır.</p>
        </div>

        <div class="p-4 border-t border-slate-100 flex gap-2">
          <button onclick="closeLessonEvaluation()" class="flex-1 py-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">İmtina</button>
          <button onclick="saveLessonEvaluation()" class="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold">Yadda saxla</button>
        </div>
      </div>
    `);
  }

  function closeLessonEvaluation() { closeModal('tv3EvalModal'); }

  async function saveLessonEvaluation() {
    const s = currentSelectedStudent;
    if (!s) return;

    try {
      const res = await fetch('/api/lesson-evaluations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId: s.id,
          groupId: selectedClassroomId,
          date: todayStr(),
          readiness: $('evalReadiness').value,
          behavior: $('evalBehavior').value,
          note: $('evalNote').value
        })
      });

      const data = await res.json();
      if (!data.success) return alert(data.message || 'Yadda saxlanıla bilmədi');

      closeLessonEvaluation();
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  window.openLessonEvaluation = openLessonEvaluation;
  window.closeLessonEvaluation = closeLessonEvaluation;
  window.saveLessonEvaluation = saveLessonEvaluation;

  window.updateDetailAttendanceBadge = function (isPresent) {
    const el = $('detailAttendStatus');
    if (!el) return;

    el.innerHTML = isPresent
      ? '<span class="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-bold">🟢 Girdi</span>'
      : '<span class="bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full font-bold">🏠 Gəlməyib</span>';
  };

  async function resetGroupAttendance() {
    if (!confirm('Bu qrupun bugünkü bütün giriş/çıxış qeydlərini sıfırlamaq istəyirsiniz?')) return;

    try {
      await fetch('/api/attendance/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groupId: selectedClassroomId })
      });

      closeManualAttendance();
      await loadClassroomPanelV3();
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  window.resetGroupAttendance = resetGroupAttendance;
  function copyOnlineLink(studentId) {
    if (!selectedClassroomId) return;
    const url = `${location.origin}/join.html?g=${selectedClassroomId}&s=${studentId}`;

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url)
        .then(() => alert('Online dərs linki kopyalandı:\n' + url))
        .catch(() => prompt('Linki kopyalayın:', url));
    } else {
      prompt('Linki kopyalayın:', url);
    }
  }

  async function markAllOnline() {
    if (!selectedClassroomId) return;

    try {
      const res = await fetch('/api/attendance/online/all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groupId: selectedClassroomId })
      });
      const data = await res.json();
      if (!data.success) return alert(data.message || 'Alınmadı');

      await loadClassroomPanelV3();
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  async function payTeacherSubscription() {
    if (!activeTeacher) return;
    const months = Number($('tpMonths') ? $('tpMonths').value : 1) || 1;

    try {
      const res = await fetch('/api/teacher/subscription/pay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teacherId: activeTeacher.id, months })
      });
      const data = await res.json();

      if (!data.success) return alert(data.message || 'Ödəniş yaradıla bilmədi');
      if (data.redirectUrl) window.location.href = data.redirectUrl;
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  function openYearReset() {
    ensureModal('tv3YearResetModal', `
      <div class="bg-white w-full max-w-sm rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
        <div class="p-4 border-b border-slate-100">
          <h3 class="text-sm font-bold text-slate-900">🧨 Dərsi ilini sıfırla</h3>
          <p class="text-[11px] text-slate-500">Bütün qruplar, şagirdlər, tapşırıqlar və ödəniş qeydləri silinəcək. Əvvəlcə illik hesabat çıxarılacaq.</p>
        </div>
        <div class="p-4 space-y-3 text-xs">
          <p class="text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2">
            Şərt: şagirdlərin müəllimə borcu və müəllimin platformaya borcu olmamalıdır.
          </p>
          <div>
            <label class="block font-bold text-slate-600 mb-1">Sıfırlama kodu</label>
            <input id="yearResetCode" type="password" inputmode="numeric" placeholder="••••" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-center font-mono text-lg tracking-widest">
          </div>
        </div>
        <div class="p-4 border-t border-slate-100 flex gap-2">
          <button onclick="closeModal('tv3YearResetModal')" class="flex-1 py-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">İmtina</button>
          <button onclick="confirmYearReset()" class="flex-1 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold">Sıfırla</button>
        </div>
      </div>
    `);
  }

  async function confirmYearReset() {
    if (!activeTeacher) return;
    const code = $('yearResetCode') ? $('yearResetCode').value.trim() : '';

    try {
      const res = await fetch('/api/teacher/reset-year', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teacherId: activeTeacher.id, code })
      });
      const data = await res.json();

      if (!data.success) return alert(data.message || 'Sıfırlanmadı');

      const s = data.report.stats;
      ensureModal('tv3YearReportModal', `
        <div class="bg-white w-full max-w-sm rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
          <div class="p-4 border-b border-slate-100">
            <h3 class="text-sm font-bold text-slate-900">📊 ${data.report.year} — İllik hesabat</h3>
          </div>
          <div class="p-4 text-xs space-y-1.5">
            <div class="flex justify-between"><span>Qrup sayı</span><b>${s.groups}</b></div>
            <div class="flex justify-between"><span>Şagird sayı</span><b>${s.students}</b></div>
            <div class="flex justify-between"><span>Ümumi gəlir</span><b class="text-emerald-700">${s.income} AZN</b></div>
            <div class="flex justify-between"><span>Ümumi xərc</span><b class="text-rose-600">${s.expenses} AZN</b></div>
            <div class="flex justify-between"><span>Xalis</span><b>${s.net} AZN</b></div>
            <div class="flex justify-between"><span>Keçirilən dərs</span><b>${s.lessons}</b></div>
            <div class="flex justify-between"><span>İştirak</span><b>${s.presentCount}</b></div>
          </div>
          <div class="p-4 border-t border-slate-100">
            <button onclick="closeModal('tv3YearReportModal'); location.reload();" class="w-full py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold">Bağla və yenilə</button>
          </div>
        </div>
      `);
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  async function remindDebtors() {
    if (!activeTeacher) return;

    try {
      const res = await fetch(`/api/teacher/debtors?teacherId=${activeTeacher.id}`);
      const data = await res.json();
      const debtors = data.debtors || [];

      if (debtors.length === 0) return alert('Borclu şagird yoxdur.');

      for (const d of debtors) {
        await fetch('/api/messages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            teacherId: activeTeacher.id,
            groupId: d.groupId,
            studentId: d.studentId,
            sender: 'teacher',
            senderName: activeTeacher.name,
            channel: 'parent',
            text: `Hörmətli ${d.parentName}, ${d.name} üçün ödəniş borcu: ${d.debtAmount} AZN. Zəhmət olmasa ödənişi edin.`
          })
        });
      }

      alert(`${debtors.length} valideynə xatırlatma göndərildi.`);
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  async function openTeacherNetwork() {
    if (!activeTeacher) return;

    try {
      const res = await fetch(`/api/teacher/network?teacherId=${activeTeacher.id}`);
      const data = await res.json();
      const children = data.children || [];
      const upline = data.upline || null;

      const rows = children.length
        ? children.map(t => `
          <div class="flex items-center justify-between py-1.5 border-b border-slate-100 last:border-0" style="margin-left:${(t.level - 1) * 14}px">
            <div class="min-w-0">
              <div class="font-bold text-slate-800">${t.level > 1 ? '↳ ' : ''}${esc(t.name)}</div>
              <div class="text-[10px] text-slate-400">${esc(t.subject || '')}</div>
            </div>
            <span class="text-[11px] font-bold text-indigo-700">${t.activeMonths} ay aktiv</span>
          </div>
        `).join('')
        : '<p class="text-xs text-slate-400 text-center py-4">Hələ heç kim gətirməmisiniz.</p>';

      ensureModal('tv3NetworkModal', `
        <div class="bg-white w-full max-w-sm rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
          <div class="p-4 border-b border-slate-100">
            <h3 class="text-sm font-bold text-slate-900">👥 Komandam</h3>
            <p class="text-[11px] text-slate-500">Sizin gətirdiyiniz müəllimlər — yalnız ad və aktiv aylar</p>
          </div>
          <div class="p-4 text-xs space-y-1 max-h-72 overflow-y-auto">
            <p class="text-[10px] text-slate-400 mb-1">Referal kodunuz: <b>${esc(activeTeacher.referralCode || ('ref_' + (activeTeacher.username || activeTeacher.id)))}</b></p>
            ${upline ? `<p class="text-[11px] text-slate-600 mb-2">⬆ Üstünüz: <b>${esc(upline.name)}</b></p>` : '<p class="text-[11px] text-slate-400 mb-2">Üstünüz yoxdur.</p>'}
            <button onclick="copyReferralLink()" class="w-full mb-2 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-[11px] font-bold">🔗 Dəvət linkini kopyala</button>
            ${rows}
          </div>
          <div class="p-4 border-t border-slate-100">
            <button onclick="closeModal('tv3NetworkModal')" class="w-full py-2 bg-slate-100 rounded-xl text-xs font-bold">Bağla</button>
          </div>
        </div>
      `);
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  function copyReferralLink() {
    if (!activeTeacher) return;
    const code = activeTeacher.referralCode || ('ref_' + (activeTeacher.username || activeTeacher.id));
    const url = `${location.origin}/teacher-register.html?ref=${encodeURIComponent(code)}`;

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url)
        .then(() => alert('Dəvət linki kopyalandı:\n' + url))
        .catch(() => prompt('Linki kopyalayın:', url));
    } else {
      prompt('Linki kopyalayın:', url);
    }
  }

  window.closeModal = closeModal;
  window.copyReferralLink = copyReferralLink;
  window.openTeacherNetwork = openTeacherNetwork;
  window.remindDebtors = remindDebtors;
  async function refreshTeacherWallet() {
    if (!activeTeacher) return;
    const line = $('tpWalletLine');
    const metaEl = $('tpWalletMeta');
    if (!line && !metaEl) return;

    const months = Number($('tpMonths') ? $('tpMonths').value : 1) || 1;

    try {
      const res = await fetch(`/api/teacher/wallet?teacherId=${activeTeacher.id}&months=${months}`);
      const data = await res.json();
      if (!data.success) { if (line) line.innerText = 'Balans yüklənmədi.'; return; }

      const balance = Number(data.balance) || 0;
      const debt = Math.max(0, Number(data.debt) || 0);
      const meta = $('tpWalletMeta');
      const withdrawBtn = $('tpWithdrawBtn');

      if (meta) {
        const reg = data.registeredAt ? new Date(data.registeredAt).toLocaleDateString('az-AZ') : '—';
        const billStart = data.billingStartAt ? new Date(data.billingStartAt).toLocaleDateString('az-AZ') : null;
        const until = data.subscriptionPaidUntil
          ? 'Ödənilib: ' + new Date(data.subscriptionPaidUntil).toLocaleDateString('az-AZ')
          : (data.trialExpiresAt ? 'Sınaq: ' + new Date(data.trialExpiresAt).toLocaleDateString('az-AZ') : '—');
        meta.innerHTML = `📅 Qeydiyyat: <b>${reg}</b>${billStart ? ` · Abunə başlanğıcı: <b>${billStart}</b>` : ''} · ${until}${data.daysLeft !== null ? ` · Qalıb: <b>${data.daysLeft} gün</b>` : ''}`;
      }

      if (withdrawBtn) {
        const commission = Number(window.teacherNetworkIncome) || 0;
        const canWithdraw = commission > 0.01 && debt <= 0.01;
        withdrawBtn.disabled = !canWithdraw;
        withdrawBtn.className = canWithdraw
          ? 'w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold'
          : 'w-full py-2 bg-slate-200 text-slate-400 rounded-xl text-xs font-bold cursor-not-allowed';
      }

      if (line) {
        if (!data.hasStudents) {
          line.innerHTML = `ℹ️ Abunə haqqı <b>ilk şagird qeydiyyatından</b> sonra başlayır.`;
        } else if (data.expired || debt > 0.01 || balance < -0.01) {
          line.innerHTML = `<b class="text-rose-700">${data.expired ? 'Müddət bitib. ' : ''}Borciniz: ${debt.toFixed(2)} AZN</b> — “Aylığını ödə” düyməsi ilə bağlayın`;
        } else {
          line.innerHTML = '';
        }
      }

      if (data.expired) {
        showTeacherExpiredBanner(debt);
        const grace = $('teacherGraceBanner');
        if (grace) grace.remove();
      } else {
        window.teacherExpired = false;
        const banner = $('teacherExpiredBanner');
        if (banner) banner.remove();

        const warnDays = Number(data.warningDays) || 7;

        if (data.daysLeft !== null && data.daysLeft <= warnDays) {
          showTeacherGraceBanner(data.daysLeft, debt);
        } else {
          const graceBanner = $('teacherGraceBanner');
          if (graceBanner) graceBanner.remove();
        }

        const inlineGrace = $('tpGraceBox');
        if (inlineGrace) {
          inlineGrace.classList.add('hidden');
          inlineGrace.innerHTML = '';
        }

        if (data.daysLeft !== null && data.daysLeft <= warnDays && !sessionStorage.getItem('subWarned')) {
          sessionStorage.setItem('subWarned', '1');
          const msg = data.daysLeft > 0
            ? `⚠️ Abunə müddətiniz ${data.daysLeft} gün sonra bitir. Vaxtında ödəyin.`
            : `⚠️ Abunə müddəti bitib. ${warnDays} günlük güzəşt müddətindədir — gecikmədən ödəyin.`;
          setTimeout(() => alert(msg), 800);
        }
      }
    } catch (e) {
      line.innerText = 'Balans yüklənmədi.';
    }
  }

  function showTeacherGraceBanner(daysLeft, debt) {
    let bar = $('teacherGraceBanner');

    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'teacherGraceBanner';
      bar.className = 'fixed bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:w-96 z-[60] p-3 rounded-2xl bg-amber-500 text-white shadow-xl text-xs font-bold';
      document.body.appendChild(bar);
    }

    const text = daysLeft > 0
      ? `⏳ Abunə ${daysLeft} gün sonra bitir.`
      : `⚠️ Abunə bitib — ${Math.abs(daysLeft)} gün güzəşt qalıb.`;
    bar.innerHTML = `${text} Borc: ${debt.toFixed(2)} AZN. <button onclick="openTeacherProfile()" class="underline ml-1">Ödə →</button>`;
  }

  function showTeacherExpiredBanner(debt) {
    window.teacherExpired = true;

    if (!$('teacherExpiredBanner')) {
      const bar = document.createElement('div');
      bar.id = 'teacherExpiredBanner';
      bar.className = 'fixed bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:w-96 z-[60] p-3 rounded-2xl bg-rose-600 text-white shadow-xl text-xs font-bold';
      bar.innerHTML = `⚠️ Abunə müddətiniz bitib. Borc: ${debt.toFixed(2)} AZN. <button onclick="openTeacherProfile()" class="underline ml-1">Aylığı ödə →</button>`;
      document.body.appendChild(bar);
    }

    if (!window.teacherExpiredGuard) {
      window.teacherExpiredGuard = true;

      document.addEventListener('click', (e) => {
        if (!window.teacherExpired) return;

        const btn = e.target.closest('button');
        if (!btn) return;
        if (btn.closest('#tv3ProfileModal') || btn.id === 'teacherExpiredBanner') return;

        e.preventDefault();
        e.stopPropagation();
        alert('⚠️ Abunə müddətiniz bitib. Davam etmək üçün aylıq ödənişi edin.');
        openTeacherProfile();
      }, true);
    }
  }

  async function checkTeacherSubscription() {
    if (!activeTeacher) return;

    try {
      const res = await fetch(`/api/teacher/wallet?teacherId=${activeTeacher.id}&months=1`);
      const data = await res.json();
      if (!data.success) return;

      if (data.expired) {
        showTeacherExpiredBanner(Math.max(0, Number(data.debt) || 0));
      } else if (data.daysLeft !== null && data.daysLeft <= (Number(data.warningDays) || 7)) {
        showTeacherGraceBanner(data.daysLeft, Math.max(0, Number(data.debt) || 0));
      }

      refreshLeadsBadge();

      if (!window.teacherMailPollTimer) {
        window.teacherMailPollTimer = setInterval(() => {
          if (document.hidden) return;
          loadTeacherMail();
          refreshLeadsBadge();
        }, 60000);
      }

      if (!window.teacherEventSource && window.EventSource && activeTeacher) {
        window.teacherEventSource = new EventSource(`/api/events?role=teacher&teacherId=${encodeURIComponent(activeTeacher.id)}`);
        window.teacherEventSource.addEventListener('mail', () => {
          loadTeacherMail();
          const tab = $('tab-classroom');
          if (tab && !tab.classList.contains('hidden')) loadClassroomPanelV3();
        });
        window.teacherEventSource.addEventListener('lead', () => refreshLeadsBadge());
      }
    } catch (e) { /* sus */ }
  }

  window.checkTeacherSubscription = checkTeacherSubscription;

  async function paySubscriptionFromBalance() {
    if (!activeTeacher) return;
    const months = Number($('tpMonths') ? $('tpMonths').value : 1) || 1;

    try {
      const res = await fetch('/api/teacher/wallet/pay-subscription', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teacherId: activeTeacher.id, months })
      });
      const data = await res.json();

      if (!data.success) {
        if (data.code === 'INSUFFICIENT_BALANCE') {
          if (confirm(data.message + '\n\nBalansı artırmaq istəyirsiniz?')) topUpBalance(data.needed);
          return;
        }
        return alert(data.message || 'Ödəniş alınmadı');
      }

      alert(data.message || '✅ Ödəniş sorğusu göndərildi.');

      if (typeof openTeacherFinance === 'function') openTeacherFinance();
      else refreshTeacherWallet();
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  async function topUpBalance(defaultAmount) {
    if (!activeTeacher) return;
    const suggested = Number(defaultAmount) > 0 ? Number(defaultAmount).toFixed(2) : '';
    const value = prompt('Balansa əlavə etmək istədiyiniz məbləğ (AZN):', suggested);
    if (value === null) return;

    const amount = Number(value);
    if (!(amount > 0)) return alert('Məbləği düzgün daxil edin.');

    try {
      const res = await fetch('/api/teacher/wallet/topup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teacherId: activeTeacher.id, amount })
      });
      const data = await res.json();
      if (!data.success) return alert(data.message || 'Ödəniş başladıla bilmədi');

      if (data.payUrl) {
        window.location.href = data.payUrl;
        return;
      }

      alert(data.message || 'Ödəniş linki alınmadı.');

      if (data.virtual && typeof openTeacherFinance === 'function') openTeacherFinance();
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  window.paySubscriptionFromBalance = paySubscriptionFromBalance;
  window.topUpBalance = topUpBalance;

  function payMonthlyFee() {
    if (!activeTeacher) return;
    requestTeacherPayment();
  }

  function withdrawBalance() {
    if (!activeTeacher) return;

    const max = Number(window.teacherNetworkIncome) || 0;
    if (max <= 0) return alert('Komandadan gələn faiz yoxdur — çıxarış edilə bilməz.');

    const value = prompt(`Maksimum ${max.toFixed(2)} AZN çıxara bilərsiniz. Məbləğ:`, max.toFixed(2));
    if (value === null) return;

    const amount = Number(value);
    if (!(amount > 0)) return alert('Məbləği düzgün daxil edin.');
    if (amount > max + 0.001) return alert(`Maksimum ${max.toFixed(2)} AZN çıxara bilərsiniz.`);

    requestTeacherPayment(true, amount);
  }

  window.payMonthlyFee = payMonthlyFee;
  window.withdrawBalance = withdrawBalance;

  async function requestTeacherPayment(isWithdraw = false, amount = 0) {
    if (!activeTeacher) return;
    const months = Number($('tpMonths') ? $('tpMonths').value : 1) || 1;

    try {
      const res = await fetch(isWithdraw ? '/api/teacher/wallet/withdraw' : '/api/teacher/payment-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isWithdraw
          ? { teacherId: activeTeacher.id, amount }
          : { teacherId: activeTeacher.id, months })
      });
      const data = await res.json();
      if (!data.success) return alert(data.message || 'Sorğu yaradıla bilmədi');

      alert(data.message || 'Müraciətiniz qeydə alındı. 48 saat ərzində əlaqə saxlanacaq.');

      if (typeof openTeacherFinance === 'function') openTeacherFinance();
      else refreshTeacherWallet();
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  async function payTeacherDebt() {
    if (!activeTeacher) return;

    try {
      const res = await fetch('/api/teacher/wallet/pay-debt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teacherId: activeTeacher.id })
      });
      const data = await res.json();

      if (!data.success) return alert(data.message || 'Ödəniş sorğusu yaradıla bilmədi');

      alert(data.message || 'Ödəniş sorğusu yaradıldı.');

      if (typeof openTeacherFinance === 'function') openTeacherFinance();
      else refreshTeacherWallet();
    } catch (e) {
      alert('Xəta: ' + e.message);
    }
  }

  function handleWalletAction() {
    const btn = $('tpWalletActionBtn');
    const action = btn ? btn.dataset.action : 'request';
    if (action === 'pay') return payTeacherDebt();
    return requestTeacherPayment();
  }

  window.handleWalletAction = handleWalletAction;
  window.payTeacherDebt = payTeacherDebt;
  window.refreshTeacherWallet = refreshTeacherWallet;
  window.requestTeacherPayment = requestTeacherPayment;
  window.payTeacherSubscription = payTeacherSubscription;
  window.openYearReset = openYearReset;
  window.confirmYearReset = confirmYearReset;

  function openClassWhiteboard() {
    if (!selectedClassroomId) return alert('Əvvəlcə qrup seçin.');
    window.open(`/whiteboard.html?room=${encodeURIComponent(selectedClassroomId)}&role=teacher`, '_blank');
  }

  window.openClassWhiteboard = openClassWhiteboard;
  window.copyOnlineLink = copyOnlineLink;
  window.markAllOnline = markAllOnline;
  window.togglePresence = togglePresence;
  window.togglePresenceFromModal = togglePresenceFromModal;
  window.unmarkAttendance = unmarkAttendance;
  window.openStudentAnalysis = openStudentAnalysis;
  window.closeStudentAnalysis = closeStudentAnalysis;
  window.openStudentChat = openStudentChat;
  window.openGroupMessage = openGroupMessage;
  window.closeGroupMessage = closeGroupMessage;
  window.sendGroupMessage = sendGroupMessage;
  window.refreshClassroomV3 = loadClassroomPanelV3;

  // -------------------------------------------------------------
  // MOBİL SÜRƏTLİ GİRİŞ — 4 rəqəmli PIN + biometriya (cihazda)
  // -------------------------------------------------------------
  async function mobilePinHash(pin) {
    const data = new TextEncoder().encode('repetitor_pin_' + String(pin));
    const buf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  function mobileLockEls() {
    return {
      screen: $('mobileLockScreen'),
      input: $('mobilePinInput'),
      msg: $('mobileLockMsg'),
      bio: $('mobileBioBtn')
    };
  }

  function refreshMobileLockUI() {
    const { screen, bio } = mobileLockEls();
    if (!screen) return;

    const hasPin = !!localStorage.getItem('teacher_pin_hash');
    const hasBio = !!localStorage.getItem('teacher_bio_id');
    const hasToken = !!localStorage.getItem('teacher_token');

    if (hasPin && hasToken) {
      screen.classList.remove('hidden');
      screen.classList.add('flex');
    } else {
      screen.classList.add('hidden');
      screen.classList.remove('flex');
    }

    if (bio) bio.classList.toggle('hidden', !hasBio);
  }

  async function setMobilePin() {
    const pin = prompt('4 rəqəmli PIN daxil edin:');
    if (pin === null) return;
    if (!/^\d{4}$/.test(String(pin).trim())) return alert('PIN yalnız 4 rəqəm olmalıdır.');

    const again = prompt('PIN-i təkrar daxil edin:');
    if (String(again || '').trim() !== String(pin).trim()) return alert('PIN-lər uyğun gəlmir.');

    localStorage.setItem('teacher_pin_hash', await mobilePinHash(String(pin).trim()));
    alert('PIN təyin edildi. Növbəti açılışda soruşulacaq.');
    refreshMobileLockUI();
  }

  async function unlockWithPin() {
    const { input, msg } = mobileLockEls();
    if (!input) return;

    const pin = String(input.value || '').trim();
    if (!/^\d{4}$/.test(pin)) { if (msg) msg.innerText = '4 rəqəm daxil edin.'; return; }

    const hash = await mobilePinHash(pin);
    if (hash !== localStorage.getItem('teacher_pin_hash')) {
      if (msg) msg.innerText = 'PIN yanlışdır.';
      input.value = '';
      return;
    }

    const { screen } = mobileLockEls();
    if (screen) { screen.classList.add('hidden'); screen.classList.remove('flex'); }
    if (msg) msg.innerText = '';
  }

  function clearMobileLock() {
    if (!confirm('PIN və biometriya bu cihazdan silinsin?')) return;
    localStorage.removeItem('teacher_pin_hash');
    localStorage.removeItem('teacher_bio_id');
    refreshMobileLockUI();
  }

  async function setupBiometric() {
    if (!window.PublicKeyCredential || !navigator.credentials) {
      return alert('Bu cihaz biometriyanı dəstəkləmir.');
    }

    try {
      const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      if (!available) return alert('Bu cihazda barmaq izi/üz tanıma aktiv deyil.');
    } catch (e) { /* davam */ }

    try {
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const userId = crypto.getRandomValues(new Uint8Array(16));

      const cred = await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { name: 'RepetitorAI', id: location.hostname },
          user: { id: userId, name: activeTeacher ? activeTeacher.username || activeTeacher.id : 'teacher', displayName: activeTeacher ? activeTeacher.name : 'Müəllim' },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
          authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' },
          timeout: 60000
        }
      });

      if (!cred) return;
      const id = btoa(String.fromCharCode(...new Uint8Array(cred.rawId)));
      localStorage.setItem('teacher_bio_id', id);
      alert('Biometriya qoşuldu.');
      refreshMobileLockUI();
    } catch (e) {
      alert('Biometriya qoşulmadı: ' + e.message);
    }
  }

  async function unlockWithBiometric() {
    const { msg } = mobileLockEls();
    const id = localStorage.getItem('teacher_bio_id');
    if (!id) return;

    try {
      const raw = Uint8Array.from(atob(id), c => c.charCodeAt(0));

      await navigator.credentials.get({
        publicKey: {
          challenge: crypto.getRandomValues(new Uint8Array(32)),
          rpId: location.hostname,
          allowCredentials: [{ id: raw, type: 'public-key' }],
          userVerification: 'required',
          timeout: 60000
        }
      });

      const { screen } = mobileLockEls();
      if (screen) { screen.classList.add('hidden'); screen.classList.remove('flex'); }
      if (msg) msg.innerText = '';
    } catch (e) {
      if (msg) msg.innerText = 'Biometriya təsdiqlənmədi.';
    }
  }

  window.setMobilePin = setMobilePin;
  window.unlockWithPin = unlockWithPin;
  window.clearMobileLock = clearMobileLock;
  window.setupBiometric = setupBiometric;
  window.unlockWithBiometric = unlockWithBiometric;

  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(refreshMobileLockUI, 1500);
    setTimeout(refreshMobileLockUI, 4000);

    setTimeout(() => {
      if (typeof setStudentFilter === 'function') setStudentFilter('all');
    }, 600);

    // Qruplar gec yüklənə bilər — filtr siyahısını bir neçə dəfə təzələyirik
    setTimeout(() => { fillGroupFilter(); renderStudentsTable(); }, 1200);
    setTimeout(() => { fillGroupFilter(); }, 3000);

    if (!tv3LessonTimer) {
      tv3LessonTimer = setInterval(() => {
        const tab = $('tab-classroom');
        if (!tab || tab.classList.contains('hidden')) return;
        refreshBusyState();
        renderLessonBar();
        renderClassroomStudentListV3();
      }, 15000);
    }

    // Dərs Paneli məlumatlarını hər 1 dəqiqədə yenilə
    if (!window.classroomDataTimer) {
      window.classroomDataTimer = setInterval(() => {
        const tab = $('tab-classroom');
        if (!tab || tab.classList.contains('hidden') || !activeTeacher) return;
        loadClassroomPanelV3();
      }, 60000);
    }

    setInterval(checkAutoStart, 30000);
    setTimeout(checkAutoStart, 5000);

    setTimeout(() => { if (activeTeacher) loadTeacherAds(); }, 3000);
    setInterval(() => { if (activeTeacher) loadTeacherAds(); }, 20000);
  });
})();
