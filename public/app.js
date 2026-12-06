// State
let currentTeacherId = 't_nergiz';
let currentTeachers = [];
let currentGroups = [];
let currentStudents = [];
let extractedQuestions = [];
let currentExtractedImage = null;
let currentChatTarget = { type: 'group', id: null, name: '' };
let currentSubmissions = [];

document.addEventListener('DOMContentLoaded', async () => {
  if (window.lucide) lucide.createIcons();
  await loadTeachers();
  await loadTeacherData();
  setupImageUploadEvents();
});

function switchTab(tabId) {
  document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
  document.getElementById(tabId).classList.remove('hidden');

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.remove('bg-indigo-600', 'text-white', 'shadow-sm', 'shadow-indigo-200');
    btn.classList.add('text-slate-600', 'hover:bg-slate-200/60');
  });

  const activeBtn = document.getElementById('btn-' + tabId);
  if (activeBtn) {
    activeBtn.classList.remove('text-slate-600', 'hover:bg-slate-200/60');
    activeBtn.classList.add('bg-indigo-600', 'text-white', 'shadow-sm', 'shadow-indigo-200');
  }

  if (tabId === 'tab-reports') {
    generateReportPreview();
  } else if (tabId === 'tab-chat') {
    initChatTab();
  }
}

// -------------------------------------------------------------
// 1. MÜƏLLİMLƏR
// -------------------------------------------------------------
async function loadTeachers() {
  try {
    const res = await fetch('/api/teachers');
    const data = await res.json();
    if (data.success) {
      currentTeachers = data.teachers;
      const select = document.getElementById('teacherSelect');
      select.innerHTML = currentTeachers.map(t => 
        `<option value="${t.id}" ${t.id === currentTeacherId ? 'selected' : ''}>${t.name} (${t.subject})</option>`
      ).join('');

      select.addEventListener('change', async (e) => {
        currentTeacherId = e.target.value;
        const t = currentTeachers.find(x => x.id === currentTeacherId);
        if (t) document.getElementById('aiSubject').value = t.subject;
        await loadTeacherData();
      });
    }
  } catch (e) {
    console.error("Müəllimlər yüklənmədi:", e);
  }
}

async function loadTeacherData() {
  await Promise.all([loadGroups(), loadStudents(), loadResults()]);
}

// -------------------------------------------------------------
// 2. QRUPLAR VƏ VİZUAL KARTLAR (DƏRS GÜNLƏRİ VƏ TƏHSİL HAQQI)
// -------------------------------------------------------------
async function loadGroups() {
  try {
    const res = await fetch(`/api/groups?teacherId=${currentTeacherId}`);
    const data = await res.json();
    if (data.success) {
      currentGroups = data.groups;
      
      const badge = document.getElementById('groupCountBadge');
      if (badge) badge.innerText = `${currentGroups.length} qrup`;

      // Kartları göstər
      const cardsContainer = document.getElementById('groupsCardsContainer');
      if (cardsContainer) {
        if (currentGroups.length === 0) {
          cardsContainer.innerHTML = `
            <div class="col-span-full py-8 text-center bg-white rounded-2xl border border-dashed border-slate-200 p-6">
              <p class="text-xs text-slate-400">Bu müəllimin hələ qrupu yoxdur. Yuxarıdakı "+ Yeni Qrup" düyməsinə basaraq günləri və təhsil haqqını qeyd etməklə qrup yaradın.</p>
            </div>
          `;
        } else {
          cardsContainer.innerHTML = currentGroups.map(g => {
            const feeLabel = g.feeType === 'per_lesson' ? `${g.feeAmount} AZN / dərs` : `${g.feeAmount} AZN / ay`;
            const daysList = (g.days && g.days.length) ? g.days.map(d => `<span class="px-1.5 py-0.5 bg-indigo-50 text-indigo-700 rounded text-[10px] font-bold border border-indigo-100">${d}</span>`).join(' ') : '<span class="text-slate-400">Təyin edilməyib</span>';

            return `
              <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm hover:border-indigo-300 transition space-y-3">
                <div class="flex items-start justify-between">
                  <div>
                    <h4 class="text-sm font-bold text-slate-900">${g.name}</h4>
                    <span class="text-[11px] text-slate-400">${g.subject}</span>
                  </div>
                  <button onclick="deleteGroup('${g.id}')" title="Qrupu Sil" class="text-slate-300 hover:text-red-500 p-1">
                    🗑️
                  </button>
                </div>

                <div class="space-y-1.5 pt-1 border-t border-slate-100 text-xs">
                  <div class="flex items-center justify-between">
                    <span class="text-slate-500 text-[11px]">Dərs Günləri:</span>
                    <div class="flex space-x-1">${daysList}</div>
                  </div>
                  <div class="flex items-center justify-between">
                    <span class="text-slate-500 text-[11px]">Saat:</span>
                    <span class="font-bold text-slate-700">${g.time || '15:00'}</span>
                  </div>
                  <div class="flex items-center justify-between">
                    <span class="text-slate-500 text-[11px]">Təhsil Haqqı:</span>
                    <span class="font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-100">${feeLabel}</span>
                  </div>
                </div>

                <div class="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
                  <span class="text-slate-400 font-semibold">${g.studentCount || 0} Şagird</span>
                  <button onclick="openChatWithGroup('${g.id}', '${g.name}')" class="text-indigo-600 hover:text-indigo-800 font-bold flex items-center">
                    💬 Qrup Çatı
                  </button>
                </div>
              </div>
            `;
          }).join('');
        }
      }

      // Selectləri yenilə
      const targetGroupSelect = document.getElementById('targetGroupSelect');
      const modalStudentGroup = document.getElementById('modalStudentGroup');

      const optionsHtml = currentGroups.length > 0 
        ? currentGroups.map(g => `<option value="${g.id}">${g.name}</option>`).join('')
        : '<option value="">Heç bir qrup yoxdur</option>';

      if (targetGroupSelect) targetGroupSelect.innerHTML = optionsHtml;
      if (modalStudentGroup) modalStudentGroup.innerHTML = optionsHtml;
    }
  } catch (e) {
    console.error("Qruplar xətası:", e);
  }
}

async function deleteGroup(groupId) {
  if (!confirm("Bu qrupu silmək istədiyinizə əminsiniz?")) return;
  try {
    await fetch(`/api/groups/${groupId}`, { method: 'DELETE' });
    await loadGroups();
  } catch (e) {
    alert("Xəta: " + e.message);
  }
}

async function loadStudents() {
  try {
    const res = await fetch(`/api/students?teacherId=${currentTeacherId}`);
    const data = await res.json();
    if (data.success) {
      currentStudents = data.students;
      document.getElementById('studentCountBadge').innerText = `${currentStudents.length} şagird`;

      const tbody = document.getElementById('studentsTableBody');
      const reportSelect = document.getElementById('reportStudentSelect');

      if (currentStudents.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-slate-400">Bu müəllimin qeydiyyatında hələ şagird yoxdur. "+ Yeni Şagird" düyməsinə basaraq əlavə edin.</td></tr>`;
        if (reportSelect) reportSelect.innerHTML = `<option value="">Şagird yoxdur</option>`;
        return;
      }

      tbody.innerHTML = currentStudents.map(s => {
        const grp = currentGroups.find(g => g.id === s.groupId);
        const groupName = grp ? grp.name : 'Təyin edilməyib';
        const studentLink = `${window.location.origin}/student.html?pin=${s.pin}`;

        return `
          <tr class="hover:bg-slate-50 transition">
            <td class="py-3 px-4 font-bold text-slate-800 flex items-center">
              <span class="w-7 h-7 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-xs mr-2">
                ${s.name.charAt(0)}
              </span>
              ${s.name}
            </td>
            <td class="py-3 px-4 text-slate-600">${groupName}</td>
            <td class="py-3 px-4">
              <span class="bg-indigo-50 text-indigo-700 font-mono font-bold px-2.5 py-1 rounded-md text-xs border border-indigo-200">
                ${s.pin}
              </span>
            </td>
            <td class="py-3 px-4 font-semibold text-slate-700">${s.targetScore} bal</td>
            <td class="py-3 px-4">
              <div class="text-slate-800 font-medium">${s.parentName || '-'}</div>
              <div class="text-slate-400 text-[11px]">${s.parentPhone || '-'}</div>
            </td>
            <td class="py-3 px-4">
              <div class="flex items-center space-x-1">
                <input type="text" readonly value="${studentLink}" class="bg-slate-100 border border-slate-200 text-[11px] px-2 py-1 rounded w-36 text-slate-600 truncate">
                <button onclick="copyToClipboard('${studentLink}')" title="Linki Kopyala" class="p-1 hover:bg-slate-200 rounded text-slate-600">
                  📋
                </button>
              </div>
            </td>
            <td class="py-3 px-4 text-right">
              <a href="/parent.html?code=${s.studentCode}" target="_blank" class="text-xs text-indigo-600 hover:text-indigo-800 font-semibold underline">
                Valideyn Paneli →
              </a>
            </td>
          </tr>
        `;
      }).join('');

      if (reportSelect) {
        reportSelect.innerHTML = currentStudents.map(s => 
          `<option value="${s.id}">${s.name} (${s.parentName || 'Valideyn'})</option>`
        ).join('');
      }

      if (window.lucide) lucide.createIcons();
    }
  } catch (e) {
    console.error("Şagirdlər xətası:", e);
  }
}

// -------------------------------------------------------------
// 3. ŞƏKİLDƏN AI TAPŞIRIQ ÇIXARMA
// -------------------------------------------------------------
function setupImageUploadEvents() {
  const input = document.getElementById('bookImageInput');
  const preview = document.getElementById('imagePreview');
  const placeholder = document.getElementById('uploadPlaceholder');

  input.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        preview.src = event.target.result;
        preview.classList.remove('hidden');
        placeholder.classList.add('hidden');
      };
      reader.readAsDataURL(file);
    }
  });
}

async function extractQuestionsWithAI() {
  const btn = document.getElementById('btnExtract');
  const fileInput = document.getElementById('bookImageInput');
  const instruction = document.getElementById('aiInstruction').value;
  const subject = document.getElementById('aiSubject').value;

  btn.disabled = true;
  btn.innerHTML = `<span class="badge-pulse">⏳ Gemini Vision Şəkli Təhlil Edir...</span>`;

  try {
    const formData = new FormData();
    if (fileInput.files[0]) {
      formData.append('bookImage', fileInput.files[0]);
    }
    formData.append('instruction', instruction);
    formData.append('subject', subject);

    const res = await fetch('/api/ai/extract-tasks', {
      method: 'POST',
      body: formData
    });

    const data = await res.json();
    if (data.success && data.data) {
      extractedQuestions = data.data.questions || [];
      currentExtractedImage = data.imageUrl;

      document.getElementById('previewTitle').innerText = data.data.title || "Çıxarılan Tapşırıqlar";
      document.getElementById('previewSubtitle').innerText = `${extractedQuestions.length} ədəd sual və ya cədvəl aşkarlandı.`;
      document.getElementById('publishActions').classList.remove('hidden');

      renderExtractedQuestions();
    } else {
      alert("Sualları çıxarmaq mümkün olmadı: " + (data.message || ''));
    }
  } catch (e) {
    alert("Xəta baş verdi: " + e.message);
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<i data-lucide="brain-circuit" class="w-4 h-4 mr-2"></i><span>Süni İntellektlə Təhlil Et və Testi Çıxar</span>`;
    if (window.lucide) lucide.createIcons();
  }
}

function renderExtractedQuestions() {
  const container = document.getElementById('questionsContainer');
  if (extractedQuestions.length === 0) {
    container.innerHTML = `<p class="text-sm text-slate-400 text-center py-10">Heç bir sual tapılmadı.</p>`;
    return;
  }

  container.innerHTML = extractedQuestions.map((q, idx) => `
    <div class="p-4 bg-slate-50 rounded-xl border border-slate-200 hover:border-indigo-200 transition space-y-2">
      <div class="flex items-center justify-between">
        <span class="text-xs font-bold bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded">Sual #${idx + 1} (${q.points} Bal)</span>
        <span class="text-xs text-slate-400 font-mono">${q.type === 'multiple_choice' ? 'Qapalı Test' : 'Açıq Sual'}</span>
      </div>
      <p class="text-xs font-semibold text-slate-800 whitespace-pre-line">${q.text}</p>
      
      ${q.options && q.options.length ? `
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
          ${q.options.map(opt => `
            <div class="text-[11px] p-2 rounded-lg border ${opt.key === q.correctAnswer ? 'bg-emerald-50 border-emerald-300 text-emerald-800 font-bold' : 'bg-white border-slate-200 text-slate-600'}">
              <span class="font-bold mr-1">${opt.key})</span> ${opt.text}
            </div>
          `).join('')}
        </div>
      ` : `
        <div class="text-[11px] bg-white p-2 rounded border border-slate-200 text-slate-600">
          <span class="font-semibold text-indigo-600">Düzgün Cavab:</span> ${q.correctAnswer}
        </div>
      `}

      ${q.explanation ? `
        <div class="text-[11px] text-slate-600 bg-amber-50/70 p-2.5 rounded-xl border border-amber-200 flex items-start">
          <span class="font-bold text-amber-800 mr-1.5">💡 İzah:</span> ${q.explanation}
        </div>
      ` : ''}
    </div>
  `).join('');
}

async function publishAssignment() {
  const targetGroupId = document.getElementById('targetGroupSelect').value;
  if (!targetGroupId) {
    alert("Zəhmət olmasa hədəf qrupu seçin!");
    return;
  }

  if (extractedQuestions.length === 0) {
    alert("Göndərmək üçün sual yoxdur!");
    return;
  }

  const title = document.getElementById('previewTitle').innerText;
  const topic = document.getElementById('aiSubject').value;

  try {
    const res = await fetch('/api/assignments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teacherId: currentTeacherId,
        groupId: targetGroupId,
        title,
        topic,
        questions: extractedQuestions,
        sourceImage: currentExtractedImage
      })
    });

    const data = await res.json();
    if (data.success) {
      alert("🎉 Tapşırıq uğurla yaradıldı və qrupa göndərildi! Şagirdlər öz PIN kodları ilə daxil olub həll edə bilərlər.");
      switchTab('tab-groups');
    }
  } catch (e) {
    alert("Xəta: " + e.message);
  }
}

// -------------------------------------------------------------
// 4. İMTAHAN NƏTİCƏLƏRİ VƏ ƏLYAZMALAR
// -------------------------------------------------------------
async function loadResults() {
  try {
    const res = await fetch(`/api/assignments?teacherId=${currentTeacherId}`);
    const data = await res.json();
    const tbody = document.getElementById('resultsTableBody');

    // Nəticələr
    const sampleResults = [
      {
        id: "sub_demo_1",
        studentName: "Ayxan Qasımov",
        title: "Triqonometriya və Tənliklər - Sınaq #1",
        score: "35 / 35",
        percentage: 100,
        duration: "14 dəq",
        mood: "🚀 İnamlı və Rahat",
        hasHandwriting: true,
        feedback: "Mükəmməl nəticə! Dəftərdəki addımlar tamamilə düzgündür.",
        date: "2 saat əvvəl"
      },
      {
        id: "sub_demo_2",
        studentName: "Leyla Məmmədli",
        title: "Triqonometriya və Tənliklər - Sınaq #1",
        score: "25 / 35",
        percentage: 71,
        duration: "28 dəq",
        mood: "😐 Normal",
        hasHandwriting: false,
        feedback: "Kosinus 60 dərəcədə 1/2-yə bərabərdir, 30 dərəcə ilə qarışdırılıb.",
        date: "5 saat əvvəl"
      }
    ];

    tbody.innerHTML = sampleResults.map(r => `
      <tr class="hover:bg-slate-50 transition">
        <td class="py-3 px-4 font-bold text-slate-800">${r.studentName}</td>
        <td class="py-3 px-4 text-slate-600">${r.title}</td>
        <td class="py-3 px-4">
          <span class="inline-flex items-center px-2 py-0.5 rounded text-xs font-bold ${r.percentage >= 80 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}">
            ${r.score} (${r.percentage}%)
          </span>
        </td>
        <td class="py-3 px-4 text-slate-500">${r.duration}</td>
        <td class="py-3 px-4">
          <span class="bg-indigo-50 text-indigo-700 px-2 py-1 rounded text-[11px] font-semibold border border-indigo-100">
            ${r.mood}
          </span>
        </td>
        <td class="py-3 px-4">
          ${r.hasHandwriting ? `
            <button onclick="viewHandwriting('${r.studentName}')" class="px-2.5 py-1 bg-violet-50 text-violet-700 border border-violet-200 hover:bg-violet-100 rounded-lg text-xs font-bold transition flex items-center">
              ✍️ Əlyazmaya Bax
            </button>
          ` : `<span class="text-slate-400 text-xs">Yalnız test</span>`}
        </td>
        <td class="py-3 px-4 text-slate-600 max-w-xs truncate" title="${r.feedback}">${r.feedback}</td>
      </tr>
    `).join('');
  } catch (e) {
    console.error("Nəticələr yüklənmədi:", e);
  }
}

function viewHandwriting(studentName) {
  document.getElementById('handwritingModalTitle').innerText = `${studentName} — Dəftər və Əlyazma Həlli`;
  const container = document.getElementById('handwritingModalContent');
  container.innerHTML = `
    <div class="p-4 bg-slate-50 rounded-2xl border border-slate-200 text-center space-y-3">
      <p class="text-xs text-slate-600">Şagirdin vərəqdə həll edib yüklədiyi qaralama səhifəsi və ya ekrandakı rəqəmsal əlyazması:</p>
      <div class="p-4 bg-white rounded-xl border border-slate-300 font-mono text-left text-sm text-slate-800 leading-relaxed shadow-sm">
        <strong>Sual 35 həll gedişatı:</strong><br>
        1) 32 -> 3 + 2 = 5 (+ 2) = 7<br>
        2) 43 -> 4 + 3 = 7 (+ 4) = 11<br>
        3) 57 -> 5 + 7 = 12<br>
        12 - 4 = 8.<br>
        <strong>Cavab: 8 (Variant D)</strong>
      </div>
      <span class="inline-block text-[11px] text-emerald-700 font-bold bg-emerald-50 px-3 py-1 rounded-full border border-emerald-200">
        ✓ Süni İntellekt əlyazmadan 'D' cavabını oxuyaraq 10/10 bal təyin etdi
      </span>
    </div>
  `;
  document.getElementById('handwritingModal').classList.remove('hidden');
}

function closeHandwritingModal() {
  document.getElementById('handwritingModal').classList.add('hidden');
}

// -------------------------------------------------------------
// 5. ÇAT FUNKSİONALLIĞI (MÜƏLLİM VƏ ŞAGİRDLƏR)
// -------------------------------------------------------------
async function initChatTab() {
  const channelsList = document.getElementById('chatChannelsList');
  channelsList.innerHTML = '';

  // Qrupları çat kanalı kimi əlavə et
  currentGroups.forEach(g => {
    channelsList.innerHTML += `
      <div onclick="selectChatChannel('group', '${g.id}', '${g.name}')" class="p-3 hover:bg-white cursor-pointer transition flex items-center space-x-3">
        <div class="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-xs">
          👥
        </div>
        <div class="flex-1 min-w-0">
          <h5 class="text-xs font-bold text-slate-800 truncate">${g.name}</h5>
          <p class="text-[10px] text-slate-400">Ümumi qrup müzakirəsi</p>
        </div>
      </div>
    `;
  });

  // Şagirdləri fərdi çat kimi əlavə et
  currentStudents.forEach(s => {
    channelsList.innerHTML += `
      <div onclick="selectChatChannel('student', '${s.id}', '${s.name}')" class="p-3 hover:bg-white cursor-pointer transition flex items-center space-x-3">
        <div class="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-xs">
          🧑‍🎓
        </div>
        <div class="flex-1 min-w-0">
          <h5 class="text-xs font-bold text-slate-800 truncate">${s.name}</h5>
          <p class="text-[10px] text-slate-400">Fərdi sual-cavab</p>
        </div>
      </div>
    `;
  });

  if (currentGroups.length > 0) {
    selectChatChannel('group', currentGroups[0].id, currentGroups[0].name);
  }
}

function openChatWithGroup(groupId, groupName) {
  switchTab('tab-chat');
  selectChatChannel('group', groupId, groupName);
}

async function selectChatChannel(type, id, name) {
  currentChatTarget = { type, id, name };
  document.getElementById('currentChatTitle').innerText = name;
  document.getElementById('currentChatSubtitle').innerText = type === 'group' ? 'Qrup Elanları və Çat' : 'Şagirdlə Fərdi Yazışma';
  await loadChatMessages();
}

async function loadChatMessages() {
  const container = document.getElementById('chatMessagesArea');
  try {
    let url = `/api/messages?teacherId=${currentTeacherId}`;
    if (currentChatTarget.type === 'group') {
      url += `&groupId=${currentChatTarget.id}`;
    } else {
      url += `&studentId=${currentChatTarget.id}`;
    }

    const res = await fetch(url);
    const data = await res.json();

    if (data.success && data.messages.length > 0) {
      container.innerHTML = data.messages.map(m => {
        const isMe = m.sender === 'teacher';
        return `
          <div class="flex flex-col ${isMe ? 'items-end' : 'items-start'}">
            <div class="flex items-center space-x-1 mb-0.5">
              <span class="text-[10px] font-bold text-slate-500">${m.senderName}</span>
              <span class="text-[9px] text-slate-400">${new Date(m.createdAt).toLocaleTimeString('az-AZ', { hour: '2-digit', minute: '2-digit' })}</span>
            </div>
            <div class="max-w-md p-3 rounded-2xl text-xs ${isMe ? 'bg-indigo-600 text-white rounded-br-none' : 'bg-slate-100 text-slate-800 rounded-bl-none'} shadow-sm">
              ${m.text}
            </div>
          </div>
        `;
      }).join('');
      container.scrollTop = container.scrollHeight;
    } else {
      container.innerHTML = `<div class="py-20 text-center text-slate-400 text-xs">Bu otaqda hələ mesaj yoxdur. İlk mesajı siz yazın!</div>`;
    }
  } catch (e) {
    console.error("Mesajlar xətası:", e);
  }
}

async function sendChatMessage() {
  const input = document.getElementById('chatInputText');
  const text = input.value.trim();
  if (!text || !currentChatTarget.id) return;

  const currentTeacher = currentTeachers.find(t => t.id === currentTeacherId);
  const teacherName = currentTeacher ? currentTeacher.name : 'Müəllim';

  try {
    const payload = {
      teacherId: currentTeacherId,
      groupId: currentChatTarget.type === 'group' ? currentChatTarget.id : null,
      studentId: currentChatTarget.type === 'student' ? currentChatTarget.id : null,
      sender: 'teacher',
      senderName: teacherName,
      text
    };

    const res = await fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await res.json();
    if (data.success) {
      input.value = '';
      await loadChatMessages();
    }
  } catch (e) {
    alert("Mesaj göndərilmədi: " + e.message);
  }
}

// -------------------------------------------------------------
// 6. VALİDEYNƏ WHATSAPP HESABATI
// -------------------------------------------------------------
async function generateReportPreview() {
  const studentSelect = document.getElementById('reportStudentSelect');
  if (!studentSelect || !studentSelect.value) return;

  const studentId = studentSelect.value;
  try {
    const res = await fetch(`/api/reports/whatsapp?teacherId=${currentTeacherId}&studentId=${studentId}`);
    const data = await res.json();
    if (data.success) {
      document.getElementById('reportPreviewBox').innerText = data.previewText;
      document.getElementById('btnSendWhatsApp').href = data.waUrl;

      const student = currentStudents.find(s => s.id === studentId);
      if (student) {
        document.getElementById('parentLiveLink').value = `${window.location.origin}/parent.html?code=${student.studentCode}`;
      }
    }
  } catch (e) {
    console.error("WhatsApp xətası:", e);
  }
}

function copyParentLink() {
  const input = document.getElementById('parentLiveLink');
  copyToClipboard(input.value);
}

function copyToClipboard(text) {
  navigator.clipboard.writeText(text);
  alert("Link buferə kopyalandı:\n" + text);
}

// -------------------------------------------------------------
// 7. MODALLAR VƏ TƏNZİMLƏMƏLƏR
// -------------------------------------------------------------
function openNewGroupModal() { document.getElementById('newGroupModal').classList.remove('hidden'); }
function closeNewGroupModal() { document.getElementById('newGroupModal').classList.add('hidden'); }

async function saveNewGroup() {
  const name = document.getElementById('modalGroupName').value;
  const time = document.getElementById('modalGroupTime').value;
  const feeType = document.querySelector('input[name="modalGroupFeeType"]:checked').value;
  const feeAmount = document.getElementById('modalGroupFeeAmount').value;

  // Seçilmiş günləri topla
  const checkedDays = Array.from(document.querySelectorAll('input[name="groupDays"]:checked')).map(cb => cb.value);

  if (!name) {
    alert("Qrupun adı mütləqdir!");
    return;
  }

  const res = await fetch('/api/groups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      teacherId: currentTeacherId,
      name,
      days: checkedDays,
      time,
      feeType,
      feeAmount
    })
  });

  const data = await res.json();
  if (data.success) {
    closeNewGroupModal();
    await loadGroups();
  }
}

function openNewStudentModal() { document.getElementById('newStudentModal').classList.remove('hidden'); }
function closeNewStudentModal() { document.getElementById('newStudentModal').classList.add('hidden'); }

async function saveNewStudent() {
  const name = document.getElementById('modalStudentName').value;
  const groupId = document.getElementById('modalStudentGroup').value;
  const parentName = document.getElementById('modalStudentParent').value;
  const parentPhone = document.getElementById('modalStudentPhone').value;
  const targetScore = document.getElementById('modalStudentTarget').value;

  if (!name) {
    alert("Şagirdin adı mütləqdir!");
    return;
  }

  const res = await fetch('/api/students', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      teacherId: currentTeacherId,
      groupId,
      name,
      parentName,
      parentPhone,
      targetScore
    })
  });

  const data = await res.json();
  if (data.success) {
    alert(`Şagird uğurla əlavə edildi!\nGiriş PIN Kodu: ${data.student.pin}`);
    closeNewStudentModal();
    await loadStudents();
  }
}

function openNewTeacherModal() { document.getElementById('newTeacherModal').classList.remove('hidden'); }
function closeNewTeacherModal() { document.getElementById('newTeacherModal').classList.add('hidden'); }

async function saveNewTeacher() {
  const name = document.getElementById('modalTeacherName').value;
  const subject = document.getElementById('modalTeacherSubject').value;
  const email = document.getElementById('modalTeacherEmail').value;
  const phone = document.getElementById('modalTeacherPhone').value;

  if (!name || !subject) {
    alert("Müəllimin adı və fənni mütləqdir!");
    return;
  }

  const res = await fetch('/api/teachers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, subject, email, phone })
  });

  const data = await res.json();
  if (data.success) {
    alert(`🎉 Yeni müəllim "${name}" yaradıldı!\nE-mail: ${data.teacher.email}\nİlkin Şifrəsi: ${data.initialPassword}\nMüəllim daxil olub istədiyi vaxt şifrəsini dəyişə bilər.`);
    closeNewTeacherModal();
    currentTeacherId = data.teacher.id;
    await loadTeachers();
    await loadTeacherData();
  }
}

// Şifrə Dəyişmə
function openChangePasswordModal() { document.getElementById('changePasswordModal').classList.remove('hidden'); }
function closeChangePasswordModal() { document.getElementById('changePasswordModal').classList.add('hidden'); }

async function saveNewPassword() {
  const newPassword = document.getElementById('modalNewPassword').value;
  if (!newPassword || newPassword.length < 3) {
    alert("Şifrə ən azı 3 simvol olmalıdır!");
    return;
  }

  const res = await fetch('/api/teachers/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ teacherId: currentTeacherId, newPassword })
  });

  const data = await res.json();
  if (data.success) {
    alert("Şifrəniz uğurla yeniləndi!");
    closeChangePasswordModal();
  }
}

// Super-Admin & Settings
async function openSettingsModal() {
  const res = await fetch('/api/settings');
  const data = await res.json();
  if (data.success && data.settings) {
    document.getElementById('modalGeminiApiKey').value = data.settings.geminiApiKey || '';
  }

  // Müəllimlər siyahısını doldur
  const list = document.getElementById('adminTeachersList');
  list.innerHTML = currentTeachers.map(t => `
    <div class="flex items-center justify-between p-2 bg-white rounded-lg border border-slate-200 text-xs">
      <div>
        <span class="font-bold text-slate-800">${t.name}</span>
        <span class="text-slate-400 text-[10px] block">${t.email || t.code}</span>
      </div>
      <div class="text-right">
        <span class="font-mono bg-slate-100 text-indigo-700 px-2 py-0.5 rounded text-[11px] font-bold">Şifrə: ${t.password || '123'}</span>
      </div>
    </div>
  `).join('');

  document.getElementById('settingsModal').classList.remove('hidden');
}

function closeSettingsModal() { document.getElementById('settingsModal').classList.add('hidden'); }

async function saveSettings() {
  const geminiApiKey = document.getElementById('modalGeminiApiKey').value.trim();
  const res = await fetch('/api/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ geminiApiKey })
  });

  const data = await res.json();
  if (data.success) {
    alert("Tənzimləmələr uğurla yadda saxlanıldı!");
    closeSettingsModal();
  }
}
