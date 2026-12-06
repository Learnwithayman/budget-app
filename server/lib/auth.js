// Login helpers (Q8): scrambled passwords (scrypt, built into Node), random keys, codes and the session cookie.
const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEY_LENGTH = 64;
const COOKIE = 'bsid';
const COOKIE_DAYS = 400; // browsers keep a cookie for about 400 days at most; using the app renews it (Q8b)
const MIN_PASSWORD = 12;

// Without APP_SECRET (only on this computer, never live) a random one is made at each start
const DEV_SECRET = crypto.randomBytes(32).toString('hex');
const appSecret = () => process.env.APP_SECRET || DEV_SECRET;

const hashPassword = async (password) => {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(password), salt, KEY_LENGTH, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
};

const verifyPassword = async (password, stored) => {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, saltText, keyText] = parts;
  const expected = Buffer.from(keyText, 'base64');
  const key = await scrypt(String(password), Buffer.from(saltText, 'base64'), expected.length, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
    maxmem: SCRYPT.maxmem
  });
  return crypto.timingSafeEqual(key, expected);
};

// The same work when the email is unknown, so the answer time does not tell whether an account exists
const DUMMY_HASH = 'scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(KEY_LENGTH).toString('base64');
const fakeVerify = (password) => verifyPassword(password, DUMMY_HASH).catch(() => false);

const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
const sha256 = (text) => crypto.createHash('sha256').update(String(text)).digest('hex');
const hmac = (text) => crypto.createHmac('sha256', appSecret()).update(String(text)).digest('hex');
const sixDigits = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');

const sameHex = (a, b) => {
  const A = Buffer.from(String(a), 'hex');
  const B = Buffer.from(String(b), 'hex');
  return A.length === B.length && A.length > 0 && crypto.timingSafeEqual(A, B);
};

// Backup codes: 10 characters in 2 groups ("k3f9q-2xmzt"); kept as SHA-256 of the cleaned text
const BACKUP_LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const makeBackupCode = () => {
  let s = '';
  for (let i = 0; i < 10; i += 1) s += BACKUP_LETTERS[crypto.randomInt(0, BACKUP_LETTERS.length)];
  return `${s.slice(0, 5)}-${s.slice(5)}`;
};
const cleanBackupCode = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const readCookie = (req, name = COOKIE) => {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
};

const secureCookies = () => process.env.NODE_ENV === 'production';

const setSessionCookie = (res, token) => {
  const parts = [`${COOKIE}=${encodeURIComponent(token)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${COOKIE_DAYS * 24 * 3600}`];
  if (secureCookies()) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
};

const clearSessionCookie = (res) => {
  const parts = [`${COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (secureCookies()) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
};

// "Chrome on Android" from the browser's User-Agent, for the list of logged-in devices
const deviceLabel = (req) => {
  const ua = String(req.headers['user-agent'] || '');
  let browser = 'Browser';
  if (/Edg\//.test(ua)) browser = 'Edge';
  else if (/Chrome\//.test(ua)) browser = 'Chrome';
  else if (/Firefox\//.test(ua)) browser = 'Firefox';
  else if (/Safari\//.test(ua)) browser = 'Safari';
  let system = '';
  if (/Android/.test(ua)) system = 'Android';
  else if (/iPhone|iPad/.test(ua)) system = 'iPhone';
  else if (/Windows/.test(ua)) system = 'Windows';
  else if (/Mac OS X/.test(ua)) system = 'Mac';
  return system ? `${browser} on ${system}` : browser;
};

module.exports = {
  COOKIE,
  MIN_PASSWORD,
  hashPassword,
  verifyPassword,
  fakeVerify,
  randomToken,
  sha256,
  hmac,
  sixDigits,
  sameHex,
  makeBackupCode,
  cleanBackupCode,
  readCookie,
  setSessionCookie,
  clearSessionCookie,
  deviceLabel
};
