// History: one month at a time (newest first), for all the envelopes or one. Tap an entry to see where the money
// went, and to undo it.
import React, { useEffect, useState } from 'react';
import { get } from '../api';
import { go } from '../nav';
import { formatEgp, formatUsd } from '../money';
import { dayLabel, monthAdd, monthDiff, monthLabel } from '../months';
import { Card, Chip, EnvelopeSelect, Loading, Notice } from '../ui';
import TxnModal, { TYPE_LABEL, signed } from '../forms/TxnModal';

// +1: money in, −1: money out, 0: moved between envelopes
const SIGN = { opening: 1, income: 1, expense: -1, bill_payment: -1, project_payment: -1, transfer: 0 };
const signOf = (t) => (t.type === 'reversal' ? -(SIGN[t.undoes] || 0) : SIGN[t.type] || 0);

export default function History({ state, params, reload, notify }) {
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.month || '') ? params.month : state.month;
  const envelope = state.envelopes.some((e) => e.id === params.envelope) ? params.envelope : '';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    setData(null);
    setError('');
    get(`/txns?month=${month}${envelope ? `&envelope=${envelope}` : ''}`)
      .then((r) => live && setData(r))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [month, envelope, version]);

  const show = (m, env) => {
    const q = new URLSearchParams();
    if (m !== state.month) q.set('month', m);
    if (env) q.set('envelope', env);
    const text = q.toString();
    go(`history${text ? `?${text}` : ''}`);
  };

  // What one entry did: to the chosen envelope, or in all
  const amountOf = (t) => {
    if (envelope) {
      const n = t.lines.filter((l) => l.envelope === envelope).reduce((s, l) => s + l.piasters, 0);
      return { text: signed(n), tone: n > 0 ? 'b-green' : '' };
    }
    const sign = signOf(t);
    if (sign > 0) return { text: `+${formatEgp(t.amountPiasters)}`, tone: 'b-green' };
    if (sign < 0) return { text: formatEgp(-t.amountPiasters), tone: '' };
    return { text: formatEgp(t.amountPiasters), tone: 'b-muted' };
  };

  // The month in short (undone entries and their undos left out)
  const counted = data ? data.txns.filter((t) => !t.undone && t.type !== 'reversal') : [];
  const sumOf = (types) => counted.filter((t) => types.includes(t.type)).reduce((s, t) => s + t.amountPiasters, 0);
  const oneGo = counted.flatMap((t) => t.lines.filter((l) => l.step === 'one_go')).reduce((s, l) => s - l.piasters, 0);
  const envIn = envelope ? counted.flatMap((t) => t.lines.filter((l) => l.envelope === envelope && l.piasters > 0)).reduce((s, l) => s + l.piasters, 0) : 0;
  const envOut = envelope ? counted.flatMap((t) => t.lines.filter((l) => l.envelope === envelope && l.piasters < 0)).reduce((s, l) => s - l.piasters, 0) : 0;

  return (
    <>
      <div className="b-page-head">
        <div>
          <div className="b-eyebrow">History</div>
          <h1 className="b-page-title">{monthLabel(month)}</h1>
        </div>
        <div className="b-filters">
          <div className="b-monthpick">
            <button type="button" aria-label="The month before" onClick={() => show(monthAdd(month, -1), envelope)}>
              ‹
            </button>
            <span className="b-monthpick-label">{monthLabel(month)}</span>
            <button type="button" aria-label="The month after" onClick={() => show(monthAdd(month, 1), envelope)} disabled={monthDiff(month, state.month) <= 0}>
              ›
            </button>
          </div>
          <EnvelopeSelect envelopes={state.envelopes} value={envelope} onChange={(v) => show(month, v)} placeholder="All envelopes" />
        </div>
      </div>

      {data && counted.length > 0 && (
        <Card>
          <div className="b-hero-parts" style={{ marginTop: 0 }}>
            {envelope ? (
              <>
                <span>
                  In <strong className="b-num">{formatEgp(envIn)}</strong>
                </span>
                <span>
                  Out <strong className="b-num">{formatEgp(envOut)}</strong>
                </span>
              </>
            ) : (
              <>
                <span>
                  Income <strong className="b-num">{formatEgp(sumOf(['income']))}</strong>
                </span>
                <span>
                  Spent <strong className="b-num">{formatEgp(sumOf(['expense']) + oneGo)}</strong>
                </span>
                <span>
                  Bills paid <strong className="b-num">{formatEgp(sumOf(['bill_payment']))}</strong>
                </span>
                <span>
                  Projects <strong className="b-num">{formatEgp(sumOf(['project_payment']))}</strong>
                </span>
              </>
            )}
          </div>
        </Card>
      )}

      <Card>
        {error && <Notice tone="red">{error}</Notice>}
        {!data && !error && <Loading />}
        {data && !data.txns.length && <div className="b-empty">Nothing in {monthLabel(month)}.</div>}
        {data && data.txns.length > 0 && (
          <div className="b-list">
            {data.txns.map((t) => {
              const a = amountOf(t);
              return (
                <div
                  key={t.id}
                  className={`b-item b-txn${t.undone ? ' is-undone' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => setOpen(t)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setOpen(t);
                    }
                  }}
                >
                  <div className="b-item-main">
                    <span className="b-item-title">{t.description}</span>
                    <span className="b-sub">
                      {dayLabel(t.day)} · {TYPE_LABEL[t.type]}
                      {t.currency === 'USD' ? ` · ${formatUsd(t.originalAmount)} at ${t.rate}` : ''}
                    </span>
                  </div>
                  <div className="b-item-side">
                    {t.undone && <Chip tone="red">Undone</Chip>}
                    <span className={`b-num ${a.tone}`}>{a.text}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {open && (
        <TxnModal
          txn={open}
          onClose={() => setOpen(null)}
          onUndone={async (message) => {
            setOpen(null);
            notify(message);
            setVersion((v) => v + 1);
            await reload();
          }}
        />
      )}
    </>
  );
}
