let activeTeacher = null;
let currentGroups = [];
let currentStudents = [];
let teacherAssignments = [];
let teacherResults = [];
let detectedPhotoQuestions = [];
let rightPanelQuestions = [];
let editingQuestionId = null;
let currentExtractedImage = null;
let currentChatTarget = { type: 'group', id: null, name: '' };

function getAuthTokenRole() {
  try {
    const token = localStorage.getItem('auth_token');
    if (!token) return null;

    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '=')));
    return payload.role || null;
  } catch (e) {
    return null;
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  if (window.lucide) lucide.createIcons();

  // Başqa paneldə giriş olsa da, müəllim tokenini qoruyub saxla
  const teacherToken = localStorage.getItem('teacher_token');
  if (teacherToken) localStorage.setItem('auth_token', teacherToken);

  const saved = sessionStorage.getItem('repetitor_teacher');
  const tokenRole = getAuthTokenRole();
  const savedToken = tokenRole === 'teacher' || tokenRole === 'admin' ? localStorage.getItem('auth_token') : null;

  if (saved && savedToken) {
    try {
      activeTeacher = JSON.parse(saved);
      showTeacherWorkspace();
    } catch (e) {
      sessionStorage.removeItem('repetitor_teacher');
    }
  }

  setupImageUploadEvents();
});

// -------------------------------------------------------------
// 1. MÜƏLLİM GİRİŞİ VƏ ÇIXIŞI
// -------------------------------------------------------------
async function handleTeacherLogin(e) {
  e.preventDefault();
  const username = document.getElementById('teacherLoginUser').value.trim();
  const password = document.getElementById('teacherLoginPass').value.trim();

  try {
    const res = await fetch('/api/teachers/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });

    const data = await res.json();
    if (data.success && data.teacher) {
      activeTeacher = data.teacher;
      sessionStorage.setItem('repetitor_teacher', JSON.stringify(activeTeacher));
      if (data.token) {
        localStorage.setItem('auth_token', data.token);
        localStorage.setItem('teacher_token', data.token);
      }
      showTeacherWorkspace();
    } else {
      alert(data.message || "Giriş məlumatları yanlışdır!");
    }
  } catch (err) {
    alert("Xəta baş verdi: " + err.message);
  }
}

function showTeacherWorkspace() {
  document.getElementById('teacherLoginScreen').classList.add('hidden');
  window.__activeTeacherId = activeTeacher.id;
  document.getElementById('teacherWorkspace').classList.remove('hidden');
  document.getElementById('teacherProfileBar').classList.remove('hidden');
  document.getElementById('teacherTabsNav').classList.remove('hidden');

  const nameEl = document.getElementById('currentTeacherNameBadge');
  nameEl.innerText = `${activeTeacher.name} müəllim (Kabinətiniz)`;
  nameEl.classList.remove('hidden');
  document.getElementById('aiSubject').value = activeTeacher.subject;

  loadTeacherData();

  // Abunə müddəti bitibsə, dərhal xəbərdarlıq banneri göstər
  setTimeout(() => {
    if (typeof window.checkTeacherSubscription === 'function') {
      window.checkTeacherSubscription();
    }
  }, 600);
}

function teacherLogout() {
  sessionStorage.removeItem('repetitor_teacher');
  localStorage.removeItem('auth_token');
  localStorage.removeItem('teacher_token');
  window.location.reload();
}

// -------------------------------------------------------------
// 2. TAB İDARƏETMƏSİ
// -------------------------------------------------------------
function switchTab(tabId) {
  document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
  document.getElementById(tabId).classList.remove('hidden');

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.remove('bg-indigo-600', 'text-white', 'shadow-sm', 'shadow-indigo-200');
    btn.classList.add('text-slate-600', 'hover:bg-slate-200/60');
  });

  const activeBtn = document.getElementById('btn-' + tabId);
  if (activeBtn) {
    activeBtn.classList.remove('text-slate-600', 'hover:bg-slate-200/60');
    activeBtn.classList.add('bg-indigo-600', 'text-white', 'shadow-sm', 'shadow-indigo-200');
  }

  if (tabId === 'tab-reports') {
    generateReportPreview();
  } else if (tabId === 'tab-results') {
    loadResults();
  } else if (tabId === 'tab-classroom' || tabId === 'tab-chat') {
    initClassroomTab();
  } else if (tabId === 'tab-library') {
    loadLibrary();
  }
}

async function loadTeacherData() {
  await Promise.all([loadGroups(), loadStudents(), loadResults()]);
  loadTeacherNotifs();
  loadTeacherCoursesSelect();
}

async function loadTeacherCoursesSelect() {
  if (!activeTeacher) return;

  try {
    const res = await fetch(`/api/teacher/courses?teacherId=${activeTeacher.id}`);
    const data = await res.json();
    const list = data.courses || [];
    const wrap = document.getElementById('newGroupCourseWrap');
    const sel = document.getElementById('modalGroupCourse');
    if (!wrap || !sel) return;

    if (!list.length) {
      wrap.classList.add('hidden');
      return;
    }

    sel.innerHTML = '<option value="">Şəxsi (kurs yoxdur)</option>' +
      list.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
    wrap.classList.remove('hidden');
  } catch (e) { /* sus */ }
}

// -------------------------------------------------------------
// KİTAB VƏ TAPŞIRIQ RƏFİ
// -------------------------------------------------------------
let libraryItems = [];
let editingAssignmentId = null;

async function loadLibrary() {
  if (!activeTeacher) return;
  const box = document.getElementById('libraryList');
  if (box) box.innerText = 'Yüklənir...';

  try {
    const [asgRes, libRes] = await Promise.all([
      fetch(`/api/assignments?teacherId=${activeTeacher.id}`),
      fetch(`/api/library?teacherId=${activeTeacher.id}`)
    ]);
    const data = await asgRes.json();
    if (data.success) teacherAssignments = data.assignments || [];

    const libData = await libRes.json();
    if (libData.success) libraryItems = libData.items || [];

    renderLibraryHome();
  } catch (e) {
    if (box) box.innerHTML = '<p class="text-rose-500">Kitabxana yüklənmədi.</p>';
  }
}

function renderLibraryHome() {
  const box = document.getElementById('libraryHome');
  if (!box) return;

  const books = (libraryItems || []).filter(x => x.type === 'pdf' || x.type === 'image').length;
  const asgs = (teacherAssignments || []).length;

  box.innerHTML = `
    <div class="shelf-card books border border-amber-300">
      <div class="shelf-doors"><div class="shelf-door left"></div><div class="shelf-door right"></div></div>
      <button onclick="openBookShelf()" class="absolute inset-0 z-[4] flex flex-col items-center justify-center gap-1">
        <span class="px-4 py-2 rounded-full bg-black/50 text-white text-sm font-extrabold border border-white/40">📚 Kitab rəfi</span>
        <span class="text-[11px] text-white/95 bg-black/35 px-2.5 py-1 rounded-full">${books} material · axtar</span>
      </button>
    </div>
    <div class="shelf-card assign border border-slate-300">
      <div class="shelf-doors"><div class="shelf-door left"></div><div class="shelf-door right"></div></div>
      <button onclick="openAssignmentShelf()" class="absolute inset-0 z-[4] flex flex-col items-center justify-center gap-1">
        <span class="px-4 py-2 rounded-full bg-black/50 text-white text-sm font-extrabold border border-white/40">📝 Tapşırıq rəfi</span>
        <span class="text-[11px] text-white/95 bg-black/35 px-2.5 py-1 rounded-full">${asgs} tapşırıq · axtar</span>
      </button>
    </div>`;
}

async function ensureJsPdf() {
  if (window.jspdf && window.jspdf.jsPDF) return true;

  await new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
    s.onload = resolve;
    s.onerror = resolve;
    document.head.appendChild(s);
  });

  return !!(window.jspdf && window.jspdf.jsPDF);
}

async function createBookFromPhotos() {
  if (!(await ensureJsPdf())) return alert('PDF yaradıcı yüklənmədi. İnterneti yoxlayın.');

  const input = document.getElementById('libraryFiles');
  const files = input ? Array.from(input.files || []).filter(f => f.type.startsWith('image/')) : [];
  if (!files.length) return alert('Şəkilləri seçin (PDF və ya şəkil sahəsindən).');

  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210, pageH = 297;

  for (let i = 0; i < files.length; i++) {
    const dataUrl = await fileToDataUrl(files[i]);
    const img = await loadImage(dataUrl);
    const ratio = Math.min((pageW - 20) / img.width, (pageH - 20) / img.height);
    const w = img.width * ratio;
    const h = img.height * ratio;

    if (i > 0) pdf.addPage();
    pdf.addImage(dataUrl, 'JPEG', (pageW - w) / 2, (pageH - h) / 2, w, h);
  }

  const blob = pdf.output('blob');
  const file = new File([blob], `sekil-kitab-${Date.now()}.pdf`, { type: 'application/pdf' });
  await uploadGeneratedBook(file, document.getElementById('librarySubject')?.value || 'Ümumi');
}

async function createTextPdfBook() {
  if (!(await ensureJsPdf())) return alert('PDF yaradıcı yüklənmədi. İnterneti yoxlayın.');

  const input = document.getElementById('libraryFiles');
  const files = input ? Array.from(input.files || []).filter(f => f.type.startsWith('image/')) : [];
  if (!files.length) return alert('Şəkilləri seçin (AI onları oxuyacaq).');

  const subject = document.getElementById('librarySubject')?.value || 'Ümumi';
  const statusEl = document.getElementById('bookCreateStatus');
  const setStatus = (txt) => { if (statusEl) { statusEl.classList.remove('hidden'); statusEl.innerText = txt; } };

  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  try {
    let countdownTimer = null;

    for (let i = 0; i < files.length; i++) {
      let secondsLeft = 12;
      if (countdownTimer) clearInterval(countdownTimer);
      setStatus(`🤖 AI oxuyur... ${i + 1}/${files.length} · təxmini ${secondsLeft} san`);
      countdownTimer = setInterval(() => {
        secondsLeft = Math.max(0, secondsLeft - 1);
        if (statusEl) statusEl.innerText = `🤖 AI oxuyur... ${i + 1}/${files.length} · təxmini ${secondsLeft} san`;
      }, 1000);

      const dataUrl = await fileToDataUrl(files[i]);

      let text = '';
      try {
        const fd = new FormData();
        fd.append('bookImage', files[i]);
        fd.append('subject', subject);
        const res = await fetch('/api/ai/extract-passages', { method: 'POST', body: fd });
        const data = await res.json();
        text = (data.passages || []).map(p => p.text).join('\n\n').slice(0, 3000);
      } catch (e) { /* mətn yoxdur */ }

      clearInterval(countdownTimer);
      setStatus(`📄 Səhifə hazırlanır... ${i + 1}/${files.length}`);
      const pageImage = await renderBookPageImage(dataUrl, text);
      if (i > 0) pdf.addPage();
      pdf.addImage(pageImage, 'JPEG', 0, 0, 210, 297);
    }

    if (countdownTimer) clearInterval(countdownTimer);
    setStatus('📄 PDF yaradılır...');
    const blob = pdf.output('blob');
    const file = new File([blob], `metn-kitab-${Date.now()}.pdf`, { type: 'application/pdf' });
    await uploadGeneratedBook(file, subject);
  } finally {
    if (statusEl) statusEl.classList.add('hidden');
  }
}

function renderBookPageImage(imgDataUrl, text) {
  return new Promise(async (resolve) => {
    const W = 1240, H = 1754;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    const img = await loadImage(imgDataUrl);
    const maxImgH = text ? 700 : 1600;
    const ratio = Math.min((W - 80) / img.width, maxImgH / img.height);
    const iw = img.width * ratio;
    const ih = img.height * ratio;
    ctx.drawImage(img, (W - iw) / 2, 40, iw, ih);

    if (text) {
      ctx.fillStyle = '#111827';
      ctx.font = '28px Arial, sans-serif';
      const maxWidth = W - 100;
      const words = String(text).split(/\s+/);
      let line = '';
      let y = 40 + ih + 50;

      for (const word of words) {
        const test = line ? line + ' ' + word : word;
        if (ctx.measureText(test).width > maxWidth) {
          ctx.fillText(line, 50, y);
          y += 38;
          line = word;
          if (y > H - 50) break;
        } else {
          line = test;
        }
      }
      if (line && y <= H - 50) ctx.fillText(line, 50, y);
    }

    resolve(canvas.toDataURL('image/jpeg', 0.9));
  });
}

function fileToDataUrl(file) {
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function uploadGeneratedBook(file, subject) {
  const fd = new FormData();
  fd.append('teacherId', activeTeacher.id);
  fd.append('subject', subject);
  fd.append('title', file.name);
  fd.append('files', file);

  try {
    const res = await fetch('/api/library/upload', { method: 'POST', body: fd });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Kitab yüklənmədi');

    alert('✅ Kitab rəfə əlavə olundu.');
    closeShelf();
    await loadLibrary();
    openBookShelf();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function uploadLibraryFiles() {
  if (!activeTeacher) return alert('Müəllim tapılmadı');
  const input = document.getElementById('libraryFiles');
  const files = input ? Array.from(input.files || []) : [];
  if (!files.length) return alert('PDF və ya şəkil seçin.');

  const subject = document.getElementById('librarySubject')?.value.trim() || 'Ümumi';
  const fd = new FormData();
  fd.append('teacherId', activeTeacher.id);
  fd.append('subject', subject);
  files.forEach(f => fd.append('files', f));

  try {
    const res = await fetch('/api/library/upload', { method: 'POST', body: fd });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Yüklənmədi');

    if (input) input.value = '';
    alert(`${data.items.length} material rəfə əlavə olundu.`);
    await loadLibrary();
    closeShelf();
    openBookShelf();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

let libraryShelves = [];

function renderLibraryShelves() {
  const box = document.getElementById('libraryShelves');
  if (!box) return;

  if (!libraryItems.length) {
    box.innerHTML = '<p class="text-slate-400 text-center py-4">Hələ material yoxdur.</p>';
    return;
  }

  const grouped = {};
  libraryItems.forEach(item => {
    const key = item.subject || 'Ümumi';
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(item);
  });

  libraryShelves = Object.entries(grouped);
  const colors = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#84cc16'];

  box.innerHTML = libraryShelves.map(([subject, items], idx) => {
    const spines = items.slice(0, 12).map((item, i) => `
      <div class="book-spine h-8" style="background:${colors[(i + idx) % colors.length]}" title="${escAttrLibrary(item.title)}"></div>`).join('');

    const books = items.map(item => `
      <div class="rounded-2xl border border-amber-200 bg-white overflow-hidden shadow-sm flex flex-col">
        <div class="book-cover h-24 flex items-center justify-center text-white text-3xl">${item.type === 'pdf' ? '📕' : '🖼️'}</div>
        <div class="p-2 space-y-1 flex-1 flex flex-col justify-between">
          <div>
            <div class="text-[11px] font-bold text-slate-800 line-clamp-2">${escAttrLibrary(item.title)}</div>
            <div class="text-[9px] text-slate-400 uppercase">${item.type}</div>
          </div>
          <div class="flex flex-wrap gap-1 pt-1">
            ${item.type === 'pdf' ? `<button onclick="createAssignmentFromPdf('${item.id}')" class="flex-1 px-2 py-1 bg-indigo-600 text-white rounded-lg text-[10px] font-bold">📄 Səhifədən</button>` : ''}
            <a href="${item.url}" target="_blank" class="px-2 py-1 bg-slate-100 rounded-lg text-[10px] font-bold">Aç</a>
            <button onclick="deleteLibraryItem('${item.id}')" class="px-2 py-1 bg-rose-50 text-rose-600 rounded-lg text-[10px] font-bold">×</button>
          </div>
        </div>
      </div>`).join('');

    return `
      <div class="space-y-1">
        <div class="text-[11px] font-extrabold text-amber-900 px-1">📚 ${escAttrLibrary(subject)} <span class="text-[10px] font-semibold text-amber-700">(${items.length})</span></div>
        <div id="shelf_${idx}" class="shelf-card border border-amber-300">
          <div class="shelf-doors">
            <div class="shelf-door left"></div>
            <div class="shelf-door right"></div>
          </div>
          <button onclick="toggleShelf(${idx})" class="absolute inset-0 z-[4] flex items-center justify-center">
            <span class="px-3 py-1.5 rounded-full bg-black/45 text-white text-[11px] font-bold border border-white/30">Kitab rəfini açmaq üçün bas</span>
          </button>
          <div class="shelf-inside"></div>
        </div>
      </div>`;
  }).join('');
}

function toggleShelf(idx) {
  const el = document.getElementById('shelf_' + idx);
  if (!el) return;

  if (!el.classList.contains('open')) {
    el.classList.add('open');
    setTimeout(() => openShelfModal(idx), 650);
  } else {
    openShelfModal(idx);
  }
}

async function editLibraryItem(id) {
  const item = (libraryItems || []).find(x => x.id === id);
  if (!item) return;

  const title = prompt('Kitabın adı:', item.title || '');
  if (title === null) return;
  if (!String(title).trim()) return alert('Ad boş ola bilməz.');

  const subject = prompt('Fənn / rəf:', item.subject || 'Ümumi');
  if (subject === null) return;

  try {
    const res = await fetch(`/api/library/${id}/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, subject })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Yenilənmədi');

    closeShelf();
    await loadLibrary();
    openBookShelf();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function sendLibraryToGroup(libraryId) {
  const groupSel = document.getElementById('sendGroup_' + libraryId);
  const pagesEl = document.getElementById('sendPages_' + libraryId);
  const groupId = groupSel ? groupSel.value : '';
  if (!groupId) return alert('Qrup seçin.');

  try {
    const res = await fetch('/api/library/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teacherId: activeTeacher.id,
        groupId,
        libraryId,
        pages: pagesEl ? pagesEl.value : ''
      })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Göndərilmədi');

    alert('✅ Kitab qrupa göndərildi.');
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function uploadBookCover(id, input) {
  const file = input && input.files ? input.files[0] : null;
  if (!file) return;

  const fd = new FormData();
  fd.append('cover', file);

  try {
    const res = await fetch(`/api/library/${id}/cover`, { method: 'POST', body: fd });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Üz qabığı yüklənmədi');

    alert('Üz qabığı yeniləndi.');
    closeShelf();
    loadLibrary();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function hydrateBookCovers() {
  const nodes = document.querySelectorAll('[data-cover-url]');

  for (const el of nodes) {
    if (el.dataset.done) continue;
    el.dataset.done = '1';

    const coverImg = el.dataset.coverImg;
    const fileUrl = el.dataset.coverUrl;

    if (coverImg) {
      el.style.backgroundImage = `url('${coverImg}')`;
      continue;
    }

    if (!fileUrl) continue;

    if (!/\.pdf($|\?)/i.test(fileUrl)) {
      el.style.backgroundImage = `url('${fileUrl}')`;
      continue;
    }

    if (!window.pdfjsLib) continue;

    try {
      const pdf = await pdfjsLib.getDocument(fileUrl).promise;
      const page = await pdf.getPage(1);
      const viewport = page.getViewport({ scale: 1 });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      el.style.backgroundImage = `url('${canvas.toDataURL('image/jpeg', 0.8)}')`;
    } catch (e) { /* cover yoxdur */ }
  }
}

function closeShelf() {
  const modal = document.getElementById('shelfModal');
  if (modal) modal.remove();

  document.querySelectorAll('.shelf-card.open').forEach(el => el.classList.remove('open'));
}

function openBookShelf() {
  const old = document.getElementById('shelfModal');
  if (old) old.remove();

  const wrap = document.createElement('div');
  wrap.id = 'shelfModal';
  wrap.className = 'fixed inset-0 z-[999] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4';
  wrap.onclick = (e) => { if (e.target === wrap) wrap.remove(); };
  wrap.innerHTML = `
    <div class="bg-white w-full max-w-4xl rounded-3xl shadow-2xl border border-amber-200 max-h-[88vh] overflow-y-auto">
      <div class="sticky top-0 bg-amber-50 border-b border-amber-200 p-4 rounded-t-3xl space-y-2">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-extrabold text-amber-950">📚 Kitab rəfi</h3>
          <button onclick="closeShelf()" class="px-3 py-1.5 bg-white border border-amber-200 rounded-xl text-xs font-bold">🚪 Rəfi bağla</button>
        </div>
        <div class="flex flex-wrap gap-2">
          <input id="bookSearchInput" oninput="bookSearchBooks()" placeholder="🔍 Kitab adı..." class="flex-1 min-w-[160px] px-3 py-2 rounded-xl border border-amber-200 text-xs">
          <select id="bookSearchMode" onchange="bookSearchBooks()" class="px-2 py-2 rounded-xl border border-amber-200 text-xs font-bold">
            <option value="title">Kitab adında</option>
            <option value="inside">Kitabın içində</option>
          </select>
          <button onclick="bookSearchBooks()" class="px-3 py-2 bg-amber-600 text-white rounded-xl text-xs font-bold">Axtar</button>
        </div>

        <div class="bg-white/80 border border-amber-200 rounded-2xl p-2.5 space-y-2">
          <div class="flex flex-wrap gap-2">
            <input id="librarySubject" value="Ümumi" placeholder="Fənn / rəf" class="flex-1 min-w-[120px] px-2 py-1.5 rounded-lg border border-slate-200 text-[11px]">
            <input id="libraryFiles" type="file" multiple accept=".pdf,image/*" class="flex-1 min-w-[150px] px-2 py-1.5 rounded-lg border border-slate-200 text-[11px] bg-white">
            <button onclick="uploadLibraryFiles()" class="px-3 py-1.5 bg-indigo-600 text-white rounded-lg text-[11px] font-bold">⬆️ Yüklə</button>
          </div>
          <div class="flex flex-wrap gap-2">
            <button onclick="createBookFromPhotos().catch(e=>alert('Xəta: '+e.message))" class="px-3 py-1.5 bg-amber-600 text-white rounded-lg text-[11px] font-bold">🖼 Şəkildən kitab yarat</button>
            <button onclick="createTextPdfBook().catch(e=>alert('Xəta: '+e.message))" class="px-3 py-1.5 bg-slate-700 text-white rounded-lg text-[11px] font-bold">📄 Text PDF yarat</button>
          </div>
          <div id="bookCreateStatus" class="hidden text-[11px] font-bold text-indigo-700 bg-white border border-indigo-200 rounded-lg px-2 py-1"></div>
        </div>
      </div>
      <div class="p-4 grid grid-cols-2 sm:grid-cols-3 gap-3" id="bookSearchResults">
        ${renderBookCards(libraryItems)}
      </div>
    </div>`;

  document.body.appendChild(wrap);
  hydrateBookCovers();
}

function renderBookCards(items) {
  if (!items || !items.length) return '<p class="text-slate-400 text-center py-6 col-span-full">Kitab tapılmadı.</p>';

  return items.map(item => `
    <div class="rounded-2xl border border-slate-200 overflow-hidden bg-white shadow-sm">
      <div class="h-40 bg-slate-200 bg-center bg-cover relative" data-cover-url="${item.url}" data-cover-img="${item.coverUrl || ''}">
        <span class="absolute inset-0 flex items-center justify-center text-white/80 text-3xl pointer-events-none">${item.type === 'pdf' ? '📕' : '🖼️'}</span>
      </div>
      <div class="p-3 space-y-2">
        <div class="text-base font-extrabold text-slate-800 line-clamp-2">${escAttrLibrary(item.title)}</div>
        <div class="text-[10px] text-slate-400 uppercase">${item.type}${item.matchedPage ? ' · səhifə ' + item.matchedPage : ''}</div>
        <div class="flex flex-wrap gap-1.5">
          ${item.type === 'pdf' ? `<button onclick="closeShelf(); createAssignmentFromPdf('${item.id}')" class="px-2 py-1.5 bg-indigo-600 text-white rounded-lg text-[10px] font-bold">📄 Səhifədən</button>` : ''}
          <a href="${item.url}${item.matchedPage ? '#page=' + item.matchedPage : ''}" target="_blank" class="px-2 py-1.5 bg-slate-100 rounded-lg text-[10px] font-bold">Aç</a>
          <button onclick="editLibraryItem('${item.id}')" class="px-2 py-1.5 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-[10px] font-bold">✏️ Ad</button>
          <label class="px-2 py-1.5 bg-amber-50 text-amber-800 border border-amber-200 rounded-lg text-[10px] font-bold cursor-pointer">🖼 Üz
            <input type="file" accept="image/*" class="hidden" onchange="uploadBookCover('${item.id}', this)">
          </label>
          <button onclick="deleteLibraryItem('${item.id}')" class="px-2 py-1.5 bg-rose-50 text-rose-600 rounded-lg text-[10px] font-bold">Sil</button>
        </div>
        <div class="flex gap-1 items-center">
          <select id="sendGroup_${item.id}" class="flex-1 px-1 py-1 rounded border border-slate-200 text-[10px]">
            <option value="">Qrup...</option>
            ${(currentGroups || []).map(g => `<option value="${g.id}">${g.name}</option>`).join('')}
          </select>
          <input id="sendPages_${item.id}" placeholder="səh" class="w-10 px-1 py-1 rounded border border-slate-200 text-[10px]">
          <button onclick="sendLibraryToGroup('${item.id}')" class="px-1.5 py-1 bg-emerald-600 text-white rounded text-[10px] font-bold">📤</button>
        </div>
      </div>
    </div>`).join('');
}

async function bookSearchBooks() {
  const q = (document.getElementById('bookSearchInput')?.value || '').toLowerCase().trim();
  const mode = document.getElementById('bookSearchMode')?.value || 'title';
  const box = document.getElementById('bookSearchResults');
  if (!box) return;

  if (!q) { box.innerHTML = renderBookCards(libraryItems); hydrateBookCovers(); return; }

  if (mode === 'title') {
    const list = libraryItems.filter(x => String(x.title).toLowerCase().includes(q) || String(x.subject || '').toLowerCase().includes(q));
    box.innerHTML = renderBookCards(list);
    hydrateBookCovers();
    return;
  }

  box.innerHTML = '<p class="text-slate-500 text-xs col-span-full text-center py-4">Kitabların içi axtarılır...</p>';

  try {
    const found = await searchInsidePdfBooks(q);
    box.innerHTML = renderBookCards(found);
    hydrateBookCovers();
  } catch (e) {
    box.innerHTML = '<p class="text-rose-500 text-xs col-span-full">Axtarış alınmadı.</p>';
  }
}

async function searchInsidePdfBooks(query) {
  if (!window.pdfjsLib) return [];
  const results = [];

  for (const item of libraryItems) {
    if (item.type !== 'pdf') continue;

    try {
      const pdf = await pdfjsLib.getDocument(item.url).promise;
      let matchedPage = null;

      for (let p = 1; p <= Math.min(pdf.numPages, 60); p++) {
        const page = await pdf.getPage(p);
        const textContent = await page.getTextContent();
        const text = textContent.items.map(i => i.str).join(' ').toLowerCase();
        if (text.includes(query)) { matchedPage = p; break; }
      }

      if (matchedPage) results.push({ ...item, matchedPage });
    } catch (e) { /* keç */ }
  }

  return results;
}

function openAssignmentShelf() {
  const old = document.getElementById('shelfModal');
  if (old) old.remove();

  const wrap = document.createElement('div');
  wrap.id = 'shelfModal';
  wrap.className = 'fixed inset-0 z-[999] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4';
  wrap.onclick = (e) => { if (e.target === wrap) wrap.remove(); };
  wrap.innerHTML = `
    <div class="bg-white w-full max-w-3xl rounded-3xl shadow-2xl border border-slate-200 max-h-[88vh] overflow-y-auto">
      <div class="sticky top-0 bg-slate-50 border-b border-slate-200 p-4 rounded-t-3xl space-y-2">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-extrabold text-slate-900">📝 Tapşırıq rəfi</h3>
          <button onclick="closeShelf()" class="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold">🚪 Rəfi bağla</button>
        </div>
        <div class="flex gap-2">
          <input id="asgSearchInput" oninput="asgSearchAssignments()" placeholder="🔍 Tapşırıq adı, fənn..." class="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs">
          <button onclick="asgSearchAssignments()" class="px-3 py-2 bg-slate-700 text-white rounded-xl text-xs font-bold">Axtar</button>
        </div>
      </div>
      <div class="p-4 space-y-2" id="asgSearchResults">${renderAssignmentRows(teacherAssignments)}</div>
    </div>`;

  document.body.appendChild(wrap);
}

function renderAssignmentRows(list) {
  if (!list || !list.length) return '<p class="text-slate-400 text-center py-6">Tapşırıq tapılmadı.</p>';

  return list.map(a => `
    <div class="p-3 rounded-2xl border border-slate-200 bg-white space-y-2">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <span class="font-bold text-slate-800 text-xs">📘 ${a.title || 'Tapşırıq'}</span>
        <span class="text-[10px] text-slate-500">${a.subject || ''} · ${(a.questions || []).length} sual · ${(a.passages || []).length} mətn</span>
      </div>
      <div class="flex flex-wrap gap-1.5">
        <button onclick="closeShelf(); useLibraryAssignment('${a.id}')" class="px-2 py-1 bg-indigo-600 text-white rounded-lg text-[10px] font-bold">✏️ Redaktə / istifadə</button>
        <select id="libGroup_${a.id}" class="px-1.5 py-1 rounded-lg border border-slate-200 text-[10px]">
          <option value="">Qrup...</option>
          ${(currentGroups || []).map(g => `<option value="${g.id}" ${a.groupId === g.id ? 'selected' : ''}>${g.name}</option>`).join('')}
        </select>
        <button onclick="sendLibraryAssignmentToGroup('${a.id}')" class="px-2 py-1 bg-emerald-600 text-white rounded-lg text-[10px] font-bold">📤 Göndər</button>
        <button onclick="deleteLibraryAssignment('${a.id}')" class="px-2 py-1 bg-rose-50 text-rose-600 rounded-lg text-[10px] font-bold">Sil</button>
      </div>
    </div>`).join('');
}

function asgSearchAssignments() {
  const q = (document.getElementById('asgSearchInput')?.value || '').toLowerCase().trim();
  const box = document.getElementById('asgSearchResults');
  if (!box) return;

  const list = (teacherAssignments || []).filter(a => {
    if (!q) return true;
    const hay = [a.title, a.subject, a.topic, ...(a.passages || []).map(p => p.title)].join(' ').toLowerCase();
    return hay.includes(q);
  });

  box.innerHTML = renderAssignmentRows(list);
}

function openShelfModal(idx) {
  const entry = libraryShelves[idx];
  if (!entry) return;

  const [subject, items] = entry;
  const old = document.getElementById('shelfModal');
  if (old) old.remove();

  const wrap = document.createElement('div');
  wrap.id = 'shelfModal';
  wrap.className = 'fixed inset-0 z-[999] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4';
  wrap.onclick = (e) => { if (e.target === wrap) wrap.remove(); };

  wrap.innerHTML = `
    <div class="bg-white w-full max-w-4xl rounded-3xl shadow-2xl border border-amber-200 max-h-[88vh] overflow-y-auto">
      <div class="sticky top-0 bg-amber-50 border-b border-amber-200 p-4 flex items-center justify-between rounded-t-3xl">
        <div>
          <h3 class="text-sm font-extrabold text-amber-950">📚 ${escAttrLibrary(subject)} rəfi</h3>
          <p class="text-[11px] text-amber-800">${items.length} material · kitabı seç və tapşırıq yarat</p>
        </div>
        <button onclick="closeShelf()" class="px-3 py-1.5 bg-white border border-amber-200 rounded-xl text-xs font-bold">🚪 Rəfi bağla</button>
      </div>
      <div class="p-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
        ${items.map(item => `
          <div class="rounded-2xl border border-slate-200 overflow-hidden bg-white shadow-sm">
            <div class="h-40 bg-slate-200 bg-center bg-cover relative" data-cover-url="${item.url}" data-cover-img="${item.coverUrl || ''}">
              <span class="absolute inset-0 flex items-center justify-center text-white/80 text-3xl pointer-events-none">${item.type === 'pdf' ? '📕' : '🖼️'}</span>
            </div>
            <div class="p-3 space-y-2">
              <div class="text-base font-extrabold text-slate-800 line-clamp-2">${escAttrLibrary(item.title)}</div>
              <div class="text-[10px] text-slate-400 uppercase">${item.type} · ${new Date(item.createdAt).toLocaleDateString('az-AZ')}</div>
              <div class="flex flex-wrap gap-1.5">
                ${item.type === 'pdf' ? `<button onclick="document.getElementById('shelfModal')?.remove(); createAssignmentFromPdf('${item.id}')" class="flex-1 px-2 py-1.5 bg-indigo-600 text-white rounded-lg text-[11px] font-bold">📄 Səhifədən tapşırıq</button>` : ''}
                <a href="${item.url}" target="_blank" class="px-2 py-1.5 bg-slate-100 rounded-lg text-[11px] font-bold">Aç</a>
                <label class="px-2 py-1.5 bg-amber-50 text-amber-800 border border-amber-200 rounded-lg text-[11px] font-bold cursor-pointer">🖼 Üz qabığı
                  <input type="file" accept="image/*" class="hidden" onchange="uploadBookCover('${item.id}', this)">
                </label>
                <button onclick="deleteLibraryItem('${item.id}')" class="px-2 py-1.5 bg-rose-50 text-rose-600 rounded-lg text-[11px] font-bold">Sil</button>
              </div>
              <div class="flex flex-wrap gap-1 items-center pt-1 border-t border-slate-100">
                <select id="sendGroup_${item.id}" class="flex-1 min-w-[90px] px-1.5 py-1 rounded-lg border border-slate-200 text-[10px]">
                  <option value="">Qrup seç...</option>
                  ${(currentGroups || []).map(g => `<option value="${g.id}">${g.name}</option>`).join('')}
                </select>
                <input id="sendPages_${item.id}" placeholder="səh: 5-7" class="w-16 px-1.5 py-1 rounded-lg border border-slate-200 text-[10px]">
                <button onclick="sendLibraryToGroup('${item.id}')" class="px-2 py-1 bg-emerald-600 text-white rounded-lg text-[10px] font-bold">📤 Göndər</button>
              </div>
            </div>
          </div>`).join('')}
      </div>
    </div>`;

  document.body.appendChild(wrap);
  hydrateBookCovers();
}

async function deleteLibraryItem(id) {
  if (!confirm('Material silinsin?')) return;
  await fetch(`/api/library/${id}`, { method: 'DELETE' });
  await loadLibrary();
  closeShelf();
  openBookShelf();
}

async function deleteLibraryAssignment(id) {
  if (!confirm('Bu tapşırıq və ona aid cavablar silinsin?')) return;

  try {
    const res = await fetch(`/api/assignments/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Silinmədi');
    loadLibrary();
    loadResults();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function createAssignmentFromPdf(libraryId) {
  const item = (libraryItems || []).find(x => x.id === libraryId);
  if (!item) return alert('PDF tapılmadı.');
  if (!window.pdfjsLib) return alert('PDF oxuyucu yüklənmədi. İnternet bağlantısını yoxlayın.');

  const answer = prompt('Hansı səhifələrdən tapşırıq hazırlansın? (məs: 5-7 və ya 5)', '1-3');
  if (answer === null) return;

  const clean = String(answer).replace(/\s+/g, '');
  const m = clean.match(/^(\d+)(?:-(\d+))?$/);
  if (!m) return alert('Format yanlışdır. Məsələn: 5-7');

  const from = Number(m[1]);
  const to = Number(m[2] || m[1]);
  if (from < 1 || to < from || to - from > 20) return alert('Səhifə aralığı düzgün deyil (maksimum 21 səhifə).');

  try {
    const pdf = await pdfjsLib.getDocument(item.url).promise;
    if (to > pdf.numPages) return alert(`PDF-də cəmi ${pdf.numPages} səhifə var.`);

    questionUploadFiles = [];
    topicUploadFiles = [];
    answerKeyFiles = [];

    for (let p = from; p <= to; p++) {
      const page = await pdf.getPage(p);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext('2d');
      await page.render({ canvasContext: ctx, viewport }).promise;

      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
      questionUploadFiles.push(new File([blob], `pdf_page_${p}.jpg`, { type: 'image/jpeg' }));
    }

    const previewEl = document.getElementById('questionPreview');
    if (previewEl) previewEl.innerText = `${questionUploadFiles.length} səhifə PDF-dən seçildi: ${from}-${to}`;

    switchTab('tab-photo');
    await createQuestionsFromUploads();
  } catch (e) {
    alert('PDF emalı xətası: ' + e.message);
  }
}

async function sendLibraryAssignmentToGroup(id) {
  const select = document.getElementById('libGroup_' + id);
  const groupId = select ? select.value : '';
  if (!groupId) return alert('Əvvəlcə qrup seçin.');

  if (!confirm('Bu tapşırıq seçilmiş qrupa göndərilsin?')) return;

  try {
    const res = await fetch(`/api/assignments/${id}/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ groupId })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'Göndərilmədi');

    alert('✅ Tapşırıq qrupa göndərildi.');
    loadLibrary();
    loadResults();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

function escAttrLibrary(v) {
  return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function useLibraryAssignment(id) {
  const asg = (teacherAssignments || []).find(a => a.id === id);
  if (!asg) return;

  editingAssignmentId = id;
  assignmentPassages = (asg.passages || []).map(p => ({ title: p.title || 'Mətn', text: p.text || '' }));
  rightPanelQuestions = (asg.questions || []).map(q => ({ ...q }));

  const subjectEl = document.getElementById('aiSubject');
  if (subjectEl) subjectEl.value = asg.subject || subjectEl.value;
  const titleEl = document.getElementById('assignmentTitleInput');
  if (titleEl) titleEl.value = asg.title || catalogTitle(asg);

  switchTab('tab-photo');
  if (typeof renderPassageBlocks === 'function') renderPassageBlocks();
  if (typeof renderRightPanelQuestions === 'function') renderRightPanelQuestions();
}

function catalogTitle(asg) {
  return asg.title || 'Tapşırıq';
}

function renderLibrary() {
  const box = document.getElementById('libraryList');
  if (!box) return;

  const q = (document.getElementById('librarySearch')?.value || '').toLowerCase().trim();
  const list = (teacherAssignments || []).filter(a => {
    if (!q) return true;
    const hay = [a.title, a.subject, a.topic, ...(a.passages || []).map(p => p.title), ...(a.questions || []).map(x => x.header)]
      .join(' ').toLowerCase();
    return hay.includes(q);
  });

  if (!list.length) {
    box.innerHTML = '<p class="text-slate-400 text-center py-6">Material tapılmadı.</p>';
    return;
  }

  box.innerHTML = list.map(a => {
    const passages = a.passages || [];
    const questions = a.questions || [];
    return `
      <details class="p-3 rounded-2xl border border-slate-200 bg-slate-50">
        <summary class="cursor-pointer flex items-center justify-between gap-2 flex-wrap">
          <span class="font-bold text-slate-800">📘 ${a.title || 'Tapşırıq'}</span>
          <span class="text-[10px] text-slate-500">${a.subject || ''} · ${a.createdAt ? new Date(a.createdAt).toLocaleDateString('az-AZ') : ''} · ${questions.length} sual · ${passages.length} mətn</span>
        </summary>
        <div class="mt-2 space-y-2">
          <div class="flex flex-wrap items-center gap-2">
            <button onclick="useLibraryAssignment('${a.id}')" class="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold">✏️ Redaktə / istifadə et</button>
            <select id="libGroup_${a.id}" class="px-2 py-1.5 rounded-lg border border-slate-200 text-[11px] font-semibold">
              <option value="">Qrup seç...</option>
              ${(currentGroups || []).map(g => `<option value="${g.id}" ${a.groupId === g.id ? 'selected' : ''}>${g.name}</option>`).join('')}
            </select>
            <button onclick="sendLibraryAssignmentToGroup('${a.id}')" class="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold">📤 Qrupa göndər</button>
            <button onclick="deleteLibraryAssignment('${a.id}')" class="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[11px] font-bold">🗑 Sil</button>
          </div>
          ${passages.length ? passages.map(p => `
            <div class="p-2 rounded-xl bg-white border border-slate-200">
              <div class="font-bold text-[11px] text-indigo-700">📖 ${p.title || 'Mətn'}</div>
              <div class="text-[11px] text-slate-600 whitespace-pre-line mt-1">${String(p.text || '').slice(0, 400)}${String(p.text || '').length > 400 ? '…' : ''}</div>
            </div>`).join('') : '<p class="text-[11px] text-slate-400">Mətn yoxdur.</p>'}
          <div class="text-[10px] text-slate-500">Sual başlıqları: ${questions.slice(0, 8).map(x => x.header || x.id).join(', ') || '—'}</div>
        </div>
      </details>`;
  }).join('');
}

// -------------------------------------------------------------
// 3. ŞƏKİLDƏN SUALLARI OXU (CHECKBOX SİYAHISI) VƏ AI TƏRTİBATI
// -------------------------------------------------------------
function setupImageUploadEvents() {
  const input = document.getElementById('bookImageInput');
  const preview = document.getElementById('imagePreview');
  const placeholder = document.getElementById('uploadPlaceholder');

  if (!input) return;
  input.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
      // Yeni şəkil seçiləndə əvvəlki aşkarlanmış siyahını təmizlə
      detectedPhotoQuestions = [];
      const box = document.getElementById('detectedQuestionsBox');
      if (box) box.classList.add('hidden');

      const reader = new FileReader();
      reader.onload = (event) => {
        preview.src = event.target.result;
        preview.classList.remove('hidden');
        placeholder.classList.add('hidden');
      };
      reader.readAsDataURL(file);
    }
  });
}

// Şəkli yükləmədən əvvəl ölçüsünü optimallaşdırır (sürətli AI skanı üçün)
function compressImageForUpload(file, maxDim = 1100) {
  return new Promise((resolve) => {
    if (!file || !file.type.startsWith('image/')) {
      resolve(file);
      return;
    }
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width <= maxDim && height <= maxDim && file.size < 350 * 1024) {
        resolve(file);
        return;
      }
      if (width > height && width > maxDim) {
        height = Math.round(height * (maxDim / width));
        width = maxDim;
      } else if (height > maxDim) {
        width = Math.round(width * (maxDim / height));
        height = maxDim;
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' }));
        } else {
          resolve(file);
        }
      }, 'image/jpeg', 0.72);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

// DÜYMƏ 1: FOTODAN BÜTÜN SUALLARI OXU
let topicUploadFiles = [];
let questionUploadFiles = [];
let answerKeyFiles = [];

function handleAnswerKeyFiles(input) {
  answerKeyFiles = Array.from(input.files || []);
  const el = document.getElementById('answerKeyPreview');
  if (el) {
    el.innerText = answerKeyFiles.length
      ? `${answerKeyFiles.length} cavab kartı seçildi`
      : '';
  }
}

function questionNumber(q) {
  const text = `${q.header || ''} ${q.text || ''}`;
  const sub = text.match(/(\d+\.\d+)/);
  if (sub) return sub[1];
  const n = (q.header || '').match(/(\d+)/) || (q.text || '').match(/^\s*(\d+)/);
  return n ? n[1] : '';
}

function applyAnswerKeyToQuestions(questions, entries) {
  let applied = 0;

  entries.forEach(entry => {
    const target = questions.find(q => questionNumber(q) === String(entry.number));
    if (!target) return;

    let ans = String(entry.answer || '').trim().toUpperCase();
    if (ans === 'TRUE' || ans === 'T') ans = 'A';
    if (ans === 'FALSE' || ans === 'F') ans = 'B';
    if (!/^[A-E]$/.test(ans)) return;

    const opts = target.options || [];
    if (opts.length > 0 && !opts.some(o => o.key === ans)) return;

    target.correctAnswer = ans;
    target.needsReview = false;
    target.answerFromKey = true;
    applied++;
  });

  return applied;
}

function handleTopicFiles(input) {
  topicUploadFiles = Array.from(input.files || []);
  const el = document.getElementById('topicPreview');
  if (el) {
    el.innerText = topicUploadFiles.length
      ? `${topicUploadFiles.length} şəkil seçildi: ${topicUploadFiles.map(f => f.name).join(', ')}`
      : '';
  }
}

function handleQuestionFiles(input) {
  questionUploadFiles = Array.from(input.files || []);
  const el = document.getElementById('questionPreview');
  if (el) {
    el.innerText = questionUploadFiles.length
      ? `${questionUploadFiles.length} şəkil seçildi: ${questionUploadFiles.map(f => f.name).join(', ')}`
      : '';
  }
}

async function extractFromImageFile(file, instruction) {
  const fd = new FormData();
  const optimized = await compressImageForUpload(file);
  fd.append('bookImage', optimized);
  fd.append('instruction', instruction);
  fd.append('subject', (document.getElementById('aiSubject')?.value || 'Ümumi').trim());

  const res = await fetch('/api/ai/extract-tasks', { method: 'POST', body: fd });
  return res.json();
}

async function createQuestionsFromUploads() {
  if (questionUploadFiles.length === 0) {
    alert('Ən azı bir sual şəkli yükləyin.');
    return;
  }

  const btn = document.getElementById('btnCreateFromUploads');
  const original = btn ? btn.innerHTML : '';
  let aiCountdown = null;

  if (btn) {
    const totalImgs = topicUploadFiles.length + questionUploadFiles.length + answerKeyFiles.length;
    let secondsLeft = Math.max(15, totalImgs * 12);

    btn.disabled = true;
    btn.innerHTML = `<span>⏳ AI oxuyur... təxmini ${secondsLeft} san</span>`;
    aiCountdown = setInterval(() => {
      secondsLeft = Math.max(0, secondsLeft - 1);
      btn.innerHTML = `<span>⏳ AI oxuyur... təxmini ${secondsLeft} san</span>`;
    }, 1000);
  }

  try {
    const allPassages = [];
    let allQuestions = [];
    let firstImage = '';

    // 1) Mövzu / mətn şəkilləri — paralel
    const topicResults = await Promise.all(topicUploadFiles.map(async (file) => {
      const fd = new FormData();
      const optimized = await compressImageForUpload(file);
      fd.append('bookImage', optimized);
      fd.append('subject', (document.getElementById('aiSubject')?.value || 'Ümumi').trim());

      try {
        const res = await fetch('/api/ai/extract-passages', { method: 'POST', body: fd });
        return await res.json();
      } catch (e) {
        return { success: false };
      }
    }));

    topicResults.forEach(data => {
      if (!data || !data.success) return;
      (data.passages || []).forEach(p => {
        const text = String(p.text || '').trim();
        if (text.length > 20) {
          allPassages.push({ title: p.title || `Mətn ${allPassages.length + 1}`, text });
        }
      });
      if (!firstImage && data.imageUrl) firstImage = data.imageUrl;
    });

    // 2) Sual şəkilləri — paralel
    const questionResults = await Promise.all(questionUploadFiles.map(file =>
      extractFromImageFile(file, 'Bütün sualları tək-tək çıxar').catch(() => ({ success: false }))
    ));

    questionResults.forEach(data => {
      if (data && data.success && data.data && Array.isArray(data.data.questions)) {
        if (data.data.isDemoMode) return;
        data.data.questions.forEach(q => allQuestions.push(q));
        if (!firstImage && data.imageUrl) firstImage = data.imageUrl;
      }
    });

    const demoFailures = questionResults.filter(d => !d || !d.success || (d.data && d.data.isDemoMode)).length;

    // 3) Cavab kartı varsa — cavabları oradan götür
    let keyApplied = 0;

    if (answerKeyFiles.length > 0 && allQuestions.length > 0) {
      const keyResults = await Promise.all(answerKeyFiles.map(async (file) => {
        try {
          const fd = new FormData();
          fd.append('bookImage', await compressImageForUpload(file));
          const res = await fetch('/api/ai/extract-answer-key', { method: 'POST', body: fd });
          const data = await res.json();
          return data.success ? (data.answers || []) : [];
        } catch (e) {
          return [];
        }
      }));

      const entries = keyResults.flat();
      if (entries.length > 0) keyApplied = applyAnswerKeyToQuestions(allQuestions, entries);
    }

    // 4) Cavabları mətnə əsasən ikinci mərhələdə yoxla (cavab kartı yoxdursa)
    if (allPassages.length > 0 && keyApplied === 0) {
      try {
        const verifyRes = await fetch('/api/ai/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            questions: allQuestions,
            passages: allPassages,
            subject: (document.getElementById('aiSubject')?.value || 'Ümumi').trim()
          })
        });
        const verifyData = await verifyRes.json();

        if (verifyData.success && Array.isArray(verifyData.questions)) {
          allQuestions = verifyData.questions;
        }
      } catch (e) {
        console.warn('Cavab yoxlaması alınmadı:', e.message);
      }
    }

    if (allQuestions.length === 0) {
      alert(demoFailures > 0
        ? 'AI cavab vermədi (açar yoxdur, kvota bitib və ya şəkil oxunmur). Zəhmət olmasa admin paneldə AI açarını yoxlayın.'
        : 'Suallar tapılmadı. Şəkillərin aydın olduğuna əmin olun.');
      return;
    }

    allQuestions = allQuestions.map((q, i) => ({
      ...q,
      id: q.id || `q_${Date.now()}_${i + 1}`
    }));

    if (allPassages.length === 1) {
      allQuestions.forEach(q => { if (!q.passageId) q.passageId = 'p1'; });
    }

    assignmentPassages = allPassages;
    detectedPhotoQuestions = allQuestions;
    currentExtractedImage = firstImage;

    renderPassageBlocks();
    renderDetectedCheckboxes();
    renderRightPanelQuestions();

    const box = document.getElementById('detectedQuestionsBox');
    if (box) {
      box.classList.remove('hidden');
      box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  } catch (e) {
    alert('Xəta: ' + e.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      if (aiCountdown) clearInterval(aiCountdown);
      btn.innerHTML = original;
    }
    if (window.lucide) lucide.createIcons();
  }
}

async function extractAllQuestionsFromPhoto() {
  const btn = document.getElementById('btnExtract');
  const fileInput = document.getElementById('bookImageInput');
  const subject = document.getElementById('aiSubject').value;

  btn.disabled = true;
  btn.innerHTML = `<span class="badge-pulse">⏳ Şəkildəki Bütün Suallar Oxunur...</span>`;

  try {
    const formData = new FormData();
    if (fileInput.files[0]) {
      const optimizedFile = await compressImageForUpload(fileInput.files[0]);
      formData.append('bookImage', optimizedFile);
    }
    formData.append('instruction', "Bütün sualları tək-tək çıxar");
    formData.append('subject', subject);

    const res = await fetch('/api/ai/extract-tasks', {
      method: 'POST',
      body: formData
    });

    const data = await res.json();
    if (data.success && data.data && data.data.questions) {
      detectedPhotoQuestions = data.data.questions;
      currentExtractedImage = data.imageUrl;

      if (Array.isArray(data.data.passages) && data.data.passages.length > 0) {
        assignmentPassages = data.data.passages.map((p, i) => ({
          title: p.title || `Mətn ${i + 1}`,
          text: p.text || ''
        }));
        renderPassageBlocks();
        renderRightPanelQuestions();
      }

      window.currentDemoNotice = data.data.isDemoMode ? data.data.demoMessage : null;
      renderDetectedCheckboxes();
    } else {
      alert("Sualları çıxarmaq mümkün olmadı: " + (data.message || ''));
    }
  } catch (e) {
    alert("Xəta baş verdi: " + e.message);
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<i data-lucide="scan" class="w-4 h-4 mr-2"></i><span>1. Fotodan Sualları Oxu (Siyahı Çıxar)</span>`;
    if (window.lucide) lucide.createIcons();
  }
}

function renderDetectedCheckboxes() {
  const box = document.getElementById('detectedQuestionsBox');
  const container = document.getElementById('detectedCheckboxesContainer');
  box.classList.remove('hidden');

  const noticeHtml = window.currentDemoNotice ? `
    <div class="p-2.5 mb-2 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900 font-medium leading-relaxed">
      ${window.currentDemoNotice}
    </div>
  ` : '';

  container.innerHTML = noticeHtml + detectedPhotoQuestions.map((q, idx) => `
    <label class="flex items-start p-2 bg-white rounded-xl border border-slate-200 hover:border-indigo-400 cursor-pointer transition space-x-2">
      <input type="checkbox" name="detectedQ" value="${q.id}" checked class="mt-0.5 text-indigo-600 rounded">
      <div class="flex-1 min-w-0">
        <span class="font-bold text-slate-800 text-xs block">${q.header || 'Sual #' + (idx + 1)} (${q.points || 10} Bal) ${q.needsReview ? '<span class="text-rose-600">⚠️ cavab yoxdur</span>' : ''}</span>
        <span class="text-[11px] text-slate-500 truncate block">${q.text.split('\n')[0]}</span>
      </div>
    </label>
  `).join('');
}

function toggleSelectAllDetected() {
  const checkboxes = document.querySelectorAll('input[name="detectedQ"]');
  const allChecked = Array.from(checkboxes).every(cb => cb.checked);
  checkboxes.forEach(cb => cb.checked = !allChecked);
}

function cropQuestionImageFromSource(imageUrl, bbox) {
  return new Promise((resolve) => {
    if (!imageUrl || !Array.isArray(bbox) || bbox.length !== 4) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const [ymin, xmin, ymax, xmax] = bbox.map(Number);
        if ([ymin, xmin, ymax, xmax].some(isNaN) || ymax <= ymin || xmax <= xmin) {
          resolve(null);
          return;
        }
        const pad = 12;
        const y1 = Math.max(0, ymin - pad) / 1000 * img.naturalHeight;
        const x1 = Math.max(0, xmin - pad) / 1000 * img.naturalWidth;
        const y2 = Math.min(1000, ymax + pad) / 1000 * img.naturalHeight;
        const x2 = Math.min(1000, xmax + pad) / 1000 * img.naturalWidth;
        const w = Math.max(10, Math.round(x2 - x1));
        const h = Math.max(10, Math.round(y2 - y1));

        const canvas = document.createElement('canvas');
        const scale = w > 900 ? 900 / w : 1;
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, x1, y1, w, h, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.90));
      } catch (e) {
        console.warn("Şəkil kəsmə xətası:", e);
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = imageUrl;
  });
}

async function addSelectedDetectedToRightPanel() {
  const checkedIds = Array.from(document.querySelectorAll('input[name="detectedQ"]:checked')).map(cb => cb.value);
  if (checkedIds.length === 0) {
    alert("Zəhmət olmasa ən azı bir sual seçin!");
    return;
  }

  const selectedQs = detectedPhotoQuestions.filter(q => checkedIds.includes(q.id));
  
  // Asan cədvəllər vektor kimi çəkilir (şəkilsiz), çətin fiqurlar isə kitabdan orijinal rənglə kəsilir
  for (const sq of selectedQs) {
    if (!rightPanelQuestions.find(rq => rq.id === sq.id)) {
      const qCopy = JSON.parse(JSON.stringify(sq));
      if (!qCopy.points) qCopy.points = 10;
      if (!qCopy.correctAnswer && qCopy.options && qCopy.options.length > 0) {
        qCopy.correctAnswer = qCopy.options[0].key;
      }

      const hasVectorVisual = (qCopy.visual && ((qCopy.visual.headers && qCopy.visual.rows) || (qCopy.visual.type === 'svg' && qCopy.visual.svg)));
      const needsImage = !hasVectorVisual && (qCopy.hasFigure || qCopy.bbox || /açılış|kub|fiqur|şəkil|sxem/i.test(qCopy.text || ''));
      if (currentExtractedImage && needsImage && !qCopy.questionImage) {
        if (Array.isArray(qCopy.bbox) && qCopy.bbox.length === 4) {
          const cropped = await cropQuestionImageFromSource(currentExtractedImage, qCopy.bbox);
          if (cropped) qCopy.questionImage = cropped;
        }
      }

      rightPanelQuestions.push(qCopy);
    }
  }

  renderRightPanelQuestions();
}

// DÜYMƏ 2: AI İLƏ YENİ SUALLAR TƏRTİB ET
async function generateAiNewQuestions() {
  const btn = document.getElementById('btnAiGen');
  const subject = document.getElementById('aiSubject').value;

  btn.disabled = true;
  btn.innerHTML = `<span class="badge-pulse">⏳ AI Yeni Suallar Tərtib Edir...</span>`;

  // Əgər əvvəlcə kitabdan suallar oxudulubsa (və ya sağ paneldə varsa), onları mövzu nümunəsi kimi göndər
  const refSource = detectedPhotoQuestions.length > 0 ? detectedPhotoQuestions : rightPanelQuestions;
  const referenceQuestions = refSource.slice(0, 4).map(q => ({
    text: q.text,
    visualType: q.visual ? q.visual.type : null
  }));

  try {
    const res = await fetch('/api/ai/generate-questions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: subject, count: 2, referenceQuestions })
    });

    const data = await res.json();
    if (data.success && data.questions) {
      data.questions.forEach(q => rightPanelQuestions.push(q));
      renderRightPanelQuestions();
      alert(`🎉 Süni İntellekt tərəfindən ${data.questions.length} ədəd yeni sual tərtib olundu və sağ panelə əlavə edildi!`);
    }
  } catch (e) {
    alert("AI xətası: " + e.message);
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<i data-lucide="sparkles" class="w-4 h-4 mr-2"></i><span>2. AI ilə Yeni Suallar Tərtib Et</span>`;
    if (window.lucide) lucide.createIcons();
  }
}

// SAĞ PANELDƏKİ SUALLARI GÖSTƏRMƏK (REDAKTƏ VƏ SİLMƏ DÜYMƏLƏRİ İLƏ)
function setQuestionPassage(questionId, passageId) {
  const q = rightPanelQuestions.find(x => x.id === questionId);
  if (q) q.passageId = passageId || null;
}

function renderRightPanelQuestions() {
  const container = document.getElementById('questionsContainer');
  const totalBadge = document.getElementById('totalQuestionsBadge');
  const publishActions = document.getElementById('publishActions');

  totalBadge.innerText = `${rightPanelQuestions.length} sual`;

  if (rightPanelQuestions.length === 0) {
    container.innerHTML = `
      <div class="py-16 text-center text-slate-400">
        <i data-lucide="file-question" class="w-12 h-12 mx-auto mb-2 text-slate-300"></i>
        <p class="text-sm font-medium">Hələ ki sağ panelə sual əlavə olunmayıb</p>
        <p class="text-xs text-slate-400 mt-1">Soldan fotodan sualları oxuyun və ya AI ilə tərtib edin.</p>
      </div>
    `;
    publishActions.classList.add('hidden');
    if (window.lucide) lucide.createIcons();
    return;
  }

  publishActions.classList.remove('hidden');

  container.innerHTML = rightPanelQuestions.map((q, idx) => {
    // Visual (cədvəl/fiqur/kəsilmiş şəkil) varsa ayrıca render et, yoxsa mətnin özünü göstər
    const hasVisual = q.visual && q.visual.headers && q.visual.rows;
    const cleanText = hasVisual && window.getCleanQuestionText ? window.getCleanQuestionText(q) : q.text;
    const visualHtml = window.renderQuestionVisualHTML ? window.renderQuestionVisualHTML(q) : '';

    return `
    <div class="p-4 bg-slate-50 rounded-2xl border border-slate-200 hover:border-indigo-300 transition space-y-2.5">
      <div class="flex items-center justify-between">
        <div class="flex items-center space-x-2">
          <span class="text-xs font-bold bg-indigo-100 text-indigo-700 px-2.5 py-0.5 rounded-lg">${q.header || 'Sual #' + (idx + 1)}</span>
          <span class="text-[11px] font-semibold text-slate-500">${q.points || 10} Bal</span>
        </div>
        
        <!-- REDAKTƏ VƏ SİLMƏ DÜYMƏLƏRİ -->
        <div class="flex items-center space-x-1.5">
          <button type="button" onclick="openEditQuestionModal('${q.id}')" class="px-2 py-1 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-bold text-slate-700 transition flex items-center space-x-1 shadow-sm">
            <span>✏️ Redaktə</span>
          </button>
          <button type="button" onclick="deleteRightPanelQuestion('${q.id}')" class="p-1 hover:bg-red-50 text-slate-400 hover:text-red-600 rounded-lg transition" title="Sualı Sil">
            🗑️
          </button>
        </div>
      </div>

      ${assignmentPassages.length ? `
        <select onchange="setQuestionPassage('${q.id}', this.value)" class="text-[11px] px-2 py-1 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 font-bold">
          <option value="">— mətn seçin —</option>
          ${assignmentPassages.map((p, pi) => `<option value="p${pi + 1}" ${q.passageId === 'p' + (pi + 1) ? 'selected' : ''}>📖 ${escPassage(p.title || 'Mətn ' + (pi + 1))}</option>`).join('')}
        </select>
      ` : ''}

      <p class="text-xs font-semibold text-slate-800 whitespace-pre-line leading-relaxed">${cleanText}</p>

      ${visualHtml}

      ${q.options && q.options.length ? `
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5 pt-1">
          ${q.options.map(opt => `
            <div class="text-[11px] p-2 rounded-lg border ${opt.key === q.correctAnswer ? 'bg-emerald-50 border-emerald-300 text-emerald-800 font-bold' : 'bg-white border-slate-200 text-slate-600'}">
              <span class="font-bold mr-1">${opt.key})</span> ${opt.text}
            </div>
          `).join('')}
        </div>
      ` : `
        <div class="text-[11px] bg-white p-2 rounded border border-slate-200 text-slate-600 font-mono">
          <strong class="text-indigo-600">Düzgün Cavab:</strong> ${q.correctAnswer}
        </div>
      `}

      ${q.explanation ? `
        <div class="text-[11px] text-slate-600 bg-amber-50/70 p-2 rounded-xl border border-amber-200 flex items-start">
          <span class="font-bold text-amber-800 mr-1.5">💡 İzah:</span> ${q.explanation}
        </div>
      ` : ''}
    </div>
  `}).join('');

  if (window.lucide) lucide.createIcons();
}

function deleteRightPanelQuestion(qId) {
  rightPanelQuestions = rightPanelQuestions.filter(q => q.id !== qId);
  renderRightPanelQuestions();
}

function openEditQuestionModal(qId) {
  editingQuestionId = qId;
  const q = rightPanelQuestions.find(x => x.id === qId);
  if (!q) return;

  document.getElementById('editQHeader').value = q.header || '';
  document.getElementById('editQText').value = q.text || '';
  document.getElementById('editQCorrect').value = q.correctAnswer || '';
  document.getElementById('editQPoints').value = q.points || 10;
  document.getElementById('editQExplanation').value = q.explanation || '';

  const optsEl = document.getElementById('editQOptions');
  if (optsEl) {
    optsEl.value = (q.options || []).map(o => `${o.key}) ${o.text}`).join('\n');
  }

  document.getElementById('editQuestionModal').classList.remove('hidden');
}

function closeEditQuestionModal() {
  document.getElementById('editQuestionModal').classList.add('hidden');
}

function saveEditedQuestion() {
  const q = rightPanelQuestions.find(x => x.id === editingQuestionId);
  if (!q) return;

  q.header = document.getElementById('editQHeader').value.trim();
  q.text = document.getElementById('editQText').value.trim();
  q.correctAnswer = document.getElementById('editQCorrect').value.trim().toUpperCase();
  q.points = Number(document.getElementById('editQPoints').value) || 10;
  q.explanation = document.getElementById('editQExplanation').value.trim();

  const optsEl = document.getElementById('editQOptions');
  if (optsEl) {
    const parsed = optsEl.value.split('\n')
      .map(line => line.trim())
      .filter(Boolean)
      .map(line => {
        const m = line.match(/^([A-Ea-e])\s*[).:-]\s*(.*)$/);
        return m ? { key: m[1].toUpperCase(), text: m[2].trim() } : null;
      })
      .filter(Boolean);

    if (parsed.length > 0) q.options = parsed;
  }

  q.needsReview = !(Array.isArray(q.options) && q.options.length > 0
    ? q.options.some(o => o.key === q.correctAnswer)
    : !!q.correctAnswer);

  closeEditQuestionModal();
  renderRightPanelQuestions();
}

function addManualQuestion() {
  const id = `manual_${Date.now()}`;
  rightPanelQuestions.push({
    id,
    header: `Sual ${rightPanelQuestions.length + 1}`,
    text: '',
    options: [
      { key: 'A', text: '' },
      { key: 'B', text: '' },
      { key: 'C', text: '' },
      { key: 'D', text: '' },
      { key: 'E', text: '' }
    ],
    correctAnswer: null,
    points: 10,
    explanation: '',
    needsReview: true
  });

  renderRightPanelQuestions();
  openEditQuestionModal(id);
}

function toggleTimeLimitInput() {
  const mode = document.querySelector('input[name="assignmentTimeMode"]:checked').value;
  const box = document.getElementById('timeLimitBox');
  if (mode === 'timed') {
    box.classList.remove('hidden');
  } else {
    box.classList.add('hidden');
  }
}

let assignmentPassages = [];

function escPassage(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function addPassageBlock() {
  assignmentPassages.push({ title: '', text: '' });
  renderPassageBlocks();
  renderRightPanelQuestions();
}

function removePassageBlock(index) {
  assignmentPassages.splice(index, 1);
  renderPassageBlocks();
  renderRightPanelQuestions();
}

function updatePassageTitle(index, value) {
  if (assignmentPassages[index]) assignmentPassages[index].title = value;
}

function updatePassageText(index, value) {
  if (assignmentPassages[index]) assignmentPassages[index].text = value;
}

function renderPassageBlocks() {
  const box = document.getElementById('passagesContainer');
  if (!box) return;

  box.innerHTML = assignmentPassages.map((p, i) => `
    <div class="p-2 bg-white rounded-xl border border-amber-200 space-y-1">
      <div class="flex items-center gap-1">
        <input value="${escPassage(p.title)}" oninput="updatePassageTitle(${i}, this.value)" placeholder="Mətn adı (məs. Passage 1)" class="flex-1 px-2 py-1.5 rounded-lg border border-slate-200 text-[11px] font-bold">
        <button type="button" onclick="removePassageBlock(${i})" class="px-2 py-1 text-rose-600 font-bold">✕</button>
      </div>
      <textarea rows="4" oninput="updatePassageText(${i}, this.value)" placeholder="Mətni buraya yapışdırın..." class="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-[11px]">${escPassage(p.text)}</textarea>
    </div>
  `).join('');
}

async function publishAssignment() {
  const targetGroupId = document.getElementById('targetGroupSelect').value;
  if (!targetGroupId) {
    alert("Zəhmət olmasa hədəf qrupu seçin!");
    return;
  }

  if (rightPanelQuestions.length === 0) {
    alert("Göndərmək üçün sual yoxdur!");
    return;
  }

  const timeMode = document.querySelector('input[name="assignmentTimeMode"]:checked').value;
  const timeLimitMinutes = Number(document.getElementById('assignmentMinutesInput').value) || 5;
  const topic = document.getElementById('aiSubject').value;
  const categoryEl = document.querySelector('input[name="assignmentCategory"]:checked');
  const category = categoryEl ? categoryEl.value : 'exam';
  const customTitle = (document.getElementById('assignmentTitleInput')?.value || '').trim();
  const defaultSuffix = category === 'homework' ? 'Gündəlik Tapşırıq' : 'Sınaq İmtahanı';
  const finalTitle = customTitle || `${topic} — ${defaultSuffix}`;

  const cleanPassages = assignmentPassages
    .filter(p => String(p.text || '').trim())
    .map((p, i) => ({
      id: `p${i + 1}`,
      title: String(p.title || '').trim() || `Mətn ${i + 1}`,
      text: String(p.text || '').trim()
    }));

  const questionsPayload = rightPanelQuestions.map(q => ({
    ...q,
    passageId: q.passageId || (cleanPassages.length === 1 ? cleanPassages[0].id : null),
    createdAt: q.createdAt || new Date().toISOString()
  }));

  const missingAnswers = questionsPayload.filter(q => q.needsReview || !q.correctAnswer);

  if (missingAnswers.length > 0) {
    const list = missingAnswers.map(q => q.header || q.id).join(', ');
    alert(`⚠️ ${missingAnswers.length} sualın düzgün cavabı yoxdur: ${list}.\nZəhmət olmasa "Redaktə" ilə düzgün cavabı seçin, sonra yenidən göndərin.`);
    return;
  }

  try {
    const editingId = editingAssignmentId;
    const res = await fetch(editingId ? `/api/assignments/${editingId}/update` : '/api/assignments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teacherId: activeTeacher.id,
        groupId: targetGroupId,
        title: finalTitle,
        category,
        topic,
        timeMode,
        timeLimitMinutes: timeMode === 'timed' ? timeLimitMinutes : 0,
        questions: questionsPayload,
        passages: cleanPassages,
        sourceImage: currentExtractedImage
      })
    });

    const data = await res.json();
    if (data.success) {
      if (editingId) {
        editingAssignmentId = null;
        alert('✅ Tapşırıq yeniləndi.');
        loadLibrary();
        switchTab('tab-library');
        return;
      }
      const catLabel = category === 'homework' ? 'Gündəlik tapşırıq' : 'İmtahan';
      alert(`🎉 ${catLabel} ("${finalTitle}") uğurla yaradıldı və qrupa göndərildi!\nVaxt Rejimi: ${timeMode === 'timed' ? timeLimitMinutes + ' dəqiqəlik taymerlə' : 'Sərbəst'}`);
      if (document.getElementById('assignmentTitleInput')) document.getElementById('assignmentTitleInput').value = '';
      rightPanelQuestions = [];
      assignmentPassages = [];
      renderPassageBlocks();
      renderRightPanelQuestions();
      switchTab('tab-groups');
    } else {
      alert(data.message || 'Tapşırıq yaradıla bilmədi.');
      if (res.status === 401 || res.status === 403) {
        localStorage.removeItem('auth_token');
        sessionStorage.removeItem('repetitor_teacher');
        alert('Sessiya bitib və ya icazə yoxdur. Zəhmət olmasa yenidən daxil olun.');
        setTimeout(() => window.location.reload(), 600);
      }
    }
  } catch (e) {
    alert("Xəta: " + e.message);
  }
}

// -------------------------------------------------------------
// 4. QRUPLAR VƏ VİZUAL KARTLAR
// -------------------------------------------------------------
async function loadGroups() {
  if (!activeTeacher) return;
  try {
    const res = await fetch(`/api/groups?teacherId=${activeTeacher.id}`);
    const data = await res.json();
    if (data.success) {
      currentGroups = data.groups;
      
      const badge = document.getElementById('groupCountBadge');
      if (badge) badge.innerText = `${currentGroups.length} qrup`;

      const cardsContainer = document.getElementById('groupsCardsContainer');
      if (cardsContainer) {
        if (currentGroups.length === 0) {
          cardsContainer.innerHTML = `
            <div class="col-span-full py-8 text-center bg-white rounded-2xl border border-dashed border-slate-200 p-6">
              <p class="text-xs text-slate-400">Hələ ki heç bir qrupunuz yoxdur. "+ Yeni Qrup" düyməsinə basaraq günləri və saatları seçməklə qrup yaradın.</p>
            </div>
          `;
        } else {
          cardsContainer.innerHTML = currentGroups.map(g => {
            const feeLabel = g.feeType === 'per_lesson'
              ? `${g.feeAmount} AZN / ${g.lessonCount || '?'} dərs`
              : `${g.feeAmount} AZN / ay`;

            // Hər günü öz saatı ilə göstər
            let daysList = '';
            if (g.daySchedules && Object.keys(g.daySchedules).length > 0) {
              daysList = Object.entries(g.daySchedules).map(([day, t]) =>
                `<span class="inline-flex items-center px-1.5 py-0.5 bg-indigo-50 text-indigo-700 rounded text-[10px] font-bold border border-indigo-100">
                  ${day} <span class="ml-1 text-indigo-500 font-semibold">${t}</span>
                </span>`
              ).join(' ');
            } else if (g.days && g.days.length) {
              daysList = g.days.map(d =>
                `<span class="px-1.5 py-0.5 bg-indigo-50 text-indigo-700 rounded text-[10px] font-bold border border-indigo-100">${d}</span>`
              ).join(' ');
            } else {
              daysList = '<span class="text-slate-400">Təyin edilməyib</span>';
            }

            return `
              <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm hover:border-indigo-300 transition space-y-3">
                <div class="flex items-start justify-between">
                  <div>
                    <h4 class="text-sm font-bold text-slate-900">${g.name}</h4>
                    <span class="text-[11px] text-slate-400">${g.subject}</span>
                  </div>
                  <button onclick="deleteGroup('${g.id}')" title="Qrupu Sil" class="text-slate-300 hover:text-red-500 p-1">
                    🗑️
                  </button>
                </div>

                <div class="space-y-2 pt-1 border-t border-slate-100 text-xs">
                  <!-- Dərs günləri (hər biri öz saatı ilə) -->
                  <div class="space-y-1">
                    <span class="text-slate-500 text-[11px] block font-semibold">Dərs Cədvəli:</span>
                    <div class="flex flex-wrap gap-1">${daysList}</div>
                  </div>

                  <!-- Ödəniş -->
                  <div class="flex items-center justify-between pt-1 border-t border-slate-100/80">
                    <span class="text-slate-500 text-[11px]">Təhsil Haqqı:</span>
                    <div class="text-right">
                      <span class="font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-100">${feeLabel}</span>
                      ${g.feeType === 'per_lesson' && g.perLessonPrice
                        ? `<span class="block text-[10px] text-slate-400 mt-0.5">(1 dərs = ${g.perLessonPrice} AZN · ${g.lessonDuration || ''})</span>`
                        : ''}
                    </div>
                  </div>

                  <div class="p-2 rounded-xl bg-indigo-50/70 border border-indigo-100 text-[11px] text-indigo-900 font-semibold">
                    📅 Bu ay: <b>${g.monthHeldLessons || 0}/${g.monthTotalLessons || 0}</b> dərs bitib
                    ${g.inLesson ? ' · 🎥 <b>dərs gedir</b>' : ''}
                    · <b>${Math.max(0, (g.monthTotalLessons || 0) - (g.monthHeldLessons || 0))}</b> dərs qalıb
                  </div>
                </div>

                <div class="pt-2 border-t border-slate-100 space-y-1.5">
                  <div class="flex items-center justify-between text-[11px]">
                    <span class="font-bold ${(g.freeSeats || 0) > 0 ? 'text-emerald-700' : 'text-rose-600'}">
                      👥 ${g.studentCount || 0}/${g.maxStudents || 8} — ${(g.freeSeats || 0) > 0 ? (g.freeSeats + ' boş yer') : 'Yer yoxdur'}
                    </span>
                    <button onclick="openGroupEdit('${g.id}')" class="text-slate-500 hover:text-slate-800 font-bold">✏️ Redaktə</button>
                    <button onclick="editGroupCapacity('${g.id}')" class="text-indigo-600 hover:text-indigo-800 font-bold">⚙️ Tutum</button>
                  </div>
                  <div class="text-[10px] font-semibold ${g.paymentMode === 'postpaid' ? 'text-amber-700' : 'text-emerald-700'}">
                    ${g.paymentMode === 'postpaid' ? `🧾 Ay sonu ödənişi · ayın ${g.paymentDueDay || 5}-i` : '💳 Qabaqcadan ödəniş'}
                  </div>
                  <div class="flex items-center justify-between text-[11px]">
                    <button onclick="openGroupDisplay('${g.id}')" class="text-slate-500 hover:text-slate-800 font-bold">🎛 Görünüş</button>
                    <button onclick="toggleGroupPublic('${g.id}', ${!g.isPublic})" class="px-2 py-0.5 rounded-lg border font-bold transition ${g.isPublic ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}">
                      ${g.isPublic ? '🌐 Axtarışda görünür' : '🔒 Gizli'}
                    </button>
                    <button onclick="openChatWithGroup('${g.id}', '${g.name}')" class="text-indigo-600 hover:text-indigo-800 font-bold flex items-center">
                      💬 Qrup Çatı
                    </button>
                  </div>
                  ${g.area || g.routes ? `<div class="text-[10px] text-slate-400 truncate">${(g.area || '')}${g.area && g.routes ? ' · ' : ''}${(g.routes || '')}</div>` : ''}
                </div>
              </div>
            `;
          }).join('');
        }
      }

      const targetGroupSelect = document.getElementById('targetGroupSelect');
      const modalStudentGroup = document.getElementById('modalStudentGroup');

      const optionsHtml = currentGroups.length > 0 
        ? currentGroups.map(g => `<option value="${g.id}">${g.name}</option>`).join('')
        : '<option value="">Heç bir qrup yoxdur</option>';

      if (targetGroupSelect) targetGroupSelect.innerHTML = optionsHtml;
      if (modalStudentGroup) modalStudentGroup.innerHTML = optionsHtml;
    }
  } catch (e) {
    console.error("Qruplar xətası:", e);
  }
}

async function deleteGroup(groupId) {
  if (!confirm("Bu qrupu silmək istədiyinizə əminsiniz?")) return;
  try {
    await fetch(`/api/groups/${groupId}`, { method: 'DELETE' });
    await loadGroups();
  } catch (e) {
    alert("Xəta: " + e.message);
  }
}

// -------------------------------------------------------------
// 5. ŞAGİRDLƏR
// -------------------------------------------------------------
async function loadStudents() {
  if (!activeTeacher) return;
  try {
    const res = await fetch(`/api/students?teacherId=${activeTeacher.id}`);
    const data = await res.json();
    if (data.success) {
      currentStudents = data.students;
      document.getElementById('studentCountBadge').innerText = `${currentStudents.length} şagird`;

      const tbody = document.getElementById('studentsTableBody');
      const reportSelect = document.getElementById('reportStudentSelect');

      if (currentStudents.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9" class="py-8 text-center text-slate-400">Bu müəllimin qeydiyyatında hələ şagird yoxdur. "+ Yeni Şagird" düyməsinə basaraq əlavə edin.</td></tr>`;
        if (reportSelect) reportSelect.innerHTML = `<option value="">Şagird yoxdur</option>`;
        return;
      }

      tbody.innerHTML = currentStudents.map(s => {
        const grp = currentGroups.find(g => g.id === s.groupId);
        const groupName = grp ? grp.name : 'Təyin edilməyib';
        const studentLink = `${window.location.origin}/student.html?pin=${s.password || s.pin}`;

        const pay = s.paymentStatus || { remainingLessons: 0, status: 'overdue', totalAmountPaid: 0, totalPaidLessons: 0, debtLessons: 0, debtAmount: 0 };
        let payBadge = '';
        if (pay.status === 'advance') {
          payBadge = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">🟢 ${pay.remainingLessons} dərs (+${pay.advancePaidLessons} qabaqcadan)</span>`;
        } else if (pay.status === 'paid') {
          payBadge = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">🟢 ${pay.remainingLessons} dərs qalıb (Borcsuz)</span>`;
        } else if (pay.status === 'due_soon') {
          payBadge = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 animate-pulse">🟡 1 dərs qalıb</span>`;
        } else {
          if (pay.debtLessons > 0) {
            payBadge = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800">🔴 ${pay.debtLessons} dərs borc (${pay.debtAmount} AZN)</span>`;
          } else {
            payBadge = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800">🔴 Paket bitib (0 dərs)</span>`;
          }
        }

        const monthTotal = Number(pay.monthTotalLessons) || Number(pay.lessonsPerCycle) || 8;
        const monthDone = pay.monthTotalLessons !== null && pay.monthTotalLessons !== undefined
          ? Number(pay.monthHeldLessons) || 0
          : Math.max(0, monthTotal - (Number(pay.remainingLessons) || 0));
        const monthLeft = Math.max(0, monthTotal - monthDone);

        const feeTypeSub = (grp && grp.feeType === 'per_lesson')
          ? `Dərs sayı ilə: ${pay.perLessonPrice || 10} AZN/dərs` 
          : `Aylıq: ${pay.feeAmount || 80} AZN (${pay.lessonsPerCycle || 8} dərs)`;

        return `
          <tr class="hover:bg-slate-50 transition">
            <td class="py-3 px-4 font-bold text-slate-800 flex items-center">
              <span class="w-7 h-7 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-xs mr-2">
                ${s.name.charAt(0)}
              </span>
              ${s.name}
            </td>
            <td class="py-3 px-4 text-slate-600">${groupName}</td>
            <td class="py-3 px-4">
              <span class="bg-indigo-50 text-indigo-700 font-mono font-bold px-2 py-0.5 rounded text-xs border border-indigo-200">
                ${s.username || s.studentCode}
              </span>
            </td>
            <td class="py-3 px-4 font-mono font-bold text-amber-700">
              ${s.password || s.pin}
            </td>
            <td class="py-3 px-4">
              <div class="text-slate-800 font-medium">${s.parentName || '-'}</div>
              <div class="text-slate-400 text-[11px]">${s.parentPhone || '-'}</div>
            </td>
            <td class="py-3 px-4">
              <div class="space-y-1">
                <div>${payBadge}</div>
                <div class="text-[10px] font-semibold text-indigo-700 mt-1">📅 Bu ay: ${monthDone}/${monthTotal} bitib${pay.inLesson ? ' · 🎥 dərs gedir' : ''} · ${monthLeft} qalıb</div>
                <div class="text-[10px] text-slate-500 font-medium">${feeTypeSub}</div>
                <div class="text-[10px] text-slate-400">Ödənilib: <span class="font-bold text-slate-700">${pay.totalAmountPaid || 0} AZN</span> (${pay.totalPaidLessons || 0} dərs)</div>
                <button onclick="openPaymentModal('${s.id}')" class="px-2 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold rounded text-[10px] inline-flex items-center gap-1 border border-indigo-200 transition">
                  💳 + Ödəniş Qəbul Et
                </button>
              </div>
            </td>
            <td class="py-3 px-4">
              <div class="flex items-center space-x-1">
                <input type="text" readonly value="${studentLink}" class="bg-slate-100 border border-slate-200 text-[11px] px-2 py-1 rounded w-32 text-slate-600 truncate">
                <button onclick="copyToClipboard('${studentLink}')" title="Linki Kopyala" class="p-1 hover:bg-slate-200 rounded text-slate-600">
                  📋
                </button>
              </div>
            </td>
            <td class="py-3 px-4 text-right">
              <a href="/parent.html?code=${s.studentCode}" target="_blank" class="text-xs text-indigo-600 hover:text-indigo-800 font-semibold underline">
                Valideyn Paneli →
              </a>
            </td>
            <td class="py-3 px-4 text-center">
              <button onclick="deleteStudent('${s.id}', '${s.name.replace(/'/g, "\\'")}')" title="Şagirdi Sil" class="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition font-bold">
                🗑️
              </button>
            </td>
          </tr>
        `;
      }).join('');

      if (reportSelect) {
        reportSelect.innerHTML = `<option value="__all__">Hamısı (bütün valideynlər)</option>` + currentStudents.map(s => 
          `<option value="${s.id}">${s.name} (${s.parentName || 'Valideyn'})</option>`
        ).join('');
      }

      if (window.lucide) lucide.createIcons();
    }
  } catch (e) {
    console.error("Şagirdlər xətası:", e);
  }
}

// -------------------------------------------------------------
// 6. İMTAHAN NƏTİCƏLƏRİ VƏ ƏLYAZMALAR
// -------------------------------------------------------------
// -------------------------------------------------------------
// 6. İMTAHAN NƏTİCƏLƏRİ, TAPŞIRIQ STATUSLARI VƏ ƏLYAZMALAR
// -------------------------------------------------------------
let resultsStatusFilter = 'all';

// Tapşırığın statusu: pending (başlamayıb) / active (davam edir) / completed (tamamlanıb)
function getAssignmentStatus(asg, expectedCount, submittedCount) {
  const deadlinePassed = asg.deadline ? new Date(asg.deadline).getTime() < Date.now() : false;
  if (expectedCount > 0 && submittedCount >= expectedCount) return 'completed';
  if (deadlinePassed) return submittedCount > 0 ? 'completed' : 'pending';
  if (submittedCount > 0) return 'active';
  return 'pending';
}

const ASSIGNMENT_STATUS_META = {
  active: { label: 'Aktiv', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: '🟢' },
  pending: { label: 'Təhvil gözləyir', cls: 'bg-amber-50 text-amber-800 border-amber-200', dot: '🟡' },
  completed: { label: 'Tamamlanıb', cls: 'bg-slate-100 text-slate-600 border-slate-200', dot: '⚪' }
};

function filterResultsByStatus(value) {
  resultsStatusFilter = value || 'all';
  loadResults();
}

async function loadResults() {
  if (!activeTeacher) return;
  try {
    const [asgRes, subRes, stRes] = await Promise.all([
      fetch(`/api/assignments?teacherId=${activeTeacher.id}`),
      fetch(`/api/teacher/submissions?teacherId=${activeTeacher.id}`),
      fetch(`/api/students?teacherId=${activeTeacher.id}`)
    ]);

    const asgData = await asgRes.json();
    const subData = await subRes.json();
    const stData = await stRes.json();

    teacherAssignments = asgData.assignments || [];
    teacherResults = subData.submissions || [];
    const allStudents = stData.students || [];

    // Hər tapşırıq üçün gözlənilən şagird sayı, təhvil sayı və status
    const counts = {};
    teacherAssignments.forEach(asg => {
      const expected = allStudents.filter(s => !asg.groupId || s.groupId === asg.groupId).length;
      const submitted = teacherResults.filter(r => r.assignment && r.assignment.id === asg.id).length;
      counts[asg.id] = { expected, submitted, status: getAssignmentStatus(asg, expected, submitted) };
    });

    renderAssignmentStatusCards(counts);
    renderResultsTable(counts);
  } catch (e) {
    console.error("Nəticələr xətası:", e);
  }
}

function renderAssignmentStatusCards(counts) {
  const container = document.getElementById('assignmentsStatusList');
  if (!container) return;

  if (teacherAssignments.length === 0) {
    container.innerHTML = `<p class="text-xs text-slate-400 py-4 text-center">Hələ tapşırıq yaradılmayıb. "Fotodan Test Yarat" bölməsindən ilk tapşırığı göndərin.</p>`;
    return;
  }

  container.innerHTML = teacherAssignments.map(asg => {
    const c = counts[asg.id] || { expected: 0, submitted: 0, status: 'pending' };
    const meta = ASSIGNMENT_STATUS_META[c.status];
    const created = asg.createdAt
      ? new Date(asg.createdAt).toLocaleString('az-AZ', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
      : '—';
    const deadline = asg.deadline ? new Date(asg.deadline).toLocaleDateString('az-AZ') : '—';

    return `
      <div class="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/60 space-y-1.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <h4 class="text-xs font-bold text-slate-900 truncate">${asg.title}</h4>
            <p class="text-[10px] text-slate-500">${asg.topic || 'Mövzu'} · ${(asg.questions || []).length} sual · ${asg.timeMode === 'timed' ? (asg.timeLimitMinutes || 5) + ' dəq taymer' : 'Sərbəst vaxt'}</p>
          </div>
          <span class="text-[10px] font-bold px-2 py-0.5 rounded-full border whitespace-nowrap ${meta.cls}">${meta.dot} ${meta.label}</span>
        </div>
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500">
          <span>👥 Təhvil: <strong class="text-slate-700">${c.submitted}/${c.expected}</strong></span>
          <span>🗓 Yaradılıb: <strong class="text-slate-700">${created}</strong></span>
          <span>⏳ Son tarix: <strong class="text-slate-700">${deadline}</strong></span>
          ${asg.resultsPublished
            ? '<span class="text-emerald-700 font-bold">✓ Nəticələr açıq</span>'
            : '<span class="text-amber-700 font-bold">● Nəticələr gizli</span>'}
        </div>
      </div>
    `;
  }).join('');
}

function renderResultsTable(counts) {
  const tbody = document.getElementById('resultsTableBody');
  if (!tbody) return;

  const visibleAssignments = teacherAssignments.filter(asg => {
    if (resultsStatusFilter === 'all') return true;
    return counts[asg.id] && counts[asg.id].status === resultsStatusFilter;
  });

  const rows = [];
  visibleAssignments.forEach(asg => {
    const meta = ASSIGNMENT_STATUS_META[(counts[asg.id] || {}).status || 'pending'];
    const asgResults = teacherResults.filter(r => r.assignment && r.assignment.id === asg.id);

    if (asgResults.length === 0) {
      rows.push(`
        <tr class="bg-slate-50/40">
          <td class="py-3 px-4 text-slate-400" colspan="7">
            <span class="text-[10px] font-bold px-2 py-0.5 rounded-full border ${meta.cls} mr-2">${meta.label}</span>
            "${asg.title}" üzrə hələ heç bir şagird təhvil verməyib.
          </td>
        </tr>
      `);
      return;
    }

    asgResults.forEach(r => {
      const sub = r.submission || {};
      const student = r.student || { name: 'Şagird' };
      const det = sub.detailedAnalytics || {};
      const mood = (sub.psychologicalStatus && sub.psychologicalStatus.moodLabel) || det.paceCategory || '—';
      const hasHw = sub.handwritingImages && Object.keys(sub.handwritingImages).length > 0;
      const submittedAt = sub.submittedAt
        ? new Date(sub.submittedAt).toLocaleString('az-AZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
        : '—';

      rows.push(`
        <tr class="hover:bg-slate-50 transition">
          <td class="py-3 px-4 font-bold text-slate-800">${student.name}</td>
          <td class="py-3 px-4 text-slate-600">
            <div class="flex items-center gap-1.5">
              <span class="text-[10px] font-bold px-1.5 py-0.5 rounded border ${meta.cls}">${meta.label}</span>
              <span class="truncate max-w-[220px]">${asg.title}</span>
            </div>
            <span class="text-[10px] text-slate-400">Təhvil: ${submittedAt}</span>
          </td>
          <td class="py-3 px-4">
            <span class="inline-flex items-center px-2 py-0.5 rounded text-xs font-bold ${(sub.percentage || 0) >= 80 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}">
              ${sub.score ?? 0}/${sub.maxScore ?? 0} (${sub.percentage || 0}%)
            </span>
          </td>
          <td class="py-3 px-4 text-slate-700 font-mono font-bold text-xs">${sub.durationMinutes || 0} dəq</td>
          <td class="py-3 px-4">
            <span class="bg-indigo-50 text-indigo-700 px-2 py-1 rounded text-[11px] font-semibold border border-indigo-100">${mood}</span>
          </td>
          <td class="py-3 px-4">
            ${hasHw
              ? `<button onclick="viewSubmissionHandwriting('${sub.id}')" class="px-2.5 py-1 bg-violet-50 text-violet-700 border border-violet-200 hover:bg-violet-100 rounded-lg text-xs font-bold transition">✍️ Əlyazmaya Bax</button>`
              : `<span class="text-slate-400 text-xs">Yalnız test</span>`}
          </td>
          <td class="py-3 px-4 text-slate-600 max-w-xs truncate" title="${(sub.aiFeedback || '').replace(/"/g, '&quot;')}">${sub.aiFeedback || '—'}</td>
        </tr>
      `);
    });
  });

  tbody.innerHTML = rows.length > 0
    ? rows.join('')
    : `<tr><td colspan="7" class="py-8 text-center text-xs text-slate-400">Bu statusda tapşırıq/nəticə yoxdur.</td></tr>`;
}

function viewSubmissionHandwriting(subId) {
  const item = (teacherResults || []).find(r => r.submission && r.submission.id === subId);
  if (!item) return;

  const images = item.submission.handwritingImages || {};
  const firstKey = Object.keys(images)[0];
  const studentName = (item.student && item.student.name) || 'Şagird';

  document.getElementById('handwritingModalTitle').innerText = `${studentName} — Dəftər və Əlyazma Həlli`;
  const container = document.getElementById('handwritingModalContent');

  if (!firstKey) {
    container.innerHTML = `<p class="text-xs text-slate-500">Bu təhvil üçün əlyazma şəkli saxlanmayıb.</p>`;
  } else {
    container.innerHTML = Object.entries(images).map(([qId, data]) => `
      <div class="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
        <span class="text-[11px] font-bold text-slate-600">Sual: ${qId}</span>
        <img src="${data}" alt="Əlyazma" class="w-full rounded-xl border border-slate-300 bg-white object-contain max-h-80">
      </div>
    `).join('');
  }

  document.getElementById('handwritingModal').classList.remove('hidden');
}

function viewHandwriting(studentName) {
  document.getElementById('handwritingModalTitle').innerText = `${studentName} — Dəftər və Əlyazma Həlli`;
  const container = document.getElementById('handwritingModalContent');
  container.innerHTML = `
    <div class="p-4 bg-slate-50 rounded-2xl border border-slate-200 text-center space-y-3">
      <p class="text-xs text-slate-600">Şagirdin vərəqdə həll edib yüklədiyi qaralama səhifəsi və ya ekrandakı rəqəmsal əlyazması:</p>
      <div class="p-4 bg-white rounded-xl border border-slate-300 font-mono text-left text-sm text-slate-800 leading-relaxed shadow-sm">
        <strong>Sual 35 həll gedişatı:</strong><br>
        1) 32 -> 3 + 2 = 5 (+ 2) = 7<br>
        2) 43 -> 4 + 3 = 7 (+ 4) = 11<br>
        3) 57 -> 5 + 7 = 12<br>
        12 - 4 = 8.<br>
        <strong>Cavab: 8 (Variant D)</strong>
      </div>
      <span class="inline-block text-[11px] text-emerald-700 font-bold bg-emerald-50 px-3 py-1 rounded-full border border-emerald-200">
        ✓ Süni İntellekt əlyazmadan 'D' cavabını oxuyaraq 10/10 bal təyin etdi
      </span>
    </div>
  `;
  document.getElementById('handwritingModal').classList.remove('hidden');
}

function closeHandwritingModal() {
  document.getElementById('handwritingModal').classList.add('hidden');
}

// -------------------------------------------------------------
// 7. ÇAT
// -------------------------------------------------------------
async function initChatTab() {
  const channelsList = document.getElementById('chatChannelsList');
  channelsList.innerHTML = '';

  currentGroups.forEach(g => {
    channelsList.innerHTML += `
      <div onclick="selectChatChannel('group', '${g.id}', '${g.name}')" class="p-3 hover:bg-white cursor-pointer transition flex items-center space-x-3">
        <div class="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-xs">
          👥
        </div>
        <div class="flex-1 min-w-0">
          <h5 class="text-xs font-bold text-slate-800 truncate">${g.name}</h5>
          <p class="text-[10px] text-slate-400">Ümumi qrup müzakirəsi</p>
        </div>
      </div>
    `;
  });

  currentStudents.forEach(s => {
    channelsList.innerHTML += `
      <div onclick="selectChatChannel('student', '${s.id}', '${s.name}')" class="p-3 hover:bg-white cursor-pointer transition flex items-center space-x-3">
        <div class="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-xs">
          🧑‍🎓
        </div>
        <div class="flex-1 min-w-0">
          <h5 class="text-xs font-bold text-slate-800 truncate">${s.name}</h5>
          <p class="text-[10px] text-slate-400">Fərdi sual-cavab</p>
        </div>
      </div>
    `;
  });

  if (currentGroups.length > 0) {
    selectChatChannel('group', currentGroups[0].id, currentGroups[0].name);
  }
}

async function openChatWithGroup(groupId, groupName) {
  switchTab('tab-classroom');
  const groupSelect = document.getElementById('classroomGroupSelect');
  if (groupSelect) {
    groupSelect.value = groupId;
    await loadClassroomPanel();
  }
}

async function selectChatChannel(type, id, name) {
  currentChatTarget = { type, id, name };
  document.getElementById('currentChatTitle').innerText = name;
  document.getElementById('currentChatSubtitle').innerText = type === 'group' ? 'Qrup Elanları və Çat' : 'Şagirdlə Fərdi Yazışma';
  await loadChatMessages();
}

async function loadChatMessages() {
  if (!activeTeacher) return;
  const container = document.getElementById('chatMessagesArea');
  try {
    let url = `/api/messages?teacherId=${activeTeacher.id}`;
    if (currentChatTarget.type === 'group') {
      url += `&groupId=${currentChatTarget.id}`;
    } else {
      url += `&studentId=${currentChatTarget.id}`;
    }

    const res = await fetch(url);
    const data = await res.json();

    if (data.success && data.messages.length > 0) {
      container.innerHTML = data.messages.map(m => {
        const isMe = m.sender === 'teacher';
        return `
          <div class="flex flex-col ${isMe ? 'items-end' : 'items-start'}">
            <div class="flex items-center space-x-1 mb-0.5">
              <span class="text-[10px] font-bold ${m.sender === 'parent' ? 'text-amber-700' : 'text-slate-500'}">${m.sender === 'parent' ? '👨‍👩‍👧 ' + m.senderName : m.senderName}</span>
              <span class="text-[9px] text-slate-400">${new Date(m.createdAt).toLocaleTimeString('az-AZ', { hour: '2-digit', minute: '2-digit' })}</span>
            </div>
            <div class="max-w-md p-3 rounded-2xl text-xs ${isMe ? 'bg-indigo-600 text-white rounded-br-none' : (m.sender === 'parent' ? 'bg-amber-50 text-amber-900 border border-amber-200 rounded-bl-none' : 'bg-slate-100 text-slate-800 rounded-bl-none')} shadow-sm">
              ${m.text}
            </div>
          </div>
        `;
      }).join('');
      container.scrollTop = container.scrollHeight;
    } else {
      container.innerHTML = `<div class="py-20 text-center text-slate-400 text-xs">Bu otaqda hələ mesaj yoxdur. İlk mesajı siz yazın!</div>`;
    }
  } catch (e) {
    console.error("Mesajlar xətası:", e);
  }
}

async function sendChatMessage() {
  const input = document.getElementById('chatInputText');
  const text = input.value.trim();
  if (!text || !currentChatTarget.id || !activeTeacher) return;

  try {
    const payload = {
      teacherId: activeTeacher.id,
      groupId: currentChatTarget.type === 'group' ? currentChatTarget.id : null,
      studentId: currentChatTarget.type === 'student' ? currentChatTarget.id : null,
      sender: 'teacher',
      senderName: activeTeacher.name,
      text
    };

    const res = await fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await res.json();
    if (data.success) {
      input.value = '';
      await loadChatMessages();
    }
  } catch (e) {
    alert("Mesaj göndərilmədi: " + e.message);
  }
}

// -------------------------------------------------------------
// 8. VALİDEYNƏ WHATSAPP
// -------------------------------------------------------------
async function generateReportPreview() {
  const studentSelect = document.getElementById('reportStudentSelect');
  if (!studentSelect || !studentSelect.value || !activeTeacher) return;

  if (studentSelect.value === '__all__') {
    const box = document.getElementById('reportPreviewBox');
    if (box) box.value = 'Hamısı seçilib.\n\n“Göndər”ə basanda bütün valideynlərə hər şagird üçün fərdi standart hesabat hazırlanacaq və göndərmək üçün siyahı açılacaq.';
    window.currentReportWaUrl = null;
    return;
  }

  const studentId = studentSelect.value;
  try {
    const res = await fetch(`/api/reports/whatsapp?teacherId=${activeTeacher.id}&studentId=${studentId}`);
    const data = await res.json();
    if (data.success) {
      const box = document.getElementById('reportPreviewBox');
      if (box) box.value = data.previewText;
      window.currentReportWaUrl = data.waUrl;

      const student = currentStudents.find(s => s.id === studentId);
      if (student) {
        document.getElementById('parentLiveLink').value = `${window.location.origin}/parent.html?code=${student.studentCode}`;
      }
    }
  } catch (e) {
    console.error("WhatsApp xətası:", e);
  }
}

function sendReport() {
  const studentSelect = document.getElementById('reportStudentSelect');
  if (!studentSelect || !studentSelect.value) return alert('Əvvəlcə şagird seçin.');

  if (studentSelect.value === '__all__') return sendGroupReports();
  sendEditedWhatsApp();
}

function sendEditedWhatsApp() {
  const box = document.getElementById('reportPreviewBox');
  const text = box ? box.value : '';
  const match = String(window.currentReportWaUrl || '').match(/wa\.me\/(\d+)/);
  if (!match) return alert('Valideyn telefonu tapılmadı.');

  window.open(`https://wa.me/${match[1]}?text=${encodeURIComponent(text)}`, '_blank');
}

async function sendGroupReports() {
  const studentSelect = document.getElementById('reportStudentSelect');
  if (!studentSelect || !studentSelect.value) return alert('Əvvəlcə şagird seçin.');

  const selectedValue = studentSelect.value;
  const groupValue = document.getElementById('reportGroupSelect') ? document.getElementById('reportGroupSelect').value : 'all';
  let groupStudents;

  if (selectedValue === '__all__') {
    groupStudents = groupValue === 'all' ? currentStudents.slice() : currentStudents.filter(s => s.groupId === groupValue);
  } else {
    const selected = currentStudents.find(s => s.id === selectedValue);
    if (!selected) return alert('Şagird tapılmadı.');
    groupStudents = currentStudents.filter(s => s.groupId === selected.groupId);
  }

  if (!groupStudents.length) return alert('Şagird yoxdur.');

  const rows = [];
  for (const s of groupStudents) {
    try {
      const res = await fetch(`/api/reports/whatsapp?teacherId=${activeTeacher.id}&studentId=${s.id}`);
      const data = await res.json();
      if (data.success && data.waUrl) {
        rows.push({ name: s.name, waUrl: data.waUrl });
      }
    } catch (e) { /* keç */ }
  }

  if (!rows.length) return alert('Hesabat hazırlana bilmədi.');

  const old = document.getElementById('groupReportModal');
  if (old) old.remove();

  const wrap = document.createElement('div');
  wrap.id = 'groupReportModal';
  wrap.className = 'fixed inset-0 z-[999] bg-slate-900/40 flex items-center justify-center p-4';
  wrap.onclick = (e) => { if (e.target === wrap) wrap.remove(); };
  wrap.innerHTML = `
    <div class="bg-white w-full max-w-lg rounded-3xl shadow-2xl border border-slate-200 p-4 max-h-[85vh] overflow-y-auto">
      <div class="flex items-center justify-between mb-2">
        <h3 class="text-sm font-bold text-slate-900">👥 Qrupun valideynlərinə göndər</h3>
        <button onclick="document.getElementById('groupReportModal')?.remove()" class="px-2 py-1 bg-slate-100 rounded-lg text-xs font-bold">Bağla</button>
      </div>
      <p class="text-[11px] text-slate-500 mb-3">${rows.length} valideyn üçün standart hesabat hazırdır. Hər biri üçün “Göndər”ə bas.</p>
      <div class="space-y-1.5">
        ${rows.map(r => `
          <div class="flex items-center justify-between gap-2 p-2 rounded-xl border border-slate-200">
            <span class="text-xs font-bold text-slate-700">${r.name}</span>
            <a href="${r.waUrl}" target="_blank" class="px-3 py-1.5 bg-emerald-600 text-white rounded-lg text-[11px] font-bold">Göndər</a>
          </div>`).join('')}
      </div>
    </div>`;
  document.body.appendChild(wrap);
}

function copyParentLink() {
  const input = document.getElementById('parentLiveLink');
  copyToClipboard(input.value);
}

function copyToClipboard(text) {
  navigator.clipboard.writeText(text);
  alert("Link kopyalandı:\n" + text);
}

// -------------------------------------------------------------
// 9. QRUP VƏ ŞAGİRD MODALLARI
// -------------------------------------------------------------
function openNewGroupModal() {
  // Reset form
  document.getElementById('modalGroupName').value = '';
  document.querySelectorAll('input[name="groupDays"]').forEach(cb => cb.checked = false);
  document.getElementById('groupIndividualTimesList').innerHTML =
    '<p class="text-[11px] text-slate-400 text-center py-2">Zəhmət olmasa yuxarıdan ən azı bir dərs günü seçin.</p>';
  document.getElementById('feeMonthlyBox').classList.remove('hidden');
  document.getElementById('feePerLessonBox').classList.add('hidden');
  document.querySelector('input[name="modalGroupFeeType"][value="monthly"]').checked = true;
  document.getElementById('modalGroupFeeAmount').value = '80';
  document.getElementById('modalLessonCount').value = '8';
  document.getElementById('modalLessonFeeAmount').value = '80';
  updateLessonSummary();

  const addrEl = document.getElementById('groupProfileAddress');
  if (addrEl) addrEl.innerText = activeTeacher.address || 'Profilinizdə ünvan qeyd olunmayıb';

  const areaEl = document.getElementById('modalGroupArea');
  if (areaEl) areaEl.value = activeTeacher.address || '';

  document.getElementById('newGroupModal').classList.remove('hidden');
  if (window.lucide) lucide.createIcons();
}

function closeNewGroupModal() {
  document.getElementById('newGroupModal').classList.add('hidden');
}

// Hər seçilən gün üçün fərdi saat picker-i dinamik çəkir (24 saatlıq xüsusi seçici)
function renderGroupSchedulePickers() {
  const checkedBoxes = Array.from(document.querySelectorAll('input[name="groupDays"]:checked'));
  const container = document.getElementById('groupIndividualTimesList');

  if (checkedBoxes.length === 0) {
    container.innerHTML = '<p class="text-[11px] text-slate-400 text-center py-2">Zəhmət olmasa yuxarıdan ən azı bir dərs günü seçin.</p>';
    return;
  }

  // Mövcud dəyərləri yadda saxla
  const existingValues = {};
  container.querySelectorAll('.day-hour-select, .day-min-select').forEach(sel => {
    const day = sel.dataset.day;
    if (!existingValues[day]) existingValues[day] = { h: '15', m: '00' };
    if (sel.classList.contains('day-hour-select')) existingValues[day].h = sel.value;
    if (sel.classList.contains('day-min-select')) existingValues[day].m = sel.value;
  });

  // 24 saatlıq saat seçenekləri (00-23)
  const hourOptions = Array.from({length: 24}, (_, i) => {
    const v = i.toString().padStart(2, '0');
    return `<option value="${v}">${v}</option>`;
  }).join('');

  // Dəqiqə seçenekləri (00, 05, 10, ... 55)
  const minOptions = Array.from({length: 12}, (_, i) => {
    const v = (i * 5).toString().padStart(2, '0');
    return `<option value="${v}">${v}</option>`;
  }).join('');

  container.innerHTML = checkedBoxes.map(cb => {
    const day = cb.value;
    const prevH = (existingValues[day] && existingValues[day].h) || '15';
    const prevM = (existingValues[day] && existingValues[day].m) || '00';

    return `
      <div class="flex items-center justify-between gap-2 px-2.5 py-2 bg-white rounded-xl border border-slate-200 shadow-xs">
        <span class="font-extrabold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-lg text-[11px] border border-indigo-100 w-16 text-center select-none">${day}</span>
        <div class="flex items-center space-x-1 flex-1 justify-end">
          <svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5 text-slate-400 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
          <select data-day="${day}"
            class="day-hour-select px-2 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs font-bold text-slate-800 bg-slate-50 cursor-pointer appearance-none text-center w-14">
            ${hourOptions}
          </select>
          <span class="font-extrabold text-slate-500 text-sm">:</span>
          <select data-day="${day}"
            class="day-min-select px-2 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs font-bold text-slate-800 bg-slate-50 cursor-pointer appearance-none text-center w-14">
            ${minOptions}
          </select>
        </div>
      </div>
    `;
  }).join('');

  // Əvvəlki dəyərləri seçilmiş vəziyyətə gətir
  container.querySelectorAll('.day-hour-select').forEach(sel => {
    const day = sel.dataset.day;
    const h = (existingValues[day] && existingValues[day].h) || '15';
    sel.value = h;
  });
  container.querySelectorAll('.day-min-select').forEach(sel => {
    const day = sel.dataset.day;
    const m = (existingValues[day] && existingValues[day].m) || '00';
    // Ən yaxın 5-lik dəqiqə tapılır
    const nearestMin = (Math.round(parseInt(m) / 5) * 5).toString().padStart(2, '0');
    sel.value = nearestMin;
  });
}

// Hamısına eyni saatı tətbiq et
function applySameTimeToAllDays() {
  const hourSels = document.querySelectorAll('.day-hour-select');
  const minSels  = document.querySelectorAll('.day-min-select');
  if (hourSels.length === 0) return;
  const firstH = hourSels[0].value;
  const firstM = minSels[0] ? minSels[0].value : '00';
  hourSels.forEach(s => s.value = firstH);
  minSels.forEach(s => s.value = firstM);
}

// Aylıq vs Dərs sayı panelini toggle edir
function toggleFeeInputs() {
  const feeType = document.querySelector('input[name="modalGroupFeeType"]:checked').value;
  const monthlyBox = document.getElementById('feeMonthlyBox');
  const perLessonBox = document.getElementById('feePerLessonBox');

  if (feeType === 'per_lesson') {
    monthlyBox.classList.add('hidden');
    perLessonBox.classList.remove('hidden');
  } else {
    monthlyBox.classList.remove('hidden');
    perLessonBox.classList.add('hidden');
  }
  updateLessonSummary();
}

// Dərs paketi hesabını yeniləyir (8 dərs = 80 AZN → 1 dərs = 10 AZN)
function updateLessonSummary() {
  const count = parseInt(document.getElementById('modalLessonCount')?.value) || 8;
  const total = parseFloat(document.getElementById('modalLessonFeeAmount')?.value) || 80;
  const perLesson = count > 0 ? (total / count).toFixed(2).replace(/\.00$/, '') : 0;
  const badge = document.getElementById('lessonSummaryBadge');
  if (badge) {
    badge.innerHTML = `
      <span>💡 Paket: <strong>${count} dərs = ${total} AZN</strong></span>
      <span class="text-amber-700 font-semibold">(1 dərs = ${perLesson} AZN)</span>
    `;
  }
}

async function saveNewGroup() {
  if (!activeTeacher) return;
  const name = document.getElementById('modalGroupName').value.trim();
  const feeType = document.querySelector('input[name="modalGroupFeeType"]:checked').value;

  // Seçilmiş günlər + hər günün öz saatı
  const checkedBoxes = Array.from(document.querySelectorAll('input[name="groupDays"]:checked'));
  const checkedDays = checkedBoxes.map(cb => cb.value);

  // Hər günün saatını oxu (xüsusi 24-saatlıq seçicidən)
  const daySchedules = {};
  const hourSels = document.querySelectorAll('.day-hour-select');
  const minSels  = document.querySelectorAll('.day-min-select');
  hourSels.forEach(sel => {
    const day = sel.dataset.day;
    if (!daySchedules[day]) daySchedules[day] = { h: '15', m: '00' };
    daySchedules[day].h = sel.value;
  });
  minSels.forEach(sel => {
    const day = sel.dataset.day;
    if (!daySchedules[day]) daySchedules[day] = { h: '15', m: '00' };
    daySchedules[day].m = sel.value;
  });

  // "HH:MM" formatına çevir
  const daySchedulesFormatted = {};
  Object.entries(daySchedules).forEach(([day, { h, m }]) => {
    daySchedulesFormatted[day] = `${h}:${m}`;
  });

  if (!name) {
    alert("Qrupun adı mütləqdir!");
    return;
  }
  if (checkedDays.length === 0) {
    alert("Zəhmət olmasa ən azı bir dərs günü seçin!");
    return;
  }

  // Ödəniş məlumatları
  let feeAmount, lessonCount, lessonDuration, perLessonPrice;

  if (feeType === 'per_lesson') {
    lessonCount = parseInt(document.getElementById('modalLessonCount').value) || 8;
    feeAmount = parseFloat(document.getElementById('modalLessonFeeAmount').value) || 80;
    lessonDuration = document.getElementById('modalLessonDuration').value;
    perLessonPrice = lessonCount > 0 ? Math.round(feeAmount / lessonCount * 100) / 100 : 0;
  } else {
    feeAmount = parseFloat(document.getElementById('modalGroupFeeAmount').value) || 80;
    lessonCount = null;
    lessonDuration = null;
    perLessonPrice = null;
  }

  // Cədvəl mətni yarat (hər gün öz saatı ilə)
  const scheduleText = checkedDays.map(d => `${d} — ${daySchedulesFormatted[d] || '15:00'}`).join(', ');

  const res = await fetch('/api/groups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      teacherId: activeTeacher.id,
      name,
      days: checkedDays,
      daySchedules: daySchedulesFormatted,
      time: Object.values(daySchedulesFormatted)[0] || '15:00',
      schedule: scheduleText,
      feeType,
      feeAmount,
      lessonCount,
      lessonDuration,
      perLessonPrice,
      maxStudents: Number(document.getElementById('modalGroupMaxStudents')?.value) || 8,
      area: (document.getElementById('modalGroupArea')?.value || activeTeacher.address || '').trim(),
      routes: (document.getElementById('modalGroupRoutes')?.value || '').trim(),
      lat: activeTeacher.lat !== undefined ? activeTeacher.lat : null,
      lng: activeTeacher.lng !== undefined ? activeTeacher.lng : null,
      isPublic: !!document.getElementById('modalGroupIsPublic')?.checked,
      paymentMode: document.getElementById('modalGroupPaymentMode')?.value || 'advance',
      paymentDueDay: Number(document.getElementById('modalGroupDueDay')?.value) || 5,
      courseId: document.getElementById('modalGroupCourse')?.value || null
    })
  });

  const data = await res.json();
  if (data.success) {
    closeNewGroupModal();
    await loadGroups();
  } else {
    alert("Qrup yaradılarkən xəta: " + (data.message || ''));
  }
}

let currentFoundStudent = null;

function openNewStudentModal() {
  document.getElementById('newStudentModal').classList.remove('hidden');
  populateStudentGroupSelects();
  switchStudentModalMode('find');
  document.getElementById('findStudentQueryInput').value = '';
  document.getElementById('foundStudentResultCard').classList.add('hidden');
  document.getElementById('enrollGroupSection').classList.add('hidden');
  currentFoundStudent = null;
  if (window.lucide) lucide.createIcons();
}

function closeNewStudentModal() {
  document.getElementById('newStudentModal').classList.add('hidden');
}

async function deleteStudent(studentId, studentName) {
  if (!confirm(`"${studentName}" adlı şagirdi qrupunuzdan silmək istədiyinizə əminsiniz?`)) return;
  try {
    const res = await fetch(`/api/students/${studentId}`, { method: 'DELETE' });
    const data = await res.json();
    if (data.success) {
      alert(`"${studentName}" uğurla silindi.`);
      await loadStudents();
      await loadGroups();
    }
  } catch (err) {
    alert("Xəta: " + err.message);
  }
}

function populateStudentGroupSelects() {
  const g1 = document.getElementById('modalStudentGroup');
  const g2 = document.getElementById('enrollStudentGroupSelect');
  const grps = currentGroups || [];
  const optionsHtml = grps.map(g => `<option value="${g.id}">${g.name} (${g.schedule || ''})</option>`).join('');
  if (g1) g1.innerHTML = optionsHtml || '<option value="">Qrup yoxdur</option>';
  if (g2) g2.innerHTML = optionsHtml || '<option value="">Qrup yoxdur</option>';
}

function switchStudentModalMode(mode) {
  const findView = document.getElementById('studentModeFind');
  const createView = document.getElementById('studentModeCreate');
  const tabFind = document.getElementById('tabBtnFindStudent');
  const tabCreate = document.getElementById('tabBtnCreateStudent');

  if (mode === 'find') {
    findView.classList.remove('hidden');
    createView.classList.add('hidden');
    tabFind.className = "py-2 text-xs font-bold rounded-lg bg-white text-indigo-700 shadow-sm transition flex items-center justify-center space-x-1";
    tabCreate.className = "py-2 text-xs font-bold rounded-lg text-slate-600 hover:text-slate-900 transition flex items-center justify-center space-x-1";
  } else {
    findView.classList.add('hidden');
    createView.classList.remove('hidden');
    tabCreate.className = "py-2 text-xs font-bold rounded-lg bg-white text-indigo-700 shadow-sm transition flex items-center justify-center space-x-1";
    tabFind.className = "py-2 text-xs font-bold rounded-lg text-slate-600 hover:text-slate-900 transition flex items-center justify-center space-x-1";
  }
  if (window.lucide) lucide.createIcons();
}

async function searchExistingStudent() {
  const q = (document.getElementById('findStudentQueryInput').value || '').trim();
  const resultCard = document.getElementById('foundStudentResultCard');
  const enrollSection = document.getElementById('enrollGroupSection');

  if (!q) {
    alert("Zəhmət olmasa şagirdin nikneymini, kodunu və ya telefon nömrəsini daxil edin!");
    return;
  }

  resultCard.classList.remove('hidden');
  resultCard.className = "p-3.5 rounded-xl border border-indigo-100 bg-indigo-50/50 text-xs text-indigo-700 font-semibold";
  resultCard.innerHTML = `<div class="flex items-center space-x-2"><span class="animate-spin">⏳</span><span>RepetitorAI sistemində axtarılır...</span></div>`;
  enrollSection.classList.add('hidden');
  currentFoundStudent = null;

  try {
    const res = await fetch(`/api/students/search?q=${encodeURIComponent(q)}`);
    const data = await res.json();

    if (data.success && data.found) {
      currentFoundStudent = data.student;
      const s = data.student;
      const teachersList = (data.teachersInfo || []).map(t => `<span class="bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded-md font-semibold text-[10px]">${t.subject}: ${t.teacherName}</span>`).join(' ') || 'İlk müəllim sizsiniz';

      resultCard.className = "p-3.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs space-y-2";
      resultCard.innerHTML = `
        <div class="flex items-center justify-between">
          <span class="font-extrabold text-emerald-800 flex items-center">
            <span class="mr-1.5">✅</span> Şagird RepetitorAI-da Tapıldı!
          </span>
          <span class="text-[10px] bg-emerald-200 text-emerald-900 font-mono px-2 py-0.5 rounded-md font-bold">@${s.username}</span>
        </div>
        <div class="space-y-1 text-[11px] text-slate-700 bg-white p-2.5 rounded-lg border border-emerald-100">
          <div><span class="font-bold text-slate-900">Ad, Soyad:</span> ${s.name}</div>
          <div><span class="font-bold text-slate-900">Valideyn:</span> ${s.parentName || 'Valideyn'} (${s.parentPhone || 'Əlaqə yoxdur'})</div>
          <div class="pt-1 flex items-center flex-wrap gap-1">
            <span class="font-bold text-slate-900">Mövcud Fənləri:</span> ${teachersList}
          </div>
        </div>
        <p class="text-[10px] text-emerald-700">Şagirdin vahid şifrəsi dəyişməz qalacaq. Sadəcə qrupunuzu seçib təsdiq edin.</p>
      `;

      enrollSection.classList.remove('hidden');
      if (window.lucide) lucide.createIcons();
    } else {
      resultCard.className = "p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs space-y-2";
      resultCard.innerHTML = `
        <div class="font-bold flex items-center">
          <span class="mr-1.5">⚠️</span> Bu məlumatla şagird tapılmadı!
        </div>
        <p class="text-[11px] text-amber-800">Şagird hələ heç bir müəllimdə qeydiyyatdan keçməyib. Zəhmət olmasa yuxarıdakı <strong>"Yeni Hesab Yarat"</strong> bölməsinə keçib ona RepetitorAI hesabı açın.</p>
        <button type="button" onclick="switchStudentModalMode('create')" class="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold text-[11px]">
          ➕ Yeni Hesab Yaratmaq üçün Klikləyin
        </button>
      `;
    }
  } catch (err) {
    resultCard.className = "p-3.5 rounded-xl border border-red-200 bg-red-50 text-red-700 text-xs";
    resultCard.innerText = "Axtarış zamanı xəta baş verdi: " + err.message;
  }
}

async function enrollFoundStudent() {
  if (!activeTeacher || !currentFoundStudent) return;
  const groupId = document.getElementById('enrollStudentGroupSelect').value;
  if (!groupId) {
    alert("Zəhmət olmasa şagirdin əlavə olunacağı qrupu seçin!");
    return;
  }

  try {
    const res = await fetch('/api/students/enroll-existing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teacherId: activeTeacher.id,
        groupId,
        studentUsername: currentFoundStudent.username,
        feeAmount: Number(document.getElementById('enrollStudentFee')?.value) || 0
      })
    });

    const data = await res.json();
    if (data.success) {
      alert(`🎉 Şagird (${currentFoundStudent.name}) uğurla qrupunuza əlavə edildi!\n\nŞagird öz mövcud nikneymi (@${currentFoundStudent.username}) və parolu ilə portala daxil olduqda artıq sizin fənni və tapşırıqlarınızı da görəcək!`);
      closeNewStudentModal();
      await loadStudents();
      await loadGroups();
    } else {
      alert("Xəta: " + (data.message || 'Şagird əlavə edilə bilmədi'));
    }
  } catch (err) {
    alert("Xəta baş verdi: " + err.message);
  }
}

function openNewStudentModalOld() { document.getElementById('newStudentModal').classList.remove('hidden'); }
function closeNewStudentModal() { document.getElementById('newStudentModal').classList.add('hidden'); }

async function saveNewStudent() {
  if (!activeTeacher) return;
  const name = document.getElementById('modalStudentName').value;
  const groupId = document.getElementById('modalStudentGroup').value;
  const username = document.getElementById('modalStudentUsername').value.trim();
  const password = document.getElementById('modalStudentPassword').value.trim();
  const parentName = document.getElementById('modalStudentParent').value;
  const parentPhone = document.getElementById('modalStudentPhone').value;
  const targetScore = document.getElementById('modalStudentTarget').value;

  if (!name) {
    alert("Şagirdin adı mütləqdir!");
    return;
  }

  const res = await fetch('/api/students', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      teacherId: activeTeacher.id,
      groupId,
      name,
      username,
      password,
      parentName,
      parentPhone,
      targetScore,
      feeAmount: Number(document.getElementById('modalStudentFeeAmount')?.value) || 0
    })
  });

  const data = await res.json();
  if (data.success) {
    alert(`🎉 Şagird uğurla əlavə edildi!\nNikneym: ${data.student.username}\nParol: ${data.student.password}\nŞagird portalı: ${window.location.origin}/student.html`);
    closeNewStudentModal();
    await loadStudents();
  } else {
    alert(data.message || 'Şagird yadda saxlanıla bilmədi.');
  }
}

function openChangePasswordModal() { document.getElementById('changePasswordModal').classList.remove('hidden'); }
function closeChangePasswordModal() { document.getElementById('changePasswordModal').classList.add('hidden'); }

async function saveNewPassword() {
  if (!activeTeacher) return;
  const newPassword = document.getElementById('modalNewPassword').value.trim();
  if (!newPassword || newPassword.length < 3) {
    alert("Şifrə ən azı 3 simvol olmalıdır!");
    return;
  }

  const res = await fetch('/api/teachers/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ teacherId: activeTeacher.id, newPassword })
  });

  const data = await res.json();
  if (data.success) {
    alert("Şifrəniz uğurla yeniləndi!");
    closeChangePasswordModal();
  }
}

// -------------------------------------------------------------
// DƏRS PANELİ & İZLƏMƏ MƏRKƏZİ (CLASSROOM & ATTENDANCE)
// -------------------------------------------------------------
let selectedClassroomId = null;
let currentClassroomStudents = [];
let currentClassroomAttendance = {};
let currentSelectedStudent = null;
let classroomDetailActiveTab = 'tasks';

async function initClassroomTab() {
  const groupSelect = document.getElementById('classroomGroupSelect');
  const dateInput = document.getElementById('classroomDateInput');

  if (dateInput && !dateInput.value) {
    dateInput.value = new Date().toISOString().slice(0, 10);
  }

  if (!currentGroups || currentGroups.length === 0) {
    await loadGroups();
  }

  const grps = currentGroups || [];
  if (groupSelect) {
    if (grps.length > 0) {
      groupSelect.innerHTML = grps.map(g => `<option value="${g.id}">${g.name}</option>`).join('');
      if (!groupSelect.value || !grps.some(g => g.id === groupSelect.value)) {
        groupSelect.value = grps[0].id;
      }
    } else {
      groupSelect.innerHTML = '<option value="">Heç bir qrup yoxdur</option>';
    }
  }

  await loadClassroomPanel();
}

async function loadClassroomPanel() {
  const groupSelect = document.getElementById('classroomGroupSelect');
  const dateInput = document.getElementById('classroomDateInput');
  const groupId = groupSelect ? groupSelect.value : null;
  const date = dateInput ? dateInput.value : new Date().toISOString().slice(0, 10);

  if (!groupId || !activeTeacher) return;
  selectedClassroomId = groupId;

  // 1. Qrupun şagirdləri, tapşırıqlar və təhvildər
  try {
    const [sRes, aRes, subRes, attRes] = await Promise.all([
      fetch(`/api/students?teacherId=${activeTeacher.id}&groupId=${groupId}`),
      fetch(`/api/assignments?teacherId=${activeTeacher.id}`),
      fetch(`/api/teacher/submissions?teacherId=${activeTeacher.id}`),
      fetch(`/api/attendance/${groupId}/${date}`)
    ]);

    const sData = await sRes.json();
    const aData = await aRes.json();
    const subData = await subRes.json();
    const attData = await attRes.json();

    currentClassroomStudents = sData.students || [];
    teacherAssignments = aData.assignments || [];
    teacherResults = subData.submissions || [];

    // 2. Davamiyyət qeydləri (online vs sinif)
    currentClassroomAttendance = {};
    (attData.records || []).forEach(r => {
      currentClassroomAttendance[r.studentId] = r.present ? (r.markedBy || 'teacher') : false;
    });

    // Online dərs düyməsinin vəziyyəti
    updateOnlineClassButtonUI(groupId);

    // 3. QR Kodu hazırla
    prepareQRCode(groupId, date);

    // 4. Statistika və Şagird siyahısını render et
    renderClassroomStudentList();

    // Əgər şagirdlər varsa və heç biri seçilməyibsə, birincini avtomatik seç
    if (currentClassroomStudents.length > 0 && (!currentSelectedStudent || !currentClassroomStudents.some(s => s.id === currentSelectedStudent.id))) {
      selectClassroomStudent(currentClassroomStudents[0].id);
    }
  } catch (err) {
    console.error("Classroom panel yüklenərkən xəta:", err);
  }
}

async function prepareQRCode(groupId, date) {
  const qrArea = document.getElementById('qrCodeArea');
  const qrBtn = document.getElementById('qrToggleBtn');
  const qrImg = document.getElementById('qrCodeImg');
  const qrUrlText = document.getElementById('qrCodeUrlText');

  if (!qrBtn) return;
  qrBtn.classList.remove('hidden');

  try {
    const res = await fetch(`/api/attendance/qr-token/${groupId}/${date}`);
    const data = await res.json();
    if (data.success && data.url) {
      const qrApiUrl = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(data.url)}`;
      qrImg.src = qrApiUrl;
      qrUrlText.innerText = data.url;
    }
  } catch (e) {
    console.error("QR xətası:", e);
  }
}

function toggleQRCode() {
  const qrArea = document.getElementById('qrCodeArea');
  if (qrArea) qrArea.classList.toggle('hidden');
}

function renderClassroomStudentList() {
  const list = document.getElementById('classroomStudentList');
  const statText = document.getElementById('attendanceStatText');
  const badgesContainer = document.getElementById('classroomStatsBadges');

  if (!list) return;

  const total = currentClassroomStudents.length;
  const presentCount = currentClassroomStudents.filter(s => currentClassroomAttendance[s.id]).length;

  if (statText) {
    statText.innerText = `${total} şagirddən ${presentCount}-i dərsdədir`;
  }

  if (badgesContainer) {
    badgesContainer.innerHTML = `
      <span class="text-xs font-bold px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl">
        📍 Dərsdə: ${presentCount}
      </span>
      <span class="text-xs font-bold px-2.5 py-1 bg-slate-100 text-slate-600 rounded-xl">
        Qrup: ${total} şagird
      </span>
    `;
  }

  if (total === 0) {
    list.innerHTML = `<div class="p-6 text-center text-xs text-slate-400">Bu qrupda hələ şagird yoxdur.</div>`;
    return;
  }

  list.innerHTML = currentClassroomStudents.map(s => {
    const attState = currentClassroomAttendance[s.id];
    const isPresent = !!attState;
    const isOnline = attState === 'online';
    const isSelected = currentSelectedStudent && currentSelectedStudent.id === s.id;

    // Şagirdin təhvil etdiyi tapşırıq sayı
    const subs = teacherResults.filter(r => r.student && (r.student.id === s.id || r.student.name === s.name));
    const asgCount = teacherAssignments.filter(a => a.groupId === selectedClassroomId || !a.groupId).length;

    return `
      <div onclick="selectClassroomStudent('${s.id}')" class="p-3.5 hover:bg-slate-50 cursor-pointer transition flex items-center justify-between ${isSelected ? 'bg-indigo-50/70 border-l-4 border-indigo-600' : ''}">
        <div class="flex items-center space-x-2.5 min-w-0">
          <div class="w-8 h-8 rounded-xl ${isPresent ? (isOnline ? 'bg-indigo-600 text-white' : 'bg-emerald-600 text-white') : 'bg-slate-200 text-slate-600'} flex items-center justify-center font-bold text-xs flex-shrink-0">
            ${s.name.charAt(0)}
          </div>
          <div class="min-w-0">
            <h4 class="text-xs font-bold text-slate-900 truncate">${s.name}</h4>
            <div class="flex items-center space-x-1.5 text-[10px] text-slate-400">
              <span>📋 ${subs.length}/${asgCount} tapşırıq</span>
              <span>•</span>
              <span class="${isPresent ? (isOnline ? 'text-indigo-600 font-bold' : 'text-emerald-600 font-bold') : 'text-slate-400'}">
                ${isOnline ? '💻 Online' : (isPresent ? '📍 Sinifdə' : '🏠 Qeyb')}
              </span>
            </div>
          </div>
        </div>

        <div class="flex items-center space-x-1" onclick="event.stopPropagation()">
          <button onclick="toggleAttendance('${s.id}', ${!isPresent})" class="px-2 py-1 rounded-lg text-[10px] font-bold transition ${isPresent ? 'bg-emerald-100 text-emerald-800 hover:bg-red-50 hover:text-red-700' : 'bg-slate-100 text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 border border-slate-200'}" title="İnterneti yoxdursa əl ilə təsdiq et">
            ${isPresent ? '✓ Gəldi' : '+ Qeyd Et'}
          </button>
        </div>
      </div>
    `;
  }).join('');
}

async function toggleAttendance(studentId, present) {
  const dateInput = document.getElementById('classroomDateInput');
  const date = dateInput ? dateInput.value : new Date().toISOString().slice(0, 10);

  try {
    const res = await fetch('/api/attendance/mark', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        groupId: selectedClassroomId,
        studentId,
        date,
        present
      })
    });
    const data = await res.json();
    if (data.success) {
      currentClassroomAttendance[studentId] = present;
      renderClassroomStudentList();
      if (currentSelectedStudent && currentSelectedStudent.id === studentId) {
        updateDetailAttendanceBadge(present);
      }
    }
  } catch (e) {
    alert("Davamiyyət qeyd edilərkən xəta: " + e.message);
  }
}

async function selectClassroomStudent(studentId) {
  currentSelectedStudent = currentClassroomStudents.find(s => s.id === studentId);
  if (!currentSelectedStudent) return;

  renderClassroomStudentList();

  const emptyEl = document.getElementById('classroomDetailEmpty');
  const headerEl = document.getElementById('classroomDetailHeader');
  const tasksEl = document.getElementById('classroomDetailTasks');
  const chatEl = document.getElementById('classroomDetailChat');

  if (emptyEl) emptyEl.classList.add('hidden');
  if (headerEl) headerEl.classList.remove('hidden');

  // Başlığı doldur
  document.getElementById('detailStudentAvatar').innerText = currentSelectedStudent.name.charAt(0);
  document.getElementById('detailStudentName').innerText = `${currentSelectedStudent.name} (@${currentSelectedStudent.username || currentSelectedStudent.studentCode})`;
  document.getElementById('detailOnlineStatus').innerHTML = `<span class="text-emerald-600 font-bold">● Aktiv</span>`;

  const monthEl = document.getElementById('detailMonthStats');
  if (monthEl) {
    const pay = currentSelectedStudent.paymentStatus || {};
    const total = Number(pay.monthTotalLessons) || Number(pay.lessonsPerCycle) || 8;
    const done = pay.monthTotalLessons !== undefined && pay.monthTotalLessons !== null
      ? Number(pay.monthHeldLessons) || 0
      : Math.max(0, total - (Number(pay.remainingLessons) || 0));
    const left = Math.max(0, total - done);
    monthEl.innerHTML = `📅 Bu ay: ${done}/${total} bitib${pay.inLesson ? ' · 🎥 dərs gedir' : ''} · ${left} qalıb`;
  }

  const isPresent = !!currentClassroomAttendance[currentSelectedStudent.id];
  updateDetailAttendanceBadge(isPresent);

  // Default olaraq tasks tabını aç
  switchDetailTab(classroomDetailActiveTab);
}

function updateDetailAttendanceBadge(isPresent) {
  const el = document.getElementById('detailAttendStatus');
  if (!el) return;
  if (isPresent) {
    el.innerHTML = `<span class="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-bold">📍 Dərsdədir</span>`;
  } else {
    el.innerHTML = `<span class="bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full font-bold">🏠 Gəlməyib</span>`;
  }
}

function switchDetailTab(tab) {
  classroomDetailActiveTab = tab;
  const btnTasks = document.getElementById('detailTabTasks');
  const btnChat = document.getElementById('detailTabChat');
  const paneTasks = document.getElementById('classroomDetailTasks');
  const paneChat = document.getElementById('classroomDetailChat');

  if (tab === 'tasks') {
    if (btnTasks) btnTasks.className = "detail-tab-btn px-3 py-1.5 rounded-lg text-xs font-semibold bg-white text-indigo-700 shadow-sm";
    if (btnChat) btnChat.className = "detail-tab-btn px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600";
    if (paneTasks) paneTasks.classList.remove('hidden');
    if (paneChat) paneChat.classList.add('hidden');
    renderStudentTasksDetail();
  } else {
    if (btnChat) btnChat.className = "detail-tab-btn px-3 py-1.5 rounded-lg text-xs font-semibold bg-white text-indigo-700 shadow-sm";
    if (btnTasks) btnTasks.className = "detail-tab-btn px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600";
    if (paneChat) paneChat.classList.remove('hidden');
    if (paneTasks) paneTasks.classList.add('hidden');
    loadClassroomChatMessages();
  }
}

function renderStudentTasksDetail() {
  const container = document.getElementById('tasksContent');
  if (!container || !currentSelectedStudent) return;

  // Qrupa aid olan tapşırıqlar
  const asgs = teacherAssignments.filter(a => a.groupId === selectedClassroomId || !a.groupId);
  const subs = teacherResults.filter(r => r.student && (r.student.id === currentSelectedStudent.id || r.student.name === currentSelectedStudent.name));

  if (asgs.length === 0) {
    container.innerHTML = `<div class="p-8 text-center text-xs text-slate-400">Bu qrup üçün hələ tapşırıq yaradılmayıb.</div>`;
    return;
  }

  const dayKey = (d) => {
    const x = new Date(d);
    return isNaN(x.getTime()) ? '' : x.toISOString().slice(0, 10);
  };
  const todayKey = new Date().toISOString().slice(0, 10);
  const yesterdayKey = new Date(Date.now() - 864e5).toISOString().slice(0, 10);

  const groupLabel = (d) => {
    const k = dayKey(d);
    if (!k) return 'Tarix yoxdur';
    if (k === todayKey) return 'Bu gün';
    if (k === yesterdayKey) return 'Dünən';
    return new Date(d).toLocaleDateString('az-AZ');
  };

  const sorted = [...asgs].sort((a, b) =>
    new Date(b.createdAt || b.date || 0) - new Date(a.createdAt || a.date || 0)
  );

  const grouped = {};
  sorted.forEach(a => {
    const label = groupLabel(a.createdAt || a.date);
    if (!grouped[label]) grouped[label] = [];
    grouped[label].push(a);
  });

  container.innerHTML = Object.entries(grouped).map(([label, items]) => `
    <div class="space-y-2">
      <div class="text-[11px] font-extrabold text-slate-500 uppercase tracking-wide pt-1">${label}</div>
      ${items.map(a => {
        const assignmentSubs = teacherResults.filter(r => r.assignment && r.assignment.id === a.id && r.submission);
        const uniqueSubs = [];
        const seenStudents = new Set();
        assignmentSubs.forEach(r => {
          const sid = r.student && (r.student.id || r.student.name);
          if (sid && !seenStudents.has(sid)) { seenStudents.add(sid); uniqueSubs.push(r); }
        });

        const totalStudents = currentStudents.filter(s => s.groupId === a.groupId).length;
        const doneCount = uniqueSubs.length;
        const isPublished = !!a.resultsPublished;
        const firstName = uniqueSubs[0] ? uniqueSubs[0].student.name : '';

        const avgPct = doneCount
          ? Math.round(uniqueSubs.reduce((acc, r) => acc + (Number(r.submission.percentage) || 0), 0) / doneCount)
          : null;

        let classLabel = '—';
        let classCls = 'bg-slate-200 text-slate-600';
        if (avgPct !== null) {
          if (avgPct < 15) { classLabel = 'Berbad'; classCls = 'bg-rose-200 text-rose-900'; }
          else if (avgPct < 25) { classLabel = 'Pis'; classCls = 'bg-rose-100 text-rose-800'; }
          else if (avgPct < 40) { classLabel = 'Aşağı'; classCls = 'bg-orange-100 text-orange-800'; }
          else if (avgPct < 60) { classLabel = 'Orta'; classCls = 'bg-amber-100 text-amber-800'; }
          else if (avgPct < 80) { classLabel = 'Yaxşı'; classCls = 'bg-emerald-100 text-emerald-800'; }
          else if (avgPct < 95) { classLabel = 'Əla'; classCls = 'bg-emerald-200 text-emerald-900'; }
          else { classLabel = 'Yüksək səviyyədə'; classCls = 'bg-emerald-300 text-emerald-950'; }
        }

        return `
          <div class="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-indigo-300 transition">
            <div>
              <div class="flex items-center space-x-2 flex-wrap gap-1">
                <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${doneCount > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">
                  ${doneCount > 0 ? `✓ ${doneCount}/${totalStudents} təhvil verib` : '⏳ Hələ təhvil verilməyib'}
                </span>
                <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${classCls}">
                  ${avgPct === null ? 'Nəticə yoxdur' : `${classLabel} (${avgPct}%)`}
                </span>
                <span class="text-[10px] font-bold text-slate-400 uppercase">${a.topic || 'Mövzu'}</span>
                <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${isPublished ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-200 text-slate-600'}">
                  ${isPublished ? '👁️ Cavablar Açıqdır' : '🔒 Cavablar Gizlidir'}
                </span>
              </div>
              <h4 class="text-xs font-bold text-slate-900 mt-1">${a.title}</h4>
              <div class="text-[10px] text-slate-400 mt-1">📅 ${a.createdAt || a.date ? new Date(a.createdAt || a.date).toLocaleDateString('az-AZ') : '—'}</div>
              ${doneCount > 0 ? `<div class="text-[11px] text-slate-600 mt-1">İlk təhvil verən: <b>${firstName}</b></div>` : ''}
            </div>
            <div class="flex items-center space-x-2 flex-shrink-0">
              <button onclick="togglePublishResults('${a.id}', ${!isPublished})" class="px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${isPublished ? 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200' : 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700 shadow-sm'}" title="${isPublished ? 'Cavabları yenidən gizlə' : 'Şagirdlər düz/səhvlərini görsün'}">
                ${isPublished ? '🔒 Gizlə' : '👁️ Cavabları Aç'}
              </button>
              <button onclick="openAssignmentSubmissions('${a.id}')" class="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-sm transition">
                👁️ Bax (${doneCount}/${totalStudents})
              </button>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `).join('');
}

async function togglePublishResults(assignmentId, publish) {
  try {
    const res = await fetch(`/api/assignments/${assignmentId}/publish-results`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ published: publish })
    });
    const data = await res.json();
    if (data.success) {
      const target = teacherAssignments.find(a => a.id === assignmentId);
      if (target) target.resultsPublished = publish;
      renderStudentTasksDetail();
      alert(publish ? "✅ Cavablar aktiv edildi! Şagirdlər artıq öz səhv və düzlərini görə bilərlər (redaktə bağlandı)." : "🔒 Cavablar gizlədildi.");
    } else {
      alert(data.message || 'Əməliyyat alınmadı.');
      if (res.status === 401 || res.status === 403) {
        localStorage.removeItem('auth_token');
        localStorage.removeItem('teacher_token');
        sessionStorage.removeItem('repetitor_teacher');
        setTimeout(() => window.location.reload(), 600);
      }
    }
  } catch (e) {
    alert("Xəta: " + e.message);
  }
}

function updateOnlineClassButtonUI(groupId) {
  const grp = (currentGroups || []).find(g => g.id === groupId);
  const btn = document.getElementById('btnToggleOnlineClass');
  const txt = document.getElementById('onlineClassBtnText');
  const stopBtn = document.getElementById('btnStopOnlineClass');
  if (!btn || !txt || !grp) return;

  if (grp.onlineClassActive) {
    btn.className = "px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm transition flex items-center space-x-1.5";
    txt.innerText = "Online dərsə başla";
    if (stopBtn) stopBtn.classList.remove('hidden');
  } else {
    btn.className = "px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm transition flex items-center space-x-1.5";
    txt.innerText = "Online Dərs Başlat";
    if (stopBtn) stopBtn.classList.add('hidden');
  }
}

async function stopOnlineClass() {
  if (!selectedClassroomId) return;
  if (!confirm('Online dərs dayandırılsın? Şagirdlərdə “Canlı dərs” banneri sönəcək.')) return;

  try {
    const res = await fetch(`/api/groups/${selectedClassroomId}/online-class`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: false })
    });
    const data = await res.json();

    if (data.success && data.group) {
      const idx = currentGroups.findIndex(g => g.id === selectedClassroomId);
      if (idx >= 0) currentGroups[idx] = data.group;
      updateOnlineClassButtonUI(selectedClassroomId);
      alert('Online dərs dayandırıldı.');
    } else {
      alert(data.message || 'Online dərs dayandırıla bilmədi.');
    }
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function openOnlineRoom(groupId) {
  const grp = (currentGroups || []).find(g => g.id === groupId);
  let url = grp ? grp.onlineMeetingUrl : '';

  try {
    const res = await fetch('/api/jitsi/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ groupId, role: 'teacher' })
    });
    const data = await res.json();
    if (data.success && data.url) url = data.url;
  } catch (e) { /* fallback */ }

  window.open(url || `https://meet.jit.si/RepetitorAI_${groupId}`, '_blank');
}

async function toggleOnlineClass() {
  if (!selectedClassroomId) return;
  const grp = (currentGroups || []).find(g => g.id === selectedClassroomId);
  const currentlyActive = !!(grp && grp.onlineClassActive);

  if (currentlyActive) {
    await openOnlineRoom(selectedClassroomId);
    return;
  }

  const nextActive = !currentlyActive;
  try {
    const res = await fetch(`/api/groups/${selectedClassroomId}/online-class`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: nextActive })
    });
    const data = await res.json();
    if (data.success && data.group) {
      const idx = currentGroups.findIndex(g => g.id === selectedClassroomId);
      if (idx >= 0) currentGroups[idx] = data.group;
      updateOnlineClassButtonUI(selectedClassroomId);
      if (nextActive) {
        alert(`🎥 Canlı Online Dərs Başladıldı!\nŞagirdlərin ekranında "Canlı Online Dərsə Qoşul" düyməsi aktivləşdi.\n\nOtaq: ${data.group.onlineMeetingUrl}`);
        await openOnlineRoom(selectedClassroomId);
      } else {
        alert("Online dərs dayandırıldı.");
      }
    }
  } catch (e) {
    alert("Xəta: " + e.message);
  }
}

function openAssignmentSubmissions(assignmentId) {
  const asg = (teacherAssignments || []).find(a => a.id === assignmentId);
  if (!asg) return;

  const qs = asg.questions || [];
  const items = teacherResults
    .filter(r => r.assignment && r.assignment.id === assignmentId && r.submission)
    .sort((a, b) => new Date(a.submission.submittedAt || a.submission.createdAt || 0) - new Date(b.submission.submittedAt || b.submission.createdAt || 0));

  const rows = items.map((r, idx) => {
    const sub = r.submission;
    const ans = sub.answers || {};
    let correct = 0, wrong = 0;

    qs.forEach(q => {
      const a = ans[q.id];
      if (!a) return;
      if (String(a).trim().toUpperCase() === String(q.correctAnswer || '').trim().toUpperCase()) correct++;
      else wrong++;
    });
    const unanswered = Math.max(0, qs.length - correct - wrong);
    const start = sub.startedAt || sub.startTime || (sub.submittedAt
      ? new Date(new Date(sub.submittedAt).getTime() - (Number(sub.durationMinutes) || 0) * 60000)
      : sub.createdAt);
    const startTime = start ? new Date(start).toLocaleTimeString('az-AZ', { hour: '2-digit', minute: '2-digit' }) : '—';

    return `
      <div class="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1">
        <div class="flex items-center justify-between gap-2">
          <div class="text-xs font-bold text-slate-800">${idx + 1}. ${r.student ? r.student.name : 'Şagird'}</div>
          <button onclick="closeAssignmentSubmissions(); viewFullSubmissionDetail('${sub.id}')" class="px-2.5 py-1 bg-indigo-600 text-white rounded-lg text-[10px] font-bold">Bax →</button>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-1 text-[10px] text-slate-600">
          <span>🕒 Başlama: <b>${startTime}</b></span>
          <span>⏱ Müddət: <b>${sub.durationMinutes || 0} dəq</b></span>
          <span>✓ Düzgün: <b class="text-emerald-700">${correct}</b></span>
          <span>✗ Səhv: <b class="text-rose-700">${wrong}</b></span>
        </div>
        <div class="flex items-center justify-between text-[10px] text-slate-500">
          <span>◻ Cavabsız: <b>${unanswered}</b></span>
          <span class="font-bold text-indigo-700">Bal: ${sub.score}/${sub.maxScore} (${sub.percentage}%)</span>
        </div>
      </div>`;
  }).join('');

  const totalStudents = currentStudents.filter(s => s.groupId === asg.groupId).length;

  const old = document.getElementById('assignmentSubsModal');
  if (old) old.remove();

  const wrap = document.createElement('div');
  wrap.id = 'assignmentSubsModal';
  wrap.className = 'fixed inset-0 z-[998] bg-slate-900/40 flex items-center justify-center p-4';
  wrap.onclick = (e) => { if (e.target === wrap) wrap.remove(); };
  wrap.innerHTML = `
    <div class="bg-white w-full max-w-lg rounded-3xl shadow-2xl border border-slate-200 p-4 max-h-[85vh] overflow-y-auto">
      <div class="flex items-center justify-between mb-2">
        <div>
          <h3 class="text-sm font-bold text-slate-900">${asg.title}</h3>
          <p class="text-[11px] text-slate-500">${items.length}/${totalStudents} şagird təhvil verib · ilk təhvil verən yuxarıda</p>
        </div>
        <button onclick="closeAssignmentSubmissions()" class="px-2 py-1 bg-slate-100 rounded-lg text-xs font-bold">Bağla</button>
      </div>
      <div class="space-y-2">${rows || '<p class="text-xs text-slate-400 text-center py-4">Hələ heç kim təhvil verməyib.</p>'}</div>
    </div>`;

  document.body.appendChild(wrap);
}

function closeAssignmentSubmissions() {
  const el = document.getElementById('assignmentSubsModal');
  if (el) el.remove();
}

async function addQuestionExplanation(subId, questionId) {
  const item = teacherResults.find(r => r.submission && r.submission.id === subId);
  if (!item) return;

  const existing = item.submission.explanations ? item.submission.explanations[questionId] : '';
  const text = prompt('Səhv cavab üçün izah (yalnız bu şagird görəcək):', existing || '');
  if (text === null) return;

  try {
    const res = await fetch(`/api/teacher/submissions/${subId}/explain`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionId, text })
    });
    const data = await res.json();
    if (!data.success) return alert(data.message || 'İzah yazılmadı');

    if (!item.submission.explanations) item.submission.explanations = {};
    item.submission.explanations[questionId] = text;
    if (item.assignment) {
      if (!item.assignment.explanations) item.assignment.explanations = {};
      item.assignment.explanations[questionId] = text;
    }
    viewFullSubmissionDetail(subId);
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

function viewFullSubmissionDetail(subId) {
  const item = teacherResults.find(r => r.submission && r.submission.id === subId);
  if (!item) return;

  const modal = document.getElementById('submissionDetailModal');
  const title = document.getElementById('submissionModalTitle');
  const body = document.getElementById('submissionModalBody');

  if (title) title.innerText = `${item.student.name} — ${item.assignment.title}`;
  if (body) {
    const sub = item.submission;
    const asg = item.assignment;

    body.innerHTML = `
      <div class="bg-indigo-50/70 p-4 rounded-xl border border-indigo-100 space-y-2">
        <div class="flex items-center justify-between text-xs">
          <span class="font-bold text-indigo-900">Yekun Nəticə: ${sub.score} / ${sub.maxScore} (${sub.percentage}%)</span>
          <span class="text-slate-500">Müddət: ${sub.durationMinutes} dəqiqə</span>
        </div>
        <p class="text-xs text-slate-700"><strong>AI Rəyi:</strong> ${sub.aiFeedback || 'Qiymətləndirildi'}</p>
      </div>

      <div class="space-y-3 pt-2">
        <h4 class="text-xs font-bold text-slate-900 uppercase">Suallar və Şagirdin Cavabları:</h4>
        ${(asg.questions || []).map((q, idx) => {
          const ans = sub.answers ? sub.answers[q.id] : null;
          const isCorrect = ans && (ans.toString().trim().toUpperCase() === (q.correctAnswer || '').toString().trim().toUpperCase());
          const hwImg = sub.handwritingImages ? sub.handwritingImages[q.id] : null;
          const expl = (asg.explanations && asg.explanations[q.id]) || (sub.explanations ? sub.explanations[q.id] : null);

          return `
            <div class="p-3 bg-slate-50 rounded-xl border ${isCorrect ? 'border-emerald-200' : 'border-rose-200'} text-xs space-y-1.5">
              <div class="flex items-center justify-between">
                <span class="font-bold text-slate-800">Sual #${idx + 1}: ${q.header || ''}</span>
                <span class="font-bold text-[11px] ${isCorrect ? 'text-emerald-700' : 'text-rose-700'}">
                  ${isCorrect ? '✓ Düzgün (+ ' + q.points + ' bal)' : '✗ Səhv (0 bal)'}
                </span>
              </div>
              <p class="text-slate-700 text-[11px]">${q.text}</p>
              <div class="text-[11px] flex items-center space-x-3 pt-1">
                <span>Şagirdin cavabı: <strong class="${isCorrect ? 'text-emerald-700' : 'text-rose-700'}">${ans || 'Cavabsız'}</strong></span>
                <span>Düzgün cavab: <strong class="text-emerald-700">${q.correctAnswer}</strong></span>
              </div>
              ${hwImg ? `
                <div class="pt-2">
                  <span class="font-bold text-[10px] text-slate-500 block mb-1">Şagirdin əlyazması / qaralaması:</span>
                  <img src="${hwImg}" alt="Əlyazma" class="max-h-40 rounded-lg border border-slate-200 shadow-sm mx-auto">
                </div>
              ` : ''}
              ${!isCorrect ? `
                <div class="pt-1 space-y-1">
                  <button onclick="addQuestionExplanation('${sub.id}', '${q.id}')" class="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-[10px] font-bold">✍️ Bu səhvə izah yaz</button>
                  ${expl ? `<div class="text-[11px] text-slate-700 bg-amber-50 border border-amber-100 rounded-lg p-2">💡 ${expl}</div>` : ''}
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>

      <div class="pt-3">
        <button onclick="analyzeSubmissionBehavior('${sub.id}')" class="w-full py-2.5 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold">🤖 AI davranış və məsuliyyət analizi</button>
        <div id="behaviorAnalysisBox" class="hidden mt-2 p-3 rounded-xl bg-indigo-50 border border-indigo-100 text-xs text-slate-700 whitespace-pre-wrap"></div>
      </div>
    `;
  }

  if (modal) modal.classList.remove('hidden');
  if (window.lucide) lucide.createIcons();
}

async function analyzeSubmissionBehavior(subId) {
  const item = teacherResults.find(r => r.submission && r.submission.id === subId);
  const box = document.getElementById('behaviorAnalysisBox');
  if (!item || !box) return;

  const sub = item.submission;
  const asg = item.assignment;
  const qs = asg.questions || [];
  const ans = sub.answers || {};

  let correct = 0, wrong = 0;
  qs.forEach(q => {
    const a = ans[q.id];
    if (!a) return;
    if (String(a).trim().toUpperCase() === String(q.correctAnswer || '').trim().toUpperCase()) correct++;
    else wrong++;
  });
  const unanswered = Math.max(0, qs.length - correct - wrong);

  const start = sub.startedAt || sub.startTime || (sub.submittedAt
    ? new Date(new Date(sub.submittedAt).getTime() - (Number(sub.durationMinutes) || 0) * 60000)
    : null);

  box.classList.remove('hidden');
  box.innerText = '⏳ AI təhlil edir...';

  try {
    const res = await fetch('/api/ai/behavior', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        submissionId: sub.id,
        studentName: item.student ? item.student.name : 'Şagird',
        startTime: start ? new Date(start).toLocaleString('az-AZ') : '',
        durationMinutes: sub.durationMinutes || 0,
        total: qs.length,
        correct,
        wrong,
        unanswered,
        score: sub.score,
        maxScore: sub.maxScore
      })
    });
    const data = await res.json();
    box.innerText = data.success ? data.text : (data.message || 'AI təhlili alınmadı.');
  } catch (e) {
    box.innerText = 'Xəta: ' + e.message;
  }
}

let classroomChatChannel = 'student';

function setClassroomChatChannel(channel) {
  classroomChatChannel = channel === 'parent' ? 'parent' : 'student';

  const studentBtn = document.getElementById('chatChanStudent');
  const parentBtn = document.getElementById('chatChanParent');

  if (studentBtn && parentBtn) {
    const activeCls = 'px-3 py-1.5 rounded-lg text-[11px] font-bold bg-indigo-600 text-white';
    const idleCls = 'px-3 py-1.5 rounded-lg text-[11px] font-bold bg-slate-100 text-slate-600';
    studentBtn.className = classroomChatChannel === 'student' ? activeCls : idleCls;
    parentBtn.className = classroomChatChannel === 'parent' ? activeCls : idleCls;
  }

  loadClassroomChatMessages();
}

async function loadClassroomChatMessages() {
  const container = document.getElementById('classroomChatMessages');
  if (!container || !currentSelectedStudent || !activeTeacher) return;

  try {
    const res = await fetch(`/api/messages?teacherId=${activeTeacher.id}&studentId=${currentSelectedStudent.id}&channel=${classroomChatChannel}`);
    const data = await res.json();

    if (data.success && data.messages.length > 0) {
      container.innerHTML = data.messages.map(m => {
        const isMe = m.sender === 'teacher';
        const body = (m.type === 'voice' && m.mediaUrl)
          ? `<audio controls src="${m.mediaUrl}" class="max-w-[220px] h-9"></audio>`
          : m.text;
        return `
          <div class="flex flex-col ${isMe ? 'items-end' : 'items-start'}">
            <div class="flex items-center space-x-1 mb-0.5">
              <span class="text-[10px] font-bold ${m.sender === 'parent' ? 'text-amber-700' : 'text-slate-500'}">${m.sender === 'parent' ? '👨‍👩‍👧 ' + m.senderName : (m.sender === 'student' ? '🎓 ' + m.senderName : m.senderName)}</span>
              <span class="text-[9px] text-slate-400">${new Date(m.createdAt).toLocaleTimeString('az-AZ', { hour: '2-digit', minute: '2-digit' })}</span>
            </div>
            <div class="max-w-xs p-3 rounded-2xl text-xs ${isMe ? 'bg-indigo-600 text-white rounded-br-none' : (m.sender === 'parent' ? 'bg-amber-50 text-amber-900 border border-amber-200 rounded-bl-none' : 'bg-slate-100 text-slate-800 rounded-bl-none')} shadow-sm">
              ${body}
            </div>
          </div>
        `;
      }).join('');
      container.scrollTop = container.scrollHeight;

      fetch('/api/messages/mark-read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          teacherId: activeTeacher.id,
          studentId: currentSelectedStudent.id,
          channel: classroomChatChannel,
          onlyIncoming: true
        })
      }).then(() => { if (typeof loadTeacherMail === 'function') loadTeacherMail(); }).catch(() => {});
    } else {
      const emptyText = classroomChatChannel === 'parent'
        ? 'Valideynlə hələ yazışma yoxdur.'
        : 'Bu şagirdlə hələ çat mesajı yoxdur. İlk mesajı siz yazın!';
      container.innerHTML = `<div class="py-12 text-center text-slate-400 text-xs">${emptyText}</div>`;
    }
  } catch (e) {
    console.error("Çat xətası:", e);
  }
}

async function sendClassroomMessage() {
  const input = document.getElementById('classroomChatInput');
  const text = input ? input.value.trim() : '';
  if (!text || !currentSelectedStudent || !activeTeacher) return;

  try {
    const res = await fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teacherId: activeTeacher.id,
        groupId: selectedClassroomId,
        studentId: currentSelectedStudent.id,
        sender: 'teacher',
        senderName: activeTeacher.name,
        channel: classroomChatChannel,
        text
      })
    });
    const data = await res.json();
    if (data.success) {
      input.value = '';
      await loadClassroomChatMessages();
    }
  } catch (e) {
    alert("Mesaj göndərilmədi: " + e.message);
  }
}

// -------------------------------------------------------------
// BİLDİRİŞLƏR VƏ SUPER-ADMİN DƏSTƏK SİSTEMİ
// -------------------------------------------------------------
async function loadTeacherNotifs() {
  if (!activeTeacher) return;
  try {
    const res = await fetch(`/api/notifications?role=teacher&id=${activeTeacher.id}`);
    const data = await res.json();
    const notifs = data.notifications || [];
    const badge = document.getElementById('teacherNotifBadge');
    const countText = document.getElementById('teacherNotifCountText');
    const list = document.getElementById('teacherNotifsList');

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
        list.innerHTML = `<p class="text-slate-400 text-center py-4">Yeni bildiriş yoxdur.</p>`;
      } else {
        list.innerHTML = notifs.map(n => `
          <div class="p-2.5 rounded-xl border border-slate-200 bg-slate-50 space-y-1">
            <div class="font-bold text-slate-800 text-[11px]">${n.title}</div>
            <p class="text-[10px] text-slate-600 leading-relaxed">${n.text}</p>
          </div>
        `).join('');
      }
    }
  } catch (e) {
    console.error("Notif error:", e);
  }
}

function toggleTeacherNotifs() {
  const dropdown = document.getElementById('teacherNotifDropdown');
  if (dropdown) dropdown.classList.toggle('hidden');
}

function openSupportModal() {
  document.getElementById('supportModal').classList.remove('hidden');
  loadTeacherTickets();
}
function closeSupportModal() {
  document.getElementById('supportModal').classList.add('hidden');
}

async function sendSupportTicket() {
  if (!activeTeacher) return;
  const subject = document.getElementById('supportSubjectInput').value.trim();
  const message = document.getElementById('supportMessageInput').value.trim();
  if (!message) {
    alert("Zəhmət olmasa sualınızı daxil edin!");
    return;
  }

  try {
    const res = await fetch('/api/support/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teacherId: activeTeacher.id,
        teacherName: activeTeacher.name,
        subject: subject || "Ümumi Müraciət",
        message
      })
    });
    const data = await res.json();
    if (data.success) {
      alert("✅ Sualınız Super-Adminə göndərildi! Cavab gəldikdə sizə bildiriş gələcək.");
      document.getElementById('supportMessageInput').value = '';
      loadTeacherTickets();
    }
  } catch (e) {
    alert("Xəta: " + e.message);
  }
}

async function loadTeacherTickets() {
  if (!activeTeacher) return;
  const list = document.getElementById('teacherTicketsList');
  if (!list) return;

  try {
    const res = await fetch(`/api/support/tickets?teacherId=${activeTeacher.id}`);
    const data = await res.json();
    const tickets = data.tickets || [];

    if (tickets.length === 0) {
      list.innerHTML = `<p class="text-slate-400 text-center py-3">Hələ heç bir sual göndərilməyib.</p>`;
      return;
    }

    list.innerHTML = tickets.map(t => `
      <div class="p-2.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5">
        <div class="flex items-center justify-between">
          <span class="font-bold text-slate-800">${t.subject}</span>
          <span class="text-[10px] px-2 py-0.5 rounded-full font-bold ${t.status === 'answered' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">
            ${t.status === 'answered' ? '✓ Cavablandırıldı' : '⏳ Gözlənilir'}
          </span>
        </div>
        <p class="text-slate-600 text-[11px]">${t.message}</p>
        ${t.replies && t.replies.length > 0 ? `
          <div class="bg-indigo-50 p-2 rounded-lg border border-indigo-100 text-[10px] space-y-0.5 mt-1">
            <span class="font-bold text-indigo-900">👑 Admin Cavabı:</span>
            <p class="text-indigo-800">${t.replies.slice(-1)[0].text}</p>
          </div>
        ` : ''}
      </div>
    `).join('');
  } catch (e) {
    console.error("Tickets error:", e);
  }
}

// ==========================================
// ŞAGİRD TƏHSİL HAQQI VƏ ÖDƏNİŞ SİSTEMİ
// ==========================================
let selectedStudentForPayment = null;
let currentModalPaymentStatus = null;
let currentModalPerLessonPrice = 10;

async function openPaymentModal(studentId) {
  const student = currentStudents.find(s => s.id === studentId);
  if (!student) return;
  selectedStudentForPayment = student;

  const grp = currentGroups.find(g => g.id === student.groupId);
  const groupFee = (grp && Number(grp.feeAmount)) || 80;
  const groupCycle = (grp && Number(grp.lessonCount)) || 8;
  const isPerLesson = grp && grp.feeType === 'per_lesson';

  const nameEl = document.getElementById('payModalStudentName');
  const groupEl = document.getElementById('payModalGroupName');
  if (nameEl) nameEl.innerText = `${student.name} — Təhsil Haqqı`;
  if (groupEl) {
    groupEl.innerText = isPerLesson
      ? `Qrup: ${grp ? grp.name : 'Təyin edilməyib'} | Dərs Sayı İlə: ${grp.perLessonPrice || Math.round(groupFee/groupCycle)} AZN / dərs`
      : `Qrup: ${grp ? grp.name : 'Təyin edilməyib'} | Standart Aylıq: ${groupFee} AZN (${groupCycle} dərs)`;
  }

  const sIdEl = document.getElementById('payInputStudentId');
  const tIdEl = document.getElementById('payInputTeacherId');
  const gIdEl = document.getElementById('payInputGroupId');
  const dateEl = document.getElementById('payInputDate');
  const noteEl = document.getElementById('payInputNote');

  if (sIdEl) sIdEl.value = student.id;
  if (tIdEl) tIdEl.value = activeTeacher ? activeTeacher.id : '';
  if (gIdEl) gIdEl.value = student.groupId || '';
  if (dateEl) dateEl.value = new Date().toISOString().split('T')[0];
  if (noteEl) noteEl.value = isPerLesson ? "Dərs haqqı ödənişi" : "Aylıq təhsil haqqı";

  await refreshModalPaymentStatus(student.id);

  const modal = document.getElementById('studentPaymentModal');
  if (modal) modal.classList.remove('hidden');
  if (window.lucide) lucide.createIcons();
}

function closeStudentPaymentModal() {
  const modal = document.getElementById('studentPaymentModal');
  if (modal) modal.classList.add('hidden');
  selectedStudentForPayment = null;
  currentModalPaymentStatus = null;
}

async function refreshModalPaymentStatus(studentId) {
  try {
    const res = await fetch(`/api/payments/status/${studentId}`);
    const data = await res.json();
    if (data.success && data.paymentStatus) {
      const pay = data.paymentStatus;
      currentModalPaymentStatus = pay;
      currentModalPerLessonPrice = pay.perLessonPrice || 10;

      const badge = document.getElementById('payModalStatusBadge');
      const summary = document.getElementById('payModalBalanceSummary');
      const cycleEl = document.getElementById('payModalCycleBreakdown');
      const rateBadge = document.getElementById('payRateBadge');
      const debtNotice = document.getElementById('payDebtNotice');
      const amtInput = document.getElementById('payInputAmount');
      const lesInput = document.getElementById('payInputLessons');
      const quickBtns = document.getElementById('payQuickButtons');

      if (rateBadge) {
        rateBadge.innerText = pay.feeType === 'per_lesson'
          ? `1 dərs = ${pay.perLessonPrice} AZN (Dərs sayı ilə)`
          : `1 dərs = ${pay.perLessonPrice} AZN (${pay.lessonsPerCycle} dərslik ay = ${pay.feeAmount} AZN)`;
      }

      if (badge) {
        if (pay.status === 'advance') {
          badge.className = 'inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800';
          badge.innerText = `🟢 ${pay.remainingLessons} dərs (+${pay.advancePaidLessons} dərs qabaqcadan ödənilib)`;
        } else if (pay.status === 'paid') {
          badge.className = 'inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800';
          badge.innerText = `🟢 ${pay.remainingLessons} dərs qalıb (Borcsuz)`;
        } else if (pay.status === 'due_soon') {
          badge.className = 'inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 animate-pulse';
          badge.innerText = `🟡 1 dərs qalıb (Ödəniş vaxtı yaxınlaşır)`;
        } else {
          badge.className = 'inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800';
          badge.innerText = pay.debtLessons > 0 ? `🔴 ${pay.debtLessons} dərs borc (${pay.debtAmount} AZN)` : `🔴 Dərs paketi bitib (0 dərs qalıb)`;
        }
      }

      if (summary) {
        summary.innerText = `İştirak edilən: ${pay.attendedLessons || 0} dərs | Ödənilən cəmi: ${pay.totalAmountPaid || 0} AZN (${pay.totalPaidLessons || 0} dərs paketi)`;
      }

      if (cycleEl) {
        if (pay.advancePaidLessons > 0) {
          cycleEl.innerHTML = `📌 <b>Dövr:</b> Köhnə aydan <b>${pay.currentCycleRemaining} dərs</b> + Qabaqcadan yeni aydan <b>${pay.advancePaidLessons} dərs</b> ehtiyat var.`;
        } else if (pay.remainingLessons > 0) {
          cycleEl.innerHTML = `📌 <b>Cari dövr:</b> ${pay.currentCycleAttended}/${pay.lessonsPerCycle} dərs keçirilib (${pay.currentCycleRemaining} dərs qalıb).`;
        } else if (pay.debtLessons > 0) {
          cycleEl.innerHTML = `⚠️ <b>Borc:</b> Şagird limiti ${pay.debtLessons} dərs aşıb (${pay.debtAmount} AZN).`;
        } else {
          cycleEl.innerHTML = `📌 Dərs paketi tamamlandı. Növbəti dərslər üçün ödəniş lazımdır.`;
        }
      }

      // Default dəyərlər: "Əgər şagird borclu deyilsə məbləğ yerində 0 olsun. Amma lazım gələrsə yazmaq imkanı da olsun."
      if (!pay.isDebtor && pay.remainingLessons > 0) {
        if (amtInput) amtInput.value = 0;
        if (lesInput) lesInput.value = 0;

        if (debtNotice) {
          debtNotice.innerHTML = `
            <div class="p-2.5 rounded-xl text-xs bg-emerald-50 border border-emerald-200 text-emerald-800">
              <span class="font-bold">🟢 Şagirdin hazırda borcu yoxdur.</span>
              <span class="text-[11px] block text-emerald-700 mt-0.5">Balansda <b>${pay.remainingLessons} dərs</b> mövcuddur. Valideyn qabaqcadan növbəti ay/dərslər üçün ödəyirsə, məbləği və ya dərs sayını daxil edə bilərsiniz.</span>
            </div>
          `;
        }

        if (quickBtns) {
          quickBtns.innerHTML = `
            <button type="button" onclick="setPaymentValues(0, 0, '')" class="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg border border-slate-300">0 AZN (Borcsuz)</button>
            <button type="button" onclick="setPaymentValues(${pay.feeAmount}, ${pay.lessonsPerCycle}, 'Qabaqcadan 1 aylıq ödəniş')" class="px-2.5 py-1 bg-emerald-100 hover:bg-emerald-200 text-emerald-800 font-bold rounded-lg border border-emerald-300">+1 Paket (${pay.feeAmount} AZN / ${pay.lessonsPerCycle} dərs)</button>
            <button type="button" onclick="setPaymentValues(${pay.feeAmount * 2}, ${pay.lessonsPerCycle * 2}, 'Qabaqcadan 2 aylıq ödəniş')" class="px-2.5 py-1 bg-indigo-100 hover:bg-indigo-200 text-indigo-800 font-bold rounded-lg border border-indigo-300">+2 Paket (${pay.feeAmount * 2} AZN / ${pay.lessonsPerCycle * 2} dərs)</button>
          `;
        }
      } else if (pay.remainingLessons === 0) {
        if (amtInput) amtInput.value = pay.feeAmount;
        if (lesInput) lesInput.value = pay.lessonsPerCycle;

        if (debtNotice) {
          debtNotice.innerHTML = `
            <div class="p-2.5 rounded-xl text-xs bg-amber-50 border border-amber-200 text-amber-800">
              <span class="font-bold">🟡 Dərs paketi tamamlanıb (0 dərs qalıb).</span>
              <span class="text-[11px] block text-amber-700 mt-0.5">Növbəti ${pay.lessonsPerCycle} dərs üçün standart təhsil haqqı (${pay.feeAmount} AZN) qeyd edildi.</span>
            </div>
          `;
        }

        if (quickBtns) {
          quickBtns.innerHTML = `
            <button type="button" onclick="setPaymentValues(${pay.feeAmount}, ${pay.lessonsPerCycle}, 'Aylıq təhsil haqqı')" class="px-2.5 py-1 bg-amber-100 hover:bg-amber-200 text-amber-800 font-bold rounded-lg border border-amber-300">Yenilə: ${pay.feeAmount} AZN (${pay.lessonsPerCycle} dərs)</button>
            <button type="button" onclick="setPaymentValues(0, 0, '')" class="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg border border-slate-300">0 AZN</button>
          `;
        }
      } else {
        // Borcludur (remainingLessons < 0)
        const defaultDebtPay = pay.debtAmount > 0 ? pay.debtAmount : pay.feeAmount;
        const defaultDebtLessons = pay.debtLessons > 0 ? pay.debtLessons : pay.lessonsPerCycle;
        if (amtInput) amtInput.value = defaultDebtPay;
        if (lesInput) lesInput.value = defaultDebtLessons;

        if (debtNotice) {
          debtNotice.innerHTML = `
            <div class="p-2.5 rounded-xl text-xs bg-rose-50 border border-rose-200 text-rose-800">
              <span class="font-bold">🔴 Şagirdin ${pay.debtLessons} dərs (${pay.debtAmount} AZN) borcu var!</span>
              <span class="text-[11px] block text-rose-700 mt-0.5">Dərs sayına uyğun olaraq ${pay.debtAmount} AZN borc hesablanmışdır.</span>
            </div>
          `;
        }

        if (quickBtns) {
          const comboAmount = pay.debtAmount + pay.feeAmount;
          const comboLessons = pay.debtLessons + pay.lessonsPerCycle;
          quickBtns.innerHTML = `
            <button type="button" onclick="setPaymentValues(${pay.debtAmount}, ${pay.debtLessons}, 'Keçmiş borcun bağlanması')" class="px-2.5 py-1 bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold rounded-lg border border-rose-300">Yalnız Borcu Sil: ${pay.debtAmount} AZN (${pay.debtLessons} dərs)</button>
            <button type="button" onclick="setPaymentValues(${comboAmount}, ${comboLessons}, 'Borc + Növbəti ay paketi')" class="px-2.5 py-1 bg-indigo-100 hover:bg-indigo-200 text-indigo-800 font-bold rounded-lg border border-indigo-300">Borc + Yeni Ay: ${comboAmount} AZN (${comboLessons} dərs)</button>
          `;
        }
      }

      updateLivePaymentPreview();

      // Render history
      const histList = document.getElementById('payModalHistoryList');
      const histCount = document.getElementById('payHistoryCount');
      const hist = pay.history || [];
      if (histCount) histCount.innerText = `${hist.length} qəbz`;

      if (histList) {
        if (hist.length === 0) {
          histList.innerHTML = `<p class="text-slate-400 text-center py-2">Heç bir ödəniş qeydi tapılmadı.</p>`;
        } else {
          histList.innerHTML = hist.map(p => `
            <div class="p-2.5 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between">
              <div>
                <div class="font-bold text-slate-800">${p.amount} AZN <span class="text-emerald-600 font-semibold">(+${p.lessonsAdded || 8} dərs)</span></div>
                <div class="text-[11px] text-slate-500">${p.note || 'Ödəniş'} · ${p.date || (p.createdAt ? p.createdAt.split('T')[0] : '')}</div>
              </div>
              <span class="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full">✓ Qəbul Edildi</span>
            </div>
          `).join('');
        }
      }
    }
  } catch (e) {
    console.error("Refresh payment error:", e);
  }
}

function onPaymentAmountInput() {
  const amt = Number(document.getElementById('payInputAmount')?.value) || 0;
  const rate = currentModalPerLessonPrice || 10;
  const lesInput = document.getElementById('payInputLessons');
  if (lesInput) {
    lesInput.value = amt === 0 ? 0 : Math.max(1, Math.round(amt / rate));
  }
  updateLivePaymentPreview();
}

function onPaymentLessonsInput() {
  const lessons = Number(document.getElementById('payInputLessons')?.value) || 0;
  const rate = currentModalPerLessonPrice || 10;
  const amtInput = document.getElementById('payInputAmount');
  if (amtInput) {
    amtInput.value = lessons * rate;
  }
  updateLivePaymentPreview();
}

function setPaymentValues(amt, lessons, note) {
  const amtEl = document.getElementById('payInputAmount');
  const lesEl = document.getElementById('payInputLessons');
  const noteEl = document.getElementById('payInputNote');
  if (amtEl) amtEl.value = amt;
  if (lesEl) lesEl.value = lessons;
  if (noteEl && note) noteEl.value = note;
  updateLivePaymentPreview();
}

function updateLivePaymentPreview() {
  if (!currentModalPaymentStatus) return;
  const pay = currentModalPaymentStatus;
  const amt = Number(document.getElementById('payInputAmount')?.value) || 0;
  const addedLessons = Number(document.getElementById('payInputLessons')?.value) || 0;
  const previewEl = document.getElementById('payCyclePreviewBox');
  if (!previewEl) return;

  if (amt === 0 && addedLessons === 0) {
    previewEl.innerHTML = `
      <div class="text-slate-600">
        <span>ℹ️ <b>Məbləğ 0 AZN-dir.</b> Şagirdin cari balansı dəyişməyəcək: <b>${pay.remainingLessons} dərs</b>.</span>
      </div>
    `;
    return;
  }

  const newTotalRemaining = pay.remainingLessons + addedLessons;
  let explanation = '';

  if (pay.debtLessons > 0) {
    const coveredDebt = Math.min(pay.debtLessons, addedLessons);
    const leftOver = addedLessons - coveredDebt;
    explanation = `• <b>${coveredDebt} dərs</b> keçmiş borcu bağlayacaq.<br>`;
    if (leftOver > 0) {
      explanation += `• <b>${leftOver} dərs</b> yeni dövr üçün aktiv balansa oturacaq.`;
    }
  } else if (pay.remainingLessons > 0) {
    explanation = `• Sistem <b>köhnə ayı tamamlayacaq</b>: cari aydan qalan <b>${pay.currentCycleRemaining} dərs</b> keçiriləcək.<br>` +
                  `• Əlavə edilən <b>${addedLessons} dərs</b> yeni ay üçün ehtiyatda qalacaq və vaxtı çatanda istifadə olunacaq.`;
  } else {
    explanation = `• Növbəti dövr üçün balansa <b>${addedLessons} dərs</b> əlavə ediləcək.`;
  }

  previewEl.innerHTML = `
    <div class="font-bold text-slate-800 flex items-center justify-between border-b border-indigo-100 pb-1 mb-1">
      <span>🎯 Dərs və Ay Hesablaması:</span>
      <span class="text-emerald-700 font-extrabold">+${amt} AZN (${newTotalRemaining} dərs balans)</span>
    </div>
    <div class="text-[11px] leading-relaxed text-slate-600">
      ${explanation}
    </div>
  `;
}

async function submitStudentPayment() {
  const studentId = document.getElementById('payInputStudentId')?.value;
  const teacherId = document.getElementById('payInputTeacherId')?.value;
  const groupId = document.getElementById('payInputGroupId')?.value;
  const amount = Number(document.getElementById('payInputAmount')?.value) || 0;
  const lessonsAdded = Number(document.getElementById('payInputLessons')?.value) || 0;
  const date = document.getElementById('payInputDate')?.value;
  const note = document.getElementById('payInputNote')?.value.trim() || 'Aylıq təhsil haqqı';

  if (!studentId || !teacherId) {
    alert("Şagird və müəllim məlumatı çatışmır");
    return;
  }

  if (amount === 0 && lessonsAdded === 0) {
    alert("Məbləğ və ya dərs sayı 0-dır. Ödəniş qeyd etmək üçün məbləğ və ya dərs sayı daxil edin.");
    return;
  }

  try {
    const res = await fetch('/api/payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentId, teacherId, groupId, amount, lessonsAdded, date, note })
    });
    const data = await res.json();
    if (data.success) {
      alert(`✅ ${amount} AZN ödəniş uğurla qeydə alındı! Şagirdin balansına ${lessonsAdded} dərs əlavə edildi.`);
      await refreshModalPaymentStatus(studentId);
      await loadStudents();
    } else {
      alert("Xəta: " + (data.message || "Ödəniş saxlanılmadı"));
    }
  } catch (e) {
    alert("Şəbəkə xətası: " + e.message);
  }
}

function sendPaymentWhatsAppReminder() {
  if (!selectedStudentForPayment) return;
  const s = selectedStudentForPayment;
  const phone = (s.parentPhone || '').replace(/[^0-9]/g, '');
  if (!phone) {
    alert("Valideynin telefon nömrəsi qeyd olunmayıb!");
    return;
  }

  const grp = currentGroups.find(g => g.id === s.groupId);
  const groupFee = (grp && grp.feeAmount) || 80;
  const pay = (s.paymentStatus) || {};
  const remaining = pay.remainingLessons !== undefined ? pay.remainingLessons : 0;

  let msg = `Salam hörmətli ${s.parentName || 'Valideyn'}!\n\n`;
  msg += `RepetitorAI vasitəsilə ${s.name} adlı şagirdin hazırlıq dərsləri ilə bağlı balans məlumatı:\n`;
  if (remaining < 0) {
    msg += `⚠️ Şagirdin ${Math.abs(remaining)} dərs (${pay.debtAmount || 0} AZN) borcu yaranmışdır. Zəhmət olmasa ödənişi təmin edəsiniz.\n`;
  } else if (remaining === 0) {
    msg += `⚠️ Dərs paketi tamamlanmışdır (0 dərs qalıb). Növbəti ay üçün ödəniş vaxtıdır.\n`;
  } else if (remaining === 1) {
    msg += `ℹ️ Cari paketdən yalnız 1 dərs qalmışdır. Növbəti ay üçün hazırlıq ödənişi vaxtı yaxınlaşır.\n`;
  } else {
    msg += `✅ Şagirdin balansında ${remaining} dərs mövcuddur. Borc yoxdur.\n`;
  }
  msg += `📌 Təhsil haqqı tarifi: ${pay.feeType === 'per_lesson' ? (pay.perLessonPrice + ' AZN/dərs') : (groupFee + ' AZN/ay')}.\n`;
  msg += `Şagirdin ətraflı irəliləyişi və ödəniş qəbzlərini canlı izləmək üçün link: ${window.location.origin}/parent.html?code=${s.studentCode}\n\n`;
  msg += `Təşəkkür edirik! Hörmətlə: ${activeTeacher ? activeTeacher.name : 'Müəllim'}`;

  const cleanPhone = phone.startsWith('994') ? phone : (phone.startsWith('0') ? '994' + phone.substring(1) : '994' + phone);
  window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`, '_blank');
}

// =============================================================
// 8. AXTARIŞ FİLTRİ (ŞAGİRD / QRUP) — teacher.html #studentSearchInput
// =============================================================
let studentSearchQuery = '';

function handleStudentSearch(value) {
  studentSearchQuery = (value || '').trim().toLowerCase();
  applySearchFilter();
}

function applySearchFilter() {
  // 1) Şagird cədvəli: sətir mətninə görə filtrlə
  const tbody = document.getElementById('studentsTableBody');
  if (tbody) {
    const rows = Array.from(tbody.querySelectorAll('tr'));
    let visible = 0;

    rows.forEach(row => {
      if (row.querySelector('td[colspan]')) return; // boş vəziyyət sətri
      const match = !studentSearchQuery ||
        (row.textContent || '').toLowerCase().includes(studentSearchQuery);
      row.classList.toggle('hidden', !match);
      if (match) visible++;
    });

    const badge = document.getElementById('studentCountBadge');
    if (badge) {
      const total = (currentStudents || []).length;
      badge.innerText = studentSearchQuery ? `${visible} / ${total} şagird` : `${total} şagird`;
    }
  }

  // 2) Qrup kartları
  const groupsContainer = document.getElementById('groupsCardsContainer');
  if (groupsContainer) {
    const cards = Array.from(groupsContainer.children);
    let visibleGroups = 0;

    cards.forEach(card => {
      if (!card.querySelector('h4')) return; // "qrup yoxdur" mesajı
      const match = !studentSearchQuery ||
        (card.textContent || '').toLowerCase().includes(studentSearchQuery);
      card.classList.toggle('hidden', !match);
      if (match) visibleGroups++;
    });

    const gBadge = document.getElementById('groupCountBadge');
    if (gBadge) {
      const totalG = (currentGroups || []).length;
      gBadge.innerText = studentSearchQuery ? `${visibleGroups} / ${totalG} qrup` : `${totalG} qrup`;
    }
  }
}

// Siyahılar serverdən yenidən yüklənəndə axtarış filtrini təkrar tətbiq et
(function hookSearchFilterAfterReload() {
  if (typeof loadStudents === 'function') {
    const originalLoadStudents = loadStudents;
    loadStudents = async function (...args) {
      const result = await originalLoadStudents.apply(this, args);
      applySearchFilter();
      return result;
    };
  }

  if (typeof loadGroups === 'function') {
    const originalLoadGroups = loadGroups;
    loadGroups = async function (...args) {
      const result = await originalLoadGroups.apply(this, args);
      applySearchFilter();
      return result;
    };
  }
})();

// =============================================================
// 9. QR İLƏ İŞTİRAK — müəllim şagirdin kodunu skan edir
// =============================================================
let qrScanStream = null;
let qrScanRafId = null;

function showQrScanResult(message, type) {
  const el = document.getElementById('qrScanResult');
  if (!el) return;
  el.classList.remove('hidden');
  el.innerText = message;
  el.className = 'text-[11px] rounded-lg px-2 py-1.5 ' + (type === 'ok'
    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
    : 'bg-rose-50 text-rose-800 border border-rose-200');
}

async function checkInFromQr() {
  const input = document.getElementById('qrScanInput');
  const code = (input ? input.value : '').trim();

  if (!code) {
    showQrScanResult('QR kod boşdur — şagirdin kodunu daxil edin və ya skan edin.', 'err');
    return;
  }

  try {
    const res = await fetch('/api/attendance/qr-checkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, teacherId: activeTeacher ? activeTeacher.id : null })
    });
    const data = await res.json();

    if (!data.success) {
      showQrScanResult(`❌ ${data.message || 'QR kod qəbul edilmədi'}`, 'err');
      return;
    }

    currentClassroomAttendance[data.record.studentId] = 'qr';
    renderClassroomStudentList();
    if (input) input.value = '';
    showQrScanResult(`✅ ${data.studentName} — ${data.record.date} tarixinə iştirak qeyd olundu.`, 'ok');
  } catch (e) {
    showQrScanResult(`❌ Şəbəkə xətası: ${e.message}`, 'err');
  }
}

async function toggleQrCamera() {
  if (qrScanStream) {
    stopQrCamera();
    return;
  }

  const wrap = document.getElementById('qrScanCameraWrap');
  const video = document.getElementById('qrScanVideo');

  if (!video || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showQrScanResult('Bu brauzer kameranı dəstəkləmir — kodu əl ilə daxil edin.', 'err');
    return;
  }

  try {
    qrScanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    video.srcObject = qrScanStream;
    await video.play();
    if (wrap) wrap.classList.remove('hidden');
    startQrScanLoop(video);
  } catch (e) {
    showQrScanResult(`Kamera açılmadı: ${e.message}`, 'err');
  }
}

function stopQrCamera() {
  if (qrScanRafId) cancelAnimationFrame(qrScanRafId);
  qrScanRafId = null;

  if (qrScanStream) {
    qrScanStream.getTracks().forEach(track => track.stop());
    qrScanStream = null;
  }

  const wrap = document.getElementById('qrScanCameraWrap');
  if (wrap) wrap.classList.add('hidden');
}

function startQrScanLoop(video) {
  const canvas = document.getElementById('qrScanCanvas');
  if (!canvas) return;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let detector = null;
  if ('BarcodeDetector' in window) {
    try { detector = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { detector = null; }
  }

  const tick = async () => {
    if (!qrScanStream) return;

    if (video.readyState >= 2) {
      canvas.width = video.videoWidth || 320;
      canvas.height = video.videoHeight || 240;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      let code = '';
      if (detector) {
        try {
          const found = await detector.detect(canvas);
          if (found && found.length > 0) code = found[0].rawValue || '';
        } catch (e) { /* BarcodeDetector xətası — jsQR-a keçirik */ }
      }

      if (!code && typeof window.jsQR === 'function') {
        const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const qr = window.jsQR(frame.data, frame.width, frame.height, { inversionAttempts: 'dontInvert' });
        if (qr && qr.data) code = qr.data;
      }

      if (code && code.startsWith('RPA:')) {
        const input = document.getElementById('qrScanInput');
        if (input) input.value = code;
        stopQrCamera();
        await checkInFromQr();
        return;
      }
    }

    qrScanRafId = requestAnimationFrame(tick);
  };

  qrScanRafId = requestAnimationFrame(tick);
}
