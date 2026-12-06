// Phase 4 (6 Dec 2026): the link with the LMS (plan 3m and 6). Owner's pay arrives signed and waits on Home for the
// rate; login codes go through the LMS, signed; the first-time "Set your password"; the backup codes.
// Test-only secrets and emails. A fake LMS on this computer checks each signature with its own code.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const http = require('http');
const H = require('./helpers');
const IncomingPay = require('../models/IncomingPay');
const Txn = require('../models/Txn');
const { User, SetupCode } = require('../models/auth');
const { makeDeliverCode } = require('../lib/deliver');

const PAY_SECRET = `pay-link-test-only-${'p'.repeat(20)}`;
const CODE_SECRET = `code-link-test-only-${'c'.repeat(20)}`;
const OWNER = 'ayman@budget.test';
const NEW_PASSWORD = 'first-time test password';
const hmac = (secret, text) => crypto.createHmac('sha256', secret).update(text).digest('hex');
const now = () => Math.floor(Date.now() / 1000);

// Sends like the LMS does
const fromLms = async (payload, { secret = PAY_SECRET, ts = now(), sign = true, signedText } = {}) => {
  const body = JSON.stringify(payload);
  const headers = { 'Content-Type': 'application/json' };
  if (sign) {
    headers['X-LWA-Timestamp'] = String(ts);
    headers['X-LWA-Signature'] = hmac(secret, `${ts}.${signedText === undefined ? body : signedText}`);
  }
  const r = await fetch(`${H.baseUrl()}/api/webhooks/lms`, { method: 'POST', headers, body });
  return { status: r.status, data: await r.json().catch(() => null) };
};
const pay = (over = {}) => ({ id: crypto.randomUUID(), kind: 'owner_pay', amount: 120000, currency: 'USD', date: '2026-11-28', month: '2026-11', ...over });

test.describe('the link with the LMS (Phase 4)', { skip: H.SKIP }, () => {
  test.before(H.startAll);
  test.after(H.stopAll);
  test.beforeEach(async () => {
    await H.clearDb();
    process.env.LWA_WEBHOOK_SECRET = PAY_SECRET;
  });

  test("the LMS pay: only signed and fresh is taken; the same id is kept once; no login needed", async () => {
    delete process.env.LWA_WEBHOOK_SECRET;
    assert.equal((await fromLms(pay())).status, 503);
    process.env.LWA_WEBHOOK_SECRET = PAY_SECRET;

    assert.equal((await fromLms(pay(), { sign: false })).status, 401);
    assert.equal((await fromLms(pay(), { secret: `${PAY_SECRET}x` })).status, 401);
    assert.equal((await fromLms(pay(), { signedText: JSON.stringify(pay({ amount: 1 })) })).status, 401);
    assert.equal((await fromLms(pay(), { ts: now() - 6 * 60 })).status, 401);
    assert.equal((await fromLms(pay(), { ts: now() + 3 * 60 })).status, 401);
    for (const bad of [{ kind: 'salary' }, { amount: 0 }, { amount: 12.5 }, { currency: 'EGP' }, { date: '28/11/2026' }, { month: '2026-13' }, { id: 'short' }]) {
      assert.equal((await fromLms(pay(bad))).status, 400, JSON.stringify(bad));
    }
    assert.equal(await IncomingPay.countDocuments(), 0);

    const p = pay();
    const first = await fromLms(p);
    assert.equal(first.status, 200);
    assert.deepEqual(first.data, { ok: true, status: 'received' });
    const again = await fromLms(p);
    assert.equal(again.status, 200);
    assert.deepEqual(again.data, { ok: true, status: 'already_received' });
    assert.equal(await IncomingPay.countDocuments(), 1);
  });

  test('it waits on Home for the rate, then it is an income split as usual; Undo brings it back', async () => {
    const a = await H.loggedIn();
    let state = (await a.get('/api/state')).data;
    assert.deepEqual(state.incoming, []);
    await fromLms(pay());
    state = (await a.get('/api/state')).data;
    assert.equal(state.incoming.length, 1);
    const item = state.incoming[0];
    assert.equal(item.label, "Owner's pay, November 2026");
    assert.equal(item.cents, 120000);

    const preview = await a.post(`/api/incoming/${item.id}/preview`, { rate: '50.2', day: state.today });
    assert.equal(preview.status, 200);
    assert.equal(preview.data.piasters, 6024000);
    // every part of the split adds up to the income ("goes out in one go" parts are also spent at once: not counted here)
    assert.equal(preview.data.lines.filter((l) => l.step !== 'one_go').reduce((s, l) => s + l.piasters, 0), 6024000);
    assert.equal((await a.post(`/api/incoming/${item.id}/preview`, { day: state.today })).status, 400, 'the rate is needed');

    const saved = await a.post(`/api/incoming/${item.id}/split`, { rate: '50.2', day: state.today });
    assert.equal(saved.status, 200);
    assert.equal(saved.data.message, 'Saved as income and split.');
    const income = await Txn.findById(saved.data.id).lean();
    assert.equal(income.type, 'income');
    assert.equal(income.source, 'lms');
    assert.equal(income.currency, 'USD');
    assert.equal(income.originalAmount, 120000);
    assert.equal(income.rateScaled, 502000);
    assert.equal(income.amountPiasters, 6024000);
    assert.equal(income.description, "Owner's pay, November 2026");
    assert.deepEqual((await a.get('/api/state')).data.incoming, []);
    assert.equal((await IncomingPay.findById(item.id).lean()).status, 'split');
    assert.equal((await a.post(`/api/incoming/${item.id}/split`, { rate: '50.2', day: state.today })).status, 409, 'saved once');

    assert.equal((await a.post(`/api/txns/${saved.data.id}/undo`, { reason: 'Wrong rate' })).status, 200);
    state = (await a.get('/api/state')).data;
    assert.equal(state.incoming.length, 1, 'back to waiting');
    const redo = await a.post(`/api/incoming/${item.id}/split`, { rate: '50.5', day: state.today });
    assert.equal(redo.status, 200);
    assert.notEqual(redo.data.id, saved.data.id);
    assert.equal((await Txn.findById(redo.data.id).lean()).amountPiasters, 6060000);
    assert.equal(await Txn.countDocuments({ type: 'income', source: 'lms', reversedBy: null }), 1);
  });

  test('Ignore needs a reason; the screens need a login', async () => {
    const a = await H.loggedIn();
    await fromLms(pay({ kind: 'bonus', amount: 30000 }));
    const item = (await a.get('/api/state')).data.incoming[0];
    assert.equal(item.label, 'Bonus, November 2026');
    assert.equal((await H.agent().post(`/api/incoming/${item.id}/split`, { rate: '50' })).status, 401);
    assert.equal((await a.post(`/api/incoming/${item.id}/ignore`, { reason: '' })).status, 400);
    const r = await a.post(`/api/incoming/${item.id}/ignore`, { reason: 'Recorded by mistake' });
    assert.equal(r.status, 200);
    assert.deepEqual((await a.get('/api/state')).data.incoming, []);
    assert.equal((await IncomingPay.findById(item.id).lean()).ignoredReason, 'Recorded by mistake');
    assert.equal((await a.post(`/api/incoming/${item.id}/split`, { rate: '50' })).status, 409);
  });

  test('login codes go through the LMS, signed with their own secret', async () => {
    const fake = { answer: 200, got: [] };
    const server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        const ts = req.headers['x-lwa-timestamp'];
        const good = req.url === '/api/budget-link/code' && Math.abs(now() - Number(ts)) < 300 && req.headers['x-lwa-signature'] === hmac(CODE_SECRET, `${ts}.${raw}`);
        if (good) fake.got.push(JSON.parse(raw));
        res.writeHead(good ? fake.answer : 401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: good }));
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    process.env.LMS_URL = `http://127.0.0.1:${server.address().port}`;
    process.env.BUDGET_CODE_SECRET = CODE_SECRET;
    const deliver = makeDeliverCode();
    try {
      await deliver({ code: '482913', purpose: 'login' });
      assert.deepEqual(fake.got, [{ purpose: 'login', code: '482913' }]);
      await deliver({ code: '551177', purpose: 'set_password' });
      assert.deepEqual(fake.got[1], { purpose: 'set_password', code: '551177' });
      fake.answer = 429;
      await assert.rejects(deliver({ code: '111111' }), (e) => e.status === 429);
      fake.answer = 500;
      await assert.rejects(deliver({ code: '111111' }), (e) => e.status === 503);
      process.env.BUDGET_CODE_SECRET = `${CODE_SECRET}x`;
      await assert.rejects(deliver({ code: '111111' }), (e) => e.status === 503, 'a wrong secret is refused by the LMS');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
    process.env.BUDGET_CODE_SECRET = CODE_SECRET;
    await assert.rejects(deliver({ code: '111111' }), (e) => e.status === 503 && /did not answer/.test(e.message));
    delete process.env.LMS_URL;
    process.env.NODE_ENV = 'production';
    try {
      await assert.rejects(deliver({ code: '111111' }), (e) => e.status === 503, 'live without the link: backup codes only');
    } finally {
      process.env.NODE_ENV = 'test';
      delete process.env.BUDGET_CODE_SECRET;
    }
  });

  test('first time: "Set your password" only for OWNER_EMAIL and only while no account exists; then 10 backup codes', async () => {
    delete process.env.OWNER_EMAIL;
    const a = H.agent();
    assert.equal((await a.get('/api/auth/first-time')).data.open, false);
    assert.equal((await a.post('/api/auth/first-time/start', { email: OWNER, password: NEW_PASSWORD })).status, 409);

    process.env.OWNER_EMAIL = OWNER;
    try {
      assert.equal((await a.get('/api/auth/first-time')).data.open, true);
      assert.equal((await a.post('/api/auth/first-time/start', { email: 'someone@else.test', password: NEW_PASSWORD })).status, 403);
      assert.equal((await a.post('/api/auth/first-time/start', { email: OWNER, password: 'short' })).status, 400);
      const start = await a.post('/api/auth/first-time/start', { email: ` ${OWNER.toUpperCase()} `, password: NEW_PASSWORD });
      assert.equal(start.status, 200);
      assert.equal(start.data.sent, true);
      const code = H.codes[H.codes.length - 1];
      assert.equal((await a.post('/api/auth/first-time/start', { email: OWNER, password: NEW_PASSWORD })).status, 429, 'one code a minute');
      const setup = await SetupCode.findOne({}).lean();
      assert.ok(!JSON.stringify(setup).includes(NEW_PASSWORD), 'only a scrambled copy of the password is kept');

      const wrong = code === '000000' ? '111111' : '000000';
      assert.equal((await a.post('/api/auth/first-time/verify', { pending: start.data.pending, code: wrong })).status, 401);
      assert.equal(await User.countDocuments(), 0);
      const done = await a.post('/api/auth/first-time/verify', { pending: start.data.pending, code });
      assert.equal(done.status, 200);
      assert.equal(done.data.backupCodes.length, 10);
      assert.ok(a.hasCookie(), 'this device is logged in');
      assert.equal((await a.get('/api/state')).status, 200);
      assert.equal((await User.findOne({}).lean()).email, OWNER);
      assert.equal(await SetupCode.countDocuments(), 0);

      assert.equal((await a.get('/api/auth/first-time')).data.open, false);
      assert.equal((await H.agent().post('/api/auth/first-time/start', { email: OWNER, password: NEW_PASSWORD })).status, 409);

      // the new password + a backup code log in another device; each backup code works once
      const b = H.agent();
      const login = await b.post('/api/auth/login', { email: OWNER, password: NEW_PASSWORD });
      assert.equal(login.status, 200);
      assert.equal((await b.post('/api/auth/verify', { pending: login.data.pending, backupCode: done.data.backupCodes[0].toUpperCase() })).status, 200);
      const c = H.agent();
      const login2 = await c.post('/api/auth/login', { email: OWNER, password: NEW_PASSWORD });
      assert.equal((await c.post('/api/auth/verify', { pending: login2.data.pending, backupCode: done.data.backupCodes[0] })).status, 401);
    } finally {
      delete process.env.OWNER_EMAIL;
    }
  });

  test('Make new backup codes: the old ones stop working', async () => {
    const a = await H.loggedIn();
    assert.equal((await a.get('/api/auth/backup-codes')).data.left, 0);
    assert.equal((await H.agent().post('/api/auth/backup-codes')).status, 401);
    const first = (await a.post('/api/auth/backup-codes')).data.backupCodes;
    assert.equal(first.length, 10);
    assert.equal((await a.get('/api/auth/backup-codes')).data.left, 10);
    const second = (await a.post('/api/auth/backup-codes')).data.backupCodes;
    assert.equal((await a.get('/api/auth/backup-codes')).data.left, 10);

    const tryCode = async (backupCode) => {
      const b = H.agent();
      const r = await b.post('/api/auth/login', { email: H.EMAIL, password: H.PASSWORD });
      return (await b.post('/api/auth/verify', { pending: r.data.pending, backupCode })).status;
    };
    assert.equal(await tryCode(first[0]), 401);
    assert.equal(await tryCode(second[0]), 200);
    assert.equal((await a.get('/api/auth/backup-codes')).data.left, 9);
  });
});
