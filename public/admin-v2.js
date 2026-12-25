// Admin panelinin bölmələri: hər dəfə yalnız biri görünür. Məlumatı admin.js doldurur.
(function () {
  const SECTIONS = {
    home: ['Ana səhifə', 'Saytın ümumi vəziyyəti və diqqət istəyən işlər'],
    teachers: ['Müəllimlər', 'Hesablar, abunə və status'],
    courses: ['Kurslar', 'Kurs kabinetləri, haqq və müddət'],
    support: ['Dəstək', 'Müəllimlərin sualları və cavablarınız'],
    finance: ['Maliyyə', 'Gəlir, xərc, biznes kartı və gözlənilən ödənişlər'],
    network: ['Komanda və ödənişlər', 'Kim kimi gətirib, komissiya və ödəniş sorğuları'],
    ads: ['Reklam', 'Bannerlər və harada göründükləri'],
    settings: ['Tənzimləmələr', 'Süni intellekt, ödəniş, online dərs və hesabınız'],
    data: ['Ehtiyat nüsxə', 'Bazanın nüsxələri və təmizlik']
  };
  const SUBS = {
    finance: { book: 'Mühasibat', card: 'Biznes kartı', due: 'Gözlənilən gəlirlər' },
    settings: { ai: 'Süni intellekt', epoint: 'Online ödəniş', jitsi: 'Online dərs', account: 'Hesab və köməkçilər' }
  };
  const SEEN = {
    teachers: ['teachers', 'adminTeachersBadge'],
    network: ['payments', 'adminPendingPaymentsBadge'],
    support: ['support', 'adminSupportBadge']
  };
  const $ = id => document.getElementById(id);
  const lastSub = {};
  let current = 'home';

  function show(sec, sub, keepScroll) {
    if (!SECTIONS[sec]) sec = 'home';
    current = sec;
    const subs = SUBS[sec];
    if (subs) lastSub[sec] = subs[sub] ? sub : (lastSub[sec] || Object.keys(subs)[0]);

    document.querySelectorAll('#avContent > [data-sec]').forEach(el => {
      const on = el.dataset.sec === sec && (!subs || el.dataset.sub === lastSub[sec]);
      el.toggleAttribute('data-off', !on);
    });

    $('avTitle').textContent = SECTIONS[sec][0];
    $('avHint').textContent = SECTIONS[sec][1];
    $('avPills').innerHTML = subs ? Object.entries(subs).map(([k, v]) =>
      `<button type="button" class="av-pill" data-pill="${k}" aria-pressed="${k === lastSub[sec]}">${v}</button>`).join('') : '';

    document.querySelectorAll('[data-go]').forEach(b => {
      if (b.dataset.go === sec) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    closeMenu();

    if (SEEN[sec]) {
      localStorage.setItem(`adminSeen_${SEEN[sec][0]}`, String(Date.now()));
      setAdminBadge(SEEN[sec][1], 0);
    }
    history.replaceState(null, '', '#' + sec + (subs ? '/' + lastSub[sec] : ''));
    if (sec === 'home') loadHome();
    if (!keepScroll) window.scrollTo(0, 0);
  }

  function closeMenu() {
    $('avNav').classList.remove('open');
    $('avMore').setAttribute('aria-expanded', 'false');
  }

  const getJson = url => fetch(url).then(r => r.json()).catch(() => ({}));

  async function loadHome() {
    const [tickets, requests, billing, courses, backups] = await Promise.all([
      getJson('/api/support/tickets'), getJson('/api/admin/payment-requests'),
      getJson('/api/admin/teachers-billing'), getJson('/api/admin/courses'), getJson('/api/admin/backups')
    ]);
    const open = (tickets.tickets || []).filter(t => t.status === 'open').length;
    const pending = (requests.requests || []).filter(r => r.status === 'pending').length;
    const debtors = (billing.teachers || []).filter(t => t.state === 'debt').length;
    if (courses.courses) $('statCoursesCount').textContent = courses.courses.length;

    const last = (backups.backups || [])[0];
    const hours = last ? Math.round((Date.now() - new Date(last.at)) / 3600000) : null;
    const row = (level, title, note, go, label) =>
      `<button type="button" class="av-row" data-go-row="${go}"><span class="av-dot ${level}"></span><span>${title}<small>${note}</small></span><span class="av-go">${label}</span></button>`;

    $('avAttention').innerHTML = [
      open ? row('bad', `${open} sual cavab gözləyir`, 'Müəllimlər sizə yazıb', 'support', 'Cavabla')
        : row('', 'Cavabsız sual yoxdur', 'Müəllimlərin müraciətləri', 'support', 'Aç'),
      pending ? row('bad', `${pending} ödəniş sorğusu təsdiq gözləyir`, 'Müəllim ödənişləri', 'network', 'Yoxla')
        : row('', 'Gözləyən ödəniş sorğusu yoxdur', 'Müəllim ödənişləri', 'network', 'Aç'),
      debtors ? row('warn', `${debtors} müəllim borclu görünür`, 'Abunə haqqı', 'teachers', 'Bax')
        : row('', 'Borclu müəllim yoxdur', 'Abunə haqqı', 'teachers', 'Aç'),
      hours === null ? row('bad', 'Ehtiyat nüsxə tapılmadı', 'Bazanın nüsxəsi', 'data', 'Yarat')
        : row(hours > 26 ? 'bad' : '', hours < 1 ? 'Son nüsxə bir saatdan az əvvəl alınıb' : `Son nüsxə ${hours} saat əvvəl alınıb`, 'Bazanın nüsxəsi', 'data', 'Bax')
    ].join('');
  }

  document.addEventListener('click', e => {
    const go = e.target.closest('[data-go],[data-go-row]');
    if (go) return show(go.dataset.go || go.dataset.goRow);
    const pill = e.target.closest('[data-pill]');
    if (pill) return show(current, pill.dataset.pill, true);
    if (e.target.closest('#avMore')) {
      const opened = $('avNav').classList.toggle('open');
      return $('avMore').setAttribute('aria-expanded', String(opened));
    }
    if (!e.target.closest('#avNav')) closeMenu();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });

  // admin.js hansısa karta keçmək istəsə, onun bölməsini aç
  window.scrollToAdminSection = id => {
    const card = $(id) && $(id).closest('[data-sec]');
    if (card) show(card.dataset.sec, card.dataset.sub);
  };

  const originalShow = window.showAdminDashboard;
  window.showAdminDashboard = function () {
    document.body.classList.add('av-on');
    $('avTabs').classList.add('show');
    const [sec, sub] = location.hash.slice(1).split('/');
    show(sec || 'home', sub);
    return originalShow.apply(this, arguments);
  };
})();
