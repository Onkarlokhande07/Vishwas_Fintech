/* Accounts, sessions, saved progress and the voice cache.
   Uses Postgres when DATABASE_URL is set. Without it (or if it cannot be reached) the server
   keeps everything in memory so the site still runs, but that data is lost on every restart. */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS vs_users (
  id BIGSERIAL PRIMARY KEY,
  mobile TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  pw_salt TEXT NOT NULL,
  pw_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS vs_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id BIGINT REFERENCES vs_users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS vs_states (
  user_id BIGINT PRIMARY KEY REFERENCES vs_users(id) ON DELETE CASCADE,
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS vs_tts (
  key TEXT PRIMARY KEY,
  audio BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  used_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vs_sessions_expires ON vs_sessions (expires_at);
CREATE INDEX IF NOT EXISTS vs_tts_used ON vs_tts (used_at);
`;

const userRow = r => (r ? { id: String(r.id), mobile: r.mobile, name: r.name, email: r.email || '', pwSalt: r.pw_salt, pwHash: r.pw_hash, createdAt: new Date(r.created_at).getTime() } : null);

class PgStore {
  constructor(pool, ttsMax) { this.pool = pool; this.mode = 'postgres'; this.ttsMax = ttsMax; this.ttsPuts = 0; }
  async init() { await this.pool.query(SCHEMA); }
  async createUser(u) {
    try {
      const r = await this.pool.query('INSERT INTO vs_users (mobile, name, email, pw_salt, pw_hash) VALUES ($1,$2,$3,$4,$5) RETURNING *', [u.mobile, u.name, u.email, u.pwSalt, u.pwHash]);
      return userRow(r.rows[0]);
    } catch (e) { if (e && e.code === '23505') { const err = new Error('exists'); err.code = 'exists'; throw err; } throw e; }
  }
  async userByMobile(mobile) { return userRow((await this.pool.query('SELECT * FROM vs_users WHERE mobile = $1', [mobile])).rows[0]); }
  async userById(id) { return userRow((await this.pool.query('SELECT * FROM vs_users WHERE id = $1', [id])).rows[0]); }
  async createSession(tokenHash, userId, expiresAt) { await this.pool.query('INSERT INTO vs_sessions (token_hash, user_id, expires_at) VALUES ($1,$2,$3)', [tokenHash, userId, new Date(expiresAt)]); }
  async session(tokenHash) {
    const r = (await this.pool.query('SELECT user_id, expires_at FROM vs_sessions WHERE token_hash = $1', [tokenHash])).rows[0];
    return r ? { userId: r.user_id == null ? null : String(r.user_id), expiresAt: new Date(r.expires_at).getTime() } : null;
  }
  async deleteSession(tokenHash) { await this.pool.query('DELETE FROM vs_sessions WHERE token_hash = $1', [tokenHash]); }
  async purgeSessions() { await this.pool.query('DELETE FROM vs_sessions WHERE expires_at < now()'); }
  async getState(userId) { const r = (await this.pool.query('SELECT data FROM vs_states WHERE user_id = $1', [userId])).rows[0]; return r ? r.data : null; }
  async putState(userId, data) {
    await this.pool.query('INSERT INTO vs_states (user_id, data, updated_at) VALUES ($1,$2,now()) ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()', [userId, JSON.stringify(data)]);
  }
  async ttsGet(key) {
    const r = (await this.pool.query('UPDATE vs_tts SET used_at = now() WHERE key = $1 RETURNING audio', [key])).rows[0];
    return r ? r.audio : null;
  }
  async ttsPut(key, audio) {
    await this.pool.query('INSERT INTO vs_tts (key, audio) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET audio = EXCLUDED.audio, used_at = now()', [key, audio]);
    this.ttsPuts += 1;
    if (this.ttsPuts % 20 === 1) {
      /* keep only the most recently used clips so the small free database never fills up */
      await this.pool.query('DELETE FROM vs_tts WHERE key IN (SELECT key FROM vs_tts ORDER BY used_at DESC OFFSET $1)', [this.ttsMax]);
    }
  }
  async counts() {
    const r = (await this.pool.query('SELECT (SELECT count(*) FROM vs_users) AS users, (SELECT count(*) FROM vs_tts) AS clips')).rows[0];
    return { users: Number(r.users), clips: Number(r.clips) };
  }
  async close() { await this.pool.end(); }
}

class MemoryStore {
  constructor(ttsMax) { this.mode = 'memory'; this.users = new Map(); this.byMobile = new Map(); this.sessions = new Map(); this.states = new Map(); this.tts = new Map(); this.seq = 0; this.ttsMax = Math.min(ttsMax, 120); }
  async init() {}
  async createUser(u) {
    if (this.byMobile.has(u.mobile)) { const err = new Error('exists'); err.code = 'exists'; throw err; }
    const row = { id: String(++this.seq), mobile: u.mobile, name: u.name, email: u.email || '', pwSalt: u.pwSalt, pwHash: u.pwHash, createdAt: Date.now() };
    this.users.set(row.id, row); this.byMobile.set(row.mobile, row);
    return Object.assign({}, row);
  }
  async userByMobile(mobile) { const r = this.byMobile.get(mobile); return r ? Object.assign({}, r) : null; }
  async userById(id) { const r = this.users.get(String(id)); return r ? Object.assign({}, r) : null; }
  async createSession(tokenHash, userId, expiresAt) { this.sessions.set(tokenHash, { userId: userId == null ? null : String(userId), expiresAt }); }
  async session(tokenHash) { const s = this.sessions.get(tokenHash); return s ? Object.assign({}, s) : null; }
  async deleteSession(tokenHash) { this.sessions.delete(tokenHash); }
  async purgeSessions() { const now = Date.now(); for (const [k, s] of this.sessions) if (s.expiresAt < now) this.sessions.delete(k); }
  async getState(userId) { const s = this.states.get(String(userId)); return s ? JSON.parse(s) : null; }
  async putState(userId, data) { this.states.set(String(userId), JSON.stringify(data)); }
  async ttsGet(key) { const a = this.tts.get(key); if (a) { this.tts.delete(key); this.tts.set(key, a); } return a || null; }
  async ttsPut(key, audio) { this.tts.delete(key); this.tts.set(key, audio); while (this.tts.size > this.ttsMax) this.tts.delete(this.tts.keys().next().value); }
  async counts() { return { users: this.users.size, clips: this.tts.size }; }
  async close() {}
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function connectPg(cfg, log) {
  const { Pool } = require('pg');
  let host = '';
  try { host = new URL(cfg.databaseUrl).hostname; } catch (e) { host = ''; }
  /* Render's internal address needs no TLS; most outside hosts do. Try the likely one first, then the other. */
  const looksInternal = !host.includes('.') || host === '127.0.0.1' || host === 'localhost';
  const order = cfg.databaseSsl === 'true' ? [true] : cfg.databaseSsl === 'false' ? [false] : (looksInternal ? [false, true] : [true, false]);
  let lastErr = null;
  for (const ssl of order) {
    const pool = new Pool({ connectionString: cfg.databaseUrl, ssl: ssl ? { rejectUnauthorized: false } : false, max: 5, idleTimeoutMillis: 30000, connectionTimeoutMillis: 5000 });
    pool.on('error', e => log('[db] idle connection error: ' + (e && e.message)));
    try {
      const store = new PgStore(pool, cfg.ttsCacheMax);
      await store.init();
      log('[db] connected to Postgres' + (ssl ? ' (TLS)' : ''));
      return store;
    } catch (e) { lastErr = e; await pool.end().catch(() => {}); }
  }
  throw lastErr || new Error('no connection');
}

/* Opens Postgres if it can. If the database is not reachable yet, the server starts with the
   in-memory store and keeps trying; it moves to Postgres as soon as that answers. */
async function openStore(cfg, log) {
  if (!cfg.databaseUrl) {
    log('[db] DATABASE_URL is not set: accounts are kept in memory and are lost when the server restarts.');
    return new MemoryStore(cfg.ttsCacheMax);
  }
  try { require('pg'); } catch (e) { log('[db] the pg package is missing: using memory.'); return new MemoryStore(cfg.ttsCacheMax); }
  let current = null, lastErr = null;
  for (let round = 0; round < 3 && !current; round++) {
    try { current = await connectPg(cfg, log); } catch (e) { lastErr = e; await sleep(1500); }
  }
  if (current) return current;
  log('[db] could not reach Postgres yet (' + (lastErr && lastErr.message) + '). Using memory for now and trying again every ' + Math.round(cfg.dbRetryMs / 1000) + ' seconds.');
  current = new MemoryStore(cfg.ttsCacheMax);
  const timer = setInterval(async () => {
    try {
      const pg = await connectPg(cfg, () => {});
      clearInterval(timer);
      current = pg;
      log('[db] Postgres is reachable now: accounts are saved there from here on. Anything created while it was away is gone.');
    } catch (e) { /* still away */ }
  }, cfg.dbRetryMs);
  timer.unref();
  /* callers keep one object; it hands each call to whichever store is current */
  return new Proxy({}, { get: (t, k) => { const v = current[k]; return typeof v === 'function' ? v.bind(current) : v; } });
}

module.exports = { openStore, MemoryStore, PgStore };
