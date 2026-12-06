(function () {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const groupId = params.get('g');
  const studentId = params.get('s');
  const statusEl = document.getElementById('joinStatus');
  const leaveBtn = document.getElementById('leaveBtn');

  let heartbeatTimer = null;
  let joined = false;

  function setStatus(text, cls) {
    if (!statusEl) return;
    statusEl.innerText = text;
    statusEl.className = 'text-xs ' + (cls || 'text-slate-500');
  }

  async function join() {
    if (!groupId || !studentId) {
      setStatus('Link yanlışdır — qrup və şagird parametrləri yoxdur.', 'text-rose-600');
      return;
    }

    try {
      const res = await fetch('/api/attendance/online/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groupId, studentId })
      });
      const data = await res.json();

      if (!data.success) {
        setStatus(data.message || 'Qoşulmaq alınmadı.', 'text-rose-600');
        return;
      }

      joined = true;
      setStatus('✅ Dərsdəsiniz — iştirakınız qeyd olundu.', 'text-emerald-700 font-bold');
      if (leaveBtn) leaveBtn.classList.remove('hidden');

      heartbeatTimer = setInterval(sendHeartbeat, 60000);
    } catch (e) {
      setStatus('Şəbəkə xətası: ' + e.message, 'text-rose-600');
    }
  }

  async function sendHeartbeat() {
    if (!joined || !groupId || !studentId) return;

    try {
      await fetch('/api/attendance/online/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groupId, studentId })
      });
    } catch (e) { /* sus */ }
  }

  async function leaveLesson() {
    if (!groupId || !studentId) return;

    try {
      await fetch('/api/attendance/online/leave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groupId, studentId })
      });
    } catch (e) { /* sus */ }

    joined = false;
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = null;
    if (leaveBtn) leaveBtn.classList.add('hidden');
    setStatus('🚪 Dərsdən çıxış qeyd olundu.', 'text-slate-600');
  }

  window.leaveLesson = leaveLesson;

  window.addEventListener('pagehide', () => {
    if (!joined) return;

    try {
      const payload = JSON.stringify({ groupId, studentId });
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/attendance/online/leave', new Blob([payload], { type: 'application/json' }));
      } else {
        fetch('/api/attendance/online/leave', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true
        });
      }
    } catch (e) { /* sus */ }
  });

  join();
})();
