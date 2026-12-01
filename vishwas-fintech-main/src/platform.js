/* ---------- Voice, listening and AI. Every piece works without the others. ---------- */
const Platform = (() => {
  const has = () => !!(window.claude && typeof window.claude.use === 'function');
  /* A service by name: from Claude when the page is a Claude artifact, from the site's own server when it has one, otherwise null. */
  async function use(name) {
    if (has()) { try { return await window.claude.use(name); } catch (e) { return null; } }
    const server = await Backend.ready();
    return server ? Backend.cap(name) : null;
  }
  return { has, use };
})();

const Hub = { listeners: [], on(f) { this.listeners.push(f); }, emit() { this.listeners.forEach(f => { try { f(); } catch (e) { console.error(e); } }); } };

/* Avatar state classes on every avatar on the page */
const AvatarState = {
  flags: { speaking: false, listening: false, thinking: false },
  set(k, v) {
    this.flags[k] = !!v;
    document.querySelectorAll('.av-wrap').forEach(el => {
      el.classList.toggle('speaking', this.flags.speaking);
      el.classList.toggle('listening', this.flags.listening);
      el.classList.toggle('thinking', this.flags.thinking);
    });
  },
  apply(el) {
    el.classList.toggle('speaking', this.flags.speaking);
    el.classList.toggle('listening', this.flags.listening);
    el.classList.toggle('thinking', this.flags.thinking);
  }
};

/* Rupee amounts and percentages read out as words a voice says well */
function spokenRupees(n, lang) {
  n = Math.round(Math.abs(n));
  const W = { en: ['crore', 'lakh', 'thousand', 'rupees'], hi: ['करोड़', 'लाख', 'हज़ार', 'रुपये'], mr: ['कोटी', 'लाख', 'हजार', 'रुपये'] }[lang] || ['crore', 'lakh', 'thousand', 'rupees'];
  const cr = Math.floor(n / 1e7), lk = Math.floor((n % 1e7) / 1e5), th = Math.floor((n % 1e5) / 1e3), rest = n % 1e3;
  const parts = [];
  if (cr) parts.push(cr + ' ' + W[0]);
  if (lk) parts.push(lk + ' ' + W[1]);
  if (th) parts.push(th + ' ' + W[2]);
  if (rest || !parts.length) parts.push(String(rest));
  return parts.join(' ') + ' ' + W[3];
}
function toSpoken(text, lang) {
  const pct = { en: ' percent', hi: ' प्रतिशत', mr: ' टक्के' }[lang] || ' percent';
  return String(text)
    .replace(/₹\s?([\d,]+(?:\.\d+)?)/g, (m, d) => spokenRupees(parseFloat(d.replace(/,/g, '')), lang))
    .replace(/(\d+(?:\.\d+)?)\s?%/g, (m, d) => d + pct)
    .replace(/\s·\s/g, ', ')
    .replace(/[‘’]/g, "'")
    .slice(0, 1900);
}

const Voice = {
  tts: null, ttsLangs: null, blocked: false, ready: false, browserVoices: [], lastErr: null, failN: 0, pauseUntil: 0,
  async init() {
    if ('speechSynthesis' in window) {
      const load = () => { try { this.browserVoices = window.speechSynthesis.getVoices() || []; } catch (e) { this.browserVoices = []; } Hub.emit(); };
      load();
      try { window.speechSynthesis.addEventListener('voiceschanged', load); } catch (e) { /* older browsers */ }
    }
    const t = await Platform.use('tts');
    if (t) {
      this.tts = t;
      try { this.ttsLangs = t.languages ? await t.languages().catch(() => null) : null; } catch (e) { this.ttsLangs = null; }
      t.onState(({ state, reason }) => {
        AvatarState.set('speaking', state === 'speaking' || state === 'starting');
        if (state === 'idle' && (reason === 'not_granted' || reason === 'unavailable')) { this.blocked = reason === 'not_granted'; if (reason === 'unavailable') this.tts = null; }
        Hub.emit();
      });
    }
    this.ready = true;
    Hub.emit();
  },
  langOk(lang) { return !this.ttsLangs || this.ttsLangs.some(l => String(l).toLowerCase().split('-')[0] === lang); },
  browserVoiceFor(lang, guide) {
    const vs = this.browserVoices || [];
    if (!vs.length) return null;
    const prefs = { en: ['en-in', 'en-gb', 'en-us', 'en'], hi: ['hi-in', 'hi'], mr: ['mr-in', 'mr'] }[lang] || ['en'];
    let cands = [];
    for (const p of prefs) {
      cands = vs.filter(v => String(v.lang || '').toLowerCase().replace('_', '-').startsWith(p));
      if (cands.length) break;
    }
    if (!cands.length && lang === 'mr') return this.browserVoiceFor('hi', guide);
    if (!cands.length) return null;
    const fem = n => /female|woman|heera|kalpana|swara|lekha|veena|zira|aditi|priya|neerja|sangeeta|kajal|ananya|aarohi|samantha|karen|moira|tessa|kiara|isha/i.test(n);
    const male = n => !/female/i.test(n) && /\bmale\b|hemant|ravi|madhur|prabhat|manohar|rishi|aarav|kunal|daniel|arjun/i.test(n);
    const pick = guide === 'asha' ? cands.find(v => fem(v.name)) : cands.find(v => male(v.name));
    return pick || cands[0];
  },
  claudeOk() { return !!this.tts && !this.blocked && !(this.pauseUntil > Date.now()); },
  /* Is this choice (an AI voice style, or 'device') usable right now for this language? */
  has(lang, choice) { return choice === 'device' ? !!this.browserVoiceFor(lang, 'asha') : this.claudeOk(); },
  defaultChoice(lang, guide) {
    if (this.claudeOk() && this.langOk(lang)) return guide === 'asha' ? 'airy' : 'rounded';
    if (this.browserVoiceFor(lang, guide)) return 'device';
    return guide === 'asha' ? 'airy' : 'rounded';
  },
  route(lang, choice) {
    if (choice === 'device') return this.browserVoiceFor(lang, 'asha') ? 'browser' : (this.claudeOk() ? 'claude' : (this.blocked ? 'blocked' : 'none'));
    if (this.claudeOk()) return 'claude';
    if (this.browserVoiceFor(lang, 'asha')) return 'browser';
    return this.blocked ? 'blocked' : 'none';
  },
  speak(text, lang, guide, choice, rate) {
    if (!text) return Promise.resolve();
    const spoken = toSpoken(text, lang);
    const m = this.route(lang, choice);
    rate = rate || 0.95;
    if (m === 'claude') {
      const voice = choice && choice !== 'device' ? choice : (guide === 'asha' ? 'airy' : 'rounded');
      if ('speechSynthesis' in window) { try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ } }
      const o = { voice, language: lang, rate };
      if (Backend.on()) o.guide = guide; /* the site's own server picks a woman's or a man's voice */
      return this.tts.speak(spoken, o).then(() => { this.lastErr = null; this.failN = 0; }, e => {
        const code = e && e.code;
        if (code === 'not_granted') this.blocked = true;
        else if (code === 'unavailable') this.tts = null;
        if (code !== 'stopped') this.lastErr = code || 'error';
        AvatarState.set('speaking', false);
        Hub.emit();
        /* The server voice failed or is over its limit: say this line with the device voice, and rest the server voice after three misses. */
        if (Backend.on() && (code === 'failed' || code === 'rate_limited' || code === 'session_expired')) {
          this.failN += 1;
          if (this.failN >= 3) { this.failN = 0; this.pauseUntil = Date.now() + 120000; setTimeout(() => Hub.emit(), 121000); Hub.emit(); }
          if (this.browserVoiceFor(lang, guide)) return this.speakBrowser(spoken, lang, guide, rate);
        }
      });
    }
    if (m === 'browser') return this.speakBrowser(spoken, lang, guide, rate);
    return Promise.resolve();
  },
  speakBrowser(spoken, lang, guide, rate) {
    {
      return new Promise(resolve => {
        const v = this.browserVoiceFor(lang, guide);
        try {
          if (this.tts) { try { this.tts.stop().catch(() => {}); } catch (e) { /* ignore */ } }
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(spoken);
          if (v) { u.voice = v; u.lang = v.lang; } else { u.lang = lang === 'en' ? 'en-IN' : lang + '-IN'; }
          u.rate = rate;
          u.pitch = guide === 'asha' ? 1.08 : 0.88;
          u.onstart = () => AvatarState.set('speaking', true);
          u.onend = () => { AvatarState.set('speaking', false); resolve(); };
          u.onerror = () => { AvatarState.set('speaking', false); resolve(); };
          window.speechSynthesis.speak(u);
        } catch (e) { AvatarState.set('speaking', false); resolve(); }
      });
    }
  },
  stop() {
    if (this.tts) { try { this.tts.stop().catch(() => {}); } catch (e) { /* ignore */ } }
    if ('speechSynthesis' in window) { try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ } }
    AvatarState.set('speaking', false);
  }
};

const Dict = {
  d: null, ready: false, state: 'idle', denied: false, badLangs: {}, h: null, buf: '',
  async init() {
    const d = await Platform.use('dictation');
    if (d) {
      this.d = d;
      d.onPartial(({ text }) => { if (this.h && this.h.partial) this.h.partial(text); });
      d.onFinal(({ text }) => { this.buf += text; if (this.h && this.h.final) this.h.final(text); });
      d.onState(({ state, reason }) => {
        this.state = state;
        AvatarState.set('listening', state === 'listening' || state === 'starting');
        if (state === 'idle' && this.h) {
          const h = this.h; this.h = null;
          if (reason === 'not_granted') this.denied = true;
          if (h.end) h.end(reason, this.buf.trim());
        }
        Hub.emit();
      });
    }
    this.ready = true;
    Hub.emit();
  },
  available() { return !!this.d && !this.denied; },
  active() { return this.state !== 'idle'; },
  /* Call straight from a click: nothing may be awaited before start() */
  start(lang, handlers) {
    if (!this.d) return false;
    this.h = handlers; this.buf = '';
    const opts = this.badLangs[lang] ? null : { language: lang };
    const p = opts ? this.d.start(opts) : this.d.start();
    p.catch(e => {
      const c = e && e.code;
      if (c === 'unavailable' && opts) this.badLangs[lang] = true;
      if (c === 'not_granted') this.denied = true;
      if (c !== 'stopped' && handlers.error) handlers.error(c === 'unavailable' && opts ? 'lang' : (c || 'error'));
      Hub.emit();
    });
    return true;
  },
  stop() { if (this.d) return this.d.stop().catch(() => {}); return Promise.resolve(); }
};

const AI = {
  s: null, state: 'checking', images: false, maxImages: 0,
  async init() {
    const s = await Platform.use('sample');
    this.s = s;
    this.state = s ? 'on' : 'off';
    if (s) {
      try { const l = await s.limits(); this.images = !!(l && l.images); this.maxImages = l && l.images ? Math.max(1, Number(l.images.maxCount) || 4) : 0; } catch (e) { this.images = false; this.maxImages = 0; }
    }
    Hub.emit();
  },
  fail(e) {
    const code = e && e.code;
    if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed', 'session_expired'].includes(code) && !Backend.on()) { this.state = 'off'; Hub.emit(); }
    return code;
  },
  async text(prompt, opts) {
    if (this.state !== 'on') throw { code: 'off' };
    try { const r = await this.s(prompt, opts || {}); return r.text; } catch (e) { this.fail(e); throw e; }
  },
  async json(prompt, opts) {
    if (this.state !== 'on') throw { code: 'off' };
    try { return await this.s.json(prompt, opts || {}); } catch (e) { this.fail(e); throw e; }
  }
};
