// Phase 4 (6 Dec 2026): owner's pay and bonuses from the LMS, waiting on Home (plan 3m). Ayman types the rate he got
// when he changed the dollars, sees the split, and saves: it becomes a normal income (source "lms"). "Ignore" needs a
// reason. Undoing its income brings it back to waiting (lib/ledger.js reverse), so it can be saved again.
const IncomingPay = require('../models/IncomingPay');
const { need, idOf } = require('./errors');
const { monthLabel } = require('./months');
const { oneAtATime } = require('./lock');
const L = require('./ledger');

const KIND_LABEL = { owner_pay: "Owner's pay", bonus: 'Bonus' };
const labelOf = (p) => `${KIND_LABEL[p.kind] || 'Pay'}, ${monthLabel(p.month)}`;

const out = (p) => ({ id: String(p._id), kind: p.kind, label: labelOf(p), cents: p.cents, day: p.day, month: p.month, receivedAt: p.createdAt });

const listWaiting = async () => (await IncomingPay.find({ status: 'waiting' }).sort({ day: 1, createdAt: 1 }).lean()).map(out);

const waitingBy = async (id) => {
  const p = await IncomingPay.findById(idOf(id, 'pay')).lean();
  need(p, 'Unknown pay.', 404);
  need(p.status === 'waiting', p.status === 'split' ? 'This pay is already saved as income.' : 'This pay was ignored.', 409);
  return p;
};

// The income it becomes: the dollars as they came, the rate Ayman got, the day he changed them
const incomeBody = (p, body) => ({
  currency: 'USD',
  amount: (p.cents / 100).toFixed(2),
  rate: body && body.rate,
  day: body && body.day,
  description: labelOf(p)
});

const previewIncoming = async (id, body) => L.previewIncome(incomeBody(await waitingBy(id), body));

// Saved once per round: its request id comes from the LMS id
const splitIncoming = (id, body) =>
  oneAtATime(async () => {
    const p = await waitingBy(id);
    const result = await L.addIncomeNow({ ...incomeBody(p, body), requestId: `lms:${p.lmsId}:${p.round}` }, 'lms');
    await IncomingPay.updateOne({ _id: p._id, status: 'waiting' }, { $set: { status: 'split', txn: result.txn._id, doneAt: new Date() } });
    return result;
  });

const ignoreIncoming = (id, body) =>
  oneAtATime(async () => {
    const p = await waitingBy(id);
    const reason = L.textInput(body && body.reason, 200);
    need(reason.length >= 3, 'Type why you ignore it, for example "Recorded by mistake in the LMS".');
    await IncomingPay.updateOne({ _id: p._id, status: 'waiting' }, { $set: { status: 'ignored', ignoredReason: reason, doneAt: new Date() } });
    return { ignored: labelOf(p) };
  });

module.exports = { labelOf, listWaiting, previewIncoming, splitIncoming, ignoreIncoming };
