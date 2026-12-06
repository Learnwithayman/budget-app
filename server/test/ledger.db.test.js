const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const Txn = require('../models/Txn');
const { cairoMonth, monthAdd } = require('../lib/months');

const month = cairoMonth();

// The first-time setup with fake numbers: Living EGP 15,000 a month (goes out in one go), Family EGP 5,000, the
// other seven by the suggested split rescaled to 100% (Q9); an installment of EGP 30,000 every 3 months (due in
// 2 months, linked to the apartment project), a monthly bill of EGP 8,000; a starting point.
const setUp = async (a) => {
  const s = (await a.get('/api/state')).data;
  const pct = { shield: '24.19', engine: '24.19', projects: '24.19', health: '8.07', giving: '8.07', learning: '8.06', fun: '3.23' };
  const list = s.envelopes.map((e) => {
    if (e.key === 'living') return { id: e.id, name: e.name, fill: 'fixed', fixed: '15,000', spending: 'one_go' };
    if (e.key === 'family') return { id: e.id, name: e.name, fill: 'fixed', fixed: '5000', spending: 'typed' };
    return { id: e.id, name: e.name, fill: 'percent', percent: pct[e.key], spending: e.spending };
  });
  assert.equal((await a.put('/api/envelopes', { envelopes: list })).status, 200);
  assert.equal((await a.post('/api/projects', { name: 'Apartment finishing', target: '500000', paidBefore: '120000' })).status, 200);
  let st = (await a.get('/api/state')).data;
  const apartment = st.projects[0].id;
  let r = await a.post('/api/bills', {
    name: 'Apartment installment',
    everyMonths: 3,
    firstDueMonth: monthAdd(month, 2),
    ends: 'count',
    count: 8,
    paidBefore: 12,
    amount: '30000',
    project: apartment
  });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await a.post('/api/bills', { name: 'Car', everyMonths: 1, firstDueMonth: month, ends: 'never', amount: '8000' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  st = (await a.get('/api/state')).data;
  const env = (key) => st.envelopes.find((e) => e.key === key).id;
  r = await a.post('/api/setup/starting', { envelopes: { [env('shield')]: '50000', [env('projects')]: '10000', [env('fun')]: '' } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal((await a.post('/api/setup/done')).status, 200);
  return (await a.get('/api/state')).data;
};

const byKey = (st) => Object.fromEntries(st.envelopes.map((e) => [e.key, e]));
const billBy = (st, name) => st.bills.find((b) => b.name === name);

test.describe('the money (plan 5.3 to 5.5, P3-1, P3-2)', { skip: H.SKIP }, () => {
  test.before(H.startAll);
  test.after(H.stopAll);
  test.beforeEach(H.clearDb);

  test('setup: the starting set, percentages must total 100%, the starting point once', async () => {
    const a = await H.loggedIn();
    const first = (await a.get('/api/state')).data;
    assert.equal(first.setupDone, false);
    assert.deepEqual(first.envelopes.map((e) => e.key), ['living', 'shield', 'engine', 'projects', 'family', 'health', 'giving', 'learning', 'fun']);
    assert.deepEqual(first.envelopes.filter((e) => e.spending === 'one_go').map((e) => e.key), ['living', 'fun']);
    assert.equal(first.percentTotal, 10000);

    const bad = first.envelopes.map((e) => ({ id: e.id, name: e.name, fill: 'percent', percent: e.key === 'fun' ? '1' : String(e.percentBp / 100), spending: e.spending }));
    const refused = await a.put('/api/envelopes', { envelopes: bad });
    assert.equal(refused.status, 400);
    assert.match(refused.data.message, /total 99%/);

    const st = await setUp(a);
    assert.equal(st.setupDone, true);
    assert.equal(st.startingSaved, true);
    assert.equal(byKey(st).shield.balance, 5000000);
    assert.equal(byKey(st).living.fixedPiasters, 1500000);
    const again = await a.post('/api/setup/starting', { envelopes: { [byKey(st).shield.id]: '1' } });
    assert.equal(again.status, 409);
    // Shield cannot be removed (projects are paid from it); a full envelope cannot be removed
    const withoutShield = st.envelopes.filter((e) => e.key !== 'shield').map((e) => ({ id: e.id, name: e.name, fill: e.fill, fixed: String(e.fixedPiasters / 100), percent: e.key === 'engine' ? '48.38' : String(e.percentBp / 100), spending: e.spending }));
    assert.equal((await a.put('/api/envelopes', { envelopes: withoutShield })).status, 409);
  });

  test('an income: bills first (a bit every month), fixed amounts, the rest by %, Living and Fun go out in one go', async () => {
    const a = await H.loggedIn();
    await setUp(a);

    // $1,000 at 50 = EGP 50,000. Car (due this month) 8,000; the installment (due in 2 months) a third of 30,000;
    // Living 15,000 and Family 5,000; the 12,000 left by %.
    const preview = await a.post('/api/income/preview', { currency: 'USD', amount: '1000', rate: '50' });
    assert.equal(preview.status, 200, JSON.stringify(preview.data));
    assert.deepEqual(
      preview.data.lines.map((l) => [l.name, l.step, l.piasters]),
      [
        ['Car', 'bill', 800000],
        ['Apartment installment', 'bill', 1000000],
        ['Living', 'fixed', 1500000],
        ['Family', 'fixed', 500000],
        ['Shield', 'percent', 290280],
        ['Engine', 'percent', 290280],
        ['Projects', 'percent', 290280],
        ['Health', 'percent', 96840],
        ['Giving', 'percent', 96840],
        ['Learning', 'percent', 96720],
        ['Fun', 'percent', 38760],
        ['Living', 'one_go', -1500000],
        ['Fun', 'one_go', -38760]
      ]
    );
    assert.equal(await Txn.countDocuments({ type: 'income' }), 0); // a preview saves nothing

    const saved = await a.post('/api/income', { currency: 'USD', amount: '1000', rate: '50', description: "Owner's pay", requestId: 'inc-1' });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    const twice = await a.post('/api/income', { currency: 'USD', amount: '1000', rate: '50', description: "Owner's pay", requestId: 'inc-1' });
    assert.equal(twice.data.message, 'Already saved.');
    assert.equal(await Txn.countDocuments({ type: 'income' }), 1);
    const income = await Txn.findOne({ type: 'income' }).lean();
    assert.deepEqual([income.currency, income.originalAmount, income.rateScaled, income.amountPiasters], ['USD', 100000, 500000, 5000000]);

    let st = (await a.get('/api/state')).data;
    let e = byKey(st);
    assert.equal(e.living.balance, 0); // out in one go
    assert.deepEqual(e.living.thisMonth, { in: 1500000, out: 1500000 });
    assert.equal(e.fun.balance, 0);
    assert.equal(e.family.balance, 500000);
    assert.equal(e.shield.balance, 5290280);
    assert.equal(billBy(st, 'Car').status.ready, 800000);
    assert.equal(billBy(st, 'Apartment installment').status.ready, 1000000);
    assert.equal(billBy(st, 'Apartment installment').status.paidCount, 12);
    assert.equal(billBy(st, 'Apartment installment').status.total, 20);
    assert.equal(st.total, 9461240); // 60,000 start + 50,000 income − 15,387.60 out in one go

    // a second income the same month: the bills' and fixed amounts' share is already there, so all of it goes by %
    const second = await a.post('/api/income/preview', { currency: 'EGP', amount: '10000' });
    assert.deepEqual(
      second.data.lines.filter((l) => l.step !== 'one_go').map((l) => [l.name, l.piasters]),
      [['Shield', 241900], ['Engine', 241900], ['Projects', 241900], ['Health', 80700], ['Giving', 80700], ['Learning', 80600], ['Fun', 32300]]
    );
    assert.equal((await a.post('/api/income', { currency: 'EGP', amount: '10000' })).status, 200);
    st = (await a.get('/api/state')).data;
    e = byKey(st);
    assert.equal(e.giving.balance, 177540);

    // spending below zero: refused with the shortfall, then moved in from Shield first (5.5)
    const tooMuch = await a.post('/api/spend', { envelope: e.giving.id, amount: '2000', description: 'Charity' });
    assert.equal(tooMuch.status, 409);
    assert.equal(tooMuch.data.needsCover, true);
    assert.equal(tooMuch.data.short, 22460);
    const covered = await a.post('/api/spend', { envelope: e.giving.id, amount: '2000', description: 'Charity', coverFrom: e.shield.id, requestId: 'sp-1' });
    assert.equal(covered.status, 200, JSON.stringify(covered.data));
    st = (await a.get('/api/state')).data;
    assert.equal(byKey(st).giving.balance, 0);
    assert.equal(byKey(st).shield.balance, 5290280 + 241900 - 22460);
    assert.equal(await Txn.countDocuments({ type: 'transfer' }), 1);

    // history: the income with where each part went
    const hist = (await a.get(`/api/txns?month=${month}`)).data;
    const inc = hist.txns.find((t) => t.description === "Owner's pay");
    assert.equal(inc.rate, '50');
    assert.equal(inc.lines.length, 13);
    assert.equal(inc.lines[0].name, 'Car');
  });

  test('Paid on a bill, the rest from an envelope; projects from Projects or Shield only; undo', async () => {
    const a = await H.loggedIn();
    await setUp(a);
    await a.post('/api/income', { currency: 'USD', amount: '1000', rate: '50' });
    let st = (await a.get('/api/state')).data;
    const e = byKey(st);
    const car = billBy(st, 'Car');
    const flat = billBy(st, 'Apartment installment');

    // Car: its 8,000 is set aside
    let r = await a.post(`/api/bills/${car.id}/pay`, { requestId: 'pay-car' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    st = (await a.get('/api/state')).data;
    assert.deepEqual([billBy(st, 'Car').status.due, billBy(st, 'Car').status.state, billBy(st, 'Car').status.ready], [monthAdd(month, 1), 'saving', 0]);

    // the installment early: 10,000 set aside, the other 20,000 must come from an envelope
    r = await a.post(`/api/bills/${flat.id}/pay`, {});
    assert.equal(r.status, 409);
    assert.equal(r.data.short, 2000000);
    r = await a.post(`/api/bills/${flat.id}/pay`, { shortfallFrom: e.shield.id });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    st = (await a.get('/api/state')).data;
    assert.equal(billBy(st, 'Apartment installment').status.paidCount, 13);
    assert.equal(billBy(st, 'Apartment installment').status.due, monthAdd(month, 5));
    assert.equal(st.projects[0].paid, 12000000 + 3000000); // already paid + the linked installment

    // projects: not from Engine; from Projects yes
    r = await a.post(`/api/projects/${st.projects[0].id}/pay`, { from: e.engine.id, amount: '1000' });
    assert.equal(r.status, 400);
    r = await a.post(`/api/projects/${st.projects[0].id}/pay`, { from: e.projects.id, amount: '5000', description: 'Tiles' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    st = (await a.get('/api/state')).data;
    assert.equal(st.projects[0].paid, 15500000);
    assert.equal(byKey(st).projects.balance, 1000000 + 290280 - 500000);

    // undo the Car payment: it is unpaid again and its money is back
    const carPay = await Txn.findOne({ requestId: 'pay-car' }).lean();
    r = await a.post(`/api/txns/${carPay._id}/undo`, { reason: 'tapped by mistake' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    st = (await a.get('/api/state')).data;
    assert.deepEqual([billBy(st, 'Car').status.due, billBy(st, 'Car').status.state, billBy(st, 'Car').status.ready], [month, 'due', 800000]);
    assert.equal((await a.post(`/api/txns/${carPay._id}/undo`, {})).status, 409);
    const reversal = await Txn.findOne({ type: 'reversal' }).lean();
    assert.equal((await a.post(`/api/txns/${reversal._id}/undo`, {})).status, 409);

    // undo the income: everything it gave and spent comes back out, and this month's shares are missing again
    const income = await Txn.findOne({ type: 'income' }).lean();
    assert.equal((await a.post(`/api/txns/${income._id}/undo`, {})).status, 200);
    const preview = await a.post('/api/income/preview', { currency: 'EGP', amount: '100' });
    assert.deepEqual(preview.data.lines.map((l) => [l.name, l.piasters]), [['Car', 10000]]);
    st = (await a.get('/api/state')).data;
    assert.equal(byKey(st).living.balance, 0);
    assert.deepEqual(byKey(st).living.thisMonth, { in: 0, out: 0 });
  });

  test('amount changes keep their history; a stopped bill gives its money back to an envelope', async () => {
    const a = await H.loggedIn();
    await setUp(a);
    let st = (await a.get('/api/state')).data;
    const flat = billBy(st, 'Apartment installment');
    let r = await a.post(`/api/bills/${flat.id}/amount`, { fromMonth: monthAdd(month, 5), amount: '36000' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    st = (await a.get('/api/state')).data;
    assert.deepEqual(billBy(st, 'Apartment installment').amounts, [
      { fromMonth: monthAdd(month, 2), piasters: 3000000 },
      { fromMonth: monthAdd(month, 5), piasters: 3600000 }
    ]);
    assert.equal(billBy(st, 'Apartment installment').status.amount, 3000000); // the next payment keeps the old amount
    r = await a.post(`/api/bills/${flat.id}/amount`, { fromMonth: monthAdd(month, -1), amount: '1' });
    assert.equal(r.status, 409);

    await a.post('/api/income', { currency: 'EGP', amount: '50000' });
    r = await a.post(`/api/bills/${flat.id}/stop`, {});
    assert.equal(r.status, 409);
    assert.equal(r.data.reserve, 1000000);
    r = await a.post(`/api/bills/${flat.id}/stop`, { moveTo: byKey(st).shield.id });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    st = (await a.get('/api/state')).data;
    assert.equal(billBy(st, 'Apartment installment').active, false);
    assert.equal(st.billsTotal, 800000);
  });

  test('bad input gets a plain answer', async () => {
    const a = await H.loggedIn();
    await setUp(a);
    const st = (await a.get('/api/state')).data;
    assert.equal((await a.post('/api/income', { currency: 'USD', amount: '100' })).data.message, 'Type the EGP you got for 1 USD, for example 50.2.');
    assert.equal((await a.post('/api/income', { currency: 'EGP', amount: '-5' })).status, 400);
    assert.equal((await a.post('/api/income', { currency: 'EGP', amount: '5', day: '2099-01-01' })).data.message, 'The date cannot be after today.');
    assert.equal((await a.post('/api/spend', { envelope: 'nope', amount: '5' })).status, 404);
    assert.equal((await a.post('/api/move', { from: byKey(st).shield.id, to: byKey(st).shield.id, amount: '5' })).status, 400);
    assert.equal((await a.post('/api/txns/000000000000000000000000/undo', {})).status, 404);
  });
});
