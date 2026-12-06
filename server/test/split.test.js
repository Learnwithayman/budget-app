const test = require('node:test');
const assert = require('node:assert/strict');
const { planSplit } = require('../lib/split');

const sum = (lines, filter = () => true) => lines.filter(filter).reduce((s, l) => s + l.piasters, 0);

test('bills first, then fixed amounts, then the rest by percentage (5.4)', () => {
  const { lines } = planSplit({
    total: 5000000, // EGP 50,000
    bills: [{ id: 'flat', due: '2027-03', still: 1000000 }],
    fixed: [{ id: 'living', still: 1500000 }, { id: 'family', still: 500000 }],
    percent: [{ id: 'shield', bp: 5000 }, { id: 'projects', bp: 5000 }]
  });
  assert.deepEqual(lines, [
    { bill: 'flat', dueMonth: '2027-03', step: 'bill', piasters: 1000000 },
    { envelope: 'living', step: 'fixed', piasters: 1500000 },
    { envelope: 'family', step: 'fixed', piasters: 500000 },
    { envelope: 'shield', step: 'percent', piasters: 1000000 },
    { envelope: 'projects', step: 'percent', piasters: 1000000 }
  ]);
  assert.equal(sum(lines), 5000000);
});

test('a small income covers the bills first and the fixed amounts in order; the next income finishes them', () => {
  const { lines } = planSplit({
    total: 1200000,
    bills: [{ id: 'flat', due: '2027-03', still: 1000000 }],
    fixed: [{ id: 'living', still: 1500000 }],
    percent: [{ id: 'shield', bp: 10000 }]
  });
  assert.deepEqual(lines, [
    { bill: 'flat', dueMonth: '2027-03', step: 'bill', piasters: 1000000 },
    { envelope: 'living', step: 'fixed', piasters: 200000 }
  ]);
  const small = planSplit({ total: 400000, bills: [{ id: 'flat', due: '2027-03', still: 1000000 }], fixed: [], percent: [{ id: 'shield', bp: 10000 }] });
  assert.deepEqual(small.lines, [{ bill: 'flat', dueMonth: '2027-03', step: 'bill', piasters: 400000 }]);
});

test('"goes out in one go" (P3-1): the part is given and spent at once', () => {
  const { lines } = planSplit({
    total: 2000000,
    fixed: [{ id: 'living', still: 1500000, oneGo: true }],
    percent: [{ id: 'shield', bp: 9800 }, { id: 'fun', bp: 200, oneGo: true }]
  });
  assert.deepEqual(lines, [
    { envelope: 'living', step: 'fixed', piasters: 1500000 },
    { envelope: 'shield', step: 'percent', piasters: 490000 },
    { envelope: 'fun', step: 'percent', piasters: 10000 },
    { envelope: 'living', step: 'one_go', piasters: -1500000 },
    { envelope: 'fun', step: 'one_go', piasters: -10000 }
  ]);
  assert.equal(sum(lines, (l) => l.step !== 'one_go'), 2000000);
});

test('the rest always adds up to the exact piaster, and bad input is refused', () => {
  const percent = [3000, 1500, 1500, 1500, 800, 500, 500, 500, 200].map((bp, i) => ({ id: `e${i}`, bp }));
  for (const total of [1, 3, 101, 1234567, 99999999]) {
    const { lines } = planSplit({ total, percent });
    assert.equal(sum(lines), total);
  }
  assert.throws(() => planSplit({ total: 0, percent }), /above 0/);
  assert.throws(() => planSplit({ total: 100, percent: [] }), /No percentage envelope/);
  assert.throws(() => planSplit({ total: 100, percent: [{ id: 'a', bp: 9000 }] }), /not 100%/);
});
