// Days and months. A day is 'YYYY-MM-DD' and a month is 'YYYY-MM', both in Cairo time (Ayman's own clock).

const CAIRO = 'Africa/Cairo';
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const isMonth = (m) => typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

const isDay = (d) => {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const [y, mo, da] = d.split('-').map(Number);
  const t = new Date(Date.UTC(y, mo - 1, da));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === da;
};

// Today in Cairo: '2026-12-06'
const cairoDay = (now = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
};

const cairoMonth = (now = new Date()) => cairoDay(now).slice(0, 7);

const monthOfDay = (day) => day.slice(0, 7);

const toIndex = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return y * 12 + (mo - 1);
};

const fromIndex = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;

// '2026-11' + 3 → '2027-02'
const monthAdd = (m, k) => fromIndex(toIndex(m) + k);

// Months from a to b: ('2026-11', '2027-02') → 3
const monthDiff = (a, b) => toIndex(b) - toIndex(a);

const maxMonth = (a, b) => (toIndex(a) >= toIndex(b) ? a : b);

// '2027-03' → 'March 2027'
const monthLabel = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return `${MONTH_NAMES[mo - 1]} ${y}`;
};

module.exports = { CAIRO, isMonth, isDay, cairoDay, cairoMonth, monthOfDay, monthAdd, monthDiff, maxMonth, monthLabel };
