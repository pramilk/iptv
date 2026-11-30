import React, { useRef, useState } from 'react';

// The app's own passcode popup. `validate(value)` returns an error message, or nothing when the value is accepted;
// a rejected value keeps the popup open so it can be typed again. onDone gets the value, or null when cancelled.
export default function PinDialog({ title, message, confirmLabel = 'Unlock', cancelLabel = 'Cancel', allowEmpty = false, validate, onDone }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const input = useRef(null);
  const submit = async (e) => {
    e.preventDefault();
    const problem = await validate(value);
    if (!problem) return onDone(value);
    setError(problem);
    setValue('');
    input.current?.focus();
    return undefined;
  };
  return (
    <div className="modal" onMouseDown={(e) => { if (e.target === e.currentTarget) onDone(null); }}>
      <form className="pin" role="dialog" aria-modal="true" aria-labelledby="pin-title" onSubmit={submit}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onDone(null); } }}>
        <div className="pin-icon" aria-hidden="true">🔒</div>
        <h2 id="pin-title">{title}</h2>
        {message && <p className="muted small">{message}</p>}
        <div className={`pin-boxes ${error ? 'bad' : ''}`}>
          <input ref={input} type="password" inputMode="numeric" autoComplete="off" maxLength={4} aria-label="PIN" autoFocus
            value={value} onChange={(e) => { setValue(e.target.value.replace(/\D/g, '')); setError(''); }} />
          {[0, 1, 2, 3].map((i) => <span key={i} aria-hidden="true" className={i < value.length ? 'full' : i === value.length ? 'next' : ''} />)}
        </div>
        <div className="pin-error" role="alert">{error}</div>
        <div className="pin-btns">
          <button type="button" onClick={() => onDone(null)}>{cancelLabel}</button>
          <button className="pri" disabled={!allowEmpty && value.length < 4}>{confirmLabel}</button>
        </div>
      </form>
    </div>
  );
}
