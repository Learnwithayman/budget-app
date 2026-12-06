// The app's routes (all need a logged-in device). The counting is done here on the server; the screens only show it.
const express = require('express');
const L = require('../lib/ledger');
const C = require('../lib/config');
const S = require('../lib/state');
const I = require('../lib/incoming');

const sent = (res, result, message) => {
  const out = { message: result && result.already ? 'Already saved.' : message };
  if (result && result.txn) out.id = String(result.txn._id);
  res.json(out);
};

const apiRoutes = () => {
  const router = express.Router();
  const body = (req) => req.body || {};

  router.get('/state', async (req, res) => res.json(await S.getState()));
  router.get('/txns', async (req, res) => res.json(await S.listTxns(req.query)));

  // setup and settings
  router.put('/envelopes', async (req, res) => {
    const r = await C.saveEnvelopes(body(req));
    res.json({ message: r.removed.length ? `Saved. Removed: ${r.removed.join(', ')}.` : 'Saved.' });
  });
  router.post('/projects', async (req, res) => {
    await C.createProject(body(req));
    res.json({ message: 'Project added.' });
  });
  router.put('/projects/:id', async (req, res) => {
    await C.updateProject(req.params.id, body(req));
    res.json({ message: 'Saved.' });
  });
  router.post('/bills', async (req, res) => {
    await C.createBill(body(req));
    res.json({ message: 'Bill added.' });
  });
  router.put('/bills/:id', async (req, res) => {
    await C.updateBill(req.params.id, body(req));
    res.json({ message: 'Saved.' });
  });
  router.post('/bills/:id/amount', async (req, res) => {
    await C.setBillAmount(req.params.id, body(req));
    res.json({ message: 'New amount saved.' });
  });
  router.post('/bills/:id/stop', async (req, res) => {
    const r = await C.stopBill(req.params.id, body(req));
    res.json({ message: `${r.stopped} stopped.` });
  });
  router.post('/setup/starting', async (req, res) => sent(res, await L.setStarting(body(req)), 'Starting point saved.'));
  router.post('/setup/done', async (req, res) => {
    await C.finishSetup();
    res.json({ message: 'All set.' });
  });

  // money
  router.post('/income/preview', async (req, res) => res.json(await L.previewIncome(body(req))));
  router.post('/income', async (req, res) => sent(res, await L.addIncome(body(req)), 'Income saved and split.'));
  router.post('/spend', async (req, res) => {
    const r = await L.spend(body(req));
    sent(res, r, r.cover ? 'Money moved in, and the spending saved.' : 'Spending saved.');
  });
  router.post('/move', async (req, res) => sent(res, await L.move(body(req)), 'Money moved.'));
  router.post('/bills/:id/pay', async (req, res) => sent(res, await L.payBill(req.params.id, body(req)), 'Marked Paid.'));
  router.post('/projects/:id/pay', async (req, res) => sent(res, await L.payProject(req.params.id, body(req)), 'Payment saved.'));
  router.post('/txns/:id/undo', async (req, res) => sent(res, await L.reverse(req.params.id, body(req)), 'Undone.'));

  // Phase 4: owner's pay and bonuses from the LMS, waiting for the rate
  router.post('/incoming/:id/preview', async (req, res) => res.json(await I.previewIncoming(req.params.id, body(req))));
  router.post('/incoming/:id/split', async (req, res) => sent(res, await I.splitIncoming(req.params.id, body(req)), 'Saved as income and split.'));
  router.post('/incoming/:id/ignore', async (req, res) => {
    const r = await I.ignoreIncoming(req.params.id, body(req));
    res.json({ message: `${r.ignored}: ignored.` });
  });

  return router;
};

module.exports = { apiRoutes };
