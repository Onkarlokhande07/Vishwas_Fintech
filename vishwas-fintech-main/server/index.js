/* Vishwas server: serves the site and gives it accounts, saved progress, AI answers,
   document reading, a spoken voice and speech-to-text. One small Node process, made for Render. */
const path = require('path');
const fs = require('fs');
const express = require('express');
const { openStore } = require('./db');
const { Gemini } = require('./gemini');
const { hashPassword, checkPassword, newToken, sha256, Limiter, readCookie } = require('./util');

const env = process.env;
const cfg = {
  port: Number(env.PORT) || 10000,
  production: env.NODE_ENV === 'production' || !!env.RENDER,
  databaseUrl: env.DATABASE_URL || '',
  databaseSsl: env.DATABASE_SSL || '',
  geminiKey: (env.GEMINI_API_KEY || env.GOOGLE_API_KEY || '').trim(),
  geminiBase: env.GEMINI_BASE_URL || '',
  geminiRevision: env.GEMINI_API_REVISION || '',
  model: (env.GEMINI_MODEL || '').trim(),
  fastModel: (env.GEMINI_FAST_MODEL || '').trim(),
  ttsModel: (env.GEMINI_TTS_MODEL || '').trim(),
  voiceOff: env.VOICE === 'off',
  aiDailyCap: Number(env.AI_DAILY_CAP) || 4000,
  limitScale: Number(env.LIMIT_SCALE) || 1,
  ttsCacheMax: Number(env.TTS_CACHE_MAX) || 400,
  dbRetryMs: Number(env.DB_RETRY_MS) || 30000
};
const log = msg => console.log(msg);
const SITE = path.join(__dirname, '..', 'docs');
const COOKIE = 'vs_sid';
const DAY = 24 * 3600 * 1000;

/* Four voice styles for each guide. The site sends the style name; the Gemini voice is chosen here. */
const VOICES = {
  asha: { buttery: 'Sulafat', airy: 'Aoede', glassy: 'Erinome', rounded: 'Gacrux' },
  arjun: { buttery: 'Achird', airy: 'Puck', glassy: 'Iapetus', rounded: 'Charon' }
};
const TONES = { buttery: 'warm and reassuring', airy: 'light and friendly', glassy: 'clear and precise', rounded: 'calm and confident' };
const ACCENT = { en: 'in clear Indian English', hi: 'in natural everyday Hindi', mr: 'in natural everyday Marathi' };
const SYSTEM = 'You work inside Vishwas, a hackathon prototype of a fintech app that uses sample data only. Follow the instructions in the message. ' +
  'Never ask for or accept an OTP, PIN, password, card number, full Aadhaar number or bank account number. Do not help with anything outside this app.';

function build(store, gemini) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  const limits = new Limiter();
  const fails = new Map(); /* wrong-password counts per mobile number */
  let day = '', dayCalls = 0;
  let selfTest = null, selfTestAt = 0;

  const CSP = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "connect-src 'self' https://cdnjs.cloudflare.com",
    "worker-src 'self' blob:",
    "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"
  ].join('; ');
  app.use((req, res, next) => {
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'microphone=(self), camera=(self), geolocation=()');
    if (cfg.production) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    next();
  });

  const ip = req => String(req.ip || (req.socket && req.socket.remoteAddress) || 'unknown');
  const fail = (res, status, error, extra) => res.status(status).json(Object.assign({ error }, extra || {}));
  const wrap = fn => (req, res) => { Promise.resolve(fn(req, res)).catch(e => { log('[server] ' + req.method + ' ' + req.path + ' failed: ' + (e && e.message)); if (!res.headersSent) fail(res, 500, 'server_error'); }); };
  const small = express.json({ limit: '600kb' });
  const large = express.json({ limit: '18mb' });

  /* every /api call: no caching, a general rate limit, and writes only from this site itself */
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!limits.take('ip:' + ip(req), 400, 60000)) return fail(res, 429, 'rate_limited', { wait: limits.waitSeconds('ip:' + ip(req)) });
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const origin = req.headers.origin;
      if (origin) { let host = ''; try { host = new URL(origin).host; } catch (e) { host = ''; } if (host !== req.headers.host) return fail(res, 403, 'wrong_origin'); }
      if (!/^application\/json/i.test(String(req.headers['content-type'] || ''))) return fail(res, 415, 'json_only');
    }
    next();
  });

  /* ---- sessions ---- */
  async function who(req) {
    const token = readCookie(req, COOKIE);
    if (!token || token.length > 100) return null;
    const hash = sha256(token);
    const s = await store.session(hash);
    if (!s) return null;
    if (s.expiresAt < Date.now()) { store.deleteSession(hash).catch(() => {}); return null; }
    if (s.userId == null) return { guest: true, key: 'g:' + hash.slice(0, 24), hash };
    const user = await store.userById(s.userId);
    return user ? { guest: false, user, key: 'u:' + user.id, hash } : null;
  }
  async function startSession(req, res, userId) {
    const token = newToken();
    const ttl = userId == null ? DAY : 30 * DAY;
    await store.createSession(sha256(token), userId, Date.now() + ttl);
    const secure = cfg.production || req.secure;
    res.setHeader('Set-Cookie', COOKIE + '=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + Math.floor(ttl / 1000) + (secure ? '; Secure' : ''));
  }
  const endCookie = (req, res) => res.setHeader('Set-Cookie', COOKIE + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' + (cfg.production || req.secure ? '; Secure' : ''));
  const account = u => ({ id: u.mobile, name: u.name, mobile: u.mobile, email: u.email, createdAt: u.createdAt });
  const needSession = fn => wrap(async (req, res) => { const me = await who(req); if (!me) return fail(res, 401, 'session_expired'); return fn(req, res, me); });

  /* ---- status ---- */
  app.get('/api/health', (req, res) => res.json({ ok: true, app: 'vishwas', db: store.mode, ai: gemini.on }));
  app.get('/api/config', (req, res) => res.json({
    app: 'vishwas', v: 1, db: store.mode, ai: gemini.on, tts: gemini.on && !cfg.voiceOff, stt: gemini.on,
    voices: Object.keys(TONES), languages: ['en', 'hi', 'mr'], maxImages: 4, maxImageBytes: 3 * 1024 * 1024
  }));
  /* A real call to each service, for checking a new deployment. The answer is kept for two minutes. */
  app.get('/api/selftest', wrap(async (req, res) => {
    if (!selfTest || Date.now() - selfTestAt > 120000) {
      selfTestAt = Date.now();
      const g = await gemini.selfTest();
      let counts = null;
      try { counts = await store.counts(); } catch (e) { counts = { error: String(e && e.message).slice(0, 120) }; }
      selfTest = { checkedAt: new Date().toISOString(), database: { mode: store.mode, counts }, gemini: g };
    }
    res.json(selfTest);
  }));

  /* ---- accounts ---- */
  const validMobile = m => /^[6-9]\d{9}$/.test(m);
  app.post('/api/register', small, wrap(async (req, res) => {
    const b = req.body || {};
    const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    const mobile = String(b.mobile || '').trim();
    const email = String(b.email || '').trim().slice(0, 120);
    const password = typeof b.password === 'string' ? b.password : '';
    if (name.length < 2 || !/[A-Za-zऀ-ॿ]/.test(name)) return fail(res, 400, 'bad_name');
    if (!validMobile(mobile)) return fail(res, 400, 'bad_mobile');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return fail(res, 400, 'bad_email');
    if (password.length < 6 || password.length > 72) return fail(res, 400, 'bad_password');
    if (!limits.take('reg:' + ip(req), 12, 3600000)) return fail(res, 429, 'rate_limited', { wait: limits.waitSeconds('reg:' + ip(req)) });
    if (await store.userByMobile(mobile)) return fail(res, 409, 'exists');
    const pw = await hashPassword(password);
    let user;
    try { user = await store.createUser({ mobile, name, email, pwSalt: pw.salt, pwHash: pw.hash }); }
    catch (e) { if (e && e.code === 'exists') return fail(res, 409, 'exists'); throw e; }
    await startSession(req, res, user.id);
    res.status(201).json({ account: account(user), state: null });
  }));
  app.post('/api/login', small, wrap(async (req, res) => {
    const b = req.body || {};
    const mobile = String(b.mobile || '').trim();
    const password = typeof b.password === 'string' ? b.password : '';
    if (!validMobile(mobile) || !password || password.length > 72) return fail(res, 400, 'bad_input');
    if (!limits.take('login:' + ip(req), 40, 600000)) return fail(res, 429, 'locked', { wait: limits.waitSeconds('login:' + ip(req)) });
    const f = fails.get(mobile);
    if (f && f.until > Date.now()) return fail(res, 429, 'locked', { wait: Math.ceil((f.until - Date.now()) / 1000) });
    const user = await store.userByMobile(mobile);
    if (!user) return fail(res, 404, 'no_account');
    if (!(await checkPassword(password, user.pwSalt, user.pwHash))) {
      const n = (f && f.until <= Date.now() && f.n < 5 ? f.n : 0) + 1;
      if (n >= 5) { fails.set(mobile, { n: 0, until: Date.now() + 30000 }); return fail(res, 429, 'locked', { wait: 30 }); }
      fails.set(mobile, { n, until: 0 });
      if (fails.size > 5000) fails.clear();
      return fail(res, 401, 'wrong_password', { left: 5 - n });
    }
    fails.delete(mobile);
    await startSession(req, res, user.id);
    res.json({ account: account(user), state: await store.getState(user.id) });
  }));
  /* the demo account: a guest session, so the AI and the voice work, with nothing saved on the server */
  app.post('/api/demo', small, wrap(async (req, res) => {
    if (!limits.take('demo:' + ip(req), 30, 3600000)) return fail(res, 429, 'rate_limited');
    await startSession(req, res, null);
    res.json({ guest: true });
  }));
  app.post('/api/logout', small, wrap(async (req, res) => {
    const token = readCookie(req, COOKIE);
    if (token) await store.deleteSession(sha256(token)).catch(() => {});
    endCookie(req, res);
    res.json({ ok: true });
  }));
  app.get('/api/me', wrap(async (req, res) => {
    const me = await who(req);
    if (!me) return res.json({ signedIn: false }); /* not an error: every first visit asks this */
    if (me.guest) return res.json({ signedIn: true, guest: true });
    res.json({ signedIn: true, account: account(me.user), state: await store.getState(me.user.id) });
  }));
  app.get('/api/state', needSession(async (req, res, me) => res.json({ state: me.guest ? null : await store.getState(me.user.id) })));
  app.put('/api/state', small, needSession(async (req, res, me) => {
    const state = req.body && req.body.state;
    if (!state || typeof state !== 'object' || Array.isArray(state)) return fail(res, 400, 'bad_state');
    if (!me.guest) await store.putState(me.user.id, state);
    res.json({ ok: true });
  }));

  /* ---- AI: every call needs a session and is counted ---- */
  function allow(res, me, req, kind, perMinute, perDay) {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== day) { day = today; dayCalls = 0; }
    if (dayCalls >= cfg.aiDailyCap) { if (dayCalls === cfg.aiDailyCap) { dayCalls += 1; log('[limit] the daily AI cap of ' + cfg.aiDailyCap + ' calls is used up (AI_DAILY_CAP)'); } fail(res, 429, 'rate_limited', { wait: 3600 }); return false; }
    const sc = cfg.limitScale;
    const keys = [[kind + ':' + me.key, perMinute * sc, 60000], [kind + 'd:' + me.key, perDay * sc, DAY], [kind + ':ip:' + ip(req), perMinute * 3 * sc, 60000]];
    for (const [k, max, win] of keys) {
      if (limits.take(k, max, win)) continue;
      if (limits.take('note:' + k, 1, win)) log('[limit] ' + kind + ' limit reached (' + max + ' per ' + (win === DAY ? 'day' : 'minute') + ') for one ' + (/:ip:/.test(k) ? 'address' : 'person'));
      fail(res, 429, 'rate_limited', { wait: limits.waitSeconds(k) });
      return false;
    }
    dayCalls += 1;
    return true;
  }
  function aiFail(res, e, what) {
    const code = e && e.code;
    log('[ai] ' + what + ' failed: ' + code + ' ' + ((e && e.status) || '') + ' ' + ((e && e.detail) || (e && e.message) || ''));
    if (code === 'rate_limited') return fail(res, 429, 'rate_limited', { wait: 30 });
    if (code === 'blocked') return fail(res, 422, 'blocked');
    return fail(res, 503, 'unavailable');
  }
  const okImage = im => im && typeof im.data === 'string' && /^image\/(png|jpeg|webp)$/.test(String(im.mime)) && im.data.length <= 4.1 * 1024 * 1024 && /^[A-Za-z0-9+/=]+$/.test(im.data.slice(0, 200));

  app.post('/api/ai/text', small, needSession(async (req, res, me) => {
    if (!gemini.on) return fail(res, 503, 'unavailable');
    const prompt = typeof (req.body || {}).prompt === 'string' ? req.body.prompt : '';
    if (!prompt.trim() || prompt.length > 24000) return fail(res, 400, 'bad_prompt');
    if (!allow(res, me, req, 'ai', 30, 600)) return;
    try { res.json({ text: (await gemini.generate({ tier: req.body.tier === 'quick' ? 'quick' : 'default', prompt, system: SYSTEM })).trim() }); }
    catch (e) { aiFail(res, e, 'text'); }
  }));
  app.post('/api/ai/json', large, needSession(async (req, res, me) => {
    if (!gemini.on) return fail(res, 503, 'unavailable');
    const b = req.body || {};
    const prompt = typeof b.prompt === 'string' ? b.prompt : '';
    const images = Array.isArray(b.images) ? b.images : [];
    if (!prompt.trim() || prompt.length > 40000) return fail(res, 400, 'bad_prompt');
    if (images.length > 4 || !images.every(okImage)) return fail(res, 400, 'bad_images');
    if (!allow(res, me, req, 'ai', 30, 600)) return;
    try {
      const text = await gemini.generate({ tier: b.tier === 'quick' ? 'quick' : 'default', prompt, images: images.map(im => ({ mime: im.mime, data: im.data })), json: true, system: SYSTEM + ' Reply with one JSON value only, with no markdown and no extra words.' });
      const value = parseJson(text);
      if (value === undefined) { log('[ai] json: the answer was not JSON'); return fail(res, 502, 'unavailable'); }
      res.json({ value });
    } catch (e) { aiFail(res, e, 'json'); }
  }));
  app.post('/api/tts', small, needSession(async (req, res, me) => {
    if (!gemini.on || cfg.voiceOff) return fail(res, 503, 'unavailable');
    const b = req.body || {};
    const text = typeof b.text === 'string' ? b.text.replace(/\s+/g, ' ').trim() : '';
    const guide = b.guide === 'arjun' ? 'arjun' : 'asha';
    const styleName = TONES[b.voice] ? b.voice : (guide === 'asha' ? 'airy' : 'rounded');
    const lang = ACCENT[b.language] ? b.language : 'en';
    if (!text || text.length > 2000) return fail(res, 400, 'bad_text');
    const voice = VOICES[guide][styleName];
    const key = sha256([voice, lang, text].join('\n'));
    let wav = await store.ttsGet(key).catch(() => null);
    if (!wav) {
      if (!allow(res, me, req, 'tts', 40, 900)) return;
      try { wav = await gemini.speak({ text, voice, style: TONES[styleName] + ', ' + ACCENT[lang] + ', at an easy pace' }); }
      catch (e) { return aiFail(res, e, 'voice'); }
      store.ttsPut(key, wav).catch(e => log('[tts] could not keep a clip: ' + (e && e.message)));
    }
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Length', String(wav.length));
    res.end(wav);
  }));
  app.post('/api/stt', express.json({ limit: '4mb' }), needSession(async (req, res, me) => {
    if (!gemini.on) return fail(res, 503, 'unavailable');
    const b = req.body || {};
    const data = typeof b.audio === 'string' ? b.audio : '';
    if (data.length < 2000 || data.length > 2.8 * 1024 * 1024 || !/^[A-Za-z0-9+/=]+$/.test(data.slice(0, 200))) return fail(res, 400, 'bad_audio');
    if (!allow(res, me, req, 'stt', 15, 300)) return;
    try { res.json({ text: await gemini.transcribe({ audio: { mime: 'audio/wav', data }, language: String(b.language || '') }) }); }
    catch (e) { aiFail(res, e, 'transcribe'); }
  }));
  app.use('/api', (req, res) => fail(res, 404, 'not_found'));

  /* ---- the site itself ---- */
  app.use(express.static(SITE, { index: 'index.html', setHeaders: (res, file) => { res.setHeader('Cache-Control', /\.html$/.test(file) ? 'no-cache' : 'public, max-age=3600'); } }));
  app.use((req, res) => res.status(404).type('text/plain').send('Not found'));
  /* errors from the body parser (too large, bad JSON) */
  app.use((err, req, res, next) => { if (res.headersSent) return next(err); fail(res, err && err.type === 'entity.too.large' ? 413 : 400, err && err.type === 'entity.too.large' ? 'too_large' : 'bad_json'); });
  return app;
}

function parseJson(text) {
  const s = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(s); } catch (e) { /* look for the first object or array inside */ }
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { /* fall through */ } }
  const c = s.indexOf('['), d = s.lastIndexOf(']');
  if (c >= 0 && d > c) { try { return JSON.parse(s.slice(c, d + 1)); } catch (e) { /* fall through */ } }
  return undefined;
}

async function main() {
  if (!fs.existsSync(path.join(SITE, 'index.html'))) { log('[server] docs/index.html is missing. Run "npm run build" first.'); process.exit(1); }
  const store = await openStore(cfg, log);
  const gemini = new Gemini(cfg, log);
  if (!gemini.on) log('[gemini] GEMINI_API_KEY is not set: the guide gives ready answers, documents are read with text rules and the voice is the device voice.');
  else gemini.resolve().catch(() => {});
  const app = build(store, gemini);
  const server = app.listen(cfg.port, '0.0.0.0', () => log('[server] Vishwas is running on port ' + cfg.port + ' (database: ' + store.mode + ', AI: ' + (gemini.on ? 'on' : 'off') + ')'));
  const sweep = setInterval(() => { store.purgeSessions().catch(() => {}); }, 6 * 3600 * 1000);
  sweep.unref();
  const stop = () => { server.close(() => { store.close().catch(() => {}).then(() => process.exit(0)); }); setTimeout(() => process.exit(0), 5000).unref(); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}

if (require.main === module) main().catch(e => { console.error('[server] could not start:', e); process.exit(1); });
module.exports = { build, parseJson, cfg };
