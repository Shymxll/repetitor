document.addEventListener('DOMContentLoaded', async () => {
  if (window.lucide) lucide.createIcons();

  const urlParams = new URLSearchParams(window.location.search);
  const studentCode = urlParams.get('code') || 'nahid65';

  await loadParentData(studentCode);
});

async function loadParentData(code) {
  try {
    const res = await fetch(`/api/parent/student/${code}`);
    const data = await res.json();

    if (!data.success) {
      alert("Şagird məlumatı tapılmadı!");
      return;
    }

    const { student, teacher, group, submissions, assignments, attendance, paymentStatus, aiStudentProfile } = data;

    // 1. Şagird məlumatları
    document.getElementById('parentStudentName').innerText = student.name;
    document.getElementById('avatarLetter').innerText = (student.name || 'Ş').charAt(0).toUpperCase();
    document.getElementById('parentGroupName').innerText = group ? group.name : 'Hazırlıq qrupu';
    document.getElementById('parentTeacherName').innerText = teacher ? teacher.name : '-';
    document.getElementById('parentTeacherSubject').innerText = teacher ? teacher.subject : '-';
    document.getElementById('parentContactName').innerText = student.parentName || 'Valideyn';

    // Müəllimə WhatsApp əlaqə linki
    if (teacher && teacher.phone) {
      const cleanPhone = teacher.phone.replace(/[^0-9]/g, '');
      const msg = encodeURIComponent(`Salam ${teacher.name}! Mən ${student.name}-in valideyniyəm. Övladımın hazırlıq vəziyyəti və dərsləri ilə bağlı yazırdım.`);
      document.getElementById('btnTeacherWa').href = `https://wa.me/${cleanPhone}?text=${msg}`;
    }

    // 2. Statistik Göstəricilər
    document.getElementById('statTargetScore').innerText = student.targetScore || 600;
    document.getElementById('statCompletedTests').innerText = submissions.length;

    // Davamiyyət faizi
    const attList = attendance || [];
    if (attList.length > 0) {
      const presentCount = attList.filter(a => a.present).length;
      const attRate = Math.round((presentCount / attList.length) * 100);
      document.getElementById('statAttendance').innerText = `${attRate}%`;
    } else {
      document.getElementById('statAttendance').innerText = '100%';
    }

    if (submissions.length > 0) {
      const totalPct = submissions.reduce((acc, cur) => acc + (cur.percentage || 0), 0);
      const avg = Math.round(totalPct / submissions.length);
      document.getElementById('statAvgScore').innerText = `${avg}%`;
    } else {
      document.getElementById('statAvgScore').innerText = '0%';
    }

    loadParentEvaluations(student);

    // 3. ŞƏFFAF ÖDƏNİŞ SİSTEMİ VƏ BALANS
    renderPaymentCard(paymentStatus, teacher, student);

    // 4. SÜNİ İNTELLEKT DƏRİN İMTAHAN, ZAMANLAMA VƏ MEYL PROFİLİ (AI RADAR)
    renderAiProfile(aiStudentProfile, student, submissions);

    // 5. İMTAHANLARIN VƏ TAPŞIRIQLARIN ƏTRAFLI SİYAHISI
    renderSubmissionsList(submissions, assignments);

    // 6. XƏBƏRDARLIQ BANERİ (Əgər ödənişə 1 dərs qalıbsa və ya gecikirsə)
    checkPaymentAlert(paymentStatus, student);

    if (window.lucide) lucide.createIcons();
  } catch (e) {
    console.error("Valideyn məlumatları xətası:", e);
  }
}

async function loadParentEvaluations(student) {
  const card = document.getElementById('parentEvaluationsCard');
  const list = document.getElementById('parentEvaluationsList');
  const avgEl = document.getElementById('parentEvalAvg');
  if (!card || !list || !student) return;

  const escapeParentHtml = (v) => String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  try {
    const child = (parentChildren || []).find(c => c.code === activeChildCode);
    const ids = (child && child.subjectDetails && child.subjectDetails.length)
      ? child.subjectDetails.map(d => d.studentRecordId).filter(Boolean)
      : [student.id];

    const results = await Promise.all(
      ids.map(id => parentFetch(`/api/lesson-evaluations/${id}`).then(r => r.json()).catch(() => ({})))
    );

    const seen = new Set();
    const evaluations = [];
    results.forEach(r => {
      (r.evaluations || []).forEach(e => {
        if (!seen.has(e.id)) {
          seen.add(e.id);
          evaluations.push(e);
        }
      });
    });
    evaluations.sort((a, b) => String(b.date).localeCompare(String(a.date)));

    if (evaluations.length === 0) {
      card.classList.add('hidden');
      return;
    }

    card.classList.remove('hidden');

    const readinessAvg = Math.round(evaluations.reduce((a, e) => a + (Number(e.readiness) || 0), 0) / evaluations.length * 10) / 10;
    const behaviorAvg = Math.round(evaluations.reduce((a, e) => a + (Number(e.behavior) || 0), 0) / evaluations.length * 10) / 10;
    if (avgEl) avgEl.innerText = `Hazırlıq ${readinessAvg}/10 · Davranış ${behaviorAvg}/10`;

    list.innerHTML = evaluations.slice(0, 8).map(e => `
      <div class="flex items-start justify-between gap-2 py-1.5 border-b border-slate-100 last:border-0">
        <div class="min-w-0">
          <div class="font-bold text-slate-700">${escapeParentHtml(e.date)}</div>
          ${e.note ? `<div class="text-slate-500">${escapeParentHtml(e.note)}</div>` : ''}
        </div>
        <span class="font-bold text-amber-800 whitespace-nowrap">📖 ${Number(e.readiness) || 0}/10 · 🤝 ${Number(e.behavior) || 0}/10</span>
      </div>
    `).join('');
  } catch (e) {
    card.classList.add('hidden');
  }
}

// -------------------------------------------------------------
// ÖDƏNİŞ KARTININ RENDERİ
// -------------------------------------------------------------
function renderPaymentCard(paymentStatus, teacher, student) {
  if (!paymentStatus) return;

  // Filtr və redaktə modalları üçün cari kontekst
  window.currentPaymentStatus = paymentStatus;
  window.currentPaymentContext = { teacher, student };

  const badgeEl = document.getElementById('paymentStatusBadge');
  const amountEl = document.getElementById('feeGroupAmount');
  const typeEl = document.getElementById('feeGroupType');
  const attendedEl = document.getElementById('feeAttendedLessons');
  const remainingEl = document.getElementById('feeRemainingLessons');
  const remainingSubtext = document.getElementById('feeRemainingSubtext');
  const remainingBox = document.getElementById('feeRemainingBox');
  const totalPaidEl = document.getElementById('feeTotalPaid');
  const historyContainer = document.getElementById('paymentHistoryContainer');
  const waReceiptBtn = document.getElementById('btnSendReceiptWa');

  amountEl.innerText = `${paymentStatus.feeAmount || 80} AZN`;
  typeEl.innerText = paymentStatus.feeType === 'per_lesson' ? 'Dərs sayı ilə' : `Aylıq (${paymentStatus.lessonsPerCycle || 8} dərs)`;
  attendedEl.innerText = `${paymentStatus.attendedLessons || 0} dərs`;
  remainingEl.innerText = `${paymentStatus.remainingLessons} dərs qalıb`;
  totalPaidEl.innerText = `${paymentStatus.totalAmountPaid || 0} AZN`;

  // Status vizualizasiyası
  if (paymentStatus.isDebtor) {
    badgeEl.className = 'text-xs font-bold px-3 py-1 rounded-full border bg-rose-50 text-rose-700 border-rose-300 animate-pulse';
    badgeEl.innerHTML = `🚨 ${paymentStatus.debtLessons} Dərs Borc (${paymentStatus.debtAmount} AZN)`;
    remainingBox.className = 'p-3 bg-rose-50 rounded-2xl border border-rose-200 text-rose-800';
    remainingEl.className = 'text-base font-extrabold text-rose-700 mt-0.5 block';
    remainingEl.innerText = `${paymentStatus.debtLessons} dərs borc`;
    remainingSubtext.innerText = `${paymentStatus.debtAmount} AZN ödəniş tələb olunur`;
  } else if (paymentStatus.status === 'overdue') {
    badgeEl.className = 'text-xs font-bold px-3 py-1 rounded-full border bg-rose-50 text-rose-700 border-rose-300';
    badgeEl.innerHTML = '🚨 Dərs Paketi Bitib (0 dərs)';
    remainingBox.className = 'p-3 bg-rose-50 rounded-2xl border border-rose-200 text-rose-800';
    remainingEl.className = 'text-base font-extrabold text-rose-700 mt-0.5 block';
    remainingEl.innerText = '0 dərs qalıb';
    remainingSubtext.innerText = 'Yeni ay/paket üçün ödəniş vaxtıdır';
  } else if (paymentStatus.status === 'due_soon') {
    badgeEl.className = 'text-xs font-bold px-3 py-1 rounded-full border bg-amber-50 text-amber-800 border-amber-300 font-extrabold';
    badgeEl.innerHTML = '⚠️ 1 Dərs Qalıb (Ödəniş Vaxtı Yaxınlaşır)';
    remainingBox.className = 'p-3 bg-amber-50 rounded-2xl border border-amber-200 text-amber-900';
    remainingEl.className = 'text-base font-extrabold text-amber-700 mt-0.5 block';
    remainingEl.innerText = '1 dərs qalıb';
    remainingSubtext.innerText = 'Cari aydan son 1 dərs keçirilir';
  } else if (paymentStatus.status === 'advance') {
    badgeEl.className = 'text-xs font-bold px-3 py-1 rounded-full border bg-emerald-50 text-emerald-800 border-emerald-200 font-extrabold';
    badgeEl.innerHTML = `🌟 Qabaqcadan Ödənilib (+${paymentStatus.advancePaidLessons} dərs ehtiyat)`;
    remainingBox.className = 'p-3 bg-emerald-50/60 rounded-2xl border border-emerald-200 text-emerald-900';
    remainingEl.className = 'text-base font-extrabold text-emerald-700 mt-0.5 block';
    remainingEl.innerText = `${paymentStatus.remainingLessons} dərs balans`;
    remainingSubtext.innerText = `Köhnə aydan ${paymentStatus.currentCycleRemaining} dərs + Yeni aydan ${paymentStatus.advancePaidLessons} dərs`;
  } else {
    badgeEl.className = 'text-xs font-bold px-3 py-1 rounded-full border bg-emerald-50 text-emerald-700 border-emerald-200';
    badgeEl.innerHTML = `✅ Ödənilib (Aktiv: ${paymentStatus.remainingLessons} dərs)`;
    remainingBox.className = 'p-3 bg-slate-50 rounded-2xl border border-slate-200/80';
    remainingEl.className = 'text-base font-extrabold text-emerald-700 mt-0.5 block';
    remainingEl.innerText = `${paymentStatus.remainingLessons} dərs qalıb`;
    remainingSubtext.innerText = 'Cari dövr üzrə dərslər aktivdir';
  }

  // Ödəniş tarixçəsi qəbzləri
  const history = paymentStatus.history || [];
  if (history.length === 0) {
    historyContainer.innerHTML = `
      <div class="text-[11px] text-slate-400 py-2 text-center bg-slate-50 rounded-xl">
        Hələ ki rəsmi qəbz qeydə alınmayıb (İlkin paket aktivdir).
      </div>
    `;
  } else {
    historyContainer.innerHTML = history.map(p => `
      <div class="flex items-center justify-between p-2.5 bg-slate-50 hover:bg-slate-100 rounded-xl text-xs transition border border-slate-100">
        <div class="flex items-center space-x-2">
          <span class="w-6 h-6 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-[11px]">
            ✓
          </span>
          <div>
            <span class="font-bold text-slate-800">${p.note || 'Təhsil haqqı ödənişi'}</span>
            <span class="text-[10px] text-slate-400 block">${new Date(p.date || p.createdAt).toLocaleDateString('az-AZ')}</span>
          </div>
        </div>
        <div class="text-right">
          <span class="font-extrabold text-emerald-700 block">+${p.amount} AZN</span>
          <span class="text-[10px] text-slate-500 font-semibold">${p.lessonsAdded || 8} dərs əlavə edildi</span>
        </div>
      </div>
    `).join('');
  }

  // Müəllimə ödəniş bildirişi / qəbz göndərmək üçün WhatsApp linki
  if (teacher && teacher.phone) {
    const cleanPhone = teacher.phone.replace(/[^0-9]/g, '');
    const payMsg = encodeURIComponent(`Salam ${teacher.name}! Mən ${student.name}-in valideyniyəm. Övladımın təhsil haqqı ödənişi ilə bağlı qəbzi göndərmək istəyirəm.`);
    waReceiptBtn.href = `https://wa.me/${cleanPhone}?text=${payMsg}`;
  }
}

// -------------------------------------------------------------
// SÜNİ İNTELLEKT DƏRİN MEYL VƏ ZAMANLAMA PROFİLİ
// -------------------------------------------------------------
function renderAiProfile(profile, student, submissions) {
  const badgeEl = document.getElementById('aiProfileBadge');
  const reportEl = document.getElementById('aiPsychologicalReport');

  if (!profile || !profile.hasData) {
    badgeEl.innerText = "İmtahan gözlənilir";
    badgeEl.className = "text-xs px-3 py-1 rounded-full font-bold border bg-white/10 text-slate-300 border-white/20";
    reportEl.innerHTML = `<p class="text-slate-300 py-3 text-center">Şagird hələ heç bir imtahan verməyib. İlk sınaqdan sonra AI dərin analiz aparacaq.</p>`;
    return;
  }

  // Profil statusu və rəngi
  badgeEl.innerText = profile.statusBadge;
  if (profile.statusColor === 'amber') {
    badgeEl.className = 'text-xs px-3 py-1 rounded-full font-bold border bg-amber-500/20 text-amber-300 border-amber-400/40';
  } else if (profile.statusColor === 'rose') {
    badgeEl.className = 'text-xs px-3 py-1 rounded-full font-bold border bg-rose-500/20 text-rose-300 border-rose-400/40';
  } else {
    badgeEl.className = 'text-xs px-3 py-1 rounded-full font-bold border bg-emerald-500/20 text-emerald-300 border-emerald-400/40';
  }

  const strengthsHtml = (profile.strengths && profile.strengths.length > 0)
    ? profile.strengths.map(s => `<span class="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-200 border border-emerald-400/30 text-[11px] font-bold">✓ ${s}</span>`).join(' ')
    : `<span class="text-slate-300 text-[11px]">Baza mövzuların qavranılması</span>`;

  const weaknessesHtml = (profile.weaknesses && profile.weaknesses.length > 0)
    ? profile.weaknesses.map(w => `<span class="px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-200 border border-rose-400/30 text-[11px] font-bold">! ${w}</span>`).join(' ')
    : `<span class="text-slate-300 text-[11px]">Tələskənlik və diqqətsizlik xətaları</span>`;

  const adviceListHtml = (profile.parentAdvice || []).map(adv => `
    <li class="flex items-start space-x-1.5">
      <span class="text-amber-300 font-bold mr-1">📌</span>
      <span>${adv}</span>
    </li>
  `).join('');

  reportEl.innerHTML = `
    <!-- ƏSAS XÜLASƏ VƏ DİAQNOSTİKA -->
    <div class="p-3.5 rounded-xl bg-white/5 border border-white/10 space-y-2">
      <div class="flex items-center justify-between">
        <span class="font-extrabold text-amber-300 text-xs flex items-center">
          <span class="mr-1.5">📊</span> Şagirdin İmtahan Yanaşması və Zamanlama İntizamı:
        </span>
        <span class="text-[11px] font-semibold text-indigo-200">${profile.dynamicMood}</span>
      </div>
      <p class="text-indigo-100 text-xs leading-relaxed font-normal">${profile.diagnosisText}</p>
    </div>

    <!-- MEYLLİLİK VƏ KATEQORİYA TƏHLİLİ -->
    <div class="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
      <div class="p-3 rounded-xl bg-white/5 border border-white/10 space-y-1.5">
        <span class="font-bold text-emerald-300 text-[11px] block">🎯 Şagirdin Daha Meyilli Olduğu Güclü Sahələr:</span>
        <div class="flex flex-wrap gap-1.5 pt-0.5">
          ${strengthsHtml}
        </div>
      </div>

      <div class="p-3 rounded-xl bg-white/5 border border-white/10 space-y-1.5">
        <span class="font-bold text-rose-300 text-[11px] block">⚠️ Diqqət və Təkrar Tələb Edən Çətinliklər:</span>
        <div class="flex flex-wrap gap-1.5 pt-0.5">
          ${weaknessesHtml}
        </div>
      </div>
    </div>

    <!-- VALİDEYN ÜÇÜN FƏALİYYƏT PLANI VƏ TÖVSİYƏLƏR -->
    <div class="p-3.5 rounded-xl bg-indigo-950/70 border border-indigo-400/20 space-y-2">
      <span class="font-extrabold text-amber-300 text-xs flex items-center">
        <span class="mr-1.5">💡</span> Valideyn üçün Praktik Ev Təhsili Tövsiyələri:
      </span>
      <ul class="space-y-1.5 text-[11px] text-indigo-100">
        ${adviceListHtml}
      </ul>
      <p class="text-[10px] text-slate-400 pt-1 border-t border-white/10">
        👨‍🏫 <strong>Müəllim qeydi:</strong> "${student.notes || 'Dərslərdə həvəslidir, müntəzəm təkrar və vaxt intizamı ilə daha yüksək nəticələr əldə edəcək.'}"
      </p>
    </div>
  `;
}

// -------------------------------------------------------------
// İMTAHANLAR VƏ TAPŞIRIQLARIN XRONOLOGİYASI (ƏTRAFLI VALİDEYN İZAHI İLƏ)
// -------------------------------------------------------------
function renderSubmissionsList(submissions, assignments) {
  const subsList = document.getElementById('parentSubmissionsList');
  if (!submissions || submissions.length === 0) {
    subsList.innerHTML = `<p class="text-xs text-slate-400 py-6 text-center">Hələ ki heç bir sınaq nəticəsi qeydə alınmayıb.</p>`;
    return;
  }

  subsList.innerHTML = submissions.map((sub, idx) => {
    const asg = assignments.find(a => a.id === sub.assignmentId) || { title: "Dərslik Sınağı", topic: "Məntiq / Riyaziyyat" };
    const det = sub.detailedAnalytics || {};
    const durMin = sub.durationMinutes || 1;
    const isRushed = det.isRushed || (durMin <= 2);
    const paceCategory = det.paceCategory || (isRushed ? "Həddindən Artıq Tələskən" : "Normal sürət");

    // Valideynə xüsusi izahat mətni
    const parentExplanationText = det.parentExplanation || sub.aiFeedback || "Nəticə qeydə alınıb.";

    return `
      <div class="p-5 bg-slate-50 rounded-2xl border border-slate-200 hover:border-indigo-300 transition space-y-3 shadow-sm">
        <!-- Başlıq və Bal -->
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <div class="flex items-center space-x-2">
            <span class="text-[10px] font-bold bg-indigo-100 text-indigo-700 px-2.5 py-0.5 rounded-full border border-indigo-200 uppercase">
              ${asg.topic || 'Fənn'}
            </span>
            <span class="text-xs font-bold text-slate-900">${asg.title}</span>
          </div>

          <div class="flex items-center space-x-2">
            <span class="text-xs font-black ${sub.percentage >= 70 ? 'text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-xl border border-emerald-200' : 'text-amber-700 bg-amber-50 px-2.5 py-1 rounded-xl border border-amber-200'}">
              ${sub.percentage}% (${sub.score}/${sub.maxScore} Bal)
            </span>
          </div>
        </div>

        <!-- ZAMANLAMA VƏ SÜRƏT ÇİPİ -->
        <div class="flex items-center flex-wrap gap-2 text-[11px]">
          <span class="px-2.5 py-1 rounded-lg font-bold flex items-center space-x-1 ${isRushed ? 'bg-amber-100 text-amber-900 border border-amber-200' : 'bg-slate-100 text-slate-700'}">
            <span>⏱️ Müddət:</span>
            <span>${durMin} dəqiqə</span>
            <span class="font-normal text-[10px] ml-1">(${paceCategory})</span>
          </span>
          ${isRushed ? `
            <span class="px-2 py-0.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-bold text-[10px]">
              ⚠️ Tələskənlik Xətaları Ehtimalı Yüksək
            </span>
          ` : ''}
          <span class="text-slate-400 text-[10px] ml-auto">Təhvil: ${new Date(sub.submittedAt).toLocaleDateString('az-AZ')}</span>
        </div>

        <!-- VALİDEYN ÜÇÜN XÜSUSİ İZAHAT VƏ PROBLEM TƏHLİLİ -->
        <div class="p-3.5 bg-white rounded-xl border border-slate-200 text-xs leading-relaxed space-y-2">
          <div class="font-extrabold text-indigo-900 flex items-center text-[11px]">
            <span class="mr-1.5">👪</span> Valideyn üçün AI Təhlili və Səbəb İzahı:
          </div>
          <p class="text-slate-700 text-xs leading-relaxed font-normal">${parentExplanationText}</p>

          ${(det.strengths && det.strengths.length > 0) || (det.weaknesses && det.weaknesses.length > 0) ? `
            <div class="pt-2 border-t border-slate-100 flex flex-wrap gap-2 text-[10px]">
              ${det.strengths && det.strengths.length > 0 ? `
                <span class="font-bold text-emerald-700">Meylli olduğu güclü bölmələr: ${det.strengths.join(', ')}</span>
              ` : ''}
              ${det.weaknesses && det.weaknesses.length > 0 ? `
                <span class="font-bold text-rose-700">Təkrarlanmalı: ${det.weaknesses.join(', ')}</span>
              ` : ''}
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }).join('');
}

// -------------------------------------------------------------
// ÖDƏNİŞ XƏBƏRDARLIQ BANERİ
// -------------------------------------------------------------
function checkPaymentAlert(paymentStatus, student) {
  const alertEl = document.getElementById('parentFeeAlert');
  const titleEl = document.getElementById('parentFeeAlertTitle');
  const textEl = document.getElementById('parentFeeAlertText');
  const badgeEl = document.getElementById('parentFeeAlertBadge');

  if (!paymentStatus || !alertEl) return;

  if (paymentStatus.status === 'overdue') {
    alertEl.className = 'bg-gradient-to-r from-rose-600 to-red-600 text-white px-3 py-2 rounded-xl shadow-sm flex items-center justify-between gap-2';
    alertEl.classList.remove('hidden');
    titleEl.innerText = "🚨 TƏHSİL HAQQI ÖDƏNİŞ VAXTIDIR";
    const dueAmount = Number(paymentStatus.debtAmount) || Number(paymentStatus.feeAmount) || 0;
    textEl.innerText = `Hörmətli ${student.parentName || 'Valideyn'}, ${student.name} üçün ödəniş gözlənilir: ${dueAmount} AZN.`;
    if (badgeEl) badgeEl.innerText = `${dueAmount} AZN`;
  } else if (paymentStatus.status === 'due_soon') {
    alertEl.className = 'bg-gradient-to-r from-amber-500 to-orange-500 text-white px-3 py-2 rounded-xl shadow-sm flex items-center justify-between gap-2';
    alertEl.classList.remove('hidden');
    titleEl.innerText = "⚠️ TƏHSİL HAQQI XATIRLATMASI";
    textEl.innerText = `Hörmətli ${student.parentName || 'Valideyn'}, ${student.name} üçün cari təhsil paketinin bitməsinə cəmi 1 dərs qaldı. Növbəti ay/paket ödənişi: ${paymentStatus.feeAmount} AZN.`;
    if (badgeEl) badgeEl.innerText = '1 Dərs Qalıb';
  } else {
    alertEl.classList.add('hidden');
    if (badgeEl) badgeEl.innerText = '1 Dərs Qalıb';
  }
}

// =============================================================
// ÇOXUŞAQ İDARƏETMƏSİ, ÖDƏNİŞ FİLTRLƏRİ VƏ REDAKTƏ (v2)
// =============================================================
const PARENT_CHILDREN_KEY = 'repetitor_parent_children_codes';
const PARENT_HIDDEN_KEY = 'repetitor_parent_hidden_codes';

function getHiddenChildCodes() {
  try {
    const raw = localStorage.getItem(PARENT_HIDDEN_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter(Boolean) : [];
  } catch (e) {
    return [];
  }
}

function storeHiddenChildCodes(codes) {
  try {
    localStorage.setItem(PARENT_HIDDEN_KEY, JSON.stringify(codes));
  } catch (e) { /* sus */ }
}

let parentChildrenCodes = [];
let parentChildren = [];
let activeChildCode = null;
let paymentFilter = 'all';

function childStorageKey() {
  const urlCode = getUrlCode();
  return PARENT_CHILDREN_KEY + (urlCode ? `_${urlCode}` : '');
}

function getStoredChildCodes() {
  try {
    const raw = localStorage.getItem(childStorageKey());
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter(Boolean) : [];
  } catch (e) {
    return [];
  }
}

function storeChildCodes(codes) {
  try {
    localStorage.setItem(childStorageKey(), JSON.stringify(codes));
  } catch (e) { /* localStorage əlçatan deyilsə sus */ }
}

function getUrlCode() {
  return new URLSearchParams(window.location.search).get('code');
}

async function initChildren() {
  const urlCode = getUrlCode();
  let codes = getStoredChildCodes();

  // Link varsa, yalnız həmin şagirdlə başla — qalan uşaqlar telefonla avtomatik tapılır
  if (urlCode) codes = [urlCode];
  if (codes.length === 0) codes = ['nahid65']; // demo şagird kodu

  parentChildrenCodes = Array.from(new Set(codes)).slice(0, 12);
  storeChildCodes(parentChildrenCodes);
  activeChildCode = urlCode || parentChildrenCodes[0];

  await refreshChildrenList();
  renderChildrenChips();
  handlePaymentFilter('all');
}

async function refreshChildrenList() {
  if (parentChildrenCodes.length === 0) {
    parentChildren = [];
    return;
  }

  try {
    const res = await fetch(`/api/parent/children?codes=${encodeURIComponent(parentChildrenCodes.join(','))}`);
    const data = await res.json();
    parentChildren = data.children || [];
  } catch (e) {
    console.error("Uşaqlar yüklənmədi:", e);
    parentChildren = [];
  }
}

function childMatchesFilter(child) {
  const st = (child.paymentStatus || {}).status;
  if (paymentFilter === 'due_soon') return st === 'due_soon';
  if (paymentFilter === 'overdue') return st === 'overdue';
  return true; // all və last_month — uşaqları gizlətmirik
}

function renderChildrenChips() {
  const box = document.getElementById('parentChildrenList');
  const badge = document.getElementById('childrenCountBadge');
  const debtBadge = document.getElementById('totalDebtBadge');
  const hidden = getHiddenChildCodes();
  const shownChildren = parentChildren.filter(c => !hidden.includes(c.code));

  if (badge) badge.innerText = shownChildren.length || parentChildrenCodes.length;

  if (debtBadge) {
    const totalDebt = shownChildren.reduce((sum, ch) => {
      const details = ch.subjectDetails || [];
      if (details.length > 0) {
        return sum + details.reduce((a, d) => a + (Number(d.debtAmount) || 0), 0);
      }
      return sum + (Number((ch.paymentStatus || {}).debtAmount) || 0);
    }, 0);

    debtBadge.innerText = `Ümumi borc: ${totalDebt} AZN`;
    debtBadge.className = totalDebt > 0
      ? 'text-[10px] font-bold bg-rose-50 text-rose-700 px-2 py-0.5 rounded-full border border-rose-100'
      : 'text-[10px] font-bold bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full border border-emerald-100';
  }

  if (!box) return;

  if (parentChildren.length === 0) {
    box.innerHTML = `<p class="text-[11px] text-slate-400">Uşaq tapılmadı — "+ Uşaq əlavə et" ilə şagird kodunu daxil edin.</p>`;
    return;
  }

  const visible = parentChildren.filter(ch => !getHiddenChildCodes().includes(ch.code) && childMatchesFilter(ch));
  if (visible.length === 0) {
    box.innerHTML = `<p class="text-[11px] text-slate-400">Bu filtrə uyğun uşaq yoxdur.</p>`;
    return;
  }

  box.innerHTML = visible.map(ch => {
    const isActive = ch.code === activeChildCode;
    const st = ch.paymentStatus || {};
    const statusCls = st.status === 'overdue'
      ? 'text-rose-700 bg-rose-50 border-rose-200'
      : st.status === 'due_soon'
        ? 'text-amber-700 bg-amber-50 border-amber-200'
        : 'text-emerald-700 bg-emerald-50 border-emerald-200';

    const detailRows = (ch.subjectDetails && ch.subjectDetails.length)
      ? ch.subjectDetails.map(d => {
        const debt = Number(d.debtAmount) || 0;
        const value = debt > 0
          ? `borc ${debt} AZN`
          : (d.remainingLessons === null ? '—' : `${d.remainingLessons} dərs`);
        const color = debt > 0
          ? 'text-rose-700'
          : (d.remainingLessons !== null && d.remainingLessons <= 1 ? 'text-amber-700' : 'text-emerald-700');
        return `
          <span class="flex items-center justify-between gap-2 text-[10px] leading-4">
            <span class="text-slate-600 font-semibold truncate">${d.subject}</span>
            <span class="font-bold ${color} whitespace-nowrap">${value}</span>
          </span>
        `;
      }).join('')
      : `<span class="text-[10px] text-slate-400">${ch.subjectsLabel || ''}</span>`;

    return `
      <button onclick="switchChild('${ch.code}')" title="${(ch.subjectsLabel || '')} — ${(ch.teachersLabel || '')}"
        class="px-3 py-2 rounded-2xl border text-left transition min-w-[210px] max-w-[280px] ${isActive ? 'border-indigo-500 bg-indigo-50/60 shadow-sm' : 'border-slate-200 bg-white hover:border-indigo-300'}">
        <span class="flex items-center justify-between gap-2">
          <span class="block text-xs font-bold text-slate-900 truncate">${ch.name}</span>
          <span class="flex items-center gap-1">
            <span class="text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-100 px-1.5 py-0.5 rounded-full whitespace-nowrap">${ch.subjectCount || 1} fənn</span>
            <span onclick="event.stopPropagation(); removeChild('${ch.code}')" title="Siyahıdan sil" class="text-slate-400 hover:text-rose-600 font-bold px-1 cursor-pointer">×</span>
          </span>
        </span>
        <span class="block text-[10px] text-slate-400 truncate">${ch.teachersLabel || ch.teacherName || ''}</span>
        ${ch.currentLesson ? `<span class="block text-[10px] font-bold text-indigo-700 truncate">📚 Hazırda ${ch.currentLesson.subject} dərsindədir</span>` : ''}
        ${ch.paymentStatus && ch.paymentStatus.monthTotalLessons
          ? `<span class="block text-[10px] font-semibold text-slate-600">📅 Bu ay: ${ch.paymentStatus.monthHeldLessons || 0}/${ch.paymentStatus.monthTotalLessons} bitib${ch.paymentStatus.inLesson ? ' · 🎥 gedir' : ''} · ${Math.max(0, ch.paymentStatus.monthTotalLessons - (ch.paymentStatus.monthHeldLessons || 0))} qalıb</span>`
          : ''}
        <span class="block mt-1 space-y-0.5">${detailRows}</span>
      </button>
    `;
  }).join('');
}

async function removeChild(code) {
  if (!confirm('Bu uşağı siyahıdan gizlətmək istəyirsiniz?')) return;

  const hidden = getHiddenChildCodes();
  if (!hidden.includes(code)) hidden.push(code);
  storeHiddenChildCodes(hidden);

  parentChildren = parentChildren.filter(c => c.code !== code);

  if (activeChildCode === code) {
    const remaining = parentChildren.filter(c => !hidden.includes(c.code));
    activeChildCode = remaining[0] ? remaining[0].code : null;
  }

  renderChildrenChips();

  if (activeChildCode) {
    switchChild(activeChildCode);
  }
}

async function switchChild(code) {
  if (!code) return;
  activeChildCode = code;

  // URL-i də yenilə ki, paylaşılan link düzgün uşağı açsın
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('code', code);
    window.history.replaceState(null, '', url.toString());
  } catch (e) { /* history API yoxdursa davam et */ }

  renderChildrenChips();
  if (typeof loadParentData === 'function') await loadParentData(code);
  applyPaymentFilter();
}

// -------------------------------------------------------------
// ÖDƏNİŞ FİLTRLƏRİ
// -------------------------------------------------------------
function handlePaymentFilter(filter) {
  paymentFilter = filter || 'all';

  document.querySelectorAll('.pay-filter-btn').forEach(btn => {
    const isActive = btn.getAttribute('data-pay-filter') === paymentFilter;
    btn.className = 'pay-filter-btn px-3 py-1.5 rounded-xl text-[11px] font-bold border transition ' +
      (isActive ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100');
  });

  renderChildrenChips();
  applyPaymentFilter();
}

function applyPaymentFilter() {
  const info = document.getElementById('paymentFilterInfo');
  const status = window.currentPaymentStatus || null;

  const labels = {
    all: 'Bütün ödənişlər göstərilir',
    due_soon: 'Yalnız ödənişi yaxınlaşan (1 dərs qalıb) uşaqlar',
    overdue: 'Yalnız borclu / paketi bitmiş uşaqlar',
    last_month: 'Son 30 günün ödəniş qəbzləri'
  };

  if (info) info.innerText = labels[paymentFilter] || '';

  if (status && (paymentFilter === 'due_soon' || paymentFilter === 'overdue')) {
    const match = paymentFilter === 'due_soon' ? status.status === 'due_soon' : status.status === 'overdue';
    if (!match && info) info.innerText += ' — aktiv uşaq bu statusda deyil';
  }

  renderPaymentHistoryFiltered();
}

function renderPaymentHistoryFiltered() {
  const box = document.getElementById('paymentHistoryContainer');
  const status = window.currentPaymentStatus;
  if (!box || !status) return;

  let history = status.history || [];

  if (paymentFilter === 'last_month') {
    const cutoff = Date.now() - 30 * 86400000;
    history = history.filter(p => new Date(p.date || p.createdAt).getTime() >= cutoff);
  }

  if (history.length === 0) {
    box.innerHTML = `<div class="text-[11px] text-slate-400 py-2 text-center bg-slate-50 rounded-xl">
      ${paymentFilter === 'last_month'
        ? 'Son 30 gündə ödəniş qeydə alınmayıb.'
        : 'Hələ ki rəsmi qəbz qeydə alınmayıb (İlkin paket aktivdir).'}
    </div>`;
    return;
  }

  box.innerHTML = history.map(p => `
    <div class="flex items-center justify-between p-2.5 bg-slate-50 hover:bg-slate-100 rounded-xl text-xs transition border border-slate-100">
      <div class="flex items-center space-x-2">
        <span class="w-6 h-6 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-[11px]">✓</span>
        <div>
          <span class="font-bold text-slate-800">${p.note || 'Təhsil haqqı ödənişi'}</span>
          <span class="text-[10px] text-slate-400 block">${new Date(p.date || p.createdAt).toLocaleDateString('az-AZ')}</span>
        </div>
      </div>
      <div class="text-right">
        <span class="font-extrabold text-emerald-700 block">+${p.amount} AZN</span>
        <span class="text-[10px] text-slate-500 font-semibold">${p.lessonsAdded || 8} dərs əlavə edildi</span>
      </div>
    </div>
  `).join('');
}

// -------------------------------------------------------------
// ŞAGİRD MƏLUMATININ REDAKTƏSİ
// -------------------------------------------------------------
function showEditError(message) {
  const el = document.getElementById('editModalError');
  if (!el) return;
  el.innerText = message;
  el.classList.remove('hidden');
}

function openEditModal() {
  const ctx = window.currentPaymentContext || {};
  const student = ctx.student;
  if (!student) {
    alert('Şagird məlumatı hələ yüklənməyib.');
    return;
  }

  document.getElementById('editTargetScore').value = student.targetScore || 600;
  document.getElementById('editParentName').value = student.parentName || '';
  document.getElementById('editParentPhone').value = student.parentPhone || '';
  document.getElementById('editNotes').value = student.notes || '';

  const err = document.getElementById('editModalError');
  if (err) err.classList.add('hidden');
  document.getElementById('editStudentModal').classList.remove('hidden');
}

function closeEditModal() {
  const modal = document.getElementById('editStudentModal');
  if (modal) modal.classList.add('hidden');
}

async function saveStudentEdit() {
  const ctx = window.currentPaymentContext || {};
  const student = ctx.student;
  const code = activeChildCode || (student && (student.studentCode || student.id));
  if (!code) return;

  const payload = {
    targetScore: Number(document.getElementById('editTargetScore').value) || 0,
    notes: document.getElementById('editNotes').value.trim()
  };

  try {
    const res = await fetch(`/api/parent/update/${encodeURIComponent(code)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();

    if (!data.success) {
      showEditError(data.message || 'Yadda saxlanıla bilmədi');
      return;
    }

    closeEditModal();
    await loadParentData(code);
    await refreshChildrenList();
    renderChildrenChips();
    applyPaymentFilter();
  } catch (e) {
    showEditError('Şəbəkə xətası: ' + e.message);
  }
}

// -------------------------------------------------------------
// UŞAQ ƏLAVƏ ETMƏ
// -------------------------------------------------------------
function showAddChildError(message) {
  const el = document.getElementById('addChildError');
  if (!el) return;
  el.innerText = message;
  el.classList.remove('hidden');
}

function openAddChildModal() {
  const modal = document.getElementById('addChildModal');
  const err = document.getElementById('addChildError');
  const input = document.getElementById('addChildCode');
  if (input) input.value = '';
  if (err) err.classList.add('hidden');
  if (modal) modal.classList.remove('hidden');
}

function closeAddChildModal() {
  const modal = document.getElementById('addChildModal');
  if (modal) modal.classList.add('hidden');
}

async function addChildByCode() {
  const input = document.getElementById('addChildCode');
  const code = (input ? input.value : '').trim();

  if (!code) {
    showAddChildError('Şagird kodunu daxil edin');
    return;
  }

  try {
    const res = await fetch(`/api/parent/children?codes=${encodeURIComponent(code)}`);
    const data = await res.json();
    const found = (data.children || [])[0];

    if (!found) {
      showAddChildError('Bu kodla şagird tapılmadı');
      return;
    }

    if (!parentChildrenCodes.includes(found.code)) {
      parentChildrenCodes.push(found.code);
      if (parentChildrenCodes.length > 12) parentChildrenCodes = parentChildrenCodes.slice(-12);
      storeChildCodes(parentChildrenCodes);
    }

    closeAddChildModal();
    await refreshChildrenList();
    renderChildrenChips();
    await switchChild(found.code);
  } catch (e) {
    showAddChildError('Şəbəkə xətası: ' + e.message);
  }
}

let parentChatTarget = null;

// Valideynin hesabı yoxdur: yazışma üçün linkindəki kod göndərilir
function parentFetch(url, options) {
  const code = (typeof activeChildCode !== 'undefined' && activeChildCode) || getUrlCode() || '';
  const headers = Object.assign({}, (options && options.headers) || {}, { 'X-Parent-Code': encodeURIComponent(code) });
  return fetch(url, Object.assign({}, options || {}, { headers }));
}

let parentRecorder = null;
let parentChunks = [];
let parentMailCache = [];

async function openParentChat(target) {
  try {
    if (target && target.teacherId) {
      parentChatTarget = {
        teacherId: target.teacherId,
        groupId: target.groupId || null,
        studentId: target.studentId,
        studentName: target.studentName || '',
        parentName: target.parentName || 'Valideyn',
        teacherName: target.teacherName || 'Müəllim'
      };
    } else {
      const code = (typeof activeChildCode !== 'undefined' && activeChildCode) || getUrlCode() || 'nahid65';
      const res = await fetch(`/api/parent/student/${encodeURIComponent(code)}`);
      const info = await res.json();
      if (!info.success || !info.teacher) {
        return alert('Müəllim tapılmadı.');
      }

      parentChatTarget = {
        teacherId: info.teacher.id,
        groupId: info.group ? info.group.id : null,
        studentId: info.student.id,
        studentName: info.student.name,
        parentName: info.student.parentName || 'Valideyn',
        teacherName: info.teacher.name
      };
    }

    let modal = document.getElementById('parentChatModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'parentChatModal';
      modal.className = 'fixed inset-0 z-50 hidden items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4';
      document.body.appendChild(modal);
    }

    modal.innerHTML = `
      <div class="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
        <div class="p-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 class="text-sm font-bold text-slate-900">💬 ${escapeParentChat(parentChatTarget.teacherName)}</h3>
            <p class="text-[11px] text-slate-500">${escapeParentChat(parentChatTarget.studentName)} (valideyn çatı)</p>
          </div>
          <button onclick="closeParentChat()" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">Bağla</button>
        </div>
        <div id="parentChatMessages" class="p-4 space-y-2 max-h-72 overflow-y-auto text-xs bg-slate-50/50">Yüklənir...</div>
        <div class="p-3 border-t border-slate-100 flex items-center gap-2">
          <button id="parentMicBtn" onclick="toggleParentVoice()" title="Səsli mesaj" class="px-3 py-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-sm">🎤</button>
          <input id="parentChatInput" placeholder="Mesajınızı yazın..." class="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500">
          <button onclick="sendParentChatMessage()" class="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold">Göndər</button>
        </div>
      </div>
    `;

    modal.classList.remove('hidden');
    modal.classList.add('flex');

    loadParentChatMessages();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

function closeParentChat() {
  const modal = document.getElementById('parentChatModal');
  if (modal) {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }
}

async function loadParentChatMessages() {
  const box = document.getElementById('parentChatMessages');
  if (!box || !parentChatTarget) return;

  try {
    const res = await parentFetch(`/api/messages?teacherId=${encodeURIComponent(parentChatTarget.teacherId)}&studentId=${encodeURIComponent(parentChatTarget.studentId)}&channel=parent`);
    const data = await res.json();
    const messages = (data.messages || []).slice(-40);

    if (messages.length === 0) {
      box.innerHTML = '<p class="text-[11px] text-slate-400 text-center py-4">Hələ mesaj yoxdur — ilk mesajı yazın.</p>';
    } else {
      box.innerHTML = messages.map(m => {
        const mine = m.sender === 'parent';
        const body = (m.type === 'voice' && m.mediaUrl)
          ? `<audio controls src="${escapeParentChat(m.mediaUrl)}" class="max-w-[200px] h-9"></audio>`
          : `<div class="whitespace-pre-wrap">${escapeParentChat(m.text || '')}</div>`;

        return `
          <div class="flex ${mine ? 'justify-end' : 'justify-start'}">
            <div class="max-w-[80%] px-3 py-2 rounded-2xl ${mine ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-700'}">
              ${!mine ? `<div class="text-[10px] font-bold text-indigo-700 mb-0.5">${escapeParentChat(m.senderName || 'Müəllim')}</div>` : ''}
              ${body}
            </div>
          </div>
        `;
      }).join('');

      box.scrollTop = box.scrollHeight;
    }

    await parentFetch('/api/messages/mark-read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teacherId: parentChatTarget.teacherId,
        studentId: parentChatTarget.studentId,
        channel: 'parent'
      })
    });
    loadParentMail();
  } catch (e) {
    box.innerHTML = '<p class="text-[11px] text-rose-600">Mesajlar yüklənmədi.</p>';
  }
}

function escapeParentChat(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function sendParentChatMessage() {
  const input = document.getElementById('parentChatInput');
  if (!input || !parentChatTarget) return;

  const text = input.value.trim();
  if (!text) return;

  try {
    await parentFetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teacherId: parentChatTarget.teacherId,
        groupId: parentChatTarget.groupId,
        studentId: parentChatTarget.studentId,
        sender: 'parent',
        senderName: `${parentChatTarget.parentName} (${parentChatTarget.studentName}-in valideyni)`,
        channel: 'parent',
        text
      })
    });

    input.value = '';
    loadParentChatMessages();
  } catch (e) {
    alert('Xəta: ' + e.message);
  }
}

async function toggleParentVoice() {
  const btn = document.getElementById('parentMicBtn');

  if (parentRecorder && parentRecorder.state === 'recording') {
    parentRecorder.stop();
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    parentChunks = [];
    parentRecorder = new MediaRecorder(stream);

    parentRecorder.ondataavailable = e => {
      if (e.data && e.data.size > 0) parentChunks.push(e.data);
    };

    parentRecorder.onstop = async () => {
      stream.getTracks().forEach(t => t.stop());
      if (btn) btn.innerText = '🎤';

      if (parentChunks.length === 0) return;
      const blob = new Blob(parentChunks, { type: 'audio/webm' });
      await sendParentVoice(blob);
    };

    parentRecorder.start();
    if (btn) btn.innerText = '⏹';
  } catch (e) {
    alert('Mikrofon açılmadı: ' + e.message);
  }
}

async function sendParentVoice(blob) {
  if (!parentChatTarget) return;

  try {
    const fd = new FormData();
    fd.append('audio', blob, 'voice.webm');
    fd.append('teacherId', parentChatTarget.teacherId);
    fd.append('studentId', parentChatTarget.studentId);
    if (parentChatTarget.groupId) fd.append('groupId', parentChatTarget.groupId);
    fd.append('sender', 'parent');
    fd.append('senderName', `${parentChatTarget.parentName} (${parentChatTarget.studentName}-in valideyni)`);
    fd.append('channel', 'parent');

    await parentFetch('/api/messages/voice', { method: 'POST', body: fd });
    loadParentChatMessages();
  } catch (e) {
    alert('Səs göndərilmədi: ' + e.message);
  }
}

let parentMailPrev = null;

function playParentBeep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = 880;
    gain.gain.value = 0.07;
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
  } catch (e) { /* səs dəstəklənmir */ }
}

async function loadParentMail() {
  const code = (typeof activeChildCode !== 'undefined' && activeChildCode) || getUrlCode();
  if (!code) return;

  try {
    const res = await fetch(`/api/parent/unread-messages?code=${encodeURIComponent(code)}`);
    const data = await res.json();
    parentMailCache = data.messages || [];

    const badge = document.getElementById('parentMailBadge');
    if (badge) {
      badge.innerText = data.count || 0;
      badge.classList.toggle('hidden', !data.count);
    }

    if (parentMailPrev !== null && (data.count || 0) > parentMailPrev) {
      playParentBeep();
    }
    parentMailPrev = data.count || 0;
  } catch (e) { /* səssiz */ }
}

async function openParentMail() {
  await loadParentMail();

  let modal = document.getElementById('parentMailModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'parentMailModal';
    modal.className = 'fixed inset-0 z-50 hidden items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4';
    document.body.appendChild(modal);
  }

  const rows = parentMailCache.length
    ? parentMailCache.map((m, i) => `
      <button onclick="openParentMailItem(${i})" class="w-full text-left p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 transition">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[11px] font-bold text-indigo-700">👩‍🏫 ${escapeParentChat(m.teacherName || 'Müəllim')} — ${escapeParentChat(m.studentName || '')}</span>
          <span class="text-[9px] text-slate-400 whitespace-nowrap">${new Date(m.createdAt).toLocaleString('az-AZ')}</span>
        </div>
        <div class="text-[11px] text-slate-600 truncate mt-0.5">${m.type === 'voice' ? '🎤 Səsli mesaj' : escapeParentChat(m.text || '')}</div>
      </button>
    `).join('')
    : '<p class="text-xs text-slate-400 text-center py-6">Yeni məktub yoxdur.</p>';

  modal.innerHTML = `
    <div class="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
      <div class="p-4 border-b border-slate-100 flex items-center justify-between">
        <div>
          <h3 class="text-sm font-bold text-slate-900">✉️ Müəllimdən gələn məktublar</h3>
          <p class="text-[11px] text-slate-500">${parentMailCache.length} oxunmamış</p>
        </div>
        <button onclick="closeParentMail()" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold">Bağla</button>
      </div>
      <div class="p-3 space-y-1.5 max-h-80 overflow-y-auto">${rows}</div>
    </div>
  `;

  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeParentMail() {
  const modal = document.getElementById('parentMailModal');
  if (modal) {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }
}

function openParentMailItem(index) {
  const m = parentMailCache[index];
  if (!m) return;
  closeParentMail();

  openParentChat({
    teacherId: m.teacherId,
    teacherName: m.teacherName,
    studentId: m.studentId,
    studentName: m.studentName,
    parentName: m.parentName,
    groupId: m.groupId
  });
}

document.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => {
    initChildren().then(() => loadParentMail()).catch(err => console.error("Çoxuşaq init xətası:", err));
  }, 250);

  setInterval(() => { if (!document.hidden) loadParentMail(); }, 12000);

  // Dərsdə olub-olmaması və uşaq kartlarını yenilə
  setInterval(async () => {
    if (document.hidden) return;
    try {
      await refreshChildrenList();
      renderChildrenChips();
    } catch (e) { /* sus */ }
  }, 60000);
});