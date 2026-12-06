const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../lib/bills');

// An installment of EGP 30,000 every 3 months, first payment in the app in March 2027, 4 payments left,
// 12 paid before the app, added in January 2027
const quarterly = () => ({
  everyMonths: 3,
  firstDueMonth: '2027-03',
  count: 4,
  endMonth: null,
  amounts: [{ fromMonth: '2027-03', piasters: 3000000 }],
  paidBefore: 12,
  trackFrom: '2027-01'
});

test('payment months, the end and the amount history (5.4b)', () => {
  const bill = quarterly();
  assert.equal(B.nthDue(bill, 0), '2027-03');
  assert.equal(B.nthDue(bill, 3), '2027-12');
  assert.equal(B.nthDue(bill, 4), null);
  assert.ok(B.isDue(bill, '2027-06'));
  assert.ok(!B.isDue(bill, '2027-05'));
  assert.ok(!B.isDue(bill, '2028-03'));
  assert.equal(B.lastDue(bill), '2027-12');
  assert.equal(B.paymentsInApp(bill), 4);

  // "from September the installment is 36,000": old months keep the old amount
  bill.amounts.push({ fromMonth: '2027-09', piasters: 3600000 });
  assert.equal(B.amountFor(bill, '2027-06'), 3000000);
  assert.equal(B.amountFor(bill, '2027-09'), 3600000);
  assert.equal(B.amountFor(bill, '2027-12'), 3600000);

  // an end month instead of a number of payments
  const monthly = { everyMonths: 1, firstDueMonth: '2027-01', count: null, endMonth: '2027-06', amounts: [{ fromMonth: '2027-01', piasters: 100 }], trackFrom: '2027-01' };
  assert.equal(B.paymentsInApp(monthly), 6);
  assert.equal(B.lastDue(monthly), '2027-06');
  const forever = { ...monthly, endMonth: null };
  assert.equal(B.paymentsInApp(forever), null);
  assert.equal(B.lastDue(forever), null);
});

test('a bit every month (P3-2): a third each month, ready in its month', () => {
  const bill = quarterly();
  const paid = new Set();
  // January: nothing set aside yet, 3 months left → 10,000
  let n = B.monthNeed({ bill, month: '2027-01', paid, reserve: 0 });
  assert.deepEqual({ due: n.due, still: n.still, monthsLeft: n.monthsLeft }, { due: '2027-03', still: 1000000, monthsLeft: 3 });
  // a second income in January finds the month's share already set aside
  n = B.monthNeed({ bill, month: '2027-01', paid, reserve: 1000000, setAsideThisMonth: 1000000 });
  assert.equal(n.still, 0);
  // only 4,000 of January's share was found: the next January income gives the other 6,000
  n = B.monthNeed({ bill, month: '2027-01', paid, reserve: 400000, setAsideThisMonth: 400000 });
  assert.equal(n.still, 600000);
  // February with 10,000 ready: 20,000 over 2 months → 10,000
  n = B.monthNeed({ bill, month: '2027-02', paid, reserve: 1000000 });
  assert.equal(n.still, 1000000);
  // March (its month) with 20,000 ready → the last 10,000
  n = B.monthNeed({ bill, month: '2027-03', paid, reserve: 2000000 });
  assert.equal(n.still, 1000000);
  // after March is paid, March saves nothing for June: April, May and June do
  paid.add('2027-03');
  n = B.monthNeed({ bill, month: '2027-03', paid, reserve: 0 });
  assert.deepEqual({ due: n.due, still: n.still }, { due: '2027-06', still: 0 });
  n = B.monthNeed({ bill, month: '2027-04', paid, reserve: 0 });
  assert.equal(n.still, 1000000);
});

test('the starting point and an uneven amount', () => {
  const bill = quarterly();
  // added in February with 5,000 already set aside: 25,000 over February and March → 12,500 each
  bill.trackFrom = '2027-02';
  let n = B.monthNeed({ bill, month: '2027-02', paid: new Set(), reserve: 500000 });
  assert.equal(n.still, 1250000);
  // 10,000.01 over 3 months: the share is rounded up, so the last month needs a little less
  bill.trackFrom = '2027-01';
  bill.amounts = [{ fromMonth: '2027-03', piasters: 1000001 }];
  n = B.monthNeed({ bill, month: '2027-01', paid: new Set(), reserve: 0 });
  assert.equal(n.still, 333334);
  n = B.monthNeed({ bill, month: '2027-03', paid: new Set(), reserve: 666668 });
  assert.equal(n.still, 333333);
});

test('an overdue payment asks for everything still missing at once; nothing when it is all set aside', () => {
  const bill = quarterly();
  let n = B.monthNeed({ bill, month: '2027-04', paid: new Set(), reserve: 1000000 });
  assert.deepEqual({ due: n.due, still: n.still, monthsLeft: n.monthsLeft }, { due: '2027-03', still: 2000000, monthsLeft: 1 });
  n = B.monthNeed({ bill, month: '2027-02', paid: new Set(), reserve: 3500000 });
  assert.equal(n.still, 0);
  // every payment paid: the bill has ended
  assert.equal(B.monthNeed({ bill, month: '2028-01', paid: new Set(['2027-03', '2027-06', '2027-09', '2027-12']), reserve: 0 }), null);
});

test('a monthly bill sets aside all of it in its month (as before P3-2)', () => {
  const bill = { everyMonths: 1, firstDueMonth: '2027-01', count: null, endMonth: null, amounts: [{ fromMonth: '2027-01', piasters: 800000 }], trackFrom: '2027-01' };
  const n = B.monthNeed({ bill, month: '2027-01', paid: new Set(), reserve: 0 });
  assert.deepEqual({ due: n.due, still: n.still }, { due: '2027-01', still: 800000 });
  const next = B.monthNeed({ bill, month: '2027-01', paid: new Set(['2027-01']), reserve: 0 });
  assert.deepEqual({ due: next.due, still: next.still }, { due: '2027-02', still: 0 });
});

test('a yearly bill saves a twelfth each month', () => {
  const bill = { everyMonths: 12, firstDueMonth: '2027-11', count: null, endMonth: null, amounts: [{ fromMonth: '2027-11', piasters: 1200000 }], trackFrom: '2026-12' };
  const n = B.monthNeed({ bill, month: '2026-12', paid: new Set(), reserve: 0 });
  assert.deepEqual({ still: n.still, monthsLeft: n.monthsLeft }, { still: 100000, monthsLeft: 12 });
});

test('how a bill stands: "12 of 36 paid", ready, due, overdue, done', () => {
  const bill = quarterly();
  let s = B.billStatus({ bill, today: '2027-02', paid: new Set(), reserve: 2000000 });
  assert.deepEqual(
    { state: s.state, due: s.due, ready: s.ready, paidCount: s.paidCount, total: s.total, lastDue: s.lastDue, monthly: s.monthly },
    { state: 'saving', due: '2027-03', ready: 2000000, paidCount: 12, total: 16, lastDue: '2027-12', monthly: 1000000 }
  );
  s = B.billStatus({ bill, today: '2027-03', paid: new Set(), reserve: 3500000 });
  assert.deepEqual({ state: s.state, ready: s.ready }, { state: 'due', ready: 3000000 });
  s = B.billStatus({ bill, today: '2027-04', paid: new Set(), reserve: 0 });
  assert.equal(s.state, 'overdue');
  s = B.billStatus({ bill, today: '2027-04', paid: new Set(['2027-03']), reserve: 0 });
  assert.deepEqual({ state: s.state, due: s.due, paidCount: s.paidCount }, { state: 'saving', due: '2027-06', paidCount: 13 });
  s = B.billStatus({ bill, today: '2028-01', paid: new Set(['2027-03', '2027-06', '2027-09', '2027-12']), reserve: 0 });
  assert.deepEqual({ state: s.state, paidCount: s.paidCount, total: s.total }, { state: 'done', paidCount: 16, total: 16 });
});
