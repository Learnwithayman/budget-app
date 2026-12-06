// The app: the login, then the first-time setup, then Home / History / Settings (simple #/ links, so the phone's
// Back button works). On the free server plan the app may be asleep: the first open can take up to a minute.
import React, { useCallback, useEffect, useState } from 'react';
import { get, post, setOnLoggedOut } from './api';
import { go, readRoute } from './nav';
import { Loading } from './ui';
import Login from './screens/Login';
import Setup from './screens/Setup';
import Home from './screens/Home';
import History from './screens/History';
import Settings from './screens/Settings';

const NAV = [
  { page: 'home', label: 'Home' },
  { page: 'history', label: 'History' },
  { page: 'settings', label: 'Settings' }
];

export default function App() {
  const [me, setMe] = useState(undefined); // undefined = checking, null = logged out
  const [slow, setSlow] = useState(false);
  const [state, setState] = useState(null);
  const [stateError, setStateError] = useState('');
  const [route, setRoute] = useState(readRoute());
  const [toast, setToast] = useState(null);

  useEffect(() => {
    setOnLoggedOut(() => setMe(null));
    const timer = setTimeout(() => setSlow(true), 3000);
    get('/auth/me')
      .then((r) => setMe(r))
      .catch(() => setMe(null))
      .finally(() => clearTimeout(timer));
    const onHash = () => {
      setRoute(readRoute());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const reload = useCallback(async () => {
    try {
      setStateError('');
      setState(await get('/state'));
    } catch (e) {
      if (e.status !== 401) setStateError(e.message);
    }
  }, []);

  useEffect(() => {
    if (me) reload();
  }, [me, reload]);

  const notify = useCallback((text, tone = 'green') => {
    setToast({ text, tone, at: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const logout = async () => {
    try {
      await post('/auth/logout');
    } finally {
      setMe(null);
      setState(null);
      go('');
    }
  };

  if (me === undefined) {
    return <Loading text={slow ? 'Waking up the app… the first open can take up to a minute.' : 'Loading…'} />;
  }
  if (me === null) return <Login onIn={(r) => setMe(r)} />;

  let body;
  if (!state) {
    body = stateError ? <div className="b-notice b-notice-red">{stateError}</div> : <Loading />;
  } else if (!state.setupDone) {
    body = <Setup state={state} reload={reload} notify={notify} />;
  } else if (route.page === 'history') {
    body = <History state={state} params={route.params} reload={reload} notify={notify} />;
  } else if (route.page === 'settings') {
    body = <Settings state={state} reload={reload} notify={notify} logout={logout} email={me.email} />;
  } else {
    body = <Home state={state} reload={reload} notify={notify} />;
  }

  return (
    <div>
      <header className="b-topbar">
        <div className="b-topbar-inner">
          <div className="b-topbar-row">
            <div className="b-brand">
              <span className="b-brand-name">My Money</span>
              <span className="b-brand-tag">Personal</span>
            </div>
            <button type="button" className="b-btn b-btn-ghost b-btn-small" onClick={logout}>
              Log out
            </button>
          </div>
          {state && state.setupDone ? (
            <nav className="b-nav" aria-label="Pages">
              {NAV.map((n) => (
                <a key={n.page} href={`#/${n.page === 'home' ? '' : n.page}`} className={route.page === n.page ? 'is-active' : ''}>
                  {n.label}
                </a>
              ))}
            </nav>
          ) : (
            <div style={{ height: 10 }} />
          )}
        </div>
      </header>
      <main className="b-main">{body}</main>
      {toast && (
        <div className="b-toast" role="status" style={toast.tone === 'red' ? { borderColor: 'rgba(229, 103, 95, 0.6)' } : undefined}>
          {toast.text}
        </div>
      )}
    </div>
  );
}
