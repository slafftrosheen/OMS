import React, { useEffect, useRef, useState } from 'react';
import { useEditor } from '@tldraw/tldraw';
import { curveBounds, curvePathData } from './cad-curves';
import { prepareBatchJoin, type BatchJoinOptions } from './cad-join-batch';
import { applyCadPlan, CadOperationError } from './cad-plans';
import { canWriteCadSnapSettings } from './cad-snap-settings';
import type { CadSettings } from './cad-settings';
import { useBatchJoinText } from './join-batch-copy';

type Review = ReturnType<typeof prepareBatchJoin> & { key: string };
function failure(error: unknown) {
  const code = error instanceof CadOperationError ? error.code : '';
  switch (code) {
    case 'tolerance': return 'toleranceError';
    case 'noMatch': case 'ambiguous': case 'incompatible': case 'limit': case 'degenerate': return code;
    default: return 'blocked';
  }
}

export function CadJoinBatchPanel({ settings, revision, disabled, focusSequence, gapRequest }: {
  settings: CadSettings | null; revision: string; disabled: boolean; focusSequence?: number; gapRequest?: { toleranceMm: number };
}) {
  const editor = useEditor(), t = useBatchJoinText();
  const panel = useRef<HTMLDetailsElement>(null), input = useRef<HTMLInputElement>(null);
  const [gap, setGap] = useState('0.1'), [close, setClose] = useState(true);
  const [mode, setMode] = useState<BatchJoinOptions['mode']>('bridge');
  const [review, setReview] = useState<Review>(), [message, setMessage] = useState<keyof typeof t>();
  const key = JSON.stringify([settings, gap, close, mode]);
  const stale = review && (review.key !== key || review.plan.revision !== revision);
  const bounds = review && curveBounds(review.plan.contours);
  const padding = bounds ? Math.max(bounds.w, bounds.h, .001) * .06 : 0;
  function openPanel() {
    if (!panel.current) return;
    panel.current.open = true;
    input.current?.focus({ preventScroll: true });
    panel.current.scrollIntoView({ block: 'nearest' });
  }
  useEffect(() => { if (focusSequence !== undefined) openPanel(); }, [focusSequence]);
  useEffect(() => {
    if (!gapRequest) return;
    setGap(String(gapRequest.toleranceMm));
    setMode('bridge');
    setClose(true);
    setReview(undefined);
    setMessage(undefined);
    openPanel();
  }, [gapRequest]);
  return <details className="drawing-cad-section" data-testid="drawing-join-batch" ref={panel}>
    <summary>{t.title}</summary>
    <p className="drawing-help">{t.help}</p>
    <form onSubmit={event => {
      event.preventDefault();
      if (disabled || !settings || !canWriteCadSnapSettings(editor)) return;
      setMessage(undefined);
      try { setReview({ ...prepareBatchJoin(editor, settings, { toleranceMm: Number(gap), mode, close }), key }); }
      catch (error) { setReview(undefined); setMessage(failure(error)); }
    }}>
      <fieldset className="drawing-cad-fields" disabled={disabled || !settings} onChange={() => setMessage(undefined)}>
        <label className="drawing-cad-field"><span>{t.tolerance}</span>
          <input ref={input} data-testid="drawing-join-batch-tolerance" type="number" step="any" min={.001} max={1}
            required value={gap} onChange={event => setGap(event.currentTarget.value)}/></label>
        <label className="drawing-cad-field"><span>{t.mode}</span>
          <select data-testid="drawing-join-batch-mode" value={mode} onChange={event => setMode(event.currentTarget.value as typeof mode)}>
            <option value="bridge">{t.bridge}</option><option value="merge">{t.merge}</option>
          </select></label>
        {mode === 'merge' && <p className="drawing-help">{t.mergeHelp}</p>}
        <label className="drawing-cad-check"><input type="checkbox" data-testid="drawing-join-batch-close"
          checked={close} onChange={event => setClose(event.currentTarget.checked)}/><span>{t.close}</span></label>
        <button type="submit" data-testid="drawing-join-batch-review">{t.preview}</button>
      </fieldset>
    </form>
    {review && bounds && <div className="drawing-cad-report" data-testid="drawing-join-batch-results">
      {stale ? <p role="status">{t.stale}</p> : <>
        <svg className="drawing-cad-preview" role="img" aria-label={t.preview}
          viewBox={[bounds.x - padding, bounds.y - padding, bounds.w + 2 * padding, bounds.h + 2 * padding].join(' ')}>
          <path d={curvePathData(review.plan.contours)} vectorEffect="non-scaling-stroke" />
          {review.joints.map((p, index) => <circle key={index} cx={p.x} cy={p.y} r={padding / 4}
            fill="var(--bg-1)" stroke="var(--ink-primary)" vectorEffect="non-scaling-stroke"/>)}
        </svg>
        <dl className="drawing-cad-values">
          <dt>{t.joints}</dt><dd>{review.joints.length}</dd>
          <dt>{t.gap}</dt><dd>{Number(review.maxGapMm.toFixed(7))}</dd>
          <dt>{t.closed}</dt><dd>{review.closed}</dd>
          <dt>{t.open}</dt><dd>{review.plan.contours.length - review.closed}</dd>
          <dt>{t.unmatched}</dt><dd>{review.unmatched}</dd>
          {review.retainedClosed>0&&<><dt>{t.retainedClosed}</dt><dd>{review.retainedClosed}</dd></>}
          <dt>{t.replace}</dt><dd>{review.plan.removeIds.length}</dd>
        </dl>
        {review.plan.warnings.includes('join-arc-approximation') && <p className="drawing-help">{t.arc}</p>}
        {review.plan.warnings.includes('reference-appearance') && <p className="drawing-help">{t.paint}</p>}
      </>}
      <button type="button" data-testid="drawing-join-batch-apply" disabled={disabled || !settings || stale} onClick={() => {
        if (stale || disabled || !settings) return;
        const ok = canWriteCadSnapSettings(editor) && applyCadPlan(editor, review.plan);
        setMessage(ok ? 'done' : 'failed'); setReview(undefined);
      }}>{t.apply}</button>
    </div>}
    {message && <p className="drawing-help" role={message === 'done' ? 'status' : 'alert'}>{t[message]}</p>}
  </details>;
}
