const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../lib/money');
const D = require('../lib/months');

test('amounts are read as whole piasters', () => {
  assert.equal(M.parseAmount('15,000'), 1500000);
  assert.equal(M.parseAmount('15000.5'), 1500050);
  assert.equal(M.parseAmount('0.25'), 25);
  assert.equal(M.parseAmount('1.005'), 101); // a third decimal is rounded
  assert.equal(M.parseAmount(' 7 '), 700);
  assert.equal(M.parseAmount(12), 1200);
  assert.equal(M.parseAmount('-5'), null);
  assert.equal(M.parseAmount('12a'), null);
  assert.equal(M.parseAmount(''), null);
  assert.equal(M.parseAmount(null), null);
  assert.equal(M.parseAmount('99999999999999999999'), null); // too big to keep exactly
});

test('rates and percentages', () => {
  assert.equal(M.parseRate('50.2'), 502000);
  assert.equal(M.parseRate('48.1234'), 481234);
  assert.equal(M.parseRate('0'), null);
  assert.equal(M.parseRate('48.12345'), null);
  assert.equal(M.rateText(502000), '50.2');
  assert.equal(M.rateText(480000), '48');
  assert.equal(M.parsePercent('24.19'), 2419);
  assert.equal(M.parsePercent('2'), 200);
  assert.equal(M.parsePercent('100'), 10000);
  assert.equal(M.parsePercent('100.01'), null);
  assert.equal(M.parsePercent('1.234'), null);
  assert.equal(M.percentText(2419), '24.19');
  assert.equal(M.percentText(250), '2.5');
  assert.equal(M.percentText(3000), '30');
});

test('USD to EGP at the rate Ayman got', () => {
  assert.equal(M.usdToEgp(10000, 502000), 502000); // $100 at 50.2 = EGP 5,020
  assert.equal(M.usdToEgp(1, 502000), 50); // 1 cent = 50.2 piasters → 50
  assert.equal(M.usdToEgp(1, 505000), 51); // 50.5 → 51 (half away from zero)
  assert.equal(M.usdToEgp(123456, 481234), 5941122); // $1,234.56 × 48.1234 = 59,411.224704 → EGP 59,411.22
});

test('largest remainder: the parts always add up to the exact piaster', () => {
  assert.deepEqual(M.splitByPercent(100, [3333, 3333, 3334]), [33, 33, 34]);
  assert.deepEqual(M.splitByPercent(1, [5000, 5000]), [1, 0]); // a tie goes to the first
  assert.deepEqual(M.splitByPercent(0, [5000, 5000]), [0, 0]);
  const bps = [3000, 1500, 1500, 1500, 800, 500, 500, 500, 200];
  for (const total of [1, 7, 99, 100, 101, 12345, 99999999, 7654321]) {
    const parts = M.splitByPercent(total, bps);
    assert.equal(parts.reduce((s, x) => s + x, 0), total, `total ${total}`);
    assert.ok(parts.every((x) => x >= 0));
  }
  assert.throws(() => M.splitByPercent(100, [5000, 4000]), /not 100%/);
});

test('the suggested split is rescaled to 100% for the envelopes without an amount (Q9)', () => {
  // Living (30) and Family (8) have amounts: the other seven are rescaled from 62% to 100%
  const scaled = M.rescaleToFull([1500, 1500, 1500, 500, 500, 500, 200]);
  assert.equal(scaled.reduce((s, x) => s + x, 0), 10000);
  assert.deepEqual(scaled, [2419, 2419, 2419, 807, 807, 806, 323]);
});

test('money text', () => {
  assert.equal(M.formatEgp(1500000), 'EGP 15,000');
  assert.equal(M.formatEgp(123456), 'EGP 1,234.56');
  assert.equal(M.formatEgp(-500), '−EGP 5');
  assert.equal(M.formatUsd(123456), '$1,234.56');
  assert.equal(M.ceilDiv(10, 3), 4);
  assert.equal(M.ceilDiv(9, 3), 3);
  assert.equal(M.ceilDiv(0, 3), 0);
});

test('months in Cairo time', () => {
  assert.equal(D.monthAdd('2026-11', 3), '2027-02');
  assert.equal(D.monthAdd('2027-01', -1), '2026-12');
  assert.equal(D.monthDiff('2026-11', '2027-02'), 3);
  assert.equal(D.monthDiff('2027-02', '2026-11'), -3);
  assert.equal(D.maxMonth('2026-11', '2027-02'), '2027-02');
  assert.equal(D.monthLabel('2027-03'), 'March 2027');
  assert.ok(D.isDay('2026-02-28'));
  assert.ok(!D.isDay('2026-02-30'));
  assert.ok(D.isMonth('2026-12'));
  assert.ok(!D.isMonth('2026-13'));
  // 22:30 UTC on 31 Dec is already 1 Jan in Cairo (UTC+2)
  assert.equal(D.cairoDay(new Date('2026-12-31T22:30:00Z')), '2027-01-01');
});
