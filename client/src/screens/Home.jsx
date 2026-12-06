// Home: all the money, what needs doing (bills due, the percentages, an envelope below zero), the envelopes, the
// bills and installments with "Paid", and the projects. Add income, Spend and Move money are at the top.
// Phase 4: an owner's pay or bonus that arrived from the LMS waits in its own card until the rate is typed.
import React, { useState } from 'react';
import { formatEgp, formatUsd, percentText } from '../money';
import { dayLabel, everyText, monthLabel } from '../months';
import { Bar, Button, Card, Chip, Money, Notice } from '../ui';
import { billChip, paidText } from '../forms/BillsForm';
import { IgnoreIncomingModal, IncomeModal, IncomingModal, MoveModal, PayBillModal, PayProjectModal, SpendModal } from '../forms/MoneyModals';

export default function Home({ state, reload, notify }) {
  const [open, setOpen] = useState(null); // { kind, bill, project, envelope }
  const close = () => setOpen(null);
  const saved = async (message) => {
    setOpen(null);
    notify(message);
    await reload();
  };

  const bills = state.bills.filter((b) => b.active);
  const projects = state.projects.filter((p) => p.active);
  const overdue = bills.filter((b) => b.status.state === 'overdue');
  const dueNow = bills.filter((b) => b.status.state === 'due');
  const below = state.envelopes.filter((e) => e.balance < 0);
  const incoming = state.incoming || [];

  return (
    <>
      <div className="b-page-head">
        <div>
          <div className="b-eyebrow">{monthLabel(state.month)}</div>
          <h1 className="b-page-title">My money</h1>
        </div>
        <div className="b-actions">
          <Button kind="primary" onClick={() => setOpen({ kind: 'income' })}>
            Add income
          </Button>
          <Button onClick={() => setOpen({ kind: 'spend' })}>Spend</Button>
          <Button onClick={() => setOpen({ kind: 'move' })}>Move money</Button>
        </div>
      </div>

      <Card className="b-hero">
        <div className="b-eyebrow">All my money</div>
        <div className={`b-hero-value${state.total < 0 ? ' b-red' : ''}`}>{formatEgp(state.total)}</div>
        <div className="b-hero-parts">
          <span>
            In envelopes <strong className="b-num">{formatEgp(state.envelopesTotal)}</strong>
          </span>
          <span>
            Set aside for bills <strong className="b-num">{formatEgp(state.billsTotal)}</strong>
          </span>
        </div>
      </Card>

      {incoming.length > 0 && (
        <Card title="Arrived from the LMS" className="b-incoming">
          <div className="b-list">
            {incoming.map((p) => (
              <div className="b-item" key={p.id}>
                <div className="b-item-main">
                  <span className="b-item-title">
                    {p.label}: <span className="b-num">{formatUsd(p.cents)}</span> arrived
                  </span>
                  <span className="b-sub">Paid on {dayLabel(p.day)}. When you change the dollars, type the rate you got.</span>
                </div>
                <div className="b-item-side">
                  <Button small kind="link" onClick={() => setOpen({ kind: 'ignore', item: p })}>
                    Ignore
                  </Button>
                  <Button small kind="primary" onClick={() => setOpen({ kind: 'incoming', item: p })}>
                    Type the rate
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {(!state.percentOk || overdue.length > 0 || dueNow.length > 0 || below.length > 0) && (
        <div className="b-notices">
          {!state.percentOk && (
            <Notice tone="red">
              Your percentages total {percentText(state.percentTotal)}%, so an income cannot be split. Fix them in{' '}
              <a href="#/settings">Settings</a>.
            </Notice>
          )}
          {overdue.map((b) => (
            <Notice tone="red" key={b.id}>
              {b.name}: the {monthLabel(b.status.due)} payment ({formatEgp(b.status.amount)}) is not marked Paid yet.
            </Notice>
          ))}
          {dueNow.map((b) => (
            <Notice key={b.id}>
              {b.name}: {formatEgp(b.status.amount)} is due this month, {formatEgp(b.status.ready)} is ready.
            </Notice>
          ))}
          {below.map((e) => (
            <Notice tone="red" key={e.id}>
              {e.name} is below zero ({formatEgp(e.balance)}). Move money into it.
            </Notice>
          ))}
        </div>
      )}

      <Card title="Envelopes" aside={<a href="#/history" className="b-small">History</a>}>
        <div className="b-env-grid">
          {state.envelopes.map((e) => (
            <div className="b-card b-env" key={e.id} style={{ '--env': e.colour }}>
              <div className="b-env-name">
                <span className="b-line-name">
                  <span className="b-dot" />
                  {e.name}
                </span>
                <Chip>{e.fill === 'fixed' ? `${formatEgp(e.fixedPiasters)} a month` : `${percentText(e.percentBp)}%`}</Chip>
              </div>
              <div className={`b-env-balance${e.balance < 0 ? ' b-red' : ''}`}>{formatEgp(e.balance)}</div>
              <div className="b-env-month">
                This month: {formatEgp(e.thisMonth.in)} in, {formatEgp(e.thisMonth.out)} out
              </div>
              <div className="b-env-actions">
                {e.spending === 'one_go' ? (
                  <Chip tone="gold">Goes out in one go</Chip>
                ) : (
                  <Button kind="link" small onClick={() => setOpen({ kind: 'spend', envelope: e.id })}>
                    Spend
                  </Button>
                )}
                <a href={`#/history?envelope=${e.id}`} className="b-small">
                  History
                </a>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <div className="b-grid b-cols-2">
        <Card
          title="Bills and installments"
          aside={
            <span className="b-small b-muted">
              Set aside <Money piasters={state.billsTotal} />
            </span>
          }
        >
          {bills.length ? (
            <div className="b-list">
              {bills.map((b) => {
                const s = b.status;
                return (
                  <div className="b-item" key={b.id}>
                    <div className="b-item-main">
                      <span className="b-item-title">
                        {b.name} {billChip(s)}
                      </span>
                      {s.state === 'done' ? (
                        <span className="b-sub">All paid{s.lastDue ? ` (the last one ${monthLabel(s.lastDue)})` : ''}.</span>
                      ) : (
                        <>
                          <span className="b-sub">
                            {monthLabel(s.due)}: <Money piasters={s.amount} />, <Money piasters={s.ready} /> ready
                          </span>
                          <Bar value={s.ready} max={s.amount} green={s.ready >= s.amount} />
                        </>
                      )}
                      <span className="b-sub">{[everyText(b.everyMonths), paidText(s)].filter(Boolean).join(' · ')}</span>
                    </div>
                    {s.state !== 'done' && (
                      <div className="b-item-side">
                        <Button small kind={s.state === 'saving' ? 'default' : 'primary'} onClick={() => setOpen({ kind: 'pay', bill: b })}>
                          Paid
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="b-empty">
              No bills yet. Add them in <a href="#/settings">Settings</a>.
            </div>
          )}
        </Card>

        <Card title="Projects">
          {projects.length ? (
            <div className="b-list">
              {projects.map((p) => (
                <div className="b-item" key={p.id}>
                  <div className="b-item-main">
                    <span className="b-item-title">{p.name}</span>
                    <span className="b-sub">
                      Paid <Money piasters={p.paid} />
                      {p.targetPiasters ? (
                        <>
                          {' '}of <Money piasters={p.targetPiasters} />
                        </>
                      ) : null}
                    </span>
                    {p.targetPiasters ? <Bar value={p.paid} max={p.targetPiasters} green /> : null}
                  </div>
                  <div className="b-item-side">
                    <Button small onClick={() => setOpen({ kind: 'project', project: p })}>
                      Pay
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="b-empty">
              No projects yet. Add them in <a href="#/settings">Settings</a>.
            </div>
          )}
        </Card>
      </div>

      {open && open.kind === 'income' && <IncomeModal state={state} onClose={close} onSaved={saved} />}
      {open && open.kind === 'spend' && <SpendModal state={state} envelopeId={open.envelope || ''} onClose={close} onSaved={saved} />}
      {open && open.kind === 'move' && <MoveModal state={state} onClose={close} onSaved={saved} />}
      {open && open.kind === 'pay' && <PayBillModal state={state} bill={open.bill} onClose={close} onSaved={saved} />}
      {open && open.kind === 'project' && <PayProjectModal state={state} project={open.project} onClose={close} onSaved={saved} />}
      {open && open.kind === 'incoming' && <IncomingModal state={state} item={open.item} onClose={close} onSaved={saved} />}
      {open && open.kind === 'ignore' && <IgnoreIncomingModal item={open.item} onClose={close} onSaved={saved} />}
    </>
  );
}
