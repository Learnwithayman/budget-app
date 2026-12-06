// The first-time setup (plan 3k): 1 envelopes, 2 projects, 3 bills and installments, 4 starting money, then Home.
// Everything here can be changed later in Settings.
import React, { useRef, useState } from 'react';
import { post } from '../api';
import { newRequestId } from '../money';
import { Button, Card, Notice } from '../ui';
import EnvelopesForm from '../forms/EnvelopesForm';
import ProjectsForm from '../forms/ProjectsForm';
import BillsForm from '../forms/BillsForm';
import StartingForm from '../forms/StartingForm';

const STEPS = ['Envelopes', 'Projects', 'Bills', 'Starting money'];

export default function Setup({ state, reload, notify }) {
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [requestId] = useState(newRequestId);
  const startingSent = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const goStep = (n) => {
    setStep(n);
    setReached((r) => Math.max(r, n));
    window.scrollTo(0, 0);
  };

  const finish = async ({ envelopes, bills, any } = {}) => {
    if (any && !state.startingSaved && !startingSent.current) {
      await post('/setup/starting', { envelopes, bills, requestId });
      startingSent.current = true;
    }
    await post('/setup/done');
    notify('All set.');
    await reload();
    window.scrollTo(0, 0);
  };

  const finishOnly = async () => {
    setBusy(true);
    setError('');
    try {
      await finish();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  const nav = (back, next) => (
    <div className="b-actions" style={{ marginTop: 18 }}>
      <Button onClick={() => goStep(back)}>Back</Button>
      <Button kind="primary" onClick={() => goStep(next)}>
        Next
      </Button>
    </div>
  );

  return (
    <>
      <div className="b-page-head">
        <div>
          <div className="b-eyebrow">First-time setup</div>
          <h1 className="b-page-title">Set up your money</h1>
        </div>
      </div>

      <div className="b-steps">
        {STEPS.map((s, i) => (
          <button
            key={s}
            type="button"
            className={['b-step', i === step ? 'is-now' : i <= reached ? 'is-done' : ''].filter(Boolean).join(' ')}
            onClick={() => goStep(i)}
            disabled={i > reached}
          >
            {i + 1}. {s}
          </button>
        ))}
      </div>

      {step === 0 && (
        <Card title="1. Your envelopes">
          <p className="b-lead">
            Each income fills your bills first, then the envelopes with an amount a month, then shares the rest by percentage. Start with
            the amounts: the percentages for the others follow the suggested split until you type one yourself.
          </p>
          <EnvelopesForm
            envelopes={state.envelopes}
            setupMode
            notify={notify}
            saveLabel="Save and next"
            onSaved={async () => {
              await reload();
              goStep(1);
            }}
          />
        </Card>
      )}

      {step === 1 && (
        <Card title="2. Your projects">
          <p className="b-lead">
            Things you pay toward over time, like finishing the apartment. Their payments come from Projects or Shield. You can skip this
            and add them later.
          </p>
          <ProjectsForm projects={state.projects} reload={reload} notify={notify} />
          {nav(0, 2)}
        </Card>
      )}

      {step === 2 && (
        <Card title="3. Bills and installments">
          <p className="b-lead">
            Like the apartment installment. Every income sets aside a bit for each one every month, so the money is ready when it is
            due.
          </p>
          <BillsForm bills={state.bills} projects={state.projects} envelopes={state.envelopes} month={state.month} reload={reload} notify={notify} />
          {nav(1, 3)}
        </Card>
      )}

      {step === 3 && (
        <Card title="4. Starting money">
          {state.startingSaved ? (
            <div className="b-form">
              <Notice tone="green">Your starting money is already saved.</Notice>
              {error && <Notice tone="red">{error}</Notice>}
              <div className="b-actions">
                <Button onClick={() => goStep(2)} disabled={busy}>
                  Back
                </Button>
                <Button kind="primary" onClick={finishOnly} disabled={busy}>
                  {busy ? 'Saving…' : 'Finish'}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <p className="b-lead">What you have today, shared out into the envelopes as you like. Leave a box empty for 0.</p>
              <StartingForm state={state} submitLabel="Finish" onSubmit={finish}>
                <Button onClick={() => goStep(2)}>Back</Button>
              </StartingForm>
            </>
          )}
        </Card>
      )}
    </>
  );
}
