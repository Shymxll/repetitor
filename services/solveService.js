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

function readAnswers(text, questions) {
  const clean = String(text || '').replace(/```(json)?/gi, '').trim();
  const from = clean.search(/[{[]/), to = Math.max(clean.lastIndexOf('}'), clean.lastIndexOf(']'));
  const parsed = JSON.parse(clean.slice(from, to + 1));
  const answers = Array.isArray(parsed) ? parsed : parsed.answers;
  const found = {};
  questions.forEach(q => {
    const a = (answers || []).find(x => x && String(x.id) === String(q.id));
    const answer = a && cleanAnswer(q, a.answer);
    if (answer) found[q.id] = { answer, sure: a.sure === true, explanation: String(a.explanation || '').trim().slice(0, 1200) };
  });
  if (!Object.keys(found).length) throw new Error('cavab tapılmadı');
  return found;
}

const pause = ms => new Promise(r => setTimeout(r, ms));

// Eyni anda çox sorğu getməsin deyə növbə (Gemini-nin dəqiqəlik limiti var)
let active = 0;
const waiting = [];
async function inTurn(work) {
  if (active >= 3) await new Promise(r => waiting.push(r));
  active++;
  try { return await work(); } finally { active--; const next = waiting.shift(); if (next) next(); }
}

async function httpError(res) {
  const body = await res.text().catch(() => '');
  const wait = body.match(/"retryDelay":\s*"(\d+)/);
  const daily = /PerDay/i.test(body);
  console.warn('AI həll xətası', res.status, body.replace(/\s+/g, ' ').slice(0, 300));
  return Object.assign(new Error('AI cavabı ' + res.status + (daily ? ' (günlük limit)' : '')), { status: res.status, wait: wait ? Number(wait[1]) : 0, daily });
}

async function callGemini(apiKey, model, prompt, image, temperature) {
  const parts = [{ text: prompt }];
  if (image) parts.push({ inline_data: image });
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(90000),
    body: JSON.stringify({ contents: [{ parts }], generationConfig: { temperature, response_mime_type: 'application/json' } })
  });
  if (!res.ok) throw await httpError(res);
  const out = await res.json();
  return { text: ((out.candidates || [])[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join(''), cost: 0 };
}

async function callRouter(apiKey, model, prompt, image) {
  const content = [{ type: 'text', text: prompt }];
  if (image) content.push({ type: 'image_url', image_url: { url: `data:${image.mime_type};base64,${image.data}` } });
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(150000),
    body: JSON.stringify({ model, messages: [{ role: 'user', content }], max_tokens: 16000, reasoning: { effort: 'medium' }, usage: { include: true } })
  });
  if (!res.ok) throw await httpError(res);
  const out = await res.json();
  if (out.error) throw Object.assign(new Error(String(out.error.message || 'OpenRouter xətası').slice(0, 200)), { status: Number(out.error.code) || 500 });
  return { text: out.choices?.[0]?.message?.content || '', cost: Number(out.usage?.cost) || 0 };
}

// Adında "/" olan model OpenRouter-dədir ("anthropic/..."), qalanı Gemini-nin özüdür ("gemini" = ən yeni flash)
async function askModel(name, keys, prompt, image, questions, temperature) {
  if (name.includes('/')) {
    if (!keys.router) throw new Error('OpenRouter açarı yoxdur');
    let out;
    for (let k = 0; !out; k++) {
      try { out = await callRouter(keys.router, name, prompt, image); } catch (e) {
        // balans az olanda eyni anda gedən sorğular bir-birinə mane olur: gözləyib yenə yoxlayırıq
        if (k >= 3 || ![402, 429, 503].includes(e.status)) throw e;
        await pause(4000 + k * 4000);
      }
    }
    return { found: readAnswers(out.text, questions), cost: out.cost };
  }
  if (!keys.gemini) throw new Error('Gemini açarı yoxdur');
  const all = await ai.resolveGeminiModels(keys.gemini);
  const list = name === 'gemini' ? [...all.filter(m => !/lite/i.test(m)), ...all.filter(m => /lite/i.test(m))] : [name]; // həll üçün güclü model öndə
  const once = () => ai.tryModels(keys.gemini, async model => {
    const out = await callGemini(keys.gemini, model, prompt, image, temperature);
    return { found: readAnswers(out.text, questions), cost: 0 };
  }, 45000, list);
  return inTurn(async () => {
    try { return await once(); } catch (e) {
      if (e.status !== 429 || e.daily) throw e;
      await pause(Math.min(45, e.wait || 25) * 1000); // dəqiqəlik limit: gözləyib bir dəfə də yoxlayırıq
      return once();
    }
  });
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

const SOLVERS = [ai.BACKUP_MODEL, 'gemini']; // əvvəl birinci, alınmasa növbəti
// Kub və fiqurlar: müqayisədə 5 kubun 5-ni də düz həll edən bu olub (sualı təxminən 2 sent)
const FIGURE_SOLVER = 'anthropic/claude-sonnet-5.6';

function readImage(imagePath) {
  return imagePath ? {
    mime_type: /\.png$/i.test(imagePath) ? 'image/png' : /\.webp$/i.test(imagePath) ? 'image/webp' : 'image/jpeg',
    data: fs.readFileSync(imagePath).toString('base64')
  } : null;
}

function readKeys() {
  const settings = db.getSettings() || {};
  return {
    gemini: settings.geminiApiKey || process.env.GEMINI_API_KEY || '',
    router: settings.openrouterApiKey || process.env.OPENROUTER_API_KEY || ''
  };
}

async function solve({ imagePath, questions, passages, subject }) {
  const keys = readKeys(), image = readImage(imagePath);
  const until = Date.now() + 100000; // müəllim bundan çox gözləməsin
  const limited = p => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('vaxt bitdi')), Math.max(1000, until - Date.now())))]);
  const solvers = SOLVERS.filter(n => n.includes('/') ? keys.router : keys.gemini);
  if (!solvers.length) throw new Error('AI açarı yoxdur');
  if (keys.router && questions.some(q => q.hasFigure)) {
    try {
      const { found } = await limited(askModel(FIGURE_SOLVER, keys, buildPrompt(questions, passages, subject), image, questions, 0));
      if (questions.every(q => found[q.id])) {
        return questions.map(q => ({ id: q.id, correctAnswer: found[q.id].answer, explanation: found[q.id].explanation, unsure: !found[q.id].sure }));
      }
    } catch (e) { console.warn('Fiqur həlli:', FIGURE_SOLVER, e.message); }
  }
  const refused = new Set(); // imtina edən AI bu sorğuda bir daha yoxlanmır
  const ask = async (list, t, order = solvers) => {
    let last;
    for (const name of order) {
      if (refused.has(name) || Date.now() >= until) continue;
      try { return (await limited(askModel(name, keys, buildPrompt(list, passages, subject), image, list, t))).found; } catch (e) {
        last = last || e;
        console.warn('Həll:', name, e.message);
        refused.add(name);
      }
    }
    throw last || new Error('AI cavab vermədi');
  };

  const runs = await Promise.allSettled([ask(questions, 0), ask(questions, .7)]);
  const good = runs.filter(r => r.status === 'fulfilled').map(r => r.value);
  if (!good.length) throw runs[0].reason;

  const votes = {};
  questions.forEach(q => { votes[q.id] = good.map(g => g[q.id]).filter(Boolean); });
  const open = questions.filter(q => { const d = decide(votes[q.id], q.correctAnswer); return !d || d.split || votes[q.id].length < 2; });
  if (open.length) {
    const third = await ask(open, .3, solvers.slice().reverse()).catch(() => ({}));
    open.forEach(q => { if (third[q.id]) votes[q.id].push(third[q.id]); });
  }
  return questions.map(q => {
    const d = decide(votes[q.id], q.correctAnswer);
    return d ? { id: q.id, correctAnswer: d.answer, explanation: d.explanation, unsure: d.unsure || !!q.hasFigure } : { id: q.id, correctAnswer: null, unsure: true };
  });
}

// Admin üçün: bir modeli bir dəfə sınayır, qiymətini də qaytarır
async function trySolver({ imagePath, questions, subject, model }) {
  const started = Date.now();
  const out = await askModel(model, readKeys(), buildPrompt(questions, [], subject), readImage(imagePath), questions, 0);
  return { answers: out.found, cost: out.cost, seconds: Math.round((Date.now() - started) / 1000) };
}

module.exports = { solve, trySolver, decide, cleanAnswer };
