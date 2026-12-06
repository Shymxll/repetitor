/* Açılış səhifəsi: axtarış, qiymət kartları, nümunə qruplar */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  function goSearch(subject, query) {
    const params = new URLSearchParams();
    if (subject) params.set('subject', subject);
    if (query) params.set('q', query);
    window.location.href = `/search?${params.toString()}`;
  }

  function landingSearch(event) {
    event.preventDefault();
    goSearch(($('heroSubject').value || '').trim(), ($('heroQuery').value || '').trim());
  }

  function quickSearch(subject) {
    goSearch(subject, '');
  }

  function feeLabel(g) {
    if (!g.feeAmount) return 'Qiymət göstərilməyib';
    return g.feeType === 'per_lesson' ? `${g.feeAmount} AZN / dərs` : `${g.feeAmount} AZN / ay`;
  }

  async function loadShowcase() {
    const box = $('landingGroups');
    if (!box) return;

    try {
      const res = await fetch('/api/public/groups?onlyFree=1');
      const data = await res.json();
      const groups = (data.groups || []).slice(0, 3);

      if (groups.length === 0) {
        box.innerHTML = `
          <div class="sm:col-span-2 lg:col-span-3 p-8 rounded-3xl border border-dashed border-slate-200 text-center space-y-2">
            <p class="text-sm font-bold text-slate-700">Hazırda paylaşılmış qrup yoxdur</p>
            <p class="text-xs text-slate-500">Müəllimlər qruplarını paylaşanda burada görünəcək.</p>
            <a href="/teacher.html" class="inline-block px-4 py-2 bg-indigo-600 text-white text-xs font-bold rounded-xl">Müəllim kimi qoşul →</a>
          </div>`;
        return;
      }

      box.innerHTML = groups.map(g => {
        const free = Number(g.freeSeats);
        const seatsBadge = g.showSeats
          ? `<span class="text-[10px] font-bold px-2 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">${free} boş yer</span>`
          : '';
        const priceText = g.showPrice ? feeLabel(g) : 'Qiymət: müəllimlə dəqiqləşdirin';

        return `
          <a href="/search?subject=${encodeURIComponent(g.subject)}" class="block p-5 rounded-3xl border border-slate-200 bg-white shadow-sm hover:shadow-md hover:border-indigo-300 transition space-y-2">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <span class="text-[10px] font-bold bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-full border border-indigo-100 uppercase">${esc(g.subject)}</span>
                <h3 class="text-sm font-extrabold text-slate-900 mt-1 truncate">${esc(g.name)}</h3>
                <p class="text-[11px] text-slate-500">${esc(g.teacherName)}</p>
              </div>
              ${seatsBadge}
            </div>
            <div class="text-[11px] text-slate-600 space-y-0.5">
              <div>🗓 ${esc(g.schedule || '—')}</div>
              ${g.area ? `<div>📍 ${esc(g.area)}</div>` : ''}
              <div>💰 ${esc(priceText)}</div>
            </div>
          </a>
        `;
      }).join('');
    } catch (e) {
      box.innerHTML = `<p class="text-xs text-slate-400">Qruplar yüklənmədi.</p>`;
    }
  }

  window.landingSearch = landingSearch;
  window.quickSearch = quickSearch;

  document.addEventListener('DOMContentLoaded', () => {
    const year = $('year');
    if (year) year.innerText = new Date().getFullYear();
    loadShowcase();
  });
})();
