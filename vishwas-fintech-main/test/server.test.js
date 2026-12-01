/* Checks the server on its own: accounts, sessions, saved progress, AI, voice, limits and fallbacks.
   Gemini is replaced by a local stand-in. Set TEST_DATABASE_URL to also check the Postgres path;
   without it the server's in-memory store is used. */
const assert = require('assert');
const path = require('path');
const { spawn } = require('child_process');
const mockGemini = require('./mock-gemini');

const PORT = 4310, GPORT = 4311, KEY = 'test-key';
const BASE = 'http://127.0.0.1:' + PORT;
const DB = process.env.TEST_DATABASE_URL || '';
let n = 0;
const ok = name => { n += 1; console.log('ok  ' + name); };

function boot(extraEnv) {
  return new Promise((resolve, reject) => {
    const env = Object.assign({}, process.env, { PORT: String(PORT), GEMINI_API_KEY: KEY, GEMINI_BASE_URL: 'http://127.0.0.1:' + GPORT, DATABASE_URL: DB, NODE_ENV: 'test', RENDER: '' }, extraEnv || {});
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const seen = d => { out += d; if (/is running on port/.test(out)) resolve({ child, out: () => out, stop: () => new Promise(r => { child.once('exit', r); child.kill('SIGTERM'); }) }); };
    child.stdout.on('data', seen); child.stderr.on('data', seen);
    child.once('exit', code => reject(new Error('server exited early (' + code + '):\n' + out)));
    setTimeout(() => reject(new Error('server did not start:\n' + out)), 25000);
  });
}
/* a tiny browser: keeps the session cookie between calls */
function client() {
  let cookie = '';
  return {
    get cookie() { return cookie; },
    async call(method, p, body, headers) {
      const res = await fetch(BASE + p, { method, headers: Object.assign({}, body !== undefined ? { 'Content-Type': 'application/json' } : {}, cookie ? { Cookie: cookie } : {}, headers || {}), body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined });
      const set = res.headers.get('set-cookie');
      if (set) { const m = /vs_sid=([^;]*)/.exec(set); cookie = m && m[1] ? 'vs_sid=' + m[1] : ''; this.lastSetCookie = set; }
      const type = res.headers.get('content-type') || '';
      const data = /json/.test(type) ? await res.json() : Buffer.from(await res.arrayBuffer());
      return { status: res.status, data, headers: res.headers };
    }
  };
}
const isRiff = b => Buffer.isBuffer(b) && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WAVE';

(async () => {
  let pg = null;
  if (DB) { const { Client } = require('pg'); pg = new Client({ connectionString: DB }); await pg.connect(); await pg.query('DROP TABLE IF EXISTS vs_tts, vs_states, vs_sessions, vs_users CASCADE'); }
  const gem = await mockGemini.start(GPORT, KEY);
  let srv = await boot();
  try {
    /* ---- status and the page ---- */
    let r = await client().call('GET', '/api/health');
    assert.deepStrictEqual(r.data, { ok: true, app: 'vishwas', db: DB ? 'postgres' : 'memory', ai: true });
    r = await client().call('GET', '/api/config');
    assert.strictEqual(r.data.app, 'vishwas'); assert.strictEqual(r.data.ai, true); assert.strictEqual(r.data.tts, true); assert.deepStrictEqual(r.data.voices, ['buttery', 'airy', 'glassy', 'rounded']);
    r = await client().call('GET', '/');
    assert.strictEqual(r.status, 200); assert.match(r.data.toString('utf8'), /<title>Vishwas Fintech Prototype<\/title>/);
    assert.match(r.headers.get('content-security-policy'), /default-src 'self'/); assert.strictEqual(r.headers.get('x-content-type-options'), 'nosniff');
    assert.strictEqual(r.headers.get('x-powered-by'), null);
    assert.strictEqual((await client().call('GET', '/api/nothing')).status, 404);
    ok('health, config, page and security headers');

    /* ---- register ---- */
    const a = client();
    const good = { name: 'Atharv Kulkarni', mobile: '9876543210', email: 'atharv@example.com', password: 'test1234' };
    assert.strictEqual((await a.call('POST', '/api/register', Object.assign({}, good, { name: '1' }))).data.error, 'bad_name');
    assert.strictEqual((await a.call('POST', '/api/register', Object.assign({}, good, { mobile: '12345' }))).data.error, 'bad_mobile');
    assert.strictEqual((await a.call('POST', '/api/register', Object.assign({}, good, { email: 'nope' }))).data.error, 'bad_email');
    assert.strictEqual((await a.call('POST', '/api/register', Object.assign({}, good, { password: 'abc' }))).data.error, 'bad_password');
    assert.deepStrictEqual((await a.call('GET', '/api/me')).data, { signedIn: false });
    r = await a.call('POST', '/api/register', good);
    assert.strictEqual(r.status, 201);
    assert.deepStrictEqual(Object.keys(r.data.account).sort(), ['createdAt', 'email', 'id', 'mobile', 'name']);
    assert.strictEqual(r.data.account.name, 'Atharv Kulkarni'); assert.strictEqual(r.data.account.id, '9876543210');
    assert.match(a.lastSetCookie, /HttpOnly/); assert.match(a.lastSetCookie, /SameSite=Lax/); assert.match(a.lastSetCookie, /Max-Age=2592000/);
    assert.strictEqual((await client().call('POST', '/api/register', good)).data.error, 'exists');
    ok('registration checks every field and refuses a second account on the same number');

    /* ---- session and saved progress ---- */
    r = await a.call('GET', '/api/me');
    assert.strictEqual(r.data.account.mobile, '9876543210'); assert.strictEqual(r.data.state, null);
    assert.strictEqual((await a.call('PUT', '/api/state', { state: [1, 2] })).data.error, 'bad_state');
    assert.strictEqual((await a.call('PUT', '/api/state', { state: { balance: 12000, receipts: [{ type: 'loan' }], savedAt: 5 } })).status, 200);
    assert.deepStrictEqual((await a.call('GET', '/api/state')).data.state, { balance: 12000, receipts: [{ type: 'loan' }], savedAt: 5 });
    assert.strictEqual((await client().call('PUT', '/api/state', { state: { x: 1 } })).status, 401);
    ok('progress is saved for the signed-in account only');

    /* ---- requests from other sites and non-JSON posts are refused ---- */
    assert.strictEqual((await a.call('PUT', '/api/state', { state: { x: 1 } }, { Origin: 'https://evil.example' })).status, 403);
    assert.strictEqual((await a.call('POST', '/api/logout', 'a=1', { 'Content-Type': 'application/x-www-form-urlencoded' })).status, 415);
    assert.strictEqual((await a.call('GET', '/api/me')).data.account.mobile, '9876543210', 'the refused calls changed nothing');
    ok('writes from another site and form posts are refused');

    /* ---- sign out, sign in ---- */
    assert.strictEqual((await a.call('POST', '/api/logout', {})).status, 200);
    assert.deepStrictEqual((await a.call('GET', '/api/me')).data, { signedIn: false });
    assert.strictEqual((await a.call('GET', '/api/state')).status, 401);
    const b = client();
    r = await b.call('POST', '/api/login', { mobile: '9123456789', password: 'whatever' });
    assert.strictEqual(r.status, 404); assert.strictEqual(r.data.error, 'no_account');
    for (let left = 4; left >= 1; left--) {
      r = await b.call('POST', '/api/login', { mobile: '9876543210', password: 'wrong-one' });
      assert.strictEqual(r.status, 401); assert.deepStrictEqual(r.data, { error: 'wrong_password', left });
    }
    r = await b.call('POST', '/api/login', { mobile: '9876543210', password: 'wrong-one' });
    assert.strictEqual(r.status, 429); assert.strictEqual(r.data.error, 'locked'); assert.strictEqual(r.data.wait, 30);
    r = await b.call('POST', '/api/login', { mobile: '9876543210', password: 'test1234' });
    assert.strictEqual(r.data.error, 'locked', 'even the right password waits out the lock');
    ok('five wrong passwords lock the number for 30 seconds');

    /* a second account to carry on with */
    const c = client();
    await c.call('POST', '/api/register', { name: 'Meera Joshi', mobile: '9811122233', email: '', password: 'secret77' });
    await c.call('PUT', '/api/state', { state: { balance: 1, savedAt: 9 } });
    await c.call('POST', '/api/logout', {});
    r = await c.call('POST', '/api/login', { mobile: '9811122233', password: 'secret77' });
    assert.strictEqual(r.status, 200); assert.deepStrictEqual(r.data.state, { balance: 1, savedAt: 9 });
    ok('signing in on a fresh browser brings back the saved progress');

    /* ---- AI ---- */
    assert.strictEqual((await client().call('POST', '/api/ai/text', { prompt: 'hi' })).status, 401);
    assert.strictEqual((await c.call('POST', '/api/ai/text', { prompt: '' })).data.error, 'bad_prompt');
    r = await c.call('POST', '/api/ai/text', { prompt: 'Why do you need my PAN?', tier: 'quick' });
    assert.match(r.data.text, /^MOCK-AI: PAN is needed/);
    let g = gem.log.gen[gem.log.gen.length - 1];
    assert.strictEqual(g.model, 'gemini-3.5-flash-lite', 'quick questions go to the small model'); assert.strictEqual(g.via, 'gc'); assert.strictEqual(g.thinking, true);
    assert.match(g.system, /Never ask for or accept an OTP/);
    assert.ok(!/hidden reasoning/.test(r.data.text), 'reasoning parts are left out');
    r = await c.call('POST', '/api/ai/text', { prompt: 'Explain this. Reply only in Hindi.' });
    assert.match(r.data.text, /^MOCK-AI-HI/); assert.strictEqual(gem.log.gen[gem.log.gen.length - 1].model, 'gemini-3.8-flash');
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    r = await c.call('POST', '/api/ai/json', { prompt: 'Read a POLICY and a HOSPITAL ESTIMATE. images 1 to 1 are the HOSPITAL ESTIMATE', images: [{ mime: 'image/png', data: png }] });
    assert.strictEqual(r.data.value.estTotal, 107000, 'JSON wrapped in a code fence is still read'); assert.match(r.data.value.estimateTextFromImages, /read from image/);
    g = gem.log.gen[gem.log.gen.length - 1];
    assert.strictEqual(g.images, 1); assert.strictEqual(g.json, true); assert.strictEqual(g.model, 'gemini-3.8-flash');
    assert.strictEqual((await c.call('POST', '/api/ai/json', { prompt: 'x', images: [{ mime: 'image/gif', data: png }] })).data.error, 'bad_images');
    assert.strictEqual((await c.call('POST', '/api/ai/json', { prompt: 'x', images: new Array(5).fill({ mime: 'image/png', data: png }) })).data.error, 'bad_images');
    r = await c.call('POST', '/api/ai/json', { prompt: 'Read this loan offer', tier: 'quick' });
    assert.strictEqual(r.data.value.amount, 100000);
    ok('AI answers need a session, pick the right model and return clean text or JSON');

    /* ---- voice ---- */
    const before = gem.log.tts.length;
    r = await c.call('POST', '/api/tts', { text: 'Welcome back, Meera.', voice: 'airy', language: 'en', guide: 'asha' });
    assert.strictEqual(r.status, 200); assert.match(r.headers.get('content-type'), /audio\/wav/); assert.ok(isRiff(r.data));
    let tt = gem.log.tts[gem.log.tts.length - 1];
    assert.strictEqual(tt.voice, 'Aoede'); assert.strictEqual(tt.model, 'gemini-3.8-flash-lite-tts'); assert.strictEqual(tt.via, 'interactions'); assert.match(tt.style, /light and friendly, in clear Indian English/);
    r = await c.call('POST', '/api/tts', { text: 'Welcome back, Meera.', voice: 'airy', language: 'en', guide: 'asha' });
    assert.ok(isRiff(r.data)); assert.strictEqual(gem.log.tts.length, before + 1, 'the same line is served from the cache');
    await c.call('POST', '/api/tts', { text: 'नमस्ते, मैं अर्जुन हूँ।', voice: 'rounded', language: 'hi', guide: 'arjun' });
    tt = gem.log.tts[gem.log.tts.length - 1];
    assert.strictEqual(tt.voice, 'Charon'); assert.match(tt.style, /calm and confident, in natural everyday Hindi/);
    await c.call('POST', '/api/tts', { text: 'नमस्कार.', voice: 'nonsense', language: 'mr', guide: 'arjun' });
    assert.strictEqual(gem.log.tts[gem.log.tts.length - 1].voice, 'Charon', 'an unknown style falls back to the guide’s default');
    assert.strictEqual((await c.call('POST', '/api/tts', { text: '' })).data.error, 'bad_text');
    assert.strictEqual((await client().call('POST', '/api/tts', { text: 'hello' })).status, 401);
    ok('voice: right Gemini voice for each guide and style, cached after the first time');

    /* ---- speech to text ---- */
    const wav = mockGemini.toneWav(0.5, 16000).wav.toString('base64');
    r = await c.call('POST', '/api/stt', { audio: wav, language: 'hi' });
    assert.match(r.data.text, /BP की गोली/);
    g = gem.log.gen[gem.log.gen.length - 1];
    assert.strictEqual(g.audio, true); assert.match(g.prompt, /expected language is Hindi/);
    assert.strictEqual((await c.call('POST', '/api/stt', { audio: 'abc' })).data.error, 'bad_audio');
    ok('a short recording is turned into text');

    /* ---- the demo account is a guest: AI works, nothing is saved ---- */
    const d = client();
    r = await d.call('POST', '/api/demo', {});
    assert.deepStrictEqual(r.data, { guest: true }); assert.match(d.lastSetCookie, /Max-Age=86400/);
    assert.deepStrictEqual((await d.call('GET', '/api/me')).data, { signedIn: true, guest: true });
    assert.strictEqual((await d.call('PUT', '/api/state', { state: { balance: 5 } })).status, 200);
    assert.strictEqual((await d.call('GET', '/api/state')).data.state, null);
    assert.match((await d.call('POST', '/api/ai/text', { prompt: 'Why PAN?' })).data.text, /MOCK-AI/);
    ok('demo account: a guest session with AI and no saved data');

    /* ---- when Google changes a request shape, the server finds another route and remembers it ---- */
    gem.flags.rejectThinking = true;
    let at = gem.log.calls;
    assert.match((await c.call('POST', '/api/ai/text', { prompt: 'Why PAN?', tier: 'quick' })).data.text, /MOCK-AI/);
    assert.strictEqual(gem.log.calls - at, 2, 'one refused try, then one that works');
    at = gem.log.calls;
    await c.call('POST', '/api/ai/text', { prompt: 'Why PAN again?', tier: 'quick' });
    assert.strictEqual(gem.log.calls - at, 1, 'the working route is used first next time');
    assert.strictEqual(gem.log.gen[gem.log.gen.length - 1].thinking, false);
    gem.flags.noGenerateContent = true;
    r = await c.call('POST', '/api/ai/json', { prompt: 'Read this loan offer' });
    assert.strictEqual(r.data.value.ratePct, 14); assert.strictEqual(gem.log.gen[gem.log.gen.length - 1].via, 'interactions');
    gem.flags.rejectThinking = false; gem.flags.noGenerateContent = false;
    gem.flags.rejectStyled = true;
    r = await c.call('POST', '/api/tts', { text: 'Second route.', voice: 'glassy', language: 'en', guide: 'asha' });
    assert.ok(isRiff(r.data)); tt = gem.log.tts[gem.log.tts.length - 1];
    assert.strictEqual(tt.voice, 'Erinome'); assert.strictEqual(tt.style, '');
    gem.flags.noInteractionsTts = true;
    r = await c.call('POST', '/api/tts', { text: 'Third route.', voice: 'buttery', language: 'en', guide: 'arjun' });
    assert.ok(isRiff(r.data), 'raw audio from the older route is wrapped as WAV'); tt = gem.log.tts[gem.log.tts.length - 1];
    assert.strictEqual(tt.via, 'gc'); assert.strictEqual(tt.voice, 'Achird');
    assert.strictEqual(r.data.readUInt32LE(24), 24000);
    gem.flags.rejectStyled = false; gem.flags.noInteractionsTts = false;
    ok('fallback routes for text and voice');

    /* ---- limits and outages reach the page as codes it understands ---- */
    gem.flags.rate = true;
    r = await c.call('POST', '/api/ai/text', { prompt: 'Why PAN?' });
    assert.strictEqual(r.status, 429); assert.strictEqual(r.data.error, 'rate_limited');
    r = await c.call('POST', '/api/tts', { text: 'A line that is not cached.', voice: 'airy', language: 'en', guide: 'asha' });
    assert.strictEqual(r.status, 429); assert.strictEqual(r.data.error, 'rate_limited');
    gem.flags.rate = false; gem.flags.down = true;
    r = await c.call('POST', '/api/ai/text', { prompt: 'Why PAN?' });
    assert.strictEqual(r.status, 503); assert.strictEqual(r.data.error, 'unavailable');
    gem.flags.down = false;
    ok('Gemini limits and outages are passed on cleanly');

    /* ---- per-person limit: 30 AI calls a minute ---- */
    const e = client();
    await e.call('POST', '/api/demo', {});
    let last = null;
    for (let i = 0; i < 31; i++) last = await e.call('POST', '/api/ai/text', { prompt: 'Why PAN? ' + i, tier: 'quick' });
    assert.strictEqual(last.status, 429); assert.strictEqual(last.data.error, 'rate_limited'); assert.ok(last.data.wait >= 1);
    ok('one person cannot use more than 30 AI calls a minute');

    /* ---- self test ---- */
    r = await client().call('GET', '/api/selftest');
    assert.strictEqual(r.data.gemini.text.ok, true); assert.strictEqual(r.data.gemini.voice.ok, true);
    assert.deepStrictEqual(r.data.gemini.models, { main: 'gemini-3.8-flash', fast: 'gemini-3.5-flash-lite', tts: 'gemini-3.8-flash-lite-tts' });
    assert.strictEqual(r.data.database.mode, DB ? 'postgres' : 'memory'); assert.strictEqual(r.data.database.counts.users, 2);
    assert.ok(!JSON.stringify(r.data).includes(KEY), 'the key never appears in an answer');
    ok('self test reports each service');

    /* ---- Postgres: what is really stored, and that it survives a restart ---- */
    if (pg) {
      const users = (await pg.query('SELECT * FROM vs_users ORDER BY id')).rows;
      assert.strictEqual(users.length, 2); assert.strictEqual(users[0].mobile, '9876543210'); assert.strictEqual(users[0].name, 'Atharv Kulkarni');
      assert.match(users[0].pw_hash, /^[0-9a-f]{128}$/); assert.match(users[0].pw_salt, /^[0-9a-f]{32}$/);
      assert.ok(!JSON.stringify(users).includes('test1234') && !JSON.stringify(users).includes('secret77'), 'no password is stored');
      const sessions = (await pg.query('SELECT token_hash FROM vs_sessions')).rows;
      const token = c.cookie.replace('vs_sid=', '');
      assert.ok(sessions.length >= 2 && sessions.every(s => /^[0-9a-f]{64}$/.test(s.token_hash) && s.token_hash !== token), 'only hashes of session tokens are stored');
      await srv.stop();
      srv = await boot();
      r = await c.call('GET', '/api/me');
      assert.strictEqual(r.data.account.name, 'Meera Joshi'); assert.deepStrictEqual(r.data.state, { balance: 1, savedAt: 9 });
      const calls = gem.log.tts.length;
      r = await c.call('POST', '/api/tts', { text: 'Welcome back, Meera.', voice: 'airy', language: 'en', guide: 'asha' });
      assert.ok(isRiff(r.data)); assert.strictEqual(gem.log.tts.length, calls, 'the voice cache survives a restart');
      ok('Postgres: hashed passwords and tokens only; accounts, sessions, progress and voice clips survive a restart');
    }

    /* ---- a wrong key: the site still runs, and the self test says why ---- */
    await srv.stop();
    srv = await boot({ GEMINI_API_KEY: 'wrong-key' });
    const f = client();
    await f.call('POST', '/api/demo', {});
    r = await f.call('POST', '/api/ai/text', { prompt: 'Why PAN?' });
    assert.strictEqual(r.status, 503); assert.strictEqual(r.data.error, 'unavailable');
    r = await client().call('GET', '/api/selftest');
    assert.strictEqual(r.data.gemini.text.ok, false); assert.strictEqual(r.data.gemini.text.error, 'auth'); assert.match(r.data.gemini.text.detail, /API key not valid/);
    ok('a wrong Gemini key is reported clearly and nothing crashes');

    /* ---- no key at all ---- */
    await srv.stop();
    srv = await boot({ GEMINI_API_KEY: '' });
    r = await client().call('GET', '/api/config');
    assert.strictEqual(r.data.ai, false); assert.strictEqual(r.data.tts, false);
    ok('with no key the site is told the AI is off');

    console.log('\n' + n + ' server checks passed (' + (DB ? 'Postgres' : 'memory store') + ')');
  } finally {
    await srv.stop().catch(() => {});
    await gem.close();
    if (pg) await pg.end();
  }
})().catch(e => { console.error('FAILED:', e && e.stack ? e.stack.split('\n').slice(0, 8).join('\n') : e); process.exit(1); });
