/* ---------- The site's own server, when it has one (for example on Render).
   The server holds the AI key and the database. This file gives the page the same four
   services it gets when hosted as a Claude artifact: ask the AI, speak, listen, save a file.
   With no server (a plain static host or a local file) everything here answers "not available". ---------- */
const Backend = (() => {
  let cfg = null, cfgP = null;
  const hasClaude = () => !!(window.claude && typeof window.claude.use === 'function');

  function ready() {
    if (cfgP) return cfgP;
    cfgP = (async () => {
      if (hasClaude() || !/^https?:$/.test(location.protocol)) return null;
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 10000);
      try {
        const r = await fetch('/api/config', { signal: ctl.signal, headers: { Accept: 'application/json' }, credentials: 'same-origin' });
        if (!r.ok) return null;
        const j = await r.json();
        if (!j || j.app !== 'vishwas') return null;
        cfg = j;
        return j;
      } catch (e) { return null; } finally { clearTimeout(timer); }
    })();
    return cfgP;
  }

  /* One call to the server. Failures come back as { code } so callers can fall back. */
  async function api(method, path, body, signal) {
    let r;
    try {
      r = await fetch(path, { method, signal, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    } catch (e) { throw { code: e && e.name === 'AbortError' ? 'aborted' : 'network' }; }
    if (r.ok) return r;
    let j = null;
    try { j = await r.json(); } catch (e) { j = null; }
    throw Object.assign({ status: r.status }, j || {}, { code: (j && j.error) || (r.status === 429 ? 'rate_limited' : 'failed') });
  }
  const json = async (method, path, body, signal) => (await api(method, path, body, signal)).json();

  const toB64 = blob => new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).replace(/^data:[^,]*,/, ''));
    fr.onerror = () => reject(new Error('read'));
    fr.readAsDataURL(blob);
  });
  /* Phone photos are large. Shrink them in the page before they go to the server. */
  async function prepImage(blob) {
    let out = blob;
    try {
      const bmp = await createImageBitmap(blob);
      const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
      if (scale < 1 || blob.size > 1200000 || !/^image\/(png|jpeg|webp)$/.test(blob.type || '')) {
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(bmp.width * scale)); cv.height = Math.max(1, Math.round(bmp.height * scale));
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, cv.width, cv.height);
        ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
        const small = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.86));
        if (small) out = small;
      }
      if (bmp.close) bmp.close();
    } catch (e) { /* send it as it is */ }
    return { mime: /^image\/(png|jpeg|webp)$/.test(out.type || '') ? out.type : 'image/jpeg', data: await toB64(out) };
  }

  /* ---- ask the AI ---- */
  const tierOf = o => (o && o.modelTier === 'quick' ? 'quick' : 'default');
  async function sample(input, opts) {
    const prompt = typeof input === 'string' ? input : JSON.stringify(input);
    const r = await json('POST', '/api/ai/text', { prompt, tier: tierOf(opts) }, opts && opts.signal);
    const text = String(r.text || '');
    if (opts && typeof opts.onText === 'function') opts.onText({ text, delta: text });
    return { text, truncated: false };
  }
  sample.json = async (input, opts) => {
    const images = [];
    for (const b of (opts && opts.images) || []) images.push(await prepImage(b));
    const r = await json('POST', '/api/ai/json', { prompt: typeof input === 'string' ? input : JSON.stringify(input), images, tier: tierOf(opts) }, opts && opts.signal);
    return r.value;
  };
  sample.limits = () => Promise.resolve({ maxPromptBytes: 100000, images: { maxCount: (cfg && cfg.maxImages) || 4, maxInputBytes: 20000000, mediaTypes: ['image/png', 'image/jpeg', 'image/webp'] } });

  /* ---- speak: the server makes the audio, the page plays it ---- */
  const tts = (() => {
    const hs = [], clips = new Map();
    let seq = 0, cur = null, onGesture = null;
    const emit = (state, reason) => hs.forEach(h => { try { h({ state, reason }); } catch (e) { /* a listener failed */ } });
    function halt() {
      if (!cur) return;
      const c = cur; cur = null;
      try { c.audio.pause(); } catch (e) { /* already stopped */ }
      c.reject({ code: 'stopped' });
      emit('idle', 'stopped');
    }
    async function clip(text, o) {
      const key = [o.voice, o.language, o.guide, text].join('\n');
      if (clips.has(key)) return clips.get(key);
      const r = await api('POST', '/api/tts', { text, voice: o.voice, language: o.language, guide: o.guide });
      const url = URL.createObjectURL(await r.blob());
      clips.set(key, url);
      if (clips.size > 60) { const first = clips.keys().next().value; URL.revokeObjectURL(clips.get(first)); clips.delete(first); }
      return url;
    }
    /* Browsers refuse sound before the first tap. Play the waiting line on that tap. */
    function afterGesture(fn) {
      if (onGesture) { window.removeEventListener('pointerdown', onGesture, true); window.removeEventListener('keydown', onGesture, true); }
      onGesture = () => { window.removeEventListener('pointerdown', onGesture, true); window.removeEventListener('keydown', onGesture, true); onGesture = null; fn(); };
      window.addEventListener('pointerdown', onGesture, true); window.addEventListener('keydown', onGesture, true);
    }
    const self = {
      onState(h) { hs.push(h); return () => {}; },
      languages: () => Promise.resolve((cfg && cfg.languages) || ['en', 'hi', 'mr']),
      voices: () => Promise.resolve((cfg && cfg.voices) || []),
      active: () => !!cur,
      async speak(text, o) {
        o = o || {};
        halt();
        const my = ++seq;
        emit('starting');
        let url;
        try { url = await clip(text, o); }
        catch (e) {
          if (my !== seq) throw { code: 'stopped' }; /* a newer line has taken over */
          emit('idle', 'failed');
          throw { code: e && (e.code === 'rate_limited' || e.code === 'session_expired') ? e.code : 'failed' };
        }
        if (my !== seq) throw { code: 'stopped' };
        return new Promise((resolve, reject) => {
          const audio = new Audio(url);
          audio.playbackRate = o.rate || 1;
          const me = { audio, reject };
          cur = me;
          const done = code => { if (cur !== me) return; cur = null; emit('idle', code || 'completed'); if (code) reject({ code }); else resolve({}); };
          audio.onended = () => done();
          audio.onerror = () => done('failed');
          audio.play().then(() => { if (cur === me) emit('speaking'); }, e => {
            const blocked = e && e.name === 'NotAllowedError';
            if (blocked) afterGesture(() => { if (seq === my) self.speak(text, o).catch(() => {}); });
            done(blocked ? 'autoplay' : 'failed');
          });
        });
      },
      stop() { seq += 1; halt(); return Promise.resolve(); }
    };
    return self;
  })();

  /* ---- listen: the browser's own speech recognition, or a short recording sent to the server ---- */
  const dictation = (() => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const hs = { partial: [], final: [], state: [] };
    const LOCALE = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' };
    let state = 'idle', rec = null, tape = null, srBroken = false;
    const emit = (k, v) => hs[k].forEach(h => { try { h(v); } catch (e) { /* a listener failed */ } });
    const set = (s, reason) => { state = s; emit('state', { state: s, reason }); };
    const canRecord = () => !!(cfg && cfg.stt && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && (window.AudioContext || window.webkitAudioContext));

    function startSR(lang) {
      return new Promise((resolve, reject) => {
        let r;
        try { r = new SR(); } catch (e) { reject({ code: 'error' }); return; }
        let started = false, userStop = false, got = false, errCode = null;
        r.lang = LOCALE[lang] || navigator.language || 'en-IN';
        r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
        r.onstart = () => { started = true; set('listening'); resolve(); };
        r.onresult = ev => {
          let interim = '';
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const res = ev.results[i], txt = res && res[0] ? String(res[0].transcript || '') : '';
            if (res.isFinal) { if (txt.trim()) { got = true; emit('final', { text: txt.trim() + ' ' }); } } else interim += txt;
          }
          if (interim) emit('partial', { text: interim });
        };
        r.onerror = ev => { errCode = ev && ev.error; };
        r.onend = () => {
          rec = null;
          if (errCode && errCode !== 'no-speech' && errCode !== 'aborted') {
            const code = { 'not-allowed': 'not_granted', 'service-not-allowed': 'not_granted', 'language-not-supported': 'unavailable', 'audio-capture': 'no_mic' }[errCode] || 'error';
            if (errCode === 'network') srBroken = true;
            set('idle', code === 'not_granted' ? 'not_granted' : 'error');
            if (!started) reject({ code });
            return;
          }
          set('idle', got || userStop ? 'stopped' : 'no_speech');
          if (!started) resolve();
        };
        rec = { stop() { userStop = true; try { r.stop(); } catch (e) { /* not running */ } } };
        try { set('starting'); r.start(); } catch (e) { rec = null; set('idle', 'error'); reject({ code: 'error' }); }
      });
    }

    function wavBase64(chunks, total, rate) {
      const target = 16000, step = Math.max(1, rate / target), n = Math.floor(total / step);
      const flat = new Float32Array(total);
      let off = 0;
      for (const c of chunks) { flat.set(c, off); off += c.length; }
      const buf = new ArrayBuffer(44 + n * 2), dv = new DataView(buf);
      const put = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
      put(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); put(8, 'WAVE'); put(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
      dv.setUint32(24, target, true); dv.setUint32(28, target * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); put(36, 'data'); dv.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) {
        const a = Math.floor(i * step), b = Math.min(total, Math.floor((i + 1) * step));
        let sum = 0;
        for (let k = a; k < b; k++) sum += flat[k];
        const v = Math.max(-1, Math.min(1, b > a ? sum / (b - a) : 0));
        dv.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7FFF, true);
      }
      const u8 = new Uint8Array(buf);
      let s = '';
      for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
      return btoa(s);
    }
    async function startTape(lang) {
      set('starting');
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }); }
      catch (e) {
        const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
        set('idle', denied ? 'not_granted' : 'error');
        throw { code: denied ? 'not_granted' : 'no_mic' };
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      const ctx = new AC(), src = ctx.createMediaStreamSource(stream), node = ctx.createScriptProcessor(4096, 1, 1);
      const chunks = [];
      let total = 0, finished = false;
      const finish = async () => {
        if (finished) return;
        finished = true; tape = null;
        try { node.disconnect(); src.disconnect(); } catch (e) { /* already apart */ }
        stream.getTracks().forEach(t => t.stop());
        const rate = ctx.sampleRate;
        try { ctx.close(); } catch (e) { /* already closed */ }
        if (total < rate * 0.4) { set('idle', 'no_speech'); return; }
        set('processing');
        try {
          const j = await json('POST', '/api/stt', { audio: wavBase64(chunks, total, rate), language: lang || '' });
          if (j && j.text) emit('final', { text: String(j.text) });
          set('idle', 'stopped');
        } catch (e) { set('idle', 'error'); }
      };
      node.onaudioprocess = ev => {
        if (finished) return;
        const d = ev.inputBuffer.getChannelData(0);
        chunks.push(new Float32Array(d)); total += d.length;
        if (total > ctx.sampleRate * 30) finish();
      };
      src.connect(node); node.connect(ctx.destination);
      tape = { stop: finish };
      set('listening');
    }

    return {
      usable: () => !!SR || canRecord(),
      onPartial(h) { hs.partial.push(h); return () => {}; },
      onFinal(h) { hs.final.push(h); return () => {}; },
      onState(h) { hs.state.push(h); return () => {}; },
      active: () => state !== 'idle',
      start(opts) {
        if (state !== 'idle') return Promise.reject({ code: 'busy' });
        const lang = opts && opts.language;
        if (SR && !(srBroken && canRecord())) return startSR(lang);
        if (canRecord()) return startTape(lang);
        return Promise.reject({ code: 'error' });
      },
      stop() { if (rec) rec.stop(); if (tape) tape.stop(); return Promise.resolve(); }
    };
  })();

  /* ---- save a file to the device ---- */
  const downloads = {
    save({ filename, data }) {
      try {
        const blob = data instanceof Blob ? data : new Blob([String(data)], { type: 'text/plain;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = filename || 'vishwas.txt'; a.style.display = 'none';
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        return Promise.resolve({ status: 'saved' });
      } catch (e) { return Promise.reject({ code: 'failed' }); }
    }
  };

  function cap(name) {
    if (!cfg) return null;
    if (name === 'sample') return cfg.ai ? sample : null;
    if (name === 'tts') return cfg.tts ? tts : null;
    if (name === 'dictation') return dictation.usable() ? dictation : null;
    if (name === 'downloads') return downloads;
    return null;
  }

  return {
    ready, cap,
    on: () => !!cfg,
    info: () => cfg,
    register: b => json('POST', '/api/register', b),
    login: b => json('POST', '/api/login', b),
    demo: () => json('POST', '/api/demo', {}),
    logout: () => json('POST', '/api/logout', {}),
    me: () => json('GET', '/api/me'),
    getState: async () => (await json('GET', '/api/state')).state || null,
    putState: state => json('PUT', '/api/state', { state })
  };
})();
