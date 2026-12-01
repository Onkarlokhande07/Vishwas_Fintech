/* A stand-in for the Gemini API, for tests. It answers the same routes with the same JSON shapes
   and records what it was asked, so tests can run with no key and no internet. */
const http = require('http');

function toneWav(seconds, rate) {
  rate = rate || 24000;
  const n = Math.floor(seconds * rate), pcm = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) pcm.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 440 / rate) * 6000), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return { wav: Buffer.concat([h, pcm]), pcm };
}

const SUN = { insurer: 'Sample General Insurance Co. Ltd.', policyNo: 'ASP/2026/778812', patient: 'Sunita Deshmukh', hospital: 'Sunrise Multispeciality Hospital, Nashik', sumInsured: 300000, roomLimit: 0, roomLimitPct: 1, copayPct: 20, proportionate: true, consumablesCovered: false, roomRate: 4500, days: 3, otherCharges: 90000, consumables: 3500, estTotal: 107000,
  items: [{ label: 'Surgeon fee', amount: 40000 }, { label: 'OT charges', amount: 20000 }, { label: 'Medicines', amount: 18000 }, { label: 'Lab tests', amount: 12000 }],
  quotes: { sumInsured: 'Sum Insured: Rs 3,00,000 per policy year', room: 'Section 3.1 Room Rent: payable up to 1% of Sum Insured per day.', proportionate: 'Section 3.2 Proportionate deduction', consumables: 'Section 5.4 Consumables and non-medical items are not payable.', copay: 'Section 8 Co-payment: 20%' },
  policyTextFromImages: '', estimateTextFromImages: '' };

/* The same canned answers the browser tests use for the Claude-hosted mode. */
function answer(prompt, o) {
  if (o.audio) return 'हाँ, 2021 से रोज़ BP की गोली लेती हूँ';
  if (/Reply with the single word OK/.test(prompt)) return 'OK';
  if (!o.json) return /Reply only in Hindi/.test(prompt) ? 'MOCK-AI-HI: KYC नियमों के लिए PAN चाहिए।' : 'MOCK-AI: PAN is needed under KYC rules and only your chosen company sees it.';
  if (/loan offer/.test(prompt)) return JSON.stringify({ lender: 'Lender A (sample)', amount: 100000, ratePct: 14, months: 24, feePct: 2, feeFlat: 0, insurance: 1499, lateFee: 500, penalPctMonthly: 2 });
  if (/a POLICY and a HOSPITAL ESTIMATE/.test(prompt)) {
    if (/CITY CARE/.test(prompt)) return JSON.stringify({ insurer: '', policyNo: 'FH-5L-0042871', patient: 'Ramesh Patil', hospital: 'City Care Hospital, Pune', sumInsured: 500000, roomLimit: 5000, roomLimitPct: 0, copayPct: 10, proportionate: true, consumablesCovered: false, roomRate: 8000, days: 4, otherCharges: 160000, consumables: 6000, estTotal: 198000, items: [], quotes: {}, policyTextFromImages: '', estimateTextFromImages: '' });
    return '```json\n' + JSON.stringify(Object.assign({}, SUN, o.images ? { estimateTextFromImages: 'Sunrise Multispeciality Hospital (read from image)\nGrand Total Rs 1,07,000' } : {})) + '\n```';
  }
  if (/proposal form/.test(prompt)) return JSON.stringify({ answer: 'yes', hasDetail: true, entry: 'Takes a BP tablet daily since 2021', readBack: '2021 से रोज़ BP की गोली' });
  return '{}';
}

function start(port, key) {
  const log = { gen: [], tts: [], lists: 0, calls: 0 };
  const flags = { rejectThinking: false, noGenerateContent: false, rejectStyled: false, noInteractionsTts: false, rate: false, down: false };
  const tone = toneWav(0.25);
  const send = (res, status, obj) => { const s = JSON.stringify(obj); res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(s) }); res.end(s); };
  const bad = (res, status, message, st) => send(res, status, { error: { code: status, message, status: st } });
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      log.calls += 1;
      if (flags.down) return bad(res, 503, 'The service is currently unavailable.', 'UNAVAILABLE');
      if (req.headers['x-goog-api-key'] !== key) return bad(res, 400, 'API key not valid. Please pass a valid API key.', 'INVALID_ARGUMENT');
      const url = new URL(req.url, 'http://x');
      let body = {};
      try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; } catch (e) { return bad(res, 400, 'Invalid JSON payload received.', 'INVALID_ARGUMENT'); }
      if (req.method === 'GET' && url.pathname === '/v1beta/models') {
        log.lists += 1;
        return send(res, 200, { models: ['gemini-4-argon', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts', 'gemini-3.5-transcribe', 'gemini-embedding-2'].map(n => ({ name: 'models/' + n, supportedGenerationMethods: ['generateContent'] })) });
      }
      if (flags.rate) return bad(res, 429, 'Quota exceeded for quota metric.', 'RESOURCE_EXHAUSTED');
      const gc = /^\/v1beta\/models\/([^/:]+):generateContent$/.exec(url.pathname);
      if (req.method === 'POST' && gc) {
        const model = decodeURIComponent(gc[1]);
        const cfg = body.generationConfig || {};
        if (cfg.responseModalities && cfg.responseModalities.includes('AUDIO')) {
          const voice = cfg.speechConfig && cfg.speechConfig.voiceConfig && cfg.speechConfig.voiceConfig.prebuiltVoiceConfig && cfg.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName;
          log.tts.push({ via: 'gc', model, voice, text: body.contents[0].parts[0].text, style: '' });
          return send(res, 200, { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: tone.pcm.toString('base64') } }] } }] });
        }
        if (flags.noGenerateContent) return bad(res, 404, 'models/' + model + ' is not found for API version v1beta, or is not supported for generateContent.', 'NOT_FOUND');
        if (flags.rejectThinking && cfg.thinkingConfig) return bad(res, 400, 'Invalid JSON payload received. Unknown name "thinkingLevel".', 'INVALID_ARGUMENT');
        const parts = (body.contents && body.contents[0] && body.contents[0].parts) || [];
        const prompt = parts.filter(p => typeof p.text === 'string').map(p => p.text).join('\n');
        const media = parts.map(p => p.inline_data || p.inlineData).filter(Boolean);
        const images = media.filter(m => /^image\//.test(m.mime_type || m.mimeType)).length;
        const audio = media.some(m => /^audio\//.test(m.mime_type || m.mimeType));
        const sys = body.system_instruction || body.systemInstruction;
        const system = sys && sys.parts ? sys.parts[0].text : '';
        const json = cfg.responseMimeType === 'application/json';
        log.gen.push({ via: 'gc', model, prompt, images, audio, json, thinking: !!cfg.thinkingConfig, system });
        return send(res, 200, { candidates: [{ content: { role: 'model', parts: [{ text: 'hidden reasoning', thought: true }, { text: answer(prompt, { images, audio, json }) }] }, finishReason: 'STOP' }] });
      }
      if (req.method === 'POST' && url.pathname === '/v1beta/interactions') {
        if (body.response_format && body.response_format.type === 'audio') {
          if (flags.noInteractionsTts) return bad(res, 404, 'Requested entity was not found.', 'NOT_FOUND');
          const piece = body.input[0].content[0];
          if (flags.rejectStyled && (piece.annotations || 'store' in body)) return bad(res, 400, 'Invalid JSON payload received. Unknown name "annotations".', 'INVALID_ARGUMENT');
          log.tts.push({ via: 'interactions', model: body.model, voice: body.generation_config.speech_config[0].voice, text: piece.text, style: piece.annotations ? piece.annotations[0].style : '' });
          return send(res, 200, { id: 'int_' + log.calls, steps: [{ type: 'user_input', content: [piece] }, { type: 'model_output', content: [{ type: 'audio', mime_type: 'audio/wav', data: tone.wav.toString('base64') }] }] });
        }
        const input = Array.isArray(body.input) ? body.input : [{ type: 'text', text: String(body.input) }];
        const prompt = input.filter(p => p.type === 'text').map(p => p.text).join('\n');
        const images = input.filter(p => p.type === 'image').length;
        const audio = input.some(p => p.type === 'audio');
        /* this route has no JSON switch: the server's instruction asks for JSON in words */
        const json = /one JSON value only/.test(String(body.system_instruction || ''));
        log.gen.push({ via: 'interactions', model: body.model, prompt, images, audio, json, thinking: false, system: body.system_instruction || '' });
        return send(res, 200, { id: 'int_' + log.calls, steps: [{ type: 'user_input', content: input }, { type: 'thought', content: [{ type: 'text', text: 'hidden reasoning' }] }, { type: 'model_output', content: [{ type: 'text', text: answer(prompt, { images, audio, json }) }] }] });
      }
      bad(res, 404, 'Not found.', 'NOT_FOUND');
    });
  });
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve({ log, flags, url: 'http://127.0.0.1:' + port, close: () => new Promise(r => server.close(r)) })));
}

module.exports = { start, toneWav };
