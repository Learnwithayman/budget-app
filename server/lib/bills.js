// Bills and installments (commitments, plan 5.4b) and how much each month sets aside for them (P3-2, 6 Dec:
// "a bit every month").
// A bill: { everyMonths, firstDueMonth, count (payments from firstDueMonth on, or null), endMonth (or null),
//   amounts: [{ fromMonth, piasters }], paidBefore, trackFrom }.
// `paid` is a Set of the due months already marked Paid in the app.

const { monthAdd, monthDiff, maxMonth } = require('./months');
const { ceilDiv } = require('./money');

const hasCount = (bill) => bill.count !== null && bill.count !== undefined;

// The amount of the payment due in month d: the latest amount whose "from" month is not after d.
// Old months keep the old amount (5.4b).
const amountFor = (bill, d) => {
  const sorted = [...bill.amounts].sort((a, b) => monthDiff(b.fromMonth, a.fromMonth));
  let amount = sorted[0].piasters;
  for (const a of sorted) if (monthDiff(a.fromMonth, d) >= 0) amount = a.piasters;
  return amount;
};

// The month of payment number k (0 = the first one in the app), or null when the bill has ended by then
const nthDue = (bill, k) => {
  if (k < 0) return null;
  if (hasCount(bill) && k >= bill.count) return null;
  const m = monthAdd(bill.firstDueMonth, k * bill.everyMonths);
  if (bill.endMonth && monthDiff(m, bill.endMonth) < 0) return null;
  return m;
};

const isDue = (bill, m) => {
  const diff = monthDiff(bill.firstDueMonth, m);
  if (diff < 0 || diff % bill.everyMonths !== 0) return false;
  return nthDue(bill, diff / bill.everyMonths) !== null;
};

// How many payments the app will see (null when the bill has no end)
const paymentsInApp = (bill) => {
  if (hasCount(bill)) return bill.count;
  if (!bill.endMonth) return null;
  const diff = monthDiff(bill.firstDueMonth, bill.endMonth);
  return diff < 0 ? 0 : Math.floor(diff / bill.everyMonths) + 1;
};

// The last payment month, or null when the bill has no end
const lastDue = (bill) => {
  const n = paymentsInApp(bill);
  return n ? nthDue(bill, n - 1) : null;
};

// The earliest payment that is not marked Paid yet, or null when every payment is paid (the bill has ended)
const nextUnpaid = (bill, paid) => {
  for (let k = 0; ; k += 1) {
    const m = nthDue(bill, k);
    if (!m) return null;
    if (!paid.has(m)) return m;
  }
};

// The first month that saves for the payment due in d: the month after the payment before it (for an
// every-3-months bill due in June: April, May and June), never before the bill was added (trackFrom).
const savingStarts = (bill, d) => maxMonth(monthAdd(d, 1 - bill.everyMonths), bill.trackFrom);

// What an income in `month` still has to set aside for this bill (P3-2): the money still needed for its next
// payment, divided by the months left until it is due; an overdue payment asks for all that is missing at once.
// reserve = what is set aside for the bill now; setAsideThisMonth = what this month's incomes already put aside
// for that same payment.
const monthNeed = ({ bill, month, paid, reserve, setAsideThisMonth = 0 }) => {
  const due = nextUnpaid(bill, paid);
  if (!due) return null;
  const amount = amountFor(bill, due);
  const monthsLeft = Math.max(1, monthDiff(month, due) + 1);
  if (monthDiff(savingStarts(bill, due), month) < 0) {
    return { due, amount, monthsLeft, monthShare: 0, still: 0 };
  }
  const atMonthStart = reserve - setAsideThisMonth;
  const need = Math.max(0, amount - atMonthStart);
  const monthShare = ceilDiv(need, monthsLeft);
  return { due, amount, monthsLeft, monthShare, still: Math.max(0, monthShare - setAsideThisMonth) };
};

// How a bill stands today, for the screens: its next payment, how much is ready, and "12 of 36 paid"
const billStatus = ({ bill, today, paid, reserve }) => {
  const inApp = paymentsInApp(bill);
  const paidInApp = [...paid].filter((m) => isDue(bill, m)).length;
  const paidCount = (bill.paidBefore || 0) + paidInApp;
  const total = inApp === null ? null : (bill.paidBefore || 0) + inApp;
  const due = nextUnpaid(bill, paid);
  if (!due) return { state: 'done', paidCount, total, lastDue: lastDue(bill), reserve };
  const amount = amountFor(bill, due);
  const diff = monthDiff(today, due);
  let state = 'saving';
  if (diff < 0) state = 'overdue';
  else if (diff === 0) state = 'due';
  return {
    state,
    due,
    amount,
    ready: Math.max(0, Math.min(reserve, amount)),
    reserve,
    paidCount,
    total,
    lastDue: lastDue(bill),
    monthly: ceilDiv(amount, bill.everyMonths)
  };
};

module.exports = { amountFor, nthDue, isDue, paymentsInApp, lastDue, nextUnpaid, savingStarts, monthNeed, billStatus };
