/* Calls to the Gemini API over plain HTTPS: text, JSON, pictures, speech and transcription.
   The API key stays on the server. Model names can be set with environment variables; when they
   are not set the server asks Gemini which models this key can use and picks from that list.
   Google changes request shapes over time, so each job has a main route and a fallback route. */
const { pcmToWav, isWav } = require('./util');

class GeminiError extends Error {
  constructor(code, status, detail) { super(code + (detail ? ': ' + detail : '')); this.code = code; this.status = status || 0; this.detail = detail || ''; }
}

const TEXT_PREFS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-flash-latest', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'];
const FAST_PREFS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite'];
const TTS_PREFS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts', 'gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts'];
const STOP = ['rate_limited', 'auth', 'unavailable', 'blocked'];

class Gemini {
  constructor(cfg, log) {
    this.key = cfg.geminiKey || '';
    this.base = (cfg.geminiBase || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
    this.revision = cfg.geminiRevision || '';
    this.want = { main: cfg.model || '', fast: cfg.fastModel || '', tts: cfg.ttsModel || '' };
    this.log = log || (() => {});
    this.models = null; this.modelsAt = 0; this.listed = null;
    this.goodText = {}; this.goodTts = null;
    this.lastError = null;
  }
  get on() { return !!this.key; }

  async http(method, path, body, timeoutMs, extraHeaders) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs || 40000);
    let res, raw;
    try {
      res = await fetch(this.base + path, {
        method, signal: ctl.signal,
        headers: Object.assign({ 'x-goog-api-key': this.key }, body ? { 'Content-Type': 'application/json' } : {}, extraHeaders || {}),
        body: body ? JSON.stringify(body) : undefined
      });
      raw = await res.text();
    } catch (e) {
      throw new GeminiError('unavailable', 0, e && e.name === 'AbortError' ? 'timed out' : String(e && e.message || e).slice(0, 200));
    } finally { clearTimeout(timer); }
    let json = null;
    try { json = raw ? JSON.parse(raw) : {}; } catch (e) { json = null; }
    if (res.ok && json) return json;
    const msg = json && json.error ? String(json.error.message || json.error.status || '').slice(0, 300) : String(raw || '').slice(0, 200);
    const st = res.status;
    let code = 'bad_request';
    if (st === 429 || /RESOURCE_EXHAUSTED|quota/i.test(msg)) code = 'rate_limited';
    else if (st === 401 || st === 403 || /API key|API_KEY|PERMISSION_DENIED/i.test(msg)) code = 'auth';
    else if (st === 404) code = 'not_found';
    else if (st >= 500 || !json) code = 'unavailable';
    throw new GeminiError(code, st, msg);
  }

  /* Which models to use. Explicit settings win; otherwise pick from what this key can see. */
  async resolve() {
    if (this.models && Date.now() - this.modelsAt < 6 * 3600 * 1000) return this.models;
    let ids = null;
    if (!(this.want.main && this.want.fast && this.want.tts)) {
      try {
        const j = await this.http('GET', '/v1beta/models?pageSize=1000', null, 10000);
        ids = (j.models || []).map(m => String(m.name || '').replace(/^models\//, '')).filter(Boolean);
      } catch (e) { this.lastError = { at: Date.now(), where: 'models', code: e.code, detail: e.detail }; ids = null; }
    }
    this.listed = ids;
    const pick = (wanted, prefs, generic) => {
      if (wanted) return wanted;
      if (!ids || !ids.length) return prefs[0];
      for (const p of prefs) if (ids.includes(p)) return p;
      const any = ids.filter(generic).sort().reverse()[0];
      return any || prefs[0];
    };
    const plain = id => !/tts|image|live|embed|transcribe|audio|omni|robotics|research|nano|lyria|veo|imagen/i.test(id);
    const main = pick(this.want.main, TEXT_PREFS, id => /flash/i.test(id) && !/lite/i.test(id) && plain(id));
    const fast = pick(this.want.fast, FAST_PREFS.concat([main]), id => /flash-lite/i.test(id) && plain(id));
    const tts = pick(this.want.tts, TTS_PREFS, id => /tts/i.test(id));
    this.models = { main, fast, tts };
    /* a failed listing is tried again soon, a good one is kept for hours */
    this.modelsAt = ids || (this.want.main && this.want.fast && this.want.tts) ? Date.now() : Date.now() - 6 * 3600 * 1000 + 120000;
    this.log('[gemini] models: text ' + main + ', quick ' + fast + ', voice ' + tts + (ids ? '' : ' (defaults; the model list was not available)'));
    return this.models;
  }

  /* ---- text, JSON, pictures, audio in; text out ---- */
  async viaGenerateContent(model, o, thinking) {
    const parts = [];
    (o.images || []).forEach(im => parts.push({ inline_data: { mime_type: im.mime, data: im.data } }));
    if (o.audio) parts.push({ inline_data: { mime_type: o.audio.mime, data: o.audio.data } });
    parts.push({ text: o.prompt });
    const body = { contents: [{ role: 'user', parts }] };
    if (o.system) body.system_instruction = { parts: [{ text: o.system }] };
    const gc = {};
    if (o.json) gc.responseMimeType = 'application/json';
    if (thinking) gc.thinkingConfig = { thinkingLevel: 'low' };
    if (Object.keys(gc).length) body.generationConfig = gc;
    const j = await this.http('POST', '/v1beta/models/' + encodeURIComponent(model) + ':generateContent', body, 45000);
    const cand = j.candidates && j.candidates[0];
    if (!cand) throw new GeminiError(j.promptFeedback && j.promptFeedback.blockReason ? 'blocked' : 'empty', 200, String((j.promptFeedback && j.promptFeedback.blockReason) || 'no answer'));
    const text = ((cand.content && cand.content.parts) || []).filter(p => p && typeof p.text === 'string' && !p.thought).map(p => p.text).join('');
    if (!text.trim() && !o.allowEmpty) throw new GeminiError(/SAFETY|BLOCK|PROHIBITED/i.test(String(cand.finishReason)) ? 'blocked' : 'empty', 200, String(cand.finishReason || 'no text'));
    return text;
  }
  async viaInteractions(model, o) {
    const input = [{ type: 'text', text: o.prompt }];
    (o.images || []).forEach(im => input.push({ type: 'image', data: im.data, mime_type: im.mime }));
    if (o.audio) input.push({ type: 'audio', data: o.audio.data, mime_type: o.audio.mime });
    const body = { model, input, store: false };
    if (o.system) body.system_instruction = o.system;
    const j = await this.http('POST', '/v1beta/interactions', body, 45000, this.revision ? { 'Api-Revision': this.revision } : null);
    const text = collectText(j);
    if (!text.trim() && !o.allowEmpty) throw new GeminiError('empty', 200, 'no text');
    return text;
  }
  async generate(o) {
    const m = await this.resolve();
    const quick = o.tier === 'quick' && !(o.images && o.images.length) && !o.audio;
    const models = quick && m.fast !== m.main ? [m.fast, m.main] : [m.main];
    const slot = quick ? 'quick' : 'main';
    const routes = [];
    for (const model of models) for (const variant of ['gc-thinking', 'gc', 'interactions']) routes.push({ model, variant });
    const good = this.goodText[slot];
    if (good) routes.sort((a, b) => (a.model === good.model && a.variant === good.variant ? -1 : 0) - (b.model === good.model && b.variant === good.variant ? -1 : 0));
    let last = null;
    for (const r of routes) {
      try {
        const text = r.variant === 'interactions' ? await this.viaInteractions(r.model, o) : await this.viaGenerateContent(r.model, o, r.variant === 'gc-thinking');
        this.goodText[slot] = r;
        return text;
      } catch (e) {
        last = e;
        this.lastError = { at: Date.now(), where: 'text', code: e.code, detail: e.detail };
        if (STOP.includes(e.code)) throw e;
      }
    }
    throw last || new GeminiError('unavailable', 0, 'no route worked');
  }

  /* ---- text in, speech out (WAV bytes) ---- */
  async ttsCall(variant, model, text, voice, style) {
    let j;
    if (variant === 'gc') {
      j = await this.http('POST', '/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
        contents: [{ parts: [{ text }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } }
      }, 50000);
    } else {
      const piece = { type: 'text', text };
      if (variant === 'styled' && style) piece.annotations = [{ type: 'speech_metadata', style }];
      const body = { model, input: [{ type: 'user_input', content: [piece] }], response_format: { type: 'audio' }, generation_config: { speech_config: [{ voice }] } };
      if (variant === 'styled') body.store = false;
      j = await this.http('POST', '/v1beta/interactions', body, 50000, this.revision ? { 'Api-Revision': this.revision } : null);
    }
    const a = findAudio(j);
    if (!a) throw new GeminiError('empty', 200, 'no audio in the answer');
    const buf = Buffer.from(a.data, 'base64');
    if (buf.length < 200) throw new GeminiError('empty', 200, 'audio too short');
    if (isWav(buf)) return buf;
    const rate = Number((/rate=(\d+)/.exec(String(a.mime || '')) || [])[1]) || 24000;
    return pcmToWav(buf, rate, 1);
  }
  async speak({ text, voice, style }) {
    const model = (await this.resolve()).tts;
    const order = ['styled', 'plain', 'gc'];
    if (this.goodTts) { order.splice(order.indexOf(this.goodTts), 1); order.unshift(this.goodTts); }
    let last = null;
    for (const v of order) {
      try { const wav = await this.ttsCall(v, model, text, voice, style); this.goodTts = v; return wav; }
      catch (e) {
        last = e;
        this.lastError = { at: Date.now(), where: 'voice', code: e.code, detail: e.detail };
        if (STOP.includes(e.code)) throw e;
      }
    }
    throw last || new GeminiError('unavailable', 0, 'no route worked');
  }

  /* ---- speech in (a short WAV), text out ---- */
  async transcribe({ audio, language }) {
    const name = { en: 'English as spoken in India', hi: 'Hindi', mr: 'Marathi' }[language] || 'the language being spoken';
    const prompt = 'Write down exactly what the person says in this audio. The expected language is ' + name + '. Use the natural script of the language that is spoken (Devanagari for Hindi and Marathi). Give only the spoken words: no notes, no labels, no quotation marks. If nobody speaks, reply with nothing at all.';
    const text = await this.generate({ tier: 'default', prompt, audio, allowEmpty: true });
    return text.replace(/^["'“”]+|["'“”]+$/g, '').trim();
  }

  /* A small real call of each kind, for checking a new deployment. */
  async selfTest() {
    const out = { key: this.on, models: null, text: null, voice: null };
    if (!this.on) return out;
    try { out.models = await this.resolve(); out.modelListAvailable = !!this.listed; } catch (e) { out.models = { error: e.code }; }
    try { const t = await this.generate({ tier: 'quick', prompt: 'Reply with the single word OK.' }); out.text = { ok: true, sample: t.trim().slice(0, 20), route: this.goodText.quick }; }
    catch (e) { out.text = { ok: false, error: e.code, status: e.status, detail: e.detail }; }
    try { const w = await this.speak({ text: 'Hello.', voice: 'Kore', style: 'warm and clear' }); out.voice = { ok: true, bytes: w.length, route: this.goodTts }; }
    catch (e) { out.voice = { ok: false, error: e.code, status: e.status, detail: e.detail }; }
    return out;
  }
}

function collectText(j) {
  if (j && typeof j.output_text === 'string') return j.output_text;
  const out = [];
  for (const step of (j && (j.steps || j.outputs)) || []) {
    if (!step || step.type === 'user_input' || step.type === 'thought') continue;
    if (step.type === 'text' && typeof step.text === 'string') { out.push(step.text); continue; }
    for (const c of step.content || []) if (c && c.type === 'text' && typeof c.text === 'string') out.push(c.text);
  }
  return out.join('');
}
function findAudio(j) {
  let found = null;
  for (const step of (j && (j.steps || j.outputs)) || []) {
    if (!step || step.type === 'user_input') continue;
    if (step.type === 'audio' && step.data) found = { data: step.data, mime: step.mime_type || step.mimeType };
    for (const c of step.content || []) if (c && c.type === 'audio' && c.data) found = { data: c.data, mime: c.mime_type || c.mimeType };
  }
  if (found) return found;
  if (j && j.output_audio && j.output_audio.data) return { data: j.output_audio.data, mime: j.output_audio.mime_type };
  const parts = (j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
  for (const p of parts) { const d = p && (p.inlineData || p.inline_data); if (d && d.data) return { data: d.data, mime: d.mimeType || d.mime_type }; }
  return null;
}

module.exports = { Gemini, GeminiError, collectText, findAudio };
