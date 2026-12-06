// Bills and installments (plan 5.4b, P3-2): an amount every few months. Every income sets aside a bit of it each
// month, so the money is ready when it is due. A bill can end after a number of payments or in a month
// ("12 of 36 paid"), count toward a project, and change its amount from a month on (old months keep the old one).
import React, { useState } from 'react';
import { post, put } from '../api';
import { formatEgp, parseAmount, toInput } from '../money';
import { everyText, monthAdd, monthDiff, monthLabel, monthOptions } from '../months';
import { Button, Choice, Chip, EnvelopeSelect, Field, FieldGroup, Modal, Money, Notice } from '../ui';

// ---------- shared with Home ----------

export const billChip = (status) => {
  if (status.state === 'overdue') return <Chip tone="red">Overdue</Chip>;
  if (status.state === 'due') return <Chip tone="gold">Due this month</Chip>;
  if (status.state === 'done') return <Chip tone="green">All paid</Chip>;
  return <Chip>Saving</Chip>;
};

// "12 of 36 paid", "4 paid" or ''
export const paidText = (status) => {
  if (status.total) return `${status.paidCount} of ${status.total} paid`;
  if (status.paidCount) return `${status.paidCount} paid`;
  return '';
};

const lastAmount = (bill) => {
  const sorted = [...bill.amounts].sort((a, b) => monthDiff(b.fromMonth, a.fromMonth));
  return sorted.length ? sorted[sorted.length - 1].piasters : 0;
};

// The months to choose from, with the one already chosen always in the list
const monthChoices = (from, count, chosen) => {
  const list = monthOptions(from, count);
  if (chosen && !list.includes(chosen)) list.push(chosen);
  return list.sort((a, b) => monthDiff(b, a));
};

const EVERY = Array.from({ length: 24 }, (_, i) => i + 1);

// ---------- add or edit a bill ----------

function BillModal({ bill, projects, month, onClose, onSaved }) {
  const locked = !!(bill && bill.hasPayments);
  const hasCount = bill && bill.count !== null && bill.count !== undefined;
  const [name, setName] = useState(bill ? bill.name : '');
  const [amount, setAmount] = useState('');
  const [everyMonths, setEveryMonths] = useState(bill ? bill.everyMonths : 1);
  const [firstDueMonth, setFirstDueMonth] = useState(bill ? bill.firstDueMonth : month);
  const [ends, setEnds] = useState(bill ? (hasCount ? 'count' : bill.endMonth ? 'month' : 'never') : 'never');
  const [count, setCount] = useState(hasCount ? String(bill.count) : '');
  const [endMonth, setEndMonth] = useState(bill && bill.endMonth ? bill.endMonth : monthAdd(month, 11));
  const [paidBefore, setPaidBefore] = useState(bill && bill.paidBefore ? String(bill.paidBefore) : '');
  const [project, setProject] = useState(bill && bill.project ? bill.project : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const activeProjects = projects.filter((p) => p.active || p.id === project);
  const n = Number(count);
  const before = Number(paidBefore) || 0;
  const countOk = ends !== 'count' || (Number.isInteger(n) && n >= 1);
  const lastPayment = ends === 'count' && countOk ? monthAdd(firstDueMonth, (n - 1) * everyMonths) : null;
  const typedAmount = parseAmount(amount);

  let summary = `${everyText(everyMonths)}, next payment ${monthLabel(firstDueMonth)}`;
  if (ends === 'count' && countOk) summary += `, ${n} payment${n === 1 ? '' : 's'} left (the last one ${monthLabel(lastPayment)}): ${before} of ${before + n} paid so far`;
  if (ends === 'month') summary += `, the last one ${monthLabel(endMonth)}`;
  if (ends === 'never') summary += ', no end';

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = { name, everyMonths, firstDueMonth, ends, count, endMonth, paidBefore, project };
      const r = bill ? await put(`/bills/${bill.id}`, body) : await post('/bills', { ...body, amount });
      await onSaved(r.message);
      return;
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  return (
    <Modal
      title={bill ? `Edit ${bill.name}` : 'Add a bill or installment'}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <Button kind="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button kind="primary" type="submit" form="b-bill-form" disabled={busy || !name.trim() || (!bill && !typedAmount) || !countOk}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <form id="b-bill-form" className="b-form" onSubmit={save}>
        <Field label="Name">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Apartment installment" disabled={busy} autoFocus={!bill} />
        </Field>
        {!bill ? (
          <Field label="Amount of each payment (EGP)" hint={typedAmount && everyMonths > 1 ? `About ${formatEgp(Math.ceil(typedAmount / everyMonths))} is set aside each month.` : undefined}>
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="30000" disabled={busy} />
          </Field>
        ) : (
          <div className="b-small b-muted">The amount changes with "New amount" (from a month on, so old months keep the old amount).</div>
        )}
        <div className="b-form-row">
          <Field label="How often">
            <select value={everyMonths} onChange={(e) => setEveryMonths(Number(e.target.value))} disabled={busy || locked}>
              {EVERY.map((k) => (
                <option key={k} value={k}>
                  {everyText(k)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Next payment (the first to mark Paid here)">
            <select value={firstDueMonth} onChange={(e) => setFirstDueMonth(e.target.value)} disabled={busy || locked}>
              {monthChoices(monthAdd(month, -6), 48, firstDueMonth).map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {locked && <Notice>Payments are already marked Paid, so how often and the next payment stay as they are. To change them, stop this one and add a new one.</Notice>}
        <FieldGroup label="It ends">
          <Choice
            value={ends}
            onChange={setEnds}
            disabled={busy}
            options={[
              { value: 'count', label: 'After a number of payments' },
              { value: 'month', label: 'In a month' },
              { value: 'never', label: 'No end' }
            ]}
          />
        </FieldGroup>
        {ends === 'count' && (
          <Field label="Payments left, from the next one">
            <input inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))} placeholder="24" disabled={busy} />
          </Field>
        )}
        {ends === 'month' && (
          <Field label="The last payment">
            <select value={endMonth} onChange={(e) => setEndMonth(e.target.value)} disabled={busy}>
              {monthChoices(firstDueMonth, 180, endMonth).map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
          </Field>
        )}
        <div className="b-form-row">
          <Field label="Payments already paid before the app" hint="For “12 of 36 paid”. Empty for none.">
            <input inputMode="numeric" value={paidBefore} onChange={(e) => setPaidBefore(e.target.value.replace(/\D/g, ''))} placeholder="0" disabled={busy} />
          </Field>
          <Field label="Counts toward a project" hint="Its payments add to the project's “paid”.">
            <select value={project} onChange={(e) => setProject(e.target.value)} disabled={busy}>
              <option value="">No project</option>
              {activeProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="b-small b-muted">In short: {summary}.</div>
        {error && <Notice tone="red">{error}</Notice>}
      </form>
    </Modal>
  );
}

// ---------- a new amount from a month on ----------

function AmountModal({ bill, onClose, onSaved }) {
  const next = bill.status.due;
  const [fromMonth, setFromMonth] = useState(next);
  const [amount, setAmount] = useState(toInput(bill.status.amount));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const history = [...bill.amounts].sort((a, b) => monthDiff(b.fromMonth, a.fromMonth));

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await post(`/bills/${bill.id}/amount`, { fromMonth, amount });
      await onSaved(r.message);
      return;
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  return (
    <Modal
      title={`New amount: ${bill.name}`}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <Button kind="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button kind="primary" type="submit" form="b-amount-form" disabled={busy || !parseAmount(amount)}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <form id="b-amount-form" className="b-form" onSubmit={save}>
        <div className="b-rows">
          {history.map((a) => (
            <div className="b-row" key={a.fromMonth}>
              <span className="b-row-label">From {monthLabel(a.fromMonth)}</span>
              <span className="b-row-value">
                <Money piasters={a.piasters} />
              </span>
            </div>
          ))}
        </div>
        <div className="b-form-row">
          <Field label="New amount (EGP)">
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={busy} autoFocus />
          </Field>
          <Field label="From the payment of">
            <select value={fromMonth} onChange={(e) => setFromMonth(e.target.value)} disabled={busy}>
              {monthOptions(next, 120)
                .filter((m) => monthDiff(bill.firstDueMonth, m) % bill.everyMonths === 0)
                .filter((m) => !bill.status.lastDue || monthDiff(m, bill.status.lastDue) >= 0)
                .map((m) => (
                  <option key={m} value={m}>
                    {monthLabel(m)}
                  </option>
                ))}
            </select>
          </Field>
        </div>
        <div className="b-small b-muted">Payments before {monthLabel(fromMonth)} keep their amount.</div>
        {error && <Notice tone="red">{error}</Notice>}
      </form>
    </Modal>
  );
}

// ---------- stop a bill ----------

function StopModal({ bill, envelopes, onClose, onSaved }) {
  const reserve = bill.status.reserve || 0;
  const shield = envelopes.find((e) => e.key === 'shield');
  const [moveTo, setMoveTo] = useState(shield ? shield.id : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const stop = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await post(`/bills/${bill.id}/stop`, reserve ? { moveTo } : {});
      await onSaved(r.message);
      return;
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  return (
    <Modal
      title={`Stop ${bill.name}?`}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <Button kind="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button kind="danger" onClick={stop} disabled={busy || (reserve !== 0 && !moveTo)}>
            {busy ? 'Stopping…' : 'Stop it'}
          </Button>
        </>
      }
    >
      <div className="b-form">
        <p>It will not ask for money any more. Its history stays.</p>
        {reserve !== 0 && (
          <Field label={`${formatEgp(reserve)} is set aside for it. It goes to:`}>
            <EnvelopeSelect envelopes={envelopes} value={moveTo} onChange={setMoveTo} disabled={busy} />
          </Field>
        )}
        {error && <Notice tone="red">{error}</Notice>}
      </div>
    </Modal>
  );
}

// ---------- the list ----------

export default function BillsForm({ bills, projects, envelopes, month, reload, notify }) {
  const [open, setOpen] = useState(null); // { kind: 'new' | 'edit' | 'amount' | 'stop', bill }
  const active = bills.filter((b) => b.active);
  const stopped = bills.filter((b) => !b.active);
  const projectName = (id) => (projects.find((p) => p.id === id) || {}).name;

  const saved = async (message) => {
    setOpen(null);
    notify(message);
    await reload();
  };

  return (
    <div className="b-form">
      {active.length ? (
        <div className="b-list">
          {active.map((b) => {
            const s = b.status;
            const amount = s.state === 'done' ? lastAmount(b) : s.amount;
            return (
              <div className="b-item" key={b.id}>
                <div className="b-item-main">
                  <span className="b-item-title">
                    {b.name} {billChip(s)}
                  </span>
                  <span className="b-sub">
                    <Money piasters={amount} /> {everyText(b.everyMonths)}
                    {s.state === 'done' ? '' : ` · next: ${monthLabel(s.due)}`}
                    {s.lastDue ? ` · last: ${monthLabel(s.lastDue)}` : ''}
                  </span>
                  {(paidText(s) || b.project) && (
                    <span className="b-sub">
                      {[paidText(s), b.project ? `counts toward ${projectName(b.project) || 'a project'}` : ''].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </div>
                <div className="b-item-side">
                  <Button small onClick={() => setOpen({ kind: 'edit', bill: b })}>
                    Edit
                  </Button>
                  {s.state !== 'done' && (
                    <Button small onClick={() => setOpen({ kind: 'amount', bill: b })}>
                      New amount
                    </Button>
                  )}
                  <Button small kind="danger" onClick={() => setOpen({ kind: 'stop', bill: b })}>
                    Stop
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="b-empty">No bills yet.</div>
      )}
      {stopped.length > 0 && (
        <div className="b-small b-muted">
          Stopped: {stopped.map((b) => b.name).join(', ')}
        </div>
      )}
      <div className="b-actions">
        <Button onClick={() => setOpen({ kind: 'new' })}>Add a bill or installment</Button>
      </div>
      {(open && (open.kind === 'new' || open.kind === 'edit')) && (
        <BillModal bill={open.kind === 'edit' ? open.bill : null} projects={projects} month={month} onClose={() => setOpen(null)} onSaved={saved} />
      )}
      {open && open.kind === 'amount' && <AmountModal bill={open.bill} onClose={() => setOpen(null)} onSaved={saved} />}
      {open && open.kind === 'stop' && <StopModal bill={open.bill} envelopes={envelopes} onClose={() => setOpen(null)} onSaved={saved} />}
    </div>
  );
}
