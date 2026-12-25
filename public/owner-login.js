// Loqoya ardıcıl 5 dəfə basanda sahibin giriş pəncərəsi açılır.
// Admin səhifəsinin ünvanı burada yazılmır: server onu yalnız düzgün paroldan sonra verir.
(function () {
  let taps = [];
  let box = null;

  function open() {
    if (!box) {
      box = document.createElement('dialog');
      box.setAttribute('aria-label', 'Giriş');
      box.style.cssText = 'border:0;border-radius:16px;padding:24px;width:min(340px,calc(100vw - 32px));margin:auto;box-shadow:0 20px 60px rgba(15,23,42,.35)';
      const input = 'display:block;width:100%;min-height:44px;margin:4px 0 14px;padding:0 12px;border:1px solid #cbd5e1;border-radius:10px;font-size:16px;color:#0f172a;background:#fff';
      const btn = 'min-height:44px;padding:0 18px;border-radius:10px;font-weight:700;font-size:14px;';
      box.innerHTML = `<form><h2 style="font-size:18px;font-weight:800;margin-bottom:14px;color:#0f172a">Giriş</h2>
        <label style="font-size:13px;font-weight:600;color:#334155">İstifadəçi adı<input name="u" type="text" required style="${input}"></label>
        <label style="font-size:13px;font-weight:600;color:#334155">Parol<input name="p" type="password" required style="${input}"></label>
        <p role="alert" style="font-size:13px;color:#b42318;min-height:20px"></p>
        <div style="display:flex;justify-content:flex-end;gap:8px"><button type="button" style="${btn}background:#f1f5f9;color:#334155">Bağla</button><button type="submit" style="${btn}background:#4338ca;color:#fff">Daxil ol</button></div></form>`;
      document.body.appendChild(box);
      box.querySelector('button[type=button]').onclick = () => box.close();
      box.querySelector('form').onsubmit = login;
    }
    box.querySelector('form').reset();
    box.querySelector('[role=alert]').textContent = '';
    box.showModal();
  }

  async function login(e) {
    e.preventDefault();
    const form = e.target;
    const note = box.querySelector('[role=alert]');
    note.textContent = '';
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: form.u.value.trim(), password: form.p.value.trim() })
      });
      const data = await res.json();
      if (!data.success) { note.textContent = res.status === 429 ? 'Çox cəhd etdiniz. Bir dəqiqə gözləyin.' : 'Ad və ya parol yanlışdır.'; return; }
      sessionStorage.setItem('repetitor_admin_auth', 'true');
      localStorage.setItem('auth_token', data.token);
      localStorage.setItem('admin_token', data.token);
      location.href = data.adminPath;
    } catch (err) {
      note.textContent = 'Bağlantı alınmadı. Yenidən yoxlayın.';
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const logo = document.querySelector('header a[href="/"]');
    if (!logo) return;
    logo.addEventListener('click', e => {
      if (location.pathname !== '/' && location.pathname !== '/index.html') return;
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      taps = taps.filter(t => Date.now() - t < 3000).concat(Date.now());
      if (taps.length >= 5) { taps = []; open(); }
    });
  });
})();
