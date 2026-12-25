// "Tapşırıq yarat": 1) şəkillər  2) yoxlama  3) ayarlar  4) göndər.
// Suallar bir siyahıdadır. Yarımçıq iş bu brauzerdə (IndexedDB) özü yadda qalır.
(function () {
  const $ = id => document.getElementById(id);
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  // Düsturlardakı sadə işarələr qalır, qalan HTML yazı kimi göstərilir
  const rich = v => esc(v).replace(/&#60;(\/?(?:sub|sup|b|i|u)|br ?\/?)&#62;/gi, '<$1>');
  const STEPS = ['Şəkillər', 'Yoxlama', 'Ayarlar', 'Göndər'];
  const KINDS = {
    question: ['Sual səhifələri', 'Testlərin olduğu şəkillər', 'Sual şəkli əlavə et'],
    topic: ['Mətn səhifələri', 'Yalnız suallar mətnə aiddirsə (mövzu, oxu parçası)', 'Mətn şəkli əlavə et'],
    key: ['Cavab kartı', 'Varsa əlavə edin, AI cavabları buradan götürər', 'Kart əlavə et']
  };

  const empty = () => ({ step: 1, questions: [], passages: [], title: '', category: 'exam', groupId: '', timeMode: 'free', minutes: 30, editing: null });
  let W = empty();
  let files = { question: [], topic: [], key: [] };
  let busy = '';
  let message = null; // { type, text }
  let sent = null;
  let editingId = null;
  let seq = 0;
  let subjectBox = null;
  const pageOf = new Map(); // sual hansı şəkildən oxunub

  const newId = () => `q_${Date.now()}_${++seq}`;
  const isMissing = q => {
    if (!String(q.text || '').trim() && !q.questionImage && !q.visual) return 'Sualın mətni boşdur';
    if (q.figureState === 'check') return 'Çəkilmiş fiquru yoxlayın';
    const opts = q.options || [];
    if (q.solving && !q.correctAnswer) return 'AI bu sualı həll edir';
    if (!q.correctAnswer || q.needsReview) return 'Düzgün cavabı seçin';
    if (opts.length && !opts.some(o => o.key === q.correctAnswer)) return 'Düzgün cavabı seçin';
    return '';
  };
  const missing = () => W.questions.filter(isMissing);
  const hasWork = () => W.questions.length > 0 || W.passages.some(p => String(p.text || '').trim());

  // ---------- Qaralamanın brauzerdə saxlanması ----------
  function draftStore(mode, run) {
    return new Promise(resolve => {
      const open = indexedDB.open('repetitor-drafts', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('drafts');
      open.onerror = () => resolve(null);
      open.onsuccess = () => {
        const tx = open.result.transaction('drafts', mode);
        const req = run(tx.objectStore('drafts'));
        tx.oncomplete = () => { open.result.close(); resolve(req.result); };
        tx.onerror = () => { open.result.close(); resolve(null); };
      };
    });
  }
  let saveTimer = null;
  function autosave() {
    clearTimeout(saveTimer);
    if (!activeTeacher) return;
    const key = activeTeacher.id;
    saveTimer = setTimeout(() => {
      const copy = JSON.parse(JSON.stringify({ ...W, subject: $('aiSubject').value }));
      draftStore('readwrite', s => hasWork() ? s.put(copy, key) : s.delete(key));
    }, 400);
  }
  async function restoreDraft() {
    if (hasWork() || !activeTeacher) return;
    const saved = await draftStore('readonly', s => s.get(activeTeacher.id));
    if (!saved || hasWork()) return;
    W = Object.assign(empty(), saved);
    W.questions.forEach(q => {
      if (q.figureState === 'drawing') q.figureState = 'failed';
      if (q.solving) { q.solving = false; q.aiUnsure = true; }
      if (q.needsReview && q.correctAnswer) { q.needsReview = false; q.aiUnsure = true; }
    });
    if (saved.subject) $('aiSubject').value = saved.subject;
    message = { type: 'info', text: 'Yarımçıq qalmış tapşırığınız açıldı.', reset: true };
    render();
  }

  function reset(keepMessage) {
    Object.values(files).flat().forEach(f => URL.revokeObjectURL(f.url));
    files = { question: [], topic: [], key: [] };
    W = empty();
    if (activeTeacher) $('aiSubject').value = activeTeacher.subject || '';
    if (!keepMessage) message = null;
    sent = null;
    autosave();
    render();
  }

  // ---------- Çəkiliş ----------
  function render() {
    const root = $('awRoot');
    if (!root) return;
    const bad = missing().length;
    $('awSteps').innerHTML = STEPS.map((name, i) => {
      const n = i + 1;
      const done = n < W.step && !(n === 2 && bad);
      return `<button type="button" class="aw-step ${done ? 'done' : ''}" data-aw="step" data-v="${n}" ${n === W.step ? 'aria-current="step"' : ''} ${busy ? 'disabled' : ''}><b>${done ? '✓' : n}</b>${name}</button>`;
    }).join('');

    $('tab-photo').appendChild(subjectBox); // çəkilişdə silinməsin
    const editNote = W.editing ? `<div class="aw-note"><span>Köhnə tapşırığı düzəldirsiniz: ${esc(W.editing.title)}</span><button type="button" data-aw="reset">Düzəlişdən çıx</button></div>` : '';
    const note = message ? `<div class="aw-note ${message.type}" role="status"><span>${esc(message.text)}</span>${message.reset ? '<button type="button" data-aw="reset">Sil, yenisini başla</button>' : ''}</div>` : '';
    root.innerHTML = editNote + note + '<div class="aw-card">' + (sent ? doneView() : [photosView, checkView, settingsView, sendView][W.step - 1]()) + '</div>';
    subjectBox.hidden = !!sent || W.step !== 1;
    if (!subjectBox.hidden) $('awSubjectSlot').appendChild(subjectBox);
  }

  function photosView() {
    const group = kind => {
      const [title, hint, add] = KINDS[kind];
      return `<div class="aw-group"><div class="aw-group-head"><p>${title}<small>${hint}</small></p>
        <label class="aw-drop aw-btn sec small">${add}<input type="file" accept="image/*" multiple data-files="${kind}" ${busy ? 'disabled' : ''}></label></div>
        <div class="aw-thumbs">${files[kind].map(f => `<div class="aw-thumb ${f.state}"><img src="${f.url}" alt="${esc(f.file.name)}">
          ${busy ? '' : `<button type="button" data-aw="unfile" data-v="${f.id}" aria-label="Şəkli sil">×</button>`}
          <small data-thumb="${f.id}">${f.state === 'ok' ? 'Oxundu' : f.state === 'err' ? 'Oxunmadı' : busy ? 'Oxunur' : 'Gözləyir'}</small></div>`).join('')}</div></div>`;
    };
    const waiting = Object.values(files).flat().filter(f => f.state !== 'ok').length;
    return `<h2>Şəkilləri əlavə edin</h2><p class="aw-lead">AI sualları şəkildən oxuyacaq. Düz çəkilmiş, işıqlı şəkil daha dəqiq oxunur.</p>
      <div id="awSubjectSlot"></div>${group('question')}
      <details class="aw-group" ${files.topic.length || files.key.length || W.extraOpen ? 'open' : ''} id="awExtra"><summary>Əlavə: mətn səhifəsi və cavab kartı</summary>${group('topic')}${group('key')}</details>
      <div class="aw-actions"><button type="button" class="aw-btn sec" data-aw="manual" ${busy ? 'disabled' : ''}>Şəkilsiz, özüm yazıram</button>
      <div>${W.questions.length ? `<button type="button" class="aw-btn sec" data-aw="step" data-v="2" ${busy ? 'disabled' : ''}>Suallara keç (${W.questions.length})</button>` : ''}
      <button type="button" class="aw-btn" data-aw="read" ${busy || !waiting ? 'disabled' : ''}><span id="awBusy">${busy ? esc(busy) : 'Sualları oxu'}</span></button></div></div>`;
  }

  function figureView(q) {
    if (q.figureState === 'check' && q.figure) {
      const odd = FigureDraw.problems(q.figure);
      return `<div class="aw-fig"><div><b>Kodun çəkdiyi</b>${window.renderQuestionVisualHTML({ visual: q.figure })}<button type="button" class="aw-btn small" data-aw="usedraw" data-v="${esc(q.id)}">Çəkilmişi götür</button></div>
        <div><b>Kitabdakı</b>${window.renderQuestionVisualHTML({ questionImage: q.cropImage })}<button type="button" class="aw-btn sec small" data-aw="useimage" data-v="${esc(q.id)}">Şəkli götür</button></div></div>
        <p class="aw-expl">Hər üzü və işarəni kitabla tutuşdurun.${odd ? ` <b style="color:var(--aw-bad)">Diqqət: ${esc(odd)} çəkilib, 6 olmalıdır.</b>` : ''}</p>`;
    }
    const tools = q.figureState === 'drawing' ? '<span class="aw-expl">Fiqur çəkilir...</span>'
      : q.figure ? `<button type="button" class="aw-link" data-aw="compare" data-v="${esc(q.id)}">Çəkilmişlə şəkli müqayisə et</button>`
        : q.cropImage ? `<button type="button" class="aw-link" data-aw="draw" data-v="${esc(q.id)}">Fiquru kodla çəkdir</button>${q.figureState === 'failed' ? ` <span class="aw-expl">${q.figureBusy ? 'AI hazırda yüklüdür, bir az sonra yenidən basın.' : 'Çəkmək alınmadı, təmizlənmiş şəkil qaldı.'}</span>` : ''}` : '';
    return window.renderQuestionVisualHTML(q) + tools;
  }

  function questionCard(q) {
    const why = isMissing(q);
    const n = W.questions.indexOf(q) + 1;
    const visual = q.visual && q.visual.headers && q.visual.rows;
    const text = visual && window.getCleanQuestionText ? window.getCleanQuestionText(q) : q.text;
    const opts = q.options || [];
    return `<article class="aw-q ${why && !q.solving ? 'bad' : ''}" data-q="${esc(q.id)}">
      <div class="aw-q-head"><b>${n}. ${esc(q.header || 'Sual')}</b><span>${Number(q.points) || 10} bal</span>
        <div><button type="button" data-aw="edit" data-v="${esc(q.id)}">Düzəlt</button><button type="button" data-aw="del" data-v="${esc(q.id)}">Sil</button></div></div>
      ${W.passages.length ? `<label class="aw-field"><select data-passage="${esc(q.id)}" aria-label="Sualın mətni"><option value="">Mətnə aid deyil</option>${W.passages.map((p, i) => `<option value="p${i + 1}" ${q.passageId === 'p' + (i + 1) ? 'selected' : ''}>${esc(p.title || 'Mətn ' + (i + 1))}</option>`).join('')}</select></label>` : ''}
      <p class="aw-q-text">${rich(text)}</p>${figureView(q)}
      ${opts.length ? `<div class="aw-opts">${opts.map(o => `<button type="button" class="aw-opt" data-aw="answer" data-v="${esc(q.id)}" data-key="${esc(o.key)}" aria-pressed="${!why && o.key === q.correctAnswer}"><b>${esc(o.key)})</b><span>${rich(o.text)}</span></button>`).join('')}</div>`
        : (q.correctAnswer ? `<p class="aw-expl"><b>Cavab:</b> ${esc(q.correctAnswer)}</p>` : '')}
      ${why && !q.solving ? `<p class="aw-ask">${why}${opts.length && why.startsWith('Düzgün') ? ': doğru variantın üstünə basın' : ''}</p>` : q.solving ? '<p class="aw-expl">AI bu sualı həll edir...</p>' : q.aiUnsure ? '<p class="aw-warn">AI bu cavabda tərəddüd edir, bir baxın.</p>' : ''}
      ${q.explanation ? `<p class="aw-expl"><b>İzah:</b> ${rich(q.explanation)}</p>` : ''}</article>`;
  }

  const undrawn = () => W.questions.filter(q => q.cropImage && !q.figure && q.figureState !== 'drawing');

  function checkView() {
    const wait = missing().filter(q => q.solving);
    const bad = missing().filter(q => !q.solving);
    const doubt = W.questions.filter(q => !bad.includes(q) && !wait.includes(q) && q.aiUnsure && !q.solving);
    const good = W.questions.filter(q => !bad.includes(q) && !wait.includes(q) && !doubt.includes(q));
    const left = W.questions.filter(q => q.solving).length;
    return `<h2>Sualları yoxlayın</h2><p class="aw-lead">${W.questions.length ? `Cəmi ${W.questions.length} sual. Cavabları AI qoyub, dəyişmək üçün variantın üstünə basın.` : 'Hələ sual yoxdur.'}</p>
      ${left ? `<div class="aw-note"><span>AI sualları həll edir: ${left} sual qalıb. Bu vaxt baxa bilərsiniz.</span></div>` : ''}
      <details id="passages" ${W.passagesOpen ? 'open' : ''}><summary>Mətnlər (${W.passages.length})</summary>
        ${W.passages.map((p, i) => `<div class="aw-passage"><div><input type="text" data-ptitle="${i}" value="${esc(p.title)}" placeholder="Mətnin adı" aria-label="Mətnin adı"><button type="button" class="aw-btn sec small" data-aw="delpassage" data-v="${i}">Sil</button></div>
          <textarea rows="5" data-ptext="${i}" placeholder="Mətni bura yazın" aria-label="Mətn">${esc(p.text)}</textarea></div>`).join('')}
        <p style="margin-top:10px"><button type="button" class="aw-btn sec small" data-aw="addpassage">Mətn əlavə et</button></p></details>
      ${undrawn().length > 1 ? `<p style="margin-top:10px"><button type="button" class="aw-btn sec small" data-aw="drawall">Bütün fiqurları kodla çəkdir (${undrawn().length})</button></p>` : ''}
      ${bad.length ? `<p class="aw-sec bad">Cavabsız: ${bad.length}. Cavab seçilməsə, tapşırığa düşməyəcək.</p>${bad.map(questionCard).join('')}` : ''}
      ${doubt.length ? `<p class="aw-sec">AI tərəddüd edib, bir baxın: ${doubt.length}</p>${doubt.map(questionCard).join('')}` : ''}
      ${wait.length ? `<p class="aw-sec">AI həll edir: ${wait.length}</p>${wait.map(questionCard).join('')}` : ''}
      ${good.length ? `<p class="aw-sec">Hazır: ${good.length}</p>${good.map(questionCard).join('')}` : ''}
      ${W.questions.length ? '' : '<p class="aw-empty">Şəkildən oxuyun və ya sualı özünüz yazın.</p>'}
      <div class="aw-actions"><button type="button" class="aw-btn sec" data-aw="step" data-v="1">Geri</button>
      <div><button type="button" class="aw-btn sec" data-aw="add">Sual əlavə et</button><button type="button" class="aw-btn" data-aw="step" data-v="3" ${W.questions.length ? '' : 'disabled'}>Ayarlara keç</button></div></div>`;
  }

  const groups = () => (typeof currentGroups !== 'undefined' && currentGroups) || [];
  const defaultTitle = () => `${($('aiSubject').value || 'Tapşırıq').trim()} — ${W.category === 'homework' ? 'Gündəlik tapşırıq' : 'İmtahan'}`;

  function settingsView() {
    const radio = (name, value, label) => `<label><input type="radio" name="${name}" value="${value}" data-set="${name}" ${W[name] === value ? 'checked' : ''}>${label}</label>`;
    return `<h2>Ayarlar</h2><p class="aw-lead">Şagirdlər tapşırığı bu ad və vaxtla görəcək.</p>
      <label class="aw-field"><span>Tapşırığın adı</span><input type="text" data-set="title" maxlength="120" value="${esc(W.title)}" placeholder="${esc(defaultTitle())}"></label>
      <div class="aw-field"><p class="aw-legend">Növü</p><div class="aw-choice">${radio('category', 'exam', 'İmtahan')}${radio('category', 'homework', 'Gündəlik tapşırıq')}</div></div>
      <label class="aw-field"><span>Hansı qrupa</span><select data-set="groupId"><option value="">Qrup seçin</option>${groups().map(g => `<option value="${esc(g.id)}" ${W.groupId === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
      <div class="aw-field"><p class="aw-legend">Vaxt</p><div class="aw-choice">${radio('timeMode', 'free', 'Vaxt məhdudiyyəti yoxdur')}${radio('timeMode', 'timed', 'Vaxt verilir')}</div></div>
      ${W.timeMode === 'timed' ? `<label class="aw-field" style="max-width:220px"><span>Neçə dəqiqə</span><input type="number" min="1" max="300" data-set="minutes" value="${Number(W.minutes) || 30}"></label>` : ''}
      <div class="aw-actions"><button type="button" class="aw-btn sec" data-aw="step" data-v="2">Geri</button><button type="button" class="aw-btn" data-aw="step" data-v="4">Son baxışa keç</button></div>`;
  }

  function sendView() {
    const bad = missing().length;
    const group = groups().find(g => g.id === W.groupId);
    const fix = [];
    if (!W.questions.length) fix.push(['Sual yoxdur.', 1, 'Şəkil əlavə et']);
    const left = W.questions.filter(q => q.solving).length;
    const doubt = W.questions.filter(q => q.aiUnsure && !q.solving).length;
    if (left) fix.push([`AI ${left} sualı hələ həll edir.`, 2, 'Suallara bax']);
    else if (bad && bad === W.questions.length) fix.push(['Cavabı olan sual yoxdur.', 2, 'Suallara bax']);
    const ready = W.questions.filter(q => !isMissing(q));
    const old = W.editing && !W.editing.draft; // göndərilmiş tapşırıqdan sual səssizcə çıxmasın
    if (!group) fix.push(['Qrup seçilməyib.', 3, 'Qrup seç']);
    const points = ready.reduce((a, q) => a + (Number(q.points) || 10), 0);
    const rows = [['Ad', W.title.trim() || defaultTitle()], ['Növ', W.category === 'homework' ? 'Gündəlik tapşırıq' : 'İmtahan'], ['Qrup', group ? group.name : '—'],
      ['Sual', `${ready.length} sual, ${points} bal`], ['Vaxt', W.timeMode === 'timed' ? `${W.minutes} dəqiqə` : 'Məhdudiyyət yoxdur']];
    const off = busy ? 'disabled' : '';
    return `<h2>Son baxış</h2><p class="aw-lead">Hər şey düzdürsə, qrupa göndərin.</p>
      ${fix.map(([t, s, l]) => `<div class="aw-note bad"><span>${t}</span><button type="button" data-aw="step" data-v="${s}">${l}</button></div>`).join('')}
      ${!left && bad && ready.length ? `<div class="aw-note bad"><span>${old ? `Cavabsız sual: ${bad}. Dəyişikliyi saxlamaq üçün cavabını seçin.` : `Cavabsız sual: ${bad}. Tapşırığa düşməyəcək, sizdə qalacaq.`}</span><button type="button" data-aw="step" data-v="2">Suallara bax</button></div>` : ''}
      ${!left && doubt ? `<div class="aw-note"><span>AI ${doubt} cavabda tərəddüd edib. Göndərməyə mane olmur.</span><button type="button" data-aw="step" data-v="2">Bax</button></div>` : ''}
      <dl class="aw-sum">${rows.map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>
      <div class="aw-actions"><button type="button" class="aw-btn sec" data-aw="step" data-v="3" ${off}>Geri</button><div>
      ${W.editing && !W.editing.draft
        ? `<button type="button" class="aw-btn sec" data-aw="send" data-v="new" ${off || fix.length ? 'disabled' : ''}>Yeni tapşırıq kimi göndər</button><button type="button" class="aw-btn" data-aw="send" data-v="update" ${off || fix.length || bad ? 'disabled' : ''}>Dəyişikliyi yadda saxla</button>`
        : `<button type="button" class="aw-btn sec" data-aw="send" data-v="draft" ${off || !W.questions.length ? 'disabled' : ''}>Qaralama saxla</button><button type="button" class="aw-btn" data-aw="send" data-v="publish" ${off || fix.length ? 'disabled' : ''}>${busy ? esc(busy) : 'Qrupa göndər'}</button>`}
      </div></div>`;
  }

  function doneView() {
    return `<div class="aw-empty"><h2 style="color:var(--aw-ink)">${esc(sent.head)}</h2><p style="margin:6px 0 18px">${esc(sent.text)}</p>
      ${W.questions.length ? `<button type="button" class="aw-btn" data-aw="step" data-v="2">Qalan suallara bax (${W.questions.length})</button> ` : ''}<button type="button" class="aw-btn ${W.questions.length ? 'sec' : ''}" data-aw="reset">Yeni tapşırıq yarat</button> <button type="button" class="aw-btn sec" data-aw="library">Tapşırıq rəfinə bax</button></div>`;
  }

  // ---------- Şəkildən oxuma ----------
  function addFiles(kind, list) {
    Array.from(list).filter(f => f.type.startsWith('image/')).forEach(file => {
      if (files[kind].some(x => x.file.name === file.name && x.file.size === file.size)) return;
      files[kind].push({ id: `f${++seq}`, file, url: URL.createObjectURL(file), state: 'new' });
    });
    message = null;
    render();
  }

  async function callAi(url, item, extra) {
    try {
      const fd = new FormData();
      fd.append('bookImage', await compressImageForUpload(item.file));
      fd.append('subject', ($('aiSubject').value || 'Ümumi').trim());
      Object.entries(extra || {}).forEach(([k, v]) => fd.append(k, v));
      const res = await fetch(url, { method: 'POST', body: fd, signal: AbortSignal.timeout(130000) });
      const data = await res.json();
      const none = (data.passages && !data.passages.length) || (data.answers && !data.answers.length); // boş cavab "oxundu" sayılmır
      const ok = data.success && !none && !(data.data && data.data.isDemoMode);
      item.state = ok ? 'ok' : 'err';
      return ok ? data : null;
    } catch (e) {
      item.state = 'err';
      return null;
    } finally {
      const mark = document.querySelector(`[data-thumb="${item.id}"]`); // hazır olan şəkil dərhal görünsün
      if (mark) mark.textContent = item.state === 'ok' ? 'Oxundu' : 'Oxunmadı';
    }
  }

  function applyKey(questions, entries) {
    let applied = 0;
    entries.forEach(entry => {
      const same = questions.filter(q => questionNumber(q) === String(entry.number));
      if (same.length !== 1 || same[0].checked) return; // eyni nömrə iki dəfədirsə, müəllim özü seçir
      let ans = String(entry.answer || '').trim().toUpperCase();
      if (ans === 'TRUE' || ans === 'T') ans = 'A';
      if (ans === 'FALSE' || ans === 'F') ans = 'B';
      const opts = same[0].options || [];
      if (!/^[A-E]$/.test(ans) || (opts.length && !opts.some(o => o.key === ans))) return;
      Object.assign(same[0], { correctAnswer: ans, needsReview: false, aiUnsure: false, answerFromKey: true });
      applied++;
    });
    return applied;
  }

  // Fiqur orijinal (kiçildilməmiş) şəkildən kəsilib ağardılır
  async function cropFigure(q, photoUrl, others) {
    const v = q.visual;
    if (v && ((v.headers && v.rows) || (v.type === 'svg' && v.svg))) return;
    if (!q.hasFigure || !Array.isArray(q.bbox) || q.bbox.length !== 4) return;
    q.cropImage = await FigureDraw.cleanCrop(photoUrl, q.bbox, others);
    if (q.cropImage) q.questionImage = q.cropImage;
  }

  // Müəllim yazı yazırsa, yalnız həmin sualın kartı yenilənir
  function refresh(q) {
    const card = document.querySelector(`[data-q="${q.id}"]`);
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && $('awRoot').contains(document.activeElement)) { if (card) card.outerHTML = questionCard(q); }
    else render();
  }

  // AI fiquru təsvir edir, kod çəkir, müəllim təsdiqləyir
  async function drawFigure(q) {
    q.figureState = 'drawing';
    refresh(q);
    try {
      const fd = new FormData();
      const blob = await (await fetch(q.cropImage)).blob();
      fd.append('bookImage', new File([blob], 'fiqur.' + (blob.type.split('/')[1] || 'png'), { type: blob.type }));
      const data = await (await fetch('/api/ai/draw-figure', { method: 'POST', body: fd })).json();
      if (!data.success || !window.renderQuestionVisualHTML({ visual: data.figure }).includes('<svg')) throw new Error(data.busy ? 'busy' : 'bos');
      q.figure = data.figure;
      q.figureState = 'check';
    } catch (e) {
      q.figureState = 'failed';
      q.figureBusy = e.message === 'busy';
    }
    autosave();
    refresh(q);
  }
  async function drawAll(list) {
    const queue = list.filter(q => q.cropImage);
    await Promise.all([1, 2, 3].map(async () => { while (queue.length) await drawFigure(queue.shift()); }));
  }

  async function readPhotos() {
    if (!files.question.length && !W.questions.length && files.topic.length && confirm('Şəkillər "Mətn səhifələri" bölməsindədir. Onlarda suallar da var?')) {
      files.question = files.topic.map(f => ({ ...f, state: 'new' }));
      files.topic = [];
    }
    const todo = kind => files[kind].filter(f => f.state !== 'ok');
    const q = todo('question'), t = todo('topic'), k = todo('key');
    const started = Date.now();
    message = null;
    busy = 'AI oxuyur';
    render();
    const timer = setInterval(() => { if ($('awBusy')) $('awBusy').textContent = `AI oxuyur: ${Math.round((Date.now() - started) / 1000)} saniyə`; }, 1000);

    try {
      const [topics, pages, keys] = await Promise.all([
        Promise.all(t.map(f => callAi('/api/ai/extract-passages', f))),
        Promise.all(q.map(f => callAi('/api/ai/extract-tasks', f, { instruction: 'Bütün sualları tək-tək çıxar' }))),
        Promise.all(k.map(f => callAi('/api/ai/extract-answer-key', f)))
      ]);

      const addPassage = p => {
        const text = String(p.text || '').trim();
        if (text.length <= 20) return null;
        W.passages.push({ title: p.title || `Mətn ${W.passages.length + 1}`, text });
        return `p${W.passages.length}`;
      };
      topics.filter(Boolean).forEach(d => (d.passages || []).forEach(addPassage));

      const fresh = [];
      for (const [i, page] of pages.entries()) {
        if (!page) continue;
        const map = {};
        if (!files.topic.length) (page.data.passages || []).forEach(p => { map[p.id] = addPassage(p); });
        for (const raw of page.data.questions || []) {
          const item = { ...raw, solving: true, id: newId(), points: Number(raw.points) || 10, passageId: map[raw.passageId] || null };
          await cropFigure(item, q[i].url, (page.data.questions || []).filter(x => x !== raw).map(x => x.bbox)); // hər fiqur öz səhifəsindən kəsilir
          pageOf.set(item.id, q[i]);
          fresh.push(item);
        }
      }
      W.questions.push(...fresh);
      if (W.passages.length === 1) fresh.forEach(x => { x.passageId = x.passageId || 'p1'; });

      const entries = keys.filter(Boolean).flatMap(d => d.answers || []);
      W.keyEntries = (W.keyEntries || []).concat(entries);
      applyKey(W.questions, W.keyEntries);

      const failed = [...q, ...t, ...k].filter(f => f.state === 'err').length;
      const none = q.length && !fresh.length;
      if (failed) message = { type: 'bad', text: `${failed} şəkil oxunmadı. Oxunanlar yadda qaldı, "Sualları oxu" düyməsi yalnız qalanları yenidən yoxlayır.` };
      else if (none) message = { type: 'bad', text: 'Bu şəkillərdə sual tapılmadı. Daha aydın şəkil yoxlayın.' };
      else message = { type: 'ok', text: fresh.length ? `${fresh.length} sual oxundu.` : t.length ? 'Mətn oxundu. İndi sual şəkli əlavə edin və ya sualları özünüz yazın.' : 'Şəkillər oxundu.' };
      if (!fresh.length && t.length) W.passagesOpen = true;
      if (!failed && !none && (W.questions.length || t.length)) W.step = 2;
      solveAll(fresh);
    } catch (e) {
      message = { type: 'bad', text: 'Oxumaq alınmadı: ' + e.message };
    } finally {
      clearInterval(timer);
      busy = '';
      autosave();
      render();
    }
  }

  // AI hər sualı özü həll edir və cavabı yerinə qoyur. Müəllimin və cavab kartının cavabına toxunmur.
  async function solveAll(list) {
    const jobs = [], byPage = new Map();
    list.forEach(q => {
      if (q.answerFromKey || q.checked) { q.solving = false; return; }
      if (q.cropImage) return jobs.push({ qs: [q], crop: q.cropImage }); // fiqurlu sual öz yaxın şəkli ilə
      const page = pageOf.get(q.id);
      if (!byPage.has(page)) byPage.set(page, []);
      byPage.get(page).push(q);
    });
    byPage.forEach((qs, page) => { for (let i = 0; i < qs.length; i += 3) jobs.push({ qs: qs.slice(i, i + 3), page }); });
    const subject = ($('aiSubject').value || 'Ümumi').trim();
    const texts = W.passages.map((p, i) => ({ id: `p${i + 1}`, title: p.title, text: p.text }));
    const run = async job => {
      let answers = [];
      try {
        const fd = new FormData();
        if (job.crop) {
          const blob = await (await fetch(job.crop)).blob();
          fd.append('bookImage', new File([blob], 'fiqur.' + (blob.type.split('/')[1] || 'png'), { type: blob.type }));
        } else if (job.page) fd.append('bookImage', await compressImageForUpload(job.page.file));
        fd.append('subject', subject);
        fd.append('questions', JSON.stringify(job.qs.map(({ id, header, text, options, visual, passageId, correctAnswer, cropImage }) => ({ id, header, text, options, visual, passageId, correctAnswer, hasFigure: !!cropImage }))));
        fd.append('passages', JSON.stringify(texts.filter(p => job.qs.some(q => q.passageId === p.id || (!q.passageId && !q.cropImage)))));
        const data = await (await fetch('/api/ai/solve', { method: 'POST', body: fd })).json();
        if (data.success) answers = data.answers || [];
      } catch (e) { console.warn('Həll alınmadı', e); }
      job.qs.forEach(q => {
        q.solving = false;
        pageOf.delete(q.id);
        if (q.checked) return; // müəllim artıq özü seçib
        const a = answers.find(x => x.id === q.id);
        if (a && a.correctAnswer) Object.assign(q, { correctAnswer: a.correctAnswer, explanation: a.explanation || q.explanation, aiUnsure: !!a.unsure, needsReview: false });
        else q.aiUnsure = true;
      });
      autosave();
      job.qs.filter(q => W.questions.includes(q)).forEach(refresh);
    };
    await Promise.all([1, 2, 3, 4].map(async () => { while (jobs.length) await run(jobs.shift()); }));
  }

  // ---------- Göndərmə ----------
  async function send(mode) {
    const draft = mode === 'draft';
    const rest = draft || mode === 'update' ? [] : missing(); // cavabsız suallar göndərilmir, müəllimdə qalır
    const texts = W.passages;
    const passages = [];
    const map = {};
    W.passages.forEach((p, i) => {
      if (!String(p.text || '').trim()) return;
      map[`p${i + 1}`] = `p${passages.length + 1}`;
      passages.push({ id: `p${passages.length + 1}`, title: String(p.title || '').trim() || `Mətn ${passages.length + 1}`, text: String(p.text).trim() });
    });
    const body = {
      teacherId: activeTeacher.id, title: W.title.trim() || defaultTitle(), category: W.category,
      topic: ($('aiSubject').value || '').trim(), subject: ($('aiSubject').value || '').trim(),
      timeMode: W.timeMode, timeLimitMinutes: W.timeMode === 'timed' ? Math.max(1, Number(W.minutes) || 30) : 0,
      // "draft" qrupu heç bir şagirdə uyğun gəlmir, ona görə qaralama görünmür
      groupId: draft ? 'draft' : W.groupId, isDraft: draft, passages,
      questions: W.questions.filter(q => !rest.includes(q)).map(({ cropImage, figure, figureState, figureBusy, sure, blank, solving, ...q }) => ({ ...q, passageId: map[q.passageId] || null, createdAt: q.createdAt || new Date().toISOString() }))
    };
    const url = W.editing && mode !== 'new' ? `/api/assignments/${W.editing.id}/update` : '/api/assignments';

    busy = 'Göndərilir';
    message = null;
    render();
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!data.success) throw new Error(res.status === 401 ? 'giriş vaxtı bitib. Yenidən daxil olun, sual və ayarlar yadda qalıb.' : (data.message || 'server cavab vermədi'));
      const group = groups().find(g => g.id === W.groupId);
      reset(true);
      if (rest.length) { Object.assign(W, { questions: rest, passages: texts, step: 2 }); autosave(); }
      message = null;
      sent = draft ? { head: 'Qaralama saxlanıldı', text: 'Şagirdlər onu görmür. Tapşırıq rəfindən açıb davam edə bilərsiniz.' }
        : mode === 'update' ? { head: 'Dəyişiklik yadda saxlanıldı', text: body.title }
          : { head: 'Tapşırıq göndərildi', text: `${body.title}, ${body.questions.length} sual, qrup: ${group ? group.name : ''}.${rest.length ? ` Cavabsız ${rest.length} sual göndərilmədi, sizdə qaldı.` : ''}` };
      if (typeof loadResults === 'function') loadResults();
    } catch (e) {
      message = { type: 'bad', text: 'Alınmadı: ' + e.message };
    } finally {
      busy = '';
      render();
      window.scrollTo(0, 0);
    }
  }

  // ---------- Sual pəncərəsi ----------
  window.openEditQuestionModal = id => {
    const q = W.questions.find(x => x.id === id);
    if (!q) return;
    editingId = id;
    $('editQHeader').value = q.header || '';
    $('editQText').value = q.text || '';
    $('editQCorrect').value = q.correctAnswer || '';
    $('editQPoints').value = q.points || 10;
    $('editQExplanation').value = q.explanation || '';
    $('editQOptions').value = (q.options || []).map(o => `${o.key}) ${o.text}`).join('\n');
    $('editQuestionModal').classList.remove('hidden');
    $('editQText').focus();
  };
  window.closeEditQuestionModal = () => {
    $('editQuestionModal').classList.add('hidden');
    const q = W.questions.find(x => x.id === editingId);
    if (q && q.blank) W.questions = W.questions.filter(x => x !== q); // boş qalan yeni sual silinir
    editingId = null;
    autosave();
    render();
  };
  window.saveEditedQuestion = () => {
    const q = W.questions.find(x => x.id === editingId);
    if (!q) return;
    const wasBlank = q.blank;
    q.header = $('editQHeader').value.trim();
    q.text = $('editQText').value.trim();
    q.correctAnswer = $('editQCorrect').value.trim().toUpperCase() || null;
    q.points = Number($('editQPoints').value) || 10;
    q.explanation = $('editQExplanation').value.trim();
    q.options = $('editQOptions').value.split('\n').map(line => line.trim().match(/^([A-Ea-e])\s*[).:-]\s*(.*)$/)).filter(Boolean)
      .map(m => ({ key: m[1].toUpperCase(), text: m[2].trim() })).filter(o => o.text || !wasBlank);
    q.needsReview = false;
    q.aiUnsure = false;
    q.checked = true;
    q.checked = true; // müəllimin cavabını cavab kartı dəyişmir
    if (q.text) delete q.blank;
    closeEditQuestionModal();
  };
  function addManual() {
    const id = newId();
    W.questions.push({ id, blank: true, header: `Sual ${W.questions.length + 1}`, text: '', options: ['A', 'B', 'C', 'D', 'E'].map(key => ({ key, text: '' })), correctAnswer: null, points: 10, explanation: '', type: 'multiple_choice' });
    W.step = 2;
    sent = null;
    render();
    openEditQuestionModal(id);
  }

  // ---------- Hadisələr ----------
  function onClick(e) {
    const el = e.target.closest('[data-aw]');
    if (!el || busy) return;
    const v = el.dataset.v;
    const q = W.questions.find(x => x.id === v);
    switch (el.dataset.aw) {
      case 'step': W.step = Number(v); sent = null; if (message && message.type !== 'info') message = null; autosave(); render(); window.scrollTo(0, 0); return;
      case 'unfile': Object.keys(files).forEach(k => { files[k] = files[k].filter(f => f.id !== v || URL.revokeObjectURL(f.url)); }); return render();
      case 'read': return readPhotos();
      case 'manual': case 'add': return addManual();
      case 'answer': Object.assign(q, { correctAnswer: el.dataset.key, needsReview: false, aiUnsure: false, checked: true }); autosave(); return render();
      case 'draw': drawFigure(q); return;
      case 'drawall': drawAll(undrawn()); return;
      case 'compare': q.figureState = 'check'; return render();
      case 'usedraw': Object.assign(q, { visual: q.figure, questionImage: null, figureState: 'drawn' }); autosave(); return render();
      case 'useimage': Object.assign(q, { visual: null, questionImage: q.cropImage, figureState: 'image' }); autosave(); return render();
      case 'edit': return openEditQuestionModal(v);
      case 'del': if (confirm('Bu sual silinsin?')) { W.questions = W.questions.filter(x => x.id !== v); autosave(); render(); } return;
      case 'addpassage': W.passages.push({ title: '', text: '' }); W.passagesOpen = true; return render();
      case 'delpassage': return removePassage(Number(v));
      case 'send': return send(v);
      case 'library': if (W.questions.length) { sent = null; render(); } else reset(); return switchTab('tab-library');
      case 'reset': if (!hasWork() || W.editing || confirm('Yarımçıq tapşırıq silinsin?')) reset(); return;
    }
  }
  function removePassage(i) {
    if (String(W.passages[i].text || '').trim() && !confirm('Bu mətn silinsin?')) return;
    W.passages.splice(i, 1);
    W.questions.forEach(q => {
      const n = Number(String(q.passageId || '').slice(1));
      if (n === i + 1) q.passageId = null;
      else if (n > i + 1) q.passageId = `p${n - 1}`;
    });
    autosave();
    render();
  }
  function onInput(e) {
    const d = e.target.dataset;
    if (d.ptitle) W.passages[d.ptitle].title = e.target.value;
    else if (d.ptext) W.passages[d.ptext].text = e.target.value;
    else if (d.set && e.target.type !== 'radio' && e.target.tagName !== 'SELECT') W[d.set] = e.target.value;
    else return;
    autosave();
  }
  function onChange(e) {
    const d = e.target.dataset;
    if (d.files) return addFiles(d.files, e.target.files);
    if (d.passage) { const q = W.questions.find(x => x.id === d.passage); q.passageId = e.target.value || null; return autosave(); }
    if (d.set && (e.target.type === 'radio' || e.target.tagName === 'SELECT')) {
      W[d.set] = e.target.value;
      autosave();
      render();
      if (e.target.type === 'radio') { const again = document.querySelector(`#awRoot [data-set="${d.set}"][value="${W[d.set]}"]`); if (again) again.focus(); }
    }
  }

  // ---------- Digər səhifələrdən açılış ----------
  const mayReplace = () => !hasWork() || confirm('Yarımçıq tapşırığınız var. Silinib bu açılsın?');

  window.useLibraryAssignment = id => {
    const a = (teacherAssignments || []).find(x => x.id === id);
    if (!a || !mayReplace()) return;
    reset();
    const draft = !!a.isDraft;
    W = Object.assign(empty(), {
      step: 2, editing: { id, title: a.title || 'Tapşırıq', draft }, title: a.title || '', category: a.category || 'exam',
      groupId: draft ? '' : (a.groupId || ''), timeMode: a.timeMode || 'free', minutes: Number(a.timeLimitMinutes) || 30,
      passages: (a.passages || []).map(p => ({ title: p.title || 'Mətn', text: p.text || '' })),
      questions: (a.questions || []).map(q => ({ ...q, id: q.id || newId() }))
    });
    if (a.subject || a.topic) $('aiSubject').value = a.subject || a.topic;
    autosave();
    switchTab('tab-photo');
    render();
  };

  window.startAssignmentFromFiles = list => {
    if (!mayReplace()) return false;
    reset();
    addFiles('question', list);
    switchTab('tab-photo');
    readPhotos();
    return true;
  };

  document.addEventListener('DOMContentLoaded', () => {
    const tab = $('tab-photo');
    subjectBox = $('awSubjectBox');
    tab.addEventListener('click', onClick);
    tab.addEventListener('input', onInput);
    tab.addEventListener('change', onChange);
    tab.addEventListener('toggle', e => { if (e.target.id === 'passages') W.passagesOpen = e.target.open; if (e.target.id === 'awExtra') W.extraOpen = e.target.open; }, true);
    render();
  });
  const load = window.loadTeacherData;
  window.loadTeacherData = async function () {
    const result = await load.apply(this, arguments);
    if (W.step === 3 || W.step === 4) render(); // qrup siyahısı gəldi
    restoreDraft();
    return result;
  };
})();
