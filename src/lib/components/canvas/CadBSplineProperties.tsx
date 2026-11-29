import React, { useState } from 'react';
import { useEditor, useValue } from '@tldraw/tldraw';
import { CAD_CURVE_NODE_LIMIT } from './cad-curves';
import { cadPointToCanvas, canvasPointToCad, readCadSettings } from './cad-settings';
import { readBSpline, recoverBSpline } from './cad-bspline-controls';
import { changeBSplineCount, editingBSpline, enterBSplineControls, leaveBSplineControls, placeBSplineControls, selectBSplineControls } from './cad-bspline-edit';
import { useNodeArrangeText } from './node-arrange-copy';
import { DrawingIcon } from './drawing-icons';
import type { CadBezierShape } from './shapes/CadBezierShape';

function SplineNumber({ label, value, apply, disabled, step }: {
  label: string; value: number; apply: (value: number) => boolean; disabled: boolean; step: number | 'any';
}) {
  const [draft, setDraft] = useState<string | null>(null), [invalid, setInvalid] = useState(false);
  return <input type="number" aria-label={label} title={label} aria-invalid={invalid} disabled={disabled}
    step={step} value={draft ?? value} onChange={e => { setDraft(e.currentTarget.value); setInvalid(false); }}
    onBlur={() => {
      if (draft === null) return;
      const number = draft.trim() ? Number(draft) : NaN;
      if (!Number.isFinite(number) || !apply(number)) { setInvalid(true); return; }
      setDraft(null);
    }} onKeyDown={e => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
      if (e.key === 'Escape') { e.preventDefault(); setDraft(null); setInvalid(false); }
    }} />;
}

export function CadBSplineProperties({ disabled, onResult }: { disabled: boolean; onResult: (ok: boolean) => void }) {
  const editor = useEditor(), t = useNodeArrangeText();
  const data = useValue('B-spline property bar', () => {
    const shape = editor.getOnlySelectedShape() as CadBezierShape | undefined;
    if (shape?.type !== 'cad-bezier') return null;
    const recorded = readBSpline(shape);
    if (!recorded && !recoverBSpline(shape.props.contours)) return null;
    const state = editingBSpline(editor), settings = readCadSettings(editor);
    const page = state?.active === undefined ? null : editor.getShapePageTransform(shape).applyToPoint(state.controls[state.active]);
    return { state, recorded, settings, page, point: page && settings ? canvasPointToCad(page, settings) : page };
  }, [editor]);
  if (!data) return null;
  const { state, point, settings } = data;
  const unit = settings?.unit ?? 'px';
  const name = t(data.recorded ? 'splineControls' : 'recoverSpline');
  return <>
    <button type="button" className="drawing-button" aria-label={name} title={name} aria-pressed={!!state}
      data-testid="drawing-edit-bspline" disabled={disabled} onClick={() => {
        if (state) leaveBSplineControls(editor); else onResult(enterBSplineControls(editor));
        editor.focus();
      }}><DrawingIcon name="cad-bspline"/></button>
    {state && <div className="drawing-pick-bar" role="group" aria-label={t('splineControls')}>
      <label className="drawing-pick-value"><span aria-hidden="true">#</span>
        <SplineNumber key={state.shape.id+':'+state.active} label={t('controlNumber')} value={(state.active ?? -1)+1} disabled={disabled} step={1}
          apply={n => selectBSplineControls(editor, [n-1])}/></label>
      <span className="drawing-unit">/ {state.controls.length}</span>
      {point && <div className="drawing-pick-pair">{(['x','y'] as const).map(axis => <label className="drawing-pick-value" key={axis}>
        <span aria-hidden="true">{axis.toUpperCase()}</span>
        <SplineNumber key={[state.shape.id,state.indices,point.x,point.y,unit].join(':')} label={t(axis === 'x' ? 'splineX' : 'splineY')+' ('+unit+')'}
          value={Number(point[axis].toFixed(settings?.precision ?? 3))} disabled={disabled} step={settings?.nudge ?? 1}
          apply={value => {
            const live = editingBSpline(editor);
            if (live?.shape.id !== state.shape.id || live.shape.props.contours !== state.shape.props.contours
                || live.indices.join() !== state.indices.join()) return false;
            const target = { ...point, [axis]: value };
            return placeBSplineControls(editor, settings ? cadPointToCanvas(target, settings) : target);
          }}/></label>)}</div>}
      {(['insert','remove'] as const).map(action => <button type="button" className="drawing-button" key={action}
        title={t(action === 'insert' ? 'insertControl' : 'removeControl')} aria-label={t(action === 'insert' ? 'insertControl' : 'removeControl')}
        disabled={disabled || state.active === undefined || (action === 'insert'
          ? state.controls.length >= CAD_CURVE_NODE_LIMIT : state.controls.length - state.indices.length < 2)}
        onClick={() => { onResult(changeBSplineCount(editor, action)); editor.focus(); }}>
        <span aria-hidden="true">{action === 'insert' ? '+' : '−'}</span></button>)}
    </div>}
  </>;
}
