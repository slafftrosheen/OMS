import React, { useEffect, useRef, useState } from 'react';
import { useEditor } from '@tldraw/tldraw';
import { curveBounds, curvePathData } from './cad-curves';
import { applyCadPlan, type CadPlan } from './cad-plans';
import { canvasPointToCad, unitMm, type CadSettings } from './cad-settings';
import { ARROW_DIRECTIONS, prepareParametricShape, verticalArrow, type ArrowDirection, type ParametricShapeKind, type ParametricShapeOptions } from './cad-parametric-shapes';
import { useParametricShapeText, parametricShapeError } from './parametric-shape-copy';

const numeric = (value: string) => value.trim() ? Number(value) : NaN;
const lengths = ['width', 'height', 'centerX', 'centerY', 'cornerSize', 'arrowWidth', 'arrowHeight', 'shaftWidth', 'headLength'] as const;
export function ParametricShapePanel({ settings, revision, disabled, focusSequence, focusArrow, focusSpiral }: {
  settings: CadSettings | null; revision: string; disabled: boolean; focusSequence?: number; focusArrow?: boolean; focusSpiral?: boolean;
}) {
  const editor = useEditor(), t = useParametricShapeText(), section = useRef<HTMLDetailsElement>(null);
  const focusedKind = focusSpiral ? 'spiral' : focusArrow ? 'block-arrow' : 'polygon';
  const [kind, setKind] = useState<ParametricShapeKind>(focusSequence !== undefined ? focusedKind : 'polygon');
  const spiral = kind === 'spiral';
  const [winding, setWinding] = useState<'cw' | 'ccw'>('ccw');
  const [spacing, setSpacing] = useState<'uniform' | 'growing'>('uniform');
  const [proportions, setProportions] = useState(true), [direction, setDirection] = useState<ArrowDirection>('right');
  const arrow = kind === 'block-arrow', width = arrow ? 'arrowWidth' : 'width', height = arrow ? 'arrowHeight' : 'height';
  const [corner, setCorner] = useState<ParametricShapeOptions['corner']>('sharp');
  const [values, setValues] = useState(() => {
    const center = settings ? canvasPointToCad(editor.getViewportPageBounds().center, settings) : { x: 0, y: 0 };
    const mm = unitMm(settings?.unit ?? 'mm');
    return { turns: '3', startRatio: '0', growth: '25', points: '6', step: '2', innerRatio: '50', width: String(100 / mm), height: String(100 / mm),
      arrowWidth: String(150 / mm), arrowHeight: String(60 / mm), shaftWidth: String(24 / mm), headLength: String(40 / mm),
      centerX: String(center.x), centerY: String(center.y), rotation: '0', cornerSize: String(2 / mm) };
  });
  const [review, setReview] = useState<{ plan: CadPlan; key: string }>(), [message, setMessage] = useState<Parameters<typeof t>[0]>();
  // Use the dimensions at focus time so clearing a numeric field mid-edit
  // does not drop the aspect ratio or accumulate rounding on each keystroke.
  const baseline = useRef(values);
  const oldUnit = useRef(settings?.unit ?? 'mm');
  useEffect(() => {
    const next = settings?.unit ?? 'mm', factor = unitMm(oldUnit.current) / unitMm(next);
    if (factor !== 1) setValues(current => {
      const nextValues = { ...current };
      for (const key of lengths)
        if (Number.isFinite(numeric(current[key]))) nextValues[key] = String(numeric(current[key]) * factor);
      return nextValues;
    });
    oldUnit.current = next;
  }, [settings?.unit]);
  useEffect(() => {
    if (focusSequence === undefined) return;
    setKind(current => focusedKind !== 'polygon' || current === 'spiral' || current === 'block-arrow' ? focusedKind : current);
    setMessage(undefined);
    if (section.current) section.current.open = true;
    section.current?.scrollIntoView({ block: 'nearest' });
    section.current?.querySelector('select')?.focus();
  }, [focusSequence, focusedKind]);
  const frame = { width: numeric(values[width]), height: numeric(values[height]),
    centerX: numeric(values.centerX), centerY: numeric(values.centerY), rotation: numeric(values.rotation) };
  const points = numeric(values.points), growth = numeric(values.growth);
  const options: ParametricShapeOptions = kind === 'spiral'
    ? { ...frame, kind, corner: 'sharp', turns: numeric(values.turns), winding, startRatio: numeric(values.startRatio) / 100,
      growth: spacing === 'uniform' ? 0 : growth > 0 ? growth / 100 : NaN }
    : kind === 'block-arrow'
    ? { ...frame, kind, corner: 'sharp', direction, shaftWidth: numeric(values.shaftWidth), headLength: numeric(values.headLength) }
    : { ...frame, kind, corner: kind === 'polygon' ? corner : 'sharp', points,
      step: numeric(values.step), innerRatio: numeric(values.innerRatio) / 100, cornerSize: numeric(values.cornerSize) };
  const key = JSON.stringify([settings, options]), stale = !!review && (review.key !== key || review.plan.revision !== revision);
  function changeDirection(next: ArrowDirection) {
    if (verticalArrow(next) !== verticalArrow(direction))
      setValues(current => ({ ...current, arrowWidth: current.arrowHeight, arrowHeight: current.arrowWidth }));
    setDirection(next);
    setMessage(undefined);
  }
  function fitArrow() {
    const length = verticalArrow(direction) ? frame.height : frame.width;
    const span = verticalArrow(direction) ? frame.width : frame.height;
    setValues(current => ({ ...current, shaftWidth: String(span * 0.4), headLength: String(Math.min(length * 0.3, span * 2 / 3)) }));
    setMessage(undefined);
  }
  function change(field: keyof typeof values, value: string) {
    const base = baseline.current;
    setMessage(undefined);
    setValues(current => {
      const next = { ...current, [field]: value };
      if (proportions && (field === width || field === height)) {
        const factor = numeric(value) / numeric(base[field]);
        const paired = field === width ? height : width;
        const scaled = arrow ? [paired, 'shaftWidth', 'headLength'] as const : [paired] as const;
        if (Number.isFinite(factor) && factor > 0) for (const key of scaled) {
          const result = numeric(base[key]) * factor;
          if (Number.isFinite(result) && result > 0) next[key] = String(result);
        }
      }
      return next;
    });
  }
  function field(name: keyof typeof values, min?: number, max?: number, step: number | 'any' = 'any') {
    const id = name === 'arrowWidth' ? 'width' : name === 'arrowHeight' ? 'height' : name;
    const labelKey = id === 'innerRatio' ? 'ratio' : spiral && id === 'rotation' ? 'startAngle' : id;
    return <label className="drawing-cad-field" key={name}><span>{t(labelKey)}{lengths.some(k => k === name) ? ' (' + (settings?.unit ?? 'mm') + ')' : ''}</span>
      <input data-testid={'parametric-' + id} type="number" value={values[name]} min={min} max={max} step={step} required
        onFocus={() => { baseline.current = values; }} onChange={event => change(name, event.target.value)}/></label>;
  }
  const bounds = review ? curveBounds(review.plan.contours) : null, padding = bounds ? Math.max(bounds.w, bounds.h, 1) * 0.05 : 1;
  return <details ref={section} className="drawing-cad-section" data-testid="vector-polygon">
    <summary>{t('title')}</summary>
    {!settings && <p className="drawing-help">{t('setup')}</p>}
    <form onSubmit={event => {
      event.preventDefault(); setMessage(undefined);
      if (!settings || disabled) return;
      try { setReview({ plan: prepareParametricShape(editor, settings, options), key }); }
      catch (error) {
        setReview(undefined);
        setMessage(arrow ? 'invalidArrow' : spiral
          ? error instanceof Error && error.message === 'spiral-limit' ? 'spiralLimit' : 'invalidSpiral'
          : parametricShapeError(error));
      }
    }}><fieldset className="drawing-cad-fields" disabled={disabled || !settings}>
      <label className="drawing-cad-field"><span>{t('kind')}</span><select data-testid="parametric-kind" value={kind} onChange={event => { setKind(event.target.value as ParametricShapeKind); setMessage(undefined); }}>
        {(['polygon', 'star', 'complex-star', 'block-arrow', 'spiral'] as const).map(value => <option key={value} value={value}>{t(value)}</option>)}
      </select></label>
      {spiral ? <>
        <label className="drawing-cad-field"><span>{t('spacing')}</span>
          <select data-testid="parametric-spacing" value={spacing} onChange={event => { setSpacing(event.target.value as typeof spacing); setMessage(undefined); }}>
            <option value="uniform">{t('uniform')}</option><option value="growing">{t('growing')}</option>
          </select>
        </label>
        {field('turns', .25, 64)}
        {spacing === 'growing' && field('growth', 1, 100)}
        {field('startRatio', 0, 99)}
        <label className="drawing-cad-field"><span>{t('direction')}</span>
          <select data-testid="parametric-winding" value={winding} onChange={event => { setWinding(event.target.value as typeof winding); setMessage(undefined); }}>
            <option value="ccw">{t('ccw')}</option><option value="cw">{t('cw')}</option>
          </select>
        </label>
      </> : arrow ? <label className="drawing-cad-field"><span>{t('direction')}</span>
        <select data-testid="parametric-direction" value={direction} onChange={event => changeDirection(event.target.value as ArrowDirection)}>
          {ARROW_DIRECTIONS.map(d => <option key={d} value={d}>{t(d)}</option>)}
        </select>
      </label> : field('points', kind === 'complex-star' ? 5 : 3, 64, 1)}
      {kind === 'star' && field('innerRatio', 10, 99.99)}
      {kind === 'complex-star' && field('step', 2, Number.isInteger(points) ? Math.floor((points - 1) / 2) : undefined, 1)}
      {field(width, 0.000001)}{field(height, 0.000001)}
      {arrow && <>{field('shaftWidth', 0.000001)}{field('headLength', 0.000001)}
        <button type="button" data-testid="parametric-fit" onClick={fitArrow}
          disabled={![frame.width, frame.height].every(n => Number.isFinite(n) && n > 0)}>{t('fit')}</button>
      </>}
      <label className="drawing-vector-check"><input data-testid="parametric-proportions" type="checkbox" checked={proportions} onChange={event => setProportions(event.target.checked)}/>{t('proportions')}</label>
      {field('centerX')}{field('centerY')}{field('rotation', -360, 360)}
      <button type="button" onClick={() => {
        if (!settings) return;
        const center = canvasPointToCad(editor.getViewportPageBounds().center, settings);
        setValues(current => ({ ...current, centerX: String(center.x), centerY: String(center.y) })); setMessage(undefined);
      }}>{t('viewCenter')}</button>
      {kind === 'polygon' && <><label className="drawing-cad-field"><span>{t('corner')}</span><select value={corner} onChange={event => { setCorner(event.target.value as typeof corner); setMessage(undefined); }}>
        {(['sharp', 'fillet', 'chamfer'] as const).map(value => <option key={value} value={value}>{t(value)}</option>)}
      </select></label>{corner !== 'sharp' && field('cornerSize', 0.000001)}</>}
      <button data-testid="parametric-preview" type="submit">{t('preview')}</button>
    </fieldset></form>
    <p className="drawing-help">{t(spiral ? 'spiralHelp' : arrow ? 'arrowHelp' : 'dimensionsHelp')}</p>
    {kind === 'complex-star' && <p className="drawing-help">{t('crossingHelp')}</p>}
    {kind === 'polygon' && corner !== 'sharp' && <p className="drawing-help">{t('cornerHelp')}</p>}
    {review && bounds && <div className="drawing-cad-report">
      <svg className="drawing-radial-preview" viewBox={[bounds.x - padding, bounds.y - padding, bounds.w + 2 * padding, bounds.h + 2 * padding].join(' ')} role="img" aria-label={t('preview')}>
        <path d={curvePathData(review.plan.contours)} fill="none" stroke="currentColor" strokeWidth="1" vectorEffect="non-scaling-stroke"/>
      </svg>
      <dl className="drawing-cad-values"><dt>{t('size')}</dt><dd>{(review.plan.widthMm / unitMm(settings?.unit ?? 'mm')).toFixed(settings?.precision ?? 2)} × {(review.plan.heightMm / unitMm(settings?.unit ?? 'mm')).toFixed(settings?.precision ?? 2)} {settings?.unit ?? 'mm'}</dd>
        <dt>{t(review.plan.contours[0]?.closed ? 'contours' : 'openContours')}</dt><dd>{review.plan.contours.length}</dd><dt>{t('nodeCount')}</dt><dd>{review.plan.contours.reduce((n, c) => n + c.nodes.length, 0)}</dd></dl>
      {stale && <p role="status">{t('stale')}</p>}
      <button data-testid="parametric-apply" type="button" disabled={disabled || !settings || stale} onClick={() => {
        const applied = applyCadPlan(editor, review.plan); setMessage(applied ? 'created' : 'failed');
        if (applied) setReview(undefined);
      }}>{t('apply')}</button>
    </div>}
    {message && <p className="drawing-help" role="status">{t(message)}</p>}
  </details>;
}
