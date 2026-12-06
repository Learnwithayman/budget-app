// Talks to the server (same address, so the login cookie goes along). A 401 sends the app back to the login.
export class ApiError extends Error {
  constructor(status, data) {
    super((data && data.message) || 'Something went wrong. Try again.');
    this.status = status;
    this.data = data || {};
  }
}

let onLoggedOut = () => {};
export const setOnLoggedOut = (fn) => {
  onLoggedOut = fn;
};

const call = async (method, path, body) => {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch (e) {
    throw new ApiError(0, { message: 'No connection. Check the internet and try again.' });
  }
  let data = null;
  try {
    data = await res.json();
  } catch (e) {
    data = null;
  }
  if (res.status === 401 && !path.startsWith('/auth/')) onLoggedOut();
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
};

export const get = (path) => call('GET', path);
export const post = (path, body = {}) => call('POST', path, body);
export const put = (path, body = {}) => call('PUT', path, body);
