// Settings: the envelopes, bills and installments, projects, the starting money, and this device.
// Phase 4 (6 Dec): the backup codes (how many are left, "Make new backup codes").
import React, { useCallback, useEffect, useState } from 'react';
import { get, post } from '../api';
import { newRequestId } from '../money';
import { Button, Card, Notice } from '../ui';
import EnvelopesForm from '../forms/EnvelopesForm';
import BillsForm from '../forms/BillsForm';
import ProjectsForm from '../forms/ProjectsForm';
import StartingForm from '../forms/StartingForm';
import BackupCodes from '../forms/BackupCodes';

// Phase 4: backup codes, for a day the WhatsApp code cannot come. New ones are shown once; the old ones stop working.
function BackupCard({ notify }) {
  const [left, setLeft] = useState(null);
  const [asking, setAsking] = useState(false);
  const [codes, setCodes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setLeft((await get('/auth/backup-codes')).left);
    } catch (e) {
      setLeft(null);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const make = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await post('/auth/backup-codes');
      setCodes(r.backupCodes);
      setAsking(false);
      notify(r.message);
      load();
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  };

  return (
    <Card title="Backup codes">
      <div className="b-form">
        <div className="b-small b-muted">
          For a day the WhatsApp code cannot come. Each works once.{left === null ? '' : ` ${left} of 10 left.`}
        </div>
        {codes ? (
          <>
            <Notice tone="green">Your new backup codes. Save them now: they are shown only this time. The old ones no longer work.</Notice>
            <BackupCodes codes={codes} />
            <div className="b-actions">
              <Button onClick={() => setCodes(null)}>I saved them</Button>
            </div>
          </>
        ) : asking ? (
          <>
            <Notice>Make 10 new backup codes? The old ones stop working.</Notice>
            {error && <Notice tone="red">{error}</Notice>}
            <div className="b-actions">
              <Button kind="ghost" onClick={() => setAsking(false)} disabled={busy}>
                Cancel
              </Button>
              <Button kind="primary" onClick={make} disabled={busy}>
                {busy ? 'Making…' : 'Make new codes'}
              </Button>
            </div>
          </>
        ) : (
          <div className="b-actions">
            <Button onClick={() => setAsking(true)}>Make new backup codes</Button>
          </div>
        )}
      </div>
    </Card>
  );
}

export default function Settings({ state, reload, notify, logout, email }) {
  const saveStarting = async ({ envelopes, bills, any }) => {
    if (!any) throw new Error('Type at least one amount.');
    const r = await post('/setup/starting', { envelopes, bills, requestId: newRequestId() });
    notify(r.message);
    await reload();
  };

  return (
    <>
      <div className="b-page-head">
        <div>
          <div className="b-eyebrow">Settings</div>
          <h1 className="b-page-title">Your setup</h1>
        </div>
      </div>

      <Card title="Envelopes">
        <EnvelopesForm envelopes={state.envelopes} notify={notify} onSaved={reload} />
      </Card>

      <Card title="Bills and installments">
        <BillsForm bills={state.bills} projects={state.projects} envelopes={state.envelopes} month={state.month} reload={reload} notify={notify} />
      </Card>

      <Card title="Projects">
        <ProjectsForm projects={state.projects} reload={reload} notify={notify} />
      </Card>

      <Card title="Starting money">
        {state.startingSaved ? (
          <div className="b-small b-muted">
            Saved. To type it again, undo the entry “Starting point” in <a href="#/history">History</a> (in the month you saved it), then
            come back here.
          </div>
        ) : (
          <>
            <Notice>No starting money is saved.</Notice>
            <div style={{ marginTop: 14 }}>
              <StartingForm state={state} submitLabel="Save the starting money" onSubmit={saveStarting} />
            </div>
          </>
        )}
      </Card>

      <BackupCard notify={notify} />

      <Card title="This device">
        <div className="b-form">
          <div className="b-small b-muted">
            Logged in as <span className="b-gold">{email}</span>. This device stays logged in until you log out.
          </div>
          <div className="b-actions">
            <Button onClick={logout}>Log out</Button>
          </div>
        </div>
      </Card>
    </>
  );
}
