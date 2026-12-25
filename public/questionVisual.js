/**
 * RepetitorAI — Sual Vizual Qrafika və Məntiq Cədvəlləri Mühərriki
 * Məntiq və riyaziyyat testlərindəki cədvəlləri, operatorları və fiqurları 
 * dəqiq riyazi məntiqini pozmadan estetik, təmiz vektor qrafika şəklində çəkir.
 */

// Sualdan vizual məlumatları (cədvəl, operator, fiqur) aşkarlayır
function parseVisualFromQuestion(q) {
  if (!q) return null;

  // 1. Əgər birbaşa visual obyekti varsa (cədvəl və ya SVG)
  if (q.visual && ((q.visual.headers && q.visual.rows) || (q.visual.type === 'svg' && q.visual.svg) || (q.visual.type === 'cubes' && q.visual.rows))) {
    return q.visual;
  }

  // 2. Əgər q.text daxilində [● | 32 | 43 ...] cədvəl sintaksisi varsa
  if (q.text && q.text.includes('[') && q.text.includes('|') && q.text.includes(']')) {
    const lines = q.text.split('\n').filter(l => l.trim().startsWith('[') && l.trim().endsWith(']'));
    if (lines.length >= 2) {
      try {
        const parseRow = (line) => line.trim().replace(/^\[/, '').replace(/\]$/, '').split('|').map(c => c.trim());
        const headerRow = parseRow(lines[0]);
        const symbol = headerRow[0] || '●';
        const headers = headerRow.slice(1);
        const leftHeaders = [];
        const rows = [];

        for (let i = 1; i < lines.length; i++) {
          const rowParts = parseRow(lines[i]);
          leftHeaders.push(rowParts[0] || '');
          rows.push(rowParts.slice(1));
        }

        // Tənlik axtarışı (məs: K + L + M = ?)
        let equation = '';
        const eqMatch = q.text.match(/([A-Z\s\+\-\*\/,]+=\s*\?)/);
        if (eqMatch) equation = eqMatch[1].trim();

        return {
          type: 'table',
          symbol,
          headers,
          leftHeaders,
          rows,
          equation
        };
      } catch (e) {
        console.warn("Mətn cədvəlini oxumaq mümkün olmadı:", e);
      }
    }
  }

  return null;
}

// Cədvəl sintaksisini mətndən təmizləyərək yalnız aydın sual cümləsini qaytarır
function getCleanQuestionText(q) {
  if (!q || !q.text) return '';
  const visual = parseVisualFromQuestion(q);
  if (visual) {
    return q.text
      .split('\n')
      .filter(line => !line.trim().startsWith('[') || !line.trim().endsWith(']'))
      .join('\n')
      .replace(/([A-Z\s\+\-\*\/,]+=\s*\?)/g, '')
      .replace(/\n\s*\n/g, '\n')
      .trim();
  }
  return q.text;
}

// Kitabdakı kimi sadə, təmiz, rəngsiz cədvəl, SVG fiqur və ya kəsilmiş şəkil render edir
function renderQuestionVisualHTML(q) {
  const visual = parseVisualFromQuestion(q);

  // Əgər təmiz vektor qrafika (SVG və ya Cədvəl) varsa, yalnız onu göstər
  if (visual) {
    if (visual.type === 'cubes' || (visual.type === 'svg' && visual.svg)) {
      const drawing = visual.type === 'cubes' ? FigureDraw.cubes(visual) : FigureDraw.cleanSvg(visual.svg);
      return `
        <div class="my-2">
          <div class="rounded-xl border border-slate-200 bg-white p-3 shadow-sm overflow-x-auto flex justify-center">
            <div class="w-full max-w-lg [&_svg]:w-full [&_svg]:h-auto">
              ${drawing}
            </div>
          </div>
        </div>
      `;
    }

    const safe = v => FigureDraw.esc(v);
    const symbol = safe(visual.symbol || '●');
    const headers = (visual.headers || []).map(safe);
    const leftHeaders = (visual.leftHeaders || []).map(safe);
    const rows = (visual.rows || []).map(r => (Array.isArray(r) ? r : []).map(safe));
    const equation = safe(visual.equation || '');

    return `
      <div class="my-2 inline-block max-w-full">
        <div class="overflow-x-auto rounded-lg border border-slate-300 bg-white shadow-sm">
          <table class="border-collapse text-center text-sm font-bold" style="border: 2px solid #334155;">
          <!-- Başlıq sırası -->
          <thead>
            <tr>
              <th style="border: 1px solid #94a3b8; padding: 7px 11px; background:#f1f5f9; font-size:15px; min-width:40px;">
                ${symbol}
              </th>
              ${headers.map(h => `
                <th style="border: 1px solid #94a3b8; padding: 7px 14px; background:#f1f5f9; font-size:13px; min-width:44px; font-weight:800;">
                  ${h}
                </th>
              `).join('')}
            </tr>
          </thead>
          <!-- Məlumat sırları -->
          <tbody>
            ${rows.map((row, rIdx) => `
              <tr>
                <td style="border: 1px solid #94a3b8; padding: 7px 11px; background:#f8fafc; font-weight:800; font-size:13px; min-width:40px;">
                  ${leftHeaders[rIdx] !== undefined ? leftHeaders[rIdx] : ''}
                </td>
                ${row.map(cell => {
                  const c = (cell || '').trim();
                  return `
                    <td style="border: 1px solid #94a3b8; padding: 7px 14px; font-size:13px; font-weight:700; color:#1e293b; background:#fff; min-width:44px;">
                      ${c !== '' ? c : ''}
                    </td>
                  `;
                }).join('')}
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      ${equation ? `
        <div style="margin-top:8px; font-size:12px; font-weight:800; color:#1e40af;">
          ${equation}
        </div>
      ` : ''}
    </div>
  `;
  }

  // Vektor cədvəl/SVG olmadıqda çətin fiqur üçün kitabdan kəsilmiş orijinal şəkli göstər
  if (q && q.questionImage) {
    return `
      <div class="my-2">
        <div class="rounded-xl border border-slate-200 bg-white p-2 shadow-sm inline-block max-w-full">
          <img src="${FigureDraw.esc(q.questionImage)}" alt="${FigureDraw.esc(q.header || 'Sual şəkli')}" class="max-h-72 w-auto object-contain rounded-lg mx-auto">
        </div>
      </div>
    `;
  }

  return '';
}

// Qlobal dəstək
window.parseVisualFromQuestion = parseVisualFromQuestion;
window.getCleanQuestionText = getCleanQuestionText;
window.renderQuestionVisualHTML = renderQuestionVisualHTML;
