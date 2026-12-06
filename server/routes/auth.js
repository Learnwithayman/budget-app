// Login (Q8, Q8b): email + password → a 6-digit code → this device stays logged in until Log out.
// 5 wrong passwords lock the account for 15 minutes; a code lasts 5 minutes, works once and allows 5 tries;
// a new code at most once a minute.
// Phase 4 (6 Dec, plan 3m): the first time on the live app, "Set your password": only for the email set on Render
// (OWNER_EMAIL), only while no account exists, confirmed by the WhatsApp code; then 10 backup codes, shown once.
// Settings → "Make new backup codes" (the old ones stop working).
const express = require('express');
const { User, Session, LoginCode, BackupCode, SetupCode } = require('../models/auth');
const { HttpError, need } = require('../lib/errors');
const A = require('../lib/auth');

const LOCK_TRIES = 5;
const LOCK_MINUTES = 15;
const CODE_MINUTES = 5;
const CODE_TRIES = 5;
const BACKUP_COUNT = 10;

const ownerEmail = () => String(process.env.OWNER_EMAIL || '').trim().toLowerCase();
const firstTimeOpen = async () => !!ownerEmail() && !(await User.exists({}));

// 10 new backup codes (the old ones stop working); only scrambled copies are kept
const newBackupCodes = async (userId) => {
  const codes = Array.from({ length: BACKUP_COUNT }, () => A.makeBackupCode());
  await BackupCode.deleteMany({ user: userId });
  await BackupCode.insertMany(codes.map((c) => ({ user: userId, codeHash: A.sha256(A.cleanBackupCode(c)) })));
  return codes;
};

// Log this device in
const startSession = async (req, res, userId) => {
  const token = A.randomToken(32);
  await Session.create({ tokenHash: A.sha256(token), user: userId, device: A.deviceLabel(req), lastSeenAt: new Date() });
  await User.updateOne({ _id: userId }, { $set: { lastLoginAt: new Date() } });
  A.setSessionCookie(res, token);
};

const cairoTime = (date) => date.toLocaleTimeString('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit' });

// The logged-in device, or 401. Using the app renews the cookie (at most once a day).
const requireSession = async (req, res, next) => {
  const token = A.readCookie(req);
  if (!token) return next(new HttpError(401, 'Please log in.'));
  const session = await Session.findOne({ tokenHash: A.sha256(token), revokedAt: null });
  if (!session) {
    A.clearSessionCookie(res);
    return next(new HttpError(401, 'Please log in.'));
  }
  if (Date.now() - session.lastSeenAt.getTime() > 24 * 3600 * 1000) {
    session.lastSeenAt = new Date();
    await session.save();
    A.setSessionCookie(res, token);
  }
  req.session = session;
  req.userId = session.user;
  return next();
};

const authRoutes = ({ deliverCode }) => {
  const router = express.Router();

  router.post('/login', async (req, res) => {
    const body = req.body || {};
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    need(email && password, 'Type your email and password.');
    const user = await User.findOne({ email });
    if (!user) {
      await A.fakeVerify(password);
      throw new HttpError(401, 'Wrong email or password.');
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new HttpError(429, `Too many wrong tries. Try again after ${cairoTime(user.lockedUntil)} (Cairo time).`);
    }
    if (!(await A.verifyPassword(password, user.passwordHash))) {
      user.failedTries += 1;
      if (user.failedTries >= LOCK_TRIES) {
        user.failedTries = 0;
        user.lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60 * 1000);
      }
      await user.save();
      throw new HttpError(401, 'Wrong email or password.');
    }
    user.failedTries = 0;
    user.lockedUntil = null;
    await user.save();

    const pending = A.randomToken(24);
    // a code sent less than a minute ago still works: no second message
    const recent = await LoginCode.findOne({ user: user._id, usedAt: null, createdAt: { $gt: new Date(Date.now() - 60 * 1000) } }).sort({ createdAt: -1 });
    if (recent && recent.tries < CODE_TRIES) {
      recent.pendingHash = A.sha256(pending);
      await recent.save();
      return res.json({ step: 'code', pending, message: 'Use the code sent less than a minute ago.' });
    }
    const code = A.sixDigits();
    await LoginCode.create({ user: user._id, pendingHash: A.sha256(pending), codeHash: A.hmac(code), expiresAt: new Date(Date.now() + CODE_MINUTES * 60 * 1000) });
    let message = 'A 6-digit code was sent. It lasts 5 minutes.';
    let sent = true;
    try {
      await deliverCode({ code, email, purpose: 'login' });
    } catch (e) {
      message = e.message || 'The code could not be sent. Use a backup code.';
      sent = false;
    }
    return res.json({ step: 'code', pending, message, sent });
  });

  router.post('/verify', async (req, res) => {
    const body = req.body || {};
    const pending = String(body.pending || '');
    need(pending, 'Log in again.', 401);
    const login = await LoginCode.findOne({ pendingHash: A.sha256(pending) });
    if (!login || login.usedAt || login.expiresAt < new Date()) throw new HttpError(401, 'This code has expired. Log in again.');
    if (login.tries >= CODE_TRIES) throw new HttpError(429, 'Too many wrong codes. Log in again.');
    let ok = false;
    if (body.backupCode) {
      const used = await BackupCode.findOneAndUpdate(
        { user: login.user, codeHash: A.sha256(A.cleanBackupCode(body.backupCode)), usedAt: null },
        { $set: { usedAt: new Date() } }
      );
      ok = !!used;
    } else {
      const code = String(body.code || '').replace(/\D/g, '');
      ok = code.length === 6 && A.sameHex(A.hmac(code), login.codeHash);
    }
    if (!ok) {
      login.tries += 1;
      await login.save();
      throw new HttpError(401, login.tries >= CODE_TRIES ? 'Too many wrong codes. Log in again.' : 'Wrong code.');
    }
    login.usedAt = new Date();
    await login.save();
    await startSession(req, res, login.user);
    res.json({ ok: true });
  });

  // ---------- Phase 4: the first time, "Set your password" ----------

  router.get('/first-time', async (req, res) => res.json({ open: await firstTimeOpen() }));

  router.post('/first-time/start', async (req, res) => {
    const body = req.body || {};
    need(await firstTimeOpen(), 'This app already has its account. Log in instead.', 409);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    need(email && email === ownerEmail(), 'This email cannot set up this app.', 403);
    need(password.length >= A.MIN_PASSWORD, `The password needs at least ${A.MIN_PASSWORD} characters.`);
    need(password.length <= 200, 'That password is too long.');
    const recent = await SetupCode.exists({ createdAt: { $gt: new Date(Date.now() - 60 * 1000) } });
    need(!recent, 'A code was sent less than a minute ago. Wait a minute, then try again.', 429);

    const pending = A.randomToken(24);
    const code = A.sixDigits();
    await SetupCode.create({
      email,
      passwordHash: await A.hashPassword(password),
      pendingHash: A.sha256(pending),
      codeHash: A.hmac(code),
      expiresAt: new Date(Date.now() + CODE_MINUTES * 60 * 1000)
    });
    let message = 'A 6-digit code was sent on WhatsApp. It lasts 5 minutes.';
    let sent = true;
    try {
      await deliverCode({ code, email, purpose: 'set_password' });
    } catch (e) {
      message = e.message || 'The code could not be sent.';
      sent = false;
    }
    res.json({ step: 'code', pending, message, sent });
  });

  router.post('/first-time/verify', async (req, res) => {
    const body = req.body || {};
    const pending = String(body.pending || '');
    need(pending, 'Start again.', 401);
    const setup = await SetupCode.findOne({ pendingHash: A.sha256(pending) });
    if (!setup || setup.usedAt || setup.expiresAt < new Date()) throw new HttpError(401, 'This code has expired. Start again.');
    if (setup.tries >= CODE_TRIES) throw new HttpError(429, 'Too many wrong codes. Start again.');
    const code = String(body.code || '').replace(/\D/g, '');
    if (!(code.length === 6 && A.sameHex(A.hmac(code), setup.codeHash))) {
      setup.tries += 1;
      await setup.save();
      throw new HttpError(401, setup.tries >= CODE_TRIES ? 'Too many wrong codes. Start again.' : 'Wrong code.');
    }
    const used = await SetupCode.findOneAndUpdate({ _id: setup._id, usedAt: null }, { $set: { usedAt: new Date() } });
    need(used, 'This code has expired. Start again.', 401);
    need((await firstTimeOpen()) && setup.email === ownerEmail(), 'This app already has its account. Log in instead.', 409);
    let user;
    try {
      user = await User.create({ email: setup.email, passwordHash: setup.passwordHash });
    } catch (e) {
      if (e && e.code === 11000) throw new HttpError(409, 'This app already has its account. Log in instead.');
      throw e;
    }
    await SetupCode.deleteMany({});
    const backupCodes = await newBackupCodes(user._id);
    await startSession(req, res, user._id);
    res.json({ ok: true, backupCodes });
  });

  // ---------- Phase 4: backup codes (Settings) ----------

  router.get('/backup-codes', requireSession, async (req, res) => {
    res.json({ left: await BackupCode.countDocuments({ user: req.userId, usedAt: null }) });
  });

  router.post('/backup-codes', requireSession, async (req, res) => {
    res.json({ backupCodes: await newBackupCodes(req.userId), message: 'New backup codes made. The old ones no longer work.' });
  });

  router.post('/logout', async (req, res) => {
    const token = A.readCookie(req);
    if (token) await Session.updateOne({ tokenHash: A.sha256(token), revokedAt: null }, { $set: { revokedAt: new Date() } });
    A.clearSessionCookie(res);
    res.json({ ok: true });
  });

  router.get('/me', requireSession, async (req, res) => {
    const user = await User.findById(req.userId, { email: 1 }).lean();
    need(user, 'Please log in.', 401);
    res.json({ email: user.email });
  });

  return router;
};

module.exports = { authRoutes, requireSession };
