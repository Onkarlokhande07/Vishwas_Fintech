/* Small helpers: passwords, tokens, rate limits, audio wrapping. No packages needed. */
const crypto = require('crypto');

/* ---- passwords: scrypt with a random salt; only the salt and hash are stored ---- */
function scrypt(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(String(password), salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt);
  return { salt: salt.toString('hex'), hash: key.toString('hex') };
}
async function checkPassword(password, saltHex, hashHex) {
  let want;
  try { want = Buffer.from(String(hashHex), 'hex'); } catch (e) { return false; }
  if (want.length !== 64) return false;
  const got = await scrypt(password, Buffer.from(String(saltHex), 'hex'));
  return crypto.timingSafeEqual(got, want);
}

/* ---- session tokens: the browser holds the token, the database holds only its hash ---- */
const newToken = () => crypto.randomBytes(32).toString('base64url');
const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex');

/* ---- rate limits kept in memory: fine for one small instance ---- */
class Limiter {
  constructor() { this.hits = new Map(); this.sweepAt = Date.now() + 60000; }
  /* true when this key may go ahead; counts the hit */
  take(key, max, windowMs) {
    const now = Date.now();
    if (now > this.sweepAt) this.sweep(now);
    let e = this.hits.get(key);
    if (!e || now >= e.reset) { e = { n: 0, reset: now + windowMs }; this.hits.set(key, e); }
    if (e.n >= max) return false;
    e.n += 1;
    return true;
  }
  waitSeconds(key) { const e = this.hits.get(key); return e ? Math.max(1, Math.ceil((e.reset - Date.now()) / 1000)) : 1; }
  sweep(now) { for (const [k, e] of this.hits) if (now >= e.reset) this.hits.delete(k); this.sweepAt = now + 60000; }
}

/* ---- audio: wrap raw 16-bit PCM in a WAV header so every browser can play it ---- */
function pcmToWav(pcm, sampleRate, channels) {
  sampleRate = sampleRate || 24000; channels = channels || 1;
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(sampleRate, 24); h.writeUInt32LE(sampleRate * channels * 2, 28); h.writeUInt16LE(channels * 2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
const isWav = buf => buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE';

/* ---- cookies ---- */
function readCookie(req, name) {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) { try { return decodeURIComponent(part.slice(i + 1).trim()); } catch (e) { return null; } }
  }
  return null;
}

module.exports = { hashPassword, checkPassword, newToken, sha256, Limiter, pcmToWav, isWav, readCookie };
