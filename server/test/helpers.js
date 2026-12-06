// Helpers for the tests that need a database: an in-memory MongoDB on this computer only, the same approved
// version as the LMS tests (7.0.14, already in C:\Users\Ayman\.cache\mongodb-binaries). Never downloaded here:
// without it, these tests are skipped. Login codes are caught instead of being sent.
process.env.MONGOMS_RUNTIME_DOWNLOAD = 'false';
process.env.NODE_ENV = 'test';
delete process.env.MONGO_URI;

const mongoose = require('mongoose');
const { createApp } = require('../app');
const { User } = require('../models/auth');
const { hashPassword } = require('../lib/auth');

let MMS = null;
try {
  MMS = require('mongodb-memory-server-core'); // eslint-disable-line global-require
} catch (e) {
  MMS = null;
}
const SKIP = MMS ? false : 'needs the test database package (mongodb-memory-server-core)';

const MONGO_VERSION = '7.0.14';
const EMAIL = 'me@budget.test';
const PASSWORD = 'tests only, not a real password';

let mongod = null;
let server = null;
let base = '';
const codes = [];

const startAll = async () => {
  mongod = await MMS.MongoMemoryServer.create({ binary: { version: MONGO_VERSION } });
  await mongoose.connect(mongod.getUri(), { dbName: 'budget_tests' });
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));
  const app = createApp({ deliverCode: async ({ code }) => codes.push(code) });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
};

const stopAll = async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
};

const clearDb = async () => {
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
};

// A browser: keeps its own cookie
const agent = () => {
  let cookie = '';
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      if (pair.slice(0, i) === 'bsid') cookie = pair.slice(i + 1) ? `bsid=${pair.slice(i + 1)}` : '';
    }
    let data = null;
    try {
      data = await res.json();
    } catch (e) {
      data = null;
    }
    return { status: res.status, data };
  };
  return {
    get: (path) => call('GET', path),
    post: (path, body = {}, headers) => call('POST', path, body, headers),
    put: (path, body = {}) => call('PUT', path, body),
    hasCookie: () => !!cookie
  };
};

const makeUser = async () => User.create({ email: EMAIL, passwordHash: await hashPassword(PASSWORD) });

const loggedIn = async () => {
  if (!(await User.exists({ email: EMAIL }))) await makeUser();
  const a = agent();
  const r = await a.post('/api/auth/login', { email: EMAIL, password: PASSWORD });
  const v = await a.post('/api/auth/verify', { pending: r.data.pending, code: codes[codes.length - 1] });
  if (v.status !== 200) throw new Error(`login failed: ${JSON.stringify(v.data)}`);
  return a;
};

module.exports = { SKIP, EMAIL, PASSWORD, codes, startAll, stopAll, clearDb, agent, makeUser, loggedIn, baseUrl: () => base };
