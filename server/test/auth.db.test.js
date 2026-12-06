const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const { User, Session, BackupCode } = require('../models/auth');
const { sha256, makeBackupCode, cleanBackupCode } = require('../lib/auth');

test.describe('login (Q8, Q8b)', { skip: H.SKIP }, () => {
  test.before(H.startAll);
  test.after(H.stopAll);
  test.beforeEach(H.clearDb);

  test('password, then the 6-digit code, then the device stays logged in until Log out', async () => {
    await H.makeUser();
    const a = H.agent();
    assert.equal((await a.get('/api/state')).status, 401);
    assert.equal((await a.post('/api/auth/login', { email: H.EMAIL, password: 'wrong password!!' })).status, 401);
    assert.equal((await a.post('/api/auth/login', { email: 'nobody@budget.test', password: 'whatever it is' })).status, 401);

    const r = await a.post('/api/auth/login', { email: ` ${H.EMAIL.toUpperCase()} `, password: H.PASSWORD });
    assert.equal(r.status, 200);
    assert.equal(r.data.step, 'code');
    const code = H.codes[H.codes.length - 1];
    assert.match(code, /^\d{6}$/);
    const wrong = code === '000000' ? '111111' : '000000';
    assert.equal((await a.post('/api/auth/verify', { pending: r.data.pending, code: wrong })).status, 401);
    assert.equal((await a.post('/api/auth/verify', { pending: 'made-up', code })).status, 401);
    const v = await a.post('/api/auth/verify', { pending: r.data.pending, code });
    assert.equal(v.status, 200);
    assert.ok(a.hasCookie());
    assert.equal((await a.get('/api/auth/me')).data.email, H.EMAIL);
    // the code works once
    assert.equal((await H.agent().post('/api/auth/verify', { pending: r.data.pending, code })).status, 401);
    // only a scrambled copy of the session key is kept, with the device
    const s = await Session.findOne({}).lean();
    assert.equal(s.tokenHash.length, 64);
    assert.equal((await a.get('/api/state')).status, 200);

    assert.equal((await a.post('/api/auth/logout')).status, 200);
    assert.equal((await a.get('/api/state')).status, 401);
    assert.ok((await Session.findOne({}).lean()).revokedAt);
  });

  test('5 wrong passwords lock the account for 15 minutes; 5 wrong codes end the login', async () => {
    await H.makeUser();
    const a = H.agent();
    for (let i = 0; i < 5; i += 1) assert.equal((await a.post('/api/auth/login', { email: H.EMAIL, password: `wrong ${i} password` })).status, 401);
    const locked = await a.post('/api/auth/login', { email: H.EMAIL, password: H.PASSWORD });
    assert.equal(locked.status, 429);
    assert.match(locked.data.message, /Too many wrong tries/);
    await User.updateOne({ email: H.EMAIL }, { $set: { lockedUntil: null } });

    const r = await a.post('/api/auth/login', { email: H.EMAIL, password: H.PASSWORD });
    const code = H.codes[H.codes.length - 1];
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1) assert.equal((await a.post('/api/auth/verify', { pending: r.data.pending, code: wrong })).status, 401);
    assert.equal((await a.post('/api/auth/verify', { pending: r.data.pending, code })).status, 429);
  });

  test('logging in again within a minute sends no second code: the first one still works', async () => {
    await H.makeUser();
    const before = H.codes.length;
    const a = H.agent();
    await a.post('/api/auth/login', { email: H.EMAIL, password: H.PASSWORD });
    const again = await a.post('/api/auth/login', { email: H.EMAIL, password: H.PASSWORD });
    assert.equal(H.codes.length, before + 1);
    assert.match(again.data.message, /less than a minute ago/);
    assert.equal((await a.post('/api/auth/verify', { pending: again.data.pending, code: H.codes[H.codes.length - 1] })).status, 200);
  });

  test('a backup code works once', async () => {
    const user = await H.makeUser();
    const backup = makeBackupCode();
    await BackupCode.create({ user: user._id, codeHash: sha256(cleanBackupCode(backup)) });
    const a = H.agent();
    let r = await a.post('/api/auth/login', { email: H.EMAIL, password: H.PASSWORD });
    assert.equal((await a.post('/api/auth/verify', { pending: r.data.pending, backupCode: backup.toUpperCase() })).status, 200);
    const b = H.agent();
    r = await b.post('/api/auth/login', { email: H.EMAIL, password: H.PASSWORD });
    assert.equal((await b.post('/api/auth/verify', { pending: r.data.pending, backupCode: backup })).status, 401);
  });

  test('another site cannot change money with the cookie', async () => {
    const a = await H.loggedIn();
    const r = await a.post('/api/move', { from: 'x', to: 'y', amount: '1' }, { origin: 'https://evil.example' });
    assert.equal(r.status, 403);
  });
});
