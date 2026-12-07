/* Açılış səhifəsi: axtarış və canlı müəllim vitrini */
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

  function tileHtml(g) {
    const photo = g.photoUrl
      ? `<img src="${esc(g.photoUrl)}" alt="${esc(g.teacherName || '')}" class="w-full h-40 object-contain bg-slate-100">`
      : '<div class="w-full h-40" style="background:linear-gradient(135deg,#4f46e5,#7c3aed)"></div>';

    const price = g.showPrice ? feeLabel(g) : 'Qiymət: müəllimlə';

    return `
      <div class="relative h-40 rounded-2xl overflow-hidden border border-slate-200 shadow-sm bg-white">
        ${photo}
        <div class="absolute inset-x-0 bottom-0 p-2.5 text-white bg-gradient-to-t from-slate-900/85 via-slate-900/20 to-transparent">
          <p class="text-[11px] font-extrabold truncate">${esc(g.teacherName || 'Müəllim')}</p>
          <p class="text-[10px] text-white/85 truncate">${esc(g.subject || '')} • ${esc(g.name || '')}</p>
          <p class="text-[10px] text-white/70 truncate">${esc(price)}</p>
        </div>
      </div>`;
  }

  function heroCard(g) {
    const photo = g.photoUrl
      ? `<img src="${esc(g.photoUrl)}" alt="" class="w-24 h-24 rounded-2xl object-contain bg-slate-100 border border-white/20 flex-shrink-0">`
      : `<div class="w-24 h-24 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center text-2xl font-extrabold flex-shrink-0">${esc(String(g.teacherName || 'M').charAt(0))}</div>`;

    return `
      <div class="hero-teacher-card flex items-center gap-3 p-4 rounded-2xl bg-white/10 border border-white/15 text-left w-full">
        ${photo}
        <div class="min-w-0">
          <p class="text-sm font-extrabold truncate">${esc(g.teacherName || 'Müəllim')}</p>
          <p class="text-xs text-indigo-100 truncate">${esc(g.subject || '')} • ${esc(g.name || '')}</p>
          <p class="text-[11px] text-amber-200 truncate">${esc(g.showPrice ? feeLabel(g) : 'Qiymət: müəllimlə')}</p>
        </div>
      </div>`;
  }

  function startHeroRotation(pool) {
    const textBlock = $('heroTextBlock');
    const teacherBlock = $('heroTeacherBlock');
    if (!textBlock || !teacherBlock || pool.length === 0) return;

    const TEXT_MS = 4800;   // yazı +50%
    const IMAGE_MS = 3680;  // şəkillər +15%
    let nextIndex = 0;

    textBlock.style.opacity = '1';
    textBlock.style.transform = 'translateY(0)';
    teacherBlock.style.opacity = '0';
    teacherBlock.style.transform = 'translateY(6px)';

    function showTeachers() {
      const count = Math.min(2, pool.length);
      const pair = [];

      for (let i = 0; i < count; i++) {
        pair.push(pool[nextIndex++ % pool.length]);
      }

      teacherBlock.innerHTML = pair.map(heroCard).join('');

      // Mobil: kartlar aşağıdan yuxarı sürüşərək gəlsin
      const cards = Array.from(teacherBlock.querySelectorAll('.hero-teacher-card'));
      cards.forEach((card, i) => {
        card.style.opacity = '0';
        card.style.transform = 'translateY(40px)';
        card.style.transition = 'all 0.65s cubic-bezier(0.22,1,0.36,1)';
        setTimeout(() => {
          card.style.opacity = '1';
          card.style.transform = 'translateY(0)';
        }, 80 + i * 130);
      });

      textBlock.style.opacity = '0';
      textBlock.style.transform = 'translateY(-12px)';
      teacherBlock.style.opacity = '1';
      teacherBlock.style.transform = 'translateY(0)';
      teacherBlock.style.pointerEvents = 'auto';

      setTimeout(showText, IMAGE_MS);
    }

    function showText() {
      teacherBlock.style.opacity = '0';
      teacherBlock.style.transform = 'translateY(-10px)';
      teacherBlock.style.pointerEvents = 'none';
      textBlock.style.opacity = '1';
      textBlock.style.transform = 'translateY(0)';

      setTimeout(showTeachers, TEXT_MS);
    }

    setTimeout(showTeachers, TEXT_MS);
  }

  async function loadShowcase() {
    const box = $('landingGroups');
    if (!box) return;

    try {
      const res = await fetch('/api/public/groups');
      const data = await res.json();
      const pool = data.groups || [];

      if (pool.length === 0) {
        box.innerHTML = `
          <div class="sm:col-span-2 lg:col-span-3 p-8 rounded-3xl border border-dashed border-slate-200 text-center space-y-2">
            <p class="text-sm font-bold text-slate-700">Hazırda paylaşılmış qrup yoxdur</p>
            <p class="text-xs text-slate-500">Müəllimlər qruplarını paylaşanda burada görünəcək.</p>
            <a href="/teacher.html" class="inline-block px-4 py-2 bg-indigo-600 text-white text-xs font-bold rounded-xl">Müəllim kimi qoşul →</a>
          </div>`;
        return;
      }

      box.className = 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3';
      box.innerHTML = '';
      startHeroRotation(pool);

      const TILE_COUNT = Math.min(pool.length, 10);
      const tiles = [];

      for (let i = 0; i < TILE_COUNT; i++) {
        const g = pool[i];
        const wrap = document.createElement('div');
        wrap.className = 'transition-all duration-500';
        wrap.innerHTML = tileHtml(g);
        wrap.style.cursor = 'pointer';
        wrap.onclick = () => window.location.href = `/search?subject=${encodeURIComponent(g.subject || '')}`;
        tiles.push(wrap);
        box.appendChild(wrap);
      }

      // Yalnız göstərilməyən qruplar qalıbsa, 5 saniyədə birini dəyiş
      let nextIndex = TILE_COUNT;

      if (pool.length > TILE_COUNT) {
        setInterval(() => {
          const idx = Math.floor(Math.random() * tiles.length);
          const wrap = tiles[idx];
          const g = pool[nextIndex++ % pool.length];

          wrap.style.opacity = '0';
          wrap.style.transform = 'scale(0.96)';

          setTimeout(() => {
            wrap.innerHTML = tileHtml(g);
            wrap.onclick = () => window.location.href = `/search?subject=${encodeURIComponent(g.subject || '')}`;
            wrap.style.opacity = '1';
            wrap.style.transform = 'scale(1)';
          }, 500);
        }, 5000);
      }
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
