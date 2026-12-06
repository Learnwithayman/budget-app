// The split of one income (plan 5.4, P3-1 and P3-2):
// 1. bills first: what each bill still has to set aside this month (oldest payment first, as the caller orders them);
// 2. then the fixed-amount envelopes, in Ayman's order, up to what they still miss this month;
// 3. the rest by percentage (largest remainder, so the parts add up to the exact piaster);
// 4. an envelope that "goes out in one go" (P3-1) gets its part and spends it at once: a second, negative line.
// Pure maths: no database. Every line is { bill | envelope, step, piasters } (+ dueMonth for a bill).

const { splitByPercent } = require('./money');

const planSplit = ({ total, bills = [], fixed = [], percent = [] }) => {
  if (!Number.isSafeInteger(total) || total <= 0) throw new Error('The income must be above 0');
  const lines = [];
  const out = [];
  let left = total;

  for (const b of bills) {
    const give = Math.min(left, Math.max(0, b.still || 0));
    if (give > 0) {
      lines.push({ bill: b.id, dueMonth: b.due, step: 'bill', piasters: give });
      left -= give;
    }
  }

  for (const f of fixed) {
    const give = Math.min(left, Math.max(0, f.still || 0));
    if (give > 0) {
      lines.push({ envelope: f.id, step: 'fixed', piasters: give });
      if (f.oneGo) out.push({ envelope: f.id, step: 'one_go', piasters: -give });
      left -= give;
    }
  }

  if (left > 0) {
    if (!percent.length) throw new Error('No percentage envelope to take the rest');
    const parts = splitByPercent(left, percent.map((p) => p.bp));
    percent.forEach((p, i) => {
      if (parts[i] > 0) {
        lines.push({ envelope: p.id, step: 'percent', piasters: parts[i] });
        if (p.oneGo) out.push({ envelope: p.id, step: 'one_go', piasters: -parts[i] });
      }
    });
    left = 0;
  }

  return { lines: [...lines, ...out] };
};

module.exports = { planSplit };
