// The web app: the API under /api, and (live) the built screens from client/dist. One service serves both
// (plan 5.1), so there are no cross-site problems.
const path = require('path');
const fs = require('fs');
const express = require('express');
const mongoose = require('mongoose');
const { HttpError } = require('./lib/errors');
const { authRoutes, requireSession } = require('./routes/auth');
const { apiRoutes } = require('./routes/api');
const { webhookRoutes } = require('./routes/webhooks');

const securityHeaders = (req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Cross-Origin-Opener-Policy': 'same-origin'
  });
  if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
  next();
};

// A change of money must come from this app's own page (another site cannot post here with Ayman's cookie)
const sameOriginOnly = (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const origin = req.headers.origin;
  if (origin) {
    let host = '';
    try {
      host = new URL(origin).host;
    } catch (e) {
      host = '';
    }
    if (host !== req.headers.host) return next(new HttpError(403, 'Not allowed from another site.'));
  }
  return next();
};

const createApp = ({ deliverCode, clientDir = null } = {}) => {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(securityHeaders);
  // Phase 4: the LMS sends owner's pay here, signed. Before the JSON reader: the signature is checked on the exact bytes.
  app.use('/api/webhooks', webhookRoutes());
  app.use('/api', express.json({ limit: '100kb' }));
  app.use('/api', sameOriginOnly);

  app.get('/api/health', (req, res) => res.json({ ok: true, db: mongoose.connection.readyState === 1 }));
  app.use('/api/auth', authRoutes({ deliverCode }));
  app.use('/api', requireSession, apiRoutes());
  app.use('/api', (req, res) => res.status(404).json({ message: 'Not found.' }));

  if (clientDir && fs.existsSync(path.join(clientDir, 'index.html'))) {
    app.use(express.static(clientDir, { index: false, maxAge: '1h' }));
    app.use((req, res, next) => {
      if (req.method !== 'GET') return next();
      res.set('Cache-Control', 'no-cache');
      return res.sendFile(path.join(clientDir, 'index.html'));
    });
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ message: err.message, ...(err.extra || {}) });
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ message: 'The request could not be read.' });
    if (err && (err.name === 'ValidationError' || err.name === 'CastError')) return res.status(400).json({ message: 'Something in the form is not right.' });
    if (err && err.status && err.status < 500) return res.status(err.status).json({ message: err.message });
    console.error('Budget app error:', err);
    return res.status(500).json({ message: 'Something went wrong. Try again.' });
  });

  return app;
};

module.exports = { createApp };
