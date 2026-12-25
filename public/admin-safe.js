/* İstifadəçinin yazdığı mətn (ad, sual, fənn) admin səhifəsində kod kimi işləməsin:
   serverdən gələn mətnlərdə HTML işarələri zərərsiz oxşarları ilə əvəz olunur.
   Tənzimləmələr istisnadır: oradakı açarlar dəyişməməlidir, onlar yalnız sahələrə yazılır. */
(function () {
  const swap = { '<': '‹', '>': '›', '"': '”', "'": '’', '`': '’', '\\': '/' };
  const clean = v => {
    if (typeof v === 'string') return v.replace(/[<>"'`\\]/g, c => swap[c]);
    if (Array.isArray(v)) return v.map(clean);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'password' ? x : clean(x)]));
    return v;
  };
  // Parol olduğu kimi qalır, ona görə səhifəyə yazılanda ayrıca zərərsizləşdirilir
  window.escapeHtml = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

  const originalFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const res = await originalFetch(input, init);
    const url = String(input && input.url || input);
    if (url.includes('/api/') && !url.includes('/api/admin/settings')) {
      const json = res.json.bind(res);
      res.json = async () => clean(await json());
    }
    return res;
  };
})();
