/* =============================================================
   Valideyn portalı v2 — BÜTÜN müəllimlər üzrə birləşdirilmiş görünüş
   - hər fənn üzrə ayrı ödəniş, nəticə və AI təhlili
   - ümumi (bütün fənnlər) AI təhlili, sərt valideyn/müəllim dili
   ============================================================= */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  const fmtDate = (iso) => iso
    ? new Date(iso).toLocaleDateString('az-AZ', { day: '2-digit', month: '2-digit', year: 'numeric' })
    : '—';

  const fmtDateTime = (iso) => iso
    ? new Date(iso).toLocaleString('az-AZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '—';

  let currentPortal = null;

  // -------------------------------------------------------------
  // STATUS / ÖDƏNİŞ KÖMƏKÇİLƏRİ
  // -------------------------------------------------------------
  function worstStatus(subjects) {
    const order = ['overdue', 'due_soon', 'paid', 'advance'];
    for (const s of order) {
      if (subjects.some(x => x.paymentStatus && x.paymentStatus.status === s)) return s;
    }
    return 'paid';
  }

  function statusLabelOf(status) {
    if (status === 'overdue') return 'Ödəniş gecikir';
    if (status === 'due_soon') return '1 dərs qalıb';
    if (status === 'advance') return 'Qabaqcadan ödənilib';
    return 'Ödəniş qaydasında';
  }

  function statusClasses(status) {
    if (status === 'overdue') return 'bg-rose-50 text-rose-700 border-rose-200';
    if (status === 'due_soon') return 'bg-amber-50 text-amber-800 border-amber-200';
    if (status === 'advance') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    return 'bg-slate-100 text-slate-600 border-slate-200';
  }

  // -------------------------------------------------------------
  // ŞAGİRD BAŞLIĞI VƏ STATİSTİKA
  // -------------------------------------------------------------
  function renderHeader(data) {
    const s = data.student;
    const subjects = data.subjects || [];

    $('parentStudentName').innerText = s.name;
    $('avatarLetter').innerText = (s.name || 'Ş').charAt(0).toUpperCase();
    $('parentGroupName').innerText = subjects.length > 1
      ? `${subjects.length} fənn`
      : (subjects[0] && subjects[0].group ? subjects[0].group.name : 'Qrup');

    const teacherNames = Array.from(new Set(subjects.map(x => x.teacher ? x.teacher.name : '').filter(Boolean)));
    $('parentTeacherName').innerText = teacherNames.length > 3
      ? `${teacherNames.length} müəllim (${teacherNames.slice(0, 2).join(', ')} və s.)`
      : (teacherNames.join(', ') || '-');

    const subjectNames = Array.from(new Set(subjects.map(x => x.subject)));
    $('parentTeacherSubject').innerText = subjectNames.length > 4
      ? `${subjectNames.slice(0, 3).join(', ')} və daha ${subjectNames.length - 3}`
      : subjectNames.join(', ');
    $('parentContactName').innerText = s.parentName || 'Valideyn';

    // WhatsApp: ilk müəllimə
    const firstTeacher = subjects.find(x => x.teacher && x.teacher.phone);
    if (firstTeacher) {
      const cleanPhone = firstTeacher.teacher.phone.replace(/[^0-9]/g, '');
      const msg = encodeURIComponent(`Salam ${firstTeacher.teacher.name}! Mən ${s.name}-in valideyniyəm. Övladımın hazırlıq vəziyyəti ilə bağlı yazırdım.`);
      $('btnTeacherWa').href = `https://wa.me/${cleanPhone}?text=${msg}`;
    }
  }

  function renderStats(data) {
    const o = data.overall;
    $('statAvgScore').innerText = `${o.avgAll || 0}%`;
    $('statTargetScore').innerText = data.student.targetScore || 600;
    $('statCompletedTests').innerText = (data.subjects || []).reduce((a, s) => a + s.stats.tests, 0);
    $('statAttendance').innerText = o.attendanceRate === null ? '—' : `${o.attendanceRate}%`;

    const rankInfo = data.rankInfo || {};
    const rankEl = $('statRank');
    if (rankEl) {
      rankEl.innerText = rankInfo.rank ? `${rankInfo.rank}/${rankInfo.groupSize}` : '—';
      rankEl.title = rankInfo.rank ? `Övladınız qrupda ${rankInfo.groupSize} şagird arasında ${rankInfo.rank}-cü yerdədir` : 'Hələ nəticə yoxdur';
    }
  }

  // -------------------------------------------------------------
  // ÖDƏNİŞ KARTI (BÜTÜN FƏNNLƏR ÜZRƏ CƏMİ)
  // -------------------------------------------------------------
  function renderAggregatePayment(data) {
    const totals = data.totals || {};
    const subjects = data.subjects || [];
    const status = worstStatus(subjects);

    const totalMonthlyFee = subjects.reduce((a, s) => a + (s.group ? Number(s.group.feeAmount) || 0 : 0), 0);

    $('feeGroupAmount').innerText = `${totalMonthlyFee} AZN`;
    $('feeGroupType').innerText = `${subjects.length} fənn · ${totals.totalPaidLessons || 0} dərs ödənilib`;
    $('feeAttendedLessons').innerText = `${totals.attendedLessons || 0} dərs`;
    $('feeRemainingLessons').innerText = `${totals.totalRemaining || 0} dərs`;
    $('feeRemainingSubtext').innerText = totals.totalDebt > 0
      ? `Borc: ${totals.totalDebt} AZN`
      : 'Borc yoxdur';
    $('feeTotalPaid').innerText = `${totals.totalPaid || 0} AZN`;

    const badge = $('paymentStatusBadge');
    badge.className = `text-xs font-bold px-3 py-1 rounded-full border ${statusClasses(status)}`;
    badge.innerText = `${status === 'overdue' ? '🚨' : status === 'due_soon' ? '⚠️' : '✅'} ${statusLabelOf(status)}`;

    // Filtr funksiyaları üçün birləşdirilmiş status
    window.currentPaymentStatus = {
      status,
      history: data.payments || [],
      remainingLessons: totals.totalRemaining || 0,
      totalAmountPaid: totals.totalPaid || 0,
      debtLessons: 0,
      debtAmount: totals.totalDebt || 0,
      feeAmount: totalMonthlyFee,
      attendedLessons: totals.attendedLessons || 0
    };

    window.currentPaymentContext = {
      teacher: (subjects[0] && subjects[0].teacher) || null,
      student: data.student
    };

    if (typeof applyPaymentFilter === 'function') applyPaymentFilter();
  }

  // -------------------------------------------------------------
  // FƏNLƏR ÜZRƏ KARTLAR
  // -------------------------------------------------------------
  function renderSubjects(data) {
    const box = $('parentSubjectsContainer');
    if (!box) return;

    if (!data.subjects || data.subjects.length === 0) {
      box.innerHTML = '<p class="text-xs text-slate-400">Fənn tapılmadı.</p>';
      return;
    }

    box.innerHTML = data.subjects.map(sub => {
      const pay = sub.paymentStatus || {};
      const a = sub.analysis || {};
      const status = pay.status || 'paid';

      const results = (sub.submissions || []).slice(0, 3).map(r => `
        <div class="flex items-center justify-between py-1.5 border-b border-slate-100 last:border-0">
          <div class="min-w-0">
            <div class="text-[11px] font-semibold text-slate-700 truncate">${esc(r.title)}</div>
            <div class="text-[10px] text-slate-400">${fmtDateTime(r.submittedAt)} · ${r.durationMinutes} dəq</div>
          </div>
          <span class="text-[11px] font-extrabold ${r.percentage >= 70 ? 'text-emerald-700' : r.percentage >= 50 ? 'text-amber-700' : 'text-rose-700'}">${r.percentage}%</span>
        </div>
      `).join('') || '<p class="text-[11px] text-slate-400 py-2">Hələ nəticə yoxdur.</p>';

      const risks = (a.risks || []).map(r => `<li class="text-[11px] text-rose-700">▲ ${esc(r)}</li>`).join('');
      const actions = (a.actions || []).map((x, i) => `<li class="text-[11px] text-slate-700">${i + 1}. ${esc(x)}</li>`).join('');
      const practices = (a.practices || []).map(p => `
        <li class="text-[11px] text-slate-600">
          <b class="text-indigo-800">${esc(p.title)}:</b> ${esc(p.text)}
        </li>
      `).join('');

      return `
        <div class="border border-slate-200 rounded-3xl p-5 space-y-4 bg-white">
          <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div class="flex items-center gap-2.5">
              <span class="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center text-lg">📚</span>
              <div>
                <h3 class="text-sm font-extrabold text-slate-900">${esc(sub.subject)}</h3>
                <p class="text-[11px] text-slate-500">
                  ${esc(sub.teacher ? sub.teacher.name : 'Müəllim')}${sub.group ? ' · ' + esc(sub.group.name) : ''}
                </p>
              </div>
            </div>
            <span class="text-[10px] font-bold px-2.5 py-1 rounded-full border ${statusClasses(status)} self-start sm:self-auto">
              ${statusLabelOf(status)} · ${pay.remainingLessons || 0} dərs
            </span>
          </div>

          <div class="grid grid-cols-3 gap-2">
            <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-center">
              <div class="text-[10px] text-slate-400 font-bold">Orta</div>
              <div class="text-base font-extrabold ${a.level === 'yaxsi' ? 'text-emerald-700' : a.level === 'zehif' || a.level === 'kritik' ? 'text-rose-700' : 'text-amber-700'}">${sub.stats.avgPercentage}%</div>
            </div>
            <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-center">
              <div class="text-[10px] text-slate-400 font-bold">Sınaq</div>
              <div class="text-base font-extrabold text-slate-800">${sub.stats.tests}</div>
            </div>
            <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-center">
              <div class="text-[10px] text-slate-400 font-bold">Davamiyyət</div>
              <div class="text-base font-extrabold text-slate-800">${sub.attendance.rate === null ? '—' : sub.attendance.rate + '%'}</div>
            </div>
          </div>

          <div class="space-y-2">
            <div class="text-[11px] font-bold text-slate-800">Son nəticələr</div>
            ${results}
          </div>

          <div class="rounded-2xl bg-rose-50/60 border border-rose-100 p-3 space-y-1">
            <div class="text-[11px] font-bold text-rose-800">AI-nin sərt təhlili: risklər</div>
            <ul class="space-y-1">${risks || '<li class="text-[11px] text-slate-500">Ciddi risk yoxdur.</li>'}</ul>
          </div>

          <div class="rounded-2xl bg-emerald-50/60 border border-emerald-100 p-3 space-y-1">
            <div class="text-[11px] font-bold text-emerald-800">Nə etmək lazımdır (valideyn üçün)</div>
            <ol class="space-y-1 list-none">${actions || '<li class="text-[11px] text-slate-500">Əlavə tədbir tələb olunmur.</li>'}</ol>
          </div>

          ${practices ? `
            <details class="rounded-2xl bg-slate-50 border border-slate-200 p-3">
              <summary class="text-[11px] font-bold text-slate-700 cursor-pointer">Dünya təcrübəsindən metodlar</summary>
              <ul class="space-y-1 pt-2">${practices}</ul>
            </details>
          ` : ''}
        </div>
      `;
    }).join('');
  }

  // -------------------------------------------------------------
  // ÜMUMİ AI TƏHLİLİ (bütün fənlər)
  // -------------------------------------------------------------
  function renderOverallAI(data) {
    const o = data.overall;
    const badge = $('aiProfileBadge');
    const report = $('aiPsychologicalReport');
    if (!badge || !report) return;

    const color = o.avgAll >= 70 ? 'emerald' : o.avgAll >= 50 ? 'amber' : 'rose';

    const rankInfo = data.rankInfo || {};
    badge.innerText = `Ümumi: ${o.label} (${o.avgAll}%)${rankInfo.rank ? ` · 🏆 ${rankInfo.rank}/${rankInfo.groupSize}` : ''}`;
    badge.className = `text-xs px-3 py-1 rounded-full font-bold border ${
      color === 'emerald' ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
        : color === 'amber' ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
          : 'bg-rose-500/20 text-rose-200 border-rose-400/40'
    }`;

    const facts = (o.facts || []).map(f => `<li class="text-indigo-100 text-[11px]">• ${esc(f)}</li>`).join('');
    const risks = (o.risks || []).map(r => `<li class="text-rose-200 text-[11px]">▲ ${esc(r)}</li>`).join('');
    const actions = (o.actions || []).map((x, i) => `<li class="text-emerald-100 text-[11px]">${i + 1}. ${esc(x)}</li>`).join('');

    report.innerHTML = `
      <div class="p-3.5 rounded-xl bg-white/5 border border-white/10 space-y-2">
        <div class="flex items-center justify-between">
          <span class="font-extrabold text-amber-300 text-xs">📊 Bütün fənlər üzrə vəziyyət</span>
          <span class="text-[11px] font-bold ${color === 'emerald' ? 'text-emerald-300' : color === 'amber' ? 'text-amber-300' : 'text-rose-300'}">${esc(o.label)}</span>
        </div>
        <ul class="space-y-1">${facts}</ul>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
        <div class="p-3 rounded-xl bg-rose-500/10 border border-rose-400/20 space-y-1">
          <span class="font-bold text-rose-300 text-[11px] block">⚠️ Risklər</span>
          <ul class="space-y-1">${risks}</ul>
        </div>
        <div class="p-3 rounded-xl bg-emerald-500/10 border border-emerald-400/20 space-y-1">
          <span class="font-bold text-emerald-300 text-[11px] block">✅ Valideyn üçün konkret addımlar</span>
          <ul class="space-y-1">${actions}</ul>
        </div>
      </div>

      <div class="p-3.5 rounded-xl bg-indigo-950/70 border border-indigo-400/20 space-y-1">
        <span class="font-extrabold text-amber-300 text-xs">🧭 Nəticə</span>
        <p class="text-indigo-100 text-[11px] leading-relaxed">
          ${o.avgAll >= 70
            ? 'Ümumi səviyyə qənaətbəxşdir. Əsas vəzifə sabitliyi qorumaq və zəif fənn üzərində işi davam etdirməkdir.'
            : o.avgAll >= 50
              ? 'Ümumi səviyyə orta səviyyədən aşağıdır. Fənlər üzrə fərq böyükdürsə, zəif fənnə prioritet verilməlidir; əks halda nəticə sabit qalmayacaq.'
              : 'Ümumi nəticə kritikdir. Hazırkı templə davam etmək nəticəni yaxşılaşdırmayacaq — rejim, davamiyyət və gündəlik iş tam dəyişməlidir.'}
        </p>
      </div>
    `;
  }

  // -------------------------------------------------------------
  // BÜTÜN FƏNLƏR ÜZRƏ SON NƏTİCƏLƏR
  // -------------------------------------------------------------
  function renderAllResults(data) {
    const box = $('parentSubmissionsList');
    if (!box) return;

    const all = [];
    (data.subjects || []).forEach(s => {
      (s.submissions || []).forEach(r => all.push({ ...r, subject: s.subject, teacherName: s.teacher ? s.teacher.name : '' }));
    });
    all.sort((a, b) => new Date(b.submittedAt || 0) - new Date(a.submittedAt || 0));

    if (all.length === 0) {
      box.innerHTML = `<p class="text-xs text-slate-400 py-6 text-center">Hələ ki heç bir sınaq nəticəsi qeydə alınmayıb.</p>`;
      return;
    }

    box.innerHTML = all.slice(0, 12).map(r => `
      <div class="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="text-[10px] font-bold bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full whitespace-nowrap">${esc(r.subject)}</span>
            <span class="text-xs font-bold text-slate-900 truncate">${esc(r.title)}</span>
          </div>
          <span class="text-xs font-black ${r.percentage >= 70 ? 'text-emerald-600' : r.percentage >= 50 ? 'text-amber-700' : 'text-rose-600'}">${r.percentage}%</span>
        </div>
        <div class="flex items-center gap-3 text-[10px] text-slate-400">
          <span>${esc(r.teacherName)}</span>
          <span>·</span>
          <span>${fmtDateTime(r.submittedAt)}</span>
          <span>·</span>
          <span>${r.durationMinutes} dəq</span>
        </div>
      </div>
    `).join('');
  }

  // -------------------------------------------------------------
  // SƏHİFƏNİN BAŞINDA: BÜTÜN FƏNLƏR ÜZRƏ QİYMƏTLƏNDİRMƏLƏR
  // -------------------------------------------------------------
  function renderTopEvaluations(data) {
    const card = $('parentEvaluationsCard');
    const list = $('parentEvaluationsList');
    const avgEl = $('parentEvalAvg');
    if (!card || !list) return;

    const evaluations = [];
    (data.subjects || []).forEach(sub => {
      (sub.evaluations || []).forEach(e => {
        evaluations.push({
          ...e,
          subject: sub.subject,
          teacherName: sub.teacher ? sub.teacher.name : ''
        });
      });
    });

    if (evaluations.length === 0) {
      card.classList.add('hidden');
      return;
    }

    evaluations.sort((a, b) => String(b.date).localeCompare(String(a.date)));

    card.classList.remove('hidden');

    const readinessAvg = Math.round(evaluations.reduce((a, e) => a + (Number(e.readiness) || 0), 0) / evaluations.length * 10) / 10;
    const behaviorAvg = Math.round(evaluations.reduce((a, e) => a + (Number(e.behavior) || 0), 0) / evaluations.length * 10) / 10;

    if (avgEl) avgEl.innerText = `Hazırlıq ${readinessAvg}/10 · Davranış ${behaviorAvg}/10`;

    list.innerHTML = evaluations.slice(0, 6).map(e => `
      <div class="flex items-start justify-between gap-2 py-1.5 border-b border-slate-100 last:border-0">
        <div class="min-w-0">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-[10px] font-bold bg-indigo-50 text-indigo-700 px-1.5 py-0.5 rounded-full">${esc(e.subject || '')}</span>
            <span class="font-bold text-slate-700">${esc(e.date)}</span>
            ${e.teacherName ? `<span class="text-[10px] text-slate-400">${esc(e.teacherName)}</span>` : ''}
          </div>
          ${e.note ? `<div class="text-slate-500 mt-0.5">${esc(e.note)}</div>` : ''}
        </div>
        <span class="font-bold text-amber-800 whitespace-nowrap">📖 ${Number(e.readiness) || 0}/10 · 🤝 ${Number(e.behavior) || 0}/10</span>
      </div>
    `).join('');
  }

  // -------------------------------------------------------------
  // ƏSAS YÜKLƏMƏ (köhnə loadParentData-nı əvəz edir)
  // -------------------------------------------------------------
  async function loadParentData(code) {
    window.__parentCode = code;
    try {
      const res = await fetch(`/api/parent/portal/${encodeURIComponent(code)}`);
      const data = await res.json();

      if (!data.success) {
        alert(data.message || 'Şagird məlumatı tapılmadı!');
        return;
      }

      currentPortal = data;

      renderHeader(data);
      renderStats(data);
      renderAggregatePayment(data);
      renderSubjectsPro(data);
      renderOverallAI(data);
      renderAllResults(data);
      renderTopEvaluations(data);

      // Ödəniş xəbərdarlığı (bütün fənnlər üzrə ən pis status)
      const status = worstStatus(data.subjects || []);
      if (typeof checkPaymentAlert === 'function') {
        checkPaymentAlert({
          status,
          feeAmount: data.totals ? data.totals.totalRemaining : 0,
          debtAmount: data.totals ? data.totals.totalDebt : 0
        }, data.student);
      }

      if (window.lucide) lucide.createIcons();
    } catch (e) {
      console.error('Valideyn portalı xətası:', e);
    }
  }

  // -------------------------------------------------------------
  // FƏNN SEÇİCİ — 10+ fənn üçün (chip + detallı kart)
  // -------------------------------------------------------------
  let proSubjects = [];
  let proSelected = 0;

  function subjectCardHtml(sub) {
    const pay = sub.paymentStatus || {};
    const a = sub.analysis || {};
    const status = pay.status || 'paid';

    const results = (sub.submissions || []).slice(0, 5).map(r => `
      <div class="flex items-center justify-between py-1.5 border-b border-slate-100 last:border-0">
        <div class="min-w-0">
          <div class="text-[11px] font-semibold text-slate-700 truncate">${esc(r.title)}</div>
          <div class="text-[10px] text-slate-400">${fmtDateTime(r.submittedAt)} · ${r.durationMinutes} dəq</div>
        </div>
        <span class="text-[11px] font-extrabold ${r.percentage >= 70 ? 'text-emerald-700' : r.percentage >= 50 ? 'text-amber-700' : 'text-rose-700'}">${r.percentage}%</span>
      </div>
    `).join('') || '<p class="text-[11px] text-slate-400 py-2">Hələ nəticə yoxdur.</p>';

    const risks = (a.risks || []).map(r => `<li class="text-[11px] text-rose-700">▲ ${esc(r)}</li>`).join('');
    const actions = (a.actions || []).map((x, i) => `<li class="text-[11px] text-slate-700">${i + 1}. ${esc(x)}</li>`).join('');
    const practices = (a.practices || []).map(p => `
      <li class="text-[11px] text-slate-600"><b class="text-indigo-800">${esc(p.title)}:</b> ${esc(p.text)}</li>
    `).join('');

    const evaluationsHtml = (sub.evaluations || []).slice(0, 5).map(e => `
      <div class="flex items-start justify-between gap-2 py-1.5 border-b border-slate-100 last:border-0">
        <div class="min-w-0">
          <div class="text-[11px] font-semibold text-slate-700">${esc(e.date)}</div>
          ${e.note ? `<div class="text-[10px] text-slate-500">${esc(e.note)}</div>` : ''}
        </div>
        <span class="text-[11px] font-bold text-amber-800 whitespace-nowrap">📖 ${Number(e.readiness) || 0}/10 · 🤝 ${Number(e.behavior) || 0}/10</span>
      </div>
    `).join('') || '<p class="text-[11px] text-slate-400 py-2">Hələ dərs qiymətləndirməsi yoxdur.</p>';

    return `
      <div class="border border-slate-200 rounded-3xl p-5 space-y-4 bg-white">
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div class="flex items-center gap-2.5">
            <span class="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center text-lg">📚</span>
            <div>
              <h3 class="text-sm font-extrabold text-slate-900">${esc(sub.subject)}</h3>
              <p class="text-[11px] text-slate-500">${esc(sub.teacher ? sub.teacher.name : 'Müəllim')}${sub.group ? ' · ' + esc(sub.group.name) : ''}${sub.group && sub.group.schedule ? ' · ' + esc(sub.group.schedule) : ''}</p>
            </div>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap self-start sm:self-auto">
            ${sub.currentLesson ? '<span class="text-[10px] font-bold px-2.5 py-1 rounded-full bg-indigo-600 text-white whitespace-nowrap">● Hazırda dərsdə</span>' : ''}
            <span class="text-[10px] font-bold px-2.5 py-1 rounded-full border whitespace-nowrap ${statusClasses(status)}">
              ${statusLabelOf(status)} · ${pay.remainingLessons || 0} dərs
            </span>
          </div>
        </div>

        <div class="grid grid-cols-4 gap-2">
          <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-center">
            <div class="text-[10px] text-slate-400 font-bold">Orta</div>
            <div class="text-base font-extrabold ${a.level === 'yaxsi' ? 'text-emerald-700' : (a.level === 'zehif' || a.level === 'kritik') ? 'text-rose-700' : 'text-amber-700'}">${sub.stats.avgPercentage}%</div>
          </div>
          <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-center">
            <div class="text-[10px] text-slate-400 font-bold">Sınaq</div>
            <div class="text-base font-extrabold text-slate-800">${sub.stats.tests}</div>
          </div>
          <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-center">
            <div class="text-[10px] text-slate-400 font-bold">Davamiyyət</div>
            <div class="text-base font-extrabold text-slate-800">${sub.attendance.rate === null ? '—' : sub.attendance.rate + '%'}</div>
          </div>
          <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-center">
            <div class="text-[10px] text-slate-400 font-bold">Borc</div>
            <div class="text-base font-extrabold ${(pay.debtAmount || 0) > 0 ? 'text-rose-700' : 'text-slate-800'}">${pay.debtAmount || 0} AZN</div>
          </div>
        </div>

        <div class="space-y-2">
          <div class="text-[11px] font-bold text-slate-800">Son nəticələr</div>
          ${results}
        </div>

        <div class="space-y-2">
          <div class="text-[11px] font-bold text-slate-800">📝 Dərs qiymətləndirmələri</div>
          ${evaluationsHtml}
        </div>

        <div class="rounded-2xl bg-rose-50/60 border border-rose-100 p-3 space-y-1">
          <div class="text-[11px] font-bold text-rose-800">AI-nin sərt təhlili: risklər</div>
          <ul class="space-y-1">${risks || '<li class="text-[11px] text-slate-500">Ciddi risk yoxdur.</li>'}</ul>
        </div>

        <div class="rounded-2xl bg-emerald-50/60 border border-emerald-100 p-3 space-y-1">
          <div class="text-[11px] font-bold text-emerald-800">Nə etmək lazımdır (valideyn üçün)</div>
          <ol class="space-y-1 list-none">${actions || '<li class="text-[11px] text-slate-500">Əlavə tədbir tələb olunmur.</li>'}</ol>
        </div>

        ${practices ? `
          <details class="rounded-2xl bg-slate-50 border border-slate-200 p-3">
            <summary class="text-[11px] font-bold text-slate-700 cursor-pointer">Dünya təcrübəsindən metodlar</summary>
            <ul class="space-y-1 pt-2">${practices}</ul>
          </details>
        ` : ''}
      </div>
    `;
  }

  function overallCardHtml() {
    const data = currentPortal;
    if (!data) return '';
    const o = data.overall;
    const totals = data.totals || {};
    const subs = data.subjects || [];

    const rank = subs.map(s => `
      <div class="flex items-center justify-between py-1.5 border-b border-slate-100 last:border-0">
        <span class="text-[11px] font-semibold text-slate-700 min-w-0 truncate">${esc(s.subject)} · ${esc(s.teacher ? s.teacher.name : '')}</span>
        <span class="text-[11px] font-extrabold ${s.stats.avgPercentage >= 70 ? 'text-emerald-700' : s.stats.avgPercentage >= 50 ? 'text-amber-700' : 'text-rose-700'}">${s.stats.tests > 0 ? s.stats.avgPercentage + '%' : '—'}</span>
      </div>
    `).join('');

    return `
      <div class="border border-indigo-200 rounded-3xl p-5 space-y-4 bg-indigo-50/40">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-extrabold text-slate-900">🌐 Ümumi vəziyyət</h3>
          <span class="text-[11px] font-bold px-2.5 py-1 rounded-full bg-white border border-indigo-200 text-indigo-800">${subs.length} fənn · orta ${o.avgAll}%</span>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div class="p-2.5 rounded-xl bg-white border border-slate-200 text-center">
            <div class="text-[10px] text-slate-400 font-bold">Ümumi orta</div>
            <div class="text-base font-extrabold text-indigo-700">${o.avgAll}%</div>
          </div>
          <div class="p-2.5 rounded-xl bg-white border border-slate-200 text-center">
            <div class="text-[10px] text-slate-400 font-bold">Davamiyyət</div>
            <div class="text-base font-extrabold text-slate-800">${o.attendanceRate === null ? '—' : o.attendanceRate + '%'}</div>
          </div>
          <div class="p-2.5 rounded-xl bg-white border border-slate-200 text-center">
            <div class="text-[10px] text-slate-400 font-bold">Ödənilib</div>
            <div class="text-base font-extrabold text-emerald-700">${totals.totalPaid || 0} AZN</div>
          </div>
          <div class="p-2.5 rounded-xl bg-white border border-slate-200 text-center">
            <div class="text-[10px] text-slate-400 font-bold">Borc</div>
            <div class="text-base font-extrabold ${(totals.totalDebt || 0) > 0 ? 'text-rose-700' : 'text-slate-800'}">${totals.totalDebt || 0} AZN</div>
          </div>
        </div>

        <div>
          <div class="text-[11px] font-bold text-slate-800 mb-1">Fənlər üzrə bal (zəifdən güclüyə)</div>
          <div class="max-h-52 overflow-y-auto">${rank}</div>
        </div>

        <div class="rounded-2xl bg-white border border-rose-100 p-3 space-y-1">
          <div class="text-[11px] font-bold text-rose-800">Risklər</div>
          <ul class="space-y-1">${(o.risks || []).map(r => `<li class="text-[11px] text-rose-700">▲ ${esc(r)}</li>`).join('')}</ul>
        </div>

        <div class="rounded-2xl bg-white border border-emerald-100 p-3 space-y-1">
          <div class="text-[11px] font-bold text-emerald-800">Valideyn üçün addımlar</div>
          <ol class="space-y-1 list-none">${(o.actions || []).map((x, i) => `<li class="text-[11px] text-slate-700">${i + 1}. ${esc(x)}</li>`).join('')}</ol>
        </div>
      </div>
    `;
  }

  function renderSubjectsPro(data) {
    const box = $('parentSubjectsContainer');
    if (!box) return;

    proSubjects = data.subjects || [];

    if (proSubjects.length === 0) {
      box.innerHTML = '<p class="text-xs text-slate-400">Fənn tapılmadı.</p>';
      return;
    }

    const chip = (idx, label, sub) => {
      const value = sub ? (sub.stats.tests > 0 ? sub.stats.avgPercentage + '%' : '—') : (data.overall.avgAll + '%');
      return `
        <button onclick="selectParentSubject(${idx})" data-subj-chip="${idx}"
          class="shrink-0 px-3 py-2 rounded-2xl border text-left transition bg-white text-slate-700 border-slate-200 hover:border-indigo-300 min-w-[104px]">
          <span class="block text-[10px] font-bold truncate max-w-[120px]">${esc(label)}</span>
          <span class="block text-sm font-extrabold">${value}</span>
        </button>
      `;
    };

    box.innerHTML = `
      <div class="flex items-center justify-between">
        <span class="text-[11px] font-semibold text-slate-500">${proSubjects.length} fənn — birini seç</span>
        <span class="text-[10px] text-slate-400">ən zəif əvvəldə</span>
      </div>

      <div class="flex gap-1.5 overflow-x-auto pb-1" id="parentSubjectChips">
        ${chip(-1, '🌐 Ümumi', null)}
        ${proSubjects.map((s, i) => chip(i, `${s.subject} · ${s.teacher ? s.teacher.name : ''}`, s)).join('')}
      </div>

      <div id="parentSubjectDetail" class="pt-1"></div>
    `;

    selectParentSubject(0);
  }

  function selectParentSubject(idx) {
    proSelected = Number(idx);
    const detail = $('parentSubjectDetail');
    if (!detail) return;

    document.querySelectorAll('[data-subj-chip]').forEach(btn => {
      const active = Number(btn.getAttribute('data-subj-chip')) === proSelected;
      btn.className = 'shrink-0 px-3 py-2 rounded-2xl border text-left transition min-w-[104px] ' + (active
        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
        : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300');
    });

    if (proSelected === -1) {
      detail.innerHTML = overallCardHtml();
      return;
    }

    const sub = proSubjects[proSelected];
    detail.innerHTML = sub ? subjectCardHtml(sub) : '<p class="text-xs text-slate-400">Fənn tapılmadı.</p>';
  }

  window.selectParentSubject = selectParentSubject;

  window.loadParentData = loadParentData;
  window.loadParentPortalData = loadParentData;
  window.getParentPortal = () => currentPortal;
})();
