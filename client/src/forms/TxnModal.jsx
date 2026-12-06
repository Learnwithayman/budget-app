// One entry of the history: where the money went, line by line, and Undo (a reversal: nothing is deleted, 5.3).
import React, { useState } from 'react';
import { post } from '../api';
import { formatEgp, formatUsd } from '../money';
import { dayLabel, monthLabel } from '../months';
import { Button, Field, Modal, Notice } from '../ui';

export const TYPE_LABEL = {
  opening: 'Starting point',
  income: 'Income',
  expense: 'Spending',
  transfer: 'Move',
  bill_payment: 'Bill paid',
  project_payment: 'Project payment',
  reversal: 'Undo'
};

const STEP_LABEL = {
  bill: 'set aside',
  fixed: 'amount a month',
  percent: 'percentage',
  one_go: 'out in one go',
  spend: 'spent',
  move: 'moved',
  pay: 'paid',
  project: 'project payment',
  start: 'starting point'
};

// +EGP 500 / −EGP 500
export const signed = (piasters) => `${piasters > 0 ? '+' : ''}${formatEgp(piasters)}`;

export default function TxnModal({ txn, onClose, onUndone }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canUndo = txn.type !== 'reversal' && !txn.undone;

  const undo = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await post(`/txns/${txn.id}/undo`, { reason });
      await onUndone(r.message);
      return;
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  };

  return (
    <Modal
      title={txn.description}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <Button kind="ghost" onClick={onClose} disabled={busy}>
            Close
          </Button>
          {canUndo && (
            <Button kind="danger" onClick={undo} disabled={busy}>
              {busy ? 'Undoing…' : 'Undo this'}
            </Button>
          )}
        </>
      }
    >
      <div className="b-form">
        <div className="b-rows">
          <div className="b-row">
            <span className="b-row-label">Date</span>
            <span className="b-row-value">{dayLabel(txn.day)}</span>
          </div>
          <div className="b-row">
            <span className="b-row-label">What</span>
            <span className="b-row-value">
              {TYPE_LABEL[txn.type]}
              {txn.undoes ? ` of a ${TYPE_LABEL[txn.undoes].toLowerCase()}` : ''}
            </span>
          </div>
          {txn.currency === 'USD' && (
            <div className="b-row">
              <span className="b-row-label">In dollars</span>
              <span className="b-row-value">
                {formatUsd(txn.originalAmount)} at {txn.rate}
              </span>
            </div>
          )}
          {txn.dueMonth && (
            <div className="b-row">
              <span className="b-row-label">The payment of</span>
              <span className="b-row-value">{monthLabel(txn.dueMonth)}</span>
            </div>
          )}
          <div className="b-row is-total">
            <span className="b-row-label">Amount</span>
            <span className="b-row-value">{formatEgp(txn.amountPiasters)}</span>
          </div>
        </div>

        <div>
          <div className="b-group-title">Where the money went</div>
          <div className="b-rows">
            {txn.lines.map((l, i) => (
              <div className="b-row" key={i} style={l.colour ? { '--env': l.colour } : undefined}>
                <span className="b-row-label">
                  {l.envelope ? <span className="b-dot" /> : null}
                  {l.envelope ? l.name : `Bill: ${l.name}${l.dueMonth ? ` (${monthLabel(l.dueMonth)})` : ''}`}
                  <span className="b-faint b-small">{STEP_LABEL[l.step] || l.step}</span>
                </span>
                <span className={`b-row-value${l.piasters > 0 ? ' b-green' : ''}`}>{signed(l.piasters)}</span>
              </div>
            ))}
          </div>
        </div>

        {txn.undone && (
          <Notice tone="red">
            Undone{txn.reason ? `: ${txn.reason}` : '.'} Its money is back where it came from.
          </Notice>
        )}
        {canUndo && (
          <Field label="Why undo it? (optional)">
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Typed the wrong amount" disabled={busy} />
          </Field>
        )}
        {error && <Notice tone="red">{error}</Notice>}
      </div>
    </Modal>
  );
}
