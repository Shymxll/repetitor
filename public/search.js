/* İctimai müəllim/qrup axtarışı */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  let selectedGroupId = null;

  function feeLabel(g) {
    if (!g.feeAmount) return 'Qiymət göstərilməyib';
    return g.feeType === 'per_lesson'
      ? `${g.feeAmount} AZN / dərs`
      : `${g.feeAmount} AZN / ay`;
  }

  async function searchGroups() {
    const params = new URLSearchParams();
    const subject = ($('fSubject').value || '').trim();
    const q = ($('fQuery').value || '').trim();
    const day = $('fDay').value || '';
    const onlyFree = $('fFree').checked;

    if (subject) params.set('subject', subject);
    if (q) params.set('q', q);
    if (day) params.set('day', day);
    if (onlyFree) params.set('onlyFree', '1');

    try {
      const res = await fetch(`/api/public/groups?${params.toString()}`);
      const data = await res.json();
      render(data.groups || [], data.meta || {});
    } catch (e) {
      $('resultInfo').innerText = 'Xəta: ' + e.message;
    }
  }

  function render(groups, meta) {
    const box = $('results');
    const info = $('resultInfo');

    const bits = [];
    if (meta.subject) bits.push(meta.subject);
    if (meta.routeNumber) bits.push(`${meta.routeNumber} nömrəli marşrut`);
    const interpretation = bits.length ? ` — ${bits.join(' · ')} kimi axtarıldı` : '';

    info.innerText = `${groups.length} qrup tapıldı${interpretation}`;

    if (groups.length === 0) {
      const suggestions = (meta.suggestions || []);
      box.innerHTML = `
        <div class="md:col-span-2 p-8 text-center bg-white rounded-2xl border border-dashed border-slate-200 space-y-3">
          <p class="text-sm font-bold text-slate-700">Uyğun qrup tapılmadı</p>
          <p class="text-xs text-slate-500">Filtri dəyişin və ya "yalnız boş yeri olanlar" seçimini söndürün.</p>
          ${suggestions.length ? `
            <div class="flex flex-wrap items-center justify-center gap-2 pt-1">
              <span class="text-[11px] text-slate-400">Bəlkə bunu axtarırdınız:</span>
              ${suggestions.map(s => `<button onclick="setSubject('${esc(s)}')" class="px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-bold hover:bg-indigo-100 transition">${esc(s)}</button>`).join('')}
            </div>` : ''}
        </div>`;
      return;
    }

    box.innerHTML = groups.map(g => {
      const free = Number(g.freeSeats);
      const seatsBadge = g.showSeats
        ? (free > 0
          ? `<span class="text-[10px] font-bold px-2 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">✅ ${free} boş yer</span>`
          : `<span class="text-[10px] font-bold px-2 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">Yer yoxdur</span>`)
        : '';

      const avatar = g.photoUrl
        ? `<img src="${esc(g.photoUrl)}" alt="${esc(g.teacherName)}" class="w-14 h-14 rounded-2xl object-cover border border-slate-200 flex-shrink-0">`
        : `<div class="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-700 border border-indigo-100 flex items-center justify-center text-lg font-extrabold flex-shrink-0">${esc(String(g.teacherName || 'M').charAt(0))}</div>`;

      const priceLine = g.showPrice
        ? `<div>💰 ${esc(feeLabel(g))}</div>`
        : `<div>💰 Qiymət: <span class="font-semibold">müəllimlə dəqiqləşdirin</span></div>`;

      const phoneLine = g.teacherPhone
        ? `<a href="tel:${esc(String(g.teacherPhone).replace(/[^0-9+]/g, ''))}" class="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:underline">📞 ${esc(g.teacherPhone)}</a>`
        : '';

      const seatsFooter = g.showSeats
        ? `<span class="text-[10px] text-slate-400">${g.studentCount}/${g.maxStudents} şagird</span>`
        : `<span class="text-[10px] text-slate-400">Yer sayı göstərilmir</span>`;

      return `
        <div class="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-3 hover:shadow-md transition">
          <div class="flex items-start gap-3">
            ${avatar}
            <div class="min-w-0 flex-1">
              <a href="/teacher-profile?id=${encodeURIComponent(g.teacherId || '')}" class="text-sm font-extrabold text-slate-900 hover:text-indigo-700 hover:underline">${esc(g.teacherName)}</a>
              <div class="flex items-center flex-wrap gap-1.5 mt-1">
                <span class="text-[10px] font-bold bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-full border border-indigo-100 uppercase">${esc(g.subject)}</span>
                ${seatsBadge}
              </div>
              <h3 class="text-xs font-bold text-slate-700 mt-1.5 truncate">${esc(g.name)}</h3>
            </div>
          </div>

          <div class="space-y-1 text-[11px] text-slate-600">
            <div>🗓 ${esc(g.schedule || 'Cədvəl göstərilməyib')}</div>
            ${g.area ? `<div>📍 ${esc(g.area)}</div>` : ''}
            ${g.routes ? `<div>🚌 ${esc(g.routes)}</div>` : ''}
            ${priceLine}
            ${phoneLine}
          </div>

          <div class="flex items-center justify-between pt-2 border-t border-slate-100 gap-2">
            ${seatsFooter}
            <button onclick="openInquiry('${g.id}', '${esc(String(g.name).replace(/'/g, "\\'"))}')"
              class="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold rounded-xl transition whitespace-nowrap">
              ✉️ Maraqlanıram
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  function openInquiry(groupId, groupName) {
    selectedGroupId = groupId;
    $('inquiryGroupName').innerText = groupName || '';
    $('inqName').value = '';
    $('inqPhone').value = '';
    $('inqMessage').value = '';
    $('inquiryError').classList.add('hidden');
    $('inquiryModal').classList.remove('hidden');
    $('inquiryModal').classList.add('flex');
  }

  function closeInquiry() {
    const modal = $('inquiryModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  async function sendInquiry() {
    const name = ($('inqName').value || '').trim();
    const phone = ($('inqPhone').value || '').trim();
    const message = ($('inqMessage').value || '').trim();
    const err = $('inquiryError');

    if (!name || !phone) {
      err.innerText = 'Ad və telefon mütləqdir.';
      err.classList.remove('hidden');
      return;
    }

    try {
      const res = await fetch('/api/public/inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groupId: selectedGroupId, name, phone, message })
      });
      const data = await res.json();

      if (!data.success) {
        err.innerText = data.message || 'Göndərilə bilmədi';
        err.classList.remove('hidden');
        return;
      }

      closeInquiry();
      alert('✅ Müraciətiniz müəllimə göndərildi. Müəllim sizinlə əlaqə saxlayacaq.');
    } catch (e) {
      err.innerText = 'Şəbəkə xətası: ' + e.message;
      err.classList.remove('hidden');
    }
  }

  function setSubject(subject) {
    $('fSubject').value = subject || '';
    searchGroups();
  }

  function adHtml(ad) {
    const media = ad.mediaUrl && /\.(png|jpe?g|webp|gif)$/i.test(ad.mediaUrl)
      ? `<img src="${esc(ad.mediaUrl)}" class="w-full h-28 object-cover rounded-xl" alt="">` : '';

    return `
      <div class="bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200 rounded-2xl p-4 space-y-1">
        <div class="text-[10px] font-bold text-amber-700 uppercase tracking-wider">Reklam</div>
        ${media}
        <div class="text-xs font-extrabold text-slate-900">${esc(ad.title)}</div>
        ${ad.text ? `<p class="text-[11px] text-slate-600 leading-relaxed">${esc(ad.text)}</p>` : ''}
        ${ad.linkUrl ? `<a href="${esc(ad.linkUrl)}" target="_blank" rel="noopener" class="inline-block mt-1 text-[11px] font-bold text-indigo-700 hover:underline">Ətraflı →</a>` : ''}
      </div>
    `;
  }

  async function loadSearchAds() {
    const box = $('searchAds');
    if (!box) return;

    try {
      const res = await fetch('/api/ads?audience=parent&placement=search');
      const data = await res.json();
      if (!data.ads || data.ads.length === 0) return;
      box.innerHTML = data.ads.map(adHtml).join('');
    } catch (e) { /* reklam yüklənmədi */ }
  }

  window.searchGroups = searchGroups;
  window.setSubject = setSubject;
  window.openInquiry = openInquiry;
  window.closeInquiry = closeInquiry;
  window.sendInquiry = sendInquiry;

  function initFromUrl() {
    const p = new URLSearchParams(window.location.search);
    if (p.get('subject')) $('fSubject').value = p.get('subject');
    if (p.get('q')) $('fQuery').value = p.get('q');
    if (p.get('day')) $('fDay').value = p.get('day');
    if (p.get('onlyFree') === '0') $('fFree').checked = false;
  }

  document.addEventListener('DOMContentLoaded', () => {
    initFromUrl();

    ['fSubject', 'fQuery'].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') searchGroups(); });
    });

    searchGroups();
    loadSearchAds();
  });
})();
