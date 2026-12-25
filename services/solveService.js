// Sualları həll edib düzgün cavabı təyin edir. Hər sual iki dəfə ayrıca həll olunur,
// cavablar fərqlənsə üçüncü dəfə. Cavab həmişə qaytarılır, tərəddüd "unsure" ilə bildirilir.
const fs = require('fs');
const db = require('./dbService');
const ai = require('./aiService');

function buildPrompt(questions, passages, subject) {
  const list = questions.map(q => ({
    id: q.id, header: q.header || '', text: q.text || '', table: q.visual && q.visual.rows ? q.visual : undefined,
    options: (q.options || []).map(o => `${o.key}) ${o.text || '(variant şəkildədir)'}`), passageId: q.passageId || undefined
  }));
  const texts = (passages || []).map(p => `[${p.id}] ${p.title || ''}\n${p.text || ''}`).join('\n\n').slice(0, 20000);
  return `Sən Azərbaycan test toplularını (DİM, məntiq, riyaziyyat, dil və s.) həll edən təcrübəli müəllimsən. Fənn: "${subject || 'Ümumi'}".
Aşağıdakı sualları özün addım-addım həll et və düzgün cavabı tap. Şəkil kitabın səhifəsi və ya sualın fiqurudur. Mətnlə şəkil fərqlənsə, şəkilə inan: işarə və ədədləri şəkildən yoxla.
- Cədvəl və əməl suallarında elə qayda tap ki, verilən BÜTÜN nümunələrdə düz gəlsin, sonra onu tətbiq et. Rəqəmlərin cəmi, hasili, fərqi, kvadratı və yerdəyişməsi kimi qaydaları da yoxla.
- Kub suallarında qonşu və qarşı üzləri, işarələrin istiqamətini hər variant üçün ayrıca yoxla.
- Mətnə aid sualı yalnız mətnə əsasən cavablandır. True/False sualında ifadənin bütün hissələri mətndə açıq təsdiqlənmirsə, cavab False-dir.
- Variant varsa "answer" yalnız onun hərfidir. Variant yoxdursa, qısa cavabın özüdür.
- "sure": qayda bütün nümunələrdə düz gəlirsə və cavab variantlardan birinə tam uyğundursa true, əks halda false. Əmin olmasan da ən ehtimallı cavabı mütləq yaz.
- "explanation": şagird üçün 1-3 qısa cümlə, qaydanı və hesablamanı göstər.
${texts ? `\nMƏTNLƏR:\n${texts}\n` : ''}
SUALLAR:
${JSON.stringify(list)}

Yalnız JSON qaytar: {"answers":[{"id":"...","explanation":"...","answer":"A","sure":true}]}`;
}

function cleanAnswer(q, raw) {
  const text = String(raw === undefined || raw === null ? '' : raw).trim();
  const options = q.options || [];
  if (!options.length) return text.slice(0, 80) || null;
  let key = text.toUpperCase().replace(/[).\s].*$/, '');
  if (text.toUpperCase() === 'TRUE' && options.length === 2) key = 'A';
  if (text.toUpperCase() === 'FALSE' && options.length === 2) key = 'B';
  return options.some(o => o.key === key) ? key : null;
}

async function askGemini(apiKey, models, prompt, image, questions, temperature) {
  return ai.tryModels(apiKey, async model => {
    const parts = [{ text: prompt }];
    if (image) parts.push({ inline_data: image });
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(90000),
      body: JSON.stringify({ contents: [{ parts }], generationConfig: { temperature, response_mime_type: 'application/json' } })
    });
    if (!res.ok) throw Object.assign(new Error('AI cavabı ' + res.status), { status: res.status });
    const out = await res.json();
    const text = ((out.candidates || [])[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
    const parsed = JSON.parse(text.replace(/```(json)?/gi, '').trim());
    const answers = Array.isArray(parsed) ? parsed : parsed.answers;
    const found = {};
    questions.forEach(q => {
      const a = (answers || []).find(x => x && String(x.id) === String(q.id));
      const answer = a && cleanAnswer(q, a.answer);
      if (answer) found[q.id] = { answer, sure: a.sure === true, explanation: String(a.explanation || '').trim().slice(0, 1200) };
    });
    if (!Object.keys(found).length) throw new Error('cavab tapılmadı');
    return found;
  }, 45000, models);
}

// votes: həllərin cavabları; first: şəkil oxunanda deyilən cavab (yalnız bərabərlikdə səs verir)
function decide(votes, first) {
  const same = v => String(v || '').trim().toUpperCase();
  const score = {};
  votes.forEach(v => { score[same(v.answer)] = (score[same(v.answer)] || 0) + 1; });
  if (first && score[same(first)]) score[same(first)] += .5;
  const best = votes.slice().sort((a, b) => score[same(b.answer)] - score[same(a.answer)] || (b.sure === true) - (a.sure === true))[0];
  if (!best) return null;
  const agree = votes.filter(v => same(v.answer) === same(best.answer));
  const split = agree.length < votes.length;
  return {
    answer: best.answer, explanation: (agree.find(v => v.sure && v.explanation) || best).explanation,
    unsure: agree.length < 2 || split || !agree.some(v => v.sure), split
  };
}

async function solve({ imagePath, questions, passages, subject }) {
  const settings = db.getSettings() || {};
  const apiKey = settings.geminiApiKey || process.env.GEMINI_API_KEY || '';
  if (!apiKey) throw new Error('Gemini açarı yoxdur');
  const image = imagePath ? {
    mime_type: /\.png$/i.test(imagePath) ? 'image/png' : /\.webp$/i.test(imagePath) ? 'image/webp' : 'image/jpeg',
    data: fs.readFileSync(imagePath).toString('base64')
  } : null;
  const all = await ai.resolveGeminiModels(apiKey);
  const models = [...all.filter(m => !/lite/i.test(m)), ...all.filter(m => /lite/i.test(m))]; // həll üçün güclü model öndə
  const ask = (list, t) => askGemini(apiKey, models, buildPrompt(list, passages, subject), image, list, t);

  const runs = await Promise.allSettled([ask(questions, 0), ask(questions, .7)]);
  const good = runs.filter(r => r.status === 'fulfilled').map(r => r.value);
  if (!good.length) throw runs[0].reason;

  const votes = {};
  questions.forEach(q => { votes[q.id] = good.map(g => g[q.id]).filter(Boolean); });
  const open = questions.filter(q => { const d = decide(votes[q.id], q.correctAnswer); return !d || d.split || votes[q.id].length < 2; });
  if (open.length) {
    const third = await ask(open, .3).catch(() => ({}));
    open.forEach(q => { if (third[q.id]) votes[q.id].push(third[q.id]); });
  }
  return questions.map(q => {
    const d = decide(votes[q.id], q.correctAnswer);
    return d ? { id: q.id, correctAnswer: d.answer, explanation: d.explanation, unsure: d.unsure } : { id: q.id, correctAnswer: null, unsure: true };
  });
}

module.exports = { solve, decide, cleanAnswer };
