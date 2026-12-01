/* ===== SIGN IN and REGISTER ===== */
const AF = { mobile: '', pw: '', name: '', email: '', pw2: '', agree: false, touched: false, tries: 0, lockUntil: 0, busy: false };
let pendingSay = null;
const validMobile = m => /^[6-9]\d{9}$/.test(m);
const onServer = () => Store.mode === 'server';
const serverKeeps = () => { const c = Backend.info(); return !!(c && c.db === 'postgres'); };
const acctFrom = a => ({ id: String(a.id), name: String(a.name || '').slice(0, 60), mobile: String(a.mobile || a.id), email: String(a.email || ''), createdAt: Number(a.createdAt) || Date.now() });
function serverAuthError(e) {
  const c = e && e.code;
  if (c === 'no_account') return t('errNoAcct');
  if (c === 'wrong_password') return t('errWrongPw', { n: Math.max(1, Number(e.left) || 1) });
  if (c === 'locked' || c === 'rate_limited') return t('errLocked', { s: Math.max(1, Number(e.wait) || 30) });
  if (c === 'exists') return t('errExists');
  if (c === 'bad_name') return t('errName');
  if (c === 'bad_mobile') return t('errMobile');
  if (c === 'bad_email') return t('errEmail');
  if (c === 'bad_password') return t('errPwLen');
  return t('errStore');
}
function storeNote() {
  const key = Store.mode === 'server' ? (serverKeeps() ? 'storeDb' : 'storeTemp') : Store.mode === 'db' ? 'storeDb' : Store.mode === 'local' ? 'storeLocal' : 'storeChecking';
  return h('p', { class: 'tiny muted store-note', id: 'storeNote' }, icon('db'), h('span', null, t(key)));
}
function authSide() {
  return h('section', { class: 'auth-side' },
    h('span', { class: 'av-wrap', style: 'width:96px;height:96px', html: Avatars[P.guide] }),
    h('h1', null, t('tagline')),
    h('p', null, t(route() === 'register' ? 'registerSay' : 'loginSay')),
    h('div', { class: 'auth-know' }, h('b', null, t('youWillKnow')),
      h('ul', null, ['m1Know', 'm2Know', 'm3Know', 'm4Know'].map(k => h('li', null, icon('check'), t(k))))));
}
function pwField(id, labelKey, key, auto) {
  const inp = h('input', { class: 'input', id, type: 'password', autocomplete: auto, maxlength: '72', value: AF[key], oninput: e => { AF[key] = e.target.value; AF.touched = true; } });
  const tog = h('button', { type: 'button', class: 'btn-link pw-toggle', 'aria-pressed': 'false', onclick: e => { const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; e.currentTarget.textContent = t(show ? 'hidePw' : 'showPw'); e.currentTarget.setAttribute('aria-pressed', String(show)); } }, t('showPw'));
  return h('div', { class: 'field' }, h('div', { class: 'spread' }, h('label', { for: id }, t(labelKey)), tog), inp);
}
function mobileField(id) {
  const inp = h('input', { class: 'input num', id, type: 'tel', inputmode: 'numeric', autocomplete: 'tel-national', maxlength: '10', placeholder: '98XXXXXXXX', value: AF.mobile, oninput: e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10); AF.mobile = e.target.value; AF.touched = true; } });
  return h('div', { class: 'field' }, h('label', { for: id }, t('mobileLabel')), h('div', { class: 'mobile-wrap' }, h('span', { class: 'cc', 'aria-hidden': 'true' }, '+91'), inp));
}
async function enter(acct, msgKey) {
  A = acct;
  let saved = null;
  try { saved = await Store.loadState(A.id); } catch (e) { saved = null; }
  S = mergeState(saved);
  lastSaved = '';
  if (!onServer()) Store.set('session', { id: A.id, at: Date.now() }).catch(() => {});
  AF.pw = ''; AF.pw2 = ''; AF.tries = 0; AF.busy = false; AF.touched = false;
  booting = false;
  threadSig = '';
  buildChrome(); buildGuide();
  if (msgKey) pendingSay = t(msgKey, { name: firstName() }) + (msgKey === 'accountMade' ? ' ' + t('introSay', { guide: gname() }) : ' ' + t('homeSay'));
  const r = route();
  if (r === 'login' || r === 'register' || !location.hash) go('home'); else render();
}
function demoAccount() { return { id: 'demo', demo: true, name: 'Meena Patil', mobile: '9812345621', email: '', createdAt: Date.parse('2026-11-01T00:00:00Z') }; }
async function doLogin(err, btn) {
  err.textContent = '';
  if (AF.busy) return;
  const m = AF.mobile.trim();
  if (!validMobile(m)) { err.textContent = t('errMobile'); return; }
  if (!AF.pw) { err.textContent = t('errPwLen'); return; }
  if (Date.now() < AF.lockUntil) { err.textContent = t('errLocked', { s: Math.ceil((AF.lockUntil - Date.now()) / 1000) }); return; }
  await Store.ready;
  if (!onServer() && !Pw.ok()) { err.textContent = t('errCrypto'); return; }
  AF.busy = true; btn.disabled = true; btn.textContent = t('signingIn');
  const done = () => { AF.busy = false; btn.disabled = false; btn.textContent = t('loginBtn'); };
  if (onServer()) {
    /* the server checks the password and starts the session */
    try { const r = await Backend.login({ mobile: m, password: AF.pw }); await enter(acctFrom(r.account), 'welcomeBack'); }
    catch (e) { done(); err.textContent = serverAuthError(e); }
    return;
  }
  let acct = null;
  try { acct = await Store.get('acct_' + m); } catch (e) { done(); err.textContent = t('errStore'); return; }
  if (!acct || !acct.hash || !acct.salt) { done(); err.textContent = t('errNoAcct'); return; }
  let hsh = '';
  try { hsh = await Pw.hash(AF.pw, acct.salt, Number(acct.iter) || 150000); } catch (e) { done(); err.textContent = t('errCrypto'); return; }
  if (!Pw.same(hsh, acct.hash)) {
    AF.tries += 1; done();
    if (AF.tries >= 5) { AF.tries = 0; AF.lockUntil = Date.now() + 30000; err.textContent = t('errLocked', { s: 30 }); }
    else err.textContent = t('errWrongPw', { n: 5 - AF.tries });
    return;
  }
  await enter({ id: m, name: String(acct.name || '').slice(0, 60), mobile: m, email: String(acct.email || ''), createdAt: Number(acct.createdAt) || Date.now() }, 'welcomeBack');
}
async function doRegister(err, btn) {
  err.textContent = '';
  if (AF.busy) return;
  const name = AF.name.replace(/\s+/g, ' ').trim(), m = AF.mobile.trim(), email = AF.email.trim();
  if (name.length < 2 || !/[A-Za-zऀ-ॿ]/.test(name)) { err.textContent = t('errName'); return; }
  if (!validMobile(m)) { err.textContent = t('errMobile'); return; }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { err.textContent = t('errEmail'); return; }
  if (AF.pw.length < 6) { err.textContent = t('errPwLen'); return; }
  if (AF.pw !== AF.pw2) { err.textContent = t('errPwMatch'); return; }
  if (!AF.agree) { err.textContent = t('errConsent'); return; }
  await Store.ready;
  if (!onServer() && !Pw.ok()) { err.textContent = t('errCrypto'); return; }
  AF.busy = true; btn.disabled = true; btn.textContent = t('creating');
  const done = () => { AF.busy = false; btn.disabled = false; btn.textContent = t('registerBtn'); };
  if (onServer()) {
    try {
      const r = await Backend.register({ name: name.slice(0, 60), mobile: m, email: email.slice(0, 120), password: AF.pw });
      Store.lastJson[m] = null; Store.ldel('state_' + m);
      AF.name = ''; AF.email = ''; AF.agree = false;
      await enter(acctFrom(r.account), 'accountMade');
    } catch (e) { done(); err.textContent = serverAuthError(e); }
    return;
  }
  try {
    const existing = await Store.get('acct_' + m);
    if (existing && existing.hash) { done(); err.textContent = t('errExists'); return; }
    const salt = Pw.salt(), iter = 150000;
    const hash = await Pw.hash(AF.pw, salt, iter);
    const createdAt = Date.now();
    await Store.set('acct_' + m, { v: 1, name: name.slice(0, 60), mobile: m, email: email.slice(0, 120), salt, hash, iter, createdAt });
    Store.lastJson[m] = null; Store.ldel('state_' + m);
    const acct = { id: m, name: name.slice(0, 60), mobile: m, email, createdAt };
    AF.name = ''; AF.email = ''; AF.agree = false;
    await enter(acct, 'accountMade');
  } catch (e) { done(); err.textContent = t('errStore'); }
}
function demoButton() {
  return h('button', { type: 'button', class: 'btn btn-ghost btn-block', id: 'demoBtn', onclick: async e => {
    if (AF.busy) return; AF.busy = true; e.currentTarget.disabled = true; await Store.ready;
    if (onServer()) { try { await Backend.demo(); } catch (err) { /* the demo still opens; the AI and the server voice stay off */ } }
    await enter(demoAccount(), 'welcomeBack');
  } }, icon('play'), t('demoBtn'));
}
function viewLogin() {
  const err = h('p', { class: 'err', role: 'alert', id: 'authErr' });
  const btn = h('button', { type: 'submit', class: 'btn btn-primary btn-block', id: 'loginBtn' }, t('loginBtn'));
  const form = h('form', { class: 'stack', style: 'gap:14px', novalidate: true, onsubmit: e => { e.preventDefault(); doLogin(err, btn); } },
    mobileField('loginMobile'), pwField('loginPw', 'passwordLabel', 'pw', 'current-password'), err, btn);
  G.say(t('loginSay'), { key: 'login' });
  return h('div', { class: 'auth-wrap' }, authSide(),
    h('section', { class: 'card raised auth-card' },
      h('div', null, h('h2', null, t('loginTitle')), h('p', { class: 'muted small' }, t('loginSub'))),
      form,
      h('div', { class: 'or' }, h('span', null, t('orWord'))),
      demoButton(), h('p', { class: 'tiny muted', style: 'text-align:center' }, t('demoNote')),
      h('p', { class: 'small', style: 'text-align:center' }, t('noAccount'), ' ', h('button', { type: 'button', class: 'btn-link', id: 'toRegister', onclick: () => go('register') }, t('createAcct'))),
      storeNote()));
}
function viewRegister() {
  const err = h('p', { class: 'err', role: 'alert', id: 'authErr' });
  const btn = h('button', { type: 'submit', class: 'btn btn-primary btn-block', id: 'registerBtn' }, t('registerBtn'));
  const nameIn = h('input', { class: 'input', id: 'regName', type: 'text', autocomplete: 'name', maxlength: '60', value: AF.name, oninput: e => { AF.name = e.target.value; AF.touched = true; } });
  const emailIn = h('input', { class: 'input', id: 'regEmail', type: 'email', autocomplete: 'email', maxlength: '120', value: AF.email, oninput: e => { AF.email = e.target.value; AF.touched = true; } });
  const agree = h('input', { type: 'checkbox', id: 'regAgree', checked: AF.agree, onchange: e => { AF.agree = e.target.checked; AF.touched = true; } });
  const form = h('form', { class: 'stack', style: 'gap:14px', novalidate: true, onsubmit: e => { e.preventDefault(); doRegister(err, btn); } },
    h('div', { class: 'field' }, h('label', { for: 'regName' }, t('nameLabel')), nameIn),
    mobileField('regMobile'),
    h('div', { class: 'field' }, h('label', { for: 'regEmail' }, t('emailLabel')), emailIn),
    pwField('regPw', 'passwordLabel', 'pw', 'new-password'),
    pwField('regPw2', 'confirmPw', 'pw2', 'new-password'),
    h('p', { class: 'tiny muted' }, t('pwHint')),
    h('label', { class: 'toggle small', style: 'align-items:flex-start' }, agree, h('span', null, t('consent'))),
    err, btn);
  G.say(t('registerSay'), { key: 'register' });
  return h('div', { class: 'auth-wrap' }, authSide(),
    h('section', { class: 'card raised auth-card' },
      h('div', null, h('h2', null, t('registerTitle')), h('p', { class: 'muted small' }, t('registerSub'))),
      form,
      h('p', { class: 'small', style: 'text-align:center' }, t('haveAccount'), ' ', h('button', { type: 'button', class: 'btn-link', id: 'toLogin', onclick: () => go('login') }, t('loginBtn'))),
      storeNote()));
}
async function logout() {
  if (!A) return;
  Voice.stop();
  const id = A.id;
  save();
  await Store.flush(id);
  if (onServer()) { try { await Backend.logout(); } catch (e) { /* signed out on this device anyway */ } }
  else Store.set('session', { id: '', at: Date.now() }).catch(() => {});
  A = null; S = freshState(); lastSaved = ''; threadSig = '';
  resetUploads(); docFile = null; lastPhoto = null;
  AF.pw = ''; AF.pw2 = ''; AF.busy = false;
  buildChrome(); buildGuide();
  go('login');
}

/* ===== HOME ===== */
function viewHome() {
  setCtx('Home', APP_FACTS());
  const v = h('div', { class: 'stack' },
    h('section', { class: 'card brand hello' },
      h('div', { class: 'stack', style: 'gap:6px' }, h('p', { class: 'eyebrow' }, A.demo ? t('demoTag') : t('yourAccount')), h('h1', null, t('greet', { name: firstName() })), h('p', null, t('tagline'))),
      h('div', { class: 'bal' }, h('span', null, t('balance')), h('strong', { class: 'num' }, money(S.balance)))),
    h('div', { class: 'grid4' },
      quick('send', 'qSend', 'pay'), quick('bolt', 'qBills', 'pay'), quick('rupee', 'qLoans', 'loans'), quick('shield', 'qIns', 'insurance')),
    S.kyc.done ? null : h('section', { class: 'card gold' },
      h('div', { class: 'spread' }, h('h3', null, t('kycPendTitle')), h('span', { class: 'pill plain' }, icon('clock'), '4 min')),
      h('p', null, t('kycWhen')),
      h('div', null, h('button', { type: 'button', class: 'btn btn-primary', id: 'homeKyc', onclick: () => go('kyc') }, S.kyc.step > 0 ? t('kycResume', { n: S.kyc.step + 1 }) : t('kycStart'), icon('chev')))),
    historyCard());
  G.say(t('homeSay'), { key: 'home' });
  return v;
}

/* ===== FINANCE: each tool in its own section ===== */
function viewFinance() {
  setCtx('Finance', APP_FACTS());
  const v = h('div', { class: 'stack' },
    h('div', null, h('h1', null, t('finTitle')), h('p', { class: 'muted' }, t('finSub'))),
    h('section', { class: 'card', id: 'secLoans' },
      h('div', { class: 'spread' }, h('h2', null, icon('rupee'), ' ', t('secLoans')), h('button', { type: 'button', class: 'btn-link', onclick: () => go('loans') }, t('loansTitle'), ' ›')),
      tool('rupee', t('m2Name'), t('whenTruth'), 'loans', hasReceipt('loan') ? 'done' : null, 'openLoans'),
      h('hr', { class: 'sep' }),
      tool('scale', t('compareTitle'), t('whenCompare'), 'compare'),
      h('hr', { class: 'sep' }),
      tool('doc', t('docTitle'), t('whenOwn'), 'loan-doc')),
    h('section', { class: 'card', id: 'secIns' },
      h('div', { class: 'spread' }, h('h2', null, icon('shield'), ' ', t('secIns')), h('button', { type: 'button', class: 'btn-link', onclick: () => go('insurance') }, t('myPolicy'), ' ›')),
      tool('heart', t('m3Name'), t('whenHealth'), 'disclose', S.disc.done ? 'done' : S.disc.phase !== 'intro' ? 'prog' : null, 'finHealth'),
      h('hr', { class: 'sep' }),
      tool('hospital', t('m4Name'), t('whenClock'), 'cashless', S.clock.saved ? 'done' : S.clock.phase !== 'docs' ? 'prog' : null, 'finClock')));
  G.say(t('finSay'), { key: 'finance' });
  return v;
}

/* ===== PROFILE: account, KYC, receipts, guide and voice ===== */
const VOICE_OPTS = [['buttery', 'vWarm'], ['airy', 'vLight'], ['glassy', 'vClear'], ['rounded', 'vRich'], ['device', 'vDevice']];
const RATES = [[0.85, 'spSlow'], [0.95, 'spNormal'], [1.1, 'spFast']];
function voiceSig() { return [Voice.ready ? 1 : 0, Voice.tts ? 1 : 0, Voice.blocked ? 1 : 0, (Voice.browserVoices || []).length, Store.mode].join('|'); }
function voiceSection() {
  const g = P.guide;
  const anyVoice = Voice.claudeOk() || LANGS.some(([code]) => Voice.has(code, 'device'));
  return h('section', { class: 'card', id: 'voiceCard' },
    h('div', null, h('h3', null, t('voicesTitle')), h('p', { class: 'small muted' }, t('voicesSub', { guide: L(GUIDE_NAME[g]) }))),
    anyVoice ? null : result('info', t('voicesNone')),
    h('div', { class: 'field' }, h('span', { class: 'small muted' }, t('speedLabel')),
      h('div', { class: 'chips', role: 'group', 'aria-label': t('speedLabel') }, RATES.map(([r, k]) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(Math.abs(P.rate - r) < 0.01), onclick: () => { P.rate = r; savePrefs(); render(); } }, t(k))))),
    h('div', { class: 'voice-grid' }, LANGS.map(([code, label]) => {
      const cur = voiceChoice(code, g);
      return h('div', { class: 'voice-lang', 'data-lang': code },
        h('h3', { lang: code }, label),
        h('ul', { class: 'voice-list' }, VOICE_OPTS.map(([opt, sk], i) => {
          const ok = Voice.has(code, opt);
          const name = t('voiceOf', { n: i + 1, style: t(sk) });
          return h('li', { class: 'voice-row' + (cur === opt && ok ? ' on' : '') },
            h('span', { class: 'v-name' }, h('b', null, t('voiceN', { n: i + 1 })), h('span', { class: 'small muted' }, t(sk))),
            h('button', { type: 'button', class: 'icon-btn v-play', disabled: !ok, 'aria-label': t('playSample') + ': ' + name + ' (' + label + ')', title: t('playSample'), onclick: () => {
              Voice.stop();
              Voice.speak(t('sampleLine', { guide: L(GUIDE_NAME[g], null, code) }, code), code, g, opt, P.rate);
            } }, icon('play')),
            !ok ? h('span', { class: 'tiny muted v-state' }, t('notHere')) :
              cur === opt ? h('span', { class: 'pill ok v-state' }, icon('check'), t('inUse')) :
                h('button', { type: 'button', class: 'btn-link v-state', 'aria-label': t('useVoice') + ': ' + name + ' (' + label + ')', onclick: () => { P.voices[g][code] = opt; savePrefs(); render(); } }, t('useVoice')));
        })));
    })),
    h('p', { class: 'tiny muted' }, t('voicesNote')));
}
let confirmReset = false;
function viewProfile() {
  setCtx('Profile', APP_FACTS().concat(['Accounts are saved ' + (Store.mode === 'server' ? (serverKeeps() ? 'in the app’s database on its server, so the same account works on any device' : 'on the server only until it restarts, because no database is connected') : Store.mode === 'db' ? 'in the app’s database, in an area private to each signed-in viewer' : 'on this device only, because the database is not available in this view') + '. Passwords are never stored, only a salted hash.']));
  const k = S.kyc;
  const since = new Date(A.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const v = h('div', { class: 'stack' },
    h('h1', null, t('profileTitle')),
    h('section', { class: 'card raised' },
      h('div', { class: 'spread' },
        h('div', null, h('h2', null, custName()), h('p', { class: 'small muted' }, t('memberSince', { d: since }))),
        A.demo ? h('span', { class: 'pill gold' }, t('demoTag')) : null),
      h('div', { class: 'rcpt-lines' },
        h('div', null, h('span', null, t('mobileLabel')), h('span', { class: 'num' }, '+91 ' + maskedMobile())),
        A.email ? h('div', null, h('span', null, t('emailLabel').replace(/\s*\(.*\)$/, '')), h('span', null, A.email)) : null),
      h('p', { class: 'tiny muted store-note' }, icon('db'), h('span', null, t(A.demo && onServer() ? 'savedLocal' : Store.mode === 'server' ? (serverKeeps() ? 'savedDb' : 'storeTemp') : Store.mode === 'db' ? 'savedDb' : 'savedLocal'))),
      h('div', null, h('button', { type: 'button', class: 'btn btn-ghost', id: 'logoutBtn', onclick: logout }, icon('logout'), t('logout')))),
    h('section', { class: 'card', id: 'kycCard' },
      h('div', { class: 'spread' }, h('div', null, h('p', { class: 'eyebrow' }, t('m1Name')), h('h3', null, 'KYC')),
        k.done ? h('span', { class: 'pill ok' }, icon('check'), t('kycDoneShort')) : h('span', { class: 'pill gold' }, t('kycNotDone'))),
      h('p', null, k.done ? t('m1Know') : t('kycWhen')),
      h('div', null, k.done ?
        h('button', { type: 'button', class: 'btn btn-ghost', id: 'profileKyc', onclick: () => go('kyc') }, t('viewKycReceipt'), icon('chev')) :
        h('button', { type: 'button', class: 'btn btn-primary', id: 'profileKyc', onclick: () => go('kyc') }, k.step > 0 ? t('kycResume', { n: k.step + 1 }) : t('kycStart'), icon('chev')))),
    h('section', { class: 'card' },
      h('div', { class: 'spread' }, h('h3', null, t('receipts')), h('span', { class: 'pill plain' }, String(S.receipts.length))),
      h('div', null, h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => go('receipts') }, icon('receipt'), t('receipts')))),
    h('section', { class: 'card' }, h('h3', null, t('settingsTitle')),
      h('div', { class: 'field' }, h('span', { class: 'small muted' }, t('langLabel')), langButtons()),
      h('div', { class: 'field' }, h('span', { class: 'small muted' }, t('guideLabel')), guidePicker()),
      h('label', { class: 'toggle' }, h('input', { type: 'checkbox', id: 'voiceOn', checked: P.voiceOn, onchange: e => { P.voiceOn = e.target.checked; savePrefs(); if (!P.voiceOn) Voice.stop(); updateGuide(); } }), t('voiceToggle'))),
    voiceSection(),
    h('section', { class: 'card' }, h('h3', null, t('reliableTitle')),
      h('div', { class: 'facts' }, fact('doc', '1', t('rel1')), fact('rupee', '2', t('rel2')), fact('spark', '3', t('rel3'))),
      h('hr', { class: 'sep' }),
      confirmReset ?
        h('div', { class: 'row' }, h('span', null, t('resetDemo') + '?'),
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { Voice.stop(); S = freshState(); resetUploads(); docFile = null; lastPhoto = null; confirmReset = false; threadSig = ''; save(); updateNav(); toast(t('resetDone')); render(); } }, t('yes')),
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { confirmReset = false; render(); } }, t('no'))) :
        h('div', null, h('button', { type: 'button', class: 'btn btn-ghost', id: 'resetBtn', onclick: () => { confirmReset = true; render(); } }, icon('replay'), t('resetDemo')))));
  G.say(t('profileSay'), { key: 'profile' });
  return v;
}

/* ===== router ===== */
const ROUTES = { login: viewLogin, register: viewRegister, home: viewHome, pay: viewPay, finance: viewFinance, loans: viewLoans, truth: viewTruth, compare: viewCompare, 'loan-doc': viewLoanDoc, insurance: viewIns, disclose: viewDisclose, cashless: viewCashless, profile: viewProfile, kyc: viewKyc, receipts: viewReceipts };
function route() {
  let r = (location.hash || '').replace(/^#/, '');
  if (!ROUTES[r]) r = 'home';
  if (!A) return r === 'register' ? 'register' : 'login';
  return r === 'login' || r === 'register' ? 'home' : r;
}
let lastRoute = null;
function render() {
  const view = $('#view');
  if (booting) {
    view.textContent = '';
    view.append(h('section', { class: 'card boot', role: 'status' }, h('span', { html: LOGO, style: 'display:contents' }), h('p', { class: 'muted' }, t('loadingAcct'))));
    return;
  }
  const r = route();
  if (TABS.some(x => x[0] === r)) S.lastTab = r;
  view.textContent = '';
  try {
    view.append(ROUTES[r]());
  } catch (e) {
    console.error(e);
    view.append(h('section', { class: 'card' }, h('p', null, 'Something went wrong on this screen.'),
      h('div', null, h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { S = freshState(); save(); go('home'); } }, t('resetDemo')))));
  }
  updateNav();
  if (pendingSay && A) { const line = pendingSay; pendingSay = null; G.say(line, { key: 'welcome-' + Date.now(), speak: true, force: true, screen: false }); }
  if (r !== lastRoute) {
    lastRoute = r;
    if (G.open) { G.open = false; updateGuide(); }
    window.scrollTo(0, 0);
    try { view.focus({ preventScroll: true }); } catch (e) { /* older browsers */ }
  }
  save();
}
function go(r) { if (location.hash === '#' + r) render(); else location.hash = r; }
window.addEventListener('hashchange', render);
window.addEventListener('pagehide', () => { if (A) { save(); Store.flush(A.id); } });

/* ===== start ===== */
let sigSeen = '';
Hub.on(() => {
  updateGuide();
  const sn = $('#storeNote');
  if (sn && !A) sn.replaceWith(storeNote());
  const sig = voiceSig();
  if (sig !== sigSeen) { sigSeen = sig; if (A && !booting && route() === 'profile') render(); }
});
buildChrome();
buildGuide();
render();
Voice.init();
Dict.init();
AI.init();
Platform.use('downloads').then(d => { DL = d; if (d && A && route() === 'receipts') render(); });
async function restoreSession() {
  await Store.ready;
  if (onServer()) {
    let me = null;
    try { me = await Backend.me(); } catch (e) { me = null; }
    if (A || AF.touched || AF.busy || !me) return;
    if (me.guest) await enter(demoAccount(), null);
    else if (me.account) await enter(acctFrom(me.account), null);
    return;
  }
  let sess = null;
  try { sess = await Store.get('session'); } catch (e) { sess = null; }
  if (A || AF.touched || AF.busy) return;
  if (sess && sess.id === 'demo') { await enter(demoAccount(), null); return; }
  if (sess && sess.id && validMobile(String(sess.id))) {
    let acct = null;
    try { acct = await Store.get('acct_' + sess.id); } catch (e) { acct = null; }
    if (acct && acct.hash && !A && !AF.touched && !AF.busy) await enter({ id: String(sess.id), name: String(acct.name || '').slice(0, 60), mobile: String(sess.id), email: String(acct.email || ''), createdAt: Number(acct.createdAt) || Date.now() }, null);
  }
}
Store.init();
restoreSession().catch(() => {}).then(() => { if (booting) { booting = false; render(); } });
setTimeout(() => { if (booting) { booting = false; render(); } }, 3500);
window.__vishwas = { get S() { return S; }, get A() { return A; }, P, missing, Logic, Store, parseLoanText, analyze, sampleFace, verdict };
