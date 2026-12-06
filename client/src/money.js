// Money helpers for the screens, the same rules as the server (server/lib/money.js). The server still does all the
// counting: amounts are SENT as the typed text and the server reads them. The screens use these to show amounts, for
// the live "= EGP …" under a USD amount, and for the suggested percentages in the setup (Q9).
// EGP in piasters, USD in cents, a rate × 10,000, a percentage in basis points (2% = 200).

const divRound = (a, b) => {
  const negative = (a < 0n) !== (b < 0n);
  const A = a < 0n ? -a : a;
  const B = b < 0n ? -b : b;
  let q = A / B;
  if ((A % B) * 2n >= B) q += 1n;
  return negative ? -q : q;
};

const toSafe = (big) => {
  const n = Number(big);
  if (!Number.isSafeInteger(n)) return null;
  return n === 0 ? 0 : n;
};

export const parseAmount = (value) => {
  if (value === null || value === undefined) return null;
  const text = String(value).trim().replace(/,/g, '');
  const m = /^(\d+)(?:\.(\d*))?$/.exec(text);
  if (!m) return null;
  const frac = m[2] || '';
  let small = BigInt(m[1]) * 100n + BigInt((frac + '00').slice(0, 2));
  if (frac.length > 2 && Number(frac[2]) >= 5) small += 1n;
  return toSafe(small);
};

export const parseRate = (value) => {
  if (value === null || value === undefined) return null;
  const text = String(value).trim().replace(/,/g, '');
  const m = /^(\d+)(?:\.(\d{0,4}))?$/.exec(text);
  if (!m) return null;
  const scaled = BigInt(m[1]) * 10000n + BigInt(((m[2] || '') + '0000').slice(0, 4));
  return scaled > 0n ? toSafe(scaled) : null;
};

export const parsePercent = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const m = /^(\d{1,3})(?:\.(\d{0,2}))?$/.exec(String(value).trim());
  if (!m) return null;
  const bp = Number(m[1]) * 100 + Number(((m[2] || '') + '00').slice(0, 2));
  return bp >= 0 && bp <= 10000 ? bp : null;
};

// 2419 → "24.19", 3000 → "30"
export const percentText = (bp) => {
  const n = Number(bp) || 0;
  const frac = String(n % 100).padStart(2, '0').replace(/0+$/, '');
  return frac ? `${Math.floor(n / 100)}.${frac}` : String(Math.floor(n / 100));
};

// 502000 → "50.2"
export const rateText = (scaled) => {
  const n = Number(scaled) || 0;
  const frac = String(n % 10000).padStart(4, '0').replace(/0+$/, '');
  return frac ? `${Math.floor(n / 10000)}.${frac}` : String(Math.floor(n / 10000));
};

export const usdToEgp = (cents, rateScaled) => toSafe(divRound(BigInt(cents) * BigInt(rateScaled), 10000n));

// "= EGP 50,200" under a USD amount box, or '' while the boxes are not complete
export const egpPreview = (amountText, rateTextIn) => {
  const cents = parseAmount(amountText);
  const rate = parseRate(rateTextIn);
  if (!cents || !rate) return '';
  const piasters = usdToEgp(cents, rate);
  return piasters ? formatEgp(piasters) : '';
};

// Parts in proportion to weights that add up to exactly `total` (largest remainder)
export const splitProportional = (total, weights) => {
  const T = BigInt(total);
  const W = weights.reduce((s, w) => s + BigInt(w), 0n);
  if (!weights.length || W <= 0n) return weights.map(() => 0);
  const parts = weights.map((w, i) => {
    const x = T * BigInt(w);
    return { i, base: x / W, rem: x % W };
  });
  let left = T - parts.reduce((s, p) => s + p.base, 0n);
  const order = [...parts].sort((a, b) => (a.rem === b.rem ? a.i - b.i : b.rem > a.rem ? 1 : -1));
  for (const p of order) {
    if (left <= 0n) break;
    p.base += 1n;
    left -= 1n;
  }
  return parts.map((p) => Number(p.base));
};

// 1500000 → "EGP 15,000"; 123456 → "EGP 1,234.56"; −500 → "−EGP 5"
export const formatEgp = (piasters) => {
  const n = Number(piasters) || 0;
  const abs = Math.abs(n);
  const rest = abs % 100;
  const text = `EGP ${Math.floor(abs / 100).toLocaleString('en-US')}${rest ? `.${String(rest).padStart(2, '0')}` : ''}`;
  return n < 0 ? `−${text}` : text;
};

export const formatUsd = (cents) => {
  const n = Number(cents) || 0;
  const abs = Math.abs(n);
  const text = `$${Math.floor(abs / 100).toLocaleString('en-US')}.${String(abs % 100).padStart(2, '0')}`;
  return n < 0 ? `−${text}` : text;
};

// Piasters → the text to pre-fill an amount box with: 1500000 → "15000", 123456 → "1234.56"
export const toInput = (piasters) => {
  const n = Math.abs(Number(piasters) || 0);
  const rest = n % 100;
  return rest ? `${Math.floor(n / 100)}.${String(rest).padStart(2, '0')}` : String(Math.floor(n / 100));
};

// A new id for one form, so a double tap saves once
export const newRequestId = () => (window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
