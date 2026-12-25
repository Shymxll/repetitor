// Şəkildəki fiquru oxuyub təsvirini qaytarır. Çəkilişi brauzerdə public/figure-draw.js edir.
const fs = require('fs');
const db = require('./dbService');
const ai = require('./aiService');

const PROMPT = `Şəkildə test kitabından bir sualın fiquru var. Onu yenidən çəkmək üçün DƏQİQ təsvir et. Heç nə uydurma: yalnız gördüyünü yaz.

A) KUB və ya KUB AÇILIŞI varsa, bu JSON-u qaytar:
{"type":"cubes","rows":[[ELEMENT,...],...]}
Sıralar kitabdakı düzülüşdür. ELEMENT üç cür olur:
- kub: {"label":"","cube":{"top":ÜZ,"left":ÜZ,"right":ÜZ}} (görünən üç üz: üst, sol, sağ)
- açılış: {"label":"A","net":[{"r":0,"c":1,"m":["dot"],"rot":0}, ...]} r sətir, c sütun, 0-dan başlayır. Kub açılışında həmişə 6 xana var. Boş xananı da yaz: "m":[].
- işarə: {"text":"≡"}
ÜZ: {"m":[işarələr],"rot":0|90|180|270} (rot saat əqrəbi istiqamətində dönmədir)
İşarələr: "fill" bütöv qara; "x" iki diaqonal; "hourglass" iki diaqonal, yuxarı və aşağı üçbucaq qara (sol və sağ qaradırsa rot 90); "plus" dörd xana; "h" ortadan üfüqi xətt; "v" ortadan şaquli xətt; "t" ortadan üfüqi xətt və aşağı yarıda şaquli xətt; "slash" sol aşağıdan sağ yuxarıya diaqonal; "halffill" sol yuxarı yarısı qara; "box" kiçik boş kvadrat; "boxfill" kiçik qara kvadrat; "circle" boş dairə; "dot" qara dairə; "star" boş ulduz; "starfill" qara ulduz; "tl","tr","bl","br" künclərdə kiçik nöqtə; "T:A" hərf A.
Siyahıda olmayan işarə üçün 0-100 koordinatla: "L:x1,y1,x2,y2" xətt, "P:x1,y1,x2,y2,x3,y3" qara çoxbucaqlı. Bir üzdə bir neçə işarə ola bilər.
Kubun üst üzündə aşağı tərəf sol üzlə ortaq tildir.

B) BAŞQA FİQUR (həndəsə, qrafik, sxem, diaqram) varsa:
{"type":"svg","svg":"<svg viewBox=\\"0 0 W H\\">...</svg>"}
Yalnız line, polyline, polygon, rect, circle, ellipse, path, text işlət. Xətlər qara, stroke-width 1.5, fill none. Bütün yazıları, ədədləri, bucaq və bərabərlik işarələrini eyni yerdə saxla. Nisbətləri qoru.

C) Fiquru dəqiq oxuya bilmirsənsə: {"type":"none"}

Kənarda kəsilib qalan qonşu sualın hissəsini, səhifə başlığını, sualın nömrəsini və mətnini yazma. Yalnız JSON qaytar.`;

function parse(text) {
  const s = String(text || '');
  const figure = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
  if (figure.type === 'cubes' && Array.isArray(figure.rows) && figure.rows.length) return { type: 'cubes', rows: figure.rows };
  if (figure.type === 'svg' && /^\s*<svg[\s>]/i.test(figure.svg || '')) return { type: 'svg', svg: String(figure.svg).slice(0, 60000) };
  return null;
}

async function post(url, headers, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(90000) });
  if (!res.ok) throw Object.assign(new Error('AI cavabı ' + res.status), { status: res.status });
  return res.json();
}

async function describeFigure({ imagePath }) {
  const settings = db.getSettings() || {};
  const gemini = settings.geminiApiKey || process.env.GEMINI_API_KEY || '';
  const router = settings.openrouterApiKey || process.env.OPENROUTER_API_KEY || '';
  const data = fs.readFileSync(imagePath).toString('base64');
  const mime = /\.png$/i.test(imagePath) ? 'image/png' : /\.webp$/i.test(imagePath) ? 'image/webp' : 'image/jpeg';

  const viaGemini = async () => {
    return ai.tryModels(gemini, async model => {
    const out = await post(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(gemini)}`, {}, {
      contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: mime, data } }] }],
      generationConfig: { temperature: 0, response_mime_type: 'application/json' }
    });
    const figure = parse(((out.candidates || [])[0]?.content?.parts || []).map(p => p.text || '').join(''));
    if (!figure) throw new Error('fiqur təsvir edilmədi');
    return figure;
    });
  };
  const viaRouter = async () => {
    const out = await post('https://openrouter.ai/api/v1/chat/completions', { Authorization: `Bearer ${router}` }, {
      model: String(settings.openrouterModel || '').trim() || 'anthropic/claude-sonnet-5.5',
      temperature: 0,
      messages: [{ role: 'user', content: [{ type: 'text', text: PROMPT }, { type: 'image_url', image_url: { url: `data:${mime};base64,${data}` } }] }]
    });
    return parse(out.choices?.[0]?.message?.content);
  };

  const order = settings.aiVisionProvider === 'claude' ? [router && viaRouter, gemini && viaGemini] : [gemini && viaGemini, router && viaRouter];
  let last = null;
  for (const run of order.filter(Boolean)) {
    try {
      const figure = await run();
      if (figure) return figure;
    } catch (e) {
      last = e;
      console.warn('Fiqur oxunmadı:', e.message);
    }
  }
  if (last) throw last;
  return null;
}

module.exports = { describeFigure };
