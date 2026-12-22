import React, { useEffect, useRef, useState } from 'react';
import { useEditor, useValue } from '@tldraw/tldraw';
import { CadOperationError, cadRevision } from './cad-plans';
import { canvasPointToCad, type CadPoint, type CadSettings } from './cad-settings';
import { arrangementRoots } from './drawing-arrange';
import { drawingObjectName } from './drawing-operations';
import { TRANSFORM_ANCHORS } from './drawing-transform';
import { useTransformText } from './transform-copy';
import { applySwapPlan, prepareSwapPlan, type SwapOptions, type SwapPlan } from './drawing-swap';
import { useSwapText } from './swap-copy';

interface Props { settings: CadSettings | null; focusRequest?: number; active: boolean }

export function DrawingSwapPanel({ settings, focusRequest, active }: Props) {
  const editor = useEditor(), t = useSwapText(), transform = useTransformText();
  const first = useRef<HTMLSelectElement>(null);
  const [options, setOptions] = useState<SwapOptions>({ axis: 'both', anchor: 'center' });
  const [review, setReview] = useState<{ key: string; plan: SwapPlan }>();
  const [status, setStatus] = useState<keyof typeof t>();
  const readonly = useValue('Swap permissions', () => editor.getInstanceState().isReadonly, [editor]);
  const pair = useValue('Swap selection', () => active && arrangementRoots(editor).length === 2, [editor, active]);
  const revision = useValue('Swap preview revision', () => active && review ? cadRevision(editor) : '', [editor, active, !!review]);
  useEffect(() => { if (active && focusRequest) first.current?.focus(); }, [active, focusRequest]);
  if (!active) return null;
  const key = JSON.stringify([options, settings]);
  const stale = review && (review.key !== key || review.plan.revision !== revision);
  const change = (patch: Partial<SwapOptions>) => { setOptions({ ...options, ...patch }); setStatus(undefined); };
  function preview() {
    setStatus(undefined);
    try { setReview({ plan: prepareSwapPlan(editor, options), key }); }
    catch (error) {
      setReview(undefined);
      const code = error instanceof CadOperationError ? error.code : '';
      setStatus(code === 'coincident' || code === 'selection' || code === 'busy' ? code :
        code === 'arrangeBounds' ? 'bounds' : code === 'arrangeProtected' || code === 'arrangeUnsupported' ? 'protected' : 'failed');
    }
  }
  return <section className="drawing-transform" aria-label={t.title} data-testid="drawing-swap">
    <p className="drawing-help">{readonly ? t.protected : !pair ? t.selection : t.help}</p>
    <fieldset className="drawing-workbench-fields" disabled={readonly}>
      <label><span>{t.axis}</span><select ref={first} value={options.axis} data-testid="drawing-swap-axis"
        onChange={event => change({ axis: event.target.value as SwapOptions['axis'] })}>
        {(['both', 'x', 'y'] as const).map(axis => <option key={axis} value={axis}>{t[axis]}</option>)}
      </select></label>
      <fieldset className="drawing-transform-anchor">
        <legend>{transform('reference')}</legend>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 3 }}>
          {TRANSFORM_ANCHORS.map((anchor, index) => <button key={anchor} type="button" aria-label={transform(anchor)}
            data-testid={'drawing-swap-reference-' + index} title={transform(anchor)} aria-pressed={options.anchor === anchor}
            onClick={() => change({ anchor })}>
            <span aria-hidden="true">{options.anchor === anchor ? '●' : '○'}</span>
          </button>)}
        </div>
      </fieldset>
      <button type="button" data-testid="drawing-swap-preview" disabled={!pair} onClick={preview}>{t.preview}</button>
    </fieldset>
    {review && <div className="drawing-cad-report">
      {stale ? <p className="drawing-help" role="status">{t.stale}</p> : <SwapPreview plan={review.plan} settings={settings}/>}
      <button type="button" data-testid="drawing-swap-apply" disabled={readonly || !pair || stale} onClick={() => {
        if (stale || readonly || !pair) return;
        const ok = applySwapPlan(editor, review.plan);
        setStatus(ok ? 'done' : 'failed'); setReview(undefined);
        if (ok) editor.focus();
      }}>{t.apply}</button>
    </div>}
    {status && <p className="drawing-help" role={status === 'done' ? 'status' : 'alert'}>{t[status]}</p>}
  </section>;
}

function SwapPreview({ plan, settings }: { plan: SwapPlan; settings: CadSettings | null }) {
  const editor = useEditor(), t = useSwapText();
  const rows = plan.sources.map(({ id, bounds, point }, index) => {
    const { delta } = plan.placements[index], shape = editor.getShape(id);
    return {
      id, bounds, point, delta, label: index ? 'B' : 'A', name: shape ? drawingObjectName(shape) : '',
      colour: index ? 'var(--ink-primary)' : 'var(--drawing-accent, #2563eb)',
      target: { x: point.x + delta.x, y: point.y + delta.y }
    };
  });
  const boxes = rows.flatMap(({ bounds, delta }) => [bounds, { ...bounds, x: bounds.x + delta.x, y: bounds.y + delta.y }]);
  const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
  const w = Math.max(...boxes.map(b => b.x + b.w)) - x, h = Math.max(...boxes.map(b => b.y + b.h)) - y;
  const pad = Math.max(w, h, 1) * .14;
  function xy(point: CadPoint) {
    const p = settings ? canvasPointToCad(point, settings) : { x: point.x, y: -point.y };
    return [p.x, p.y].map(n => Number(n.toFixed(settings?.precision ?? 2))).join(', ');
  }
  return <div data-testid="drawing-swap-results">
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
      {[t.before, t.after].map((title, i) => <div key={title}>
        <p className="drawing-help">{title}</p>
        <svg role="img" aria-label={title} viewBox={[x - pad, y - pad, w + pad * 2, h + pad * 2].join(' ')}
          style={{ width: '100%', height: 110 }}>
          {rows.map(({ id, delta, bounds, point, colour, label }) => <g key={id}
            transform={i ? `translate(${delta.x} ${delta.y})` : undefined}>
            <rect x={bounds.x} y={bounds.y} width={bounds.w} height={bounds.h} fill="none" stroke={colour} strokeWidth={1.5}
              strokeDasharray={label === 'A' ? undefined : '4 2'} vectorEffect="non-scaling-stroke" />
            <circle cx={point.x} cy={point.y} r={pad * .22} fill={colour} />
            <text x={point.x} y={point.y - pad * .34} fill={colour} textAnchor="middle" fontSize={pad * .75}>{label}</text>
          </g>)}
        </svg>
      </div>)}
    </div>
    {rows.map(row => <p className="drawing-help" key={row.id} style={{ overflowWrap: 'anywhere' }}>
      <strong style={{ color: row.colour }}>{row.label} · {row.name}</strong><br/>
      {xy(row.point)} → {xy(row.target)} {settings?.unit ?? 'px'}
    </p>)}
  </div>;
}
