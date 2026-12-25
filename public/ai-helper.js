(function () {
  if (document.getElementById('aiHelperBtn')) return;

  const path = location.pathname;
  const role = path.includes('student') ? 'student' : path.includes('parent') ? 'parent' : 'teacher';

  const btn = document.createElement('button');
  btn.id = 'aiHelperBtn';
  btn.innerHTML = '🤖<span class="hidden lg:inline"> Köməkçi</span>';
  btn.setAttribute('aria-label', 'Köməkçi');
  btn.className = 'fixed bottom-4 right-4 z-[9998] px-4 py-3 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-2xl';
  document.body.appendChild(btn);

  const panel = document.createElement('div');
  panel.id = 'aiHelperPanel';
  panel.className = 'hidden fixed bottom-20 right-4 z-[9998] w-[330px] max-w-[calc(100vw-24px)] bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden';
  panel.innerHTML = `
    <div class="p-3 bg-indigo-600 text-white flex items-center justify-between">
      <div>
        <div class="text-sm font-extrabold">🤖 AI Köməkçi</div>
        <div class="text-[10px] text-indigo-100">Saytdan istifadə üzrə sual ver</div>
      </div>
      <button id="aiHelperClose" class="px-2 py-1 rounded-lg bg-white/20 text-white text-xs font-bold">Bağla</button>
    </div>
    <div id="aiHelperMessages" class="p-3 space-y-2 text-xs max-h-72 overflow-y-auto bg-slate-50">
      <div class="p-2 rounded-xl bg-white border border-slate-200 text-slate-700">Salam! RepetitorAI ilə bağlı nəyi bilmək istəyirsiniz?</div>
    </div>
    <div class="p-2 border-t border-slate-100 space-y-2">
      <div class="flex flex-wrap gap-1">
        <button class="ai-helper-chip px-2 py-1 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold" data-q="Tapşırıq necə yaradılır?">Tapşırıq</button>
        <button class="ai-helper-chip px-2 py-1 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold" data-q="Kitab və PDF necə yüklənir?">Kitab/PDF</button>
        <button class="ai-helper-chip px-2 py-1 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold" data-q="Ödəniş və balans necə işləyir?">Ödəniş</button>
      </div>
      <div class="flex gap-1">
        <input id="aiHelperInput" placeholder="Sualınızı yazın..." class="flex-1 px-2.5 py-2 rounded-xl border border-slate-200 text-xs">
        <button id="aiHelperSend" class="px-3 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold">➤</button>
      </div>
    </div>`;
  document.body.appendChild(panel);

  const messages = panel.querySelector('#aiHelperMessages');
  const input = panel.querySelector('#aiHelperInput');

  function add(text, mine) {
    const div = document.createElement('div');
    div.className = mine
      ? 'p-2 rounded-xl bg-indigo-600 text-white ml-8'
      : 'p-2 rounded-xl bg-white border border-slate-200 text-slate-700 mr-8';
    div.textContent = text;
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
  }

  async function ask(question) {
    if (!question || !question.trim()) return;
    add(question, true);
    input.value = '';

    const thinking = document.createElement('div');
    thinking.className = 'p-2 rounded-xl bg-white border border-slate-200 text-slate-400 mr-8';
    thinking.textContent = '⏳ Cavab hazırlanır...';
    messages.appendChild(thinking);
    messages.scrollTop = messages.scrollHeight;

    try {
      const res = await fetch('/api/help', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question,
          role,
          teacherId: window.__activeTeacherId || null,
          studentId: window.__studentId || null,
          code: window.__parentCode || null
        })
      });
      const data = await res.json();
      thinking.remove();
      add(data.answer || 'Cavab alınmadı.', false);
    } catch (e) {
      thinking.remove();
      add('Xəta: ' + e.message, false);
    }
  }

  btn.onclick = () => panel.classList.toggle('hidden');
  panel.querySelector('#aiHelperClose').onclick = () => panel.classList.add('hidden');
  panel.querySelector('#aiHelperSend').onclick = () => ask(input.value);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') ask(input.value); });
  panel.querySelectorAll('.ai-helper-chip').forEach(chip => {
    chip.onclick = () => ask(chip.dataset.q);
  });
})();
