let course = null;

function getStaff() {
  try {
    const raw = localStorage.getItem('course_staff');
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}

function isStaff() {
  return !!getStaff();
}

function can(perm) {
  const staff = getStaff();
  if (!staff) return true;
  return Array.isArray(staff.permissions) && staff.permissions.includes(perm);
}

function applyStaffPermissions() {
  const staff = getStaff();
  if (!staff) return;

  const hide = (id, show) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', !show);
  };

  hide('teachersCard', can('teachers_manage'));
  hide('studentsCard', can('students_view') || can('payments_view'));
  hide('financeCard', can('finance_view'));
  hide('staffCard', can('staff_manage'));

  const payBtn = document.getElementById('paySubBtn');
  if (payBtn) payBtn.classList.add('hidden');
}

function courseId() {
  return course ? course.id : '';
}

function courseFetch(url, options) {
  const token = localStorage.getItem('course_token') || '';
  const headers = Object.assign({ 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, (options && options.headers) || {});
  return fetch(url, Object.assign({}, options || {}, { headers }));
}

function logoutCourse() {
  localStorage.removeItem('course_token');
  localStorage.removeItem('course_data');
  localStorage.removeItem('course_staff');
  location.href = '/course-login';
}

function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function initCourse() {
  const saved = localStorage.getItem('course_data');
  if (!saved || !localStorage.getItem('course_token')) {
    location.href = '/course-login';
    return;
  }

  course = JSON.parse(saved);
  const id = courseId();

  try {
    const res = await courseFetch(`/api/course/${encodeURIComponent(id)}`);
    const data = await res.json();
    if (!data.success) { logoutCourse(); return; }
    course = data.course;
    localStorage.setItem('course_data', JSON.stringify(course));
  } catch (e) { /* keç */ }

  document.getElementById('courseHeaderName').innerText = course.name;
  const staffLinkEl = document.getElementById('staffLoginLink');
  if (staffLinkEl) staffLinkEl.innerText = staffLoginLink();
  renderCourseSubscription();
  applyStaffPermissions();
  if (can('teachers_manage')) loadCourseTeachers();
  if (can('students_view') || can('payments_view')) loadCourseStudents();
  if (can('finance_view')) loadCourseFinance();
  if (can('staff_manage')) loadCourseStaff();
}

async function loadCourseFinance() {
  try {
    const [finRes, expRes, teachRes] = await Promise.all([
      courseFetch(`/api/course/${encodeURIComponent(courseId())}/finance`),
      courseFetch(`/api/course/${encodeURIComponent(courseId())}/expenses`),
      courseFetch(`/api/course/${encodeURIComponent(courseId())}/teachers`)
    ]);
    const fin = await finRes.json();
    const exp = await expRes.json();
    const teachersData = await teachRes.json();

    const f = fin.finance || {};
    const money = (v) => Number(v || 0).toFixed(2);

    const totals = document.getElementById('cfTotals');
    if (totals) {
      totals.innerHTML = `
        <div class="p-3 rounded-xl bg-emerald-50 border border-emerald-200"><div class="text-[10px] font-bold text-emerald-700">Gəlir</div><div class="text-lg font-extrabold text-emerald-800">${money(f.income)} AZN</div></div>
        <div class="p-3 rounded-xl bg-rose-50 border border-rose-200"><div class="text-[10px] font-bold text-rose-700">Xərc</div><div class="text-lg font-extrabold text-rose-800">${money(f.totalExpenses)} AZN</div></div>
        <div class="p-3 rounded-xl bg-amber-50 border border-amber-200"><div class="text-[10px] font-bold text-amber-700">Müəllim ödənişləri</div><div class="text-lg font-extrabold text-amber-800">${money(f.totalPayouts)} AZN</div></div>
        <div class="p-3 rounded-xl bg-indigo-50 border border-indigo-200"><div class="text-[10px] font-bold text-indigo-700">Xalis</div><div class="text-lg font-extrabold text-indigo-800">${money(f.net)} AZN</div></div>`;
    }

    const expBox = document.getElementById('cfExpenses');
    if (expBox) {
      const list = exp.expenses || [];
      expBox.innerHTML = list.length ? list.map(e => `
        <div class="p-2 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
          <span class="truncate">${esc(e.date)} · ${esc(e.category)}${e.note ? ' · ' + esc(e.note) : ''}</span>
          <span class="flex items-center gap-2 flex-shrink-0">
            <b class="text-rose-700">-${money(e.amount)}</b>
            <button onclick="deleteCourseExpense('${e.id}')" class="text-rose-500 font-bold">×</button>
          </span>
        </div>`).join('') : 'Xərc yoxdur.';
    }

    const courseTeachers = teachersData.teachers || [];
    const byTeacher = {};
    (f.byTeacher || []).forEach(t => { byTeacher[t.teacherId] = t; });

    const monthKey = new Date().toISOString().slice(0, 7);
    const paidThisMonth = {};
    (f.payouts || []).forEach(p => {
      if (String(p.createdAt || '').slice(0, 7) === monthKey) {
        paidThisMonth[p.teacherId] = (Number(paidThisMonth[p.teacherId]) || 0) + (Number(p.amount) || 0);
      }
    });

    const tBox = document.getElementById('cfTeachers');
    if (tBox) {
      tBox.innerHTML = courseTeachers.map(t => {
        const info = byTeacher[t.teacherId] || { income: 0, paid: 0 };
        const suggested = t.payType === 'salary'
          ? Math.max(0, (Number(t.payValue) || 0) - (Number(paidThisMonth[t.teacherId]) || 0))
          : Math.max(0, Math.round((Number(info.income) || 0) * (Number(t.payValue) || 0)) / 100 - (Number(info.paid) || 0));
        const done = suggested <= 0.009;

        return `
          <div class="p-2 rounded-lg border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="font-bold text-slate-800">${esc(t.name)}</div>
              <div class="text-[10px] text-slate-500">${t.payType === 'salary' ? 'Maaş: ' + t.payValue + ' AZN' : 'Faiz: ' + t.payValue + '%'} · Gəlir: ${money(info.income)} AZN · Ödənilib: ${money(info.paid)} AZN</div>
            </div>
            ${done
              ? `<span class="px-2 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg text-[10px] font-bold">✅ Ödənilib</span>`
              : `<button onclick="payCourseTeacher('${t.teacherId}', ${suggested}, '${esc(t.name)}')" class="px-2 py-1 bg-indigo-600 text-white rounded-lg text-[10px] font-bold">Ödəniş et (${money(suggested)})</button>`}
          </div>`;
      }).join('') || 'Müəllim yoxdur.';
    }

    const payoutBox = document.getElementById('cfPayouts');
    if (payoutBox) {
      const payouts = f.payouts || [];
      payoutBox.innerHTML = payouts.length ? payouts.map(p => `
        <div class="p-2 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
          <span class="truncate">${new Date(p.createdAt).toLocaleDateString('az-AZ')} · ${esc(p.teacherName)}${p.note ? ' · ' + esc(p.note) : ''}</span>
          <span class="flex items-center gap-2 flex-shrink-0">
            <b class="text-amber-700">${money(p.amount)} AZN</b>
            <button onclick="deleteCoursePayout('${p.id}')" title="Səhvən yazılıbsa ləğv et" class="text-rose-500 font-bold">×</button>
          </span>
        </div>`).join('') : 'Ödəniş yoxdur.';
    }
  } catch (e) { /* sus */ }
}

async function addCourseExpense() {
  const amount = Number(document.getElementById('cfExpAmount')?.value);
  if (!(amount > 0)) return alert('Məbləğ düzgün deyil');

  try {
    const res = await courseFetch(`/api/course/${encodeURIComponent(courseId())}/expenses`, {
      method: 'POST',
      body: JSON.stringify({
        amount,
        category: document.getElementById('cfExpCategory')?.value || 'Digər',
        note: document.getElementById('cfExpNote')?.value || ''
      })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Alınmadı');

    document.getElementById('cfExpAmount').value = '';
    document.getElementById('cfExpNote').value = '';
    loadCourseFinance();
  } catch (e) { alert('Xəta: ' + e.message); }
}

async function deleteCourseExpense(id) {
  if (!confirm('Xərc silinsin?')) return;
  await courseFetch(`/api/course/${encodeURIComponent(courseId())}/expenses/${encodeURIComponent(id)}`, { method: 'DELETE' });
  loadCourseFinance();
}

async function payCourseTeacher(teacherId, suggested, teacherName) {
  const value = prompt(`${teacherName || 'Müəllim'}: ödəniləcək məbləğ (AZN):`, Number(suggested || 0).toFixed(2));
  if (value === null) return;
  const amount = Number(value);
  if (!(amount > 0)) return alert('Məbləğ düzgün deyil');
  if (!confirm(`${teacherName || 'Müəllim'} müəllimə ${amount.toFixed(2)} AZN ödənilsin?\n\nDüzgündürsə OK, səhvdirsə Cancel.`)) return;

  try {
    const res = await courseFetch(`/api/course/${encodeURIComponent(courseId())}/payouts`, {
      method: 'POST',
      body: JSON.stringify({ teacherId, amount, note: 'Kurs ödənişi' })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Alınmadı');

    alert('Ödəniş qeyd olundu.');
    loadCourseFinance();
  } catch (e) { alert('Xəta: ' + e.message); }
}

function renderCourseSubscription() {
  const box = document.getElementById('courseSubCard');
  if (!box) return;

  const until = course.subscriptionPaidUntil ? new Date(course.subscriptionPaidUntil).toLocaleDateString('az-AZ') : '—';
  const trial = course.trialExpiresAt ? new Date(course.trialExpiresAt).toLocaleDateString('az-AZ') : '—';
  const active = course.activeNow;

  box.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div>
        <div class="text-[11px] font-bold text-slate-500 uppercase">Kurs abunəliyi</div>
        <div class="text-xl font-extrabold ${active ? 'text-emerald-700' : 'text-rose-700'}">${active ? 'Aktiv' : 'Bitib / ödənilməyib'}</div>
        <div class="text-sm text-slate-700 mt-1">Aylıq: <b>${course.perTeacherFee || 0} AZN / müəllim × ${course.teacherCount || 0} müəllim = ${course.monthlyTotal || 0} AZN</b></div>
        <div class="text-sm text-slate-500 mt-0.5">Sınaq: ${trial} · Ödənilib: ${until}${course.daysLeft !== null ? ' · Qalıb: ' + course.daysLeft + ' gün' : ''}</div>
      </div>
      <div class="flex flex-col items-end gap-2">
        <button id="paySubBtn" onclick="payCourseOnline()" class="px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-xl text-sm font-extrabold">💳 Abunəni ödə</button>
        <div class="text-[11px] text-slate-400">və ya admin təsdiqi ilə</div>
      </div>
    </div>`;
}

async function payCourseOnline() {
  const months = Number(prompt('Neçə ay üçün ödəniş? (1-12)', '1'));
  if (!(months > 0)) return;

  try {
    const res = await courseFetch(`/api/course/${encodeURIComponent(courseId())}/pay-online`, {
      method: 'POST',
      body: JSON.stringify({ months })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Ödəniş başladılmadı');

    if (data.payUrl) {
      location.href = data.payUrl;
      return;
    }
    alert('Ödəniş linki alınmadı.');
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function refreshCourseInfo() {
  try {
    const res = await courseFetch(`/api/course/${encodeURIComponent(courseId())}`);
    const data = await res.json();
    if (data.success) {
      course = data.course;
      localStorage.setItem('course_data', JSON.stringify(course));
      renderCourseSubscription();
    }
  } catch (e) { /* sus */ }
}

const STAFF_PERMS = [
  { k: 'students_view', l: 'Şagirdləri gör' },
  { k: 'payments_view', l: 'Ödənişləri gör' },
  { k: 'payments_record', l: 'Ödəniş qeyd et' },
  { k: 'finance_view', l: 'Mühasibatı gör' },
  { k: 'expenses_manage', l: 'Xərc idarə et' },
  { k: 'teachers_manage', l: 'Müəllimləri idarə et' },
  { k: 'staff_manage', l: 'İşçiləri idarə et' }
];

function staffPermLabels(perms) {
  return (perms || []).map(p => (STAFF_PERMS.find(x => x.k === p) || {}).l || p).join(', ') || '—';
}

async function loadCourseStaff() {
  const box = document.getElementById('staffList');
  if (!box) return;

  try {
    const res = await courseFetch(`/api/course/${encodeURIComponent(courseId())}/staff`);
    const data = await res.json();
    const list = data.staff || [];

    box.innerHTML = list.length ? list.map(s => `
      <div class="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div class="font-bold text-slate-800 text-sm">${esc(s.name)} <span class="text-xs text-slate-400">@${esc(s.username)}</span></div>
          <div class="text-xs text-slate-500">İcazələr: ${esc(staffPermLabels(s.permissions))}</div>
        </div>
        <div class="flex items-center gap-1.5">
          <button onclick="copyStaffLink()" class="px-2 py-1 bg-slate-100 rounded-lg text-[10px] font-bold">🔗 Link</button>
          <button onclick="openStaffPermModal('${s.id}', '${esc(s.name)}', '${esc(s.username)}')" class="px-2 py-1 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-[10px] font-bold">✏️ İcazələr</button>
          <button onclick="removeCourseStaff('${s.id}')" class="px-2 py-1 bg-rose-50 text-rose-600 rounded-lg text-[10px] font-bold">Sil</button>
        </div>
      </div>`).join('') : '<p class="text-slate-400 text-center py-3">Hələ işçi yoxdur.</p>';
  } catch (e) {
    box.innerHTML = '<p class="text-rose-500">İşçilər yüklənmədi.</p>';
  }
}

async function addCourseStaff() {
  const msg = document.getElementById('staffMsg');
  msg.classList.add('hidden');

  const permissions = Array.from(document.querySelectorAll('.staffPerm:checked')).map(cb => cb.value);

  try {
    const res = await courseFetch(`/api/course/${encodeURIComponent(courseId())}/staff`, {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('staffName').value,
        username: document.getElementById('staffUsername').value,
        password: document.getElementById('staffPassword').value,
        permissions
      })
    });
    const data = await res.json();
    if (!data.success) {
      msg.innerText = data.message || 'Yaradılmadı';
      msg.classList.remove('hidden');
      return;
    }

    document.getElementById('staffName').value = '';
    document.getElementById('staffUsername').value = '';
    document.getElementById('staffPassword').value = '';
    alert('İşçi yaradıldı. Giriş linki: ' + staffLoginLink());
    loadCourseStaff();
  } catch (e) {
    msg.innerText = 'Xəta: ' + e.message;
    msg.classList.remove('hidden');
  }
}

function staffLoginLink() {
  return location.origin + '/kurs';
}

function copyStaffLink() {
  const url = staffLoginLink();
  if (navigator.clipboard) {
    navigator.clipboard.writeText(url).then(() => alert('Link kopyalandı: ' + url)).catch(() => alert(url));
  } else {
    alert(url);
  }
}

async function removeCourseStaff(staffId) {
  if (!confirm('İşçi silinsin?')) return;
  await courseFetch(`/api/course/${encodeURIComponent(courseId())}/staff/${encodeURIComponent(staffId)}/remove`, { method: 'POST', body: '{}' });
  loadCourseStaff();
}

async function openStaffPermModal(staffId, name, username) {
  let staff = null;
  try {
    const res = await courseFetch(`/api/course/${encodeURIComponent(courseId())}/staff`);
    const data = await res.json();
    staff = (data.staff || []).find(x => x.id === staffId);
  } catch (e) { /* sus */ }
  if (!staff) return alert('İşçi tapılmadı');

  const old = document.getElementById('staffPermModal');
  if (old) old.remove();

  const wrap = document.createElement('div');
  wrap.id = 'staffPermModal';
  wrap.className = 'fixed inset-0 z-[999] bg-slate-900/50 flex items-center justify-center p-4';
  wrap.onclick = (e) => { if (e.target === wrap) wrap.remove(); };
  wrap.innerHTML = `
    <div class="bg-white w-full max-w-sm rounded-2xl p-4 space-y-3 shadow-2xl border border-slate-200">
      <div class="text-sm font-extrabold text-slate-900">✏️ ${esc(name)} <span class="text-xs text-slate-400">@${esc(username)}</span></div>
      <div class="space-y-1.5 text-xs">
        ${STAFF_PERMS.map(p => `<label class="flex items-center gap-2"><input type="checkbox" class="editStaffPerm" value="${p.k}" ${(staff.permissions || []).includes(p.k) ? 'checked' : ''}> ${p.l}</label>`).join('')}
      </div>
      <div class="space-y-1">
        <label class="text-[11px] font-bold text-slate-600">Yeni şifrə (dəyişmək istəsəniz)</label>
        <input id="editStaffPassword" placeholder="Boş buraxsanız dəyişməz" class="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-mono">
      </div>
      <div class="flex gap-2">
        <button onclick="saveStaffPerms('${staffId}')" class="flex-1 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold">Yadda saxla</button>
        <button onclick="document.getElementById('staffPermModal')?.remove()" class="px-3 py-2 bg-slate-100 rounded-xl text-xs font-bold">Bağla</button>
      </div>
    </div>`;
  document.body.appendChild(wrap);
}

async function saveStaffPerms(staffId) {
  const permissions = Array.from(document.querySelectorAll('.editStaffPerm:checked')).map(cb => cb.value);
  const password = document.getElementById('editStaffPassword')?.value || '';

  try {
    const res = await courseFetch(`/api/course/${encodeURIComponent(courseId())}/staff/${encodeURIComponent(staffId)}/update`, {
      method: 'POST',
      body: JSON.stringify({ permissions, password })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Yadda saxlanmadı');
    document.getElementById('staffPermModal')?.remove();
    loadCourseStaff();
  } catch (e) { alert('Xəta: ' + e.message); }
}

async function deleteCoursePayout(payoutId) {
  if (!confirm('Bu ödəniş qeydini ləğv edilsin? Müəllimin malıyyəsindən də silinəcək.')) return;

  try {
    const res = await courseFetch(`/api/course/${encodeURIComponent(courseId())}/payouts/${encodeURIComponent(payoutId)}`, { method: 'DELETE' });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Silinmədi');
    loadCourseFinance();
  } catch (e) { alert('Xəta: ' + e.message); }
}

async function loadCourseTeachers() {
  const box = document.getElementById('ctList');
  if (!box) return;

  try {
    const res = await courseFetch(`/api/course/${encodeURIComponent(courseId())}/teachers`);
    const data = await res.json();
    const list = data.teachers || [];

    box.innerHTML = list.length ? list.map(t => `
      <div class="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
        <div>
          <div class="font-bold text-slate-800">${esc(t.name)} <span class="text-[10px] text-slate-400">@${esc(t.username)}</span></div>
          <div class="text-[10px] text-slate-500">${esc(t.subject || '')} · ${t.payType === 'salary' ? 'Maaş: ' + t.payValue + ' AZN' : 'Faiz: ' + t.payValue + '%'}</div>
        </div>
        <div class="flex items-center gap-1.5">
          <button onclick="editCourseTeacher('${t.teacherId}', '${t.username}', '${t.payType}', ${Number(t.payValue) || 0})" class="px-2 py-1 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-[10px] font-bold">✏️ Redaktə</button>
          <button onclick="removeCourseTeacher('${t.teacherId}')" class="px-2 py-1 bg-rose-50 text-rose-600 rounded-lg text-[10px] font-bold">Çıxar</button>
        </div>
      </div>`).join('') : '<p class="text-slate-400 text-center py-4">Hələ müəllim yoxdur.</p>';
  } catch (e) {
    box.innerHTML = '<p class="text-rose-500">Yüklənmədi.</p>';
  }
}

async function addCourseTeacher() {
  const msg = document.getElementById('ctMsg');
  msg.classList.add('hidden');

  const username = document.getElementById('ctUsername').value.trim();
  const payType = document.getElementById('ctPayType').value;
  const payValue = document.getElementById('ctPayValue').value;

  if (!username) return alert('Nikneym yazın.');

  try {
    const res = await courseFetch(`/api/course/${encodeURIComponent(courseId())}/teachers`, {
      method: 'POST',
      body: JSON.stringify({ username, payType, payValue })
    });
    const data = await res.json();
    if (!data.success) {
      msg.innerText = data.message || 'Əlavə olunmadı';
      msg.classList.remove('hidden');
      return;
    }

    document.getElementById('ctUsername').value = '';
    document.getElementById('ctPayValue').value = '';
    await refreshCourseInfo();
    loadCourseTeachers();
  } catch (e) {
    msg.innerText = 'Xəta: ' + e.message;
    msg.classList.remove('hidden');
  }
}

async function editCourseTeacher(teacherId, username, payType, payValue) {
  const type = prompt('Ödəniş növü: faiz üçün "percent", maaş üçün "salary" yazın:', payType === 'salary' ? 'salary' : 'percent');
  if (type === null) return;
  const value = prompt('Dəyər (faiz % və ya maaş AZN):', String(payValue || 0));
  if (value === null) return;

  try {
    const res = await courseFetch(`/api/course/${encodeURIComponent(courseId())}/teachers`, {
      method: 'POST',
      body: JSON.stringify({
        username,
        payType: type === 'salary' ? 'salary' : 'percent',
        payValue: Number(value) || 0
      })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Yenilənmədi');
    loadCourseTeachers();
  } catch (e) { alert('Xəta: ' + e.message); }
}

async function removeCourseTeacher(teacherId) {
  if (!confirm('Müəllim kursdan çıxarılsın?')) return;
  await courseFetch(`/api/course/${encodeURIComponent(courseId())}/teachers/${encodeURIComponent(teacherId)}/remove`, { method: 'POST', body: '{}' });
  await refreshCourseInfo();
  loadCourseTeachers();
}

async function loadCourseStudents() {
  const box = document.getElementById('csList');
  if (!box) return;

  try {
    const res = await courseFetch(`/api/course/${encodeURIComponent(courseId())}/students`);
    const data = await res.json();
    const list = data.students || [];

    box.innerHTML = list.length ? list.map(s => `
      <div class="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div class="font-bold text-slate-800 text-sm">${esc(s.name)}</div>
            <div class="text-xs text-slate-500">${esc(s.groupName || '')} · ${esc(s.teacherName || '')}</div>
          </div>
          <div class="text-right">
            <div class="text-sm font-extrabold ${(s.paymentStatus && s.paymentStatus.debtAmount > 0) ? 'text-rose-600' : 'text-emerald-600'}">${esc(s.paymentStatus ? s.paymentStatus.statusLabel : '—')}</div>
            ${s.paymentStatus ? `<div class="text-xs text-slate-600 font-semibold">📅 Bu ay: ${s.paymentStatus.monthHeldLessons || 0}/${s.paymentStatus.monthTotalLessons || s.paymentStatus.remainingLessons || 0} bitib · Qalan: ${s.paymentStatus.remainingLessons || 0} dərs · Ödənilib: ${Number(s.paymentStatus.totalAmountPaid || 0).toFixed(2)} AZN</div>` : ''}
            ${can('payments_record') ? `<button onclick="recordCoursePayment('${s.id}')" class="mt-1 px-3 py-1.5 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-bold">Ödəniş qeyd et</button>` : ''}
          </div>
        </div>
      </div>`).join('') : '<p class="text-slate-400 text-center py-4">Kurs qrupunda şagird yoxdur.</p>';
  } catch (e) {
    box.innerHTML = '<p class="text-rose-500">Yüklənmədi.</p>';
  }
}

async function recordCoursePayment(studentId) {
  const amount = Number(prompt('Ödəniş məbləği (AZN):'));
  if (!(amount > 0)) return;

  try {
    const res = await courseFetch(`/api/course/${encodeURIComponent(courseId())}/payment`, {
      method: 'POST',
      body: JSON.stringify({ studentId, amount, note: 'Kurs ödənişi' })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Qeyd olunmadı');

    alert('Ödəniş qeyd olundu.');
    loadCourseStudents();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

document.addEventListener('DOMContentLoaded', initCourse);
