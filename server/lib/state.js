// What the screens show: balances, this month, bills, projects (Home and Settings), and the history.
const mongoose = require('mongoose');
const Txn = require('../models/Txn');
const Envelope = require('../models/Envelope');
const Bill = require('../models/Bill');
const Project = require('../models/Project');
const B = require('./bills');
const { cairoDay, cairoMonth, isMonth } = require('./months');
const { rateText, FULL_BP } = require('./money');
const { PROJECT_SOURCES, ensureDefaults, balances, monthSums, paidSets, projectPayments, nameLines } = require('./ledger');
const { listWaiting } = require('./incoming');

const getState = async () => {
  const settings = await ensureDefaults();
  const today = cairoDay();
  const month = today.slice(0, 7);
  const [envelopes, bills, projects, bal, sums, paid, projectPaid, opening, lastUsd, incoming] = await Promise.all([
    Envelope.find({ active: true }).sort({ order: 1, _id: 1 }).lean(),
    Bill.find({}).sort({ active: -1, order: 1, _id: 1 }).lean(),
    Project.find({}).sort({ active: -1, order: 1, _id: 1 }).lean(),
    balances(),
    monthSums(month),
    paidSets(),
    projectPayments(),
    Txn.findOne({ type: 'opening', reversedBy: null }, { _id: 1, day: 1 }).lean(),
    Txn.findOne({ type: 'income', currency: 'USD', reversedBy: null }).sort({ day: -1, createdAt: -1 }).lean(),
    listWaiting() // Phase 4: owner's pay and bonuses from the LMS waiting for the rate
  ]);

  const envOut = envelopes.map((e) => {
    const id = String(e._id);
    const step = (s) => sums.envStep.get(`${id}|${s}`) || 0;
    return {
      id,
      key: e.key,
      name: e.name,
      colour: e.colour,
      fill: e.fill,
      fixedPiasters: e.fixedPiasters,
      percentBp: e.percentBp,
      spending: e.spending,
      projectSource: PROJECT_SOURCES.includes(e.key),
      balance: bal.envelopes.get(id) || 0,
      thisMonth: { in: step('fixed') + step('percent'), out: -(step('one_go') + step('spend') + step('project') + step('pay')) }
    };
  });

  const billOut = bills.map((b) => {
    const id = String(b._id);
    const reserve = bal.bills.get(id) || 0;
    return {
      id,
      name: b.name,
      active: b.active,
      everyMonths: b.everyMonths,
      firstDueMonth: b.firstDueMonth,
      count: b.count,
      endMonth: b.endMonth,
      amounts: b.amounts,
      paidBefore: b.paidBefore,
      project: b.project ? String(b.project) : null,
      hasPayments: (paid.get(id) || new Set()).size > 0,
      status: B.billStatus({ bill: b, today: month, paid: paid.get(id) || new Set(), reserve })
    };
  });

  const projectOut = projects.map((p) => {
    const id = String(p._id);
    return { id, name: p.name, active: p.active, targetPiasters: p.targetPiasters, paidBefore: p.paidBefore, paid: p.paidBefore + (projectPaid.get(id) || 0) };
  });

  const envelopesTotal = envOut.reduce((s, e) => s + e.balance, 0);
  const billsTotal = [...bal.bills.values()].reduce((s, n) => s + n, 0);
  const percentTotal = envOut.filter((e) => e.fill === 'percent').reduce((s, e) => s + e.percentBp, 0);

  return {
    today,
    month,
    setupDone: !!settings.setupDone,
    startingSaved: !!opening,
    total: envelopesTotal + billsTotal,
    envelopesTotal,
    billsTotal,
    percentOk: percentTotal === FULL_BP,
    percentTotal,
    envelopes: envOut,
    bills: billOut,
    projects: projectOut,
    lastRate: lastUsd ? rateText(lastUsd.rateScaled) : '',
    incoming
  };
};

// One month of the history (newest first), each entry with its lines named ("where did it go")
const listTxns = async (query = {}) => {
  const month = isMonth(query.month) ? query.month : cairoMonth();
  const filter = { month };
  if (query.envelope && mongoose.isValidObjectId(query.envelope)) filter['lines.envelope'] = new mongoose.Types.ObjectId(String(query.envelope));
  if (query.type && Txn.TYPES.includes(query.type)) filter.type = query.type;
  const txns = await Txn.find(filter).sort({ day: -1, createdAt: -1 }).limit(1000).lean();
  const named = await nameLines(txns.flatMap((t) => t.lines.map((l) => ({ ...l, txn: String(t._id) }))));
  const linesOf = new Map();
  for (const l of named) {
    if (!linesOf.has(l.txn)) linesOf.set(l.txn, []);
    const { txn, ...line } = l;
    linesOf.get(txn).push(line);
  }
  const reversedTypes = new Map();
  const reversedIds = txns.filter((t) => t.reverses).map((t) => t.reverses);
  if (reversedIds.length) {
    for (const o of await Txn.find({ _id: { $in: reversedIds } }, { type: 1 }).lean()) reversedTypes.set(String(o._id), o.type);
  }
  return {
    month,
    txns: txns.map((t) => ({
      id: String(t._id),
      type: t.type,
      undoes: t.reverses ? reversedTypes.get(String(t.reverses)) || '' : '',
      day: t.day,
      description: t.description,
      source: t.source,
      currency: t.currency,
      originalAmount: t.originalAmount,
      rate: t.rateScaled ? rateText(t.rateScaled) : '',
      amountPiasters: t.amountPiasters,
      dueMonth: t.dueMonth,
      undone: !!t.reversedBy,
      undoneAt: t.reversedAt,
      reason: t.reason,
      createdAt: t.createdAt,
      lines: linesOf.get(String(t._id)) || []
    }))
  };
};

module.exports = { getState, listTxns };
