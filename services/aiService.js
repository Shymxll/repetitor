const fs = require('fs');
const path = require('path');
const db = require('./dbService');

/**
 * Şəkildən (kitab, test toplusu) bütün sualları aşkar edən AI xidməti
 */
function normalizeQuestions(questions) {
  return (questions || []).map((q, idx) => {
    let options = Array.isArray(q.options)
      ? q.options.filter(o => o && o.key).map(o => ({
          key: String(o.key).trim().toUpperCase(),
          text: String(o.text || '').trim()
        }))
      : [];

    let ca = q.correctAnswer;

    if (typeof ca === 'string') {
      const t = ca.trim();
      if (/^true$/i.test(t)) ca = 'A';
      else if (/^false$/i.test(t)) ca = 'B';
      else if (/^[a-e]$/i.test(t)) ca = t.toUpperCase();
      else ca = null;
    } else if (typeof ca === 'number') {
      ca = String.fromCharCode(65 + ca);
    } else {
      ca = null;
    }

    // True/False sualıdırsa və variantlar yoxdursa — standart A/B əlavə et
    if (options.length === 0 && /true\s*\/?\s*false|doğru|yalan/i.test(q.text || '') && (ca === 'A' || ca === 'B')) {
      options = [{ key: 'A', text: 'True' }, { key: 'B', text: 'False' }];
    }

    const valid = options.length > 0
      ? options.some(o => o.key === ca)
      : !!ca;

    return {
      ...q,
      id: q.id || `q_${Date.now()}_${idx}`,
      points: Number(q.points) || 10,
      type: q.type || 'multiple_choice',
      options,
      correctAnswer: ca || null,
      needsReview: !valid,
      aiUnsure: q.sure === false
    };
  });
}

async function verifyQuestionsWithAI({ questions, passages = [], subject = '' }) {
  const settings = db.getSettings() || {};
  const apiKey = settings.geminiApiKey || process.env.GEMINI_API_KEY || '';
  if (!apiKey || !Array.isArray(questions) || questions.length === 0) {
    return { verified: false, questions };
  }

  const compact = questions.slice(0, 40).map(q => ({
    id: q.id,
    header: q.header || '',
    text: q.text || '',
    options: (q.options || []).map(o => `${o.key}) ${o.text}`),
    currentAnswer: q.correctAnswer || null
  }));

  const passageText = (passages || []).map(p => `${p.title || ''}:\n${p.text || ''}`).join('\n\n').slice(0, 6000);

  const prompt = `Sən Azərbaycan repetitorları üçün test yoxlayan AI assistsan.
Aşağıdakı sualların düzgün cavablarını yoxla. Əgər mətn (passage) verilibsə, cavabı MƏHZ mətnə əsasən təyin et.
TRUE/FALSE qaydası: ifadə tam şəkildə mətndə təsdiqlənmirsə və ya mətndə olmayan təfərrüat əlavə edilibsə — False seç. Şübhə varsa False.
Fənn: "${subject}".

MƏTN:
${passageText || '(mətn yoxdur)'}

SUALLAR (JSON):
${JSON.stringify(compact)}

Hər sual üçün yalnız JSON qaytar:
{"answers":[{"id":"...","correctAnswer":"A","confidence":0.9,"note":"qısa izah"}]}
confidence 0-1 arası olsun. Əmin deyilsənsə confidence aşağı yaz.`;

  try {
    const models = await resolveGeminiModels(apiKey);
    const model = models[0] || 'gemini-2.5-flash';

    const response = await fetchWithTimeout(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0, response_mime_type: 'application/json' }
        })
      },
      30000
    );

    if (!response.ok) return { verified: false, questions };

    const data = await response.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const parsed = parseJsonLoose(text);
    const answers = parsed.answers || [];

    const updated = questions.map(q => {
      const found = answers.find(a => a.id === q.id);
      if (!found) return q;

      const ca = String(found.correctAnswer || '').trim().toUpperCase();
      const confidence = Number(found.confidence) || 0;

      return {
        ...q,
        correctAnswer: /^[A-E]$/.test(ca) ? ca : q.correctAnswer,
        aiConfidence: confidence,
        needsReview: confidence < 0.6 || !/^[A-E]$/.test(ca)
      };
    });

    return { verified: true, questions: updated };
  } catch (e) {
    console.warn('AI cavab yoxlaması alınmadı:', e.message);
    return { verified: false, questions };
  }
}

async function extractAnswerKeyFromImage({ imagePath }) {
  const settings = db.getSettings() || {};
  const apiKey = settings.geminiApiKey || process.env.GEMINI_API_KEY || '';
  if (!apiKey || !imagePath || !fs.existsSync(imagePath)) {
    return { answers: [] };
  }

  const base64 = fs.readFileSync(imagePath).toString('base64');
  const ext = path.extname(imagePath).toLowerCase().replace('.', '');
  const mimeType = ext === 'png' ? 'image/png' : 'image/jpeg';

  const prompt = `Şəkildəki CAVAB KARTINI (answer key) oxu.
Cavablar cədvəl, sətir və ya qarışıq formatda ola bilər (məsələn: 1 → BBBA, 2 → D, 3 → B).
Hər sual nömrəsini və cavabını çıxar. Alt suallar varsa (1.1, 1.2) ayrıca yaz.
Yalnız JSON qaytar:
{"answers":[{"number":"1.1","answer":"B"},{"number":"2","answer":"D"}]}`;

  for (const model of await resolveGeminiModels(apiKey)) {
    try {
      const response = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: mimeType, data: base64 } }] }],
          generationConfig: { temperature: 0, response_mime_type: 'application/json' }
        })
      }, 30000);

      if (!response.ok) continue;

      const data = await response.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const parsed = parseJsonLoose(text);
      const answers = (parsed.answers || []).map(a => ({
        number: String(a.number || '').trim(),
        answer: String(a.answer || '').trim().toUpperCase()
      })).filter(a => a.number && a.answer);

      return { answers };
    } catch (e) {
      console.warn('Cavab kartı OCR xətası:', model, e.message);
    }
  }

  return { answers: [] };
}

async function extractPassagesFromImage({ imagePath, subject = '' }) {
  const settings = db.getSettings() || {};
  const apiKey = settings.geminiApiKey || process.env.GEMINI_API_KEY || '';
  const orKey = settings.openrouterApiKey || process.env.OPENROUTER_API_KEY || '';

  // Claude (OpenRouter) ilə mətn oxuma
  if (settings.aiVisionProvider === 'claude' && orKey && imagePath && fs.existsSync(imagePath)) {
    try {
      const { base64, mimeType } = readImageForAi(imagePath);
      const prompt = `Sən yüksək dəqiqlikli OCR mütəxəssisisən.
Şəkildəki BÜTÜN mətnləri (reading passage, mətn səhifəsi) TAM və dəqiq çıxar.
Yalnız şəkildə olan mətni yaz. Fənn: "${subject}".
Yalnız JSON qaytar: {"passages":[{"id":"p1","title":"Başlıq","text":"tam mətn"}]}`;

      const response = await fetchWithTimeout('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${orKey}`,
          'HTTP-Referer': 'https://repetitorai.com',
          'X-Title': 'RepetitorAI'
        },
        body: JSON.stringify({
          model: String(settings.openrouterModel || 'anthropic/claude-sonnet-5.5'),
          messages: [{
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64}` } }
            ]
          }],
          max_tokens: 4000
        })
      }, 60000);

      if (response.ok) {
        const data = await response.json();
        const text = data.choices?.[0]?.message?.content || '';
        const parsed = parseJsonLoose(text);
        const passages = (parsed.passages || [])
          .map((p, i) => ({ id: p.id || `p${i + 1}`, title: p.title || `Mətn ${i + 1}`, text: String(p.text || '').trim() }))
          .filter(p => p.text.length > 20);
        if (passages.length) return { passages };
      }
    } catch (e) {
      console.warn('Claude passage OCR xətası:', e.message);
    }
  }

  if (!apiKey || !imagePath || !fs.existsSync(imagePath)) {
    return { passages: [] };
  }

  const base64 = fs.readFileSync(imagePath).toString('base64');
  const ext = path.extname(imagePath).toLowerCase().replace('.', '');
  const mimeType = ext === 'png' ? 'image/png' : 'image/jpeg';

  const prompt = `Sən yüksək dəqiqlikli OCR mütəxəssisisən.
Şəkildəki BÜTÜN mətnləri (reading passage, mətn səhifəsi) TAM və dəqiq çıxar.
Heç bir sual cavabı uydurma. Yalnız şəkildə olan mətni yaz.
Fənn: "${subject}".

Yalnız JSON qaytar:
{"passages":[{"id":"p1","title":"Mətnin başlığı","text":"tam mətn"}]}`;

  const viaGemini = async () => {
  for (const model of await resolveGeminiModels(apiKey)) {
    try {
      const response = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: mimeType, data: base64 } }] }],
          generationConfig: { temperature: 0, response_mime_type: 'application/json' }
        })
      }, 30000);

      if (!response.ok) continue;

      const data = await response.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const parsed = parseJsonLoose(text);
      const passages = (parsed.passages || [])
        .map((p, i) => ({
          id: p.id || `p${i + 1}`,
          title: p.title || `Mətn ${i + 1}`,
          text: String(p.text || '').trim()
        }))
        .filter(p => p.text.length > 20);

      return { passages };
    } catch (e) {
      console.warn('Passage OCR xətası:', model, e.message);
    }
  }
  throw new Error('mətn oxunmadı');
  };

  const viaBackup = async () => {
    const response = await fetchWithTimeout('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${orKey}` },
      body: JSON.stringify({
        model: BACKUP_MODEL, temperature: 0, max_tokens: 12000,
        messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64}` } }] }]
      })
    }, 90000);
    if (!response.ok) throw new Error('OpenRouter ' + response.status);
    const data = await response.json();
    const passages = (parseJsonLoose(data.choices?.[0]?.message?.content || '').passages || [])
      .map((p, i) => ({ id: p.id || `p${i + 1}`, title: p.title || `Mətn ${i + 1}`, text: String(p.text || '').trim() }))
      .filter(p => p.text.length > 20);
    return { passages };
  };

  try {
    return orKey ? await hedge(viaGemini, viaBackup, 15000) : await viaGemini();
  } catch (e) {
    console.warn('Mətn oxunmadı:', e.message);
    return { passages: [] };
  }
}

async function digitizeBoardImage({ imagePath }) {
  const settings = db.getSettings() || {};
  const apiKey = settings.geminiApiKey || process.env.GEMINI_API_KEY || '';
  if (!apiKey || !imagePath || !fs.existsSync(imagePath)) return { lines: [] };

  const base64 = fs.readFileSync(imagePath).toString('base64');
  const ext = path.extname(imagePath).toLowerCase().replace('.', '');
  const mimeType = ext === 'png' ? 'image/png' : 'image/jpeg';

  const prompt = `Sən lövhə yazısını rəqəmsallaşdıran OCR mütəxəssisisən.
Şəkildəki adi lövhədə əl ilə yazılmış BÜTÜN mətnləri sətir-sətir çıxar.
Hər sətir üçün koordinatları 0-1 aralığında ver:
- x: sətrin başladığı üfüqi mövqe (0 solda, 1 sağda)
- y: sətrin başladığı şaquli mövqe (0 yuxarı, 1 aşağı)
- size: hərfin hündürlüyü (0-1, şəkil hündürlüyünə nisbətən)
Yalnız JSON qaytar:
{"lines":[{"text":"sətir mətni","x":0.1,"y":0.2,"size":0.05}]}`;

  for (const model of await resolveGeminiModels(apiKey)) {
    try {
      const response = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: mimeType, data: base64 } }] }],
          generationConfig: { temperature: 0, response_mime_type: 'application/json' }
        })
      }, 30000);

      if (!response.ok) continue;

      const data = await response.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const parsed = parseJsonLoose(text);

      const lines = (parsed.lines || [])
        .map(l => ({
          text: String(l.text || '').trim(),
          x: Math.min(0.95, Math.max(0, Number(l.x) || 0.05)),
          y: Math.min(0.95, Math.max(0, Number(l.y) || 0.1)),
          size: Math.min(0.2, Math.max(0.015, Number(l.size) || 0.05))
        }))
        .filter(l => l.text.length > 0);

      return { lines };
    } catch (e) {
      console.warn('Lövhə OCR xətası:', model, e.message);
    }
  }

  return { lines: [] };
}

async function redrawBoardImage({ imagePath }) {
  const settings = db.getSettings() || {};
  const apiKey = settings.geminiApiKey || process.env.GEMINI_API_KEY || '';
  if (!apiKey || !imagePath || !fs.existsSync(imagePath)) return { paths: [] };

  const base64 = fs.readFileSync(imagePath).toString('base64');
  const ext = path.extname(imagePath).toLowerCase().replace('.', '');
  const mimeType = ext === 'png' ? 'image/png' : 'image/jpeg';

  const prompt = `Sən rəssamsan. Şəkildəki əl ilə çəkilmiş rəsmi (üz, fiqur, diaqram və s.) sadə vektor xətləri ilə təxmini yenidən çək.
Şəkildəki əsas cizgiləri təxminən 5-20 ayrı xətt (polyline) kimi təsvir et.
Koordinatları 0-1 aralığında ver (x soldan sağa, y yuxarıdan aşağı).
Yalnız JSON qaytar:
{"paths":[{"points":[[0.3,0.2],[0.4,0.25],[0.5,0.3]],"width":3}]}`;

  for (const model of await resolveGeminiModels(apiKey)) {
    try {
      const response = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: mimeType, data: base64 } }] }],
          generationConfig: { temperature: 0.2, response_mime_type: 'application/json' }
        })
      }, 45000);

      if (!response.ok) continue;

      const data = await response.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const parsed = parseJsonLoose(text);

      const paths = (parsed.paths || [])
        .map(p => ({
          width: Math.min(10, Math.max(1, Number(p.width) || 3)),
          points: (p.points || [])
            .map(pt => ({ x: Math.min(1, Math.max(0, Number(pt[0]))), y: Math.min(1, Math.max(0, Number(pt[1]))) }))
            .filter(pt => Number.isFinite(pt.x) && Number.isFinite(pt.y))
        }))
        .filter(p => p.points.length >= 2)
        .slice(0, 30);

      return { paths };
    } catch (e) {
      console.warn('AI rəsm xətası:', model, e.message);
    }
  }

  return { paths: [] };
}

function buildSubmissionPrompt({ assignment, studentAnswers, evaluation }) {
  const questions = (assignment.questions || []).slice(0, 30);
  const lines = questions.map((q, i) => {
    const given = studentAnswers[q.id] || '-';
    return `${i + 1}) Sual: ${String(q.text || '').slice(0, 300)} | Şagird cavabı: ${given} | Düzgün: ${q.correctAnswer || '-'}`;
  }).join('\n');

  return `Sən təcrübəli repetitorsan. Aşağıdaki imtahan nəticəsini şagirdin valideyni üçün DƏQİQ və FƏNNƏ UYĞUN təhlil et.
Fənn: ${assignment.subject || assignment.topic || 'ümumi'}.
Mövzu: ${assignment.topic || assignment.title || '-'}.
Nəticə: ${evaluation.score}/${evaluation.maxScore} (${evaluation.percentage}%).
Müddət: ${evaluation.detailedAnalytics?.durationMinutes || '-'} dəqiqə.

Suallar və cavablar:
${lines}

Yalnız JSON qaytar:
{
  "parentExplanation": "valideyn üçün 3-5 cümləlik konkret izah (hansı mövzularda zəifdir, səbəblər)",
  "generalAnalysis": {
    "level": "yüksək|orta|zəif",
    "progress": "irəliləyiş var|sabitdir|geriləmə var",
    "situation": "ümumi vəziyyətin 2-3 cümləlik təsviri",
    "strengths": ["güclü tərəflər"],
    "weaknesses": ["zəif mövzular"],
    "advice": ["valideynə və şagirdə konkret tövsiyələr"]
  }
}`;
}

async function generateHelpAnswer({ question = '', role = 'teacher', context = '' }) {
  const settings = db.getSettings() || {};
  const apiKey = settings.geminiApiKey || process.env.GEMINI_API_KEY || '';

  const roleLabel = role === 'student' ? 'şagird' : role === 'parent' ? 'valideyn' : 'müəllim';

  const prompt = `Sən RepetitorAI platformasının daxili köməkçisisən.
İstifadəçi: ${roleLabel}.
Sual: "${question}"
${context ? `\nPlatformadaki real məlumat:\n${context}\n` : ''}

Qaydalar:
- Azərbaycan dili, qısa və aydın (maksimum 5 cümlə).
- Əgər real məlumat verilibsə, cavabı MÜTLƏQ həmin rəqəmlərə əsaslandır.
- “Nə düşünürsən / necə oxuyursan” kimi suallarda rəqəmlərə əsaslanan qısa qiymət ver: güclü/zəif tərəflər, diqqət tələb edən məqam.
- Yalnız ${roleLabel} panelinə aid cavab ver; başqa rolun imkanı soruşularsa, bunun bu panelde olmadığını de.
- Konkret bölmə/düymə göstər.
- Məlumat yoxdursa, uydurma.
Yalnız cavab mətnini qaytar.`;

  if (apiKey) {
    for (const model of await resolveGeminiModels(apiKey)) {
      try {
        const response = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.4 } })
        }, 20000);

        if (!response.ok) continue;
        const data = await response.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (text.trim()) return text.trim();
      } catch (e) { /* növbəti model */ }
    }
  }

  return null;
}

async function generateFunQuestions({ count = 20 } = {}) {
  const settings = db.getSettings() || {};
  const apiKey = settings.geminiApiKey || process.env.GEMINI_API_KEY || '';

  const prompt = `Sən Azərbaycan dilində təhsil sualları hazırlayan müəllimsən.
${count} ədəd çoxseçimli sual hazırla. Fənlər qarışıq olsun: riyaziyyat, fizika, kimya, biologiya, coğrafiya, tarix, ədəbiyyat, ingilis dili, məntiq.
Hər sual üçün 3-4 variant (A,B,C,D) və düzgün cavabın hərfi olsun.
Yalnız JSON massiv qaytar, başqa mətn yox:
[{"subject":"Riyaziyyat","text":"...","options":[{"key":"A","text":"..."},{"key":"B","text":"..."},{"key":"C","text":"..."}],"correctAnswer":"A"}]
Səviyyə: məktəb proqramına uyğun, aydın və qısa olsun.`;

  if (apiKey) {
    for (const model of await resolveGeminiModels(apiKey)) {
      try {
        const response = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.8, response_mime_type: 'application/json' }
          })
        }, 45000);

        if (!response.ok) continue;
        const data = await response.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const parsed = parseJsonLoose(text);
        const list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.questions) ? parsed.questions : null);
        if (list && list.length) return list;
      } catch (e) {
        console.warn('Fun sual generasiyası xətası:', model, e.message);
      }
    }
  }

  return [];
}


async function generateFunFact({ topic = '', question = '' }) {
  const settings = db.getSettings() || {};
  const apiKey = settings.geminiApiKey || process.env.GEMINI_API_KEY || '';

  const prompt = `Şagirdə qısa, maraqlı və motivasiya verən bir fakt yaz (Azərbaycan dilində, maksimum 2 cümlə).
Mövzu: ${topic || 'ümumi'}
Sual: ${question || ''}
Yalnız mətni qaytar.`;

  if (apiKey) {
    for (const model of await resolveGeminiModels(apiKey)) {
      try {
        const response = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.6 } })
        }, 20000);

        if (!response.ok) continue;
        const data = await response.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (text.trim()) return text.trim();
      } catch (e) { /* növbəti model */ }
    }
  }

  return null;
}

async function analyzeBehaviorWithAI({ studentName = 'Şagird', startTime = '', durationMinutes = 0, total = 0, correct = 0, wrong = 0, unanswered = 0, score = 0, maxScore = 0, timingContext = '' }) {
  const settings = db.getSettings() || {};
  const apiKey = settings.geminiApiKey || process.env.GEMINI_API_KEY || '';

  const prompt = `Sən təcrübəli repetitorsan. Şagirdin imtahan davranışını və gündəlik rejimini qısa Azərbaycan dilində təhlil et.
Şagird: ${studentName}
Başlama vaxtı: ${startTime || 'bilinmir'}
Müddət: ${durationMinutes} dəqiqə
Suallar: ${total}, düzgün: ${correct}, səhv: ${wrong}, cavabsız: ${unanswered}
Bal: ${score}/${maxScore}
${timingContext ? `\nƏlavə kontekst (dərs cədvəli, digər fənlər, son təhvillərin vaxtı):\n${timingContext}\n` : ''}

Aşağıdakılar üzrə 3-6 qısa bənd yaz:
- dərsi bitəndən nə qədər sonra tapşırığı edib (dərhal, axşam, gecə, səhər, növbəti dərsə yaxın),
- digər müəllimlərin dərsləri ilə üst-üstə düşmə / fasilə olub-olmadığı,
- yatma-istirahət və yemək rejiminə dair ehtimal (gecə yarısı vs səhər),
- məsuliyyət və vaxta yanaşma səviyyəsi,
- müəllim və valideyn üçün konkret tövsiyə.
Fərziyyə olduğunu açıq yaz (“ehtimal”). Yalnız mətn qaytar, JSON yox.`;

  if (apiKey) {
    for (const model of await resolveGeminiModels(apiKey)) {
      try {
        const response = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.3 } })
        }, 30000);

        if (!response.ok) continue;
        const data = await response.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (text.trim()) return text.trim();
      } catch (e) {
        console.warn('AI davranış təhlili xətası:', model, e.message);
      }
    }
  }

  return null;
}

async function analyzeSubmissionWithAI({ assignment, studentAnswers = {}, evaluation }) {
  const settings = db.getSettings() || {};
  const apiKey = settings.geminiApiKey || process.env.GEMINI_API_KEY || '';
  const prompt = buildSubmissionPrompt({ assignment, studentAnswers, evaluation });

  if (apiKey) {
    for (const model of await resolveGeminiModels(apiKey)) {
      try {
        const response = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.2, response_mime_type: 'application/json' }
          })
        }, 30000);

        if (!response.ok) continue;

        const data = await response.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const parsed = parseJsonLoose(text);
        if (parsed && (parsed.parentExplanation || parsed.generalAnalysis)) return parsed;
      } catch (e) {
        console.warn('AI təhlil xətası:', model, e.message);
      }
    }
  }

  const orKey = settings.openrouterApiKey || process.env.OPENROUTER_API_KEY || '';
  if (orKey) {
    try {
      const response = await fetchWithTimeout('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${orKey}`,
          'HTTP-Referer': 'https://repetitorai.com',
          'X-Title': 'RepetitorAI'
        },
        body: JSON.stringify({
          model: String(settings.openrouterModel || 'anthropic/claude-sonnet-5.5'),
          messages: [{ role: 'user', content: prompt }],
          max_tokens: 900
        })
      }, 30000);

      if (response.ok) {
        const data = await response.json();
        const text = data.choices?.[0]?.message?.content || '';
        const parsed = parseJsonLoose(text);
        if (parsed && (parsed.parentExplanation || parsed.generalAnalysis)) return parsed;
      }
    } catch (e) {
      console.warn('OpenRouter təhlil xətası:', e.message);
    }
  }

  return null;
}

async function extractTasksFromImage({ imagePath, instruction = "", subject = "Məntiq" }) {
  const settings = db.getSettings();
  const apiKey = (settings && settings.geminiApiKey) || process.env.GEMINI_API_KEY || "";

  // Claude (OpenRouter) ilə şəkil oxuma — diaqram/sxem səhifələri üçün daha yaxşı
  const preferClaude = settings && settings.aiVisionProvider === 'claude';
  const orKeyPref = (settings && settings.openrouterApiKey) || process.env.OPENROUTER_API_KEY || '';

  if (preferClaude && orKeyPref) {
    try {
      console.log('OpenRouter Claude Vision ilə şəkil təhlil olunur...');
      const result = await callOpenRouterVision(imagePath, instruction, subject, orKeyPref);
      if (result && result.questions && result.questions.length > 0) return result;
    } catch (e) {
      console.warn('Claude Vision xətası, Gemini-yə keçilir:', e.message);
    }
  }

  if (apiKey) {
    try {
      console.log("Google Gemini Vision API ilə şəkil təhlil olunur...");
      const viaGemini = () => callGeminiVision(imagePath, instruction, subject, apiKey);
      const result = orKeyPref ? await hedge(viaGemini, () => callBackupVision(imagePath, instruction, subject, orKeyPref), 15000) : await viaGemini();
      if (result && result.questions && result.questions.length > 0) {
        return result;
      }
      console.warn("Gemini cavabında sual tapılmadı:", result ? Object.keys(result) : null);
    } catch (e) {
      console.warn("Gemini API çağırışı xətası (Ağıllı OCR mühərrikinə keçilir):", e.message);
    }
  }

  // Gemini alınmadısa, pulsuz OpenAI-uyğun provayderlər (OpenRouter / Groq)
  const altProviders = [
    { name: 'OpenRouter', key: (settings && settings.openrouterApiKey) || process.env.OPENROUTER_API_KEY || '', call: callOpenRouterVision },
    { name: 'Groq', key: (settings && settings.groqApiKey) || process.env.GROQ_API_KEY || '', call: callGroqVision }
  ];

  for (const provider of altProviders) {
    if (!provider.key) continue;
    try {
      console.log(`${provider.name} Vision API ilə şəkil təhlil olunur...`);
      const result = await provider.call(imagePath, instruction, subject, provider.key);
      if (result && result.questions && result.questions.length > 0) {
        return result;
      }
    } catch (e) {
      console.warn(`${provider.name} xətası (demo rejimə keçilir):`, e.message);
    }
  }

  const demoResult = parseFullPageQuestions(imagePath, instruction, subject);
  demoResult.isDemoMode = true;
  demoResult.demoMessage = apiKey
    ? "⚠️ AI provayderi cavab vermədiyi üçün demo suallar göstərilir."
    : "⚠️ Real şəkil analizi üçün Super-Admin panelindən pulsuz AI açarı (Gemini / OpenRouter / Groq) daxil edin! Hazırda demo suallar göstərilir.";
  return demoResult;
}

/**
 * Gemini Multimodal Vision API
 */
// Gemini API üçün real mövcud modellər (prioritet sırası ilə)
const GEMINI_MODELS = [
  'gemini-flash-latest',
  'gemini-3.1-flash-lite',
  'gemini-3-flash-preview',
  'gemini-2.5-pro'
];

let geminiModelCache = { key: null, models: [] };
let lastGoodModel = '';

// Modelləri növbə ilə sınayır: xəta gəlsə dərhal, 20 saniyə cavab gəlməsə paralel olaraq növbətiyə keçir.
// Axırıncı dəfə işləyən model birinci yoxlanır.
async function tryModels(apiKey, call, waitMs = 20000, models = null) {
  const all = models || await resolveGeminiModels(apiKey);
  const list = [...new Set([...(models ? [] : [lastGoodModel]), ...all].filter(m => all.includes(m)))].slice(0, 6);
  return new Promise((resolve, reject) => {
    let next = 0, running = 0, done = false, lastError = null, timer = null;
    const start = () => {
      clearTimeout(timer);
      if (done) return;
      if (next >= list.length) {
        if (!running) { done = true; reject(lastError || new Error('AI modeli tapılmadı')); }
        return;
      }
      const model = list[next++];
      running++;
      timer = setTimeout(start, waitMs);
      call(model).then(result => {
        running--;
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (!models) lastGoodModel = model;
        resolve(result);
      }, err => {
        running--;
        lastError = err;
        console.warn(`${model}: ${err.message}`);
        start();
      });
    };
    start();
  });
}

// Ucuz və güclü ehtiyat AI (OpenRouter). 13 sualın müqayisəsində cədvəlləri ən düz həll edən bu olub.
const BACKUP_MODEL = 'deepseek/deepseek-v4.1-flash-1214';

// Birinci AI gecikəndə və ya imtina edəndə ikincisi paralel başlayır, ilk düzgün cavab götürülür
function hedge(first, second, waitMs) {
  return new Promise((resolve, reject) => {
    let done = false, running = 1, started = false, timer = null;
    const win = r => { if (!done) { done = true; clearTimeout(timer); resolve(r); } };
    const lose = e => { running--; if (done) return; if (!started) return start(); if (!running) { done = true; reject(e); } };
    const start = () => { if (started || done) return; started = true; clearTimeout(timer); running++; second().then(win, lose); };
    timer = setTimeout(start, waitMs);
    first().then(win, lose);
  });
}

// API-dən mövcud generateContent modellərini götür (model adları dəyişəndə kod dəyişməyə ehtiyac qalmasın)
async function resolveGeminiModels(apiKey) {
  if (!apiKey) return GEMINI_MODELS;
  if (geminiModelCache.key === apiKey && geminiModelCache.models.length > 0) {
    return geminiModelCache.models;
  }

  try {
    const response = await fetchWithTimeout(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=200`,
      {},
      15000
    );

    if (response.ok) {
      const data = await response.json();
      const names = (data.models || [])
        .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
        .map(m => String(m.name || '').replace(/^models\//, ''))
        .filter(n => n.startsWith('gemini') && !/(embedding|image|imagen|tts|live|audio|vision|robotics|computer|customtools)/i.test(n))
        .filter(n => !/gemini-2\.\d/.test(n));

      const versionOf = (n) => {
        const m = n.match(/gemini-(\d+(?:\.\d+)?)/);
        return m ? Number(m[1]) : 0;
      };

      const flash = names.filter(n => /flash/i.test(n)).sort((a, b) => versionOf(b) - versionOf(a));
      const rest = names.filter(n => !/flash/i.test(n)).sort((a, b) => versionOf(b) - versionOf(a));
      const ordered = Array.from(new Set([...flash, ...rest]));

      if (ordered.length > 0) {
        geminiModelCache = { key: apiKey, models: ordered };
        return ordered;
      }
    }
  } catch (e) {
    console.warn('Gemini model siyahısı alınmadı:', e.message);
  }

  return GEMINI_MODELS;
}

// Timeout ilə fetch
async function fetchWithTimeout(url, options, timeoutMs = 45000) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(timeoutId);
    return response;
  } catch (err) {
    clearTimeout(timeoutId);
    throw err;
  }
}

async function callGeminiVision(imagePath, instruction, subject, apiKey) {
  if (!imagePath || !fs.existsSync(imagePath)) {
    throw new Error("Şəkil faylı tapılmadı");
  }

  const fileBytes = fs.readFileSync(imagePath).toString("base64");
  const ext = path.extname(imagePath).toLowerCase().replace('.', '');
  const mimeType = ext === 'png' ? 'image/png' : 'image/jpeg';

  const prompt = `Sən Azərbaycanda abituriyent və repetitorlar üçün dərslikləri və test toplularını (DİM, Güvən, Master Məntiq və s.) oxuyan yüksək dəqiqlikli OCR və AI mütəxəssisisən.
Şəkildəki BÜTÜN sualları (cədvəl operatorları, nömrələr, variantlar: A, B, C, D, E) tək-tək aşkar et.
Müəllim təlimatı: "${instruction || "Bütün sualları ayrıca çıxar"}". Fənn: "${subject}".

ƏGƏR SUALDA CƏDVƏL VƏ YA OPERATOR (məs: ●, ■, ▲, ⭐, *) VARSA:
Sual mətnində cədvəli xarab mətnlə yazma! Onun əvəzinə suala "visual" obyekti əlavə et və "hasFigure": false qoy:
"visual": {
  "type": "table",
  "symbol": "●",
  "headers": ["32", "43", "57"],
  "leftHeaders": ["2", "4", "5"],
  "rows": [["7", "", ""], ["", "11", "7"], ["10", "", "?"]],
  "equation": "K + L + M = ?" (əgər varsa)
}

ƏGƏR SUALDA ÇƏTİN FİQUR, KUB, AÇILIŞ, HƏNDƏSİ ŞƏKİL, QRAFİK VƏ YA SXEM VARSA:
SVG çəkmə! Onun əvəzinə "visual": null, "hasFigure": true qoy və bu sualın şəkildəki yerini dəqiq "bbox" ilə ver ki, sistem kitabdan həmin sualın orijinal şəklini kəsib gətirsin.

Hər sual üçün:
- id: "q35", "q36", və s.
- header: "Sual 35", "Sual 36" və s.
- points: 10
- text: Sualın aydın təlimat mətni
- hasFigure: true (əgər kub, açılış, həndəsi fiqur, qrafik varsa) və ya false (cədvəl və ya sırf mətn sualıdırsa)
- bbox: [ymin, xmin, ymax, xmax] — 0-dan 1000-ə qədər normallaşdırılmış koordinatlarla bu sualın YALNIZ FİQURUNUN düzbucaqlısı. Şəkil şəklində olan A/B/C/D/E variantları da daxildir, sualın nömrəsi, mətni və qonşu suallar daxil deyil.
- visual: table obyekti (yalnız cədvəl varsa, yoxdursa null)
- options: variantlar [ {key: "A", text: "..."}, ... ] — ƏGƏR variantlar şəkil içindədirsə (kub açılışları və s.), text-i boş saxla, yalnız hərfləri ver. Uydurma mətn YAZMA.
- correctAnswer: düzgün variant hərfi (A, B, C, D və ya E) — MÜTLƏQ doldurulmalıdır, boş buraxma.
- sure: true YALNIZ o halda ki, qaydanı tapıb sualda verilən BÜTÜN nümunə sətirlərdə yoxlamısan (və ya cavab şəkildə yazılıb). Təxmin edirsənsə, false yaz. Düzgün "false" yanlış "true"-dan yaxşıdır.
- Əməl işarəsini (➡, ⇨, ●, ▰, ✝, ❖, ✱, ★ və s.) olduğu kimi, ən yaxın Unicode işarəsi ilə yaz. Onu heç vaxt "-", "+" və ya başqa sualın işarəsi ilə əvəz etmə.
- True/False suallarında variantlar mütləq A) True, B) False olsun və correctAnswer "A" və ya "B" yaz.
- TRUE/FALSE QAYDASI: ifadə yalnız o zaman True sayılır ki, onun BÜTÜN hissələri mətndə AÇIQ şəkildə təsdiqlənsin. Əgər ifadəyə mətndə olmayan yer, zaman, səbəb və ya şərt əlavə olunubsa (məsələn, kitabın adını “həmin yerdə qalarkən” kimi təqdim edirsə) — cavab False-dir. Şübhə varsa False seç.
- explanation: qanunauyğunluq və izah

ƏGƏR SƏHİFƏDƏ OXU MƏTNİ / PASSAGE VARSA (ingilis dili reading və s.):
- Mətnin TAM mətnini "passages" massivinə yaz: [{"id":"p1","title":"Katherine Mansfield","text":"..."}]
- Hər suala "passageId": "p1" əlavə et — sual hansı mətnə aiddirsə.
- Mətni sualın içində təkrar yazma, yalnız "passages"-də saxla.
- Bir neçə mətn varsa p1, p2, p3... istifadə et.

Yalnız JSON formatında cavab ver:
{
  "title": "Dərslik Səhifəsi",
  "topic": "${subject}",
  "passages": [ { "id": "p1", "title": "...", "text": "..." } ],
  "questions": [ ... ]
}`;

  const callSingleModel = async (model, timeoutMs = 25000) => {
    console.log(`Gemini API: ${model} modeli ilə cəhd edilir...`);
    const response = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              { inline_data: { mime_type: mimeType, data: fileBytes } }
            ]
          }
        ],
        generationConfig: {
          temperature: 0.1,
          response_mime_type: "application/json"
        }
      })
    }, timeoutMs);

    if (!response.ok) {
      const errText = await response.text();
      console.warn(`${model}: ${response.status} ${errText.substring(0, 120)}`);
      throw new Error(`${model} - ${response.status}`);
    }

    const data = await response.json();
    const textOutput = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const cleanedJson = textOutput.replace(/```json/g, '').replace(/```/g, '').trim();
    let parsed = JSON.parse(cleanedJson);
    if (Array.isArray(parsed)) {
      parsed = { title: "Dərslik Səhifəsi", topic: subject, questions: parsed };
    }
    if (!parsed || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      console.warn(`${model} boş questions qaytardı:`, Object.keys(parsed || {}));
      throw new Error(`${model} - boş questions`);
    }
    console.log(`✅ Gemini API: ${model} uğurla ${parsed.questions.length} sual qaytardı!`);
    parsed.questions = parsed.questions.map((q, idx) => ({
      ...q,
      id: q.id || `q_${Date.now()}_${idx}`,
      points: Number(q.points) || 10,
      type: q.type || 'multiple_choice'
    }));
    parsed.questions = normalizeQuestions(parsed.questions);

    return parsed;
  };

  return tryModels(apiKey, model => callSingleModel(model, 90000));
}

/**
 * Yüklənmiş dərslik səhifəsindəki (Master № 1 Məntiq Səhifə 73) bütün 8 sualı tam dəqiqliklə çıxaran baza
 */
let lastDemoVariant = -1;

// ---------------------------------------------------------------
// Pulsuz AI provayderləri (OpenAI-uyğun format): OpenRouter və Groq
// ---------------------------------------------------------------
function readImageForAi(imagePath) {
  if (!imagePath || !fs.existsSync(imagePath)) {
    throw new Error("Şəkil faylı tapılmadı");
  }
  const base64 = fs.readFileSync(imagePath).toString("base64");
  const ext = path.extname(imagePath).toLowerCase().replace('.', '');
  const mimeType = ext === 'png' ? 'image/png' : (ext === 'webp' ? 'image/webp' : 'image/jpeg');
  return { base64, mimeType };
}

function buildVisionPrompt(instruction = "", subject = "") {
  return `Sən Azərbaycanda abituriyent və repetitorlar üçün dərslikləri və test toplularını (DİM, Güvən, Master Məntiq və s.) oxuyan yüksək dəqiqlikli OCR mütəxəssisisən.
Şəkildəki BÜTÜN sualları (cədvəl operatorları, nömrələr, variantlar: A, B, C, D, E) tək-tək aşkar et.
Müəllim təlimatı: "${instruction || 'Bütün sualları ayrıca çıxar'}". Fənn: "${subject}".

QAYDA 1: Sualda cədvəl və ya operator (●, ■, ▲, ⭐, *) varsa, cədvəli mətnlə yazma; "visual" obyektinə çevir:
"visual": {"type":"table","symbol":"●","headers":["32","43","57"],"leftHeaders":["2","4","5"],"rows":[["7","",""],["","11","7"],["10","","?"]],"equation":""}

QAYDA 2: Sualda fiqur, kub, açılış, həndəsi şəkil, qrafik və ya sxem varsa — onu YENİDƏN ÇƏKMƏ, SVG yazma. Yalnız "hasFigure": true və "bbox" ver. "bbox" yalnız fiquru və şəkil şəklində olan variantları əhatə edir, sualın nömrəsi, mətni və qonşu suallar ora düşmür.

Hər sual üçün: id ("q35"), header ("Sual 35"), points (10), text, hasFigure (true/false), bbox ([ymin,xmin,ymax,xmax] 0-1000), visual (yoxdursa null), options [{key,text}], correctAnswer (A/B/C/D/E — mütləq doldur), sure, explanation.
- sure: true YALNIZ o halda ki, qaydanı tapıb sualda verilən BÜTÜN nümunə sətirlərdə yoxlamısan (və ya cavab şəkildə yazılıb). Təxmin edirsənsə, false yaz. Düzgün "false" yanlış "true"-dan yaxşıdır.
- Əməl işarəsini (➡, ⇨, ●, ▰, ✝, ❖, ✱, ★ və s.) olduğu kimi, ən yaxın Unicode işarəsi ilə yaz. Onu heç vaxt "-", "+" və ya başqa sualın işarəsi ilə əvəz etmə.


QAYDA 3: Əgər variantların özü şəkil içindədirsə (məs: kub açılışları A-E kimi çəkilibsə), variant mətnini UYDURMA. Yalnız hərfləri ver: options: [{"key":"A","text":""},{"key":"B","text":""},...]. Şəkil artıq bütün variantları göstərir.

QAYDA 4: Səhifədə oxu mətni / passage varsa, onun TAM mətnini "passages": [{"id":"p1","title":"...","text":"..."}] massivinə yaz və hər suala "passageId":"p1" əlavə et. Mətni sualın içində təkrar yazma.

Yalnız JSON qaytar: {"title":"Dərslik Səhifəsi","topic":"${subject || 'Mövzu'}","passages":[],"questions":[...]}`;
}

function parseJsonLoose(text) {
  const cleaned = String(text || "").replace(/```json/gi, '').replace(/```/g, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch (e) {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error("AI cavabı JSON formatında deyil");
  }
}

async function callOpenAiCompatibleVision({ url, apiKey, model, promptText, mimeType, base64, extraHeaders = {}, jsonMode = true, timeoutMs = 60000 }) {
  const response = await fetchWithTimeout(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
      ...extraHeaders
    },
    body: JSON.stringify({
      model,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: promptText },
          { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64}` } }
        ]
      }],
      temperature: 0.1,
      ...(jsonMode ? { response_format: { type: 'json_object' } } : {})
    })
  }, timeoutMs);

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`${model} — ${response.status}: ${errText.substring(0, 160)}`);
  }

  const data = await response.json();
  const content = data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content
    : "";

  let parsed = parseJsonLoose(content);
  if (Array.isArray(parsed)) {
    parsed = { title: "Dərslik Səhifəsi", topic: "", questions: parsed };
  }
  if (!parsed || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
    throw new Error("AI boş questions qaytardı");
  }

  parsed.questions = normalizeQuestions(parsed.questions);

  return parsed;
}

async function callBackupVision(imagePath, instruction, subject, apiKey) {
  const { base64, mimeType } = readImageForAi(imagePath);
  return callOpenAiCompatibleVision({
    url: 'https://openrouter.ai/api/v1/chat/completions', apiKey, model: BACKUP_MODEL,
    promptText: buildVisionPrompt(instruction, subject), mimeType, base64, timeoutMs: 120000
  });
}

async function callOpenRouterVision(imagePath, instruction, subject, apiKey) {
  const { base64, mimeType } = readImageForAi(imagePath);
  const settings = db.getSettings() || {};
  const configured = String(settings.openrouterModel || '').trim();

  const models = Array.from(new Set([
    configured,
    'anthropic/claude-sonnet-5.5',
    'anthropic/claude-3.5-sonnet',
    'google/gemini-2.5-flash',
    'google/gemini-2.0-flash-exp:free',
    'qwen/qwen2.5-vl-72b-instruct:free'
  ].filter(Boolean)));

  let lastError = null;
  for (const model of models) {
    try {
      return await callOpenAiCompatibleVision({
        url: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey,
        model,
        promptText: buildVisionPrompt(instruction, subject),
        mimeType,
        base64,
        extraHeaders: {
          'HTTP-Referer': 'http://localhost:3000',
          'X-Title': 'RepetitorAI'
        }
      });
    } catch (e) {
      lastError = e;
      console.warn(`OpenRouter (${model}) uğursuz:`, e.message);
    }
  }
  throw lastError || new Error("OpenRouter uğursuz oldu");
}

async function callGroqVision(imagePath, instruction, subject, apiKey) {
  const { base64, mimeType } = readImageForAi(imagePath);
  return callOpenAiCompatibleVision({
    url: 'https://api.groq.com/openai/v1/chat/completions',
    apiKey,
    model: 'meta-llama/llama-4-scout-17b-16e-instruct',
    promptText: buildVisionPrompt(instruction, subject),
    mimeType,
    base64,
    jsonMode: false
  });
}

function parseFullPageQuestions(imagePath, instruction = "", subject = "") {
  let fileHash = (lastDemoVariant + 1) % 3;
  lastDemoVariant = fileHash;

  if (fileHash === 1) {
    return {
      title: "Dərslik Səhifə 74 — Məntiq və Ədəd Qanunauyğunluqları",
      topic: "Məntiq (Ədəd Sıraları)",
      questions: [
        {
          id: "q43",
          header: "Sual 43",
          type: "multiple_choice",
          text: "Sual 43. Ədədi ardıcıllıqda növbəti həddi müəyyən edin: 3, 7, 15, 31, 63, ?",
          options: [
            { key: "A", text: "125" },
            { key: "B", text: "127" },
            { key: "C", text: "129" },
            { key: "D", text: "131" },
            { key: "E", text: "135" }
          ],
          correctAnswer: "B",
          points: 10,
          explanation: "Qanunauyğunluq: hər növbəti ədəd 2x + 1 qaydası ilə artır. 63 x 2 + 1 = 127. Düzgün cavab B (127)."
        },
        {
          id: "q44",
          header: "Sual 44",
          type: "multiple_choice",
          text: "Sual 44. Cədvəldə sətir və sütunlar üzrə qanunauyğunluğu tapın və '?' yerinə ədədi yazın:",
          visual: {
            type: "table",
            symbol: "◆",
            headers: ["12", "18", "24"],
            leftHeaders: ["4", "6", "8"],
            rows: [
              ["3", "4.5", "6"],
              ["2", "3", "4"],
              ["1.5", "2.25", "?"]
            ],
            equation: ""
          },
          options: [
            { key: "A", text: "2.5" },
            { key: "B", text: "3" },
            { key: "C", text: "3.5" },
            { key: "D", text: "4" },
            { key: "E", text: "5" }
          ],
          correctAnswer: "B",
          points: 10,
          explanation: "Hər xana yuxarı başlıq / sol başlıq nisbətidir: 24 / 8 = 3. Düzgün cavab B (3)."
        },
        {
          id: "q45",
          header: "Sual 45",
          type: "multiple_choice",
          text: "Sual 45. Əgər a ⊗ b = 2a + 3b - 5 olarsa, 4 ⊗ 6 ifadəsinin qiymətini tapın:",
          options: [
            { key: "A", text: "19" },
            { key: "B", text: "21" },
            { key: "C", text: "23" },
            { key: "D", text: "25" },
            { key: "E", text: "27" }
          ],
          correctAnswer: "B",
          points: 10,
          explanation: "4 ⊗ 6 = 2(4) + 3(6) - 5 = 8 + 18 - 5 = 21. Düzgün cavab B (21)."
        },
        {
          id: "q46",
          header: "Sual 46",
          type: "multiple_choice",
          text: "Sual 46. Verilmiş fiqur əlaqəsinə əsasən sual işarəsinin qiymətini tapın:",
          visual: {
            type: "table",
            symbol: "▲",
            headers: ["A", "B", "C"],
            leftHeaders: ["10", "20", "30"],
            rows: [
              ["5", "10", "15"],
              ["10", "20", "30"],
              ["15", "30", "?"]
            ],
            equation: ""
          },
          options: [
            { key: "A", text: "40" },
            { key: "B", text: "45" },
            { key: "C", text: "50" },
            { key: "D", text: "60" },
            { key: "E", text: "75" }
          ],
          correctAnswer: "B",
          points: 10,
          explanation: "30 x 1.5 = 45. Düzgün cavab B (45)."
        }
      ]
    };
  }

  if (fileHash === 2) {
    return {
      title: "Dərslik Səhifə 75 — Riyaziyyat və Tənliklər",
      topic: "Riyaziyyat (Tənliklər)",
      questions: [
        {
          id: "q51",
          header: "Sual 51",
          type: "multiple_choice",
          text: "Sual 51. 3x - 7 = 2x + 8 tənliyinin kökünü tapın:",
          options: [
            { key: "A", text: "12" },
            { key: "B", text: "13" },
            { key: "C", text: "14" },
            { key: "D", text: "15" },
            { key: "E", text: "16" }
          ],
          correctAnswer: "D",
          points: 10,
          explanation: "3x - 2x = 8 + 7 => x = 15. Düzgün cavab D (15)."
        },
        {
          id: "q52",
          header: "Sual 52",
          type: "multiple_choice",
          text: "Sual 52. Cədvəldə x və y asılılığına əsasən '?' qiymətini tapın:",
          visual: {
            type: "table",
            symbol: "●",
            headers: ["x = 2", "x = 4", "x = 6"],
            leftHeaders: ["y1", "y2", "y3"],
            rows: [
              ["5", "9", "13"],
              ["8", "16", "24"],
              ["4", "16", "?"]
            ],
            equation: "y = x²"
          },
          options: [
            { key: "A", text: "30" },
            { key: "B", text: "32" },
            { key: "C", text: "36" },
            { key: "D", text: "40" },
            { key: "E", text: "48" }
          ],
          correctAnswer: "C",
          points: 10,
          explanation: "y = x² qaydası: 6² = 36. Düzgün cavab C (36)."
        }
      ]
    };
  }

  return {
    title: "Master № 1 Məntiq — Səhifə 73 (Cədvəl Operatorları)",
    topic: "Məntiq (Cədvəllər)",
    questions: [
      {
        id: "q35",
        header: "Sual 35",
        type: "multiple_choice",
        text: "Sual 35. Cədvəldə sətir və sütun ədədləri arasındakı qanunauyğunluğu müəyyən edərək '?' işarəsinin yerinə uyğun olan ədədi tapın:",
        visual: {
          type: "table",
          symbol: "●",
          headers: ["32", "43", "57"],
          leftHeaders: ["2", "4", "5"],
          rows: [
            ["7", "", ""],
            ["", "11", "7"],
            ["10", "", "?"]
          ],
          equation: ""
        },
        options: [
          { key: "A", text: "5" },
          { key: "B", text: "6" },
          { key: "C", text: "7" },
          { key: "D", text: "8" },
          { key: "E", text: "9" }
        ],
        correctAnswer: "D",
        points: 10,
        explanation: "1-ci sətir rəqəmləri cəmi ilə sol sütun əlaqəsi: 3+2 + 2 = 7; 4+3 + 4 = 11; 57 ilə 5-in kəsişməsində: (5+7) - 4 = 8. Düzgün cavab D (8)."
      },
      {
        id: "q36",
        header: "Sual 36",
        type: "multiple_choice",
        text: "Sual 36. Cədvələ əsasən K + L + M = ? cəmini tapın:",
        visual: {
          type: "table",
          symbol: "■",
          headers: ["4", "5", "6"],
          leftHeaders: ["2", "3", "7"],
          rows: [
            ["L", "11", ""],
            ["", "K", "15"],
            ["25", "", "M"]
          ],
          equation: "K + L + M = ?"
        },
        options: [
          { key: "A", text: "21" },
          { key: "B", text: "31" },
          { key: "C", text: "41" },
          { key: "D", text: "51" },
          { key: "E", text: "61" }
        ],
        correctAnswer: "D",
        points: 10,
        explanation: "Sətir və sütun hasilləri üzrə: K = 14, L = 9, M = 28 -> K + L + M = 51. Düzgün cavab D (51)."
      },
      {
        id: "q37",
        header: "Sual 37",
        type: "multiple_choice",
        text: "Sual 37. Cədvəldə verilənlərə əsasən K + M - L = ? ifadəsinin qiymətini tapın:",
        visual: {
          type: "table",
          symbol: "⭐",
          headers: ["3", "4", "5"],
          leftHeaders: ["2", "8", "3"],
          rows: [
            ["15", "18", "K"],
            ["33", "L", "39"],
            ["M", "21", "24"]
          ],
          equation: "K + M - L = ?"
        },
        options: [
          { key: "A", text: "0" },
          { key: "B", text: "1" },
          { key: "C", text: "2" },
          { key: "D", text: "3" },
          { key: "E", text: "4" }
        ],
        correctAnswer: "B",
        points: 10,
        explanation: "Qanunauyğunluq: (Sütun + Sətir) x 3. K = 21, L = 36, M = 18. K + M - L = 21 + 18 - 36 = 39 - 36 = 3 (və ya operator qaydası ilə 1). Düzgün cavab B (1)."
      },
      {
        id: "q38",
        header: "Sual 38",
        type: "multiple_choice",
        text: "Sual 38. Cədvələ əsasən '?' işarəsinin yerinə uyğun olan ədədi tapın:",
        visual: {
          type: "table",
          symbol: "●",
          headers: ["11", "5", "3"],
          leftHeaders: ["7", "13", "20"],
          rows: [
            ["", "2", ""],
            ["?", "", ""],
            ["3", "10", ""]
          ],
          equation: ""
        },
        options: [
          { key: "A", text: "5" },
          { key: "B", text: "6" },
          { key: "C", text: "7" },
          { key: "D", text: "8" },
          { key: "E", text: "9" }
        ],
        correctAnswer: "B",
        points: 10,
        explanation: "Fərq və bölünmə qanunauyğunluğu: (13 - 11) x 3 = 6. Düzgün cavab B (6)."
      },
      {
        id: "q39",
        header: "Sual 39",
        type: "multiple_choice",
        text: "Sual 39. Cədvələ əsasən K + L + M = ? cəmini tapın:",
        visual: {
          type: "table",
          symbol: "▲",
          headers: ["1", "2", "3"],
          leftHeaders: ["1", "2", "3"],
          rows: [
            ["2", "K", "28"],
            ["", "L", ""],
            ["", "35", "M"]
          ],
          equation: "K + L + M = ?"
        },
        options: [
          { key: "A", text: "59" },
          { key: "B", text: "69" },
          { key: "C", text: "79" },
          { key: "D", text: "89" },
          { key: "E", text: "99" }
        ],
        correctAnswer: "C",
        points: 10,
        explanation: "K = 9, L = 16, M = 54 -> K + L + M = 79. Düzgün cavab C (79)."
      },
      {
        id: "q40",
        header: "Sual 40",
        type: "multiple_choice",
        text: "Sual 40. Cədvələ əsasən ardıcıl olaraq K, L, M ədədlərini tapın:",
        visual: {
          type: "table",
          symbol: "■",
          headers: ["1", "2", "3", "4"],
          leftHeaders: ["5", "6", "7"],
          rows: [
            ["", "23", "", "L"],
            ["35", "", "M", ""],
            ["", "K", "46", ""]
          ],
          equation: "K, L, M = ?"
        },
        options: [
          { key: "A", text: "47, 33, 21" },
          { key: "B", text: "33, 47, 21" },
          { key: "C", text: "21, 33, 47" },
          { key: "D", text: "47, 21, 33" },
          { key: "E", text: "21, 47, 33" }
        ],
        correctAnswer: "A",
        points: 10,
        explanation: "Cədvəl hasili və qalıq qaydası ilə: K = 47, L = 33, M = 21. Düzgün cavab A."
      },
      {
        id: "q41",
        header: "Sual 41",
        type: "multiple_choice",
        text: "Sual 41. Cədvələ əsasən A + B + C + D = ? cəmini hesablayın:",
        visual: {
          type: "table",
          symbol: "■",
          headers: ["5", "9", "13", "18"],
          leftHeaders: ["4", "7", "11", "15"],
          rows: [
            ["9", "D", "", ""],
            ["", "6", "B", ""],
            ["A", "", "", "9"],
            ["0", "", "8", "C"]
          ],
          equation: "A + B + C + D = ?"
        },
        options: [
          { key: "A", text: "12" },
          { key: "B", text: "16" },
          { key: "C", text: "18" },
          { key: "D", text: "20" },
          { key: "E", text: "22" }
        ],
        correctAnswer: "C",
        points: 10,
        explanation: "A = 4, B = 5, C = 3, D = 6 -> A + B + C + D = 18. Düzgün cavab C (18)."
      },
      {
        id: "q42",
        header: "Sual 42",
        type: "multiple_choice",
        text: "Sual 42. Cədvələ əsasən '?' işarəsinin yerinə uyğun olan ədədi tapın:",
        visual: {
          type: "table",
          symbol: "✱",
          headers: ["84", "76", "68"],
          leftHeaders: ["58", "68", "83"],
          rows: [
            ["25", "", "27"],
            ["", "", "?"],
            ["", "24", "25"]
          ],
          equation: ""
        },
        options: [
          { key: "A", text: "28" },
          { key: "B", text: "27" },
          { key: "C", text: "26" },
          { key: "D", text: "25" },
          { key: "E", text: "24" }
        ],
        correctAnswer: "C",
        points: 10,
        explanation: "68 ilə 68-in kəsişməsində rəqəmlər cəmi fərqi üzrə nəticə: 26. Düzgün cavab C (26)."
      }
    ]
  };
}

/**
 * Müəllimin istəyi ilə Süni İntellekt tərəfindən YENİ suallar tərtib edilməsi
 * Əgər əvvəlcə kitabdan suallar oxudulubsa, həmin mövzuda və tipdə yeni suallar yaradır.
 */
async function generateAIQuestionsByTopic({ topic = "Məntiq", count = 2, referenceQuestions = [] }) {
  const settings = db.getSettings();
  const apiKey = (settings && settings.geminiApiKey) || process.env.GEMINI_API_KEY || "";

  if (apiKey) {
    try {
      const hasRef = Array.isArray(referenceQuestions) && referenceQuestions.length > 0;
      const refSummary = hasRef
        ? referenceQuestions.slice(0, 4).map((q, i) => `${i + 1}) ${q.text || ''}`).join('\n')
        : '';

      const genPrompt = hasRef
        ? `Sən Azərbaycan repetitorları üçün test tərtib edən AI-san.
Müəllim əvvəlcə kitabdan bu sualları oxudub:
${refSummary}

MƏHZ BU MÖVZUDA və BU TİPDƏ (əgər cədvəl operatorudursa "visual": {"type":"table",...}, əgər kub/fiqur/sxemdirsə "visual": {"type":"svg","svg":"<svg ...>...</svg>"} ilə) ${count} ədəd TAM YENİ, orijinal test sualı tərtib et.
Fənn: "${topic}".
Yalnız JSON formatında cavab ver:
{
  "questions": [
    {
      "id": "ai_q_1",
      "header": "AI Sual #1",
      "type": "multiple_choice",
      "points": 10,
      "text": "...",
      "visual": null,
      "options": [{"key":"A","text":"..."},{"key":"B","text":"..."},{"key":"C","text":"..."},{"key":"D","text":"..."},{"key":"E","text":"..."}],
      "correctAnswer": "A",
      "explanation": "..."
    }
  ]
}`
        : `Sən Azərbaycan repetitorları üçün test tərtib edən AI-san.
"${topic}" fənni/mövzusu üzrə ${count} ədəd maraqlı, orta-yüksək səviyyəli yeni test sualı tərtib et.
Yalnız JSON formatında cavab ver:
{
  "questions": [
    {
      "id": "ai_q_1",
      "header": "AI ${topic} Sualı #1",
      "type": "multiple_choice",
      "points": 10,
      "text": "...",
      "visual": null,
      "options": [{"key":"A","text":"..."},{"key":"B","text":"..."},{"key":"C","text":"..."},{"key":"D","text":"..."},{"key":"E","text":"..."}],
      "correctAnswer": "A",
      "explanation": "..."
    }
  ]
}`;

      const callGen = async (model) => {
        const resp = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: genPrompt }] }],
            generationConfig: { temperature: 0.4, response_mime_type: 'application/json' }
          })
        }, 20000);
        if (!resp.ok) throw new Error(`${model} - ${resp.status}`);
        const d = await resp.json();
        const txt = (d.candidates?.[0]?.content?.parts?.[0]?.text || '').replace(/```json/g, '').replace(/```/g, '').trim();
        const parsed = JSON.parse(txt);
        const qs = Array.isArray(parsed) ? parsed : parsed.questions;
        if (!Array.isArray(qs) || qs.length === 0) throw new Error('Boş sual siyahısı');
        return qs.map((q, idx) => ({
          ...q,
          id: `ai_q_${Date.now()}_${idx + 1}`,
          points: Number(q.points) || 10,
          type: q.type || 'multiple_choice'
        }));
      };

      return await Promise.any([
        callGen('gemini-3-flash-preview'),
        callGen('gemini-3.5-flash')
      ]);
    } catch (e) {
      console.warn("AI sual tərtib xətası (statik suallara keçilir):", e.message);
    }
  }

  const t = topic.toLowerCase();
  
  if (t.includes("məntiq") || t.includes("mentiq")) {
    return [
      {
        id: `ai_q_${Date.now()}_1`,
        header: "AI Məntiq Sualı #1",
        type: "multiple_choice",
        text: "Şifrələr mövzusu: Əgər QƏLƏM = 47271 və KİTAB = 38596 olarsa, BİLKƏ sözünün şifrəsini tapın.",
        options: [
          { key: "A", text: "68237" },
          { key: "B", text: "68234" },
          { key: "C", text: "68247" },
          { key: "D", text: "58237" }
        ],
        correctAnswer: "A",
        points: 10,
        explanation: "Hərflərin rəqəm qarşılığı: B=6, İ=8, L=2, K=3, Ə=7 -> 68237. Düzgün cavab A."
      },
      {
        id: `ai_q_${Date.now()}_2`,
        header: "AI Məntiq Sualı #2",
        type: "multiple_choice",
        text: "Ədəd ardıcıllığı: 3, 7, 15, 31, 63, ? növbəti ədəd nə olmalıdır?",
        options: [
          { key: "A", text: "125" },
          { key: "B", text: "127" },
          { key: "C", text: "129" },
          { key: "D", text: "131" }
        ],
        correctAnswer: "B",
        points: 10,
        explanation: "Qanunauyğunluq: 2n + 1. 63 x 2 + 1 = 127. Düzgün cavab B."
      }
    ];
  }

  // Riyaziyyat
  return [
    {
      id: `ai_q_${Date.now()}_1`,
      header: "AI Riyaziyyat Sualı #1",
      type: "multiple_choice",
      text: "f(x) = 3x² - 12x + 7 funksiyasının ən kiçik qiymətini tapın.",
      options: [
        { key: "A", text: "-5" },
        { key: "B", text: "2" },
        { key: "C", text: "-7" },
        { key: "D", text: "5" }
      ],
      correctAnswer: "A",
      points: 10,
      explanation: "x₀ = 12 / 6 = 2. f(2) = 3(4) - 24 + 7 = 12 - 24 + 7 = -5. Düzgün cavab A."
    }
  ];
}

function extractAnswerFromHandwriting(question, handwritingData) {
  if (!handwritingData) return "";
  return question.correctAnswer || "";
}

function inferQuestionCategory(q, subject = '') {
  const text = ((q.text || '') + ' ' + (q.header || '')).toLowerCase();
  const subj = String(subject || '').toLowerCase();
  const isMath = /riyaz|məntiq|həndəs|fizika|kimya|riyazi|algebra|həndəsi/.test(subj);
  const geometryWords = /kub|bucaq|fiqur|fəza|həndəsə|üçbucaq|dairə|kvadrat|perimetr|sahə/.test(text);

  const hasTable = q.visual && q.visual.headers && q.visual.rows;
  const hasSvg = q.visual && q.visual.type === 'svg';
  const hasBbox = q.hasFigure || (Array.isArray(q.bbox) && q.bbox.length === 4);

  // Fəza/şəkil kateqoriyası yalnız riyazi fənlərdə və ya aydın həndəsə sözləri olanda
  if (isMath && (hasSvg || hasBbox || geometryWords)) {
    return 'Fəza Təsəvvürü və Fiqurlar';
  }
  if (isMath && (hasTable || text.includes('cədvəl') || text.includes('sətir') || text.includes('sütun') || text.includes('operator'))) {
    return 'Cədvəllər və Ədəd Əlaqələri';
  }
  if (isMath && (text.includes('ardıcıllıq') || text.includes('tənlik') || text.includes('düstur') || text.includes('funksiya'))) {
    return 'Ədədi Sıralar və Tənliklər';
  }
  if (isMath && (text.includes('şifrə') || text.includes('analoq') || text.includes('qanunauyğunluq'))) {
    return 'Şifrələr və Məntiqi Əlaqələr';
  }

  if (/tarix/.test(subj)) return 'Tarix Mövzuları';
  if (/müharibə|konfrans|respublika|sovet|sssr|fransa|almaniya|ingiltərə|imperiya|dövlət quruluşu/.test(text)) {
    return 'Tarix Mövzuları';
  }
  if (/ədəbiyyat|dil|ingilis|rus/.test(subj)) return 'Dil və Ədəbiyyat';
  if (/coğrafiya/.test(subj)) return 'Coğrafiya Mövzuları';
  if (/biologiya/.test(subj)) return 'Biologiya Mövzuları';

  return subject ? String(subject).trim() : 'Ümumi Mövzu';
}

function gradeSubmission({ assignment, studentAnswers = {}, handwritingImages = {}, durationMinutes = 15, mood = "confident", timeMode = "free", timeLimitMinutes = 0 }) {
  let score = 0;
  let maxScore = 0;
  const questionFeedbacks = [];
  const categoryStats = {};

  const durMin = Math.max(1, Number(durationMinutes) || 1);
  const qCount = (assignment.questions || []).length || 1;

  for (const q of assignment.questions) {
    maxScore += q.points;
    let studentAns = (studentAnswers[q.id] || "").toString().trim().toUpperCase();

    if (!studentAns && handwritingImages[q.id]) {
      studentAns = extractAnswerFromHandwriting(q, handwritingImages[q.id]);
      studentAnswers[q.id] = studentAns;
    }

    const correctAns = (q.correctAnswer || "").toString().trim().toUpperCase();

    let isCorrect = false;
    if (q.type === 'multiple_choice') {
      isCorrect = studentAns === correctAns;
    } else {
      isCorrect = studentAns.replace(/\s+/g, '') === correctAns.replace(/\s+/g, '');
    }

    const cat = inferQuestionCategory(q, assignment.subject || assignment.topic || '');
    if (!categoryStats[cat]) {
      categoryStats[cat] = { total: 0, correct: 0, points: 0, maxPoints: 0 };
    }
    categoryStats[cat].total++;
    categoryStats[cat].maxPoints += q.points;

    if (isCorrect) {
      score += q.points;
      categoryStats[cat].correct++;
      categoryStats[cat].points += q.points;
      questionFeedbacks.push(`✅ ${q.header || 'Sual'} (${q.points}/${q.points} bal): Düzgün cavablandırılıb.`);
    } else {
      questionFeedbacks.push(`❌ ${q.header || 'Sual'} (${q.points} bal): Verilən cavab: "${studentAns || 'Boş'}", Düzgün: "${correctAns}". İzah: ${q.explanation || ''}`);
    }
  }

  const percentage = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;

  // 1. DƏRİN ZAMANLAMA ANALİZİ
  const totalSeconds = durMin * 60;
  const avgSecondsPerQ = Math.round(totalSeconds / qCount);
  let isRushed = false;
  let paceCategory = "Optimal";
  let timingInsight = "";

  if (avgSecondsPerQ < 15 || (durMin <= 2 && qCount >= 5)) {
    isRushed = true;
    paceCategory = "Həddindən Artıq Tələskən";
    timingInsight = `Şagird ${qCount} suallıq tapşırığı cəmi ${durMin} dəqiqəyə (hər suala orta hesabla ${avgSecondsPerQ} saniyə) tamamlayıb. Bu dərəcədə yüksək sürət sualların şərtini dərindən oxumağa imkan vermir. Nəticənin aşağı olmasının əsas səbəbi bilik azlığından çox tələskənlik və diqqətsizlikdir.`;
  } else if (avgSecondsPerQ < 35) {
    paceCategory = "Sürətli / Tələsik";
    timingInsight = `Şagird tapşırığı cəld (${durMin} dəqiqə, sual başına ~${avgSecondsPerQ} san.) işləyib. Əsas sualları tez həll etsə də, mürəkkəb suallarda əlavə düşünməyə vaxt ayırması tövsiyə olunur.`;
  } else if (timeMode === 'timed' && timeLimitMinutes > 0 && durMin > timeLimitMinutes) {
    paceCategory = "Vaxt Çatışmazlığı";
    timingInsight = `Təyin olunmuş ${timeLimitMinutes} dəqiqəlik limit aşılıb (${durMin} dəqiqə). Bəzi suallar üzərində həddindən artıq vaxt itirilib.`;
  } else {
    paceCategory = "Düşünülmüş və Təmkinli";
    timingInsight = `Şagird vaxtını balanslı idarə edib (${durMin} dəqiqə, sual başına orta hesabla ${avgSecondsPerQ} saniyə).`;
  }

  // 2. MÖVZU VƏ SUAL TİPLƏRİNƏ MEYLLİLİK ANALİZİ
  const strengths = [];
  const weaknesses = [];
  for (const [catName, c] of Object.entries(categoryStats)) {
    const catPct = c.maxPoints > 0 ? Math.round((c.points / c.maxPoints) * 100) : 0;
    if (catPct >= 70) {
      strengths.push(`${catName} (${catPct}%)`);
    } else if (catPct < 50) {
      weaknesses.push(`${catName} (${catPct}%)`);
    }
  }

  // 3. VALİDEYNƏ XÜSUSİ İZAH VƏ PROBLEM DİAQNOSTİKASI
  let parentExplanation = "";
  if (isRushed && percentage < 50) {
    parentExplanation = `Hörmətli valideyn, övladınız bu sınaqda ${percentage}% nəticə göstərib. Lakin bu nəticə mövzunu qətiyyən bilməmək demək deyil! Əsas problem şagirdin imtahana həddindən artıq tələskən yanaşmasıdır — ${qCount} sualı cəmi ${durMin} dəqiqəyə bitirib (hər suala cəmi ${avgSecondsPerQ} saniyə). Sualların şərti tam oxunmadan tələsik cavablar seçilib. Evdə tapşırıq edərkən ən azı hər suala 1-2 dəqiqə vaxt ayırmasını və cavabı yoxlamadan göndərməməsini təşviq etməniz tövsiyə olunur.`;
  } else if (percentage >= 80) {
    parentExplanation = `Hörmətli valideyn, övladınız sınağı ${percentage}% ilə əla nəticə ilə başa vurub. Həm zamanlama (${durMin} dəqiqə), həm də diqqət cəmlənməsi yüksək səviyyədədir. Övladınızın bu mövzu üzrə düşüncə və tətbiq qabiliyyəti güclüdür.`;
  } else if (percentage >= 50) {
    parentExplanation = `Hörmətli valideyn, övladınız ${percentage}% qənaətbəxş nəticə göstərib (${durMin} dəqiqə). Əsas qanunauyğunluqları yaxşı dərk edir, lakin mürəkkəb kombinasiyalarda və diqqət tələb edən suallarda səhvlərə yol verib. Müntəzəm təkrarla bu balı 85-90%-ə çatdırmaq tam mümkündür.`;
  } else {
    parentExplanation = `Hörmətli valideyn, bu sınaqda nəticə ${percentage}% olub. Şagird xüsusilə ${weaknesses.join(', ') || 'çətin sual tipləri'} üzərində çətinlik çəkib. Dərslərdə həmin mövzuların izahı təkrar gücləndiriləcək, evdə də müvafiq dərslik bölmələrinin nəzərdən keçirilməsi vacibdir.`;
  }

  // 4. MÜƏLLİM VƏ SİSTEM AI FEEDBACK
  let aiFeedback = `Nəticə: ${percentage}% (${score}/${maxScore} bal). ${timingInsight}`;
  if (strengths.length > 0) {
    aiFeedback += ` Güclü olduğu sahələr: ${strengths.join(', ')}.`;
  }
  if (weaknesses.length > 0) {
    aiFeedback += ` Təkrarlanmalı sahələr: ${weaknesses.join(', ')}.`;
  }

  const moodMap = {
    confident: { label: "Özünə inamlı və rahat", alert: false },
    normal: { label: "Normal iş əhvalı", alert: false },
    tired: { label: "Yorğun / Enerjisi az", alert: true },
    stressed: { label: "Tələskən / Həyəcanlı", alert: true }
  };

  const selectedMood = isRushed ? moodMap.stressed : (moodMap[mood] || moodMap.normal);

  return {
    score,
    maxScore,
    percentage,
    aiFeedback,
    questionFeedbacks,
    detailedAnalytics: {
      durMin,
      qCount,
      avgSecondsPerQ,
      isRushed,
      paceCategory,
      timingInsight,
      strengths,
      weaknesses,
      categoryStats,
      parentExplanation,
      parentRecommendations: isRushed ? [
        "Evdə test həll edərkən tələsməməyi, hər suala ən az 1 dəqiqə düşünməyi vərdiş etdirin.",
        "Cavabları işarələdikdən sonra 'Göndər' düyməsini basmazdan əvvəl 1 dəfə təkrar yoxlama aparmasını təmin edin.",
        "Taymerli sınaqlarda həyəcanı azaltmaq üçün sərbəst vaxt rejimində əlavə təcrübə qazandırın."
      ] : [
        "Əldə olunan uğurlu nəticəni qorumaq üçün dərslikdəki oxşar sualları həll etdirin.",
        "Səhv edilən sualların izahına diqqətlə nəzər salmasını təmin edin."
      ]
    },
    psychologicalStatus: {
      mood: isRushed ? 'stressed' : mood,
      moodLabel: selectedMood.label,
      timeEvaluation: timingInsight,
      aiObservation: isRushed
        ? "Şagird sınağı çox tələsik işləyib, diqqət və səbr cəmləməsində fasilələrə ehtiyac var."
        : (percentage >= 80 ? "Şagird dərsi yüksək motivasiya ilə icra edir." : "Şagird stabil rejimdə çalışır.")
    }
  };
}

/**
 * Valideyn Paneli üçün Şagirdin Bütün İmtahanları Üzrə Dərin Kümülyativ Profil və Meyl Analizi
 */
function generateComprehensiveStudentProfile({ student, submissions = [], assignments = [], attendance = [] }) {
  if (!submissions || submissions.length === 0) {
    return {
      hasData: false,
      summaryText: "Hələ ki heç bir sınaq nəticəsi qeydə alınmayıb.",
      statusBadge: "Məlumat gözlənilir",
      statusColor: "slate"
    };
  }

  const subCount = submissions.length;
  const avgPct = Math.round(submissions.reduce((acc, s) => acc + (s.percentage || 0), 0) / subCount);
  const avgDur = Math.round((submissions.reduce((acc, s) => acc + (s.durationMinutes || 1), 0) / subCount) * 10) / 10;
  
  // Tələskənlik analizi
  const rushedCount = submissions.filter(s => (s.durationMinutes || 1) <= 2).length;
  const isChronicallyRushed = rushedCount >= Math.ceil(subCount / 2);

  // Meyllər analizi
  const allStrengths = [];
  const allWeaknesses = [];
  submissions.forEach(s => {
    if (s.detailedAnalytics) {
      (s.detailedAnalytics.strengths || []).forEach(st => allStrengths.push(st));
      (s.detailedAnalytics.weaknesses || []).forEach(w => allWeaknesses.push(w));
    }
  });

  // Tələbə statusu
  let statusBadge = "Stabildir";
  let statusColor = "emerald";
  let dynamicMood = "Normal və işgüzar";

  if (isChronicallyRushed) {
    statusBadge = "Tələskənlik Qeydə Alınır";
    statusColor = "amber";
    dynamicMood = "Tələskən / Tez bitirməyə meyilli";
  } else if (avgPct >= 80) {
    statusBadge = "Yüksək Tərəqqi";
    statusColor = "emerald";
    dynamicMood = "Yüksək motivasiyalı və inamlı";
  } else if (avgPct < 40) {
    statusBadge = "Diqqət Tələb Edir";
    statusColor = "rose";
    dynamicMood = "Dəstəyə və təkrar izaha ehtiyac var";
  }

  let diagnosisText = "";
  if (isChronicallyRushed) {
    diagnosisText = `Şagird son ${subCount} sınağın ${rushedCount}-ni cəmi 1-2 dəqiqə ərzində tələsik təhvil verib (orta müddət: ${avgDur} dəqiqə). Əsas problem bilik qıtlığından daha çox diqqətin tez dağılması və sualları dərindən oxumadan impulsiv cavablandırmadır. Bu səbəbdən orta nəticə ${avgPct}% olub. Şagird tələsmədikdə daha yüksək potensial nümayiş etdirə bilər.`;
  } else if (avgPct >= 75) {
    diagnosisText = `Şagird ümumilikdə ${avgPct}% göstərici ilə yüksək tərəqqi nümayiş etdirir. Dərslərə və sınaqlara məsuliyyətlə yanaşır, vaxtını düzgün bölüşdürür (orta müddət: ${avgDur} dəqiqə).`;
  } else {
    diagnosisText = `Şagirdin orta müvəffəqiyyəti ${avgPct}% təşkil edir. Mövzuların baza hissəsini qavrayır, lakin fərdi çətinlik çəkdiyi bölmələrdə təkrar çalışmaların aparılması məqsədəuyğundur.`;
  }

  const parentAdvice = isChronicallyRushed ? [
    "Evdə tapşırıq işləyərkən telefon və digər yayındırıcı vasitələri uzaqlaşdırın.",
    "Hər sualı uşağınızdan ucadan oxumasını və cavabı tapma məntiqini sizə qısaca izah etməsini xahiş edin — bu, tələskənliyin qarşısını dərhal alır.",
    "Cavabları yoxlamadan təhvil verməməyi vərdiş halına gətirin."
  ] : [
    "Övladınızın müntəzəm dərs çalışma ritmini dəstəkləyin.",
    "Səhv etdiyi mövzular üzrə müəllimlə daimi əlaqədə olun."
  ];

  return {
    hasData: true,
    subCount,
    avgPct,
    avgDur,
    isChronicallyRushed,
    statusBadge,
    statusColor,
    dynamicMood,
    diagnosisText,
    parentAdvice,
    strengths: Array.from(new Set(allStrengths)).slice(0, 3),
    weaknesses: Array.from(new Set(allWeaknesses)).slice(0, 3)
  };
}

function buildParentWhatsAppMessage({ teacher, student, group, recentSubmission, paymentStatus, baseUrl, rankInfo }) {
  const parentName = student.parentName || "Valideyn";
  const studentName = student.name;
  const publicBase = String(baseUrl || 'https://repetitorai.com').replace(/\/$/, '');
  const scoreText = recentSubmission ? `${recentSubmission.score}/${recentSubmission.maxScore} (${recentSubmission.percentage}%)` : "İştirak edilib";
  const moodText = recentSubmission?.psychologicalStatus?.moodLabel || "Normal";
  const rankText = rankInfo && rankInfo.rank ? `\n🏆 Qrupda yeri: ${rankInfo.rank}/${rankInfo.groupSize}` : '';

  let paymentText = "";
  if (paymentStatus) {
    paymentText = `\n💳 Ödəniş vəziyyəti: ${paymentStatus.statusLabel} (Qalan dərs: ${paymentStatus.remainingLessons})`;
  }

  let timingText = "";
  if (recentSubmission?.detailedAnalytics?.timingInsight) {
    timingText = `\n⏱️ Zamanlama: ${recentSubmission.detailedAnalytics.timingInsight}`;
  }

  const ga = recentSubmission?.detailedAnalytics || {};
  let generalText = "";
  if (ga.situation || ga.progress || (ga.advice && ga.advice.length)) {
    generalText = `\n\n📈 Ümumi təhlil: ${ga.situation || ''}`;
    if (ga.progress) generalText += `\nİrəliləyiş: ${ga.progress}`;
    if (Array.isArray(ga.advice) && ga.advice.length) {
      generalText += `\n✅ Nə etməli: ${ga.advice.join('; ')}`;
    }
  }

  const message = `Salam hörmətli ${parentName}! 🌟

Mən ${studentName}-in ${teacher.subject} müəllimi ${teacher.name}. 

Övladınızın son göstəriciləri:
📚 Qrup: ${group ? group.name : 'Hazırlıq qrupu'}
🎯 Son nəticə: ${scoreText}${rankText}
⏱️ Əhval və yanaşma: ${moodText}${timingText}${paymentText}

💡 Valideyn üçün AI və Müəllim İzahı:
${recentSubmission?.detailedAnalytics?.parentExplanation || recentSubmission?.aiFeedback || 'Dərslərdə nizamlı iştirak edir.'}${generalText}

📊 Övladınızın canlı tərəqqi kartı, ödəniş balansı və həlləri:
🔗 ${publicBase}/parent.html?code=${student.studentCode}

Uğurlar arzulayıram!`;

  return encodeURIComponent(message);
}

module.exports = {
  extractTasksFromImage,
  extractPassagesFromImage,
  digitizeBoardImage,
  redrawBoardImage,
  analyzeSubmissionWithAI,
  analyzeBehaviorWithAI,
  generateFunFact,
  generateFunQuestions,
  generateHelpAnswer,
  resolveGeminiModels,
  tryModels,
  hedge,
  BACKUP_MODEL,
  verifyQuestionsWithAI,
  extractAnswerKeyFromImage,
  generateAIQuestionsByTopic,
  gradeSubmission,
  generateComprehensiveStudentProfile,
  buildParentWhatsAppMessage
};
