/* İctimai müəllim profili: bioqrafiya, kitablar, videolar, qruplar */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  let currentTeacherId = null;
  let selectedGroupId = null;

  function lines(text) {
    return String(text || '').split('\n').map(s => s.trim()).filter(Boolean);
  }

  function youtubeId(url) {
    const m = String(url).match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/);
    return m ? m[1] : null;
  }

  function safeUrl(url) {
    const u = String(url || '').trim();
    if (/^https?:\/\//i.test(u)) return u;
    return '';
  }

  function contactBtn(label, href) {
    if (!href) return '';
    return `<a href="${esc(href)}" target="_blank" rel="noopener" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-xl text-[11px] font-bold text-slate-700">${esc(label)}</a>`;
  }

  function feeLabel(g) {
    if (!g.feeAmount) return 'Qiymət göstərilməyib';
    return g.feeType === 'per_lesson' ? `${g.feeAmount} AZN / dərs` : `${g.feeAmount} AZN / ay`;
  }

  function section(title, bodyHtml, icon) {
    if (!bodyHtml) return '';
    return `
      <section class="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-2">
        <h2 class="text-sm font-extrabold text-slate-900">${icon || ''} ${esc(title)}</h2>
        <div class="text-[12px] text-slate-700 leading-relaxed">${bodyHtml}</div>
      </section>
    `;
  }

  function render(data) {
    const t = data.teacher;
    const groups = data.groups || [];
    const main = $('profileMain');

    const photo = safeUrl(t.photoUrl);
    const avatar = photo
      ? `<img src="${esc(photo)}" alt="${esc(t.name)}" class="w-20 h-20 rounded-3xl object-cover border border-slate-200">`
      : `<div class="w-20 h-20 rounded-3xl bg-indigo-50 text-indigo-700 flex items-center justify-center text-2xl font-extrabold border border-indigo-100">${esc(String(t.name || 'M').charAt(0))}</div>`;

    const tg = t.telegram ? (t.telegram.startsWith('http') ? t.telegram : `https://t.me/${t.telegram.replace(/^@/, '')}`) : '';
    const ig = t.instagram ? (t.instagram.startsWith('http') ? t.instagram : `https://instagram.com/${t.instagram.replace(/^@/, '')}`) : '';
    const site = safeUrl(t.website);
    const phoneHref = t.phone ? `tel:${String(t.phone).replace(/[^0-9+]/g, '')}` : '';

    const bioHtml = lines(t.bio).map(p => `<p class="mb-2">${esc(p)}</p>`).join('');
    const eduHtml = lines(t.education).map(p => `<p class="mb-1">${esc(p)}</p>`).join('');
    const workHtml = lines(t.workplaces).map(p => `<p class="mb-1">• ${esc(p)}</p>`).join('');
    const certHtml = lines(t.certificates).map(p => `<p class="mb-1">• ${esc(p)}</p>`).join('');
    const achHtml = lines(t.achievements).map(p => `<p class="mb-1">• ${esc(p)}</p>`).join('');
    const methodHtml = lines(t.methods).map(p => `<p class="mb-1">• ${esc(p)}</p>`).join('');

    const books = lines(t.books);
    const booksHtml = books.length
      ? `<ul class="space-y-1">${books.map(b => `<li class="flex items-start gap-1.5"><span>📕</span><span>${esc(b)}</span></li>`).join('')}</ul>`
      : '';

    const videos = lines(t.youtubeLinks);
    const videoHtml = videos.length
      ? videos.map(v => {
        const id = youtubeId(v);
        if (id) {
          return `<div class="aspect-video rounded-2xl overflow-hidden border border-slate-200 mb-2">
            <iframe class="w-full h-full" src="https://www.youtube.com/embed/${esc(id)}" title="YouTube" frameborder="0" allowfullscreen></iframe>
          </div>`;
        }
        const url = safeUrl(v);
        return url ? `<a href="${esc(url)}" target="_blank" rel="noopener" class="block text-[12px] text-indigo-700 font-bold hover:underline mb-1">▶ ${esc(url)}</a>` : '';
      }).join('')
      : '';

    const groupsHtml = groups.length
      ? groups.map(g => {
        const free = Number(g.freeSeats) || 0;
        const seatsBadge = g.showSeats
          ? `<span class="text-[10px] font-bold px-2 py-1 rounded-full ${free > 0 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}">
               ${free > 0 ? free + ' boş yer' : 'Yer yoxdur'}
             </span>`
          : '';

        const priceText = g.priceHidden ? 'Qiymət: müəllimlə dəqiqləşdirin' : feeLabel(g);

        return `
          <div class="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-2">
            <div class="flex items-start justify-between gap-2">
              <div>
                <h3 class="text-xs font-extrabold text-slate-900">${esc(g.name)}</h3>
                <p class="text-[11px] text-slate-500">${esc(g.schedule || 'Cədvəl göstərilməyib')}</p>
              </div>
              ${seatsBadge}
            </div>
            <div class="flex items-center justify-between text-[11px] text-slate-600">
              <span>${g.area ? '📍 ' + esc(g.area) + ' · ' : ''}${g.routes ? '🚌 ' + esc(g.routes) + ' · ' : ''}💰 ${esc(priceText)}</span>
            </div>
            <button onclick="openInquiry('${g.id}', '${esc(String(g.name).replace(/'/g, "\\'"))}')"
              class="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold rounded-xl transition">
              ✉️ Maraqlanıram
            </button>
          </div>
        `;
      }).join('')
      : `<p class="text-xs text-slate-400">Hazırda paylaşılmış qrup yoxdur.</p>`;

    main.innerHTML = `
      <div class="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col sm:flex-row items-start gap-4">
        ${avatar}
        <div class="flex-1 space-y-1">
          <h1 class="text-xl font-extrabold text-slate-900">${esc(t.fullName || t.name)}</h1>
          <p class="text-xs text-slate-600 font-semibold">${esc(t.subject)}${t.experienceYears ? ' · ' + esc(t.experienceYears) + ' il təcrübə' : ''}</p>
          ${t.languages ? `<p class="text-[11px] text-slate-500">Dillər: ${esc(t.languages)}</p>` : ''}
          ${t.address ? `<p class="text-[11px] text-slate-500">📍 ${esc(t.address)}</p>` : ''}
          ${(t.lat && t.lng) ? `<a href="https://maps.google.com/?q=${t.lat},${t.lng}" target="_blank" rel="noopener" class="inline-block text-[11px] text-indigo-600 font-bold hover:underline">🗺️ Xəritədə bax</a>` : ''}
          <div class="flex flex-wrap gap-2 pt-2">
            ${contactBtn('✈️ Telegram', tg)}
            ${contactBtn('📸 Instagram', ig)}
            ${contactBtn('🌐 Veb sayt', site)}
            ${t.phone ? contactBtn('📞 ' + t.phone, phoneHref) : ''}
            <button onclick="shareProfile()" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-xl text-[11px] font-bold text-slate-700">🔗 Elanı paylaş</button>
          </div>
        </div>
      </div>

      ${section('Haqqımda', bioHtml, '👤')}
      ${section('Təhsil', eduHtml, '🎓')}
      ${section('İş yerləri / təcrübə', workHtml, '💼')}
      ${section('Sertifikatlar', certHtml, '📜')}
      ${section('Nailiyyətlər', achHtml, '🏆')}
      ${section('Tədris metodu', methodHtml, '🧩')}
      ${section('İstifadə etdiyim kitablar', booksHtml, '📚')}
      ${videoHtml ? section('Video dərslər / YouTube', videoHtml, '🎬') : ''}

      <section class="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-3">
        <h2 class="text-sm font-extrabold text-slate-900">👥 Qruplar və boş yerlər</h2>
        <div class="space-y-3">${groupsHtml}</div>
      </section>

      <div id="profileAds" class="space-y-2"></div>
    `;

    loadProfileAds();
  }

  async function loadProfile() {
    const id = new URLSearchParams(window.location.search).get('id');
    if (!id) {
      $('profileMain').innerHTML = '<div class="p-10 text-center text-sm text-slate-400">Müəllim göstərilməyib.</div>';
      return;
    }
    currentTeacherId = id;

    try {
      const res = await fetch(`/api/teachers/${encodeURIComponent(id)}/public-profile`);
      const data = await res.json();
      if (!data.success) {
        $('profileMain').innerHTML = '<div class="p-10 text-center text-sm text-slate-400">Müəllim tapılmadı.</div>';
        return;
      }
      render(data);
      document.title = `${data.teacher.name} — RepetitorAI`;
    } catch (e) {
      $('profileMain').innerHTML = `<div class="p-10 text-center text-sm text-rose-500">Xəta: ${esc(e.message)}</div>`;
    }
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
      alert('✅ Müraciətiniz müəllimə göndərildi.');
    } catch (e) {
      err.innerText = 'Xəta: ' + e.message;
      err.classList.remove('hidden');
    }
  }

  function adHtml(ad) {
    const media = ad.mediaUrl
      ? (/\.(png|jpe?g|webp|gif)$/i.test(ad.mediaUrl)
        ? `<img src="${esc(ad.mediaUrl)}" class="w-full h-32 object-cover rounded-xl" alt="">`
        : `<a href="${esc(ad.mediaUrl)}" target="_blank" rel="noopener" class="text-[11px] text-indigo-700 underline">▶ Media</a>`)
      : '';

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

  async function loadProfileAds() {
    const box = $('profileAds');
    if (!box) return;

    try {
      const res = await fetch('/api/ads?audience=parent&placement=profile');
      const data = await res.json();
      if (!data.ads || data.ads.length === 0) return;
      box.innerHTML = data.ads.map(adHtml).join('');
    } catch (e) { /* reklam yüklənmədi */ }
  }

  function shareProfile() {
    const url = window.location.href;
    if (navigator.share) {
      navigator.share({ title: 'RepetitorAI — müəllim elanı', url }).catch(() => {});
      return;
    }
    if (navigator.clipboard) {
      navigator.clipboard.writeText(url)
        .then(() => alert('Link kopyalandı — paylaşa bilərsiniz.'))
        .catch(() => {});
    }
  }

  window.shareProfile = shareProfile;

  window.openInquiry = openInquiry;
  window.closeInquiry = closeInquiry;
  window.sendInquiry = sendInquiry;

  document.addEventListener('DOMContentLoaded', loadProfile);
})();
