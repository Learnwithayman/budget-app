// How a login code reaches Ayman (Q8, plan 3m).
// - Live, and in the two-app demo (Phase 4, 6 Dec): through the LMS, which sends it on WhatsApp to the owner code
//   group as a secret message. The request is signed with BUDGET_CODE_SECRET (lib/link.js); the LMS refuses anything
//   else, and sends at most 10 codes an hour.
// - On this computer without the LMS (the demo and tests): it is printed in the terminal.
// If it cannot be sent, the login screen says so; a backup code still works.
const { lmsUrl, secretOf, signedHeaders } = require('./link');

const TIMEOUT_MS = 20 * 1000;

const failed = (status, message) => Object.assign(new Error(message), { status });

const fetchPost = async (url, body, headers) => {
  const r = await fetch(url, { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
  return { status: r.status };
};

// purpose: 'login' or 'set_password' (the first-time "Set your password")
const makeDeliverCode = ({ post = fetchPost } = {}) => async ({ code, purpose = 'login' }) => {
  const url = lmsUrl();
  const secret = secretOf('BUDGET_CODE_SECRET');
  if (url && secret) {
    const body = JSON.stringify({ purpose, code });
    let r;
    try {
      r = await post(`${url}/api/budget-link/code`, body, signedHeaders(secret, body));
    } catch (e) {
      throw failed(503, 'The code could not be sent: the LMS did not answer. Try again in a minute, or use a backup code.');
    }
    if (r.status === 429) throw failed(429, 'Too many codes this hour. Wait a little, or use a backup code.');
    if (r.status < 200 || r.status >= 300) throw failed(503, `The code could not be sent (the LMS answered ${r.status}). Use a backup code.`);
    return;
  }
  if (process.env.NODE_ENV === 'production') {
    throw failed(503, 'The code cannot be sent: the link to the LMS is not set up yet. Use a backup code.');
  }
  console.log(`\n🔐 Budget app ${purpose === 'set_password' ? 'password' : 'login'} code: ${code}  (lasts 5 minutes)\n`);
};

module.exports = { makeDeliverCode };
