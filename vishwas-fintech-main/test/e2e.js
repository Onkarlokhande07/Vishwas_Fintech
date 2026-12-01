/* End-to-end run in headless Chrome, three times:
   ai     - the page as a Claude artifact, with stand-in Claude services
   plain  - the page as a plain file with no services at all
   server - the page served by its own server (as on Render), with a stand-in for Gemini.
            Set TEST_DATABASE_URL to run this one against Postgres; otherwise the server keeps data in memory. */
/* Needs Playwright: npm install, then npx playwright install chromium.
   PLAYWRIGHT_PATH and CHROME_PATH can point at copies that are already on the machine. */
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const { spawn } = require('child_process');
const mockGemini = require('./mock-gemini');

const FILE = 'file://' + path.join(__dirname, '..', 'docs', 'index.html');
const SHOTS = path.join(__dirname, 'shots');
const SAMPLES = path.join(__dirname, '..', 'samples');
fs.rmSync(SHOTS, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });

const MOCK = () => {
  const log = window.__mockLog = { speak: [], prompts: [], json: [], jsonImages: [], dict: 0 };
  const handlers = { tts: [], dState: [], dFinal: [], dPartial: [] };
  const tts = {
    speak: (text, opts) => { log.speak.push({ text, opts }); handlers.tts.forEach(h => h({ state: 'speaking' })); return new Promise(r => setTimeout(() => { handlers.tts.forEach(h => h({ state: 'idle', reason: 'completed' })); r({ playedMs: 200 }); }, 120)); },
    stop: () => Promise.resolve(), pause: () => Promise.resolve(), resume: () => Promise.resolve(),
    onState: h => { handlers.tts.push(h); return () => {}; }, onLine: () => () => {}, onPosition: () => () => {},
    languages: () => Promise.resolve(['en', 'hi', 'mr']), voices: () => Promise.resolve(['buttery', 'airy', 'glassy', 'rounded']), active: () => false, setRate: () => Promise.resolve()
  };
  let dState = 'idle';
  const dictation = {
    start: opts => { log.dict++; dState = 'listening'; handlers.dState.forEach(h => h({ state: 'listening' }));
      setTimeout(() => { handlers.dFinal.forEach(h => h({ text: 'हाँ, 2021 से रोज़ BP की गोली लेती हूँ' })); }, 150);
      return Promise.resolve(); },
    stop: () => { dState = 'idle'; handlers.dState.forEach(h => h({ state: 'idle', reason: 'stopped' })); return Promise.resolve(); },
    onPartial: h => { handlers.dPartial.push(h); return () => {}; }, onFinal: h => { handlers.dFinal.push(h); return () => {}; },
    onState: h => { handlers.dState.push(h); return () => {}; }, active: () => dState !== 'idle'
  };
  const sample = (input, opts) => {
    log.prompts.push(input);
    return new Promise(r => setTimeout(() => {
      const hi = /Reply only in Hindi/.test(input);
      const text = hi ? 'MOCK-AI-HI: KYC नियमों के लिए PAN चाहिए।' : 'MOCK-AI: PAN is needed under KYC rules and only your chosen company sees it.';
      if (opts && opts.onText) opts.onText({ text, delta: text });
      r({ text, truncated: false, modelTierApplied: 'quick' });
    }, 100));
  };
  const SUN = { insurer: 'Sample General Insurance Co. Ltd.', policyNo: 'ASP/2026/778812', patient: 'Sunita Deshmukh', hospital: 'Sunrise Multispeciality Hospital, Nashik', sumInsured: 300000, roomLimit: 0, roomLimitPct: 1, copayPct: 20, proportionate: true, consumablesCovered: false, roomRate: 4500, days: 3, otherCharges: 90000, consumables: 3500, estTotal: 107000,
    items: [{ label: 'Surgeon fee', amount: 40000 }, { label: 'OT charges', amount: 20000 }, { label: 'Medicines', amount: 18000 }, { label: 'Lab tests', amount: 12000 }],
    quotes: { sumInsured: 'Sum Insured: Rs 3,00,000 per policy year', room: 'Section 3.1 Room Rent: payable up to 1% of Sum Insured per day.', proportionate: 'Section 3.2 Proportionate deduction', consumables: 'Section 5.4 Consumables and non-medical items are not payable.', copay: 'Section 8 Co-payment: 20%' },
    policyTextFromImages: '', estimateTextFromImages: '' };
  sample.json = (input, opts) => {
    log.json.push(input); log.jsonImages.push(opts && opts.images ? opts.images.length : 0);
    return new Promise(r => setTimeout(() => {
      if (/loan offer/.test(input)) r({ lender: 'Lender A (sample)', amount: 100000, ratePct: 14, months: 24, feePct: 2, feeFlat: 0, insurance: 1499, lateFee: 500, penalPctMonthly: 2 });
      else if (/a POLICY and a HOSPITAL ESTIMATE/.test(input)) {
        if (/CITY CARE/.test(input)) r({ insurer: '', policyNo: 'FH-5L-0042871', patient: 'Ramesh Patil', hospital: 'City Care Hospital, Pune', sumInsured: 500000, roomLimit: 5000, roomLimitPct: 0, copayPct: 10, proportionate: true, consumablesCovered: false, roomRate: 8000, days: 4, otherCharges: 160000, consumables: 6000, estTotal: 198000, items: [], quotes: {}, policyTextFromImages: '', estimateTextFromImages: '' });
        else r(Object.assign({}, SUN, opts && opts.images ? { estimateTextFromImages: 'Sunrise Multispeciality Hospital (read from image)\nGrand Total Rs 1,07,000' } : {}));
      } else if (/proposal form/.test(input)) r({ answer: 'yes', hasDetail: true, entry: 'Takes a BP tablet daily since 2021', readBack: '2021 से रोज़ BP की गोली' });
      else r({});
    }, 100));
  };
  sample.limits = () => Promise.resolve({ maxPromptBytes: 262144, images: { maxCount: 4, maxInputBytes: 20000000, mediaTypes: ['image/png', 'image/jpeg'] } });
  const downloads = { save: ({ filename, data }) => { log.saved = { filename, len: data.length }; return Promise.resolve({ status: 'saved' }); } };
  /* a small document store that survives reloads, standing in for the artifact database */
  const load = () => { try { return JSON.parse(localStorage.getItem('mockdb') || '{}'); } catch (e) { return {}; } };
  const put = m => localStorage.setItem('mockdb', JSON.stringify(m));
  const doc = p => ({
    get: () => new Promise(r => setTimeout(() => { const m = load(); r({ exists: p in m, data: () => m[p], id: p.split('/').pop() }); }, 20)),
    set: d => new Promise(r => setTimeout(() => { const m = load(); m[p] = JSON.parse(JSON.stringify(d)); put(m); r(); }, 20)),
    delete: () => { const m = load(); delete m[p]; put(m); return Promise.resolve(); }
  });
  const db = { collection: cp => ({ doc: id => doc(cp + '/' + id) }), doc };
  const user = { id: () => Promise.resolve('viewer-1'), isOwner: () => Promise.resolve(true) };
  const caps = { sample, tts, dictation, downloads, db, user };
  window.claude = { use: name => new Promise(r => setTimeout(() => r(caps[name] || null), 40)) };
};

/* The browser's speech recognition, replaced by one that "hears" a fixed sentence. */
const FAKE_SR = () => {
  window.SpeechRecognition = window.webkitSpeechRecognition = function () {
    const r = this;
    r.start = () => {
      window.__srLang = r.lang;
      setTimeout(() => { if (r.onstart) r.onstart(); }, 20);
      setTimeout(() => { if (r.onresult) r.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'Is my PAN safe here' }], { isFinal: true })] }); }, 90);
      setTimeout(() => { if (r.onend) r.onend(); }, 150);
    };
    r.stop = () => { setTimeout(() => { if (r.onend) r.onend(); }, 10); };
  };
};
/* A device voice, so the fallback from the server voice can be seen. */
const FAKE_SYNTH = () => {
  window.__spoken = [];
  const voices = [{ name: 'Test Hindi Female', lang: 'hi-IN' }, { name: 'Test English Male Ravi', lang: 'en-IN' }];
  const synth = { getVoices: () => voices, addEventListener() {}, cancel() {}, speak(u) { window.__spoken.push({ text: u.text, voice: u.voice && u.voice.name }); setTimeout(() => { if (u.onstart) u.onstart(); }, 5); setTimeout(() => { if (u.onend) u.onend(); }, 30); } };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, get: () => synth });
  window.SpeechSynthesisUtterance = function (text) { this.text = text; };
};
/* A browser with no speech recognition of its own, so the page records and the server transcribes. */
const NO_SR = () => { Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: undefined }); Object.defineProperty(window, 'webkitSpeechRecognition', { configurable: true, value: undefined }); };
const SPORT = 4320, GPORT = 4321, GKEY = 'e2e-key';
function bootServer() {
  return new Promise((resolve, reject) => {
    const env = Object.assign({}, process.env, { PORT: String(SPORT), GEMINI_API_KEY: GKEY, GEMINI_BASE_URL: 'http://127.0.0.1:' + GPORT, DATABASE_URL: process.env.TEST_DATABASE_URL || '', NODE_ENV: 'test', RENDER: '', LIMIT_SCALE: '20' }); /* the test clicks far faster than a person */
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const seen = d => { out += d; if (/is running on port/.test(out)) resolve({ out: () => out, stop: () => new Promise(r => { child.once('exit', r); child.kill('SIGTERM'); }) }); };
    child.stdout.on('data', seen); child.stderr.on('data', seen);
    child.once('exit', code => reject(new Error('server exited early (' + code + '):\n' + out)));
    setTimeout(() => reject(new Error('server did not start:\n' + out)), 25000);
  });
}

async function run(label, mode, gem) {
  const withClaude = mode === 'ai', server = mode === 'server', aiOn = withClaude || server;
  /* the proxy is for the PDF reader and fonts; calls to the local server must not go through it */
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1,localhost' } : undefined;
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], proxy });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true, acceptDownloads: true });
  if (withClaude) await ctx.addInitScript(MOCK);
  if (server) await ctx.addInitScript(FAKE_SR);
  const page = await ctx.newPage();
  /* what the guide last said aloud, what the AI was last asked: from the Claude stand-in or from the Gemini stand-in */
  const GV = { asha: { buttery: 'Sulafat', airy: 'Aoede', glassy: 'Erinome', rounded: 'Gacrux' }, arjun: { buttery: 'Achird', airy: 'Puck', glassy: 'Iapetus', rounded: 'Charon' } };
  const lastSpeak = async () => {
    await page.waitForTimeout(250);
    if (withClaude) { const sp = (await page.evaluate(() => window.__mockLog.speak)).pop(); return { text: sp.text, voice: sp.opts.voice, language: sp.opts.language }; }
    const tt = gem.log.tts[gem.log.tts.length - 1];
    return { text: tt.text, voice: tt.voice, language: /Hindi/.test(tt.style) ? 'hi' : /Marathi/.test(tt.style) ? 'mr' : 'en' };
  };
  const voiceName = (style, guide) => (withClaude ? style : GV[guide || 'asha'][style]);
  const lastPrompt = async () => (withClaude ? (await page.evaluate(() => window.__mockLog.prompts)).pop() : gem.log.gen.filter(g => !g.json).pop().prompt);
  const lastJson = async () => (withClaude ? { prompt: (await page.evaluate(() => window.__mockLog.json)).pop(), images: (await page.evaluate(() => window.__mockLog.jsonImages)).pop() } : (() => { const g = gem.log.gen.filter(x => x.json || x.images).pop(); return { prompt: g.prompt, images: g.images }; })());
  const problems = [];
  /* On a server, a refused sign-in is an ordinary 4xx answer that the browser also prints; anything else printed as an error is a problem. */
  const expected = t => server && /Failed to load resource: the server responded with a status of (401|404|409|429)/.test(t);
  page.on('console', m => { if ((m.type() === 'error' && !expected(m.text())) || /missing-/.test(m.text())) problems.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', e => problems.push('pageerror: ' + e.message));
  await page.goto(server ? 'http://127.0.0.1:' + SPORT + '/' : FILE);
  await page.waitForSelector('#loginBtn');
  const cap = () => page.textContent('.g-caption');
  const view = () => page.textContent('#view');
  const shot = async name => page.screenshot({ path: path.join(SHOTS, label + '-' + name + '.png'), fullPage: true });
  const nav = async r => { await page.evaluate(rr => { location.hash = rr; }, r); await page.waitForTimeout(160); };

  /* ---- sign in and register ---- */
  await page.waitForTimeout(300);
  const noDb = server && !process.env.TEST_DATABASE_URL;
  assert.match(await page.textContent('#storeNote'), noDb ? /no database connected, so accounts last only until it restarts/ : aiOn ? /saved in this app’s database/ : /on this device only/);
  await shot('login');
  await page.click('#loginBtn');
  assert.match(await page.textContent('#authErr'), /10-digit mobile/);
  await page.fill('#loginMobile', '9876543210'); await page.fill('#loginPw', 'whatever');
  await page.click('#loginBtn'); await page.waitForTimeout(300);
  assert.match(await page.textContent('#authErr'), /No account with this number/);
  await page.click('#toRegister');
  await page.click('#registerBtn');
  assert.match(await page.textContent('#authErr'), /Enter your full name/);
  await page.fill('#regName', 'Atharv Kulkarni');
  await page.fill('#regMobile', '12345');
  await page.click('#registerBtn');
  assert.match(await page.textContent('#authErr'), /10-digit mobile/);
  await page.fill('#regMobile', '9876543210');
  await page.fill('#regEmail', 'not-an-email');
  await page.click('#registerBtn');
  assert.match(await page.textContent('#authErr'), /Check the email/);
  await page.fill('#regEmail', 'atharv@example.com');
  await page.fill('#regPw', 'abc');
  await page.click('#registerBtn');
  assert.match(await page.textContent('#authErr'), /at least 6/);
  await page.fill('#regPw', 'test1234'); await page.fill('#regPw2', 'test9999');
  await page.click('#registerBtn');
  assert.match(await page.textContent('#authErr'), /don’t match/);
  await page.fill('#regPw2', 'test1234');
  /* typed values survive a language switch */
  await page.click('#langSeg button[lang="hi"]');
  assert.strictEqual(await page.inputValue('#regName'), 'Atharv Kulkarni');
  assert.strictEqual(await page.inputValue('#regPw'), 'test1234');
  await page.click('#langSeg button[lang="en"]');
  await shot('register');
  await page.click('#registerBtn');
  assert.match(await page.textContent('#authErr'), /Tick the box/);
  await page.check('#regAgree');
  await page.click('#registerBtn');
  await page.waitForSelector('#homeKyc');
  assert.match(await view(), /Namaste, Atharv/);
  assert.match(await cap(), /Account created. Welcome, Atharv/);
  /* what the database holds */
  if (server) {
    const kept = await page.evaluate(() => ({ acct: localStorage.getItem('vishwas.db.acct_9876543210'), all: JSON.stringify(Object.assign({}, localStorage)) }));
    assert.strictEqual(kept.acct, null, 'on a server the account is not kept in the browser'); assert.ok(!kept.all.includes('test1234'));
    const cookies = await ctx.cookies();
    const sid = cookies.find(c => c.name === 'vs_sid');
    assert.ok(sid && sid.httpOnly && sid.sameSite === 'Lax', 'the session cookie cannot be read by page scripts');
    const me = await page.evaluate(() => fetch('/api/me').then(r => r.json()));
    assert.strictEqual(me.account.name, 'Atharv Kulkarni'); assert.strictEqual(me.account.mobile, '9876543210'); assert.strictEqual(me.account.email, 'atharv@example.com');
    assert.ok(!JSON.stringify(me).includes('test1234') && !('pwHash' in me.account), 'the server never sends the password or its hash');
  }
  /* the session record is written a moment after the home screen appears */
  if (!server) await page.waitForFunction(wc => { try { return wc ? !!JSON.parse(localStorage.getItem('mockdb') || '{}')['data/users/viewer-1/session'] : !!localStorage.getItem('vishwas.db.session'); } catch (e) { return false; } }, withClaude, { timeout: 5000 });
  const stored = server ? null : await page.evaluate(wc => {
    if (wc) { const m = JSON.parse(localStorage.getItem('mockdb')); return { acct: m['data/users/viewer-1/acct_9876543210'], sess: m['data/users/viewer-1/session'], raw: localStorage.getItem('mockdb'), localAcct: localStorage.getItem('vishwas.db.acct_9876543210') }; }
    return { acct: JSON.parse(localStorage.getItem('vishwas.db.acct_9876543210')), sess: JSON.parse(localStorage.getItem('vishwas.db.session')), raw: localStorage.getItem('vishwas.db.acct_9876543210') };
  }, withClaude);
  if (!server) {
    assert.strictEqual(stored.acct.name, 'Atharv Kulkarni'); assert.strictEqual(stored.acct.mobile, '9876543210'); assert.strictEqual(stored.acct.email, 'atharv@example.com');
    assert.ok(stored.acct.hash && stored.acct.salt && stored.acct.iter === 150000, 'hash, salt and iterations stored');
    assert.ok(!stored.raw.includes('test1234'), 'the password itself is never stored');
    assert.strictEqual(stored.sess.id, '9876543210');
  }
  if (withClaude) assert.strictEqual(stored.localAcct, null, 'in database mode the account is not copied to the device');
  /* still signed in after a reload */
  await page.waitForTimeout(1500);
  await page.reload(); await page.waitForSelector('#homeKyc');
  assert.match(await view(), /Namaste, Atharv/);
  /* sign out, wrong password, right password, duplicate registration */
  await nav('profile');
  assert.match(await view(), noDb ? /no database connected/ : aiOn ? /saved in the database/ : /saved on this device only/);
  await page.click('#logoutBtn'); await page.waitForSelector('#loginBtn');
  await page.fill('#loginMobile', '9876543210'); await page.fill('#loginPw', 'wrong-one');
  await page.click('#loginBtn'); await page.waitForTimeout(500);
  assert.match(await page.textContent('#authErr'), /Wrong password. 4 tries left/);
  await page.click('#toRegister');
  await page.fill('#regName', 'Someone Else'); await page.fill('#regMobile', '9876543210'); await page.fill('#regEmail', '');
  await page.fill('#regPw', 'another1'); await page.fill('#regPw2', 'another1'); await page.check('#regAgree');
  await page.click('#registerBtn'); await page.waitForTimeout(500);
  assert.match(await page.textContent('#authErr'), /already registered/);
  await page.click('#toLogin');
  await page.fill('#loginMobile', '9876543210'); await page.fill('#loginPw', 'test1234');
  await page.click('#loginBtn'); await page.waitForSelector('#homeKyc');
  assert.match(await cap(), /Welcome back, Atharv/);
  if (aiOn) { const sp = await lastSpeak(); assert.match(sp.text, /Welcome back/); assert.strictEqual(sp.voice, voiceName('airy')); assert.strictEqual(sp.language, 'en'); }

  /* ---- sections: each tool only where it belongs ---- */
  assert.strictEqual(await page.locator('#tabs button').count(), 4);
  assert.deepStrictEqual(await page.locator('#tabs button').allTextContents(), ['Home', 'Pay', 'Finance', 'Profile']);
  const home = await view();
  ['Loan Truth Card', 'Health Questions', 'Cashless Clock', 'Trust Guide'].forEach(s => assert.ok(!home.includes(s), 'Home does not show ' + s));
  await shot('home');
  await page.click('#tabs button[data-tab="finance"]'); await page.waitForTimeout(150);
  const fin = await view();
  ['Loans', 'Insurance', 'Loan Truth Card', 'Health Questions', 'Cashless Clock'].forEach(s => assert.ok(fin.includes(s), 'Finance shows ' + s));
  assert.ok(!fin.includes('Trust Guide') && !/Honest Disclosure/.test(fin), 'Finance has no KYC tool and no old name');
  await shot('finance');
  await nav('profile');
  assert.match(await view(), /Trust Guide/);
  await shot('profile');

  /* ---- the guide keeps questions through a language change ---- */
  await page.click('#profileKyc'); await page.waitForTimeout(150);
  await page.click('text=Send the code'); await page.click('#kycNext');
  assert.match(await page.textContent('#view h1'), /PAN/);
  await page.fill('#askInput', aiOn ? 'Why do you need my PAN?' : 'Who sees my PAN?');
  await page.click('.g-ask button[type="submit"]'); await page.waitForTimeout(400);
  const ans = aiOn ? /MOCK-AI: PAN is needed/ : /lender or fund house/;
  assert.match(await cap(), ans);
  assert.match(await page.textContent('.g-thread'), ans);
  await page.fill('#askInput', 'half typed question');
  await page.click('#langSeg button[lang="hi"]'); await page.waitForTimeout(200);
  const thread = await page.textContent('.g-thread');
  assert.match(thread, aiOn ? /Why do you need my PAN\?/ : /Who sees my PAN\?/, 'the question is kept after switching language');
  assert.match(thread, ans, 'the answer is kept after switching language');
  assert.strictEqual(await page.inputValue('#askInput'), 'half typed question', 'a half-typed question is kept too');
  assert.ok(await page.isVisible('#reaskBtn'), 'offer to answer again in Hindi');
  await page.fill('#askInput', '');
  await page.click('#reaskBtn'); await page.waitForTimeout(400);
  assert.match(await page.textContent('.g-thread'), aiOn ? /MOCK-AI-HI/ : /लोन कंपनी या फ़ंड हाउस/);
  assert.strictEqual(await page.locator('.g-thread .you').count(), 2);
  await shot('chat-kept-hi');
  await page.reload(); await page.waitForSelector('#kycNext');
  assert.strictEqual(await page.locator('.g-thread .you').count(), 2, 'questions are saved with the account');
  await page.click('#langSeg button[lang="en"]');
  await page.fill('#askInput', 'Can I tell you my OTP?');
  await page.click('.g-ask button[type="submit"]'); await page.waitForTimeout(200);
  assert.match(await cap(), /Never share your OTP/);

  /* ---- KYC (Profile) ---- */
  assert.match(await view(), /ATHARV KULKARNI/);
  await page.click('#kycNext');
  await page.click('text=Allow DigiLocker to share'); await page.click('#kycNext');
  await page.click('text=Try a sample photo');
  assert.match(await page.textContent('#view .result'), /Too dark/);
  await page.click('text=Try a sample photo');
  assert.match(await page.textContent('#view .result'), /Clear photo/);
  await page.click('#kycNext');
  await page.click('text=Check with ₹1'); await page.waitForTimeout(1500);
  assert.match(await view(), /Name matched: ATHARV KULKARNI/);
  await page.click('#kycNext');
  assert.match(await page.textContent('#view h1'), /KYC done/);
  await page.click('text=Back to Profile'); await page.waitForTimeout(150);
  assert.match(await page.textContent('#kycCard'), /KYC done/);

  /* ---- Loans (Finance) ---- */
  await nav('finance'); await page.click('#openLoans'); await page.waitForTimeout(150);
  await page.click('text=See real cost >> nth=0'); await page.waitForTimeout(150);
  const tv = await view();
  ['₹96,141', '₹1,15,224', '₹19,083', '18%'].forEach(s => assert.ok(tv.includes(s), 'truth card shows ' + s));
  /* ---- the understanding check under the card ---- */
  const uc = () => page.textContent('#ucCard');
  assert.match(await uc(), /Did this card explain the loan clearly\?/);
  assert.match(await uc(), /3 short questions before you go on/);
  assert.ok(await page.isDisabled('#ucContinue'), 'Continue is locked before the check');
  await shot('truth');
  await page.click('text=Save receipt');
  await page.click('#ucStart');
  assert.match(await page.textContent('#ucQ'), /The loan is ₹1,00,000\. How much money will actually reach your bank account\?/);
  assert.match(await cap(), /How much money will actually reach your bank account/);
  if (aiOn) assert.match((await lastSpeak()).text, /How much money will actually reach your bank account/, 'the guide asks the question aloud');
  assert.strictEqual(await page.locator('#ucCard .uc-opt').count(), 3);
  await page.click('#ucCard .uc-opt:has-text("₹1,00,000")');
  assert.match(await page.textContent('#ucWhy'), /Not quite\. Here is that part again\./);
  assert.match(await page.textContent('#ucWhy'), /₹3,859 of fees and charges is cut before the money is sent\. So ₹96,141 reaches your account/);
  assert.match(await cap(), /Now try the question again/);
  assert.ok(!(await page.isVisible('#ucNext')), 'no way forward after a wrong answer');
  assert.ok(await page.isDisabled('#ucContinue'), 'Continue stays locked after a wrong answer');
  await page.click('#ucShow'); await page.waitForTimeout(80);
  assert.ok(await page.evaluate(() => document.getElementById('bigHand').classList.contains('flash')), 'the card number is pointed out');
  if (aiOn) {
    await page.click('#ucAnother'); await page.waitForTimeout(400);
    assert.match(await page.textContent('.g-thread'), /Explain in very simple words why I get ₹96,141 when the loan is ₹1,00,000/);
    const pr = await lastPrompt();
    assert.match(pr, /Screen: Loan Truth Card/); assert.match(pr, /Quick check on this card: 3 short questions/);
    await shot('truth-check-wrong');
  } else {
    assert.ok(!(await page.isVisible('#ucAnother')), 'no AI button without the AI');
    await shot('truth-check-wrong');
  }
  await page.click('#ucCard .uc-opt:has-text("₹96,141")');
  assert.match(await uc(), /Right\. ₹96,141 reaches your account, because ₹3,859 of fees and charges is cut first/);
  assert.match(await page.textContent('#ucNext'), /Next question/);
  await page.click('#ucNext');
  assert.match(await page.textContent('#ucQ'), /Over 24 months, how much will you pay back in total\?/);
  assert.match(await uc(), /Question 2 of 3/);
  await page.click('#ucCard .uc-opt:has-text("₹1,15,224")');
  await page.click('#ucNext');
  assert.match(await page.textContent('#ucQ'), /change your mind the next day/);
  await page.click('#ucCard .uc-opt:has-text("Yes, but I pay a penalty")');
  assert.match(await page.textContent('#ucWhy'), /cooling-off period of at least 1 day/);
  await page.click('#ucShow'); await page.waitForTimeout(80);
  assert.ok(await page.evaluate(() => document.getElementById('coolCard').classList.contains('flash')));
  await page.click('#ucCard .uc-opt:has-text("Yes, with no penalty")');
  assert.match(await page.textContent('#ucNext'), /Finish/);
  await page.click('#ucNext');
  assert.match(await uc(), /You understood this loan/);
  assert.match(await uc(), /All 3 questions answered\. 1 right on the first try\./);
  assert.match(await cap(), /That’s all 3\. You now know the main points of this loan/);
  assert.ok(!(await page.isDisabled('#ucContinue')), 'Continue opens after the check');
  await shot('truth-check-done');
  await page.click('#ucContinue');
  assert.match(await uc(), /No loan was applied for/);
  assert.ok(!(await page.isVisible('#ucContinue')));
  /* the result is saved with the account, and a changed offer needs a new check */
  await page.waitForTimeout(1500);
  await page.reload(); await page.waitForSelector('#ucCard');
  assert.match(await uc(), /You understood this loan/);
  await page.click('text=Remove the optional insurance');
  assert.match(await uc(), /Did this card explain the loan clearly\?/, 'new numbers, new check');
  assert.ok(await page.isDisabled('#ucContinue'));
  await page.click('text=Add the insurance back');
  assert.match(await uc(), /You understood this loan/);
  await nav('compare');
  assert.ok((await view()).includes('Lender C has the lowest interest rate, but Lender B costs ₹3,745 less in total.'));
  await nav('loan-doc');
  await page.click('text=Use the sample offer letter'); await page.click('text=Read the numbers'); await page.waitForTimeout(400);
  assert.strictEqual(await page.inputValue('#lf-amount'), '100000');
  await page.click('#makeCard'); await page.waitForTimeout(150);
  assert.ok((await view()).includes('₹19,083'));

  /* ---- Health Questions (Insurance) ---- */
  await nav('insurance'); await page.click('#openHealth'); await page.waitForTimeout(150);
  assert.match(await page.textContent('#view h1'), /Health Questions/);
  await page.click('#discStart');
  await page.click('#ansYes'); await page.click('text=Use a sample answer'); await page.click('#saveAns'); await page.waitForTimeout(400);
  assert.match(await page.textContent('#view .readback'), /I wrote: Yes/);
  await page.click('#confirmAns');
  for (let q = 2; q <= 6; q++) { await page.click('#ansNo'); await page.click('#confirmAns'); }
  assert.match(await view(), /Your health answers receipt/);
  await page.click('text=Back to Insurance'); await page.waitForTimeout(150);

  /* ---- Cashless Clock: sample documents ---- */
  await page.click('#openClock'); await page.waitForTimeout(150);
  await page.click('#readClaim');
  assert.match(await page.textContent('#upErr'), /Add both/);
  await page.click('#useSampleDocs');
  assert.strictEqual(await page.locator('.files li').count(), 2);
  await page.click('#readClaim'); await page.waitForSelector('#calcClaim');
  const fv = async k => page.inputValue('#cf-' + k);
  assert.deepStrictEqual([await fv('sumInsured'), await fv('roomLimit'), await fv('copayPct'), await fv('roomRate'), await fv('days'), await fv('otherCharges'), await fv('consumables'), await fv('estTotal')], ['500000', '5000', '10', '8000', '4', '160000', '6000', '198000']);
  assert.ok(await page.isChecked('#cf-proportionate')); assert.ok(!(await page.isChecked('#cf-consumablesCovered')));
  await page.click('#calcClaim'); await page.waitForTimeout(150);
  let cc = await view();
  ['₹1,98,000', '₹1,08,000', '₹90,000'].forEach(s => assert.ok(cc.includes(s), 'sample estimate shows ' + s));

  /* ---- Cashless Clock: uploaded PDFs ---- */
  await page.click('text=Use different documents'); await page.waitForTimeout(100);
  await page.locator('.slot[data-slot="policy"] .btn-link').first().click();
  await page.locator('.slot[data-slot="estimate"] .btn-link').first().click();
  assert.strictEqual(await page.locator('.files li').count(), 0);
  await page.setInputFiles('#up-policy', path.join(__dirname, 'not-a-doc.txt')); await page.waitForTimeout(300);
  assert.match(await page.textContent('#upErr'), /couldn’t be opened/);
  await page.setInputFiles('#up-policy', path.join(SAMPLES, 'sample-policy.pdf'));
  await page.waitForSelector('.slot[data-slot="policy"] .files li', { timeout: 30000 });
  assert.match(await page.textContent('.slot[data-slot="policy"] .files'), /Text taken from 1 page/);
  await page.setInputFiles('#up-estimate', path.join(SAMPLES, 'sample-hospital-estimate.pdf'));
  await page.waitForSelector('.slot[data-slot="estimate"] .files li', { timeout: 30000 });
  await shot('cashless-upload');
  await page.click('#readClaim'); await page.waitForSelector('#calcClaim');
  assert.deepStrictEqual([await fv('sumInsured'), await fv('roomLimit'), await fv('copayPct'), await fv('roomRate'), await fv('days'), await fv('otherCharges'), await fv('consumables'), await fv('estTotal')], ['300000', '3000', '20', '4500', '3', '90000', '3500', '107000']);
  assert.strictEqual(await fv('patient'), 'Sunita Deshmukh'); assert.strictEqual(await fv('policyNo'), 'ASP/2026/778812');
  assert.match(await fv('hospital'), /Sunrise Multispeciality Hospital/); assert.match(await fv('insurer'), /Sample General Insurance/);
  assert.match(await page.textContent('#txt-policy'), /Room Rent: payable up to 1% of Sum Insured per day/);
  assert.match(await page.textContent('#txt-estimate'), /Grand Total/);
  assert.match(await view(), aiOn ? /Read by AI/ : /Read with text rules/);
  await shot('cashless-check');
  await page.click('#calcClaim'); await page.waitForTimeout(150);
  cc = await view();
  ['₹1,07,000', '₹55,200', '₹51,800', '₹4,500', '₹30,000', '₹3,500', '₹13,800', 'Sunita Deshmukh'].forEach(s => assert.ok(cc.includes(s), 'PDF estimate shows ' + s));
  assert.match(cc, /Policy line: Section 3.1 Room Rent/);
  await page.click('#roomWithin');
  cc = await view();
  assert.ok(cc.includes('₹23,300') && cc.includes('₹79,200'), 'room within limit numbers');
  /* a corrected value changes the result */
  await page.click('#roomActual'); await page.click('#editValues'); await page.fill('#cf-copayPct', '10'); await page.click('#calcClaim'); await page.waitForTimeout(150);
  assert.ok((await view()).includes('₹44,900'), 'edited co-pay recalculates');
  await page.click('#editValues'); await page.fill('#cf-copayPct', '20'); await page.click('#calcClaim'); await page.waitForTimeout(150);

  /* ---- Cashless Clock: a photo and a scanned PDF ---- */
  await page.click('text=Use different documents'); await page.waitForTimeout(100);
  await page.locator('.slot[data-slot="estimate"] .btn-link').first().click();
  await page.setInputFiles('#up-estimate', [path.join(SAMPLES, 'sample-hospital-estimate-photo.png'), path.join(__dirname, 'fixtures-scan.pdf')]);
  await page.waitForFunction(() => document.querySelectorAll('.slot[data-slot="estimate"] .files li').length === 2, null, { timeout: 30000 });
  const estFiles = await page.textContent('.slot[data-slot="estimate"] .files');
  assert.match(estFiles, /Photo, will be read by AI/); assert.match(estFiles, /Scanned PDF: 1 page/);
  await page.click('#readClaim'); await page.waitForTimeout(600);
  if (aiOn) {
    await page.waitForSelector('#calcClaim');
    const sent = await lastJson();
    assert.strictEqual(sent.images, 2, 'the photo and the scanned page went to the AI reader');
    assert.match(sent.prompt, /images 1 to 2 are the HOSPITAL ESTIMATE/);
    assert.match(await page.textContent('#txt-estimate'), /read from image/);
    assert.strictEqual(await fv('estTotal'), '107000');
    await page.click('#calcClaim'); await page.waitForTimeout(150);
    assert.ok((await view()).includes('₹51,800'));
  } else {
    assert.match(await page.textContent('#upErr'), /need the AI to read them/);
    await page.locator('.slot[data-slot="estimate"] .btn-link').first().click();
    await page.locator('.slot[data-slot="estimate"] .btn-link').first().click();
    await page.click('.slot[data-slot="estimate"] summary');
    await page.fill('#paste-estimate', 'Sunrise Multispeciality Hospital, Nashik - Cost Estimate\nPatient Name: Sunita Deshmukh\nDeluxe room Rs 4,500 per day x 3 days Rs 13,500\nSurgeon fee Rs 40,000\nOT charges Rs 20,000\nMedicines Rs 18,000\nLab tests Rs 12,000\nConsumables Rs 3,500\nGrand Total Rs 1,07,000');
    await page.click('#readClaim'); await page.waitForSelector('#calcClaim');
    await page.click('#calcClaim'); await page.waitForTimeout(150);
    assert.ok((await view()).includes('₹51,800'), 'pasted text gives the same estimate');
  }

  /* ---- the two clocks and the complaint ---- */
  await page.click('#start-c1'); await page.waitForTimeout(600);
  const left1 = await page.textContent('[data-left="c1"]');
  assert.ok(/^\d\d:\d\d$/.test(left1) && left1 !== '60:00', 'clock 1 is counting: ' + left1);
  await page.click('#approve-c1');
  await page.click('#start-c2'); await page.click('#skip-c2'); await page.waitForTimeout(600);
  const comp = await page.textContent('#complaint pre');
  assert.match(comp, /within 3 hours/); assert.match(comp, /Sunrise Multispeciality Hospital/); assert.match(comp, /Policy ASP\/2026\/778812/); assert.match(comp, /Atharv Kulkarni/); assert.match(comp, /98XXXXXX10/);
  await shot('cashless-result');
  await page.click('#saveClock');

  /* ---- receipts ---- */
  await page.click('#rcptBtn'); await page.waitForTimeout(150);
  assert.strictEqual(await page.locator('#view article.rcpt').count(), 4, 'four receipts');
  assert.match(await page.textContent('#view article.rcpt[data-type="loan"]'), /Quick check3 of 3 understood, 1 on the first try/, 'the loan receipt carries the check result');
  if (withClaude) { await page.click('#view article.rcpt >> nth=0 >> text=Save as file'); await page.waitForTimeout(150); assert.ok(/\.txt$/.test((await page.evaluate(() => window.__mockLog.saved)).filename)); }
  if (server) {
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#view article.rcpt >> nth=0 >> text=Save as file')]);
    assert.match(dl.suggestedFilename(), /^vishwas-clock-CC-.*\.txt$/, 'the receipt is saved as a real file');
  }

  /* ---- five voice choices for each language ---- */
  await nav('profile');
  assert.strictEqual(await page.locator('.voice-lang').count(), 3);
  for (const code of ['en', 'hi', 'mr']) assert.strictEqual(await page.locator('.voice-lang[data-lang="' + code + '"] .voice-row').count(), 5, '5 voices for ' + code);
  if (aiOn) {
    await page.locator('.voice-lang[data-lang="hi"] .voice-row >> nth=2 >> .v-play').click(); await page.waitForTimeout(200);
    let sp = await lastSpeak();
    assert.strictEqual(sp.voice, voiceName('glassy')); assert.strictEqual(sp.language, 'hi'); assert.match(sp.text, /नमस्ते, मैं आशा हूँ/);
    await page.locator('.voice-lang[data-lang="hi"] .voice-row >> nth=2 >> text=Use').click(); await page.waitForTimeout(150);
    assert.match(await page.locator('.voice-lang[data-lang="hi"] .voice-row >> nth=2').textContent(), /In use/);
    await page.locator('.voice-lang[data-lang="mr"] .voice-row >> nth=0 >> .v-play').click(); await page.waitForTimeout(200);
    sp = await lastSpeak();
    assert.strictEqual(sp.voice, voiceName('buttery')); assert.strictEqual(sp.language, 'mr'); assert.match(sp.text, /नमस्कार, मी आशा/);
    await page.click('#langSeg button[lang="hi"]'); await page.waitForTimeout(250);
    sp = await lastSpeak();
    assert.strictEqual(sp.voice, voiceName('glassy'), 'the chosen Hindi voice is used for the guide'); assert.strictEqual(sp.language, 'hi');
    await page.click('#langSeg button[lang="en"]');
    assert.match(await page.locator('.voice-lang[data-lang="en"] .voice-row >> nth=4').textContent(), /Not available here/);
  } else {
    assert.match(await page.textContent('#voiceCard'), /Spoken voice isn’t available in this view/);
  }
  await shot('profile-voices');

  /* ---- every screen in Marathi and Hindi ---- */
  for (const lang of ['mr', 'hi']) {
    await page.click('#langSeg button[lang="' + lang + '"]');
    for (const r of ['home', 'pay', 'finance', 'loans', 'truth', 'compare', 'loan-doc', 'insurance', 'disclose', 'cashless', 'profile', 'kyc', 'receipts']) {
      await nav(r);
      const txt = await view();
      const bad = txt.match(/missing|undefined|NaN|\{[a-z]+\}/i);
      assert.ok(!bad, lang + ' ' + r + ' has a bad placeholder: ' + (bad || [])[0]);
      if (lang === 'mr' && ['finance', 'cashless'].includes(r)) await shot('mr-' + r);
      if (r === 'truth') {
        /* the whole check in this language, on the offer read from the user's own letter */
        await page.click(lang === 'mr' ? '#ucStart' : '#ucRedo');
        for (let qn = 0; qn < 3; qn++) {
          for (let j = 0; j < 3; j++) {
            await page.locator('#ucCard .uc-opt').nth(j).click();
            const ct = await page.textContent('#ucCard');
            const cb = ct.match(/missing|undefined|NaN|\{[a-z]+\}/i);
            assert.ok(!cb, lang + ' check has a bad placeholder: ' + (cb || [])[0]);
            if (await page.isVisible('#ucNext')) break;
          }
          if (lang === 'hi' && qn === 2) await shot('hi-truth-check');
          await page.click('#ucNext');
        }
        assert.match(await page.textContent('#ucCard'), lang === 'mr' ? /तुम्हाला हे कर्ज समजले/ : /आपने यह लोन समझ लिया/);
        assert.match(await page.textContent('#ucCard'), lang === 'mr' ? /सर्व 3 प्रश्नांची उत्तरे दिली\. 1 पहिल्याच प्रयत्नात बरोबर\./ : /सभी 3 सवालों के जवाब दिए। 1 पहली बार में सही।/);
        assert.match(await cap(), lang === 'mr' ? /सर्व 3 प्रश्न पूर्ण/ : /सभी 3 सवाल पूरे/);
        if (lang === 'hi') {
          /* Continue saves the card and the check result when no receipt exists yet */
          await page.click('#ucContinue');
          assert.match(await page.textContent('#ucCard'), /कोई लोन आवेदन नहीं हुआ/);
          await nav('receipts');
          assert.strictEqual(await page.locator('#view article.rcpt').count(), 5, 'Continue saved a fifth receipt');
          assert.match(await page.locator('#view article.rcpt[data-type="loan"]').first().textContent(), /छोटी जाँच3 में से 3 समझे, 1 पहली बार में/);
          await nav('truth');
        }
      }
    }
  }
  await page.click('#langSeg button[lang="en"]');

  /* ---- phone layout ---- */
  await page.setViewportSize({ width: 390, height: 844 });
  for (const r of ['home', 'finance', 'truth', 'cashless', 'profile']) {
    await nav(r); await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(SHOTS, label + '-phone-' + r + '.png') });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, 'no sideways scroll on a phone at ' + r + ': ' + overflow);
  }
  await page.click('.g-toggle'); await page.waitForTimeout(100);
  await page.screenshot({ path: path.join(SHOTS, label + '-phone-guide-open.png') });
  await page.click('.g-toggle');
  /* the check on a phone: one wrong answer, then the explanation */
  await nav('truth');
  await page.click('#ucRedo');
  await page.locator('#ucCard .uc-opt').nth(1).click(); await page.waitForTimeout(120);
  assert.ok(await page.isVisible('#ucWhy'));
  assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, 'no sideways scroll in the check on a phone');
  await page.locator('#ucCard').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, label + '-phone-truth-check.png') });

  /* ---- demo account, signed-out phone view, dark theme ---- */
  await nav('profile');
  await page.click('#logoutBtn'); await page.waitForSelector('#loginBtn');
  await page.screenshot({ path: path.join(SHOTS, label + '-phone-login.png') });
  assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0);
  await page.click('#demoBtn'); await page.waitForSelector('#homeKyc');
  assert.match(await view(), /Namaste, Meena/);
  assert.strictEqual(await page.locator('.g-thread .you').count(), 0, 'another account does not see the first account’s questions');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => { document.documentElement.setAttribute('data-theme', 'dark'); });
  await nav('finance'); await shot('dark-finance');

  if (server) {
    /* ---- speaking a question: the browser hears it, the guide answers ---- */
    await page.evaluate(() => { document.documentElement.removeAttribute('data-theme'); });
    await nav('home');
    await page.click('.mic-btn'); await page.waitForTimeout(900);
    assert.strictEqual(await page.evaluate(() => window.__srLang), 'en-IN');
    assert.match(await page.textContent('.g-thread'), /Is my PAN safe here/, 'the spoken question was asked');
    assert.match(await page.textContent('.g-thread'), /MOCK-AI: PAN is needed/);

    /* ---- Arjun speaks with a man's voice ---- */
    await nav('profile');
    await page.click('.guide-opt >> nth=1'); await page.waitForTimeout(300);
    let sp = await lastSpeak();
    assert.strictEqual(sp.voice, 'Charon'); assert.match(sp.text, /Arjun/);
    await page.click('.guide-opt >> nth=0');

    /* ---- when the voice service is over its limit the page carries on with captions ---- */
    gem.flags.rate = true;
    await nav('finance'); await nav('loans'); await page.waitForTimeout(400);
    assert.match(await cap(), /three sample loan offers/);
    gem.flags.rate = false;

    /* ---- the same account from a second device ---- */
    await nav('profile'); await page.click('#logoutBtn'); await page.waitForSelector('#loginBtn');
    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx2.addInitScript(FAKE_SYNTH);
    const p2 = await ctx2.newPage();
    p2.on('console', m => { if ((m.type() === 'error' && !expected(m.text())) || /missing-/.test(m.text())) problems.push('device 2 ' + m.type() + ': ' + m.text()); });
    await p2.goto('http://127.0.0.1:' + SPORT + '/');
    await p2.waitForSelector('#loginBtn');
    await p2.fill('#loginMobile', '9876543210'); await p2.fill('#loginPw', 'test1234');
    await p2.click('#loginBtn'); await p2.waitForSelector('#homeKyc', { state: 'detached', timeout: 8000 }).catch(() => {});
    await p2.waitForSelector('.hello');
    assert.match(await p2.textContent('#view'), /Namaste, Atharv/);
    assert.strictEqual(await p2.locator('#homeKyc').count(), 0, 'KYC done on the first device is done here too');
    await p2.evaluate(() => { location.hash = 'receipts'; }); await p2.waitForTimeout(250);
    assert.strictEqual(await p2.locator('#view article.rcpt').count(), 5, 'all five receipts are on the second device');
    assert.strictEqual(await p2.locator('.g-thread .you').count() > 0, true, 'the questions came along too');

    /* ---- the voice service is over its limit: the device voice says the line instead ---- */
    await p2.evaluate(() => { location.hash = 'profile'; }); await p2.waitForTimeout(200);
    await p2.click('.guide-opt >> nth=1'); await p2.waitForTimeout(400);
    assert.strictEqual((await p2.evaluate(() => window.__spoken)).length, 0, 'while the server voice works the device voice stays quiet');
    gem.flags.rate = true;
    await p2.evaluate(() => { location.hash = 'compare'; }); await p2.waitForTimeout(700);
    const said = (await p2.evaluate(() => window.__spoken)).pop();
    assert.ok(said, 'the device voice took over');
    assert.match(said.text, /Lender C has the lowest interest rate, but Lender B costs 3 thousand 745 rupees less in total/);
    assert.strictEqual(said.voice, 'Test English Male Ravi', 'a man’s device voice for Arjun');
    gem.flags.rate = false;
    await ctx2.close();

    /* ---- a browser without speech recognition: the page records, the server writes it down ---- */
    const ctx3 = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['microphone'] });
    await ctx3.addInitScript(NO_SR);
    const p3 = await ctx3.newPage();
    p3.on('console', m => { if ((m.type() === 'error' && !expected(m.text())) || /missing-/.test(m.text())) problems.push('device 3 ' + m.type() + ': ' + m.text()); });
    await p3.goto('http://127.0.0.1:' + SPORT + '/');
    await p3.waitForSelector('#demoBtn');
    await p3.click('#demoBtn'); await p3.waitForSelector('#homeKyc');
    assert.ok(await p3.isVisible('.mic-btn'), 'the mic is offered');
    await p3.click('.mic-btn'); await p3.waitForTimeout(1300);
    assert.strictEqual(await p3.getAttribute('.mic-btn', 'aria-pressed'), 'true', 'recording');
    await p3.click('.mic-btn'); await p3.waitForTimeout(1200);
    const heard = gem.log.gen.filter(g => g.audio).pop();
    assert.ok(heard, 'the recording reached the transcriber'); assert.match(heard.prompt, /expected language is English/);
    assert.match(await p3.textContent('.g-thread'), /BP की गोली/, 'the written-down words were asked as a question');
    await ctx3.close();
  }

  const missing = await page.evaluate(() => [...window.__vishwas.missing]);
  await browser.close();
  return { problems, missing };
}

(async () => {
  const only = (process.env.E2E_ONLY || '').split(',').filter(Boolean);
  for (const mode of ['ai', 'plain', 'server']) {
    if (only.length && !only.includes(mode)) continue;
    let gem = null, srv = null;
    if (mode === 'server') {
      if (process.env.TEST_DATABASE_URL) { const { Client } = require('pg'); const pg = new Client({ connectionString: process.env.TEST_DATABASE_URL }); await pg.connect(); await pg.query('DROP TABLE IF EXISTS vs_tts, vs_states, vs_sessions, vs_users CASCADE'); await pg.end(); }
      gem = await mockGemini.start(GPORT, GKEY);
      srv = await bootServer();
    }
    try {
      const { problems, missing } = await run(mode, mode, gem);
      console.log(mode + ': all journeys passed' + (mode === 'server' ? ' (' + (process.env.TEST_DATABASE_URL ? 'Postgres' : 'memory store') + ')' : '') + '. console problems: ' + (problems.length ? '\n  ' + problems.join('\n  ') : 'none') + ' | missing words: ' + (missing.length ? missing.join(', ') : 'none'));
      if (problems.length) process.exitCode = 1;
    } catch (e) {
      if (srv) console.error('server log (last lines):\n' + srv.out().split('\n').slice(-12).join('\n'));
      throw e;
    } finally {
      if (srv) await srv.stop().catch(() => {});
      if (gem) await gem.close();
    }
  }
})().catch(e => { console.error('FAILED:', e.message.split('\n').slice(0, 12).join('\n')); process.exit(1); });
