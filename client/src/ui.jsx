// Small building blocks: money, cards, rows, buttons, fields, notes, chips, dialogs, progress bars
import React, { useEffect } from 'react';
import { formatEgp } from './money';

export const Money = ({ piasters, tone, className = '' }) => {
  const n = Number(piasters) || 0;
  let toneClass = '';
  if (tone === 'auto') toneClass = n < 0 ? 'b-red' : '';
  else if (tone) toneClass = `b-${tone}`;
  return <span className={['b-num', toneClass, className].filter(Boolean).join(' ')}>{formatEgp(n)}</span>;
};

export const Card = ({ title, aside, className = '', style, children }) => (
  <section className={['b-card', className].filter(Boolean).join(' ')} style={style}>
    {(title || aside) && (
      <header className="b-card-head">
        {title ? <h3 className="b-card-title">{title}</h3> : <span />}
        {aside}
      </header>
    )}
    {children}
  </section>
);

export const Row = ({ label, total = false, children }) => (
  <div className={total ? 'b-row is-total' : 'b-row'}>
    <span className="b-row-label">{label}</span>
    <span className="b-row-value">{children}</span>
  </div>
);

export const Button = ({ kind = 'default', small = false, block = false, className = '', type = 'button', ...rest }) => (
  <button
    type={type}
    className={['b-btn', kind !== 'default' && `b-btn-${kind}`, small && 'b-btn-small', block && 'b-btn-block', className].filter(Boolean).join(' ')}
    {...rest}
  />
);

export const Field = ({ label, hint, error, children }) => (
  <label className="b-field">
    <span className="b-field-label">{label}</span>
    {children}
    {hint && !error && <span className="b-field-hint">{hint}</span>}
    {error && <span className="b-field-error">{error}</span>}
  </label>
);

// Like Field, for a row of buttons (a <label> would pass a click on its text to the first button)
export const FieldGroup = ({ label, hint, children }) => (
  <div className="b-field" role="group" aria-label={label}>
    <span className="b-field-label">{label}</span>
    {children}
    {hint && <span className="b-field-hint">{hint}</span>}
  </div>
);

export const Notice = ({ tone = 'gold', children }) => (
  <div className={`b-notice b-notice-${tone}`} role={tone === 'red' ? 'alert' : undefined}>
    {children}
  </div>
);

export const Chip = ({ tone, children }) => <span className={tone ? `b-chip b-chip-${tone}` : 'b-chip'}>{children}</span>;

export const Loading = ({ text = 'Loading…' }) => <div className="b-loading">{text}</div>;

// A bar from 0 to 100%
export const Bar = ({ value, max, green = false, wide = false }) => {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className={['b-bar', green && 'is-green', wide && 'b-bar-wide'].filter(Boolean).join(' ')} role="img" aria-label={`${Math.round(pct)}%`}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
};

// Two or more buttons, one of them on
export const Choice = ({ value, onChange, options, disabled, small = false }) => (
  <div className={small ? 'b-choice b-choice-small' : 'b-choice'} role="group">
    {options.map((o) => (
      <button key={o.value} type="button" className={value === o.value ? 'is-on' : ''} aria-pressed={value === o.value} onClick={() => onChange(o.value)} disabled={disabled}>
        {o.label}
      </button>
    ))}
  </div>
);

// A box on the page that asks first. Closes with Esc or a click outside (not while saving).
export const Modal = ({ title, onClose, busy = false, footer, children }) => {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);
  return (
    <div
      className="b-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="b-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <h2 className="b-dialog-title">{title}</h2>
        {children}
        {footer && <div className="b-dialog-foot">{footer}</div>}
      </div>
    </div>
  );
};

// The envelopes as choices in a list: "Shield (EGP 52,902.80)"
export const EnvelopeSelect = ({ envelopes, value, onChange, disabled, only, placeholder = 'Choose…' }) => (
  <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
    <option value="">{placeholder}</option>
    {envelopes
      .filter((e) => !only || only(e))
      .map((e) => (
        <option key={e.id} value={e.id}>
          {e.name} ({formatEgp(e.balance)})
        </option>
      ))}
  </select>
);
