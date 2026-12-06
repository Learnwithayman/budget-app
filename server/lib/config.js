// Ayman's set-up: envelopes (amounts or percentages, P3-1 spending), bills and installments (5.4b), projects,
// and "setup done". Used by the first-time setup and by Settings.
const Txn = require('../models/Txn');
const Envelope = require('../models/Envelope');
const Bill = require('../models/Bill');
const Project = require('../models/Project');
const Settings = require('../models/Settings');
const { need, idOf } = require('./errors');
const B = require('./bills');
const { cairoDay, cairoMonth, isMonth, monthDiff, monthLabel, monthOfDay } = require('./months');
const { parseAmount, parsePercent, percentText, formatEgp, FULL_BP } = require('./money');
const { oneAtATime } = require('./lock');
const { PROJECT_SOURCES, balances, billReserve, paidSets, textInput, amountInput } = require('./ledger');

const EXTRA_COLOURS = ['#6FA8DC', '#C27BA0', '#93C47D', '#F6B26B', '#8E7CC3', '#76A5AF', '#E06666', '#FFD966'];

const newKey = async (name) => {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'envelope';
  let key = base;
  for (let i = 2; await Envelope.exists({ key }); i += 1) key = `${base}-${i}`;
  return key;
};

// ---------- envelopes ----------

// The whole list, in Ayman's order. Percentages must total 100%. An envelope left out is removed, only when it is
// empty, and never Shield or Projects (project payments come from them, 5.3).
const saveEnvelopes = (body) =>
  oneAtATime(async () => {
    const list = Array.isArray(body.envelopes) ? body.envelopes : null;
    need(list && list.length > 0, 'Send the envelopes.');
    need(list.length <= 30, 'Too many envelopes (30 at most).');
    const existing = await Envelope.find({}).lean();
    const byId = new Map(existing.map((e) => [String(e._id), e]));
    const names = new Set();
    let percentTotal = 0;
    let percentCount = 0;
    const rows = list.map((item, i) => {
      const name = textInput(item.name, 40);
      need(name, `Envelope ${i + 1} needs a name.`);
      need(!names.has(name.toLowerCase()), `Two envelopes are called ${name}.`);
      names.add(name.toLowerCase());
      const fill = item.fill === 'fixed' ? 'fixed' : 'percent';
      let fixedPiasters = 0;
      let percentBp = 0;
      if (fill === 'fixed') {
        const n = parseAmount(item.fixed);
        need(n !== null && n > 0, `${name}: type the amount a month (above 0).`);
        fixedPiasters = n;
      } else {
        const bp = parsePercent(item.percent);
        need(bp !== null, `${name}: type a percentage from 0 to 100 (2 decimals at most).`);
        percentBp = bp;
        percentTotal += bp;
        percentCount += 1;
      }
      const id = item.id ? String(item.id) : null;
      if (id) need(byId.has(id) && byId.get(id).active, `Unknown envelope: ${name}.`, 404);
      const colour = /^#[0-9a-fA-F]{6}$/.test(item.colour || '') ? item.colour : null;
      return { id, name, fill, fixedPiasters, percentBp, spending: item.spending === 'one_go' ? 'one_go' : 'typed', colour, order: i };
    });
    need(percentCount > 0, 'At least one envelope must take a percentage: it takes what is left after the bills and the fixed amounts.');
    need(percentTotal === FULL_BP, `The percentages total ${percentText(percentTotal)}%. They must total 100%.`);

    const kept = new Set(rows.filter((r) => r.id).map((r) => r.id));
    const removed = existing.filter((e) => e.active && !kept.has(String(e._id)));
    if (removed.length) {
      const bal = await balances();
      for (const e of removed) {
        need(!PROJECT_SOURCES.includes(e.key), `${e.name} cannot be removed: project payments come from it. You can rename it.`, 409);
        const b = bal.envelopes.get(String(e._id)) || 0;
        need(b === 0, `${e.name} still has ${formatEgp(b)}. Move it to another envelope first.`, 409);
      }
    }

    let colourIndex = existing.length;
    for (const r of rows) {
      const set = { name: r.name, fill: r.fill, fixedPiasters: r.fixedPiasters, percentBp: r.percentBp, spending: r.spending, order: r.order };
      if (r.colour) set.colour = r.colour;
      if (r.id) {
        await Envelope.updateOne({ _id: r.id }, { $set: set });
      } else {
        const colour = r.colour || EXTRA_COLOURS[colourIndex % EXTRA_COLOURS.length];
        colourIndex += 1;
        await Envelope.create({ ...set, colour, key: await newKey(r.name), active: true });
      }
    }
    for (const e of removed) await Envelope.updateOne({ _id: e._id }, { $set: { active: false } });
    return { removed: removed.map((e) => e.name) };
  });

// ---------- projects ----------

const projectBy = async (id) => {
  const p = await Project.findById(idOf(id, 'project')).lean();
  need(p, 'Unknown project.', 404);
  return p;
};

const projectInput = (body) => {
  const name = textInput(body.name, 60);
  need(name, 'The project needs a name.');
  const target = body.target === undefined || body.target === '' || body.target === null ? 0 : parseAmount(body.target);
  need(target !== null, 'The target must be a number (or empty).');
  const paidBefore = body.paidBefore === undefined || body.paidBefore === '' || body.paidBefore === null ? 0 : parseAmount(body.paidBefore);
  need(paidBefore !== null, 'Already paid must be a number (or empty).');
  return { name, targetPiasters: target, paidBefore };
};

const createProject = (body) =>
  oneAtATime(async () => {
    const order = await Project.countDocuments();
    return Project.create({ ...projectInput(body), order, active: true });
  });

const updateProject = (id, body) =>
  oneAtATime(async () => {
    const p = await projectBy(id);
    const set = projectInput(body);
    if (body.active !== undefined) set.active = !!body.active;
    await Project.updateOne({ _id: p._id }, { $set: set });
    return Project.findById(p._id).lean();
  });

// ---------- bills and installments ----------

const billBy = async (id) => {
  const b = await Bill.findById(idOf(id, 'bill')).lean();
  need(b, 'Unknown bill.', 404);
  return b;
};

const scheduleInput = (body) => {
  const everyMonths = Number(body.everyMonths);
  need(Number.isInteger(everyMonths) && everyMonths >= 1 && everyMonths <= 24, 'How often: every 1 to 24 months.');
  need(isMonth(body.firstDueMonth), 'Choose the month of the next payment.');
  const ends = ['count', 'month', 'never'].includes(body.ends) ? body.ends : 'never';
  let count = null;
  let endMonth = null;
  if (ends === 'count') {
    count = Number(body.count);
    need(Number.isInteger(count) && count >= 1 && count <= 600, 'Payments left: a whole number from 1 to 600.');
  } else if (ends === 'month') {
    need(isMonth(body.endMonth), 'Choose the month of the last payment.');
    need(monthDiff(body.firstDueMonth, body.endMonth) >= 0, 'The last payment cannot be before the next one.');
    endMonth = body.endMonth;
  }
  const paidBefore = body.paidBefore === undefined || body.paidBefore === '' || body.paidBefore === null ? 0 : Number(body.paidBefore);
  need(Number.isInteger(paidBefore) && paidBefore >= 0 && paidBefore <= 1000, 'Already paid: a whole number of payments (0 or more).');
  return { everyMonths, firstDueMonth: body.firstDueMonth, count, endMonth, paidBefore };
};

const projectLink = async (value) => {
  if (!value) return null;
  const p = await projectBy(value);
  need(p.active, 'That project is finished.', 409);
  return p._id;
};

const createBill = (body) =>
  oneAtATime(async () => {
    const name = textInput(body.name, 60);
    need(name, 'The bill needs a name.');
    const schedule = scheduleInput(body);
    const piasters = amountInput(body.amount, 'The amount');
    const order = await Bill.countDocuments();
    return Bill.create({
      name,
      ...schedule,
      amounts: [{ fromMonth: schedule.firstDueMonth, piasters }],
      trackFrom: cairoMonth(),
      project: await projectLink(body.project),
      order,
      active: true
    });
  });

// Name, end, "already paid" and the project link can always change. The schedule (how often, next payment) only
// until a payment was marked Paid in the app; after that, stop it and add a new one.
const updateBill = (id, body) =>
  oneAtATime(async () => {
    const bill = await billBy(id);
    need(bill.active, 'This bill is stopped.', 409);
    const name = textInput(body.name, 60);
    need(name, 'The bill needs a name.');
    const schedule = scheduleInput(body);
    const paid = (await paidSets()).get(String(bill._id)) || new Set();
    if (paid.size) {
      need(
        schedule.everyMonths === bill.everyMonths && schedule.firstDueMonth === bill.firstDueMonth,
        'Payments of this bill are already marked Paid, so how often and the next payment cannot change. Stop it and add a new one.',
        409
      );
      if (schedule.count !== null) need(schedule.count >= paid.size, `${paid.size} payment(s) are already marked Paid in the app.`, 409);
    }
    const set = { name, ...schedule, project: await projectLink(body.project) };
    // the first amount follows a changed first payment month (before any payment)
    if (!paid.size && bill.amounts.length === 1) set.amounts = [{ fromMonth: schedule.firstDueMonth, piasters: bill.amounts[0].piasters }];
    await Bill.updateOne({ _id: bill._id }, { $set: set });
    return Bill.findById(bill._id).lean();
  });

// "From March 2027 the installment is 12,000": old months keep the old amount (5.4b)
const setBillAmount = (id, body) =>
  oneAtATime(async () => {
    const bill = await billBy(id);
    need(bill.active, 'This bill is stopped.', 409);
    need(isMonth(body.fromMonth), 'Choose the month the new amount starts.');
    const piasters = amountInput(body.amount, 'The new amount');
    const paid = (await paidSets()).get(String(bill._id)) || new Set();
    const next = B.nextUnpaid(bill, paid);
    if (next) need(monthDiff(next, body.fromMonth) >= 0, `The new amount can start from the next payment (${monthLabel(next)}) or later.`, 409);
    const amounts = bill.amounts.filter((a) => a.fromMonth !== body.fromMonth);
    amounts.push({ fromMonth: body.fromMonth, piasters });
    amounts.sort((a, b) => monthDiff(b.fromMonth, a.fromMonth));
    await Bill.updateOne({ _id: bill._id }, { $set: { amounts } });
    return Bill.findById(bill._id).lean();
  });

// Stop a bill by hand. What is set aside for it goes to the envelope Ayman chooses first.
const stopBill = (id, body) =>
  oneAtATime(async () => {
    const bill = await billBy(id);
    need(bill.active, 'This bill is already stopped.', 409);
    const reserve = await billReserve(bill._id);
    if (reserve !== 0) {
      need(body.moveTo, `${formatEgp(reserve)} is set aside for it. Choose the envelope it goes to.`, 409, { needsMoveTo: true, reserve });
      const env = await Envelope.findById(idOf(body.moveTo, 'envelope')).lean();
      need(env && env.active, 'Unknown envelope.', 404);
      const day = cairoDay();
      await Txn.create({
        type: 'transfer',
        day,
        month: monthOfDay(day),
        description: `${bill.name} stopped: set-aside money to ${env.name}`,
        amountPiasters: Math.abs(reserve),
        lines: [
          { bill: bill._id, step: 'move', piasters: -reserve },
          { envelope: env._id, step: 'move', piasters: reserve }
        ]
      });
    }
    await Bill.updateOne({ _id: bill._id }, { $set: { active: false } });
    return { stopped: bill.name };
  });

// ---------- setup done ----------

const finishSetup = () =>
  oneAtATime(async () => {
    const envelopes = await Envelope.find({ active: true, fill: 'percent' }).lean();
    const total = envelopes.reduce((s, e) => s + e.percentBp, 0);
    need(total === FULL_BP, 'Your percentage envelopes must total 100% first.', 409);
    await Settings.updateOne({ key: 'main' }, { $set: { setupDone: true } }, { upsert: true });
    return { setupDone: true };
  });

module.exports = { saveEnvelopes, createProject, updateProject, createBill, updateBill, setBillAmount, stopBill, finishSetup };
