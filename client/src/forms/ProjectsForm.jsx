// Projects (plan 5.3), for example "Apartment finishing": a target, and what was already paid before the app
// (the starting point). Payments come from Projects or Shield, or from a bill linked to the project.
import React, { useState } from 'react';
import { post, put } from '../api';
import { toInput } from '../money';
import { Bar, Button, Chip, Field, Modal, Money, Notice } from '../ui';

function ProjectModal({ project, onClose, onSaved }) {
  const [name, setName] = useState(project ? project.name : '');
  const [target, setTarget] = useState(project && project.targetPiasters ? toInput(project.targetPiasters) : '');
  const [paidBefore, setPaidBefore] = useState(project && project.paidBefore ? toInput(project.paidBefore) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = { name, target, paidBefore };
      const r = project ? await put(`/projects/${project.id}`, { ...body, active: project.active }) : await post('/projects', body);
      await onSaved(r.message);
      return;
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  return (
    <Modal
      title={project ? `Edit ${project.name}` : 'Add a project'}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <Button kind="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button kind="primary" type="submit" form="b-project-form" disabled={busy || !name.trim()}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <form id="b-project-form" className="b-form" onSubmit={save}>
        <Field label="Name">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Apartment finishing" disabled={busy} autoFocus />
        </Field>
        <div className="b-form-row">
          <Field label="Target (EGP)" hint="Empty if there is no target">
            <input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="500000" disabled={busy} />
          </Field>
          <Field label="Already paid before the app (EGP)">
            <input inputMode="decimal" value={paidBefore} onChange={(e) => setPaidBefore(e.target.value)} placeholder="0" disabled={busy} />
          </Field>
        </div>
        {error && <Notice tone="red">{error}</Notice>}
      </form>
    </Modal>
  );
}

export default function ProjectsForm({ projects, reload, notify }) {
  const [editing, setEditing] = useState(null); // 'new' or a project

  const setActive = async (p, active) => {
    try {
      const r = await put(`/projects/${p.id}`, { name: p.name, target: toInput(p.targetPiasters), paidBefore: toInput(p.paidBefore), active });
      notify(active ? `${p.name} is back.` : `${p.name} marked finished.`);
      await reload();
      return r;
    } catch (e) {
      notify(e.message, 'red');
      return null;
    }
  };

  return (
    <div className="b-form">
      {projects.length ? (
        <div className="b-list">
          {projects.map((p) => (
            <div className="b-item" key={p.id}>
              <div className="b-item-main">
                <span className="b-item-title">
                  {p.name} {!p.active && <Chip>Finished</Chip>}
                </span>
                <span className="b-small b-muted">
                  Paid <Money piasters={p.paid} />
                  {p.targetPiasters ? (
                    <>
                      {' '}of <Money piasters={p.targetPiasters} />
                    </>
                  ) : null}
                  {p.paidBefore ? (
                    <>
                      {' '}(<Money piasters={p.paidBefore} /> before the app)
                    </>
                  ) : null}
                </span>
                {p.targetPiasters ? <Bar value={p.paid} max={p.targetPiasters} green /> : null}
              </div>
              <div className="b-item-side">
                <Button small onClick={() => setEditing(p)}>
                  Edit
                </Button>
                <Button small kind="ghost" onClick={() => setActive(p, !p.active)}>
                  {p.active ? 'Mark finished' : 'Bring back'}
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="b-empty">No projects yet.</div>
      )}
      <div className="b-actions">
        <Button onClick={() => setEditing('new')}>Add a project</Button>
      </div>
      {editing && (
        <ProjectModal
          project={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async (message) => {
            setEditing(null);
            notify(message);
            await reload();
          }}
        />
      )}
    </div>
  );
}
