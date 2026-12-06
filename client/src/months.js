// Days and months in Cairo time: a day is 'YYYY-MM-DD', a month 'YYYY-MM'
const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const cairoDay = (now = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
};

export const cairoMonth = () => cairoDay().slice(0, 7);

const toIndex = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return y * 12 + (mo - 1);
};

export const monthAdd = (m, k) => {
  const i = toIndex(m) + k;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
};

export const monthDiff = (a, b) => toIndex(b) - toIndex(a);

// '2027-03' → 'March 2027'
export const monthLabel = (m) => {
  if (!m) return '';
  const [y, mo] = m.split('-').map(Number);
  return `${NAMES[mo - 1]} ${y}`;
};

// '2026-12-06' → '6 Dec'
export const dayLabel = (d) => {
  if (!d) return '';
  const [, mo, da] = d.split('-').map(Number);
  return `${da} ${SHORT[mo - 1]}`;
};

// The next 36 months from a month, for a month picker
export const monthOptions = (from, count = 36) => Array.from({ length: count }, (_, i) => monthAdd(from, i));

export const everyText = (n) => {
  if (n === 1) return 'every month';
  if (n === 12) return 'every year';
  return `every ${n} months`;
};
