import React, { useEffect, useId, useRef, useState } from 'react';
import { useEditor, useValue, type Editor, type TLShape } from '@tldraw/tldraw';
import { arcContour, curvePathData, mapContours, nodeAt, validContours, type CadBezierNode, type CadContour } from './cad-curves';
import { getSelectedCadNodes, isCadNodeEditing } from './cad-node-selection';
import { cadBoltCircle, selectedBoltReference, type BoltCircle } from './cad-bolt-circle';
import { cadDrillRow, MAX_DRILL_HOLES, type DrillRow } from './cad-drill-row';
import { cadShapeDxfGeometry, cadShapeHasCuttingClip, cadShapeHasNonCuttingRaster, cadShapeIsClipped } from './cad-dxf';
import { newCadOutlineMeta } from './drawing-outline-defaults';
import { applyCadPlan, assertCadEditable, makeCadPlan, type CadPlannedShape } from './cad-plans';
import {
  angledCadSegment, measureCadEdgeAngle, measureCadJointAngle, measureCadSegment, parallelCadSegment,
  productionPresetGeometry, productionPresets, segmentContour, type CadSegment, type ProductionPreset
} from './cad-production-geometry';
import { cadMmPerPixel, convertCadUnit, readCadSettings, unitMm, type CadSettings, type CadUnit } from './cad-settings';
import { useProductionToolsText } from './production-tools-copy';
import { applyDrawingGuideChange, prepareDrawingGuideChange } from './drawing-guides';
import { requestDrawingUi } from './drawing-ui-requests';

function straightBezier(start: CadBezierNode, end: CadBezierNode): CadSegment | null {
  const { x, y, length } = measureCadSegment({ start, end });
  if (length <= 1e-6) return null;
  const controls = [start, { x: start.x + start.outX, y: start.y + start.outY },
    { x: end.x + end.inX, y: end.y + end.inY }, end];
  const positions = controls.map(p => {
    const dx = p.x - start.x, dy = p.y - start.y;
    return {
      along: (x * dx + y * dy) / length,
      across: (x * dy - y * dx) / length
    };
  });
  return positions.every((p, i) => Math.abs(p.across) < 1e-8 && (!i || p.along >= positions[i - 1].along))
    ? { start, end } : null;
}

function selectedBezierEdges(editor: Editor, shape: TLShape, settings: CadSettings): CadSegment[] {
  if (shape.type !== 'cad-bezier' || !isCadNodeEditing(editor)) return [];
  const nodes = getSelectedCadNodes(editor);
  if (!nodes.length || nodes.length > 2 || (nodes[1] && nodes[0].contourIndex !== nodes[1].contourIndex)) return [];
  const [a, b] = nodes;
  const contour = (shape.props as { contours: CadContour[] }).contours[a.contourIndex];
  if (!contour || cadShapeIsClipped(editor, shape) || (shape.meta.omsVectorPaint as { clips?: unknown[] })?.clips?.length) return [];
  const next = (index: number) => contour.closed ? (index + 1) % contour.nodes.length : index + 1;
  const transform = editor.getShapePageTransform(shape);
  const factor = cadMmPerPixel(settings);
  function edge(i: number, j: number) {
    const start = contour.nodes[i], end = contour.nodes[j];
    if (!start || !end) return null;
    const [mapped] = mapContours([{ closed: false, nodes: [start, end] }], point => {
      const page = transform.applyToPoint(point);
      return { x: (page.x - settings.originX) * factor, y: (settings.originY - page.y) * factor };
    });
    return validContours([mapped]) ? straightBezier(mapped.nodes[0], mapped.nodes[1]) : null;
  }
  if (!b) {
    const last = contour.closed ? (a.nodeIndex + contour.nodes.length - 1) % contour.nodes.length : a.nodeIndex - 1;
    const before = edge(last, a.nodeIndex), after = edge(a.nodeIndex, next(a.nodeIndex));
    return before && after ? [before, after] : [];
  }
  const segment = next(a.nodeIndex) === b.nodeIndex ? edge(a.nodeIndex, b.nodeIndex)
    : next(b.nodeIndex) === a.nodeIndex ? edge(b.nodeIndex, a.nodeIndex) : null;
  return segment ? [segment] : [];
}

function straightSegment(editor: Editor, shape: TLShape, settings: CadSettings): CadSegment | null {
  try {
    const geometry = cadShapeDxfGeometry(editor, shape, settings);
    const entity = geometry.entity ?? (geometry.entities?.length === 1 ? geometry.entities[0] : undefined);
    if (entity?.type === 'polyline' && !entity.closed && entity.points.length === 2) {
      return { start: entity.points[0], end: entity.points[1] };
    }
    if (entity?.type === 'spline' && !entity.contour.closed && entity.contour.nodes.length === 2) {
      return straightBezier(entity.contour.nodes[0], entity.contour.nodes[1]);
    }
  } catch {
    // Malformed or out-of-range geometry does not supply a construction edge.
  }
  return null;
}

function selectedSegments(editor: Editor, settings: CadSettings | null) {
  const shapes = editor.getSelectedShapes();
  if (settings && shapes.length === 1 && isCadNodeEditing(editor)) {
    const edges = selectedBezierEdges(editor, shapes[0], settings);
    if (edges.length || getSelectedCadNodes(editor).length === 2) return edges;
  }
  return settings && shapes.length <= 2
    ? shapes.map(shape => straightSegment(editor, shape, settings)) : [];
}

function addGeometry(editor: Editor, settings: CadSettings, contours: CadContour[], name: string, shapes: CadPlannedShape[], groupResult = false, sourceIds: string[] = []) {
  try {
    const outline = newCadOutlineMeta(editor, settings);
    return applyCadPlan(editor, makeCadPlan(editor, settings, contours, {
      name, sourceIds, shapes: shapes.map(shape => ({ ...shape, opacity: 1, meta: { ...outline, ...shape.meta } })), groupResult
    }));
  } catch {
    return false;
  }
}

function addSegments(editor: Editor, settings: CadSettings, segments: CadSegment[], name: string) {
  const factor = cadMmPerPixel(settings);
  const contours = mapContours(segments.map(segmentContour), p => ({
    x: settings.originX + p.x / factor,
    y: settings.originY - p.y / factor
  }));
  const shapes: CadPlannedShape[] = contours.map(({ nodes }) => ({
    type: 'cad-path', x: nodes[0].x, y: nodes[0].y,
    props: { points: nodes.map(p => ({ x: p.x - nodes[0].x, y: p.y - nodes[0].y })), closed: false }
  }));
  return addGeometry(editor, settings, contours, name, shapes);
}

const numeric = (text: string) => text.trim() ? Number(text) : NaN;

function DrillPreview({ row }: { row: DrillRow }) {
  const { edge: { start, end }, shapes } = row;
  const radius = shapes[0].props.w / 2;
  const x = Math.min(start.x, end.x, ...shapes.map(shape => shape.x));
  const y = Math.min(start.y, end.y, ...shapes.map(shape => shape.y));
  const w = Math.max(start.x, end.x, ...shapes.map(shape => shape.x + shape.props.w)) - x;
  const h = Math.max(start.y, end.y, ...shapes.map(shape => shape.y + shape.props.h)) - y;
  const pad = Math.max(w, h) * .06;
  return <div className="drawing-clipart-preview" data-testid="drawing-drill-preview">
    <svg viewBox={`${x - pad} ${y - pad} ${w + 2 * pad} ${h + 2 * pad}`} fill="none" stroke="currentColor" aria-hidden="true">
      <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
      <rect x={start.x - pad / 4} y={start.y - pad / 4} width={pad / 2} height={pad / 2} fill="currentColor" stroke="none" />
      {shapes.map((shape, i) => <circle key={i} cx={shape.x + radius} cy={shape.y + radius} r={radius} vectorEffect="non-scaling-stroke" />)}
    </svg>
  </div>;
}

function drillReference(editor: Editor, segments: (CadSegment | null)[]) {
  if (segments.length !== 1 || !segments[0]) return;
  const source = editor.getOnlySelectedShape();
  if (!source || cadShapeHasNonCuttingRaster(source) || cadShapeHasCuttingClip(source)) return;
  try { assertCadEditable(editor, [source.id]); } catch { return; }
  return { id: source.id, segment: segments[0] };
}

function useDrillSection(focusRequest: number) {
  const section = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!focusRequest || !section.current) return;
    section.current.open = true;
    setOpen(true);
    const frame = requestAnimationFrame(() => {
      const first = section.current?.querySelector<HTMLElement>('select, input') ?? section.current?.querySelector('summary');
      first?.focus({ preventScroll: true });
      section.current?.scrollIntoView?.({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusRequest]);
  return { section, open, setOpen, failed, setFailed };
}

function DrillRowTools({ settings, segments, focusRequest }: {
  settings: CadSettings | null; segments: (CadSegment | null)[]; focusRequest: number;
}) {
  const editor = useEditor();
  const t = useProductionToolsText();
  const { section, open, setOpen, failed, setFailed } = useDrillSection(focusRequest);
  const [mode, setMode] = useState<'count' | 'pitch'>('count');
  const [draft, setDraft] = useState({ unit: 'mm' as CadUnit, count: '4', pitch: '100', diameter: '6', start: '10', end: '10', offset: '0' });
  const unit = settings?.unit ?? draft.unit;
  const reference = useValue('Drill row reference', () => open && settings ? drillReference(editor, segments) : undefined,
    [editor, open, settings, segments]);
  useEffect(() => {
    if (unit === draft.unit) return;
    const convert = (s: string) => s ? String(convertCadUnit(Number(s), draft.unit, unit)) : '';
    setDraft({ unit, count: draft.count, diameter: convert(draft.diameter), pitch: convert(draft.pitch),
      start: convert(draft.start), end: convert(draft.end), offset: convert(draft.offset) });
  }, [unit, draft]);

  const result = reference && settings && unit === draft.unit ? cadDrillRow(reference.segment, settings, {
    diameter: numeric(draft.diameter), start: numeric(draft.start), end: numeric(draft.end), offset: numeric(draft.offset),
    ...(mode === 'count' ? { mode, count: numeric(draft.count) } : { mode, pitch: numeric(draft.pitch) })
  }) : undefined;
  const row = typeof result === 'object' ? result : null;

  function create() {
    if (!row || !reference || !settings) return;
    const current = readCadSettings(editor);
    const latest = drillReference(editor, selectedSegments(editor, current));
    if (JSON.stringify([current, latest]) !== JSON.stringify([settings, reference])) { setFailed(true); return; }
    setFailed(!addGeometry(editor, settings, row.contours, t('drillRow'), row.shapes, true, [reference.id]));
  }

  return <details ref={section} className="drawing-cad-section" data-testid="drawing-drill-row"
    onToggle={event => { setOpen(event.currentTarget.open); setFailed(false); }}>
    <summary>{t('drillRow')}</summary>
    {open && (!reference || !settings ? <p className="drawing-help">{t(settings ? 'drillSelect' : 'documentRequired')}</p>
      : <form className="drawing-cad-fields" onSubmit={event => { event.preventDefault(); create(); }}>
        <label className="drawing-cad-field"><span>{t('drillSpacing')}</span>
          <select data-testid="drawing-drill-mode" value={mode} onChange={event => { setMode(event.target.value as typeof mode); setFailed(false); }}>
            <option value="count">{t('drillCount')}</option><option value="pitch">{t('drillPitch')}</option>
          </select>
        </label>
        {([mode, 'diameter', 'start', 'end', 'offset'] as const).map(key => {
          const label = { count: 'drillCount', pitch: 'drillPitch', diameter: 'drillDiameter',
            start: 'drillStart', end: 'drillEnd', offset: 'drillOffset' } as const;
          return <label key={key} className="drawing-cad-field"><span>{t(label[key])}{key !== 'count' && ` (${unit})`}</span>
            <input data-testid={`drawing-drill-${key}`} type="number" step={key === 'count' ? 1 : 'any'} required
              min={key === 'count' ? 2 : key === 'offset' ? undefined : 0} max={key === 'count' ? MAX_DRILL_HOLES : undefined}
              value={draft[key]} onChange={event => { setDraft({ ...draft, [key]: event.target.value }); setFailed(false); }} />
          </label>;
        })}
        <p className="drawing-help">{t('drillHelp')}</p>
        {row && <>
          <DrillPreview row={row}/>
          <p role="status" className="drawing-help" data-testid="drawing-drill-actual">{t('drillActual')
            .replace('{count}', String(row.shapes.length)).replace('{pitch}', `${row.pitch.toFixed(settings.precision)} ${unit}`)}</p>
        </>}
        {typeof result === 'string' && <p className="drawing-help is-error" role="alert">{t(result).replace('{max}', String(MAX_DRILL_HOLES))}</p>}
        {failed && <p className="drawing-help is-error" role="alert">{t('failed')}</p>}
        <button type="submit" disabled={!row} data-testid="drawing-drill-create">{t('drillCreate')}</button>
      </form>)}
  </details>;
}

function BoltPreview({ pattern }: { pattern: BoltCircle }) {
  const { reference: { center, radius }, pitchRadius, shapes } = pattern;
  const hole = shapes[0].props.w / 2, extent = Math.max(radius, pitchRadius + hole) * 1.08;
  return <div className="drawing-clipart-preview" data-testid="drawing-bolt-preview">
    <svg viewBox={`${center.x - extent} ${center.y - extent} ${2 * extent} ${2 * extent}`} fill="none" stroke="currentColor" aria-hidden="true">
      <circle cx={center.x} cy={center.y} r={radius} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
      {radius !== pitchRadius && <circle cx={center.x} cy={center.y} r={pitchRadius} strokeDasharray="1 3" opacity=".6" vectorEffect="non-scaling-stroke"/>}
      <line x1={center.x} y1={center.y} x2={shapes[0].x + hole} y2={shapes[0].y + hole} opacity=".6" vectorEffect="non-scaling-stroke"/>
      {shapes.map((shape, i) => <circle key={i} data-hole={i} cx={shape.x + hole} cy={shape.y + hole} r={hole}
        fill={i === 0 ? 'currentColor' : 'none'} vectorEffect="non-scaling-stroke" />)}
    </svg>
  </div>;
}

function BoltCircleTools({ settings, focusRequest }: { settings: CadSettings | null; focusRequest: number }) {
  const editor = useEditor(), t = useProductionToolsText();
  const { section, open, setOpen, failed, setFailed } = useDrillSection(focusRequest);
  const [draft, setDraft] = useState({ unit: 'mm' as CadUnit, count: '6', diameter: '6', inset: '10', start: '0', sweep: '360' });
  const unit = settings?.unit ?? draft.unit;
  const reference = useValue('Bolt circle source', () => open && settings ? selectedBoltReference(editor, settings) : undefined,
    [editor, open, settings]);
  useEffect(() => {
    if (unit === draft.unit) return;
    const convert = (s: string) => s ? String(convertCadUnit(Number(s), draft.unit, unit)) : '';
    setDraft({ ...draft, unit, diameter: convert(draft.diameter), inset: convert(draft.inset) });
  }, [unit, draft]);

  const result = reference && settings && unit === draft.unit ? cadBoltCircle(reference, settings, {
    count: numeric(draft.count), diameter: numeric(draft.diameter), inset: numeric(draft.inset),
    start: numeric(draft.start), sweep: numeric(draft.sweep)
  }) : undefined;
  const pattern = typeof result === 'object' ? result : null;

  function create() {
    if (!pattern || !reference || !settings) return;
    const current = readCadSettings(editor);
    const latest = current && selectedBoltReference(editor, current);
    if (JSON.stringify([current, latest]) !== JSON.stringify([settings, reference])) { setFailed(true); return; }
    setFailed(!addGeometry(editor, settings, pattern.contours, t('boltCircle'), pattern.shapes, true, [reference.id]));
  }

  return <details ref={section} className="drawing-cad-section" data-testid="drawing-bolt-circle"
    onToggle={event => { setOpen(event.currentTarget.open); setFailed(false); }}>
    <summary>{t('boltCircle')}</summary>
    {open && (!reference || !settings ? <p className="drawing-help">{t(settings ? 'boltSelect' : 'documentRequired')}</p>
      : <form className="drawing-cad-fields" onSubmit={event => { event.preventDefault(); create(); }}>
        {(['count', 'diameter', 'inset', 'start', 'sweep'] as const).map(key => {
          const label = { count: 'drillCount', diameter: 'drillDiameter', inset: 'boltInset', start: 'boltStart', sweep: 'boltSweep' } as const;
          const angle = key === 'start' || key === 'sweep';
          return <label key={key} className="drawing-cad-field"><span>{t(label[key])}{key !== 'count' && ` (${angle ? '°' : unit})`}</span>
            <input data-testid={`drawing-bolt-${key}`} type="number" step={key === 'count' ? 1 : 'any'} required
              min={angle ? -360 : key === 'count' ? 2 : key === 'diameter' ? 0 : undefined}
              max={angle ? 360 : key === 'count' ? MAX_DRILL_HOLES : undefined}
              value={draft[key]} onChange={event => { setDraft({ ...draft, [key]: event.target.value }); setFailed(false); }} />
          </label>;
        })}
        <p className="drawing-help">{t('boltHelp')}</p>
        {pattern && <>
          <BoltPreview pattern={pattern}/>
          <p role="status" className="drawing-help" data-testid="drawing-bolt-actual">{t('boltActual')
            .replace('{diameter}', `${pattern.pitchDiameter.toFixed(settings.precision)} ${unit}`)
            .replace('{step}', String(Number(pattern.step.toFixed(5))))
            .replace('{pitch}', `${pattern.chord.toFixed(settings.precision)} ${unit}`)}</p>
          {pattern.touchesSource && <p className="drawing-help" role="status">{t('boltTouches')}</p>}
        </>}
        {typeof result === 'string' && <p className="drawing-help is-error" role="alert">{t(result).replace('{max}', String(MAX_DRILL_HOLES))}</p>}
        {failed && <p className="drawing-help is-error" role="alert">{t('failed')}</p>}
        <button type="submit" disabled={!pattern} data-testid="drawing-bolt-create">{t('boltCreate')}</button>
      </form>)}
  </details>;
}

export function CadStraightEdgeTools({ settings, drillRequest = 0, boltRequest = 0 }: {
  settings: CadSettings | null; drillRequest?: number; boltRequest?: number;
}) {
  const editor = useEditor();
  const t = useProductionToolsText();
  const readOnly = useValue('CAD construction read-only', () => editor.getInstanceState().isReadonly, [editor]);
  const segments = useValue('Selected CAD straight edges', () => selectedSegments(editor, settings), [editor, settings]);
  const [offset, setOffset] = useState('10');
  const [side, setSide] = useState<'left' | 'right' | 'both'>('left');
  const [length, setLength] = useState('100');
  const [heading, setHeading] = useState('45');
  const [startMode, setStartMode] = useState<'auto' | 'coordinates'>('auto');
  const [startX, setStartX] = useState('0'), [startY, setStartY] = useState('0');
  const [relative, setRelative] = useState(false);
  const [result, setResult] = useState<'created' | 'failed'>();
  const unit = settings?.unit ?? 'mm';
  const unitFactor = unitMm(unit);
  const previousUnit = useRef(unit);
  useEffect(() => {
    const factor = unitMm(previousUnit.current) / unitMm(unit);
    previousUnit.current = unit;
    if (factor === 1) return;
    const convert = (value: string) => Number.isFinite(numeric(value)) ? String(Number((numeric(value) * factor).toPrecision(12))) : value;
    setOffset(convert); setLength(convert); setStartX(convert); setStartY(convert);
  }, [unit]);
  const [first, second] = segments;
  const measurement = first && measureCadSegment(first);
  const joint = first && second ? measureCadJointAngle(first, second) : undefined;
  const smaller = first && second ? measureCadEdgeAngle(first, second) : undefined;
  const angle = joint ?? smaller;
  const separation = first && second && measurement && smaller !== undefined && smaller < 1e-8
    ? Math.abs(measurement.x * (second.start.y - first.start.y) - measurement.y * (second.start.x - first.start.x)) / measurement.length
    : undefined;
  const format = (value: number) => value.toFixed(settings?.precision ?? 2);
  const distance = (mm: number) => `${format(mm / unitFactor)} ${unit}`;
  const offsetMm = numeric(offset) * unitFactor;
  const lengthMm = numeric(length) * unitFactor;
  const headingDegrees = numeric(heading);
  const validOffset = Number.isFinite(offsetMm) && offsetMm > 1e-6;
  const validLine = Number.isFinite(lengthMm) && lengthMm > 1e-6 && Number.isFinite(headingDegrees) &&
    (startMode === 'auto' || [startX, startY].every(value => Number.isFinite(numeric(value)))) &&
    (!relative || (segments.length === 1 && !!first));
  const editable = !!settings && !readOnly;

  function construct(kind: 'parallel' | 'angled') {
    const current = readCadSettings(editor);
    if (!current || editor.getInstanceState().isReadonly) return;
    const selection = selectedSegments(editor, current);
    let lines: CadSegment[];
    let name: string;
    if (kind === 'parallel') {
      if (selection.length !== 1 || !selection[0] || !validOffset) return;
      const edge = selection[0];
      const mm = numeric(offset) * unitMm(current.unit);
      lines = (side === 'both' ? [mm, -mm] : [side === 'left' ? mm : -mm]).map(value => parallelCadSegment(edge, value));
      name = t('createParallel');
    } else {
      if (!validLine) return;
      const center = editor.getViewportPageBounds().center;
      const factor = cadMmPerPixel(current);
      const reference = selection.length === 1 ? selection[0] : null;
      if (relative && !reference) return;
      const start = startMode === 'coordinates' ? { x: numeric(startX) * unitMm(current.unit), y: numeric(startY) * unitMm(current.unit) }
        : reference ? reference.start
        : { x: (center.x - current.originX) * factor, y: (current.originY - center.y) * factor };
      lines = [angledCadSegment(start, numeric(length) * unitMm(current.unit), headingDegrees + (relative && reference ? measureCadSegment(reference).heading : 0))];
      name = t('angledLine');
    }
    setResult(addSegments(editor, current, lines, name) ? 'created' : 'failed');
  }

  function guideFromEdge() {
    const current = readCadSettings(editor), edge = selectedSegments(editor, current);
    if (!current || edge.length !== 1 || !edge[0]) return;
    const { start } = edge[0], factor = cadMmPerPixel(current);
    try {
      const plan = prepareDrawingGuideChange(editor, { kind: 'add', axis: 'angle', angle: measureCadSegment(edge[0]).heading,
        pivot: { x: current.originX + start.x / factor, y: current.originY - start.y / factor } });
      if (!applyDrawingGuideChange(editor, plan)) { setResult('failed'); return; }
      requestDrawingUi(editor, { kind: 'panel', action: 'guides' });
    } catch { setResult('failed'); }
  }

  return <section className="drawing-production-section" aria-label={t('construction')}>
    <h3>{t('construction')}</h3>
    <p className="drawing-help">{t(settings ? 'measureEdges' : 'documentRequired')}</p>
    {measurement && segments.length === 1 && <dl className="drawing-cad-values">
      <dt>{t('length')}</dt><dd>{distance(measurement.length)}</dd>
      <dt>{t('deltaX')}</dt><dd>{distance(Math.abs(measurement.x))}</dd>
      <dt>{t('deltaY')}</dt><dd>{distance(Math.abs(measurement.y))}</dd>
      <dt>{t('heading')}</dt><dd>{format(measurement.heading)}°</dd>
    </dl>}
    {angle !== undefined && <dl className="drawing-cad-values">
      <dt>{t(joint === undefined ? 'edgeAngle' : 'angle')}</dt><dd>{format(angle)}°</dd>
      {separation !== undefined && <><dt>{t('parallelDistance')}</dt><dd>{distance(separation)}</dd></>}
    </dl>}
    {first && segments.length === 1 && <form className="drawing-cad-fields" onSubmit={event => { event.preventDefault(); construct('parallel'); }}>
      <label className="drawing-cad-field"><span>{t('offset')} ({unit})</span><input type="number" step="any" min="0" value={offset}
        aria-invalid={!validOffset} disabled={!editable} onChange={event => { setResult(undefined); setOffset(event.target.value); }} /></label>
      <label className="drawing-cad-field"><span>{t('side')}</span><select value={side} disabled={!editable}
        onChange={event => { setResult(undefined); setSide(event.target.value as typeof side); }}>
        <option value="left">{t('left')}</option><option value="right">{t('right')}</option><option value="both">{t('both')}</option>
      </select></label>
      <button type="submit" disabled={!editable || !validOffset} data-testid="drawing-create-parallel">{t('createParallel')}</button>
      <button type="button" disabled={!editable} onClick={guideFromEdge}>{t('guideFromEdge')}</button>
    </form>}
    <DrillRowTools settings={settings} segments={segments} focusRequest={drillRequest}/>
    <BoltCircleTools settings={settings} focusRequest={boltRequest}/>
    <form className="drawing-cad-fields" onSubmit={event => { event.preventDefault(); construct('angled'); }}>
      <h4>{t('angledLine')}</h4>
      <label className="drawing-cad-field"><span>{t('lineStart')}</span><select value={startMode} disabled={!editable}
        onChange={event=>setStartMode(event.target.value as typeof startMode)}>
        <option value="auto">{t('autoLineStart')}</option><option value="coordinates">{t('exactLineStart')}</option>
      </select></label>
      {startMode === 'coordinates' && <>
        <label className="drawing-cad-field"><span>X ({unit})</span><input type="number" step="any" value={startX} disabled={!editable} onChange={event=>setStartX(event.target.value)} /></label>
        <label className="drawing-cad-field"><span>Y ({unit})</span><input type="number" step="any" value={startY} disabled={!editable} onChange={event=>setStartY(event.target.value)} /></label>
      </>}
      <label className="drawing-cad-field"><span>{t('length')} ({unit})</span><input type="number" step="any" min="0" value={length}
        aria-invalid={!Number.isFinite(lengthMm) || lengthMm <= 1e-6} disabled={!editable}
        onChange={event => { setResult(undefined); setLength(event.target.value); }} /></label>
      <label className="drawing-cad-field"><span>{t('heading')} (°)</span><input type="number" step="any" value={heading}
        aria-invalid={!Number.isFinite(headingDegrees)} disabled={!editable}
        onChange={event => { setResult(undefined); setHeading(event.target.value); }} /></label>
      {(relative || segments.length === 1 && first) && <label className="drawing-cad-check"><input type="checkbox" checked={relative}
        disabled={!editable} onChange={event=>setRelative(event.target.checked)} /><span>{t('relativeHeading')}</span></label>}
      <p className="drawing-help">{t('headingHelp')}</p>
      <button type="submit" disabled={!editable || !validLine} data-testid="drawing-create-angled">{t('createAngled')}</button>
    </form>
    {result && <p className={`drawing-help${result === 'failed' ? ' is-error' : ''}`} role={result === 'failed' ? 'alert' : 'status'}>{t(result)}</p>}
  </section>;
}

const clipartCategories = ['allClipart', 'mounting', 'signBlanks', 'arrows', 'symbols', 'printMarks'] as const;
const clipartSearchText = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();

function ClipartPreview({ entities, width, height }: {
  entities: ReturnType<typeof productionPresetGeometry>; width: number; height: number;
}) {
  const pad = Math.max(width, height) * 0.08;
  return <svg viewBox={`${-width / 2 - pad} ${-height / 2 - pad} ${width + pad * 2} ${height + pad * 2}`}
    fill="none" stroke="currentColor" aria-hidden="true">
    {entities.map((entity, index) => entity.type === 'circle'
      ? <circle key={index} cx={entity.center.x} cy={-entity.center.y} r={entity.radius} vectorEffect="non-scaling-stroke" />
      : <path key={index} d={curvePathData(mapContours([entity.type === 'spline'
        ? entity.contour : { closed: entity.closed, nodes: entity.points.map(nodeAt) }], p => ({ x: p.x, y: -p.y })))}
        vectorEffect="non-scaling-stroke" />)}
  </svg>;
}

export function CadProductionClipart({ settings, onSetup }: { settings: CadSettings | null; onSetup: () => void }) {
  const editor = useEditor();
  const t = useProductionToolsText();
  const readOnly = useValue('Production clipart read-only', () => editor.getInstanceState().isReadonly, [editor]);
  const [result, setResult] = useState<'created' | 'failed'>();
  const firstPreset = productionPresets[0];
  const [category, setCategory] = useState<typeof clipartCategories[number]>('allClipart');
  const [query, setQuery] = useState('');
  const [lockAspect, setLockAspect] = useState(false);
  const aspectRatio = useRef<number>(firstPreset.width / firstPreset.height);
  const [presetId, setPresetId] = useState<ProductionPreset>(firstPreset.id);
  const [draft, setDraft] = useState({ width: String(firstPreset.width), height: String(firstPreset.height) });
  const dimensionError = useId();
  const preset = productionPresets.find(item => item.id === presetId)!;
  const width = numeric(draft.width);
  const square = 'square' in preset;
  const height = square ? width : numeric(draft.height);
  const entities = productionPresetGeometry(presetId, { width, height });
  const terms = clipartSearchText(query).trim().split(/\s+/).filter(Boolean);
  const filtered = productionPresets.filter(item => (category === 'allClipart' || item.category === category) &&
    terms.every(term => clipartSearchText(`${t(item.id)} ${t(item.category)} ${item.id.replace(/([a-z])([A-Z])/g, '$1 $2')}`).includes(term)));
  const selectedVisible = filtered.some(item => item.id === presetId);
  const canInsert = !!settings && !readOnly && selectedVisible && entities.length > 0;

  function selectPreset(id: ProductionPreset) {
    const next = productionPresets.find(item => item.id === id)!;
    setPresetId(id);
    setDraft({ width: String(next.width), height: String(next.height) });
    aspectRatio.current = next.width / next.height;
    setLockAspect(next.category === 'arrows' || next.category === 'symbols');
    setResult(undefined);
  }

  function editSize(axis: 'width' | 'height', text: string) {
    setResult(undefined);
    setDraft(previous => {
      const next = { ...previous, [axis]: text }, value = numeric(text);
      if (lockAspect && Number.isFinite(value) && value > 0) {
        const other = axis === 'width' ? 'height' : 'width';
        next[other] = String(Number((axis === 'width' ? value / aspectRatio.current : value * aspectRatio.current).toPrecision(12)));
      }
      return next;
    });
  }

  function insert() {
    const current = readCadSettings(editor);
    if (!current || editor.getInstanceState().isReadonly || !selectedVisible || !entities.length) return;
    const factor = cadMmPerPixel(current);
    const center = editor.getViewportPageBounds().center;
    const toLocal = (p: { x: number; y: number }) => ({ x: p.x / factor, y: -p.y / factor });
    const shapes: CadPlannedShape[] = entities.map(entity => {
      switch (entity.type) {
        case 'circle': {
          const p = toLocal(entity.center);
          const r = entity.radius / factor;
          return { type: 'cad-ellipse', x: center.x + p.x - r, y: center.y + p.y - r, props: { w: 2 * r, h: 2 * r } };
        }
        case 'polyline':
          return { type: 'cad-path', x: center.x, y: center.y, props: { points: entity.points.map(toLocal), closed: entity.closed } };
        case 'spline':
          return { type: 'cad-bezier', x: center.x, y: center.y, props: { contours: mapContours([entity.contour], toLocal), fillRule: 'evenodd' } };
      }
    });
    const contours = mapContours(entities.map(entity => entity.type === 'circle'
      ? arcContour(entity.center.x, entity.center.y, entity.radius, entity.radius, 0, Math.PI * 2)
      : entity.type === 'spline' ? entity.contour : { closed: entity.closed, nodes: entity.points.map(nodeAt) }),
      p => { const local = toLocal(p); return { x: center.x + local.x, y: center.y + local.y }; });
    setResult(addGeometry(editor, current, contours, t(presetId), shapes, shapes.length > 1) ? 'created' : 'failed');
  }

  return <section className="drawing-production-section" aria-label={t('clipart')} onKeyDown={event => event.stopPropagation()}>
    <p className="drawing-help">{t(settings ? 'clipartHelp' : 'documentRequired')}</p>
    {!settings && !readOnly && <button type="button" onClick={onSetup}>{t('setDocumentUnits')}</button>}
    <label className="drawing-clipart-search"><span>{t('searchClipart')}</span>
      <input type="search" value={query} placeholder={t('searchClipartPlaceholder')} data-testid="drawing-clipart-search"
        onChange={event => { setQuery(event.target.value); setResult(undefined); }} />
    </label>
    <div className="drawing-clipart-categories" role="group" aria-label={t('clipartCategories')}>
      {clipartCategories.map(item => <button type="button" key={item} aria-pressed={category === item}
        onClick={() => {
          if (item === category) return;
          setCategory(item);
          const first = productionPresets.find(preset => (item === 'allClipart' || preset.category === item) &&
            terms.every(term => clipartSearchText(`${t(preset.id)} ${t(preset.category)} ${preset.id.replace(/([a-z])([A-Z])/g, '$1 $2')}`).includes(term)));
          if (first) selectPreset(first.id);
          else setResult(undefined);
        }}>{t(item)}</button>)}
    </div>
    <p className="drawing-help" role="status" data-testid="drawing-clipart-results">{t('clipartResults').replace('{count}', String(filtered.length)).replace('{total}', String(productionPresets.length))}</p>
    {!filtered.length && <p className="drawing-help" data-testid="drawing-clipart-empty">{t('noClipartResults')}</p>}
    <ul className="drawing-clipart-list">
      {filtered.map(({ id, width, height }) => <li key={id}>
        <button type="button" aria-pressed={presetId === id} onClick={() => selectPreset(id)} data-testid={`drawing-clipart-${id}`}>
          <ClipartPreview entities={productionPresetGeometry(id)} width={width} height={height} />
          <span><strong>{t(id)}</strong><small>{width} × {height} mm</small></span>
        </button>
      </li>)}
    </ul>
    {selectedVisible && <form className="drawing-clipart-form" onSubmit={event => { event.preventDefault(); if (canInsert) insert(); }}>
      <h4>{t(presetId)}</h4>
      {entities.length > 0 && <div className="drawing-clipart-preview"><ClipartPreview entities={entities} width={width} height={height} /></div>}
      <p className="drawing-help">{t(`${presetId}Detail`)}</p>
      <div className="drawing-clipart-dimensions">
        {(square ? ['width'] as const : ['width', 'height'] as const).map(axis =>
          <label key={axis}><span>{t(axis === 'width' ? presetId === 'cableEntry' ? 'diameterMm' : 'widthMm' : 'heightMm')}</span>
            <input type="number" min="0" step="any" value={draft[axis]} disabled={!settings || readOnly}
              aria-invalid={!entities.length} aria-describedby={entities.length ? undefined : dimensionError}
              data-testid={`drawing-clipart-${axis}`} onChange={event => editSize(axis, event.target.value)} />
          </label>
        )}
      </div>
      {!square && <label className="drawing-cad-check"><input type="checkbox" checked={lockAspect}
        disabled={!settings || readOnly} data-testid="drawing-clipart-lock-aspect" onChange={event => {
          const ratio = width / height;
          if (event.target.checked && (!Number.isFinite(ratio) || ratio <= 0)) return;
          aspectRatio.current = ratio;
          setLockAspect(event.target.checked);
        }} /><span>{t('keepClipartAspect')}</span></label>}
      {!entities.length && <p id={dimensionError} className="drawing-help is-error" role="alert">{t('invalidClipartSize')}</p>}
      <button type="submit" className="drawing-clipart-insert" disabled={!canInsert} data-testid="drawing-clipart-insert">{t('insertClipart')}</button>
    </form>}
    {!selectedVisible && filtered.length > 0 && <p className="drawing-help">{t('selectClipartResult')}</p>}
    {result && <p className={`drawing-help${result === 'failed' ? ' is-error' : ''}`} role={result === 'failed' ? 'alert' : 'status'}>{t(result)}</p>}
  </section>;
}
