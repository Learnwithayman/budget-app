// Phase 4 (6 Dec 2026): the link with the LMS (plan 3m and 6). Two shared secrets, set only on Render (never in code):
// - LWA_WEBHOOK_SECRET: the LMS signs each owner's pay or bonus it sends here (routes/webhooks.js).
// - BUDGET_CODE_SECRET: this app signs its requests to the LMS to send a WhatsApp code (lib/deliver.js).
// A signature is HMAC-SHA256 of "timestamp.body" (hex) in X-LWA-Signature, with the time (seconds) in
// X-LWA-Timestamp. Refused: no or wrong signature (compared in constant time), older than 5 minutes, or more than a
// minute in the future (the two servers' clocks differ a little).
const crypto = require('crypto');

const MAX_AGE_SEC = 5 * 60;
const FUTURE_SLACK_SEC = 60;
const MIN_SECRET = 16;

const secretOf = (name) => {
  const s = String(process.env[name] || '');
  return s.length >= MIN_SECRET ? s : '';
};

// The LMS address (LMS_URL): https live, or this computer for the two-app demo
const lmsUrl = () => {
  const url = String(process.env.LMS_URL || '').trim().replace(/\/+$/, '');
  return /^https:\/\/[^\s/?#]+$/.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d{2,5})?$/.test(url) ? url : '';
};

const sign = (secret, timestamp, body) => crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');

// { ok: true } or { ok: false, why }
const checkSigned = ({ secret, timestamp, signature, body, now = Date.now() }) => {
  if (!secret) return { ok: false, why: 'not set up' };
  const ts = String(timestamp || '');
  if (!/^\d{9,11}$/.test(ts)) return { ok: false, why: 'no time' };
  const age = Math.floor(now / 1000) - Number(ts);
  if (age > MAX_AGE_SEC) return { ok: false, why: 'too old' };
  if (age < -FUTURE_SLACK_SEC) return { ok: false, why: 'from the future' };
  const sig = String(signature || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sig)) return { ok: false, why: 'no signature' };
  const expected = Buffer.from(sign(secret, ts, String(body || '')), 'hex');
  if (!crypto.timingSafeEqual(expected, Buffer.from(sig, 'hex'))) return { ok: false, why: 'wrong signature' };
  return { ok: true };
};

// The headers of a signed request
const signedHeaders = (secret, body, now = Date.now()) => {
  const ts = String(Math.floor(now / 1000));
  return { 'Content-Type': 'application/json', 'X-LWA-Timestamp': ts, 'X-LWA-Signature': sign(secret, ts, body) };
};

module.exports = { MAX_AGE_SEC, secretOf, lmsUrl, sign, checkSigned, signedHeaders };
