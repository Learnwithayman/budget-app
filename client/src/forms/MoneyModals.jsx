// The money forms (plan 3k, Part 1): Add income (see the split first), Spend, Move money, "Paid" on a bill, and a
// project payment. The server does the counting; these only send what was typed. Each form has its own request id,
// so a double tap or a retry saves once.
import React, { useState } from 'react';
import { post } from '../api';
import { egpPreview, formatEgp, formatUsd, newRequestId, parseAmount, percentText, rateText, toInput } from '../money';
import { cairoDay, dayLabel, monthLabel } from '../months';
import { Button, Choice, EnvelopeSelect, Field, FieldGroup, Modal, Money, Notice } from '../ui';

// Sends one form. A refusal keeps the form open with the message (and its details, such as "needsCover").
const useSend = (onSaved) => {
  const [requestId] = useState(newRequestId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null); // { message, data }
  const send = async (path, body) => {
    setBusy(true);
    setError(null);
    try {
      const r = await post(path, { ...body, requestId });
      await onSaved(r.message);
    } catch (e) {
      setError({ message: e.message, data: e.data || {} });
      setBusy(false);
    }
  };
  return { busy, error, setError, send, setBusy };
};

const DayField = ({ value, onChange, disabled }) => (
  <Field label="Date">
    <input type="date" value={value} max={cairoDay()} onChange={(e) => onChange(e.target.value)} disabled={disabled} />
  </Field>
);

const Foot = ({ onClose, busy, children }) => (
  <>
    <Button kind="ghost" onClick={onClose} disabled={busy}>
      Cancel
    </Button>
    {children}
  </>
);

// ---------- Add income ----------

function SplitPreview({ preview, state }) {
  const { envelopes } = state;
  const bills = preview.lines.filter((l) => l.step === 'bill');
  const fills = preview.lines.filter((l) => l.step === 'fixed' || l.step === 'percent');
  const oneGo = new Set(preview.lines.filter((l) => l.step === 'one_go').map((l) => l.envelope));
  const envOf = (id) => envelopes.find((e) => e.id === id) || {};
  const oneGoNames = fills.filter((l) => oneGo.has(l.envelope)).map((l) => l.name);
  // why a bill or an "amount a month" envelope gets nothing: it already has its share for that month
  const month = monthLabel(preview.day.slice(0, 7));
  const billsDone = bills.length === 0 && state.bills.some((b) => b.active && b.status.state !== 'done');
  const fixedDone = envelopes.filter((e) => e.fill === 'fixed' && !fills.some((l) => l.envelope === e.id && l.step === 'fixed')).map((e) => e.name);
  const doneText = [
    billsDone ? `Nothing more for the bills in ${month}` : '',
    fixedDone.length ? `${fixedDone.join(' and ')} already got ${fixedDone.length === 1 ? 'its amount' : 'their amounts'} for ${month}` : ''
  ].filter(Boolean);
  return (
    <div className="b-form">
      <div className="b-total-line">
        <span>
          {preview.currency === 'USD' ? `${formatUsd(preview.originalAmount)} at ${rateText(preview.rateScaled)} =` : 'Income'}
        </span>
        <Money piasters={preview.piasters} />
      </div>
      {bills.length > 0 && (
        <div>
          <div className="b-group-title">Bills first</div>
          <div className="b-rows">
            {bills.map((l) => (
              <div className="b-row" key={`${l.bill}-${l.dueMonth}`}>
                <span className="b-row-label">
                  {l.name} (for {monthLabel(l.dueMonth)})
                </span>
                <span className="b-row-value">
                  <Money piasters={l.piasters} />
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div>
        <div className="b-group-title">Envelopes</div>
        <div className="b-rows">
          {fills.map((l) => {
            const e = envOf(l.envelope);
            return (
              <div className="b-row" key={`${l.envelope}-${l.step}`} style={{ '--env': l.colour || e.colour }}>
                <span className="b-row-label">
                  <span className="b-dot" />
                  {l.name}
                  <span className="b-faint b-small">
                    {l.step === 'fixed' ? 'amount a month' : `${percentText(e.percentBp || 0)}%`}
                    {oneGo.has(l.envelope) ? ' · out in one go' : ''}
                  </span>
                </span>
                <span className="b-row-value">
                  <Money piasters={l.piasters} />
                </span>
              </div>
            );
          })}
          {!fills.length && <div className="b-empty">Nothing is left for the envelopes: the bills took it all.</div>}
        </div>
      </div>
      {doneText.length > 0 && <div className="b-small b-muted">{doneText.join('. ')}.</div>}
      {oneGoNames.length > 0 && (
        <Notice>
          {oneGoNames.join(' and ')} {oneGoNames.length === 1 ? 'goes' : 'go'} out in one go: move that money to your card or cash now. It counts as spent.
        </Notice>
      )}
    </div>
  );
}

export function IncomeModal({ state, onClose, onSaved }) {
  const f = useSend(onSaved);
  const [currency, setCurrency] = useState('USD');
  const [amount, setAmount] = useState('');
  const [rate, setRate] = useState(state.lastRate || '');
  const [day, setDay] = useState(state.today);
  const [description, setDescription] = useState('');
  const [preview, setPreview] = useState(null);

  const body = { currency, amount, rate: currency === 'USD' ? rate : '', day, description };
  // a change that can change the split needs a new look at it
  const change = (setter) => (value) => {
    setter(value);
    setPreview(null);
    f.setError(null);
  };
  const egp = currency === 'USD' ? egpPreview(amount, rate) : '';

  const showSplit = async (e) => {
    e.preventDefault();
    f.setBusy(true);
    f.setError(null);
    try {
      setPreview(await post('/income/preview', body));
    } catch (err) {
      f.setError({ message: err.message, data: err.data || {} });
    }
    f.setBusy(false);
  };

  return (
    <Modal
      title="Add income"
      onClose={onClose}
      busy={f.busy}
      footer={
        <Foot onClose={onClose} busy={f.busy}>
          {preview ? (
            <>
              <Button onClick={() => setPreview(null)} disabled={f.busy}>
                Change
              </Button>
              <Button kind="primary" onClick={() => f.send('/income', body)} disabled={f.busy}>
                {f.busy ? 'Saving…' : 'Save'}
              </Button>
            </>
          ) : (
            <Button kind="primary" type="submit" form="b-income-form" disabled={f.busy || !parseAmount(amount)}>
              {f.busy ? 'Working it out…' : 'See the split'}
            </Button>
          )}
        </Foot>
      }
    >
      {preview ? (
        <SplitPreview preview={preview} state={state} />
      ) : (
        <form id="b-income-form" className="b-form" onSubmit={showSplit}>
          <FieldGroup label="Paid in">
            <Choice
              value={currency}
              onChange={change(setCurrency)}
              disabled={f.busy}
              options={[
                { value: 'USD', label: 'US dollars' },
                { value: 'EGP', label: 'Egyptian pounds' }
              ]}
            />
          </FieldGroup>
          <div className="b-form-row">
            <Field label={currency === 'USD' ? 'Amount (USD)' : 'Amount (EGP)'}>
              <input inputMode="decimal" value={amount} onChange={(e) => change(setAmount)(e.target.value)} placeholder={currency === 'USD' ? '1000' : '15000'} disabled={f.busy} autoFocus />
            </Field>
            {currency === 'USD' && (
              <Field label="EGP you got for 1 USD" hint={egp ? `= ${egp}` : state.lastRate ? 'Filled in from your last income' : undefined}>
                <input inputMode="decimal" value={rate} onChange={(e) => change(setRate)(e.target.value)} placeholder="50.2" disabled={f.busy} />
              </Field>
            )}
          </div>
          <div className="b-form-row">
            <DayField value={day} onChange={change(setDay)} disabled={f.busy} />
            <Field label="Note (optional)">
              <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={120} placeholder="PayPal: November lessons" disabled={f.busy} />
            </Field>
          </div>
          <div className="b-small b-muted">The split: your bills first, then the envelopes with an amount a month, then the rest by percentage.</div>
        </form>
      )}
      {f.error && (
        <div style={{ marginTop: 14 }}>
          <Notice tone="red">{f.error.message}</Notice>
        </div>
      )}
    </Modal>
  );
}

// ---------- Spend ----------

export function SpendModal({ state, envelopeId = '', onClose, onSaved }) {
  const f = useSend(onSaved);
  const [envelope, setEnvelope] = useState(envelopeId);
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState(state.today);
  const [description, setDescription] = useState('');
  const [coverFrom, setCoverFrom] = useState('');
  const cover = f.error && f.error.data.needsCover ? f.error.data : null;
  const body = { envelope, amount, day, description };
  const change = (setter) => (value) => {
    setter(value);
    if (f.error) f.setError(null);
  };

  return (
    <Modal
      title="Spend"
      onClose={onClose}
      busy={f.busy}
      footer={
        <Foot onClose={onClose} busy={f.busy}>
          {!cover && (
            <Button kind="primary" type="submit" form="b-spend-form" disabled={f.busy || !envelope || !parseAmount(amount)}>
              {f.busy ? 'Saving…' : 'Save'}
            </Button>
          )}
        </Foot>
      }
    >
      <form
        id="b-spend-form"
        className="b-form"
        onSubmit={(e) => {
          e.preventDefault();
          f.send('/spend', body);
        }}
      >
        <Field label="From the envelope">
          <EnvelopeSelect envelopes={state.envelopes} value={envelope} onChange={change(setEnvelope)} disabled={f.busy} />
        </Field>
        <div className="b-form-row">
          <Field label="Amount (EGP)">
            <input inputMode="decimal" value={amount} onChange={(e) => change(setAmount)(e.target.value)} placeholder="500" disabled={f.busy} autoFocus={!!envelopeId} />
          </Field>
          <DayField value={day} onChange={change(setDay)} disabled={f.busy} />
        </div>
        <Field label="What for (optional)">
          <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={120} placeholder="Doctor visit" disabled={f.busy} />
        </Field>
        {cover ? (
          <div className="b-cover">
            <div>{f.error.message}</div>
            <Field label={`Move ${formatEgp(cover.short)} in first, from`}>
              <EnvelopeSelect
                envelopes={state.envelopes}
                only={(e) => e.id !== envelope && e.balance >= cover.short}
                value={coverFrom}
                onChange={setCoverFrom}
                disabled={f.busy}
              />
            </Field>
            <div className="b-actions">
              <Button kind="primary" onClick={() => f.send('/spend', { ...body, coverFrom })} disabled={f.busy || !coverFrom}>
                {f.busy ? 'Saving…' : 'Move it in and save'}
              </Button>
              <Button onClick={() => f.send('/spend', { ...body, anyway: true })} disabled={f.busy}>
                Save anyway (below zero)
              </Button>
            </div>
          </div>
        ) : (
          f.error && <Notice tone="red">{f.error.message}</Notice>
        )}
      </form>
    </Modal>
  );
}

// ---------- Move money ----------

export function MoveModal({ state, onClose, onSaved }) {
  const f = useSend(onSaved);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState(state.today);
  const [description, setDescription] = useState('');
  const belowZero = !!(f.error && f.error.data.belowZero);
  const body = { from, to, amount, day, description };
  const change = (setter) => (value) => {
    setter(value);
    if (f.error) f.setError(null);
  };

  return (
    <Modal
      title="Move money"
      onClose={onClose}
      busy={f.busy}
      footer={
        <Foot onClose={onClose} busy={f.busy}>
          {belowZero ? (
            <Button kind="primary" onClick={() => f.send('/move', { ...body, anyway: true })} disabled={f.busy}>
              {f.busy ? 'Saving…' : 'Move anyway'}
            </Button>
          ) : (
            <Button kind="primary" type="submit" form="b-move-form" disabled={f.busy || !from || !to || from === to || !parseAmount(amount)}>
              {f.busy ? 'Saving…' : 'Move'}
            </Button>
          )}
        </Foot>
      }
    >
      <form
        id="b-move-form"
        className="b-form"
        onSubmit={(e) => {
          e.preventDefault();
          f.send('/move', body);
        }}
      >
        <div className="b-form-row">
          <Field label="From">
            <EnvelopeSelect envelopes={state.envelopes} value={from} onChange={change(setFrom)} disabled={f.busy} />
          </Field>
          <Field label="To">
            <EnvelopeSelect envelopes={state.envelopes} only={(e) => e.id !== from} value={to} onChange={change(setTo)} disabled={f.busy} />
          </Field>
        </div>
        <div className="b-form-row">
          <Field label="Amount (EGP)">
            <input inputMode="decimal" value={amount} onChange={(e) => change(setAmount)(e.target.value)} placeholder="1000" disabled={f.busy} />
          </Field>
          <DayField value={day} onChange={change(setDay)} disabled={f.busy} />
        </div>
        <Field label="Note (optional)">
          <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={120} disabled={f.busy} />
        </Field>
        {f.error && <Notice tone={belowZero ? 'gold' : 'red'}>{f.error.message}</Notice>}
      </form>
    </Modal>
  );
}

// ---------- "Paid" on a bill ----------

export function PayBillModal({ state, bill, onClose, onSaved }) {
  const f = useSend(onSaved);
  const s = bill.status;
  const shield = state.envelopes.find((e) => e.key === 'shield');
  const [amount, setAmount] = useState(toInput(s.amount));
  const [day, setDay] = useState(state.today);
  const [shortfallFrom, setShortfallFrom] = useState(shield ? shield.id : '');
  const typed = parseAmount(amount) || 0;
  const reserve = s.reserve || 0;
  const fromReserve = Math.max(0, Math.min(reserve, typed));
  const short = typed - fromReserve;
  const askEnvelope = short > 0 || !!(f.error && f.error.data.needsCover);
  const change = (setter) => (value) => {
    setter(value);
    if (f.error) f.setError(null);
  };

  const pay = (e) => {
    e.preventDefault();
    f.send(`/bills/${bill.id}/pay`, { dueMonth: s.due, amount, day, ...(askEnvelope ? { shortfallFrom } : {}) });
  };

  return (
    <Modal
      title={`Paid: ${bill.name}`}
      onClose={onClose}
      busy={f.busy}
      footer={
        <Foot onClose={onClose} busy={f.busy}>
          <Button kind="primary" type="submit" form="b-pay-form" disabled={f.busy || !typed || (askEnvelope && !shortfallFrom)}>
            {f.busy ? 'Saving…' : 'Mark Paid'}
          </Button>
        </Foot>
      }
    >
      <form id="b-pay-form" className="b-form" onSubmit={pay}>
        <div className="b-rows">
          <div className="b-row">
            <span className="b-row-label">The payment of</span>
            <span className="b-row-value">{monthLabel(s.due)}</span>
          </div>
          <div className="b-row">
            <span className="b-row-label">Set aside for it</span>
            <span className="b-row-value">
              <Money piasters={reserve} />
            </span>
          </div>
        </div>
        <div className="b-form-row">
          <Field label="Amount paid (EGP)">
            <input inputMode="decimal" value={amount} onChange={(e) => change(setAmount)(e.target.value)} disabled={f.busy} />
          </Field>
          <DayField value={day} onChange={change(setDay)} disabled={f.busy} />
        </div>
        {askEnvelope && (
          <div className="b-cover">
            <div>
              {short > 0 ? (
                <>
                  Only <Money piasters={fromReserve} /> is set aside. The other <Money piasters={short} /> comes from:
                </>
              ) : (
                'Choose the envelope that pays the rest:'
              )}
            </div>
            <EnvelopeSelect envelopes={state.envelopes} value={shortfallFrom} onChange={setShortfallFrom} disabled={f.busy} />
          </div>
        )}
        {f.error && !f.error.data.needsCover && <Notice tone="red">{f.error.message}</Notice>}
      </form>
    </Modal>
  );
}

// ---------- a project payment ----------

export function PayProjectModal({ state, project, onClose, onSaved }) {
  const f = useSend(onSaved);
  const sources = state.envelopes.filter((e) => e.projectSource);
  const first = sources.find((e) => e.key === 'projects') || sources[0];
  const [from, setFrom] = useState(first ? first.id : '');
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState(state.today);
  const [description, setDescription] = useState('');
  const belowZero = !!(f.error && f.error.data.belowZero);
  const body = { from, amount, day, description };
  const change = (setter) => (value) => {
    setter(value);
    if (f.error) f.setError(null);
  };

  return (
    <Modal
      title={`Pay: ${project.name}`}
      onClose={onClose}
      busy={f.busy}
      footer={
        <Foot onClose={onClose} busy={f.busy}>
          {belowZero ? (
            <Button kind="primary" onClick={() => f.send(`/projects/${project.id}/pay`, { ...body, anyway: true })} disabled={f.busy}>
              {f.busy ? 'Saving…' : 'Pay anyway'}
            </Button>
          ) : (
            <Button kind="primary" type="submit" form="b-project-pay-form" disabled={f.busy || !from || !parseAmount(amount)}>
              {f.busy ? 'Saving…' : 'Save'}
            </Button>
          )}
        </Foot>
      }
    >
      <form
        id="b-project-pay-form"
        className="b-form"
        onSubmit={(e) => {
          e.preventDefault();
          f.send(`/projects/${project.id}/pay`, body);
        }}
      >
        <FieldGroup label="Paid from" hint="Project payments come from Projects or Shield.">
          <Choice
            value={from}
            onChange={change(setFrom)}
            disabled={f.busy}
            options={sources.map((e) => ({ value: e.id, label: `${e.name} (${formatEgp(e.balance)})` }))}
          />
        </FieldGroup>
        <div className="b-form-row">
          <Field label="Amount (EGP)">
            <input inputMode="decimal" value={amount} onChange={(e) => change(setAmount)(e.target.value)} placeholder="20000" disabled={f.busy} autoFocus />
          </Field>
          <DayField value={day} onChange={change(setDay)} disabled={f.busy} />
        </div>
        <Field label="What for (optional)">
          <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={120} placeholder="Kitchen tiles" disabled={f.busy} />
        </Field>
        {f.error && <Notice tone={belowZero ? 'gold' : 'red'}>{f.error.message}</Notice>}
      </form>
    </Modal>
  );
}

// ---------- Phase 4: an owner's pay or bonus from the LMS ----------
// The dollars came from the LMS. Ayman types the rate he got when he changed them, sees the split and saves: it becomes
// a normal income. The server saves it once (its request id comes from the LMS id).
export function IncomingModal({ state, item, onClose, onSaved }) {
  const f = useSend(onSaved);
  const [rate, setRate] = useState(state.lastRate || '');
  const [day, setDay] = useState(state.today);
  const [preview, setPreview] = useState(null);

  const body = { rate, day };
  const change = (setter) => (value) => {
    setter(value);
    setPreview(null);
    f.setError(null);
  };
  const egp = egpPreview((item.cents / 100).toFixed(2), rate);

  const showSplit = async (e) => {
    e.preventDefault();
    f.setBusy(true);
    f.setError(null);
    try {
      setPreview(await post(`/incoming/${item.id}/preview`, body));
    } catch (err) {
      f.setError({ message: err.message, data: err.data || {} });
    }
    f.setBusy(false);
  };

  return (
    <Modal
      title={item.label}
      onClose={onClose}
      busy={f.busy}
      footer={
        <Foot onClose={onClose} busy={f.busy}>
          {preview ? (
            <>
              <Button onClick={() => setPreview(null)} disabled={f.busy}>
                Change
              </Button>
              <Button kind="primary" onClick={() => f.send(`/incoming/${item.id}/split`, body)} disabled={f.busy}>
                {f.busy ? 'Saving…' : 'Save'}
              </Button>
            </>
          ) : (
            <Button kind="primary" type="submit" form="b-incoming-form" disabled={f.busy || !rate.trim()}>
              {f.busy ? 'Working it out…' : 'See the split'}
            </Button>
          )}
        </Foot>
      }
    >
      {preview ? (
        <SplitPreview preview={preview} state={state} />
      ) : (
        <form id="b-incoming-form" className="b-form" onSubmit={showSplit}>
          <Notice tone="green">
            {formatUsd(item.cents)} arrived from the LMS (paid on {dayLabel(item.day)}).
          </Notice>
          <div className="b-form-row">
            <Field label="EGP you got for 1 USD" hint={egp ? `= ${egp}` : state.lastRate ? 'Filled in from your last income' : undefined}>
              <input inputMode="decimal" value={rate} onChange={(e) => change(setRate)(e.target.value)} placeholder="50.2" disabled={f.busy} autoFocus />
            </Field>
            <DayField value={day} onChange={change(setDay)} disabled={f.busy} />
          </div>
          <div className="b-small b-muted">
            The date is the day you changed the dollars. The split: your bills first, then the envelopes with an amount a month,
            then the rest by percentage.
          </div>
        </form>
      )}
      {f.error && (
        <div style={{ marginTop: 14 }}>
          <Notice tone="red">{f.error.message}</Notice>
        </div>
      )}
    </Modal>
  );
}

// "Ignore", for a pay recorded by mistake in the LMS (it cannot be voided there once it arrived here)
export function IgnoreIncomingModal({ item, onClose, onSaved }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await post(`/incoming/${item.id}/ignore`, { reason });
      await onSaved(r.message);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Ignore ${item.label}?`}
      onClose={onClose}
      busy={busy}
      footer={
        <Foot onClose={onClose} busy={busy}>
          <Button kind="danger" type="submit" form="b-ignore-form" disabled={busy || reason.trim().length < 3}>
            {busy ? 'Saving…' : 'Ignore'}
          </Button>
        </Foot>
      }
    >
      <form id="b-ignore-form" className="b-form" onSubmit={save}>
        <p className="b-lead">
          {formatUsd(item.cents)} is not added to your money. Use this only for a pay or bonus recorded by mistake in the LMS.
        </p>
        <Field label="Why">
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Recorded by mistake in the LMS" disabled={busy} autoFocus />
        </Field>
        {error && <Notice tone="red">{error}</Notice>}
      </form>
    </Modal>
  );
}
