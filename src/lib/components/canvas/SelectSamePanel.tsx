import React, { useEffect, useRef, useState } from 'react';
import { useEditor, useValue } from '@tldraw/tldraw';
import {
  applySelectSame, inspectSelectSameReference, prepareSelectSame, selectSameCriteria,
  selectSameModes, selectSameResults, selectSameRevision, type SelectSameFields,
  type SelectSamePlan, type SelectSameError
} from './drawing-select-same';
import { useSelectSameText } from './select-same-copy';
import './select-same.css';

export function DrawingSelectSamePanel({ focusRequest = 0 }: { focusRequest?: number }) {
  const editor = useEditor(), label = useSelectSameText(), panel = useRef<HTMLDetailsElement>(null);
  const first = useRef<HTMLInputElement>(null);
  const [fields, setFields] = useState<SelectSameFields>({ type: true, fill: false, outline: false, opacity: false });
  const [plan, setPlan] = useState<SelectSamePlan>(), [notice, setNotice] = useState<SelectSameError | 'selected' | ''>('');
  const [count, setCount] = useState(0);
  const [includeReference, setIncludeReference] = useState(true);
  const revision = useValue('select same revision', () => plan ? selectSameRevision(editor) : '', [editor, !!plan]);
  const available = useValue('select same availability', () => inspectSelectSameReference(editor, fields), [editor, fields]);
  const stale = !!plan && (plan.revision !== revision || selectSameCriteria.some(key => !!plan.fields[key] !== !!fields[key]));
  const results = useValue('Select Same result sizes', () => {
    if (!plan || stale) return null;
    const selected = editor.getSelectedShapeIds();
    return { selected: selected.length, ...selectSameResults(plan, selected, includeReference) };
  }, [editor, plan, stale, includeReference]);
  useEffect(() => {
    if (!focusRequest) return;
    if (panel.current) panel.current.open = true;
    first.current?.focus();
  }, [focusRequest]);
  return <details className="drawing-shortcuts drawing-select-same" ref={panel} data-testid="drawing-select-same">
    <summary>{label('title')}</summary>
    <p className="drawing-help">{label('hint')}</p>
    <fieldset className="select-same-fields">
      <legend>{label('criteria')}</legend>
      {selectSameCriteria.map((key, index) => <label key={key}>
        <input ref={index === 0 ? first : undefined} type="checkbox" checked={!!fields[key]}
          data-testid={'select-same-' + key}
          onChange={event => {
            const checked = event.currentTarget.checked;
            setFields(current => ({ ...current, [key]: checked }));
            setNotice('');
          }}/>
        <span>{label(key)}</span>
      </label>)}
    </fieldset>
    <div className="drawing-arrange"><button type="button" data-testid="select-same-preview" disabled={!available.ok} onClick={() => {
      const result = prepareSelectSame(editor, fields); setNotice('');
      if (result.ok === true) setPlan(result.value); else { setPlan(undefined); setNotice(result.error); }
    }}>{label('preview')}</button></div>
    {available.ok === false && (!plan || stale) && <p className="drawing-help">{label(available.error)}</p>}
    {stale && <p role="status">{label('changed')}</p>}
    {plan && results && <div className="drawing-cad-report">
      <label className="select-same-reference">
        <input type="checkbox" data-testid="select-same-includeReference" checked={includeReference}
          onChange={event => { setIncludeReference(event.currentTarget.checked); setNotice(''); }}/>
        {label('includeReference')}
      </label>
      <p role="status" data-testid="select-same-results">{label('matches')
        .replace('{count}', String(results.replace.length)).replace('{total}', String(plan.inspected))}</p>
      <p className="drawing-help">{label('reviewHint')}</p>
      <div className="drawing-arrange select-same-actions">{selectSameModes.map(mode => <button key={mode}
        type="button" data-testid={'select-same-' + mode} aria-label={label(mode)}
        disabled={!results.replace.length || (!results.selected && (mode === 'subtract' || mode === 'intersect'))}
        onClick={() => {
          const result = applySelectSame(editor, plan, mode, includeReference);
          if (result.ok === true) { setCount(result.value); setNotice('selected'); setPlan(undefined); }
          else setNotice(result.error);
        }}><span>{label(mode)}</span> <strong>{results[mode].length}</strong></button>)}</div>
    </div>}
    {notice && <p className="drawing-help" role="status">{label(notice).replace('{count}', String(count))}</p>}
    <p className="drawing-help">{label('limits')}</p>
  </details>;
}
