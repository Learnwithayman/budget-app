// Phase 4 (6 Dec 2026): the LMS sends each owner's pay or bonus here, signed (plan 3m and 6; lib/link.js).
// Mounted before the JSON reader: the signature is checked on the exact bytes the LMS sent. No login here: the
// signature (LWA_WEBHOOK_SECRET) is the only key. The same id twice is kept once ("already received"), and the LMS
// counts both answers as delivered.
const express = require('express');
const IncomingPay = require('../models/IncomingPay');
const { checkSigned, secretOf } = require('../lib/link');
const { isDay, isMonth } = require('../lib/months');

const KINDS = ['owner_pay', 'bonus'];
const MAX_CENTS = 100000000; // $1,000,000: anything bigger is a mistake

const webhookRoutes = () => {
  const router = express.Router();

  router.post('/lms', express.raw({ type: () => true, limit: '4kb' }), async (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    const check = checkSigned({
      secret: secretOf('LWA_WEBHOOK_SECRET'),
      timestamp: req.get('X-LWA-Timestamp'),
      signature: req.get('X-LWA-Signature'),
      body: raw
    });
    if (!check.ok && check.why === 'not set up') return res.status(503).json({ message: 'The link is not set up in the budget app.' });
    if (!check.ok) {
      console.warn(`LMS request refused (${check.why}).`);
      return res.status(401).json({ message: 'Refused.' });
    }
    let b = null;
    try {
      b = JSON.parse(raw);
    } catch (e) {
      b = null;
    }
    const good =
      b &&
      typeof b.id === 'string' &&
      /^[A-Za-z0-9-]{8,80}$/.test(b.id) &&
      KINDS.includes(b.kind) &&
      Number.isSafeInteger(b.amount) &&
      b.amount > 0 &&
      b.amount <= MAX_CENTS &&
      b.currency === 'USD' &&
      isDay(b.date) &&
      isMonth(b.month);
    if (!good) return res.status(400).json({ message: 'The pay could not be read.' });
    try {
      await IncomingPay.create({ lmsId: b.id, kind: b.kind, cents: b.amount, currency: 'USD', day: b.date, month: b.month });
      return res.json({ ok: true, status: 'received' });
    } catch (e) {
      if (e && e.code === 11000) return res.json({ ok: true, status: 'already_received' });
      throw e;
    }
  });

  return router;
};

module.exports = { webhookRoutes };
