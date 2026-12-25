// Fiqurların kodla çəkilməsi. AI yalnız "hansı üzdə hansı işarə var" deyir, xətləri bu fayl çəkir.
// visual: { type:'cubes', rows:[[ {label, cube:{top,left,right}} | {label, net:[{r,c,m,rot}]} | {text} ]] }
// Üz: { m:['x','dot',...], rot:0|90|180|270 }, koordinatlar 0-100.
(function () {
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const num = v => Math.max(-20, Math.min(120, Number(v) || 0));
  const line = (a, b, c, d) => `<line x1="${num(a)}" y1="${num(b)}" x2="${num(c)}" y2="${num(d)}"/>`;
  const poly = p => `<polygon points="${p.map(num).join(' ')}" fill="#111"/>`;
  const star = fill => {
    const pts = Array.from({ length: 10 }, (_, i) => {
      const r = i % 2 ? 11 : 27, a = -Math.PI / 2 + i * Math.PI / 5;
      return `${(50 + r * Math.cos(a)).toFixed(1)},${(52 + r * Math.sin(a)).toFixed(1)}`;
    });
    return `<polygon points="${pts.join(' ')}" fill="${fill}"/>`;
  };
  const corner = (x, y) => `<circle cx="${x}" cy="${y}" r="6" fill="#111" stroke="none"/>`;
  const MARKS = {
    blank: '', fill: poly([0, 0, 100, 0, 100, 100, 0, 100]),
    x: line(0, 0, 100, 100) + line(100, 0, 0, 100),
    hourglass: line(0, 0, 100, 100) + line(100, 0, 0, 100) + poly([0, 0, 100, 0, 50, 50]) + poly([0, 100, 100, 100, 50, 50]),
    plus: line(50, 0, 50, 100) + line(0, 50, 100, 50), h: line(0, 50, 100, 50), v: line(50, 0, 50, 100),
    t: line(0, 50, 100, 50) + line(50, 50, 50, 100), slash: line(0, 100, 100, 0),
    halffill: poly([0, 0, 100, 0, 0, 100]),
    box: '<rect x="31" y="31" width="38" height="38" fill="none"/>', boxfill: '<rect x="31" y="31" width="38" height="38" fill="#111"/>',
    circle: '<circle cx="50" cy="50" r="21" fill="none"/>', dot: '<circle cx="50" cy="50" r="17" fill="#111"/>',
    star: star('none'), starfill: star('#111'),
    tl: corner(14, 14), tr: corner(86, 14), bl: corner(14, 86), br: corner(86, 86)
  };

  function marks(face) {
    const list = Array.isArray(face && face.m) ? face.m.slice(0, 14) : [];
    const inner = list.map(m => {
      const s = String(m);
      if (Object.prototype.hasOwnProperty.call(MARKS, s)) return MARKS[s];
      if (s.startsWith('T:')) return `<text x="50" y="53" text-anchor="middle" dominant-baseline="central" font-size="62" font-family="Arial,sans-serif" fill="#111" stroke="none">${esc(s.slice(2, 5))}</text>`;
      const p = s.slice(2).split(',').map(num);
      if (s.startsWith('L:') && p.length === 4) return line(...p);
      if (s.startsWith('P:') && p.length >= 6 && p.length % 2 === 0) return poly(p);
      return '';
    }).join('');
    const rot = [90, 180, 270].includes(Number(face && face.rot)) ? Number(face.rot) : 0;
    return `<g transform="rotate(${rot} 50 50)">${inner}</g>`;
  }
  const square = face => '<rect width="100" height="100" fill="#fff"/>' + marks(face) + '<rect width="100" height="100" fill="none"/>';

  const CELL = 34;
  function drawItem(it) {
    if (!it || typeof it !== 'object') return null;
    if (it.text != null) { const t = String(it.text).slice(0, 12); return { w: 12 + t.length * 13, h: 40, body: `<text x="${(12 + t.length * 13) / 2}" y="26" text-anchor="middle" font-size="22" font-family="Arial,sans-serif" fill="#111" stroke="none">${esc(t)}</text>` }; }
    const pad = it.label ? 24 : 4;
    const label = it.label ? `<text x="0" y="14" font-size="14" font-weight="700" font-family="Arial,sans-serif" fill="#111" stroke="none">${esc(String(it.label).slice(0, 4))}</text>` : '';
    if (it.cube && typeof it.cube === 'object') {
      const k = .74, f = (face, a, b, c, d, e, g) => `<g transform="matrix(${[a, b, c, d, e, g].map(n => +(n * k).toFixed(4)).join(' ')})">${square(face)}</g>`;
      return { w: pad + 76, h: 82, body: label + `<g transform="translate(${pad} 2)">${f(it.cube.top, .5, .25, -.5, .25, 50, 0)}${f(it.cube.left, .5, .25, 0, .55, 0, 25)}${f(it.cube.right, .5, -.25, 0, .55, 50, 50)}</g>` };
    }
    const cells = (Array.isArray(it.net) ? it.net : []).slice(0, 12).map(c => ({ ...c, r: Math.trunc(Number(c && c.r)), c: Math.trunc(Number(c && c.c)) })).filter(c => Math.abs(c.r) < 12 && Math.abs(c.c) < 12);
    if (!cells.length) return null;
    const r0 = Math.min(...cells.map(c => c.r)), c0 = Math.min(...cells.map(c => c.c));
    const rows = Math.max(...cells.map(c => c.r)) - r0 + 1, cols = Math.max(...cells.map(c => c.c)) - c0 + 1;
    return { w: pad + cols * CELL + 2, h: rows * CELL + 4, body: label + cells.map(c => `<g transform="translate(${pad + (c.c - c0) * CELL} ${2 + (c.r - r0) * CELL}) scale(${CELL / 100})">${square(c)}</g>`).join('') };
  }

  function drawCubes(visual) {
    const rows = (Array.isArray(visual.rows) ? visual.rows : []).slice(0, 8).map(r => (Array.isArray(r) ? r : [r]).slice(0, 8).map(drawItem).filter(Boolean)).filter(r => r.length);
    if (!rows.length) return '';
    let y = 0, width = 0, out = '';
    rows.forEach(row => {
      let x = 0;
      const h = Math.max(...row.map(i => i.h));
      row.forEach(i => { out += `<g transform="translate(${x} ${y})">${i.body}</g>`; x += i.w + 26; });
      width = Math.max(width, x - 26);
      y += h + 22;
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 ${width + 8} ${y - 14}" style="width:100%;max-width:${Math.round(width * 1.25)}px;height:auto" role="img" aria-label="Sualın fiquru"><g fill="none" stroke="#111" stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke">${out.replace(/<(line|rect|polygon|circle) /g, '<$1 vector-effect="non-scaling-stroke" ')}</g></svg>`;
  }

  // Kub açılışında 6 üz olmalıdır, xanalar üst-üstə düşməməlidir
  function figureProblems(visual) {
    if (!visual || visual.type !== 'cubes') return '';
    const bad = [];
    (visual.rows || []).flat().forEach(it => {
      if (!it || !Array.isArray(it.net)) return;
      const n = new Set(it.net.map(c => `${c.r},${c.c}`)).size;
      if (n !== 6 || it.net.length !== 6) bad.push(`${it.label || 'açılış'} ${n} üz`);
    });
    return bad.join(', ');
  }

  // Sərbəst SVG yalnız çəkiliş elementləri ilə keçir
  const TAGS = new Set(['svg', 'g', 'line', 'polyline', 'polygon', 'rect', 'circle', 'ellipse', 'path', 'text', 'tspan']);
  const ATTRS = new Set(['viewbox', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'd', 'points', 'width', 'height', 'transform', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'font-size', 'font-weight', 'font-style', 'font-family', 'text-anchor', 'dominant-baseline', 'dx', 'dy', 'opacity', 'fill-opacity', 'xmlns']);
  function cleanSvg(code) {
    const doc = new DOMParser().parseFromString(String(code || ''), 'image/svg+xml');
    const root = doc.documentElement;
    if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) return '';
    [root, ...root.querySelectorAll('*')].forEach(el => {
      if (!TAGS.has(el.nodeName.toLowerCase())) return el.remove();
      Array.from(el.attributes).forEach(a => { if (!ATTRS.has(a.name.toLowerCase()) || /url\(|script:/i.test(a.value)) el.removeAttribute(a.name); });
    });
    if (root.getAttribute('viewBox')) { root.removeAttribute('width'); root.removeAttribute('height'); }
    return new XMLSerializer().serializeToString(root);
  }

  // Kitab şəklini ağardır: kölgə, arxa loqo və kağız rəngi gedir, qara xətlər qalır
  function cleanCrop(file, bbox) {
    return new Promise(resolve => {
      const img = new Image();
      img.onerror = () => resolve(null);
      img.onload = () => {
        try {
          const [ya, xa, yb, xb] = bbox.map(Number), padX = 12, padY = 18, lim = v => Math.max(0, Math.min(1000, v)) / 1000;
          if (![ya, xa, yb, xb].every(Number.isFinite) || yb <= ya || xb <= xa) return resolve(null);
          const X = lim(xa - padX) * img.naturalWidth, Y = lim(ya - padY) * img.naturalHeight;
          const w0 = lim(xb + padX) * img.naturalWidth - X, h0 = lim(yb + padY) * img.naturalHeight - Y;
          const k = Math.min(3, 1000 / Math.max(w0, h0)), w = Math.max(8, Math.round(w0 * k)), h = Math.max(8, Math.round(h0 * k));
          const cv = Object.assign(document.createElement('canvas'), { width: w, height: h }), cx = cv.getContext('2d', { willReadFrequently: true });
          cx.imageSmoothingQuality = 'high';
          cx.drawImage(img, X, Y, w0, h0, 0, 0, w, h);
          const px = cx.getImageData(0, 0, w, h), d = px.data, gray = new Float32Array(w * h);
          for (let i = 0; i < gray.length; i++) gray[i] = .3 * d[i * 4] + .59 * d[i * 4 + 1] + .11 * d[i * 4 + 2];
          // yerli kağız parlaqlığı: xananın ən açıq tonu, sonra qonşularla genişlənir
          const s = Math.max(6, Math.round(Math.max(w, h) / 50)), gw = Math.ceil(w / s), gh = Math.ceil(h / s);
          let bg = new Float32Array(gw * gh);
          for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const j = Math.floor(y / s) * gw + Math.floor(x / s); if (gray[y * w + x] > bg[j]) bg[j] = gray[y * w + x]; }
          const pass = (src, n, fn) => { const o = new Float32Array(src.length); for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const v = []; for (let b = -n; b <= n; b++) for (let a = -n; a <= n; a++) if (y + b >= 0 && y + b < gh && x + a >= 0 && x + a < gw) v.push(src[(y + b) * gw + x + a]); o[y * gw + x] = fn(v); } return o; };
          bg = pass(pass(bg, 3, v => Math.max(...v)), 3, v => v.reduce((a, b) => a + b, 0) / v.length);
          let x1 = w, y1 = h, x2 = 0, y2 = 0;
          for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            const gx = Math.min(gw - 1, Math.max(0, x / s - .5)), gy = Math.min(gh - 1, Math.max(0, y / s - .5)), ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy;
            const at = (a, b) => bg[Math.min(gh - 1, b) * gw + Math.min(gw - 1, a)];
            const base = (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy;
            const v = Math.max(0, Math.min(1, (gray[y * w + x] / Math.max(1, base) - .42) / .28)) * 255, i = (y * w + x) * 4;
            d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
            if (v < 90) { if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y; }
          }
          cx.putImageData(px, 0, 0);
          if (x2 <= x1 || y2 <= y1) return resolve(cv.toDataURL('image/png'));
          const m = 10, cw = Math.min(w, x2 + m) - Math.max(0, x1 - m), ch = Math.min(h, y2 + m) - Math.max(0, y1 - m);
          const out = Object.assign(document.createElement('canvas'), { width: cw, height: ch });
          out.getContext('2d').drawImage(cv, -Math.max(0, x1 - m), -Math.max(0, y1 - m));
          resolve(out.toDataURL('image/webp', .9));
        } catch (e) { resolve(null); }
      };
      img.src = file;
    });
  }

  window.FigureDraw = { cubes: drawCubes, problems: figureProblems, cleanSvg, cleanCrop, esc };
})();
