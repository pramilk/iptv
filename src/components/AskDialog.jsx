import React, { useState } from 'react';

// The app's own popup for questions, in place of the browser's prompt / confirm boxes.
// With `inputLabel` it asks for text (and optionally a tick box); without, it is a yes / no question.
// onDone gets { text, checked }, or null when cancelled.
export default function AskDialog({ icon, title, message, inputLabel, maxLength = 40, checkLabel, checkHint, confirmLabel = 'OK', onDone }) {
  const [text, setText] = useState('');
  const [checked, setChecked] = useState(false);
  const ready = !inputLabel || !!text.trim();
  const submit = (e) => {
    e.preventDefault();
    if (ready) onDone({ text: text.trim(), checked });
  };
  return (
    <div className="modal" onMouseDown={(e) => { if (e.target === e.currentTarget) onDone(null); }}>
      <form className="pin ask" role="dialog" aria-modal="true" aria-labelledby="ask-title" onSubmit={submit}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') onDone(null); }}>
        {icon && <div className="pin-icon" aria-hidden="true">{icon}</div>}
        <h2 id="ask-title">{title}</h2>
        {message && <p className="muted small">{message}</p>}
        {inputLabel && (
          <label className="ask-field">{inputLabel}
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={maxLength} autoComplete="off" autoFocus />
          </label>
        )}
        {checkLabel && (
          <label className="ask-check">
            <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} aria-label={checkLabel} />
            <span>{checkLabel}{checkHint && <em className="muted small">{checkHint}</em>}</span>
          </label>
        )}
        <div className="pin-btns">
          {/* a yes / no question starts on Cancel, so a stray Enter changes nothing */}
          <button type="button" autoFocus={!inputLabel} onClick={() => onDone(null)}>Cancel</button>
          <button className="pri" disabled={!ready}>{confirmLabel}</button>
        </div>
      </form>
    </div>
  );
}
