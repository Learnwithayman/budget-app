// The ledger (plan 5.3): every change of money is one Txn; nothing is edited or deleted, and a mistake gets a
// reversal. Balances are simply what the lines add up to, so unspent money stays by itself (5.5).
// Everything that changes money runs one at a time (lock.js).
const mongoose = require('mongoose');
const Txn = require('../models/Txn');
const Envelope = require('../models/Envelope');
const Bill = require('../models/Bill');
const Project = require('../models/Project');
const Settings = require('../models/Settings');
const IncomingPay = require('../models/IncomingPay');
const { HttpError, need, idOf } = require('./errors');
const B = require('./bills');
const { planSplit } = require('./split');
const { cairoDay, monthOfDay, isDay, monthLabel, monthDiff } = require('./months');
const { parseAmount, parseRate, usdToEgp, formatEgp, formatUsd, rateText, FULL_BP } = require('./money');
const { oneAtATime } = require('./lock');

// 5.3: project payments come from Projects or Shield only
const PROJECT_SOURCES = ['projects', 'shield'];

// The starting set (5.3) with the suggested split (Q9). Living and Fun "go out in one go" (P3-1).
const DEFAULT_ENVELOPES = [
  { key: 'living', name: 'Living', colour: '#4FB3BF', percentBp: 3000, spending: 'one_go' },
  { key: 'shield', name: 'Shield', colour: '#5B8DEF', percentBp: 1500 },
  { key: 'engine', name: 'Engine', colour: '#14B87A', percentBp: 1500 },
  { key: 'projects', name: 'Projects', colour: '#C9A24B', percentBp: 1500 },
  { key: 'family', name: 'Family', colour: '#D98BB5', percentBp: 800 },
  { key: 'health', name: 'Health', colour: '#9B8AE6', percentBp: 500 },
  { key: 'giving', name: 'Giving', colour: '#7FB069', percentBp: 500 },
  { key: 'learning', name: 'Learning', colour: '#E0975B', percentBp: 500 },
  { key: 'fun', name: 'Fun', colour: '#F2D16B', percentBp: 200, spending: 'one_go' }
];

const ensureDefaults = async () => {
  if ((await Envelope.estimatedDocumentCount()) === 0) {
    await Envelope.insertMany(DEFAULT_ENVELOPES.map((e, i) => ({ spending: 'typed', ...e, fill: 'percent', order: i })));
  }
  return Settings.findOneAndUpdate({ key: 'main' }, { $setOnInsert: { setupDone: false } }, { upsert: true, new: true }).lean();
};

// ---------- reading ----------

// { envelopes: Map(id → piasters), bills: Map(id → piasters) }
const balances = async () => {
  const rows = await Txn.aggregate([
    { $unwind: '$lines' },
    { $group: { _id: { e: '$lines.envelope', b: '$lines.bill' }, total: { $sum: '$lines.piasters' } } }
  ]);
  const envelopes = new Map();
  const bills = new Map();
  for (const r of rows) {
    if (r._id.e) envelopes.set(String(r._id.e), (envelopes.get(String(r._id.e)) || 0) + r.total);
    else if (r._id.b) bills.set(String(r._id.b), (bills.get(String(r._id.b)) || 0) + r.total);
  }
  return { envelopes, bills };
};

// One month's lines: what was set aside for each bill payment, and each envelope's total per step
const monthSums = async (month) => {
  const rows = await Txn.aggregate([
    { $match: { month } },
    { $unwind: '$lines' },
    {
      $group: {
        _id: { e: '$lines.envelope', b: '$lines.bill', d: '$lines.dueMonth', s: '$lines.step' },
        total: { $sum: '$lines.piasters' }
      }
    }
  ]);
  const billDue = new Map(); // `${bill}|${dueMonth}` → set aside in this month
  const envStep = new Map(); // `${envelope}|${step}` → total
  const add = (map, key, n) => map.set(key, (map.get(key) || 0) + n);
  for (const r of rows) {
    if (r._id.b && r._id.s === 'bill') add(billDue, `${r._id.b}|${r._id.d}`, r.total);
    if (r._id.e) add(envStep, `${r._id.e}|${r._id.s}`, r.total);
  }
  return { billDue, envStep };
};

// Map(bill id → Set of the due months marked Paid)
const paidSets = async () => {
  const rows = await Txn.find({ type: 'bill_payment', reversedBy: null }, { bill: 1, dueMonth: 1 }).lean();
  const map = new Map();
  for (const r of rows) {
    const k = String(r.bill);
    if (!map.has(k)) map.set(k, new Set());
    map.get(k).add(r.dueMonth);
  }
  return map;
};

// Map(project id → paid in the app)
const projectPayments = async () => {
  const rows = await Txn.aggregate([
    { $match: { project: { $ne: null }, type: { $in: ['project_payment', 'bill_payment'] }, reversedBy: null } },
    { $group: { _id: '$project', total: { $sum: '$amountPiasters' } } }
  ]);
  return new Map(rows.map((r) => [String(r._id), r.total]));
};

const envelopeById = async (id, what = 'envelope') => {
  const env = await Envelope.findById(idOf(id, what)).lean();
  need(env && env.active, `Unknown ${what}.`, 404);
  return env;
};

const envelopeBalance = async (id) => {
  const rows = await Txn.aggregate([
    { $unwind: '$lines' },
    { $match: { 'lines.envelope': new mongoose.Types.ObjectId(String(id)) } },
    { $group: { _id: null, total: { $sum: '$lines.piasters' } } }
  ]);
  return rows.length ? rows[0].total : 0;
};

const billReserve = async (id) => {
  const rows = await Txn.aggregate([
    { $unwind: '$lines' },
    { $match: { 'lines.bill': new mongoose.Types.ObjectId(String(id)) } },
    { $group: { _id: null, total: { $sum: '$lines.piasters' } } }
  ]);
  return rows.length ? rows[0].total : 0;
};

// ---------- input ----------

// The day typed (or today). Never after today.
const dayInput = (value) => {
  const today = cairoDay();
  if (value === undefined || value === null || value === '') return today;
  need(isDay(value), 'The date is not a real date.');
  need(value <= today, 'The date cannot be after today.');
  return value;
};

const amountInput = (value, label = 'The amount') => {
  const n = parseAmount(value);
  need(n !== null, `${label} must be a number, for example 1500 or 1500.50.`);
  need(n > 0, `${label} must be above 0.`);
  return n;
};

const textInput = (value, max = 120) => String(value || '').trim().replace(/\s+/g, ' ').slice(0, max);

// Save once: the same form sent twice (a double tap, a retry) gives back the first save
const createOnce = async (doc) => {
  try {
    return { txn: await Txn.create(doc), already: false };
  } catch (e) {
    if (e && e.code === 11000 && doc.requestId) {
      const txn = await Txn.findOne({ requestId: doc.requestId });
      if (txn) return { txn, already: true };
    }
    throw e;
  }
};

const requestIdOf = (body) => {
  const id = textInput(body.requestId, 80);
  return id || undefined;
};

// ---------- the split of an income (5.4, P3-1, P3-2) ----------

const incomePlan = async ({ month, total }) => {
  const [envelopes, bills, bal, sums, paid] = await Promise.all([
    Envelope.find({ active: true }).sort({ order: 1, _id: 1 }).lean(),
    Bill.find({ active: true }).sort({ order: 1, _id: 1 }).lean(),
    balances(),
    monthSums(month),
    paidSets()
  ]);

  const billNeeds = [];
  for (const bill of bills) {
    const id = String(bill._id);
    const paidSet = paid.get(id) || new Set();
    const due = B.nextUnpaid(bill, paidSet);
    if (!due) continue;
    const n = B.monthNeed({
      bill,
      month,
      paid: paidSet,
      reserve: bal.bills.get(id) || 0,
      setAsideThisMonth: sums.billDue.get(`${id}|${due}`) || 0
    });
    if (n && n.still > 0) billNeeds.push({ id, due: n.due, still: n.still, order: bill.order });
  }
  billNeeds.sort((a, b) => monthDiff(b.due, a.due) || a.order - b.order); // the oldest payment first

  const fixed = envelopes
    .filter((e) => e.fill === 'fixed')
    .map((e) => ({
      id: String(e._id),
      still: Math.max(0, e.fixedPiasters - (sums.envStep.get(`${e._id}|fixed`) || 0)),
      oneGo: e.spending === 'one_go'
    }));
  const percent = envelopes
    .filter((e) => e.fill === 'percent' && e.percentBp > 0)
    .map((e) => ({ id: String(e._id), bp: e.percentBp, oneGo: e.spending === 'one_go' }));

  const percentTotal = percent.reduce((s, p) => s + p.bp, 0);
  need(percentTotal === FULL_BP, 'Your percentage envelopes must total 100% first (Settings → Envelopes).', 409);

  const { lines } = planSplit({ total, bills: billNeeds, fixed, percent });
  return { lines, envelopes, bills };
};

// The typed income → { currency, originalAmount, rateScaled, piasters }
const incomeAmount = (body) => {
  const currency = body.currency === 'USD' ? 'USD' : 'EGP';
  const original = amountInput(body.amount);
  if (currency === 'EGP') return { currency, originalAmount: original, rateScaled: null, piasters: original };
  const rateScaled = parseRate(body.rate);
  need(rateScaled !== null, 'Type the EGP you got for 1 USD, for example 50.2.');
  const piasters = usdToEgp(original, rateScaled);
  need(piasters !== null && piasters > 0, 'That amount is too small at this rate.');
  return { currency, originalAmount: original, rateScaled, piasters };
};

// What each line is called on the screen
const nameLines = async (lines) => {
  const envIds = [...new Set(lines.filter((l) => l.envelope).map((l) => String(l.envelope)))];
  const billIds = [...new Set(lines.filter((l) => l.bill).map((l) => String(l.bill)))];
  const [envs, bills] = await Promise.all([
    Envelope.find({ _id: { $in: envIds } }, { name: 1, colour: 1 }).lean(),
    Bill.find({ _id: { $in: billIds } }, { name: 1 }).lean()
  ]);
  const envName = new Map(envs.map((e) => [String(e._id), e]));
  const billName = new Map(bills.map((b) => [String(b._id), b.name]));
  return lines.map((l) => {
    if (l.envelope) {
      const e = envName.get(String(l.envelope));
      return { ...l, envelope: String(l.envelope), name: e ? e.name : 'Envelope', colour: e ? e.colour : '' };
    }
    return { ...l, bill: String(l.bill), name: billName.get(String(l.bill)) || 'Bill' };
  });
};

const previewIncome = async (body) => {
  const amount = incomeAmount(body);
  const day = dayInput(body.day);
  const { lines } = await incomePlan({ month: monthOfDay(day), total: amount.piasters });
  return { ...amount, day, lines: await nameLines(lines) };
};

// Phase 4: addIncomeNow is the same without taking the lock, for a caller that already holds it (lib/incoming.js)
const addIncomeNow = async (body, source = 'manual') => {
  const amount = incomeAmount(body);
  const day = dayInput(body.day);
  const month = monthOfDay(day);
  const { lines } = await incomePlan({ month, total: amount.piasters });
  const fallback = amount.currency === 'USD' ? `Income ${formatUsd(amount.originalAmount)} at ${rateText(amount.rateScaled)}` : 'Income';
  return createOnce({
    type: 'income',
    day,
    month,
    description: textInput(body.description) || fallback,
    source,
    currency: amount.currency,
    originalAmount: amount.originalAmount,
    rateScaled: amount.rateScaled,
    amountPiasters: amount.piasters,
    lines,
    requestId: requestIdOf(body)
  });
};

const addIncome = (body, source = 'manual') => oneAtATime(() => addIncomeNow(body, source));

// ---------- spending and moving ----------

// Below zero needs "anyway", or money moved in first from another envelope (5.5)
const spend = (body) =>
  oneAtATime(async () => {
    const env = await envelopeById(body.envelope);
    const piasters = amountInput(body.amount);
    const day = dayInput(body.day);
    const requestId = requestIdOf(body);
    if (requestId) {
      const done = await Txn.findOne({ requestId }).lean();
      if (done) return { txn: done, already: true };
    }
    const balance = await envelopeBalance(env._id);
    const short = piasters - Math.max(balance, 0);
    if (short > 0 && !body.anyway && !body.coverFrom) {
      throw new HttpError(409, `${env.name} has ${formatEgp(balance)}, so this would take it below zero.`, { needsCover: true, short, balance });
    }
    let cover = null;
    if (short > 0 && body.coverFrom) {
      const from = await envelopeById(body.coverFrom, 'envelope to move money from');
      need(String(from._id) !== String(env._id), 'Choose another envelope to move money from.');
      const fromBalance = await envelopeBalance(from._id);
      need(fromBalance >= short, `${from.name} has only ${formatEgp(fromBalance)}.`, 409);
      cover = (
        await createOnce({
          type: 'transfer',
          day,
          month: monthOfDay(day),
          description: `Moved to ${env.name} for: ${textInput(body.description) || 'spending'}`,
          amountPiasters: short,
          lines: [
            { envelope: from._id, step: 'move', piasters: -short },
            { envelope: env._id, step: 'move', piasters: short }
          ],
          requestId: requestId ? `${requestId}:cover` : undefined
        })
      ).txn;
    }
    const saved = await createOnce({
      type: 'expense',
      day,
      month: monthOfDay(day),
      description: textInput(body.description) || `Spent from ${env.name}`,
      amountPiasters: piasters,
      lines: [{ envelope: env._id, step: 'spend', piasters: -piasters }],
      requestId
    });
    return { ...saved, cover };
  });

const move = (body) =>
  oneAtATime(async () => {
    const from = await envelopeById(body.from, 'envelope to move from');
    const to = await envelopeById(body.to, 'envelope to move to');
    need(String(from._id) !== String(to._id), 'Choose two different envelopes.');
    const piasters = amountInput(body.amount);
    const day = dayInput(body.day);
    const balance = await envelopeBalance(from._id);
    if (balance - piasters < 0 && !body.anyway) {
      throw new HttpError(409, `${from.name} has ${formatEgp(balance)}, so this would take it below zero.`, { belowZero: true, balance });
    }
    return createOnce({
      type: 'transfer',
      day,
      month: monthOfDay(day),
      description: textInput(body.description) || `${from.name} → ${to.name}`,
      amountPiasters: piasters,
      lines: [
        { envelope: from._id, step: 'move', piasters: -piasters },
        { envelope: to._id, step: 'move', piasters }
      ],
      requestId: requestIdOf(body)
    });
  });

// ---------- bills and projects ----------

// "Paid" on a bill: its next payment. What is set aside pays it; if that is not enough, the rest comes from the
// envelope Ayman chooses.
const payBill = (billId, body) =>
  oneAtATime(async () => {
    const bill = await Bill.findById(idOf(billId, 'bill')).lean();
    need(bill && bill.active, 'Unknown bill.', 404);
    const requestId = requestIdOf(body);
    if (requestId) {
      const done = await Txn.findOne({ requestId }).lean();
      if (done) return { txn: done, already: true };
    }
    const paid = (await paidSets()).get(String(bill._id)) || new Set();
    const due = B.nextUnpaid(bill, paid);
    need(due, 'Every payment of this bill is already marked Paid.', 409);
    if (body.dueMonth) need(body.dueMonth === due, `The next payment to mark Paid is ${monthLabel(due)}.`, 409);
    const piasters = body.amount === undefined || body.amount === '' ? B.amountFor(bill, due) : amountInput(body.amount);
    const day = dayInput(body.day);
    const reserve = await billReserve(bill._id);
    const fromReserve = Math.max(0, Math.min(reserve, piasters));
    const rest = piasters - fromReserve;
    const lines = [];
    if (fromReserve > 0) lines.push({ bill: bill._id, dueMonth: due, step: 'pay', piasters: -fromReserve });
    if (rest > 0) {
      need(body.shortfallFrom, `Only ${formatEgp(fromReserve)} is set aside for it. Choose the envelope that pays the other ${formatEgp(rest)}.`, 409, {
        needsCover: true,
        short: rest
      });
      const env = await envelopeById(body.shortfallFrom, 'envelope to pay the rest from');
      lines.push({ envelope: env._id, step: 'pay', piasters: -rest });
    }
    return createOnce({
      type: 'bill_payment',
      day,
      month: monthOfDay(day),
      description: `${bill.name} (${monthLabel(due)})`,
      amountPiasters: piasters,
      lines,
      bill: bill._id,
      dueMonth: due,
      project: bill.project || null,
      requestId
    });
  });

const payProject = (projectId, body) =>
  oneAtATime(async () => {
    const project = await Project.findById(idOf(projectId, 'project')).lean();
    need(project && project.active, 'Unknown project.', 404);
    const env = await envelopeById(body.from, 'envelope to pay from');
    need(PROJECT_SOURCES.includes(env.key), 'Project payments come from Projects or Shield only.');
    const piasters = amountInput(body.amount);
    const day = dayInput(body.day);
    const balance = await envelopeBalance(env._id);
    if (balance - piasters < 0 && !body.anyway) {
      throw new HttpError(409, `${env.name} has ${formatEgp(balance)}, so this would take it below zero.`, { belowZero: true, balance });
    }
    return createOnce({
      type: 'project_payment',
      day,
      month: monthOfDay(day),
      description: textInput(body.description) || project.name,
      amountPiasters: piasters,
      lines: [{ envelope: env._id, step: 'project', piasters: -piasters }],
      project: project._id,
      requestId: requestIdOf(body)
    });
  });

// ---------- the starting point (new in plan 3k) ----------

// What is already in each envelope, and already set aside for each bill's next payment
const setStarting = (body) =>
  oneAtATime(async () => {
    const existing = await Txn.findOne({ type: 'opening', reversedBy: null }).lean();
    need(!existing, 'The starting point is already saved. To type it again, undo it in History first.', 409);
    const lines = [];
    const envelopes = body.envelopes || {};
    const bills = body.bills || {};
    for (const [id, text] of Object.entries(envelopes)) {
      if (text === '' || text === null || text === undefined) continue;
      const env = await envelopeById(id);
      const n = parseAmount(text);
      need(n !== null, `${env.name}: the amount must be a number.`);
      if (n > 0) lines.push({ envelope: env._id, step: 'start', piasters: n });
    }
    for (const [id, text] of Object.entries(bills)) {
      if (text === '' || text === null || text === undefined) continue;
      const bill = await Bill.findById(idOf(id, 'bill')).lean();
      need(bill && bill.active, 'Unknown bill.', 404);
      const n = parseAmount(text);
      need(n !== null, `${bill.name}: the amount must be a number.`);
      if (n > 0) lines.push({ bill: bill._id, step: 'start', piasters: n });
    }
    if (!lines.length) return { txn: null, already: false };
    const day = cairoDay();
    return createOnce({
      type: 'opening',
      day,
      month: monthOfDay(day),
      description: 'Starting point',
      source: 'setup',
      amountPiasters: lines.reduce((s, l) => s + l.piasters, 0),
      lines,
      requestId: requestIdOf(body)
    });
  });

// ---------- undo (a reversal, 5.3) ----------

const reverse = (txnId, body) =>
  oneAtATime(async () => {
    const original = await Txn.findById(idOf(txnId, 'entry')).lean();
    need(original, 'Unknown entry.', 404);
    need(original.type !== 'reversal', 'An undo cannot be undone. Add the entry again instead.', 409);
    need(!original.reversedBy, 'This was already undone.', 409);
    const reversalId = new mongoose.Types.ObjectId();
    const reason = textInput(body && body.reason, 200);
    const marked = await Txn.findOneAndUpdate(
      { _id: original._id, reversedBy: null },
      { $set: { reversedBy: reversalId, reversedAt: new Date(), reason } },
      { new: true }
    );
    need(marked, 'This was already undone.', 409);
    try {
      const txn = await Txn.create({
        _id: reversalId,
        type: 'reversal',
        // the month of what it undoes, so that month's fills and set-asides are as if it never happened
        day: original.day,
        month: original.month,
        description: `Undo: ${original.description}`.slice(0, 120),
        source: original.source,
        currency: original.currency,
        originalAmount: original.originalAmount,
        rateScaled: original.rateScaled,
        amountPiasters: original.amountPiasters,
        lines: original.lines.map((l) => ({ ...l, piasters: -l.piasters })),
        bill: original.bill,
        dueMonth: original.dueMonth,
        project: original.project,
        reverses: original._id,
        reason
      });
      // Phase 4: an owner's pay or bonus from the LMS goes back to waiting on Home, so it can be saved again
      if (original.type === 'income' && original.source === 'lms') {
        await IncomingPay.updateOne({ txn: original._id, status: 'split' }, { $set: { status: 'waiting', txn: null, doneAt: null }, $inc: { round: 1 } })
          .catch((err) => console.error('Could not bring the LMS pay back to waiting:', err.message)); // the undo itself is done
      }
      return { txn, already: false };
    } catch (e) {
      await Txn.updateOne({ _id: original._id, reversedBy: reversalId }, { $set: { reversedBy: null, reversedAt: null, reason: '' } });
      throw e;
    }
  });

module.exports = {
  PROJECT_SOURCES,
  DEFAULT_ENVELOPES,
  ensureDefaults,
  balances,
  monthSums,
  paidSets,
  projectPayments,
  envelopeBalance,
  billReserve,
  nameLines,
  dayInput,
  amountInput,
  textInput,
  incomePlan,
  previewIncome,
  addIncome,
  addIncomeNow,
  spend,
  move,
  payBill,
  payProject,
  setStarting,
  reverse
};
