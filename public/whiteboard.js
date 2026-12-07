(function () {
  'use strict';

  const room = new URLSearchParams(window.location.search).get('room') || 'general';
  const role = new URLSearchParams(window.location.search).get('role') || 'teacher';
  const canvas = document.getElementById('wbCanvas');
  const ctx = canvas.getContext('2d');
  const roomLabel = document.getElementById('wbRoomLabel');

  let color = '#1e293b';
  let width = 3;
  let drawing = false;
  let current = [];
  let lastSeq = 0;
  let polling = null;
  let eraserMode = false;

  if (roomLabel) roomLabel.innerText = `Otaq: ${room}`;

  // Şagirddə “Tam təmizlə” görünməsin
  const clearBtn = document.getElementById('wbClearBtn');
  if (clearBtn && role === 'student') {
    clearBtn.classList.add('hidden');
  }

  function updateEraserCursor(e) {
    if (!eraserMode) return;

    const el = document.getElementById('eraserCursor');
    if (!el) return;

    const src = e.touches ? e.touches[0] : e;
    if (!src) return;

    el.style.left = src.clientX + 'px';
    el.style.top = src.clientY + 'px';
    el.classList.remove('hidden');
  }

  function hideEraserCursor() {
    const el = document.getElementById('eraserCursor');
    if (el) el.classList.add('hidden');
  }

  function toggleEraser() {
    eraserMode = !eraserMode;
    const btn = document.getElementById('wbEraserBtn');

    if (eraserMode) {
      color = '#ffffff';
      width = 24;
      canvas.style.cursor = 'none';
      if (btn) btn.className = 'px-3 py-1.5 bg-slate-800 text-white border border-slate-800 rounded-xl text-xs font-bold flex items-center gap-1';
    } else {
      color = '#1e293b';
      width = Number(document.getElementById('wbWidth')?.value) || 3;
      canvas.style.cursor = 'crosshair';
      hideEraserCursor();
      if (btn) btn.className = 'px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold flex items-center gap-1';
    }
  }

  window.toggleEraser = toggleEraser;

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.floor(rect.width * ratio));
    canvas.height = Math.max(1, Math.floor(rect.height * ratio));
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    redrawAll();
  }

  const localStrokes = [];

  function drawStroke(stroke, emit) {
    if (!stroke) return;

    // AI ilə çevrilmiş mətn
    if (stroke.type === 'text' && stroke.text) {
      const fontSize = Number(stroke.size) || 24;
      ctx.fillStyle = stroke.color || '#1e293b';
      ctx.font = `600 ${fontSize}px "Segoe UI", Arial, sans-serif`;
      ctx.textBaseline = 'top';
      ctx.fillText(stroke.text, Number(stroke.x) || 0, Number(stroke.y) || 0);

      if (emit !== false) localStrokes.push(stroke);
      return;
    }

    if (!Array.isArray(stroke.points) || stroke.points.length < 2) return;

    ctx.strokeStyle = stroke.color || '#1e293b';
    ctx.lineWidth = Number(stroke.width) || 3;
    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x, stroke.points[0].y);

    for (let i = 1; i < stroke.points.length; i++) {
      ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
    }
    ctx.stroke();

    if (emit !== false) localStrokes.push(stroke);
  }

  function redrawAll() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    localStrokes.forEach(s => drawStroke(s, false));
  }

  async function pushStroke(stroke) {
    try {
      await fetch(`/api/whiteboard/${encodeURIComponent(room)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ strokes: [stroke] })
      });
    } catch (e) { /* sus */ }
  }

  async function poll() {
    try {
      const res = await fetch(`/api/whiteboard/${encodeURIComponent(room)}?after=${lastSeq}`);
      const data = await res.json();
      if (!data.success) return;

      (data.strokes || []).forEach(s => {
        lastSeq = Math.max(lastSeq, s.seq);
        drawStroke(s);
      });
    } catch (e) { /* sus */ }
  }

  async function snapshotBoard() {
    // Ağ fonla ayrıca şəkil yarat
    const tmp = document.createElement('canvas');
    tmp.width = canvas.width;
    tmp.height = canvas.height;

    const tctx = tmp.getContext('2d');
    tctx.fillStyle = '#ffffff';
    tctx.fillRect(0, 0, tmp.width, tmp.height);
    tctx.drawImage(canvas, 0, 0);

    tmp.toBlob(async (blob) => {
      if (!blob) return;

      const fileName = `lovhe-${room}-${Date.now()}.png`;
      const file = new File([blob], fileName, { type: 'image/png' });

      const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
        || (navigator.maxTouchPoints > 1 && window.innerWidth < 900);

      // Yalnız mobil cihazlarda paylaşma menyusu (qalereyaya saxlamaq üçün)
      if (isMobile && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'Ortaq lövhə' });
          return;
        } catch (e) { /* istifadəçi imtina etdi */ }
      }

      // Kompüter: avtomatik yükləmə
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
    }, 'image/png');
  }

  async function digitizeBoard(input) {
    const file = input && input.files ? input.files[0] : null;
    if (!file) return;

    alert('Şəkil AI ilə oxunur, bir az gözləyin...');

    const fd = new FormData();
    fd.append('boardImage', file);

    try {
      const res = await fetch('/api/whiteboard/digitize', { method: 'POST', body: fd });
      const data = await res.json();

      if (!data.success || !Array.isArray(data.lines) || data.lines.length === 0) {
        alert('Yazı tanınmadı. Daha aydın şəkil çəkin.');
        return;
      }

      const rect = canvas.getBoundingClientRect();

      data.lines.forEach(line => {
        const obj = {
          type: 'text',
          text: line.text,
          x: line.x * rect.width,
          y: line.y * rect.height,
          size: Math.max(14, line.size * rect.height),
          color: '#1e293b'
        };

        drawStroke(obj, true);
        pushStroke(obj);
      });
    } catch (e) {
      alert('Xəta: ' + e.message);
    } finally {
      input.value = '';
    }
  }

  async function redrawBoard(input) {
    const file = input && input.files ? input.files[0] : null;
    if (!file) return;

    alert('AI rəsmi yenidən çəkir, bir az gözləyin...');

    const fd = new FormData();
    fd.append('boardImage', file);

    try {
      const res = await fetch('/api/whiteboard/redraw', { method: 'POST', body: fd });
      const data = await res.json();

      if (!data.success || !Array.isArray(data.paths) || data.paths.length === 0) {
        alert('AI rəsm çəkə bilmədi. Daha aydın şəkil yoxlayın.');
        return;
      }

      const rect = canvas.getBoundingClientRect();

      data.paths.forEach(path => {
        const stroke = {
          color: '#1e293b',
          width: path.width || 3,
          points: path.points.map(pt => ({ x: pt.x * rect.width, y: pt.y * rect.height }))
        };

        if (stroke.points.length < 2) return;

        drawStroke(stroke, true);
        pushStroke(stroke);
      });
    } catch (e) {
      alert('Xəta: ' + e.message);
    } finally {
      input.value = '';
    }
  }

  window.redrawBoard = redrawBoard;
  window.digitizeBoard = digitizeBoard;
  window.snapshotBoard = snapshotBoard;

  async function clearBoard() {
    if (!confirm('Lövhəni hamı üçün təmizləmək istəyirsiniz?')) return;

    try {
      await fetch(`/api/whiteboard/${encodeURIComponent(room)}/clear`, { method: 'POST' });
    } catch (e) { /* sus */ }

    localStrokes.length = 0;
    lastSeq = 0;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  function pointFromEvent(e) {
    const rect = canvas.getBoundingClientRect();
    const src = e.touches ? e.touches[0] : e;
    return { x: src.clientX - rect.left, y: src.clientY - rect.top };
  }

  function start(e) {
    e.preventDefault();
    drawing = true;
    current = [pointFromEvent(e)];
  }

  function move(e) {
    if (!drawing) return;
    e.preventDefault();

    const p = pointFromEvent(e);
    current.push(p);

    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    const prev = current[current.length - 2];
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }

  function end(e) {
    if (!drawing) return;
    drawing = false;

    if (current.length >= 2) {
      const stroke = { color, width, points: current.slice() };
      localStrokes.push(stroke);
      pushStroke(stroke);
    }

    current = [];
  }

  document.querySelectorAll('#wbColors button').forEach(btn => {
    btn.addEventListener('click', () => {
      eraserMode = false;
      color = btn.getAttribute('data-color');
      width = Number(document.getElementById('wbWidth')?.value) || 3;

      const eraserBtn = document.getElementById('wbEraserBtn');
      if (eraserBtn) eraserBtn.className = 'px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold flex items-center gap-1';

      document.querySelectorAll('#wbColors button').forEach(b => b.classList.remove('ring-2', 'ring-indigo-500'));
      btn.classList.add('ring-2', 'ring-indigo-500');
    });
  });

  const widthInput = document.getElementById('wbWidth');
  if (widthInput) {
    widthInput.addEventListener('input', () => { width = Number(widthInput.value) || 3; });
  }

  canvas.addEventListener('mousedown', start);
  canvas.addEventListener('mousemove', move);
  canvas.addEventListener('mousemove', updateEraserCursor);
  canvas.addEventListener('mouseleave', hideEraserCursor);
  window.addEventListener('mouseup', end);

  canvas.addEventListener('touchstart', start, { passive: false });
  canvas.addEventListener('touchmove', move, { passive: false });
  canvas.addEventListener('touchmove', updateEraserCursor, { passive: false });
  window.addEventListener('touchend', end);

  window.addEventListener('resize', resize);

  window.clearBoard = clearBoard;

  resize();
  poll();
  polling = setInterval(poll, 1200);
  window.addEventListener('pagehide', () => { if (polling) clearInterval(polling); });
})();
