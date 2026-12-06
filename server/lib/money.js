// Money helpers (plan 5.2). Every amount is a whole number: EGP in piasters (1 EGP = 100 piasters), USD in cents.
// A rate (EGP for 1 USD) is kept × 10,000 (50.2 → 502000). A percentage is kept in basis points (2% = 200,
// 100% = 10,000). The maths uses BigInt, never floating point, and rounds half away from zero.

const RATE_SCALE = 10000n;
const FULL_BP = 10000; // 100%

// BigInt division rounded half away from zero
const divRound = (a, b) => {
  if (b === 0n) throw new Error('Division by zero');
  const negative = (a < 0n) !== (b < 0n);
  const A = a < 0n ? -a : a;
  const B = b < 0n ? -b : b;
  let q = A / B;
  if ((A % B) * 2n >= B) q += 1n;
  return negative ? -q : q;
};

// BigInt → Number, or null when it does not fit exactly
const toSafe = (big) => {
  const n = Number(big);
  if (!Number.isSafeInteger(n)) return null;
  return n === 0 ? 0 : n; // never -0
};

// "15,000" / "15000.5" / "0.25" → 1500000 / 1500050 / 25 (piasters or cents).
// A third decimal is rounded. null if it is not a plain number of 0 or more.
const parseAmount = (value) => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') value = String(value);
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/,/g, '');
  const m = /^(\d+)(?:\.(\d*))?$/.exec(text);
  if (!m) return null;
  const frac = m[2] || '';
  let small = BigInt(m[1]) * 100n + BigInt((frac + '00').slice(0, 2));
  if (frac.length > 2 && Number(frac[2]) >= 5) small += 1n;
  return toSafe(small);
};

// "50.2" → 502000 (up to 4 decimals). null if it is not a rate above 0.
const parseRate = (value) => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') value = String(value);
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/,/g, '');
  const m = /^(\d+)(?:\.(\d{0,4}))?$/.exec(text);
  if (!m) return null;
  const scaled = BigInt(m[1]) * RATE_SCALE + BigInt(((m[2] || '') + '0000').slice(0, 4));
  if (scaled <= 0n) return null;
  return toSafe(scaled);
};

// 502000 → "50.2"
const rateText = (scaled) => {
  if (!scaled) return '';
  const whole = Math.floor(scaled / 10000);
  const frac = String(scaled % 10000).padStart(4, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : String(whole);
};

// "24" / "2.5" / "24.19" → 2400 / 250 / 2419 basis points. null if not between 0 and 100 (2 decimals at most).
const parsePercent = (value) => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') value = String(value);
  if (typeof value !== 'string') return null;
  const m = /^(\d{1,3})(?:\.(\d{0,2}))?$/.exec(value.trim());
  if (!m) return null;
  const bp = Number(m[1]) * 100 + Number(((m[2] || '') + '00').slice(0, 2));
  return bp >= 0 && bp <= FULL_BP ? bp : null;
};

// 2419 → "24.19"
const percentText = (bp) => {
  const n = Number(bp) || 0;
  const frac = String(n % 100).padStart(2, '0').replace(/0+$/, '');
  return frac ? `${Math.floor(n / 100)}.${frac}` : String(Math.floor(n / 100));
};

// USD cents → EGP piasters at a rate (EGP for 1 USD, × 10,000). 1 cent × 50.2 = 50.2 piasters.
const usdToEgp = (cents, rateScaled) => toSafe(divRound(BigInt(cents) * BigInt(rateScaled), RATE_SCALE));

// Split a whole number in proportion to weights. The parts always add up to exactly `total`: each part is first
// rounded down, then the piasters left over go one by one to the parts with the largest remainders
// ("largest remainder", plan 5.4). Ties go to the earlier one in the list.
const splitProportional = (total, weights) => {
  const T = BigInt(total);
  if (T < 0n) throw new Error('Cannot split a negative amount');
  const W = weights.reduce((s, w) => s + BigInt(w), 0n);
  if (!weights.length) return [];
  if (W <= 0n) throw new Error('Nothing to split by');
  const parts = weights.map((w, i) => {
    const x = T * BigInt(w);
    return { i, base: x / W, rem: x % W };
  });
  let left = T - parts.reduce((s, p) => s + p.base, 0n);
  const order = [...parts].sort((a, b) => {
    if (a.rem === b.rem) return a.i - b.i;
    return b.rem > a.rem ? 1 : -1;
  });
  for (const p of order) {
    if (left <= 0n) break;
    p.base += 1n;
    left -= 1n;
  }
  return parts.map((p) => toSafe(p.base));
};

// Split by percentages in basis points; they must total exactly 100%
const splitByPercent = (total, bps) => {
  const sum = bps.reduce((s, b) => s + b, 0);
  if (sum !== FULL_BP) throw new Error(`The percentages total ${percentText(sum)}%, not 100%`);
  return splitProportional(total, bps);
};

// Percentages scaled so they total exactly 100% (Q9: the suggested split, for the envelopes without an amount)
const rescaleToFull = (bps) => (bps.length ? splitProportional(FULL_BP, bps) : []);

// 1500000 → "EGP 15,000"; 123456 → "EGP 1,234.56"; -500 → "−EGP 5"
const formatEgp = (piasters) => {
  const n = Number(piasters) || 0;
  const abs = Math.abs(n);
  const pounds = Math.floor(abs / 100).toLocaleString('en-US');
  const rest = abs % 100;
  const text = `EGP ${pounds}${rest ? `.${String(rest).padStart(2, '0')}` : ''}`;
  return n < 0 ? `−${text}` : text;
};

// 123456 → "$1,234.56"
const formatUsd = (cents) => {
  const n = Number(cents) || 0;
  const abs = Math.abs(n);
  const text = `$${Math.floor(abs / 100).toLocaleString('en-US')}.${String(abs % 100).padStart(2, '0')}`;
  return n < 0 ? `−${text}` : text;
};

// Ceiling division of two whole numbers above 0 (BigInt maths)
const ceilDiv = (a, b) => {
  const A = BigInt(a);
  const B = BigInt(b);
  if (B <= 0n) throw new Error('Division by zero');
  if (A <= 0n) return 0;
  return toSafe((A + B - 1n) / B);
};

module.exports = {
  FULL_BP,
  divRound,
  toSafe,
  parseAmount,
  parseRate,
  rateText,
  parsePercent,
  percentText,
  usdToEgp,
  splitProportional,
  splitByPercent,
  rescaleToFull,
  formatEgp,
  formatUsd,
  ceilDiv
};
