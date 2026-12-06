// The envelopes: each one is filled with an amount a month, or a percentage of what is left after the bills and the
// amounts (Q9: "amounts first, then percentages"). In the first-time setup the percentages for the rest follow the
// suggested split, rescaled to 100%, until Ayman types one himself. Spending (P3-1): "goes out in one go" or
// "I type what I spend".
import React, { useEffect, useMemo, useState } from 'react';
import { put } from '../api';
import { parseAmount, parsePercent, percentText, splitProportional, toInput } from '../money';
import { Button, Choice, Notice } from '../ui';

// The suggested split of what is left after the bills (Q9)
const SUGGESTED = { living: 3000, shield: 1500, engine: 1500, projects: 1500, family: 800, health: 500, giving: 500, learning: 500, fun: 200 };

const fromState = (envelopes) =>
  envelopes.map((e) => ({
    id: e.id,
    key: e.key,
    name: e.name,
    colour: e.colour,
    fill: e.fill,
    fixed: e.fill === 'fixed' ? toInput(e.fixedPiasters) : '',
    percent: e.fill === 'percent' ? percentText(e.percentBp) : '',
    spending: e.spending,
    projectSource: e.projectSource,
    touched: false
  }));

// The percentages Ayman did not type himself share what is left of 100% by the suggested split
const shareTheRest = (rows) => {
  const percentRows = rows.filter((r) => r.fill === 'percent');
  const typed = percentRows.filter((r) => r.touched);
  const free = percentRows.filter((r) => !r.touched);
  if (!free.length) return rows;
  const used = typed.reduce((s, r) => s + (parsePercent(r.percent) || 0), 0);
  const left = Math.max(0, 10000 - used);
  let weights = free.map((r) => SUGGESTED[r.key] || 0);
  if (weights.every((w) => w === 0)) weights = free.map(() => 1);
  const parts = splitProportional(left, weights);
  const byRow = new Map(free.map((r, i) => [r, percentText(parts[i])]));
  return rows.map((r) => (byRow.has(r) ? { ...r, percent: byRow.get(r) } : r));
};

export default function EnvelopesForm({ envelopes, setupMode = false, onSaved, notify, saveLabel = 'Save envelopes' }) {
  const [rows, setRows] = useState(() => fromState(envelopes));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Start again from the saved envelopes only when they changed (not when a balance changed), so typing here is
  // not lost when something else on the page is saved
  const saved = JSON.stringify(envelopes.map((e) => [e.id, e.name, e.colour, e.fill, e.fixedPiasters, e.percentBp, e.spending]));
  useEffect(() => {
    setRows(fromState(envelopes));
  }, [saved]);

  const change = (i, patch, auto = setupMode) => {
    setRows((old) => {
      const next = old.map((r, j) => (j === i ? { ...r, ...patch } : r));
      return auto ? shareTheRest(next) : next;
    });
  };

  const moveRow = (i, d) => {
    setRows((old) => {
      const next = [...old];
      const [r] = next.splice(i, 1);
      next.splice(i + d, 0, r);
      return next;
    });
  };

  const total = useMemo(() => rows.filter((r) => r.fill === 'percent').reduce((s, r) => s + (parsePercent(r.percent) || 0), 0), [rows]);
  const fixedTotal = useMemo(() => rows.filter((r) => r.fill === 'fixed').reduce((s, r) => s + (parseAmount(r.fixed) || 0), 0), [rows]);

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await put('/envelopes', {
        envelopes: rows.map((row) => ({ id: row.id, name: row.name, colour: row.colour, fill: row.fill, fixed: row.fixed, percent: row.percent, spending: row.spending }))
      });
      if (notify) notify(r.message);
      if (onSaved) await onSaved();
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  };

  return (
    <div className="b-form">
      <div className="b-env-rows">
        {rows.map((r, i) => (
          <div className="b-env-row" key={r.id || `new-${i}`} style={{ '--env': r.colour || '#8A9690' }}>
            <span className="b-dot" aria-hidden="true" />
            <input aria-label="Envelope name" value={r.name} onChange={(e) => change(i, { name: e.target.value }, false)} placeholder="Name" maxLength={40} disabled={busy} />
            <div className="b-env-fill">
              <Choice
                small
                value={r.fill}
                onChange={(fill) => change(i, { fill, touched: false, percent: fill === 'percent' ? r.percent || '0' : '', fixed: fill === 'fixed' ? r.fixed : '' })}
                options={[
                  { value: 'fixed', label: 'Amount a month' },
                  { value: 'percent', label: '% of the rest' }
                ]}
                disabled={busy}
              />
            </div>
            <div className="b-env-value">
              {r.fill === 'fixed' ? (
                <input aria-label={`${r.name}: EGP a month`} inputMode="decimal" value={r.fixed} onChange={(e) => change(i, { fixed: e.target.value }, false)} placeholder="EGP a month" disabled={busy} />
              ) : (
                <input aria-label={`${r.name}: percent`} inputMode="decimal" value={r.percent} onChange={(e) => change(i, { percent: e.target.value, touched: true })} placeholder="%" disabled={busy} />
              )}
            </div>
            <div className="b-env-spend">
              <Choice
                small
                value={r.spending}
                onChange={(spending) => change(i, { spending }, false)}
                options={[
                  { value: 'one_go', label: 'Out in one go' },
                  { value: 'typed', label: 'I type spending' }
                ]}
                disabled={busy}
              />
            </div>
            <div className="b-row-tools">
              <button type="button" className="b-icon-btn" aria-label={`Move ${r.name} up`} onClick={() => moveRow(i, -1)} disabled={busy || i === 0}>
                ↑
              </button>
              <button type="button" className="b-icon-btn" aria-label={`Move ${r.name} down`} onClick={() => moveRow(i, 1)} disabled={busy || i === rows.length - 1}>
                ↓
              </button>
              <button
                type="button"
                className="b-icon-btn"
                aria-label={`Remove ${r.name}`}
                title={r.projectSource ? 'Projects are paid from it, so it stays (you can rename it)' : 'Remove (only when it is empty)'}
                onClick={() => setRows((old) => (setupMode ? shareTheRest(old.filter((_, j) => j !== i)) : old.filter((_, j) => j !== i)))}
                disabled={busy || r.projectSource}
              >
                ✕
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="b-total-line">
        <span>
          Percentages: <span className={total === 10000 ? 'b-green' : 'b-red'}>{percentText(total)}%</span>
          {total === 10000 ? ' ✓' : ' (they must total 100%)'}
        </span>
        <span className="b-muted b-small">Amounts a month: {fixedTotal ? `EGP ${(fixedTotal / 100).toLocaleString('en-US')}` : 'none'}</span>
      </div>

      <div className="b-small b-muted">
        Each income fills your bills first, then the envelopes with an amount (in this order), then shares the rest by the percentages.
        {' '}"Out in one go": its share counts as spent as soon as the money arrives (you move it to your card or cash).
      </div>

      {error && <Notice tone="red">{error}</Notice>}
      <div className="b-actions">
        <Button
          onClick={() => setRows((old) => [...old, { id: null, key: '', name: '', colour: '', fill: 'percent', fixed: '', percent: '0', spending: 'typed', projectSource: false, touched: true }])}
          disabled={busy}
        >
          Add an envelope
        </Button>
        {!setupMode && (
          <Button onClick={() => setRows((old) => shareTheRest(old.map((r) => ({ ...r, touched: false }))))} disabled={busy}>
            Use the suggested split for the %
          </Button>
        )}
        <Button kind="primary" onClick={save} disabled={busy}>
          {busy ? 'Saving…' : saveLabel}
        </Button>
      </div>
    </div>
  );
}
