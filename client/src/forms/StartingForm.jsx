// The starting point (new in plan 3k): what is in each envelope today, and what is already set aside for each
// bill's next payment. Saved once; to type it again, undo it in History first.
import React, { useState } from 'react';
import { formatEgp, parseAmount } from '../money';
import { monthLabel } from '../months';
import { Button, Field, Notice } from '../ui';

export default function StartingForm({ state, submitLabel, onSubmit, children }) {
  const [envelopes, setEnvelopes] = useState({});
  const [bills, setBills] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const openBills = state.bills.filter((b) => b.active && b.status.state !== 'done');

  const texts = [...Object.values(envelopes), ...Object.values(bills)].filter((t) => String(t).trim() !== '');
  const bad = texts.some((t) => parseAmount(t) === null);
  const total = texts.reduce((s, t) => s + (parseAmount(t) || 0), 0);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSubmit({ envelopes, bills, any: total > 0 });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="b-form" onSubmit={submit}>
      <div>
        <div className="b-group-title">In each envelope today</div>
        <div className="b-env-grid" style={{ marginTop: 8 }}>
          {state.envelopes.map((env) => (
            <Field
              key={env.id}
              label={
                <span className="b-line-name" style={{ '--env': env.colour }}>
                  <span className="b-dot" />
                  {env.name}
                </span>
              }
            >
              <input
                inputMode="decimal"
                value={envelopes[env.id] || ''}
                onChange={(e) => setEnvelopes({ ...envelopes, [env.id]: e.target.value })}
                placeholder="0"
                disabled={busy}
              />
            </Field>
          ))}
        </div>
      </div>
      {openBills.length > 0 && (
        <div>
          <div className="b-group-title">Already set aside for a bill's next payment</div>
          <div className="b-env-grid" style={{ marginTop: 8 }}>
            {openBills.map((b) => (
              <Field key={b.id} label={`${b.name} (${monthLabel(b.status.due)}: ${formatEgp(b.status.amount)})`}>
                <input
                  inputMode="decimal"
                  value={bills[b.id] || ''}
                  onChange={(e) => setBills({ ...bills, [b.id]: e.target.value })}
                  placeholder="0"
                  disabled={busy}
                />
              </Field>
            ))}
          </div>
        </div>
      )}
      <div className="b-total-line">
        <span>Starting money</span>
        <span className="b-num">{bad ? 'Check the amounts' : formatEgp(total)}</span>
      </div>
      {error && <Notice tone="red">{error}</Notice>}
      <div className="b-actions">
        {children}
        <Button kind="primary" type="submit" disabled={busy || bad}>
          {busy ? 'Saving…' : submitLabel}
        </Button>
      </div>
    </form>
  );
}
