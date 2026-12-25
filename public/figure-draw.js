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

  // Sürüşən pəncərədə ən böyük (sign 1) və ya ən kiçik (sign -1) qiymət, üfüqi və şaquli
  function windowMax(src, w, h, r, sign) {
    const pass = (from, n, m, step, jump) => {
      const out = new Float32Array(from.length), q = new Int32Array(n);
      for (let k = 0; k < m; k++) {
        const o = k * jump;
        let head = 0, tail = 0;
        for (let i = 0; i < n + r; i++) {
          if (i < n) { const v = sign * from[o + i * step]; while (tail > head && sign * from[o + q[tail - 1] * step] <= v) tail--; q[tail++] = i; }
          const c = i - r;
          if (c >= 0) { while (q[head] < c - r) head++; out[o + c * step] = from[o + q[head] * step]; }
        }
      }
      return out;
    };
    return pass(pass(src, w, h, 1, w), h, w, w, 1);
  }

  // Kitab şəklindən yalnız mürəkkəbi götürür. Nazik xətt ətrafındakı kağızla müqayisə olunur, ona görə
  // solğun xətt də tünd çıxır, kölgə və arxa loqo isə (geniş, hamar sahələr) getmir.
  function boxBlur(src, w, h, r) {
    const pass = (from, n, m, step, jump) => {
      const out = new Float32Array(from.length);
      for (let k = 0; k < m; k++) {
        const o = k * jump;
        let sum = 0, cnt = 0;
        for (let i = 0; i < n + r; i++) {
          if (i < n) { sum += from[o + i * step]; cnt++; }
          if (i - 2 * r - 1 >= 0) { sum -= from[o + (i - 2 * r - 1) * step]; cnt--; }
          if (i - r >= 0) out[o + (i - r) * step] = sum / cnt;
        }
      }
      return out;
    };
    return pass(pass(src, w, h, 1, w), h, w, w, 1);
  }

  function extractInk(raw, w, h, line) {
    const gray = boxBlur(raw, w, h, Math.max(1, Math.round(line / 7)));
    const closed = windowMax(windowMax(gray, w, h, line, 1), w, h, line, -1); // nazik xətlər silinmiş kağız
    // Dolu sahə (qara üz, kiçik kvadrat): bir üzdən geniş olan kölgə bura düşmür
    const face = line * 9, around = windowMax(windowMax(gray, w, h, face, 1), w, h, face, -1);
    const even = boxBlur(raw, w, h, Math.max(1, Math.round(line * .5)));
    let solid = new Float32Array(w * h);
    for (let i = 0; i < solid.length; i++) solid[i] = Math.min(1, Math.max(0, ((around[i] - even[i]) / Math.max(30, around[i]) - .3) / .1));
    const gap = Math.max(1, Math.round(line * .2)), core = Math.max(1, Math.round(line * .55));
    solid = windowMax(windowMax(solid, w, h, gap, 1), w, h, gap, -1); // çap dənələrinin arası dolur
    solid = windowMax(windowMax(solid, w, h, core, -1), w, h, core, 1); // xətlər çıxır, yalnız dolu sahə qalır
    const thin = new Float32Array(w * h), ink = new Float32Array(w * h);
    for (let i = 0; i < ink.length; i++) thin[i] = (closed[i] - gray[i]) / Math.max(30, closed[i]);
    const grain = boxBlur(thin, w, h, line * 4); // dənəli yerdə (kölgə) hədd qalxır
    for (let i = 0; i < ink.length; i++) {
      const from = .075 + Math.max(0, grain[i] - .025) * 1.1;
      ink[i] = Math.max(Math.min(1, Math.max(0, (thin[i] - from) / .15)), solid[i]);
    }
    return ink;
  }

  // Bir-birinə bağlı mürəkkəb parçaları
  function pieces(ink, w, h) {
    const id = new Int32Array(w * h), list = [null], stack = [];
    for (let s0 = 0; s0 < ink.length; s0++) {
      if (id[s0] || ink[s0] < .3) continue;
      const p = { x1: w, y1: h, x2: 0, y2: 0, n: 0, sum: 0 }, k = list.length;
      list.push(p); stack.push(s0); id[s0] = k;
      while (stack.length) {
        const i = stack.pop(), x = i % w, y = (i - x) / w;
        p.n++; p.sum += ink[i];
        if (x < p.x1) p.x1 = x; if (x > p.x2) p.x2 = x; if (y < p.y1) p.y1 = y; if (y > p.y2) p.y2 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy, j = ny * w + nx;
          if (nx >= 0 && nx < w && ny >= 0 && ny < h && !id[j] && ink[j] >= .3) { id[j] = k; stack.push(j); }
        }
      }
    }
    return { id, list };
  }

  function cleanCrop(file, bbox, others) {
    return new Promise(resolve => {
      const img = new Image();
      img.onerror = () => resolve(null);
      img.onload = () => {
        try {
          const [ya, xa, yb, xb] = (bbox || []).map(Number), lim = v => Math.max(0, Math.min(1000, v)) / 1000;
          if (![ya, xa, yb, xb].every(Number.isFinite) || yb <= ya || xb <= xa) return resolve(null);
          const W = img.naturalWidth, H = img.naturalHeight, more = 100; // kəsim dəqiq olmaya bilər, ətrafa da baxılır
          const X = lim(xa - more) * W, Y = lim(ya - more) * H, w0 = lim(xb + more) * W - X, h0 = lim(yb + more) * H - Y;
          const k = Math.min(3, 1500 / Math.max(w0, h0)), w = Math.max(8, Math.round(w0 * k)), h = Math.max(8, Math.round(h0 * k));
          const cv = Object.assign(document.createElement('canvas'), { width: w, height: h }), cx = cv.getContext('2d', { willReadFrequently: true });
          cx.imageSmoothingQuality = 'high';
          cx.drawImage(img, X, Y, w0, h0, 0, 0, w, h);
          const px = cx.getImageData(0, 0, w, h), d = px.data, gray = new Float32Array(w * h);
          for (let i = 0; i < gray.length; i++) gray[i] = .3 * d[i * 4] + .59 * d[i * 4 + 1] + .11 * d[i * 4 + 2];
          const line = Math.max(3, Math.round(k * W / 960 * 3.2));
          const ink = extractInk(gray, w, h, line), { id, list } = pieces(ink, w, h);
          // AI-nin göstərdiyi sahə; ona toxunan parça bütöv götürülür, qonşu suallar yox
          const box = { x1: xa / 1000 * W, y1: ya / 1000 * H, x2: xb / 1000 * W, y2: yb / 1000 * H };
          const B = { x1: (box.x1 - X) / w0 * w, x2: (box.x2 - X) / w0 * w, y1: (box.y1 - Y) / h0 * h, y2: (box.y2 - Y) / h0 * h };
          const toBox = b => ({ x1: (b[1] / 1000 * W - X) / w0 * w, x2: (b[3] / 1000 * W - X) / w0 * w, y1: (b[0] / 1000 * H - Y) / h0 * h, y2: (b[2] / 1000 * H - Y) / h0 * h });
          const rest = (others || []).filter(b => Array.isArray(b) && b.length === 4).map(b => toBox(b.map(Number)));
          const gap = (b, x, y) => Math.hypot(Math.max(b.x1 - x, 0, x - b.x2), Math.max(b.y1 - y, 0, y - b.y2));
          const reach = 85 / 1000 * W / w0 * w, minSide = line * .6;
          let x1 = w, y1 = h, x2 = 0, y2 = 0;
          const first = list.map(p => {
            if (!p || Math.max(p.x2 - p.x1, p.y2 - p.y1) < minSide || p.sum / p.n < .45) return false;
            const cxp = (p.x1 + p.x2) / 2, cyp = (p.y1 + p.y2) / 2;
            // AI-nin göstərdiyi yer bir az sürüşə bilər: parça ən yaxın fiqura verilir, qonşu sualın parçası götürülmür
            const mine = gap(B, cxp, cyp);
            if (mine > reach || rest.some(o => gap(o, cxp, cyp) < mine)) return false;
            if (p.x2 - p.x1 > (B.x2 - B.x1) * 1.7 || p.y2 - p.y1 > (B.y2 - B.y1) * 1.7) return false; // səhifə xətti, kölgə
            if (p.x1 < 2 || p.y1 < 2 || p.x2 > w - 3 || p.y2 > h - 3) return false; // baxılan sahədən kənara çıxan səhifə xətti
            if (mine > 0 && Math.min(p.x2 - p.x1, p.y2 - p.y1) * 3 < Math.max(p.x2 - p.x1, p.y2 - p.y1) && Math.max(p.x2 - p.x1, p.y2 - p.y1) > reach / 5) return false; // tək xətt
            return mine > 0 ? 'out' : 'in';
          });
          // Çərçivədən kənarda yalnız fiqurun xanası boyda parça və ona bitişik hərf-nömrə qalır, tək ləkələr yox
          const big = reach / 85 * 24, close = reach / 85 * 20;
          const solid = list.filter((p, k) => first[k] && Math.max(p.x2 - p.x1, p.y2 - p.y1) >= big);
          const keep = list.map((p, k) => {
            if (!first[k]) return false;
            const side = Math.max(p.x2 - p.x1, p.y2 - p.y1);
            const by = solid.some(o => o !== p && Math.max(o.x1 - p.x2, p.x1 - o.x2, 0) <= close && Math.max(o.y1 - p.y2, p.y1 - o.y2, 0) <= close);
            if (first[k] === 'out' && side < big && !by) return false;
            x1 = Math.min(x1, p.x1); y1 = Math.min(y1, p.y1); x2 = Math.max(x2, p.x2); y2 = Math.max(y2, p.y2);
            return true;
          });
          if (x2 <= x1 || y2 <= y1) return resolve(null);
          // tutulan parçaların kənarındakı yumşaq piksellər də qalır ki, xətt hamar görünsün
          for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            const i = y * w + x;
            let on = keep[id[i]];
            if (!on && !id[i] && ink[i] > 0) for (let dy = -1; dy <= 1 && !on; dy++) for (let dx = -1; dx <= 1 && !on; dx++) { const j = i + dy * w + dx; if (x + dx >= 0 && x + dx < w && j >= 0 && j < id.length && keep[id[j]]) on = true; }
            const v = on ? Math.round(255 - Math.min(1, ink[i] * 1.25) * 238) : 255;
            d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255;
          }
          cx.putImageData(px, 0, 0);
          const m = 14, left = Math.max(0, x1 - m), top = Math.max(0, y1 - m), cw = Math.min(w, x2 + m) - left, ch = Math.min(h, y2 + m) - top;
          const s = Math.min(1, 1100 / Math.max(cw, ch)), out = Object.assign(document.createElement('canvas'), { width: Math.round(cw * s), height: Math.round(ch * s) }), ox = out.getContext('2d');
          ox.imageSmoothingQuality = 'high';
          ox.drawImage(cv, left, top, cw, ch, 0, 0, out.width, out.height);
          resolve(out.toDataURL('image/webp', .92));
        } catch (e) { resolve(null); }
      };
      img.src = file;
    });
  }

  window.FigureDraw = { cubes: drawCubes, problems: figureProblems, cleanSvg, cleanCrop, esc };
})();
