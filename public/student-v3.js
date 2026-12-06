/* =============================================================
   Şagird paneli v3 — "Mən sinifdəyəm" QR kodunun canlı yenilənməsi
   Düymə yoxdur: kod açılanda özü yaranır və avtomatik yenilənir.
   ============================================================= */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  let refreshTimer = null;
  let lastCode = '';

  function activeEnrollment() {
    const list = (currentStudentData && currentStudentData.enrollments) || [];
    if (list.length === 0) return null;
    if (selectedEnrollmentId !== 'all') {
      return list.find(e => e.studentId === selectedEnrollmentId) || list[0];
    }
    return list[0];
  }

  function setInfo(text) {
    const info = $('qrModalInfo');
    if (info) info.innerHTML = text;
  }

  async function loadSelfToken() {
    const enr = activeEnrollment();
    if (!enr) {
      setInfo('Aktiv qrup tapılmadı — müəlliminizlə əlaqə saxlayın.');
      return;
    }

    try {
      const res = await fetch('/api/attendance/self-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId: enr.studentId, groupId: enr.groupId })
      });

      const raw = await res.text();
      let data = null;
      try {
        data = JSON.parse(raw);
      } catch (e) {
        // Server köhnə versiyada işləyir (endpoint yoxdur) — HTML 404 qaytarır
        setInfo('<span class="text-rose-600 font-bold">Server yenilənməyib.</span> Terminalda <code>Ctrl+C</code> edib yenidən <code>npm start</code> işə salın.');
        return;
      }

      if (!data.success) {
        setInfo(`<span class="text-rose-600">${data.message || 'QR kod yaradıla bilmədi.'}</span>`);
        return;
      }

      if (data.code !== lastCode) {
        lastCode = data.code;
        const canvas = $('selfCheckinQrCanvas');
        if (canvas && typeof QRious === 'function') {
          // eslint-disable-next-line no-new
          new QRious({
            element: canvas,
            value: data.code,
            size: 220,
            level: 'M',
            background: '#ffffff',
            foreground: '#0f172a'
          });
        }
      }

      const subject = enr.teacher ? enr.teacher.subject : '';
      setInfo(`<strong>${data.studentName}</strong>${subject ? ' · ' + subject : ''} · ${data.date}<br>Müəllim kodu skan edən kimi davamiyyətiniz avtomatik qeyd olunur.`);

      const live = $('qrLiveStatus');
      if (live) {
        const now = new Date().toLocaleTimeString('az-AZ', { hour: '2-digit', minute: '2-digit' });
        live.innerText = `● Kod aktivdir — ${now}`;
      }
    } catch (e) {
      setInfo(`Şəbəkə xətası: ${e.message}`);
    }
  }

  function openSelfCheckinQr() {
    const modal = $('selfCheckinQrModal');
    if (!modal) return;

    lastCode = '';
    modal.classList.remove('hidden');
    loadSelfToken();

    if (refreshTimer) clearInterval(refreshTimer);
    // Kod hər 45 saniyədə bir avtomatik yenilənir (istifadəçi heç nə basmır)
    refreshTimer = setInterval(loadSelfToken, 45000);
  }

  function closeSelfCheckinQr() {
    const modal = $('selfCheckinQrModal');
    if (modal) modal.classList.add('hidden');
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
  }

  // Tab yenidən görünəndə (telefon kiliddən çıxanda) kod özü yenilənir
  document.addEventListener('visibilitychange', () => {
    const modal = $('selfCheckinQrModal');
    if (document.visibilityState === 'visible' && modal && !modal.classList.contains('hidden')) {
      loadSelfToken();
    }
  });

  // =============================================================
  // SON DƏRS HESABATI KARTI
  // =============================================================
  async function loadStudentLessonCard() {
    const enr = activeEnrollment();
    const card = $('studentLessonCard');
    if (!enr || !card) return;

    try {
      const res = await fetch(`/api/student/lesson-report/${enr.studentId}`);
      const raw = await res.text();
      let data = null;
      try { data = JSON.parse(raw); } catch (e) { return; }

      if (!data.success || !data.lesson) {
        card.classList.add('hidden');
        return;
      }

      const L = data.lesson;
      const me = data.me;
      card.classList.remove('hidden');

      const time = (iso) => iso ? new Date(iso).toLocaleTimeString('az-AZ', { hour: '2-digit', minute: '2-digit' }) : '—';
      const badge = $('lessonCardStatus');

      if (!L.startedAt) {
        badge.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600';
        badge.innerText = 'Hələ dərs olmayıb';
        $('lessonCardBody').innerText = 'Müəllim dərsi başladanda burada iştirak hesabatı görünəcək.';
        return;
      }

      if (L.durationMin === null) {
        badge.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700';
        badge.innerText = '● Dərs davam edir';
      } else if (L.isFullLesson) {
        badge.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700';
        badge.innerText = `✅ Tam dərs · ${L.durationMin} dəq`;
      } else {
        badge.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800';
        badge.innerText = `⏱ Qısa dərs · ${L.durationMin} dəq`;
      }

      const mine = me
        ? (me.present
          ? '<span class="text-emerald-700 font-bold">✅ Siz bu dərsdə iştirak etdiniz</span>'
          : '<span class="text-rose-600 font-bold">❌ İştirakınız qeyd olunmayıb</span>')
        : '';

      $('lessonCardBody').innerHTML = `
        <div class="space-y-1">
          <div><b>${L.groupName}</b> · ${L.date} · ${time(L.startedAt)}–${time(L.endedAt)}</div>
          <div>Qrupda: <b>${L.presentCount}</b> gəlib, <b>${L.absentCount}</b> gəlməyib</div>
          <div class="pt-1">${mine}</div>
        </div>
      `;
    } catch (e) { /* səssiz */ }
  }

  function escAd(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  async function loadStudentAds() {
    const box = $('studentAds');
    if (!box) return;

    try {
      const res = await fetch('/api/ads?audience=student&placement=student');
      const data = await res.json();
      const ads = data.ads || [];
      if (ads.length === 0) return;

      box.innerHTML = ads.map(ad => {
        const media = ad.mediaUrl && /\.(png|jpe?g|webp|gif)$/i.test(ad.mediaUrl)
          ? `<img src="${escAd(ad.mediaUrl)}" class="w-full h-24 object-cover rounded-xl" alt="">`
          : '';

        return `
          <div class="bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200 rounded-2xl p-3 space-y-1">
            <div class="text-[10px] font-bold text-amber-700 uppercase">Reklam</div>
            ${media}
            <div class="text-xs font-extrabold text-slate-900">${escAd(ad.title)}</div>
            ${ad.text ? `<p class="text-[11px] text-slate-600">${escAd(ad.text)}</p>` : ''}
            ${ad.linkUrl ? `<a href="${escAd(ad.linkUrl)}" target="_blank" rel="noopener" class="text-[11px] font-bold text-indigo-700 hover:underline">Ətraflı →</a>` : ''}
          </div>`;
      }).join('');
    } catch (e) { /* reklam yüklənmədi */ }
  }

  function escEval(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function loadStudentEvaluations() {
    const card = $('studentEvaluationsCard');
    const list = $('studentEvaluationsList');
    const avgEl = $('studentEvalAvg');
    if (!card || !list || !currentStudentData) return;
    const sid = currentStudentData.studentId || (currentStudentData.student && currentStudentData.student.id);
    if (!sid) return;

    try {
      const res = await fetch(`/api/lesson-evaluations/${sid}`);
      const data = await res.json();
      const evaluations = data.evaluations || [];

      if (evaluations.length === 0) {
        card.classList.add('hidden');
        return;
      }

      card.classList.remove('hidden');
      if (avgEl) avgEl.innerText = `Hazırlıq ${data.readinessAvg}/10 · Davranış ${data.behaviorAvg}/10`;

      list.innerHTML = evaluations.slice(0, 6).map(e => `
        <div class="p-2 rounded-xl border border-slate-100 bg-slate-50">
          <div class="flex items-center justify-between font-bold text-slate-800">
            <span>${escEval(e.date)}</span>
            <span>📖 ${Number(e.readiness) || 0}/10 · 🤝 ${Number(e.behavior) || 0}/10</span>
          </div>
          ${e.note ? `<div class="text-slate-500 mt-0.5">${escEval(e.note)}</div>` : ''}
        </div>
      `).join('');
    } catch (e) { /* qiymət yüklənmədi */ }
  }

  window.loadStudentEvaluations = loadStudentEvaluations;
  window.loadStudentLessonCard = loadStudentLessonCard;
  window.loadStudentAds = loadStudentAds;

  window.openSelfCheckinQr = openSelfCheckinQr;
  window.closeSelfCheckinQr = closeSelfCheckinQr;
  window.refreshSelfCheckinQr = loadSelfToken;
})();
