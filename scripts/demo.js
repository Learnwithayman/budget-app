// A demo of the budget app with FAKE numbers, on this computer only. The database lives in memory (everything is
// gone when it stops), the login code is printed here, and nothing is sent anywhere.
//   npm run build            (once, so the screens exist)
//   npm run demo             (fake numbers)   or   npm run demo -- --fresh   (the first-time setup, no numbers)
// Then open http://localhost:5056 and log in with the email and password printed below.
// Phase 4 (6 Dec), the two-app demo: start the LMS owner demo with --budget-link (LMS server/: node scripts/ownerDemo.js
// --budget-link), then this one with:   npm run demo -- --lms-link
// An owner's pay recorded on the owner page then arrives here, and the login codes go through the LMS demo (printed in
// its terminal). Add --first-time to start with no account ("Set your password").
process.env.MONGOMS_RUNTIME_DOWNLOAD = 'false'; // never download: the same MongoDB 7.0.14 the tests use
delete process.env.MONGO_URI;
if (process.env.NODE_ENV === 'production') {
  console.error('The demo never runs live.');
  process.exit(1);
}

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server-core');
const { createApp } = require('../server/app');
const { makeDeliverCode } = require('../server/lib/deliver');
const { User } = require('../server/models/auth');
const { hashPassword } = require('../server/lib/auth');
const Envelope = require('../server/models/Envelope');
const Txn = require('../server/models/Txn');
const L = require('../server/lib/ledger');
const C = require('../server/lib/config');
const { cairoDay, monthAdd } = require('../server/lib/months');

const FRESH = process.argv.includes('--fresh');
const LMS_LINK = process.argv.includes('--lms-link'); // Phase 4: linked to the LMS owner demo on this computer
const FIRST_TIME = process.argv.includes('--first-time'); // Phase 4: no account yet, "Set your password"
const PORT = Number(process.env.PORT) || 5056;
const EMAIL = 'demo@budget.test';
const CLIENT_DIR = path.join(__dirname, '..', 'client', 'dist');

// Phase 4: demo-only link values, the same in the LMS owner demo. Not secrets: they open nothing but these two demos.
for (const name of ['LMS_URL', 'LWA_WEBHOOK_SECRET', 'BUDGET_CODE_SECRET', 'OWNER_EMAIL']) delete process.env[name];
if (LMS_LINK) {
  process.env.LMS_URL = process.env.LMS_DEMO_URL || 'http://127.0.0.1:5055';
  process.env.LWA_WEBHOOK_SECRET = 'demo-only-pay-link-value-2026';
  process.env.BUDGET_CODE_SECRET = 'demo-only-code-link-value-2026';
}
if (FIRST_TIME) process.env.OWNER_EMAIL = EMAIL;

// Fake numbers for this month, up to today
const fill = async () => {
  await L.ensureDefaults();
  const today = cairoDay();
  const month = today.slice(0, 7);
  const day = (n) => {
    const d = `${month}-${String(n).padStart(2, '0')}`;
    return d <= today ? d : today;
  };

  // Living and Family get an amount a month; the other seven the suggested split, rescaled to 100% (Q9)
  const pct = { shield: '24.19', engine: '24.19', projects: '24.19', health: '8.07', giving: '8.07', learning: '8.06', fun: '3.23' };
  const envs = await Envelope.find({ active: true }).sort({ order: 1 }).lean();
  await C.saveEnvelopes({
    envelopes: envs.map((e) => {
      if (e.key === 'living') return { id: String(e._id), name: e.name, fill: 'fixed', fixed: '15000', spending: 'one_go' };
      if (e.key === 'family') return { id: String(e._id), name: e.name, fill: 'fixed', fixed: '4000', spending: 'typed' };
      return { id: String(e._id), name: e.name, fill: 'percent', percent: pct[e.key], spending: e.spending };
    })
  });
  const id = {};
  for (const e of await Envelope.find({ active: true }).lean()) id[e.key] = String(e._id);

  const apartment = await C.createProject({ name: 'Apartment', target: '1080000', paidBefore: '360000' });
  const finishing = await C.createProject({ name: 'Apartment finishing', target: '250000', paidBefore: '40000' });
  const installment = await C.createBill({
    name: 'Apartment installment',
    amount: '30000',
    everyMonths: 3,
    firstDueMonth: monthAdd(month, 1),
    ends: 'count',
    count: 24,
    paidBefore: 12,
    project: String(apartment._id)
  });
  const internet = await C.createBill({ name: 'Internet', amount: '600', everyMonths: 1, firstDueMonth: month, ends: 'never' });
  await C.createBill({ name: 'Electricity', amount: '1200', everyMonths: 1, firstDueMonth: month, ends: 'never' });
  await C.createBill({ name: 'Car insurance', amount: '9000', everyMonths: 12, firstDueMonth: monthAdd(month, 6), ends: 'never' });

  await L.setStarting({
    envelopes: { [id.shield]: '50000', [id.engine]: '12000', [id.projects]: '30000', [id.family]: '1000', [id.health]: '3000', [id.giving]: '1500', [id.learning]: '2000' },
    bills: { [String(installment._id)]: '10000' }
  });
  await Txn.updateOne({ type: 'opening' }, { $set: { day: day(1) } }); // the demo starts on the 1st

  await L.addIncome({ currency: 'USD', amount: '1000', rate: '50.2', day: day(1), description: 'PayPal: last month’s lessons' });
  await L.spend({ envelope: id.health, amount: '850', day: day(2), description: 'Pharmacy' });
  await L.payBill(String(internet._id), { day: day(3) });
  await L.spend({ envelope: id.giving, amount: '1000', day: day(3), description: 'Charity' });
  await L.addIncome({ currency: 'USD', amount: '450', rate: '50.35', day: day(4), description: 'PayPal: extra lessons' });
  await L.addIncome({ currency: 'EGP', amount: '3000', day: day(5), description: 'Private lesson (cash)' });
  await L.payProject(String(finishing._id), { from: id.projects, amount: '15000', day: day(5), description: 'Kitchen tiles' });
  await L.spend({ envelope: id.learning, amount: '1200', day: day(5), description: 'Online course' });
  const mistake = await L.spend({ envelope: id.family, amount: '700', day: day(6), description: 'Groceries for my parents' });
  await L.reverse(String(mistake.txn._id), { reason: 'Typed it twice' }); // one undone entry in the history
  await C.finishSetup();
};

const main = async () => {
  const mongod = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
  await mongoose.connect(mongod.getUri(), { dbName: 'budget_demo' });
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));

  const password = crypto.randomBytes(9).toString('base64url');
  if (!FIRST_TIME) await User.create({ email: EMAIL, passwordHash: await hashPassword(password) });
  if (!FRESH) await fill();

  const app = createApp({ deliverCode: makeDeliverCode(), clientDir: CLIENT_DIR });
  const server = app.listen(PORT, '127.0.0.1', () => {
    const built = fs.existsSync(path.join(CLIENT_DIR, 'index.html'));
    console.log('');
    console.log(`Budget app DEMO: ${FRESH ? 'no numbers (the first-time setup)' : 'fake numbers'}. Everything is gone when you stop it.`);
    console.log(built ? `Open:      http://localhost:${PORT}` : 'The screens are not built: run "npm run build" first, then start the demo again.');
    console.log(`Email:     ${EMAIL}`);
    if (FIRST_TIME) console.log('Password:  none yet: open the app and set one ("Set your password")');
    else console.log(`Password:  ${password}   (a demo password, only for this run)`);
    if (LMS_LINK) {
      console.log(
        PORT === 5056
          ? `LMS link:  on (${process.env.LMS_URL}). Owner's pay recorded in the LMS owner demo arrives on Home.`
          : `LMS link:  on (${process.env.LMS_URL}). Owner's pay from the LMS owner demo goes to port 5056, not this one.`
      );
      console.log('The 6-digit code goes through the LMS owner demo: it is printed in its terminal. Stop with Ctrl+C.');
    } else {
      console.log('The 6-digit login code will be printed here. Stop with Ctrl+C.');
    }
    console.log('');
  });

  const stop = async () => {
    server.close();
    await mongoose.disconnect();
    await mongod.stop();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
};

main().catch((e) => {
  console.error('The demo could not start:', e.message);
  process.exit(1);
});
