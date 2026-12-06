// Starts the live app (Phase 5): the database from MONGO_URI, the screens from client/dist.
// Secrets live only in the hosting settings (Render), never in code: MONGO_URI and APP_SECRET.
// Phase 4 (the link with the LMS): OWNER_EMAIL (the only email that can set the first password), LMS_URL, and the two
// shared secrets LWA_WEBHOOK_SECRET (owner's pay from the LMS) and BUDGET_CODE_SECRET (codes through the LMS).
const path = require('path');
const mongoose = require('mongoose');
const { createApp } = require('./app');
const { makeDeliverCode } = require('./lib/deliver');

const start = async () => {
  const { MONGO_URI, APP_SECRET } = process.env;
  if (!MONGO_URI) throw new Error('MONGO_URI is not set.');
  if (process.env.NODE_ENV === 'production' && !APP_SECRET) throw new Error('APP_SECRET is not set.');
  await mongoose.connect(MONGO_URI);
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));
  const app = createApp({ deliverCode: makeDeliverCode(), clientDir: path.join(__dirname, '..', 'client', 'dist') });
  const port = Number(process.env.PORT) || 5056;
  app.listen(port, () => console.log(`Budget app on port ${port}`));
  const missing = ['OWNER_EMAIL', 'LMS_URL', 'LWA_WEBHOOK_SECRET', 'BUDGET_CODE_SECRET'].filter((name) => !process.env[name]);
  if (missing.length) console.warn(`The link with the LMS is not fully set up (missing: ${missing.join(', ')}).`);
};

start().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
