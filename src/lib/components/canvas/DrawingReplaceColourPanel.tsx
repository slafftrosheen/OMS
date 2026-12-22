import React, { useEffect, useRef, useState } from 'react';
import { useEditor, useValue } from '@tldraw/tldraw';
import { cadRevision } from './cad-plans';
import {
  applyColourReplacement, colourChannels, isDrawingRgb, replacementPalette, reviewColourReplacement,
  validColourOptions, type ColourReview, type ColourScope
} from './drawing-replace-colour';
import { useReplaceColourText } from './replace-colour-copy';
import './replace-colour.css';

const listLimit = 256;

export function DrawingReplaceColourPanel({ focusRequest = 0, active = true }: { focusRequest?: number; active?: boolean }) {
  const editor = useEditor(), t = useReplaceColourText();
  const panel = useRef<HTMLDetailsElement>(null), first = useRef<HTMLSelectElement>(null);
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<ColourScope>('page');
  const [filter, setFilter] = useState(''), [source, setSource] = useState(''), [target, setTarget] = useState('#000000');
  const [fields, setFields] = useState({ fill: true, outline: true, stops: false });
  const [review, setReview] = useState<ColourReview>();
  const [status, setStatus] = useState<number>();
  // A visited docker stays mounted behind other tools. Suspend full-page
  // palette scans and review snapshots while its controls are hidden.
  const visible = active && open;
  const colours = useValue('Replace colour palette', () => visible ? replacementPalette(editor, scope) : [], [editor, visible, scope]);
  const readOnly = useValue('Replace colour permissions', () => editor.getInstanceState().isReadonly, [editor]);
  const revision = useValue('Replace colour revision', () => visible && review ? cadRevision(editor) : '', [editor, visible, !!review]);
  const filtered = colours.length > listLimit && filter ? colours.filter(rgb => rgb.includes(filter.toLowerCase())) : colours;
  const choices = filtered.slice(0, listLimit);
  const find = choices.includes(source) ? source : choices[0] ?? '';
  const options = { ...fields, source: find, target: target.toLowerCase(), scope };
  const stale = review && (review.revision !== revision || review.key !== JSON.stringify(options));
  const help = !find ? t.noColours : !isDrawingRgb(target) ? t.invalid : find === options.target ? t.same
    : !colourChannels.some(key => fields[key]) ? t.fields : '';

  useEffect(() => {
    if (!focusRequest || !panel.current) return;
    panel.current.open = true;
    setOpen(true);
    const frame = requestAnimationFrame(() => first.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [focusRequest]);

  function preview() {
    setStatus(undefined);
    try { setReview(reviewColourReplacement(editor, options)); }
    catch { setReview(undefined); setStatus(-1); }
  }
  return <details className="drawing-shortcuts drawing-cad drawing-replace-colour" ref={panel} data-testid="drawing-replace-colour"
    onToggle={event => {
      const shown = event.currentTarget.open;
      setOpen(shown); setReview(undefined); setStatus(undefined);
      if (shown) {
        setScope(editor.getSelectedShapeIds().length ? 'selection' : 'page');
        setFilter(''); setSource('');
      }
    }}>
    <summary>{t.title}</summary>
    {visible && <>
      <fieldset className="drawing-cad-fields" disabled={readOnly} onChange={() => setStatus(undefined)}>
        <label className="drawing-cad-field"><span>{t.scope}</span>
          <select ref={first} value={scope} data-testid="replace-colour-scope" onChange={event => {
            setScope(event.currentTarget.value as ColourScope); setFilter(''); setSource('');
          }}>
            <option value="selection">{t.selection}</option><option value="page">{t.page}</option>
          </select>
        </label>
        {colours.length > listLimit && <label className="drawing-cad-field"><span>{t.filter} ({choices.length}/{filtered.length})</span>
          <input type="search" value={filter} maxLength={7} data-testid="replace-colour-filter"
            onChange={event => setFilter(event.currentTarget.value)}/>
        </label>}
        <label className="replace-colour-pair"><span>{t.source}</span>
          <span aria-hidden="true" className="replace-colour-chip" style={{ backgroundColor: find || 'transparent' }}/>
          <select value={find} disabled={!choices.length} data-testid="replace-colour-source"
            onChange={event => setSource(event.currentTarget.value)}>
            {choices.map(rgb => <option key={rgb} value={rgb}>{rgb.toUpperCase()}</option>)}
          </select>
        </label>
        <div className="replace-colour-pair"><span>{t.target}</span>
          <input type="color" aria-label={t.target} data-testid="replace-colour-picker" value={isDrawingRgb(target) ? options.target : '#000000'}
            onChange={event => setTarget(event.currentTarget.value)}/>
          <input type="text" aria-label={t.hex} aria-invalid={!isDrawingRgb(target)} data-testid="replace-colour-hex"
            value={target} maxLength={7} spellCheck={false} onChange={event => setTarget(event.currentTarget.value)}/>
        </div>
        <fieldset className="replace-colour-checks">
          <legend>{t.channels}</legend>
          {colourChannels.map(key => <label key={key}><input type="checkbox" checked={fields[key]} data-testid={'replace-colour-' + key}
            onChange={event => setFields({ ...fields, [key]: event.currentTarget.checked })}/>{t[key]}</label>)}
        </fieldset>
        {help && <p className="drawing-help">{help}</p>}
        <button type="button" disabled={!validColourOptions(options)} data-testid="replace-colour-review" onClick={preview}>{t.review}</button>
      </fieldset>
      {review && <div className="drawing-cad-report" data-testid="replace-colour-results">
        {stale ? <p role="status">{t.stale}</p> : !review.ids.length ? <p role="status">{t.empty}</p> :
          <dl className="drawing-cad-values">
            <dt>{t.objects}</dt><dd>{review.ids.length}</dd>
            {colourChannels.map(key => review.options[key] && <React.Fragment key={key}><dt>{t[key]}</dt><dd>{review.counts[key]}</dd></React.Fragment>)}
          </dl>}
        <button type="button" disabled={readOnly || stale || !review.ids.length} data-testid="replace-colour-apply" onClick={() => {
          if (stale || readOnly) return;
          const ok = applyColourReplacement(editor, review);
          setStatus(ok ? review.ids.length : -1); setReview(undefined);
        }}>{t.apply}</button>
      </div>}
      {status !== undefined && <p className="drawing-help" role={status < 0 ? 'alert' : 'status'}>{status < 0 ? t.failed : t.done + ' · ' + status}</p>}
      <p className="drawing-help">{t.limits}</p>
    </>}
  </details>;
}
