let course = null;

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
  renderCourseSubscription();
  loadCourseTeachers();
  loadCourseStudents();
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
        <div class="text-[11px] text-slate-500 mt-1">Aylıq haqq: <b>${course.subscriptionFee || 0} AZN</b> · Sınaq: ${trial} · Ödənilib: ${until}${course.daysLeft !== null ? ' · Qalıb: ' + course.daysLeft + ' gün' : ''}</div>
      </div>
      <div class="text-[11px] text-slate-400">Abunə ödənişi platforma admini tərəfindən qeyd olunur.</div>
    </div>`;
}

async function loadCourseTeachers() {
  const box = document.getElementById('ctList');
  if (!box) return;

  try {
    const res = await fetch(`/api/course/${encodeURIComponent(courseId())}/teachers`);
    const data = await res.json();
    const list = data.teachers || [];

    box.innerHTML = list.length ? list.map(t => `
      <div class="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
        <div>
          <div class="font-bold text-slate-800">${esc(t.name)} <span class="text-[10px] text-slate-400">@${esc(t.username)}</span></div>
          <div class="text-[10px] text-slate-500">${esc(t.subject || '')} · ${t.payType === 'salary' ? 'Maaş: ' + t.payValue + ' AZN' : 'Faiz: ' + t.payValue + '%'}</div>
        </div>
        <button onclick="removeCourseTeacher('${t.teacherId}')" class="px-2 py-1 bg-rose-50 text-rose-600 rounded-lg text-[10px] font-bold">Çıxar</button>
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
    loadCourseTeachers();
  } catch (e) {
    msg.innerText = 'Xəta: ' + e.message;
    msg.classList.remove('hidden');
  }
}

async function removeCourseTeacher(teacherId) {
  if (!confirm('Müəllim kursdan çıxarılsın?')) return;
  await courseFetch(`/api/course/${encodeURIComponent(courseId())}/teachers/${encodeURIComponent(teacherId)}/remove`, { method: 'POST', body: '{}' });
  loadCourseTeachers();
}

async function loadCourseStudents() {
  const box = document.getElementById('csList');
  if (!box) return;

  try {
    const res = await fetch(`/api/course/${encodeURIComponent(courseId())}/students`);
    const data = await res.json();
    const list = data.students || [];

    box.innerHTML = list.length ? list.map(s => `
      <div class="p-2.5 rounded-xl border border-slate-200 bg-slate-50 space-y-1">
        <div class="flex items-center justify-between gap-2">
          <div>
            <div class="font-bold text-slate-800">${esc(s.name)}</div>
            <div class="text-[10px] text-slate-500">${esc(s.groupName || '')} · ${esc(s.teacherName || '')}</div>
          </div>
          <div class="text-right">
            <div class="text-[10px] font-bold ${(s.paymentStatus && s.paymentStatus.debtAmount > 0) ? 'text-rose-600' : 'text-emerald-600'}">${esc(s.paymentStatus ? s.paymentStatus.statusLabel : '—')}</div>
            <button onclick="recordCoursePayment('${s.id}')" class="mt-1 px-2 py-1 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-[10px] font-bold">Ödəniş qeyd et</button>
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
