/* ---------- Where accounts and progress are kept. Three cases:
   'server': the site's own server and its database (accounts work from any device; the server checks passwords).
   'db':     the Claude artifact's document store; each signed-in viewer has a private area, data/users/<their id>/.
   'local':  this browser only.
   Passwords are never stored anywhere, only a salted hash. ---------- */
const Store = {
  mode: 'checking', db: null, uid: null, ready: null, queues: {}, timers: {}, lastJson: {},
  init() {
    this.ready = (async () => {
      try {
        if (await Backend.ready()) { this.mode = 'server'; Hub.emit(); return; }
        const [db, user] = await Promise.all([Platform.use('db'), Platform.use('user')]);
        const uid = user ? await user.id().catch(() => null) : null;
        if (db && uid) { this.db = db; this.uid = String(uid); this.mode = 'db'; }
        else this.mode = 'local';
      } catch (e) { this.mode = 'local'; }
      Hub.emit();
    })();
    return this.ready;
  },
  ref(id) { return this.db.collection('data/users/' + this.uid).doc(id); },
  lget(id) { try { const raw = window.localStorage.getItem('vishwas.db.' + id); return raw ? JSON.parse(raw) : null; } catch (e) { return null; } },
  lset(id, v) { try { window.localStorage.setItem('vishwas.db.' + id, JSON.stringify(v)); return true; } catch (e) { return false; } },
  ldel(id) { try { window.localStorage.removeItem('vishwas.db.' + id); } catch (e) { /* ignore */ } },
  drop(e) {
    /* The database refused or went away: carry on with this device only. */
    const c = e && e.code;
    if (['not_granted', 'capability_disabled', 'capability_removed', 'revoked', 'invalid_argument', 'transform_error'].includes(c)) { this.mode = 'local'; Hub.emit(); return true; }
    return false;
  },
  async get(id) {
    await this.ready;
    if (this.mode === 'server') return id.indexOf('state_') === 0 ? Backend.getState() : null;
    if (this.mode !== 'db') return this.lget(id);
    for (let attempt = 0; attempt < 2; attempt++) {
      try { const snap = await this.ref(id).get(); return snap.exists ? JSON.parse(JSON.stringify(snap.data())) : null; }
      catch (e) {
        if (this.drop(e)) return this.lget(id);
        if (attempt === 1) throw e;
        await new Promise(r => setTimeout(r, 400 + Math.random() * 400));
      }
    }
    return null;
  },
  /* One write at a time per document. */
  set(id, data) {
    const clean = JSON.parse(JSON.stringify(data));
    const run = async () => {
      await this.ready;
      if (this.mode === 'server') { if (id.indexOf('state_') === 0) await Backend.putState(clean); return; }
      if (this.mode !== 'db') { if (!this.lset(id, clean)) throw { code: 'local_full' }; return; }
      try { await this.ref(id).set(clean); }
      catch (e) { if (this.drop(e)) { if (!this.lset(id, clean)) throw { code: 'local_full' }; return; } throw e; }
    };
    const p = (this.queues[id] || Promise.resolve()).catch(() => {}).then(run);
    this.queues[id] = p;
    return p;
  },
  /* App progress: mirrored on this device at once, sent to the database after a pause, only when changed. */
  saveState(id, state) {
    const json = JSON.stringify(state);
    if (this.lastJson[id] === json) return;
    this.lastJson[id] = json;
    this.lset('state_' + id, JSON.parse(json));
    if (this.mode === 'local') return;
    clearTimeout(this.timers[id]);
    this.timers[id] = setTimeout(() => { this.set('state_' + id, JSON.parse(this.lastJson[id])).catch(() => {}); }, 1200);
  },
  flush(id) {
    if (!this.timers[id]) return Promise.resolve();
    clearTimeout(this.timers[id]); this.timers[id] = null;
    if (this.mode === 'local' || !this.lastJson[id]) return Promise.resolve();
    return this.set('state_' + id, JSON.parse(this.lastJson[id])).catch(() => {});
  },
  async loadState(id) {
    let s = null;
    try { s = await this.get('state_' + id); } catch (e) { s = null; }
    const local = this.lget('state_' + id);
    if (!s) s = local;
    else if (local && Number(local.savedAt) > Number(s.savedAt || 0)) s = local;
    this.lastJson[id] = s ? JSON.stringify(s) : null;
    return s;
  }
};

/* ---------- Password hashing ---------- */
const Pw = {
  ok() { return !!(window.crypto && window.crypto.subtle && window.crypto.getRandomValues); },
  b64(buf) { let s = ''; new Uint8Array(buf).forEach(b => { s += String.fromCharCode(b); }); return btoa(s); },
  unb64(str) { const bin = atob(str); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; },
  salt() { const u = new Uint8Array(16); window.crypto.getRandomValues(u); return this.b64(u); },
  async hash(password, saltB64, iter) {
    const key = await window.crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await window.crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: this.unb64(saltB64), iterations: iter }, key, 256);
    return this.b64(bits);
  },
  same(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
};
