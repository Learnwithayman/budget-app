// Login (Q8): email + password, then the 6-digit code (or a backup code). This device then stays logged in until
// Log out (Q8b).
// Phase 4 (6 Dec, plan 3m): while the app has no account yet, "Set your password" instead: only the email set on
// Render works, confirmed by the WhatsApp code; then the 10 backup codes are shown once.
import React, { useEffect, useState } from 'react';
import { get, post } from '../api';
import { Button, Card, Field, Notice } from '../ui';
import BackupCodes from '../forms/BackupCodes';

const MIN_PASSWORD = 12;

// The first time: email + new password → WhatsApp code → backup codes → in
function FirstTime({ onIn, onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [pending, setPending] = useState('');
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(true);
  const [code, setCode] = useState('');
  const [backupCodes, setBackupCodes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const start = async (e) => {
    e.preventDefault();
    if (password !== again) {
      setError('The two passwords are not the same.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const r = await post('/auth/first-time/start', { email, password });
      setPending(r.pending);
      setMessage(r.message);
      setSent(r.sent !== false);
      setPassword('');
      setAgain('');
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  const verify = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await post('/auth/first-time/verify', { pending, code });
      setBackupCodes(r.backupCodes || []);
    } catch (err) {
      setError(err.message);
      if ((err.status === 401 || err.status === 429) && /expired|again/i.test(err.message)) setPending('');
    }
    setBusy(false);
  };

  const done = async () => {
    setBusy(true);
    try {
      onIn(await get('/auth/me'));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  if (backupCodes) {
    return (
      <div className="b-form">
        <Notice tone="green">Your password is set and this device is logged in.</Notice>
        <p className="b-lead" style={{ margin: 0 }}>
          Save these 10 backup codes now, somewhere safe (not in this phone only). Each works once, on a day the WhatsApp code
          cannot come. They are shown only this time.
        </p>
        <BackupCodes codes={backupCodes} />
        {error && <Notice tone="red">{error}</Notice>}
        <Button kind="primary" block onClick={done} disabled={busy}>
          I saved them
        </Button>
      </div>
    );
  }

  if (pending) {
    return (
      <form className="b-form" onSubmit={verify}>
        <Notice tone={sent ? 'green' : 'gold'}>{message}</Notice>
        <Field label="6-digit code">
          <input
            className="b-code-input"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            disabled={busy}
            autoFocus
          />
        </Field>
        {error && <Notice tone="red">{error}</Notice>}
        <Button kind="primary" type="submit" block disabled={busy || code.length !== 6}>
          {busy ? 'Checking…' : 'Set my password'}
        </Button>
        <div className="b-actions">
          <Button kind="link" onClick={() => { setPending(''); setCode(''); setError(''); }} disabled={busy}>
            Start again
          </Button>
        </div>
      </form>
    );
  }

  return (
    <form className="b-form" onSubmit={start}>
      <Notice>This app has no account yet. Set your password: only your email works, and a code comes on WhatsApp.</Notice>
      <Field label="Email">
        <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy} autoFocus />
      </Field>
      <Field label="New password" hint={`At least ${MIN_PASSWORD} characters.`}>
        <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} />
      </Field>
      <Field label="The same password again">
        <input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} disabled={busy} />
      </Field>
      {error && <Notice tone="red">{error}</Notice>}
      <Button kind="primary" type="submit" block disabled={busy || !email || password.length < MIN_PASSWORD || !again}>
        {busy ? 'Sending the code…' : 'Next'}
      </Button>
      <div className="b-actions">
        <Button kind="link" onClick={onLogin} disabled={busy}>
          I already have a password
        </Button>
      </div>
    </form>
  );
}

export default function Login({ onIn }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState('');
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(true);
  const [code, setCode] = useState('');
  const [useBackup, setUseBackup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [firstTime, setFirstTime] = useState(false);

  // Phase 4: no account yet → "Set your password" first
  useEffect(() => {
    let live = true;
    get('/auth/first-time')
      .then((r) => {
        if (live) setFirstTime(!!(r && r.open));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const start = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await post('/auth/login', { email, password });
      setPending(r.pending);
      setMessage(r.message);
      setSent(r.sent !== false);
      setPassword('');
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  const verify = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post('/auth/verify', useBackup ? { pending, backupCode: code } : { pending, code });
      onIn(await get('/auth/me'));
      return;
    } catch (err) {
      setError(err.message);
      if ((err.status === 401 || err.status === 429) && /expired|again/i.test(err.message)) setPending('');
    }
    setBusy(false);
  };

  return (
    <div className="b-login">
      <div className="b-login-box">
        <div className="b-login-head">
          <div className="b-eyebrow">Personal</div>
          <h1 className="b-login-title">
            My <em>Money</em>
          </h1>
        </div>
        <Card>
          {firstTime ? (
            <FirstTime onIn={onIn} onLogin={() => setFirstTime(false)} />
          ) : !pending ? (
            <form className="b-form" onSubmit={start}>
              <Field label="Email">
                <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy} autoFocus />
              </Field>
              <Field label="Password">
                <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} />
              </Field>
              {error && <Notice tone="red">{error}</Notice>}
              <Button kind="primary" type="submit" block disabled={busy || !email || !password}>
                {busy ? 'Checking…' : 'Next'}
              </Button>
            </form>
          ) : (
            <form className="b-form" onSubmit={verify}>
              <Notice tone={sent ? 'green' : 'gold'}>{message}</Notice>
              <Field label={useBackup ? 'Backup code' : '6-digit code'}>
                {useBackup ? (
                  <input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" disabled={busy} autoFocus placeholder="xxxxx-xxxxx" />
                ) : (
                  <input
                    className="b-code-input"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                    disabled={busy}
                    autoFocus
                  />
                )}
              </Field>
              {error && <Notice tone="red">{error}</Notice>}
              <Button kind="primary" type="submit" block disabled={busy || (!useBackup && code.length !== 6) || (useBackup && !code)}>
                {busy ? 'Checking…' : 'Log in'}
              </Button>
              <div className="b-actions" style={{ justifyContent: 'space-between' }}>
                <Button kind="link" onClick={() => { setUseBackup(!useBackup); setCode(''); setError(''); }} disabled={busy}>
                  {useBackup ? 'Use the 6-digit code' : 'Use a backup code'}
                </Button>
                <Button kind="link" onClick={() => { setPending(''); setCode(''); setError(''); }} disabled={busy}>
                  Start again
                </Button>
              </div>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
