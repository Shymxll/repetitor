(function () {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const ref = params.get('ref') || '';
  const refInfo = document.getElementById('refInfo');

  async function checkRef() {
    if (!ref) {
      if (refInfo) refInfo.innerText = 'Referal kodu yoxdur — birbaşa qeydiyyat.';
      return;
    }

    try {
      const res = await fetch(`/api/referral/${encodeURIComponent(ref)}`);
      const data = await res.json();

      if (data.success && data.valid) {
        refInfo.innerText = `Sizi dəvət edən: ${data.teacherName} (${data.teacherSubject})`;
        refInfo.className = 'text-[11px] text-emerald-700 font-bold';
      } else {
        refInfo.innerText = 'Referal kod etibarsızdır — yenə də qeydiyyatdan keçə bilərsiniz.';
        refInfo.className = 'text-[11px] text-amber-700';
      }
    } catch (e) {
      refInfo.innerText = 'Referal yoxlanılmadı.';
    }
  }

  async function submitTeacherRegistration() {
    const errorEl = document.getElementById('regError');
    if (errorEl) errorEl.innerText = '';

    const payload = {
      name: document.getElementById('regName').value.trim(),
      subject: document.getElementById('regSubject').value.trim(),
      phone: document.getElementById('regPhone').value.trim(),
      username: document.getElementById('regUsername').value.trim(),
      password: document.getElementById('regPassword').value,
      ref
    };

    if (!payload.name || !payload.subject || !payload.username || !payload.password) {
      if (errorEl) errorEl.innerText = 'Bütün vacib xanaları doldurun.';
      return;
    }

    try {
      const res = await fetch('/api/teachers/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (!data.success) {
        if (errorEl) errorEl.innerText = data.message || 'Qeydiyyat alınmadı.';
        return;
      }

      alert(`Hesabınız yaradıldı!\nNikneym: ${data.teacher.username}\nŞifrə: ${payload.password}\n\nİndi daxil ola bilərsiniz.`);
      window.location.href = '/teacher.html';
    } catch (e) {
      if (errorEl) errorEl.innerText = 'Xəta: ' + e.message;
    }
  }

  window.submitTeacherRegistration = submitTeacherRegistration;
  checkRef();
})();
