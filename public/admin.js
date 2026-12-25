let isAdminLoggedIn = false;
let teachersList = [];

function scrollToAdminSection(id) {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function setAdminBadge(id, count) {
  const el = document.getElementById(id);
  if (!el) return;
  el.innerText = count;
  el.classList.toggle('hidden', !(count > 0));
}

function adminSeenTs(section) {
  const key = `adminSeen_${section}`;
  let ts = Number(localStorage.getItem(key) || 0);
  if (!ts) {
    ts = Date.now();
    localStorage.setItem(key, String(ts));
  }
  return ts;
}

function adminNewCount(section, items, dateField) {
  const ts = adminSeenTs(section);
  return (items || []).filter(x => new Date(x[dateField] || x.createdAt || 0).getTime() > ts).length;
}

function adminOpenSection(section, cardId, badgeId) {
  scrollToAdminSection(cardId);
  localStorage.setItem(`adminSeen_${section}`, String(Date.now()));
  setAdminBadge(badgeId, 0);
}

document.addEventListener('DOMContentLoaded', () => {
  if (window.lucide) lucide.createIcons();

  const adminToken = localStorage.getItem('admin_token');
  if (adminToken) localStorage.setItem('auth_token', adminToken);

  // Əvvəldən daxil olubsa (token varsa)
  if (sessionStorage.getItem('repetitor_admin_auth') === 'true' && localStorage.getItem('auth_token')) {
    showAdminDashboard();
  } else {
    sessionStorage.removeItem('repetitor_admin_auth');
  }
});

async function handleAdminLogin(e) {
  e.preventDefault();
  const username = document.getElementById('adminUsername').value.trim();
  const password = document.getElementById('adminPassword').value.trim();

  try {
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });

    const data = await res.json();
    if (data.success) {
      sessionStorage.setItem('repetitor_admin_auth', 'true');
      if (data.token) {
        localStorage.setItem('auth_token', data.token);
        localStorage.setItem('admin_token', data.token);
      }
      showAdminDashboard();
    } else {
      alert(data.message || "Giriş uğursuz oldu!");
    }
  } catch (err) {
    alert("Xəta: " + err.message);
  }
}

function showAdminDashboard() {
  document.getElementById('adminLoginScreen').classList.add('hidden');
  document.getElementById('adminDashboardScreen').classList.remove('hidden');
  document.getElementById('adminLogoutBtn').classList.remove('hidden');
  loadAdminData();
  loadAdminTickets();

  if (!window.adminPollTimer) {
    let tick = 0;

    window.adminPollTimer = setInterval(async () => {
      if (sessionStorage.getItem('repetitor_admin_auth') !== 'true') return;

      tick++;
      loadAdminTickets();
      loadAdminPaymentRequests();

      if (tick % 2 === 0) {
        loadAdminNetwork();
        loadAdminFinance();
      loadBusinessCard();
      loadAdminCourses();
      loadAdminReceivables();

        try {
          const res = await fetch('/api/teachers');
          const data = await res.json();
          if (data.success) {
            teachersList = data.teachers || [];
            document.getElementById('statTeachersCount').innerText =
              teachersList.filter(t => t.active !== false && t.status !== 'inactive').length;
            setAdminBadge('adminTeachersBadge', adminNewCount('teachers', teachersList, 'createdAt'));
          }
        } catch (e) { /* sus */ }
      }
    }, 30000);
  }
}

function adminLogout() {
  sessionStorage.removeItem('repetitor_admin_auth');
  localStorage.removeItem('auth_token');
  localStorage.removeItem('admin_token');
  window.location.reload();
}

async function loadAdminData() {
  try {
    // 1. Tənzimləmələri gətir (admin endpoint — açarlar tam görünür)
    const resSet = await fetch('/api/admin/settings');
    const dataSet = await resSet.json();
    if (dataSet.success && dataSet.settings) {
      document.getElementById('adminGeminiApiKey').value = dataSet.settings.geminiApiKey || '';
      const warnEl = document.getElementById('adminWarningDays');
      if (warnEl) warnEl.value = dataSet.settings.subscriptionWarningDays || 7;
      const orEl = document.getElementById('adminOpenrouterApiKey');
      const grEl = document.getElementById('adminGroqApiKey');
      if (orEl) orEl.value = dataSet.settings.openrouterApiKey || '';
      if (grEl) grEl.value = dataSet.settings.groqApiKey || '';
      const visionEl = document.getElementById('adminVisionProvider');
      if (visionEl) visionEl.value = dataSet.settings.aiVisionProvider || 'gemini';
      const orModelEl = document.getElementById('adminOpenrouterModel');
      if (orModelEl) orModelEl.value = dataSet.settings.openrouterModel || '';

      const ep = dataSet.settings;
      const epEnabled = document.getElementById('adminEpointEnabled');
      if (epEnabled) epEnabled.checked = !!ep.epointEnabled;
      const epPublic = document.getElementById('adminEpointPublicKey');
      if (epPublic) epPublic.value = ep.epointPublicKey || '';
      const epPrivate = document.getElementById('adminEpointPrivateKey');
      if (epPrivate) epPrivate.value = ep.epointPrivateKey || '';
      const epUrl = document.getElementById('adminEpointApiUrl');
      if (epUrl) epUrl.value = ep.epointApiUrl || '';
      const epSecret = document.getElementById('adminEpointCallbackSecret');
      if (epSecret) epSecret.value = ep.epointCallbackSecret || '';
      const epCurrency = document.getElementById('adminEpointCurrency');
      if (epCurrency) epCurrency.value = ep.epointCurrency || 'AZN';

      const jitsiDomain = document.getElementById('adminJitsiDomain');
      if (jitsiDomain) jitsiDomain.value = ep.jitsiDomain || '';
      const jitsiAppId = document.getElementById('adminJitsiAppId');
      if (jitsiAppId) jitsiAppId.value = ep.jitsiAppId || '';
      const jitsiKid = document.getElementById('adminJitsiKid');
      if (jitsiKid) jitsiKid.value = ep.jitsiKid || '';
      const jitsiKey = document.getElementById('adminJitsiPrivateKey');
      if (jitsiKey) jitsiKey.value = ep.jitsiPrivateKey || '';
      const jitsiSecret = document.getElementById('adminJitsiJwtSecret');
      if (jitsiSecret) jitsiSecret.value = ep.jitsiJwtSecret || '';

      loadAdminTransactions();
      loadAdminNetwork();
      loadAdminPaymentRequests();
      loadAdminBackups();
      loadSubAdmins();
      loadAdminFinance();
      loadBusinessCard();
      loadAdminCourses();
      loadAdminReceivables();
    }

    // 2. Müəllimləri gətir
    const resT = await fetch('/api/teachers');
    const dataT = await resT.json();
    if (dataT.success) {
      teachersList = dataT.teachers;

      try {
        const resB = await fetch('/api/admin/teachers-billing');
        const dataB = await resB.json();
        if (dataB.success) {
          const map = {};
          (dataB.teachers || []).forEach(x => { map[x.id] = x; });
          teachersList = teachersList.map(t => ({ ...t, billing: map[t.id] || null }));
        }
      } catch (e) { /* sus */ }

      document.getElementById('statTeachersCount').innerText = teachersList.filter(t => t.active !== false && t.status !== 'inactive').length;
      setAdminBadge('adminTeachersBadge', adminNewCount('teachers', teachersList, 'createdAt'));

      const tbody = document.getElementById('teachersTableBody');
      tbody.innerHTML = teachersList.map(t => {
        const isInactive = t.active === false || t.status === 'inactive';
        const fee = t.subscriptionFee !== undefined ? t.subscriptionFee : 25;
        const trialDays = t.trialDays !== undefined ? t.trialDays : 14;

        // Abunə / borc vəziyyəti
        const billing = t.billing || {};
        const money = (v) => Number(v || 0).toFixed(2);
        let subBadge = '';

        if (billing.state === 'no_students') {
          subBadge = `<span class="text-[10px] font-semibold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 mt-0.5 w-fit">⏸ Şagirdsiz — abunə dayanıb</span>`;
        } else if (billing.state === 'debt') {
          subBadge = `
            <span class="text-[10px] font-bold text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200 mt-0.5 w-fit">⚠️ Borcludur: ${money(billing.debt)} AZN</span>
            ${billing.balance > 0.01 ? `<span class="text-[10px] font-bold text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded border border-sky-200 mt-0.5 w-fit">💰 Kassa: ${money(billing.balance)} AZN</span>` : ''}
          `;
        } else if (billing.state === 'prepaid') {
          subBadge = `
            <span class="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 mt-0.5 w-fit">✅ Artıq ödəniş: ${money(billing.overpaid)} AZN</span>
            ${billing.balance > 0.01 ? `<span class="text-[10px] font-bold text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded border border-sky-200 mt-0.5 w-fit">💰 Kassa: ${money(billing.balance)} AZN</span>` : ''}
          `;
        } else if (billing.state === 'credit') {
          subBadge = `
            <span class="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 mt-0.5 w-fit">✅ Borc yoxdur</span>
            ${billing.balance > 0.01 ? `<span class="text-[10px] font-bold text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded border border-sky-200 mt-0.5 w-fit">💰 Kassa: ${money(billing.balance)} AZN</span>` : ''}
          `;
        } else if (billing.state === 'paid') {
          subBadge = `<span class="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 mt-0.5 w-fit" title="${billing.activeUntil ? new Date(billing.activeUntil).toLocaleDateString('az-AZ') : ''}">✅ Borc yoxdur</span>`;
        } else if (billing.state === 'trial' && billing.daysLeft > 0) {
          subBadge = `<span class="text-[10px] font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 mt-0.5 w-fit">📅 Sınaq: ${billing.daysLeft} gün</span>`;
        } else {
          subBadge = `<span class="text-[10px] font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 mt-0.5 w-fit">📅 Sınaq bitib</span>`;
        }

        const wallet = Number(t.walletBalance) || 0;
        const hesabatCls = wallet < 0
          ? 'px-2.5 py-1 bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 rounded-lg text-xs font-bold transition flex items-center space-x-1 animate-pulse'
          : wallet > 0
            ? 'px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 rounded-lg text-xs font-bold transition flex items-center space-x-1 animate-pulse'
            : 'px-2.5 py-1 bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 rounded-lg text-xs font-bold transition flex items-center space-x-1';
        const hesabatTitle = wallet < 0
          ? `Müəllimin sizə borcu: ${Math.abs(wallet)} AZN`
          : wallet > 0
            ? `Siz müəllimə borclusunuz: ${wallet} AZN`
            : 'Müəllimin bütün hesabat və tələbələrinə bax';

        return `
          <tr data-billing="${billing.state || ''}" class="hover:bg-slate-50 transition border-b border-slate-100 ${isInactive ? 'opacity-60 bg-slate-50/50' : ''}">
            <td class="py-3 px-4">
              <div class="flex items-center space-x-2.5">
                <div class="w-8 h-8 rounded-full ${isInactive ? 'bg-slate-200 text-slate-500' : 'bg-amber-100 text-amber-800'} flex items-center justify-center font-bold text-xs flex-shrink-0">
                  ${t.name ? t.name.charAt(0) : 'M'}
                </div>
                <div>
                  <div class="font-bold text-slate-900">${t.name}</div>
                  <div class="text-[11px] text-slate-500">${t.subject} · ${t.phone || '-'}</div>
                </div>
              </div>
            </td>

            <td class="py-3 px-4">
              <div class="font-mono text-xs">
                <span class="bg-indigo-50 text-indigo-700 font-bold px-2 py-0.5 rounded border border-indigo-200 mr-1.5">
                  ${t.username || t.code}
                </span>
                <span class="text-slate-400">/</span>
                <span class="font-bold text-amber-800 ml-1.5">${t.password ? escapeHtml(t.password) : '••••••'}</span>
              </div>
            </td>

            <td class="py-3 px-4">
              <div class="flex flex-col">
                <span class="font-extrabold text-slate-800 text-xs">${fee} AZN <span class="text-[10px] text-slate-400 font-normal">/ ay</span></span>
                ${subBadge}
                ${billing.cashBalance && Math.abs(billing.cashBalance) > 0.01 ? `<span class="text-[10px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 mt-0.5 w-fit">💵 Nəğd kassa: ${money(billing.cashBalance)} AZN</span>` : ''}
              </div>
            </td>

            <td class="py-3 px-4 text-center">
              <button onclick="toggleTeacherStatus('${t.id}')" title="Statusu dəyişmək üçün klikləyin" class="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold cursor-pointer transition shadow-xs ${
                isInactive 
                  ? 'bg-red-50 text-red-600 border border-red-200 hover:bg-red-100' 
                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
              }">
                <span class="w-2 h-2 rounded-full ${isInactive ? 'bg-red-500' : 'bg-emerald-500'} animate-pulse"></span>
                <span>${isInactive ? 'Deaktiv' : 'Aktiv'}</span>
              </button>
            </td>

            <td class="py-3 px-4 text-right">
              <div class="inline-flex items-center space-x-1.5">
                <button onclick="openEditTeacherModal('${t.id}')" class="px-2.5 py-1 bg-slate-100 text-slate-700 border border-slate-200 hover:bg-slate-200 rounded-lg text-xs font-bold transition" title="Müəllimi redaktə et">
                  ✏️
                </button>
                <button onclick="deleteTeacher('${t.id}', '${(t.name || '').replace(/'/g, "\\'")}')" class="px-2.5 py-1 bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 rounded-lg text-xs font-bold transition" title="Müəllimi sil">
                  🗑️
                </button>
                <button onclick="openSubscriptionModal('${t.id}')" class="px-2.5 py-1 bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 rounded-lg text-xs font-bold transition flex items-center space-x-1" title="Aylıq abunə haqqı və sınaq müddətini tənzimlə">
                  <i data-lucide="sliders" class="w-3 h-3"></i>
                  <span>Abunə</span>
                </button>
                <button onclick="openTeacherReportModal('${t.id}')" class="${hesabatCls}" title="${hesabatTitle}">
                  <i data-lucide="bar-chart-2" class="w-3 h-3"></i>
                  <span>Hesabat</span>
                </button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
    }

    // 3. Qruplar və şagird sayı
    const resG = await fetch('/api/groups');
    const dataG = await resG.json();
    if (dataG.success) {
      document.getElementById('statGroupsCount').innerText = dataG.groups.length;
    }

    const resS = await fetch('/api/students');
    const dataS = await resS.json();
    if (dataS.success) {
      document.getElementById('statStudentsCount').innerText = dataS.students.length;
    }

    if (window.lucide) lucide.createIcons();
  } catch (err) {
    console.error("Admin data xətası:", err);
  }
}

// -------------------------------------------------------------
// STATUS TOGGLE (AKTİV / DEAKTİV)
// -------------------------------------------------------------
async function toggleTeacherStatus(teacherId) {
  try {
    const res = await fetch(`/api/admin/teachers/${teacherId}/toggle-status`, {
      method: 'POST'
    });
    const data = await res.json();
    if (data.success) {
      const state = data.teacher.active ? "aktivləşdirildi" : "deaktiv edildi";
      // Yenilə
      loadAdminData();
    } else {
      alert("Xəta: " + data.message);
    }
  } catch (err) {
    alert("Xəta baş verdi: " + err.message);
  }
}

// -------------------------------------------------------------
// ABUNƏ & SINAQ MÜDDƏTİ MODALI
// -------------------------------------------------------------
function openSubscriptionModal(teacherId) {
  const teacher = teachersList.find(t => t.id === teacherId);
  if (!teacher) return;

  document.getElementById('subTeacherId').value = teacher.id;
  document.getElementById('subModalTeacherInfo').innerText = `Müəllim: ${teacher.name} (${teacher.subject})`;
  document.getElementById('subFeeInput').value = teacher.subscriptionFee !== undefined ? teacher.subscriptionFee : 25;
  document.getElementById('subTrialDaysInput').value = teacher.trialDays !== undefined ? teacher.trialDays : 14;
  document.getElementById('subStatusSelect').value = teacher.status || (teacher.active === false ? 'inactive' : 'active');

  document.getElementById('subscriptionModal').classList.remove('hidden');
  if (window.lucide) lucide.createIcons();
}

function closeSubscriptionModal() {
  document.getElementById('subscriptionModal').classList.add('hidden');
}

async function saveSubscriptionSettings() {
  const teacherId = document.getElementById('subTeacherId').value;
  const subscriptionFee = Number(document.getElementById('subFeeInput').value) || 0;
  const trialDays = Number(document.getElementById('subTrialDaysInput').value) || 0;
  const status = document.getElementById('subStatusSelect').value;

  try {
    const res = await fetch(`/api/admin/teachers/${teacherId}/subscription`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscriptionFee, trialDays, status })
    });
    const data = await res.json();
    if (data.success) {
      closeSubscriptionModal();
      loadAdminData();
    } else {
      alert("Xəta: " + data.message);
    }
  } catch (err) {
    alert("Xəta: " + err.message);
  }
}

// -------------------------------------------------------------
// MÜƏLLİMİN BÜTÜN HESABATLARI MODALI
// -------------------------------------------------------------
async function openTeacherReportModal(teacherId) {
  try {
    const res = await fetch(`/api/admin/teachers/${teacherId}/report`);
    const data = await res.json();
    if (!data.success || !data.report) {
      alert("Hesabat tapılmadı!");
      return;
    }

    const { teacher, groups, students, assignments, submissions, stats } = data.report;

    document.getElementById('repModalTeacherName').innerText = teacher.name;
    document.getElementById('repModalTeacherDetails').innerText = `${teacher.subject} · Nikneym: @${teacher.username || teacher.code} · Tel: ${teacher.phone || teacher.email || 'Göstərilməyib'}`;

    document.getElementById('repStatGroups').innerText = stats.totalGroups;
    document.getElementById('repStatStudents').innerText = stats.totalStudents;
    document.getElementById('repStatAssignments').innerText = stats.totalAssignments;
    document.getElementById('repStatAvgScore').innerText = `${stats.avgScore}%`;

    // 1. Qruplar
    const groupsContainer = document.getElementById('repGroupsList');
    if (groups.length === 0) {
      groupsContainer.innerHTML = `<div class="p-3 bg-slate-50 rounded-xl text-slate-400 text-center">Müəllimin hələ heç bir qrupu yoxdur.</div>`;
    } else {
      groupsContainer.innerHTML = groups.map(g => {
        const groupStudents = students.filter(s => s.groupId === g.id).length;
        return `
          <div class="p-3 bg-slate-50 border border-slate-200/80 rounded-xl flex items-center justify-between">
            <div>
              <span class="font-bold text-slate-800 text-xs block">${g.name}</span>
              <span class="text-[11px] text-slate-500">${g.schedule || 'Cədvəl təyin edilməyib'}</span>
            </div>
            <div class="text-right">
              <span class="bg-indigo-50 text-indigo-700 font-bold px-2 py-0.5 rounded text-[11px] border border-indigo-200">
                ${groupStudents} şagird
              </span>
              <span class="block text-[10px] text-slate-400 mt-0.5">${g.feeAmount ? g.feeAmount + ' AZN/ay' : 'Ödənişsiz'}</span>
            </div>
          </div>
        `;
      }).join('');
    }

    // 2. Şagirdlər
    const studentsContainer = document.getElementById('repStudentsList');
    if (students.length === 0) {
      studentsContainer.innerHTML = `<div class="p-3 bg-slate-50 rounded-xl text-slate-400 text-center">Müəllimə bağlı şagird tapılmadı.</div>`;
    } else {
      studentsContainer.innerHTML = students.map(s => {
        const studentGroup = groups.find(g => g.id === s.groupId);
        const stSubs = submissions.filter(sub => sub.studentId === s.id);
        const lastScore = stSubs.length > 0 ? `${stSubs[0].percentage}%` : 'İmtahan verməyib';

        return `
          <div class="p-3 bg-slate-50 border border-slate-200/80 rounded-xl flex items-center justify-between">
            <div class="flex items-center space-x-2">
              <span class="w-6 h-6 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold text-[10px]">
                ${s.name.charAt(0)}
              </span>
              <div>
                <span class="font-bold text-slate-800 text-xs">${s.name}</span>
                <span class="text-[11px] text-slate-500 block">Qrup: ${studentGroup ? studentGroup.name : 'Təyin edilməyib'} · Valideyn: ${s.parentPhone || s.parentName || 'Yoxdur'}</span>
              </div>
            </div>
            <div class="text-right">
              <span class="font-bold text-slate-700 text-xs">Son Nəticə: ${lastScore}</span>
              <a href="/parent.html?code=${s.code || s.pin}" target="_blank" class="block text-[10px] text-indigo-600 hover:underline">
                Valideyn Kartına Bax →
              </a>
            </div>
          </div>
        `;
      }).join('');
    }

    // 3. İmtahan Nəticələri
    const submissionsContainer = document.getElementById('repSubmissionsList');
    if (submissions.length === 0) {
      submissionsContainer.innerHTML = `<div class="p-3 bg-slate-50 rounded-xl text-slate-400 text-center">Hələ heç bir şagird imtahan təhvil verməyib.</div>`;
    } else {
      submissionsContainer.innerHTML = submissions.slice(0, 10).map(sub => {
        const st = students.find(s => s.id === sub.studentId);
        const asg = assignments.find(a => a.id === sub.assignmentId);
        const isGood = sub.percentage >= 70;

        return `
          <div class="p-2.5 bg-slate-50 border border-slate-200/80 rounded-xl flex items-center justify-between">
            <div>
              <span class="font-bold text-slate-800">${st ? st.name : 'Şagird'}</span>
              <span class="text-[11px] text-slate-500 block">${asg ? asg.title : 'Tapşırıq'} · ${sub.completedAt ? new Date(sub.completedAt).toLocaleDateString('az-AZ') : ''}</span>
            </div>
            <div class="text-right">
              <span class="px-2 py-0.5 rounded font-extrabold text-xs ${isGood ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'}">
                ${sub.score} / ${sub.totalPoints} (${sub.percentage}%)
              </span>
              ${sub.hasHandwritten ? '<span class="block text-[9px] text-indigo-600 font-semibold mt-0.5">✍️ Əlyazma var</span>' : ''}
            </div>
          </div>
        `;
      }).join('');
    }

    document.getElementById('teacherReportModal').classList.remove('hidden');
    if (window.lucide) lucide.createIcons();
  } catch (err) {
    alert("Hesabatı açarkən xəta: " + err.message);
  }
}

function closeReportModal() {
  document.getElementById('teacherReportModal').classList.add('hidden');
}

// -------------------------------------------------------------
// YENİ MÜƏLLİM YARATMAQ
// -------------------------------------------------------------
async function openNewTeacherModal() { 
  document.getElementById('newTeacherModal').classList.remove('hidden'); 
  if (window.lucide) lucide.createIcons();

  const select = document.getElementById('modalTeacherReferredBy');
  if (select) {
    select.innerHTML = '<option value="">— yoxdur —</option>';
    try {
      const res = await fetch('/api/teachers');
      const data = await res.json();
      (data.teachers || []).forEach(t => {
        const opt = document.createElement('option');
        opt.value = t.id;
        opt.textContent = `${t.name} (${t.subject || ''})`;
        select.appendChild(opt);
      });
    } catch (e) { /* sus */ }
  }
}

function closeNewTeacherModal() { 
  document.getElementById('newTeacherModal').classList.add('hidden'); 
}

async function saveNewTeacher() {
  const name = document.getElementById('modalTeacherName').value.trim();
  const subject = document.getElementById('modalTeacherSubject').value.trim();
  const username = document.getElementById('modalTeacherUsername').value.trim();
  const password = document.getElementById('modalTeacherPassword').value.trim();
  const phone = document.getElementById('modalTeacherPhone').value.trim();
  const subscriptionFee = Number(document.getElementById('modalTeacherFee').value) || 25;
  const trialDays = Number(document.getElementById('modalTeacherTrialDays').value) || 14;
  const referredBy = document.getElementById('modalTeacherReferredBy')?.value || null;

  if (!name || !subject || !username) {
    alert("Müəllimin adı, fənni və nikneymi mütləqdir!");
    return;
  }

  try {
    const res = await fetch('/api/teachers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, subject, username, password, phone, subscriptionFee, trialDays, referredBy })
    });

    const data = await res.json();
    if (data.success) {
      alert(`🎉 Müəllim uğurla yaradıldı!\nNikneym: ${data.teacher.username}\nŞifrə: ${data.initialPassword}\nAylıq Abunə: ${subscriptionFee} AZN\nSınaq Müddəti: ${trialDays} gün\n\nMüəllim linki:\n${window.location.origin}/teacher.html`);
      closeNewTeacherModal();
      loadAdminData();
    }
  } catch (e) {
    alert("Xəta: " + e.message);
  }
}

async function checkOpenrouterCredits() {
  try {
    const res = await fetch('/api/admin/openrouter-credits');
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Balans yoxlanılmadı');

    alert(`OpenRouter balansı:\n\nÜmumi kredit: ${data.total} $\nİstifadə: ${data.used} $\nQalıq: ${data.remaining} $`);
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

// API Açarlarını Yadda Saxla
async function saveAdminApiKey() {
  const geminiApiKey = document.getElementById('adminGeminiApiKey').value.trim();
  const orEl = document.getElementById('adminOpenrouterApiKey');
  const grEl = document.getElementById('adminGroqApiKey');
  const openrouterApiKey = orEl ? orEl.value.trim() : '';
  const groqApiKey = grEl ? grEl.value.trim() : '';
  const openrouterModel = document.getElementById('adminOpenrouterModel')?.value.trim() || '';
  const subscriptionWarningDays = Number(document.getElementById('adminWarningDays')?.value) || 7;
  const aiVisionProvider = document.getElementById('adminVisionProvider')?.value || 'gemini';

  if (!geminiApiKey && !openrouterApiKey && !groqApiKey) {
    alert('Ən azı bir AI açarı daxil edin (Gemini, OpenRouter və ya Groq).');
    return;
  }

  try {
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ geminiApiKey, openrouterApiKey, groqApiKey, openrouterModel, subscriptionWarningDays, aiVisionProvider })
    });
    const data = await res.json();
    if (data.success) {
      alert("AI açarları saxlanıldı! Şəkildən sual çıxarma üçün sistem işləyən provayderi avtomatik seçəcək.");
    }
  } catch (e) {
    alert("Xəta: " + e.message);
  }
}

// -------------------------------------------------------------
// MÜƏLLİM DƏSTƏK VƏ SUALLARI
// -------------------------------------------------------------
async function loadAdminTickets() {
  const container = document.getElementById('adminTicketsContainer');
  const badge = document.getElementById('openTicketsBadge');
  if (!container) return;

  try {
    const res = await fetch('/api/support/tickets');
    const data = await res.json();
    const tickets = data.tickets || [];
    const openCount = tickets.filter(t => t.status === 'open').length;

    if (badge) {
      badge.innerText = `${openCount} aktiv sual`;
      badge.className = openCount > 0 
        ? "text-xs font-bold px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200"
        : "text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200";
    }

    setAdminBadge('adminSupportBadge', adminNewCount('support', tickets.filter(t => t.status === 'open'), 'createdAt'));

    if (tickets.length === 0) {
      container.innerHTML = `<div class="p-6 text-center text-xs text-slate-400">Hələ ki müəllimlərdən heç bir sual və ya müraciət daxil olmayıb.</div>`;
      return;
    }

    container.innerHTML = tickets.map(t => {
      const isOpen = t.status === 'open';
      const lastReply = t.replies && t.replies.length > 0 ? t.replies.slice(-1)[0] : null;

      return `
        <div class="py-4 space-y-2">
          <div class="flex items-center justify-between">
            <div class="flex items-center space-x-2">
              <span class="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-xs">
                ${t.teacherName.charAt(0)}
              </span>
              <div>
                <h4 class="text-xs font-bold text-slate-900">${t.teacherName} — <span class="text-indigo-600">${t.subject}</span></h4>
                <span class="text-[10px] text-slate-400">${new Date(t.createdAt).toLocaleString('az-AZ')}</span>
              </div>
            </div>
            <span class="text-[10px] font-bold px-2.5 py-0.5 rounded-full ${isOpen ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}">
              ${isOpen ? '● Cavab Gözləyir' : '✓ Cavablandırıldı'}
            </span>
          </div>

          <p class="text-xs text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-100">${t.message}</p>

          ${lastReply ? `
            <div class="bg-indigo-50/70 p-3 rounded-xl border border-indigo-100 text-xs text-indigo-950 space-y-0.5">
              <span class="font-bold text-[10px] uppercase text-indigo-700">👑 Sizin Cavabınız:</span>
              <p class="text-indigo-900">${lastReply.text}</p>
            </div>
          ` : ''}

          <div class="flex items-center space-x-2 pt-1">
            <input type="text" id="replyInput_${t.id}" placeholder="Müəllimə cavabınızı yazın..." class="flex-1 text-xs px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500">
            <button onclick="replyAdminTicket('${t.id}')" class="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-sm transition">
              Cavabla
            </button>
          </div>
        </div>
      `;
    }).join('');
  } catch (e) {
    console.error("Admin tickets error:", e);
  }
}

async function replyAdminTicket(ticketId) {
  const input = document.getElementById(`replyInput_${ticketId}`);
  const replyText = input ? input.value.trim() : '';
  if (!replyText) {
    alert("Zəhmət olmasa cavab mətnini daxil edin!");
    return;
  }

  try {
    const res = await fetch(`/api/support/tickets/${ticketId}/reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ replyText })
    });
    const data = await res.json();
    if (data.success) {
      alert("✅ Cavabınız müəllimə çatdırıldı!");
      loadAdminTickets();
    }
  } catch (e) {
    alert("Xəta: " + e.message);
  }
}

// -------------------------------------------------------------
// REKLAM BANNERLƏRİ
// -------------------------------------------------------------
const AD_AUDIENCE_LABELS = { all: 'Hamı', parent: 'Valideynlər', teacher: 'Müəllimlər', student: 'Şagirdlər' };
const AD_PLACEMENT_LABELS = { all: 'Bütün səhifələr', search: 'Axtarış', profile: 'Müəllim elanı', teacher: 'Müəllim paneli', student: 'Şagird paneli' };

async function loadAdminAds() {
  const box = document.getElementById('adminAdsList');
  if (!box) return;

  try {
    const res = await fetch('/api/admin/ads');
    const data = await res.json();
    const ads = data.ads || [];

    if (ads.length === 0) {
      box.innerHTML = '<p class="text-slate-400">Hələ reklam yoxdur.</p>';
      return;
    }

    box.innerHTML = ads.map(ad => `
      <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl border ${ad.active !== false ? 'border-slate-200 bg-slate-50' : 'border-slate-200 bg-slate-100 opacity-60'}">
        <div class="min-w-0">
          <div class="font-bold text-slate-800 truncate">${ad.title}</div>
          <div class="text-[10px] text-slate-500">
            ${AD_AUDIENCE_LABELS[ad.audience] || ad.audience} · ${AD_PLACEMENT_LABELS[ad.placement] || ad.placement}
            ${ad.linkUrl ? ' · 🔗' : ''}
          </div>
        </div>
        <div class="flex items-center gap-1 flex-shrink-0">
          <button onclick="toggleAdminAd('${ad.id}')" class="px-2 py-1 rounded-lg text-[10px] font-bold border ${ad.active !== false ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}">
            ${ad.active !== false ? 'Aktiv' : 'Söndürülüb'}
          </button>
          <button onclick="deleteAdminAd('${ad.id}')" class="px-2 py-1 rounded-lg text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">Sil</button>
        </div>
      </div>
    `).join('');
  } catch (e) {
    box.innerHTML = `<p class="text-rose-600">Xəta: ${e.message}</p>`;
  }
}

async function saveAdminAd() {
  const title = document.getElementById('adTitle').value.trim();
  if (!title) {
    alert('Reklam başlığı daxil edin.');
    return;
  }

  const payload = {
    title,
    text: document.getElementById('adText').value.trim(),
    mediaUrl: document.getElementById('adMedia').value.trim(),
    linkUrl: document.getElementById('adLink').value.trim(),
    audience: document.getElementById('adAudience').value,
    placement: document.getElementById('adPlacement').value
  };

  try {
    const res = await fetch('/api/admin/ads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!data.success) {
      alert(data.message || 'Əlavə edilə bilmədi');
      return;
    }

    document.getElementById('adTitle').value = '';
    document.getElementById('adText').value = '';
    document.getElementById('adMedia').value = '';
    document.getElementById('adLink').value = '';

    loadAdminAds();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function toggleAdminAd(id) {
  try {
    await fetch(`/api/admin/ads/${id}/toggle`, { method: 'POST' });
    loadAdminAds();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function deleteAdminAd(id) {
  if (!confirm('Bu reklamı silmək istəyirsiniz?')) return;
  try {
    await fetch(`/api/admin/ads/${id}`, { method: 'DELETE' });
    loadAdminAds();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  if (document.getElementById('adminAdsList')) loadAdminAds();
});

// -------------------------------------------------------------
// MÜƏLLİMİ REDAKTƏ ET / SİL
// -------------------------------------------------------------
let editingTeacherId = null;

async function openEditTeacherModal(teacherId) {
  try {
    const res = await fetch('/api/teachers');
    const data = await res.json();
    const teacher = (data.teachers || []).find(t => t.id === teacherId);
    if (!teacher) return alert('Müəllim tapılmadı');

    editingTeacherId = teacher.id;
    document.getElementById('etName').value = teacher.name || '';
    document.getElementById('etSubject').value = teacher.subject || '';
    document.getElementById('etPhone').value = teacher.phone || '';
    document.getElementById('etUsername').value = teacher.username || '';
    document.getElementById('etPassword').value = teacher.password || '';
    document.getElementById('etPassword').dataset.old = teacher.password || '';
    document.getElementById('etFee').value = Number(teacher.subscriptionFee) || 0;

    const modal = document.getElementById('adminEditTeacherModal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

function closeEditTeacherModal() {
  const modal = document.getElementById('adminEditTeacherModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

async function saveEditTeacher() {
  if (!editingTeacherId) return;

  try {
    const res = await fetch(`/api/admin/teachers/${editingTeacherId}/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: document.getElementById('etName').value,
        subject: document.getElementById('etSubject').value,
        phone: document.getElementById('etPhone').value,
        username: document.getElementById('etUsername').value,
        password: changedPassword(),
        subscriptionFee: document.getElementById('etFee').value
      })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Yadda saxlanıla bilmədi');

    closeEditTeacherModal();
    loadAdminData();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function loadAdminPaymentRequests() {
  const box = document.getElementById('adminPaymentRequestsList');
  if (!box) return;

  try {
    const res = await fetch('/api/admin/payment-requests');
    const data = await res.json();
    const requests = (data.requests || []).filter(r => r.status === 'pending');
    setAdminBadge('adminPendingPaymentsBadge', adminNewCount('payments', requests, 'createdAt'));

    if (requests.length === 0) {
      box.innerHTML = '<p class="text-slate-400">Gözləyən sorğu yoxdur.</p>';
      return;
    }

    box.innerHTML = requests.map(r => `
      <div class="flex items-center justify-between gap-2 py-1 border-b border-slate-100 last:border-0">
        <div class="min-w-0">
          <div class="font-bold text-slate-700 truncate">${r.teacherName} — ${r.type === 'withdraw' ? 'Balans çıxarışı' : r.type === 'topup' ? 'Balans artırma' : r.type === 'debt' ? 'Borc ödənişi' : `${r.months} ay abunə`}</div>
          <div class="text-[10px] text-slate-400">${new Date(r.createdAt).toLocaleString('az-AZ')} · ödəniş: ${r.due} AZN</div>
        </div>
        <button onclick="confirmPaymentRequest('${r.id}', ${r.due})" class="px-2 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg font-bold">Təsdiqlə</button>
      </div>
    `).join('');
  } catch (e) {
    box.innerHTML = '<p class="text-rose-500">Yüklənmədi.</p>';
  }
}

async function confirmPaymentRequest(requestId, due) {
  const value = prompt('Alınan məbləğ (AZN):', due);
  if (value === null) return;

  try {
    const res = await fetch(`/api/admin/payment-requests/${requestId}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: Number(value) || 0 })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Alınmadı');

    loadAdminPaymentRequests();
    loadAdminNetwork();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

function filterAdminTeachers() {
  const q = (document.getElementById('teacherFilter')?.value || '').toLowerCase().trim();
  const status = document.getElementById('teacherStatusFilter')?.value || 'all';
  const sub = document.getElementById('teacherSubFilter')?.value || 'all';

  document.querySelectorAll('#teachersTableBody tr').forEach(tr => {
    const text = tr.innerText.toLowerCase();
    let show = !q || text.includes(q);

    if (show && status === 'active') show = text.includes('aktiv') && !text.includes('deaktiv');
    if (show && status === 'inactive') show = text.includes('deaktiv');

    if (show && sub !== 'all') {
      const billingState = tr.getAttribute('data-billing') || '';
      if (sub === 'trial') show = billingState === 'trial';
      else if (sub === 'paid') show = billingState === 'paid';
      else if (sub === 'debt') show = billingState === 'debt';
      else if (sub === 'credit') show = billingState === 'credit';
      else if (sub === 'prepaid') show = billingState === 'prepaid';
      else if (sub === 'expired') show = billingState === 'expired';
      else if (sub === 'no_students') show = billingState === 'no_students';
      else show = true;
    }

    tr.classList.toggle('hidden', !show);
  });
}

function filterAdminNetwork() {
  const q = (document.getElementById('networkFilter')?.value || '').toLowerCase().trim();
  const debt = document.getElementById('networkDebtFilter')?.value || 'all';
  const team = document.getElementById('networkTeamFilter')?.value || 'all';

  document.querySelectorAll('#adminNetworkList > div').forEach(row => {
    const text = row.innerText.toLowerCase();
    let show = !q || text.includes(q);

    if (show && debt === 'debt') show = text.includes('qalıq:') && !text.includes('qalıq: 0');
    if (show && debt === 'credit') show = text.includes('qalıq: 0') === false;

    if (show && team !== 'all') {
      const count = Number(row.getAttribute('data-team') || 0);
      if (team === 'team') show = count > 0;
      else if (team === 'solo') show = count === 0;
    }

    row.classList.toggle('hidden', !show);
  });
}

function networkModal(title, bodyHtml) {
  const old = document.getElementById('networkListModal');
  if (old) old.remove();

  const wrap = document.createElement('div');
  wrap.id = 'networkListModal';
  wrap.className = 'fixed inset-0 z-[999] bg-slate-900/40 flex items-center justify-center p-4';
  wrap.onclick = (e) => { if (e.target === wrap) wrap.remove(); };
  wrap.innerHTML = `
    <div class="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 p-4 max-h-[80vh] overflow-y-auto">
      <div class="flex items-center justify-between mb-2">
        <h3 class="text-sm font-bold text-slate-900">${title}</h3>
        <button onclick="document.getElementById('networkListModal')?.remove()" class="px-2 py-1 bg-slate-100 rounded-lg text-xs font-bold">Bağla</button>
      </div>
      <div class="space-y-1 text-xs text-slate-700">${bodyHtml || '<p class="text-slate-400">Boşdur.</p>'}</div>
    </div>`;
  document.body.appendChild(wrap);
}

function showNetworkTeam(teacherId) {
  const nodes = window.adminNetworkNodes || [];
  const byId = {};
  nodes.forEach(n => { byId[n.id] = n; });

  const rows = [];
  const walk = (id, level) => {
    nodes.filter(x => x.referredBy === id).forEach(x => {
      rows.push(`<button onclick="focusNetworkMember('${x.id}')" class="w-full text-left p-2 rounded-xl border border-slate-100 bg-slate-50 hover:bg-indigo-50" style="margin-left:${level * 14}px">
        <b>${x.name}</b> · ${x.subject || '—'} · ${x.commissionRate || 0}% · gəlir: ${x.accrued || 0} AZN
      </button>`);
      walk(x.id, level + 1);
    });
  };
  walk(teacherId, 0);

  const me = byId[teacherId];
  networkModal(`👥 ${me ? me.name : ''} — komandası (${rows.length} nəfər)`, rows.join(''));
}

function showNetworkUpline(teacherId) {
  const nodes = window.adminNetworkNodes || [];
  const byId = {};
  nodes.forEach(n => { byId[n.id] = n; });

  const rows = [];
  let current = byId[teacherId];
  const seen = new Set();

  while (current && current.referredBy && byId[current.referredBy] && !seen.has(current.referredBy)) {
    seen.add(current.referredBy);
    const up = byId[current.referredBy];
    rows.push(`<button onclick="focusNetworkMember('${up.id}')" class="w-full text-left p-2 rounded-xl border border-slate-100 bg-slate-50 hover:bg-indigo-50">
      ⬆ <b>${up.name}</b> · ${up.subject || '—'} · ${up.commissionRate || 0}%
    </button>`);
    current = up;
  }

  networkModal(`⬆ ${byId[teacherId] ? byId[teacherId].name : ''} — üstü`, rows.length ? rows.join('') : '<p class="text-slate-400">Üstü yoxdur (kök müəllimdir).</p>');
}

function focusNetworkMember(id) {
  const modal = document.getElementById('networkListModal');
  if (modal) modal.remove();

  const row = document.getElementById('netrow_' + id);
  if (!row) return;

  row.scrollIntoView({ behavior: 'smooth', block: 'center' });
  row.classList.add('ring-2', 'ring-indigo-400');
  setTimeout(() => row.classList.remove('ring-2', 'ring-indigo-400'), 2500);
}

async function saveDefaultCommissionRate() {  const value = Number(document.getElementById('defaultCommissionRate')?.value) || 0;

  try {
    const res = await fetch('/api/admin/commission-default', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rate: value })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Yadda saxlanılmadı');
    alert('Standart faiz yadda saxlanıldı: ' + data.rate + '%');
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function printNetworkMap(teacherId) {
  try {
    const res = await fetch('/api/admin/network');
    const data = await res.json();
    const nodes = data.teachers || [];
    const byId = {};
    nodes.forEach(n => { byId[n.id] = n; });

    const root = teacherId ? byId[teacherId] : null;
    const roots = root ? [root] : nodes.filter(n => !n.referredBy || !byId[n.referredBy]);
    const render = (node, level) => {
      const kids = nodes.filter(x => x.referredBy === node.id);
      const arrow = level > 0 ? '↳ ' : '';
      const pad = level * 24;
      return `<div style="margin-left:${pad}px;margin-top:6px;font-size:13px">
        ${arrow}<b>${node.name}</b> — ${node.commissionRate || 0}% · Komandası: ${kids.length} nəfər · Gəlir: ${node.accrued || 0} AZN
      </div>` + kids.map(k => render(k, level + 1)).join('');
    };

    const html = `<html><head><title>Komanda xəritəsi</title>
      <style>body{font-family:Arial;padding:24px;color:#0f172a}h1{font-size:18px}hr{margin:12px 0}.up{color:#64748b;font-size:12px;margin-left:0}</style>
      </head><body><h1>RepetitorAI — ${root ? root.name + ' komandasının xəritəsi' : 'Komanda xəritəsi'}</h1><div>${new Date().toLocaleString('az-AZ')}</div><hr>
      ${root ? (() => {
        const up = [];
        let cur = root;
        const seen = new Set();
        while (cur && cur.referredBy && byId[cur.referredBy] && !seen.has(cur.referredBy)) {
          seen.add(cur.referredBy);
          cur = byId[cur.referredBy];
          up.unshift(cur);
        }
        return up.length
          ? up.map((u, i) => `<div class="up" style="margin-left:${i * 20}px">⬆ ${u.name} — ${u.commissionRate || 0}%</div>`).join('') + '<div style="margin:6px 0;font-size:12px;color:#64748b">↓</div>'
          : '<div class="up">Kök müəllimdir (üstü yoxdur).</div>';
      })() : ''}
      ${roots.map(r => render(r, 0)).join('')}
      <script>window.print()<\/script></body></html>`;
    const w = window.open('', '_blank');
    if (!w) return alert('Pop-up bloklandı. İcazə verin.');
    w.document.write(html);
    w.document.close();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function loadAdminNetwork() {
  const box = document.getElementById('adminNetworkList');
  if (!box) return;

  try {
    const res = await fetch('/api/admin/network');
    const data = await res.json();
    const nodes = data.teachers || [];
    window.adminNetworkNodes = nodes;

    const defaultRateEl = document.getElementById('defaultCommissionRate');
    if (defaultRateEl) defaultRateEl.value = Number(data.defaultRate) || 0;
    const byId = {};
    nodes.forEach(n => { byId[n.id] = n; });

    const depthOf = (node) => {
      let d = 0;
      let parent = node.referredBy;
      const seen = new Set();
      while (parent && byId[parent] && !seen.has(parent)) {
        seen.add(parent);
        d++;
        parent = byId[parent].referredBy;
      }
      return d;
    };

    const sorted = nodes.slice().sort((a, b) => depthOf(a) - depthOf(b) || String(a.name).localeCompare(String(b.name), 'az'));

    const teamCount = (n) => {
      let count = 0;
      const walk = (id) => {
        nodes.filter(x => x.referredBy === id).forEach(x => { count++; walk(x.id); });
      };
      walk(n.id);
      return count;
    };

    box.innerHTML = sorted.map(n => {
      const team = teamCount(n);
      const parent = n.referredBy && byId[n.referredBy] ? byId[n.referredBy].name : '—';

      return `
      <div id="netrow_${n.id}" data-team="${team}" class="p-2 rounded-xl border border-slate-200 bg-slate-50" style="margin-left:${depthOf(n) * 18}px">
        <div class="flex items-center justify-between gap-2">
          <div class="min-w-0">
            <span class="font-bold text-slate-800">${n.referredBy ? '↳ ' : '👑 '}${n.name}</span>
            <span class="text-slate-400">· ${n.subject || '—'} · ${n.activeMonths} ay aktiv</span>
            <div class="flex flex-wrap items-center gap-1 mt-1 text-[10px] text-slate-500">
              <span class="px-2 py-0.5 bg-white border border-slate-200 rounded-full">@${n.username || '—'}</span>
              <span class="px-2 py-0.5 bg-white border border-slate-200 rounded-full">kod: ${n.referralCode || '—'}</span>
              <button onclick="showNetworkTeam('${n.id}')" class="px-2 py-0.5 bg-indigo-50 border border-indigo-200 text-indigo-700 rounded-full font-bold hover:bg-indigo-100">👥 Komandası: ${team} nəfər</button>
              <button onclick="showNetworkUpline('${n.id}')" class="px-2 py-0.5 bg-slate-100 border border-slate-200 rounded-full hover:bg-slate-200">⬆ Üstü: ${parent}</button>
            </div>
          </div>
          <div class="flex items-center gap-1">
            <input id="rate_${n.id}" type="number" min="0" max="90" value="${n.commissionRate}" class="w-14 px-2 py-1 rounded-lg border border-slate-200 text-center font-bold">
            <span class="text-slate-400">%</span>
            <button onclick="setCommissionRate('${n.id}')" class="px-2 py-1 bg-indigo-600 text-white rounded-lg font-bold">Saxla</button>
          </div>
        </div>
        <div class="flex items-center justify-between mt-1">
          <span class="flex flex-wrap items-center gap-1 text-[10px]">
            <span class="px-2 py-0.5 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-full font-bold">Komandadan: ${n.accrued} AZN</span>
            <span class="px-2 py-0.5 bg-white border border-slate-200 rounded-full">Ödənilib: ${n.paid} AZN</span>
            <span class="px-2 py-0.5 ${n.balance > 0 ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-white border-slate-200 text-slate-600'} border rounded-full font-bold">Qalıq: ${n.balance} AZN</span>
          </span>
          <span class="flex items-center gap-1">
            <button onclick="printNetworkMap('${n.id}')" title="Bu müəllimin xəritəsini çap et" class="px-2 py-1 bg-slate-700 hover:bg-slate-800 text-white rounded-lg font-bold">🖨</button>
            <button onclick="recordPayout('${n.id}')" class="px-2 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg font-bold">Nağd ödəniş</button>
          </span>
        </div>
      </div>`;
    }).join('');

    filterAdminNetwork();
  } catch (e) {
    box.innerHTML = '<p class="text-rose-500">Şəbəkə yüklənmədi.</p>';
  }
}

async function setCommissionRate(teacherId) {
  const input = document.getElementById('rate_' + teacherId);
  if (!input) return;

  try {
    const res = await fetch('/api/admin/commission', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ teacherId, rate: input.value })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Alınmadı');

    loadAdminNetwork();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function recordPayout(teacherId) {
  const value = prompt('Nağd ödənilən məbləğ (AZN):');
  if (value === null) return;

  const amount = Number(value);
  if (!(amount > 0)) return alert('Məbləği düzgün daxil edin.');

  const note = prompt('Qeyd (ixtiyari):') || '';

  try {
    const res = await fetch('/api/admin/payout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ teacherId, amount, note })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Alınmadı');

    loadAdminNetwork();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function cleanupDatabase(action) {
  const isGroups = action === 'empty_groups';
  const question = isGroups
    ? 'Şagirdi olmayan bütün qruplar silinsin?'
    : 'Nə qrupu, nə şagirdi olan müəllim hesabları silinsin?';

  if (!confirm(question)) return;

  try {
    const res = await fetch('/api/admin/cleanup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action })
    });
    const data = await res.json();
    const box = document.getElementById('cleanupResult');

    if (!data.success) {
      if (box) box.innerText = data.message || 'Alınmadı';
      return;
    }

    if (box) {
      const names = isGroups ? (data.groups || []) : (data.teachers || []);
      box.innerText = `${data.removed} ədəd silindi${names.length ? ': ' + names.join(', ') : ''}`;
    }

    loadAdminData();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function testAiKey() {
  const el = document.getElementById('aiTestResult');
  if (el) {
    el.className = 'text-[11px] text-slate-500';
    el.innerText = 'Açar yoxlanılır...';
  }

  const geminiApiKey = document.getElementById('adminGeminiApiKey').value.trim();
  const openrouterApiKey = document.getElementById('adminOpenrouterApiKey').value.trim();
  const groqApiKey = document.getElementById('adminGroqApiKey').value.trim();
  const openrouterModel = document.getElementById('adminOpenrouterModel')?.value.trim() || '';

  try {
    await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ geminiApiKey, openrouterApiKey, groqApiKey, openrouterModel })
    });

    const res = await fetch('/api/ai/test', { method: 'POST' });
    const data = await res.json();

    if (data.success) {
      if (el) {
        el.className = 'text-[11px] text-emerald-700 font-bold';
        el.innerText = `✅ Gemini işləyir (${data.model}): ${data.answer || 'OK'}`;
      }
    } else {
      if (el) {
        el.className = 'text-[11px] text-rose-600';
        el.innerText = `❌ Xəta${data.status ? ' ' + data.status : ''}: ${data.message || 'cavab yoxdur'}`;
      }
    }
  } catch (e) {
    if (el) {
      el.className = 'text-[11px] text-rose-600';
      el.innerText = '❌ ' + e.message;
    }
  }
}

async function saveAdminAccount() {
  const username = document.getElementById('adminAccountUsername')?.value.trim() || '';
  const currentPassword = document.getElementById('adminAccountCurrentPass')?.value || '';
  const password = document.getElementById('adminAccountNewPass')?.value || '';

  if (!currentPassword) return alert('Cari şifrəni daxil edin.');

  try {
    const res = await fetch('/api/admin/account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, currentPassword, password })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Yenilənmədi');

    alert('Admin hesabı yeniləndi. Yenidən daxil olun.');
    localStorage.removeItem('auth_token');
    sessionStorage.removeItem('repetitor_admin_auth');
    location.reload();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function loadSubAdmins() {
  const box = document.getElementById('subAdminsList');
  if (!box) return;

  try {
    const res = await fetch('/api/admin/subadmins');
    const data = await res.json();
    const list = data.subAdmins || [];

    if (list.length === 0) {
      box.innerHTML = '<p class="text-slate-400">Hələ köməkçi yoxdur.</p>';
      return;
    }

    const labels = { teachers: 'Müəllimlər', finance: 'Maliyyə', ads: 'Reklam', system: 'Backup', settings: 'Parametrlər' };

    box.innerHTML = list.map(s => `
      <div class="flex items-center justify-between gap-2 py-1 border-b border-slate-100 last:border-0">
        <div class="min-w-0">
          <span class="font-bold text-slate-700">${s.name}</span>
          <span class="text-slate-400">@${s.username}</span>
          <div class="text-[10px] text-slate-400">${(s.permissions || []).map(p => labels[p] || p).join(', ') || 'icazəsiz'}</div>
        </div>
        <button onclick="deleteSubAdmin('${s.id}')" class="px-2 py-1 text-rose-600 font-bold">✕</button>
      </div>
    `).join('');
  } catch (e) {
    box.innerHTML = '<p class="text-rose-500">Yüklənmədi.</p>';
  }
}

async function addSubAdmin() {
  const name = document.getElementById('subAdminName')?.value.trim() || '';
  const username = document.getElementById('subAdminUsername')?.value.trim() || '';
  const password = document.getElementById('subAdminPassword')?.value || '';

  const permissions = [];
  if (document.getElementById('subPermTeachers')?.checked) permissions.push('teachers');
  if (document.getElementById('subPermFinance')?.checked) permissions.push('finance');
  if (document.getElementById('subPermAds')?.checked) permissions.push('ads');
  if (document.getElementById('subPermSystem')?.checked) permissions.push('system');
  if (document.getElementById('subPermSettings')?.checked) permissions.push('settings');

  if (!name || !username || !password) return alert('Ad, nikneym və şifrə lazımdır.');

  try {
    const res = await fetch('/api/admin/subadmins', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, username, password, permissions })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Əlavə edilmədi');

    document.getElementById('subAdminName').value = '';
    document.getElementById('subAdminUsername').value = '';
    document.getElementById('subAdminPassword').value = '';
    loadSubAdmins();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function deleteSubAdmin(id) {
  if (!confirm('Bu köməkçini silmək istəyirsiniz?')) return;

  try {
    await fetch(`/api/admin/subadmins/${id}`, { method: 'DELETE' });
    loadSubAdmins();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function loadAdminBackups() {
  const box = document.getElementById('adminBackupsList');
  if (!box) return;

  try {
    const res = await fetch('/api/admin/backups');
    const data = await res.json();
    const list = data.backups || [];

    if (list.length === 0) {
      box.innerHTML = '<p class="text-slate-400">Hələ backup yoxdur.</p>';
      return;
    }

    box.innerHTML = list.slice(0, 15).map(b => `
      <div class="flex items-center justify-between py-1 border-b border-slate-100 last:border-0">
        <span class="font-mono text-[10px] truncate">${b.name}</span>
        <span class="text-slate-400 whitespace-nowrap ml-auto mr-3">${new Date(b.at).toLocaleString('az-AZ')} · ${b.sizeKb} KB</span>
        <button onclick="downloadBackup('${b.name}')" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[11px] font-bold">Endir</button>
      </div>
    `).join('');
  } catch (e) {
    box.innerHTML = '<p class="text-rose-500">Yüklənmədi.</p>';
  }
}

async function loadAdminReceivables() {
  const box = document.getElementById('adminReceivablesList');
  if (!box) return;

  try {
    const res = await fetch('/api/admin/receivables');
    const data = await res.json();
    const t = data.teachers || { toActivate: [], debtors: [] };
    const c = data.courses || { toActivate: [], debtors: [] };
    const tot = data.totals || {};
    const money = (v) => Number(v || 0).toFixed(2);

    const rows = (list, type) => list.length
      ? list.map(x => `<div class="flex items-center justify-between gap-2 py-1 border-b border-slate-100 last:border-0">
          <span>${type === 'course' ? '🏫' : '👨‍🏫'} ${x.name}${x.reason ? ' <span class="text-[10px] text-slate-400">(' + x.reason + ')</span>' : ''}</span>
          <b class="text-slate-800">${money(x.amount)} AZN</b>
        </div>`).join('')
      : '<p class="text-slate-400 py-1">Yoxdur.</p>';

    box.innerHTML = `
      <div class="p-3 rounded-2xl border border-amber-200 bg-amber-50/40 space-y-2">
        <div class="font-extrabold text-amber-900">⏳ Aktiv olmağı gözləyənlər</div>
        <div class="text-lg font-extrabold text-amber-800">${money((Number(tot.teachersToActivate) || 0) + (Number(tot.coursesToActivate) || 0))} AZN</div>
        <div class="text-[11px] text-amber-700">Müəllimlər: ${money(tot.teachersToActivate)} AZN · Kurslar: ${money(tot.coursesToActivate)} AZN</div>
        <div class="pt-1"><div class="text-[10px] font-bold text-slate-500 mb-1">Müəllimlər</div>${rows(t.toActivate, 'teacher')}</div>
        <div><div class="text-[10px] font-bold text-slate-500 mb-1">Kurslar</div>${rows(c.toActivate, 'course')}</div>
      </div>
      <div class="p-3 rounded-2xl border border-rose-200 bg-rose-50/40 space-y-2">
        <div class="font-extrabold text-rose-900">🔴 Aktiv olub borclu olanlar</div>
        <div class="text-lg font-extrabold text-rose-800">${money((Number(tot.teachersDebtors) || 0) + (Number(tot.coursesDebtors) || 0))} AZN</div>
        <div class="text-[11px] text-rose-700">Müəllimlər: ${money(tot.teachersDebtors)} AZN · Kurslar: ${money(tot.coursesDebtors)} AZN</div>
        <div class="pt-1"><div class="text-[10px] font-bold text-slate-500 mb-1">Müəllimlər</div>${rows(t.debtors, 'teacher')}</div>
        <div><div class="text-[10px] font-bold text-slate-500 mb-1">Kurslar</div>${rows(c.debtors, 'course')}</div>
      </div>`;
  } catch (e) {
    box.innerHTML = '<p class="text-rose-500">Yüklənmədi.</p>';
  }
}

async function loadAdminCourses() {
  const box = document.getElementById('adminCoursesList');
  if (!box) return;

  try {
    const res = await fetch('/api/admin/courses');
    const data = await res.json();
    const list = data.courses || [];

    box.innerHTML = list.length ? list.map(c => `
      <div class="p-3 rounded-2xl border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div class="font-bold text-slate-800">🏫 ${c.name} <span class="text-[10px] text-slate-400">@${c.username}</span></div>
          <div class="text-[10px] text-slate-500">Haqq: ${c.perTeacherFee} AZN/müəllim × ${c.teacherCount} = <b>${c.monthlyTotal} AZN/ay</b> · Sınaq: ${c.trialExpiresAt ? new Date(c.trialExpiresAt).toLocaleDateString('az-AZ') : '—'} · Ödənilib: ${c.subscriptionPaidUntil ? new Date(c.subscriptionPaidUntil).toLocaleDateString('az-AZ') : '—'} · Qalıb: ${c.daysLeft !== null ? c.daysLeft + ' gün' : '—'}</div>
        </div>
        <div class="flex items-center gap-1.5">
          <span class="px-2 py-1 rounded-full text-[10px] font-bold ${c.activeNow ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}">${c.activeNow ? 'Aktiv' : 'Ödənilməyib'}</span>
          <button onclick="payCourseAdmin('${c.id}')" class="px-2 py-1 bg-emerald-600 text-white rounded-lg text-[10px] font-bold">Ödəniş qeyd et</button>
          <button onclick="editCourseAdmin('${c.id}', ${c.subscriptionFee})" class="px-2 py-1 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-[10px] font-bold">Haqqı dəyiş</button>
        </div>
      </div>`).join('') : '<p class="text-slate-400 text-center py-4">Hələ kurs yoxdur.</p>';
  } catch (e) {
    box.innerHTML = '<p class="text-rose-500">Kurslar yüklənmədi.</p>';
  }
}

async function createCourseAdmin() {
  const payload = {
    name: document.getElementById('newCourseName')?.value || '',
    username: document.getElementById('newCourseUsername')?.value || '',
    password: document.getElementById('newCoursePassword')?.value || '',
    subscriptionFee: Number(document.getElementById('newCourseFee')?.value) || 0,
    trialDays: Number(document.getElementById('newCourseTrial')?.value) || 0
  };

  try {
    const res = await fetch('/api/admin/courses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Kurs yaradılmadı');

    alert('Kurs yaradıldı. Giriş: /kurs');
    document.getElementById('newCourseName').value = '';
    document.getElementById('newCourseUsername').value = '';
    document.getElementById('newCoursePassword').value = '';
    loadAdminCourses();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function payCourseAdmin(courseId) {
  const months = Number(prompt('Neçə ay üçün ödəniş qeyd olunsun? (1-12)', '1'));
  if (!(months > 0)) return;

  try {
    const res = await fetch(`/api/admin/courses/${courseId}/pay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ months })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Alınmadı');

    alert(`Ödəniş qeyd olundu: ${data.amount} AZN`);
    loadAdminCourses();
    loadAdminFinance();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function editCourseAdmin(courseId, currentFee) {
  const value = prompt('Müəllim başına aylıq abunə haqqı (AZN):', String(currentFee || 0));
  if (value === null) return;
  const fee = Number(value);
  if (!(fee >= 0)) return alert('Məbləğ düzgün deyil');

  try {
    const res = await fetch(`/api/admin/courses/${courseId}/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscriptionFee: fee })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Yenilənmədi');
    loadAdminCourses();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function loadBusinessCard() {
  try {
    const res = await fetch('/api/admin/business-card');
    const data = await res.json();
    if (!data.success) return;

    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
    set('bcHolder', data.card.holder);
    set('bcBank', data.card.bank);
    set('bcNumber', data.card.number);
    set('bcExpiry', data.card.expiry);
    set('bcNote', data.card.note);

    const box = document.getElementById('bcTotals');
    if (box) {
      const money = (v) => Number(v || 0).toFixed(2);
      const card = (label, value, cls) => `
        <div class="p-3 rounded-2xl border ${cls}">
          <div class="text-[10px] font-bold opacity-70">${label}</div>
          <div class="text-sm font-extrabold">${money(value)} AZN</div>
        </div>`;
      box.innerHTML =
        card('Daxil olan', data.totals.inflow, 'bg-emerald-50 border-emerald-200 text-emerald-800') +
        card('Xərc', data.totals.expenses, 'bg-rose-50 border-rose-200 text-rose-800') +
        card('Kart balansı', data.totals.balance, 'bg-indigo-50 border-indigo-200 text-indigo-800') +
        card('Top-up', data.totals.topups, 'bg-sky-50 border-sky-200 text-sky-800') +
        card('Sizin şəxsi pulunuz', data.totals.personal, 'bg-amber-50 border-amber-200 text-amber-800') +
        card('Müəllim hesablarında', data.totals.teacherFunds, 'bg-violet-50 border-violet-200 text-violet-800');
    }
  } catch (e) {
    console.warn('Virtual kart yüklənmədi:', e.message);
  }
}

async function saveBusinessCard() {
  const payload = {
    holder: document.getElementById('bcHolder')?.value || '',
    bank: document.getElementById('bcBank')?.value || '',
    number: document.getElementById('bcNumber')?.value || '',
    expiry: document.getElementById('bcExpiry')?.value || '',
    note: document.getElementById('bcNote')?.value || '',
    currency: 'AZN'
  };

  try {
    const res = await fetch('/api/admin/business-card', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Yadda saxlanılmadı');
    alert('Virtual kart məlumatları yadda saxlanıldı.');
    loadBusinessCard();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function loadAdminFinance() {
  const fromEl = document.getElementById('finFrom');
  const toEl = document.getElementById('finTo');
  const now = new Date();
  const defFrom = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);

  if (fromEl && !fromEl.value) fromEl.value = defFrom;
  if (toEl && !toEl.value) toEl.value = now.toISOString().slice(0, 10);

  const params = new URLSearchParams();
  if (fromEl && fromEl.value) params.set('from', fromEl.value);
  if (toEl && toEl.value) params.set('to', toEl.value);

  try {
    const res = await fetch(`/api/admin/finance?${params.toString()}`);
    const data = await res.json();
    if (!data.success) return;

    const totals = document.getElementById('finTotals');    if (totals) {
      const card = (label, value, color) => `
        <div class="p-3 rounded-2xl border ${color}">
          <div class="text-[10px] font-bold opacity-70">${label}</div>
          <div class="text-sm font-extrabold">${Number(value).toFixed(2)} AZN</div>
        </div>`;
      totals.innerHTML =
        card('Gəlir', data.totals.income, 'bg-emerald-50 border-emerald-200 text-emerald-800') +
        card('Xərc', data.totals.expenses, 'bg-rose-50 border-rose-200 text-rose-800') +
        card('Müəllim ödənişi', data.totals.payouts, 'bg-amber-50 border-amber-200 text-amber-800') +
        card('Xalis', data.totals.net, 'bg-indigo-50 border-indigo-200 text-indigo-800');
    }

    const incomeBox = document.getElementById('finIncome');
    if (incomeBox) {
      incomeBox.innerHTML = data.income.length
        ? data.income.slice(0, 40).map(x => `<div class="flex justify-between gap-2 border-b border-slate-100 py-1">
            <span class="truncate">${x.date} · ${x.teacherName} · ${x.type}</span>
            <b class="text-emerald-700 whitespace-nowrap">+${Number(x.amount).toFixed(2)}</b>
          </div>`).join('')
        : 'Gəlir yoxdur.';
    }

    const expBox = document.getElementById('finExpenses');
    if (expBox) {
      expBox.innerHTML = data.expenses.length
        ? data.expenses.slice(0, 40).map(x => `<div class="flex justify-between items-center gap-2 border-b border-slate-100 py-1">
            <span class="truncate">${x.date} · ${x.category}${x.note ? ' · ' + x.note : ''}</span>
            <span class="flex items-center gap-1 flex-shrink-0">
              <b class="text-rose-700 whitespace-nowrap">-${Number(x.amount).toFixed(2)}</b>
              ${x.virtual ? '' : `<button onclick="editPlatformExpense('${x.id}')" title="Redaktə" class="px-1 text-slate-500 hover:text-indigo-600">✏️</button>
              <button onclick="deletePlatformExpense('${x.id}')" title="Sil" class="px-1 text-slate-500 hover:text-rose-600">🗑</button>`}
            </span>
          </div>`).join('')
        : 'Xərc yoxdur.';
    }
  } catch (e) {
    console.warn('Mühasibat yüklənmədi:', e.message);
  }
}

async function addPlatformExpense() {
  const amount = Number(document.getElementById('finExpAmount')?.value) || 0;
  const category = document.getElementById('finExpCategory')?.value || 'Digər';
  const note = document.getElementById('finExpNote')?.value || '';
  const date = document.getElementById('finExpDate')?.value || '';

  if (amount <= 0) return alert('Məbləğ daxil edin.');

  try {
    const res = await fetch('/api/admin/platform-expenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount, category, note, date })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Xərc əlavə edilmədi');

    document.getElementById('finExpAmount').value = '';
    document.getElementById('finExpNote').value = '';
    loadAdminFinance();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function resetFinanceWithCode() {
  const code = prompt('Maliyyə dövriyyəsini sıfırlamaq üçün kod (8989):');
  if (code === null) return;
  if (String(code).trim() !== '8989') return alert('Kod yanlışdır.');

  if (!confirm('Bütün ödənişlər, balanslar, komissiyalar, xərclər və abunə tarixləri silinəcək. Davam edilsin?')) return;

  try {
    const res = await fetch('/api/admin/clear-payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Sıfırlanmadı');

    alert('Maliyyə dövriyyəsi sıfırlandı.');
    loadAdminData();
    loadAdminFinance();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function quickAddExpense() {
  const amount = Number(prompt('Xərc məbləği (AZN):'));
  if (!(amount > 0)) return alert('Məbləğ düzgün deyil.');

  const category = prompt('Kateqoriya (məs: Server, Reklam, Müəllim ödənişi):', 'Digər') || 'Digər';
  const note = prompt('Qeyd (ixtiyari):') || '';

  try {
    const res = await fetch('/api/admin/platform-expenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount, category, note, date: new Date().toISOString().slice(0, 10) })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Xərc əlavə edilmədi');
    loadAdminFinance();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function editPlatformExpense(id) {
  const amount = Number(prompt('Yeni məbləğ (AZN):'));
  if (!(amount > 0)) return;
  const note = prompt('Yeni qeyd (boş buraxsan dəyişməz):');

  const body = { amount };
  if (note !== null) body.note = note;

  try {
    const res = await fetch(`/api/admin/platform-expenses/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Redaktə alınmadı');
    loadAdminFinance();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function deletePlatformExpense(id) {
  if (!confirm('Bu xərci silmək istəyirsiniz?')) return;

  try {
    const res = await fetch(`/api/admin/platform-expenses/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Silinmədi');
    loadAdminFinance();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function downloadBackup(name) {
  if (!confirm('Bu faylda bütün parollar və açarlar var. Onu heç kimə göndərməyin, yalnız öz kompüterinizdə saxlayın. Endirilsin?')) return;
  try {
    const res = await fetch(`/api/admin/backups/${encodeURIComponent(name)}`);
    if (!res.ok) return alert('Nüsxə endirilmədi.');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await res.blob());
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function createBackupNow() {
  try {
    const res = await fetch('/api/admin/backup', { method: 'POST' });
    const data = await res.json();
    if (!data.success) return alert('Backup alınmadı');

    loadAdminBackups();
    alert('Backup alındı: ' + data.name);
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function saveJitsiSettings() {
  const payload = {
    jitsiDomain: document.getElementById('adminJitsiDomain')?.value || '',
    jitsiAppId: document.getElementById('adminJitsiAppId')?.value || '',
    jitsiKid: document.getElementById('adminJitsiKid')?.value || '',
    jitsiPrivateKey: document.getElementById('adminJitsiPrivateKey')?.value || '',
    jitsiJwtSecret: document.getElementById('adminJitsiJwtSecret')?.value || ''
  };

  try {
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Yadda saxlanıla bilmədi');

    alert('Jitsi parametrləri yadda saxlanıldı.');
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function saveEpointSettings() {
  const payload = {
    epointEnabled: !!document.getElementById('adminEpointEnabled')?.checked,
    epointPublicKey: document.getElementById('adminEpointPublicKey')?.value || '',
    epointPrivateKey: document.getElementById('adminEpointPrivateKey')?.value || '',
    epointApiUrl: document.getElementById('adminEpointApiUrl')?.value || '',
    epointCallbackSecret: document.getElementById('adminEpointCallbackSecret')?.value || '',
    epointCurrency: document.getElementById('adminEpointCurrency')?.value || 'AZN'
  };

  try {
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Yadda saxlanıla bilmədi');

    alert('Epoint parametrləri yadda saxlanıldı.');
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function deleteTeacher(teacherId, teacherName) {
  if (!confirm(`"${teacherName}" müəllimini silmək istəyirsiniz?\n\nOnun bütün qrupları, şagirdləri, tapşırıqları və ödəniş qeydləri də silinəcək.`)) return;

  try {
    const res = await fetch(`/api/admin/teachers/${teacherId}`, { method: 'DELETE' });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Silinə bilmədi');

    loadAdminData();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function loadAdminTransactions() {
  const box = document.getElementById('adminTransactionsList');
  if (!box) return;

  try {
    const res = await fetch('/api/admin/transactions');
    const data = await res.json();
    const list = data.transactions || [];

    if (list.length === 0) {
      box.innerHTML = '<p class="text-slate-400">Hələ ödəniş yoxdur.</p>';
      return;
    }

    box.innerHTML = list.slice(0, 30).map(t => `
      <div class="flex items-center justify-between gap-2 py-1 border-b border-slate-100 last:border-0">
        <div class="min-w-0">
          <div class="font-bold text-slate-700 truncate">${t.teacherName || t.teacherId} — ${t.months} ay</div>
          <div class="text-[10px] text-slate-400">${new Date(t.createdAt).toLocaleString('az-AZ')}</div>
        </div>
        <div class="text-right">
          <div class="font-bold text-slate-800">${t.amount} AZN</div>
          <div class="${t.status === 'paid' ? 'text-emerald-600' : t.status === 'failed' ? 'text-rose-600' : 'text-amber-600'} font-bold">${t.status}</div>
        </div>
      </div>
    `).join('');
  } catch (e) {
    box.innerHTML = '<p class="text-rose-500">Yüklənmədi.</p>';
  }
}

// Parol dəyişməyibsə göndərilmir, köhnə parol olduğu kimi qalır
function changedPassword() {
  const el = document.getElementById('etPassword');
  return el.value === el.dataset.old ? undefined : el.value;
}
