import { productionDxfNames, readProductionLayers } from './cad-production-layers';
import sha256 from 'crypto-js/sha256.js';
import { createUuid } from '$lib/utils/id';
import type { CanvasDxfRelease } from '$lib/order/canvas-dxf-release';
import { canvasDxfCutOrderRows, canvasDxfPreflightRows } from '$lib/order/canvas-dxf-review-rows';
import { DrawingPageSetup } from './DrawingPageSetup';
import { CadDimensionControls } from './CadDimensionControls';
import {ProductionSaveButton} from './ProductionSaveButton';
import { useVectorText } from './cad-vector-copy';
import React, { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useEditor, useValue, type Editor, type TLShapeId } from '@tldraw/tldraw';
import { captureToolkitControls } from './toolkit-controls';
import { useCadAdvancedText } from './cad-advanced-copy';
import { useCadText, type CadLabel } from './cad-copy';
import {
  DEFAULT_CAD_SETTINGS, unitMm, convertCadUnit, maxCadNudge, validNudgeFactor, validateCadSettings, validCadPoints, writeCadSettings,
  type CadPoint, type CadSettings,
} from './cad-settings';
import {
  calibrateCadSelection, convertSelectionToCadPath, createCadGeometry, getCadArc, getCadPathPoints, getCadSelection,
  setCadOriginToSelection, updateCadArc, updateCadPathPoints, type CadGeometryInput,
} from './cad-geometry';
import { buildCadDxf, CadDxfError, type DxfExportScope } from './cad-dxf';
import { DxfReviewPreview } from './DxfReviewPreview';
import { CutEstimatePanel } from './CutEstimatePanel';
import { CadAdvancedPanel, type CadFocusRequest, type CadTask } from './CadAdvancedPanel';
import type { DrawingImportQueue } from './drawing-ui-requests';
import { preflightRevision, type PreflightDxfScope } from './drawing-preflight';
import { usePreflightText } from './preflight-copy';

function settingsFields(settings: CadSettings | null) {
  const { unit, scale, precision, nudge, superNudge, microNudge } = settings ?? DEFAULT_CAD_SETTINGS;
  return { unit, scale: String(scale), precision: String(precision), nudge: String(nudge),
    superNudge: String(superNudge), microNudge: String(microNudge) };
}
function numeric(value: string): number { return value.trim() ? Number(value) : NaN; }
function format(value: number, precision: number): string { return Number(value.toFixed(precision)).toString(); }
function parsePoints(text: string, closed: boolean): CadPoint[] | null {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < (closed ? 3 : 2) || lines.length > 256) return null;
  const points: CadPoint[] = [];
  for (const line of lines) {
    const pair = line.split(',');
    if (pair.length !== 2 || pair.some(value => !value.trim())) return null;
    points.push({ x: Number(pair[0]), y: Number(pair[1]) });
  }
  return validCadPoints(points, closed) ? points : null;
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="drawing-cad-field"><span>{label}</span>{children}</label>;
}
function Message({ text, error = false }: { text: string; error?: boolean }) {
  return text ? <p className={`drawing-help drawing-cad-message${error ? ' is-error' : ''}`} role={error ? 'alert' : 'status'}>{text}</p> : null;
}

/** CAD is part of the shared docker, so order and idea editors have identical controls. */
export function CadPanel({ settings, focusRequest, multiplePages = false, importQueue }: {
  settings: CadSettings | null; focusRequest?: CadFocusRequest; multiplePages?: boolean; importQueue?: DrawingImportQueue;
}) {
  const editor = useEditor(); const { label } = useCadText();
  const preflightLabel = usePreflightText();
  const { label: advancedLabel } = useCadAdvancedText(); const vectorLabel = useVectorText();
  const [task, setTask] = useState<CadTask>(() => settings && editor.getSelectedShapeIds().length ? 'edit' : 'document');
  const [preflightScope, setPreflightScope] = useState<PreflightDxfScope>();
  const [joinRequest, setJoinRequest] = useState<{ toleranceMm: number }>();
  const sourceIsText = useValue('cad focus text', () => editor.getOnlySelectedShape()?.type === 'text', [editor]);
  const consumedFocus = useRef<number>();
  useEffect(() => {
    if (!focusRequest || consumedFocus.current === focusRequest.sequence) return;
    const drawingFocus = focusRequest.section === 'rectangle' || focusRequest.section === 'ellipse' || focusRequest.section === 'polygon' || focusRequest.section === 'spiral' || focusRequest.section === 'blockArrow' || focusRequest.section === 'lettering' || focusRequest.section === 'fitTextPath' || focusRequest.section === 'convert' && sourceIsText;
    if (!settings && drawingFocus) { setTask('document'); return; }
    consumedFocus.current = focusRequest.sequence;
    const fileFocus = ['files', 'publishPdf', 'printSeparations', 'exportCdr', 'importDxf', 'exportDxf', 'importVector'].includes(focusRequest.section);
    setTask(['paint', 'printInks', 'gradientFill', 'outline', 'outlineColor', 'outlineObject'].includes(focusRequest.section) ? 'paint' : focusRequest.section === 'preflight' ? 'preflight' : focusRequest.section === 'trace' ? 'trace' : fileFocus ? 'files' : (focusRequest.section === 'document' || focusRequest.section === 'pageSetup') ? 'document' : drawingFocus ? 'draw' : 'edit');
  }, [focusRequest, sourceIsText, settings]);
  const controls = useValue('cad panel permissions', () => captureToolkitControls(editor), [editor]);
  const selected = useValue('cad selected measurement', () => settings ? getCadSelection(editor, settings, 'bottom-left') : null, [editor, settings]);
  const [message, setMessage] = useState<CadLabel | ''>('');
  const settingsKey = JSON.stringify(settings);
  const [draft, setDraft] = useState(() => settingsFields(settings));
  useEffect(() => { setDraft(settingsFields(settings)); }, [settingsKey]);
  const proposed = validateCadSettings({ ...(settings ?? DEFAULT_CAD_SETTINGS), unit: draft.unit,
    scale: numeric(draft.scale), precision: numeric(draft.precision), nudge: numeric(draft.nudge),
    superNudge: numeric(draft.superNudge), microNudge: numeric(draft.microNudge) });
  const settingsErrorId = useId();
  const [known, setKnown] = useState('');
  useEffect(() => { setKnown(''); }, [settings?.unit]);
  const knownInvalid = known !== '' && (!Number.isFinite(numeric(known)) || numeric(known) <= 0);
  const knownErrorId = useId();
  const [axis, setAxis] = useState<'width' | 'height'>('width');
  const unit = settings?.unit ?? 'mm';
  const precision = settings?.precision ?? 2;
  function perform(success: boolean, successLabel: CadLabel) { setMessage(success ? successLabel : 'failed'); }
  return <div className="drawing-cad" data-testid="drawing-cad-panel">
    <label className="drawing-cad-task"><span>{advancedLabel('task')}</span>
      <select data-testid="drawing-cad-task" value={task} onChange={event => setTask(event.target.value as typeof task)}>
        {(['draw', 'edit', 'paint', 'document', 'files', 'trace', 'preflight'] as const).map(value => <option key={value} value={value}>{value === 'preflight' ? preflightLabel('title') : value === 'paint' ? vectorLabel('paint') : value === 'trace' ? vectorLabel('trace') : value === 'files' ? vectorLabel('files') : advancedLabel(`${value}Task`)}</option>)}
      </select>
    </label>
    {controls.readOnly && <p className="drawing-help">{label('readOnly')}</p>}
    <div hidden={task !== 'document'}>
    <DrawingPageSetup multiple={multiplePages} focus={task === 'document' && focusRequest?.section === 'pageSetup' ? focusRequest.sequence : undefined} />
    <details className="drawing-cad-section" open>
      <summary>{label('document')}</summary>
      <form onSubmit={event => { event.preventDefault(); if (proposed) perform(writeCadSettings(editor, proposed), 'settingsSaved'); }}>
        {!settings && <p className="drawing-help">{label('legacy')}</p>}
        <fieldset disabled={controls.readOnly} className="drawing-cad-fields" aria-describedby={settingsErrorId}>
          <Field label={label('unit')}><select value={draft.unit} onChange={event => {
            const unit = event.target.value as CadSettings['unit'];
            setDraft(previous => ({ ...previous, unit, nudge: Number.isFinite(numeric(previous.nudge))
              ? String(convertCadUnit(numeric(previous.nudge), previous.unit, unit)) : previous.nudge }));
            setMessage('');
          }}>
            {['mm', 'cm', 'm', 'in'].map(value => <option key={value} value={value}>{value}</option>)}
          </select></Field>
          <Field label={label('scale')}><input type="number" min="0.001" max="10000" step="any" required value={draft.scale} aria-invalid={!Number.isFinite(numeric(draft.scale)) || numeric(draft.scale) < 0.001 || numeric(draft.scale) > 10000}
            onChange={event => { setDraft(previous => ({ ...previous, scale: event.target.value })); setMessage(''); }} /></Field>
          <Field label={label('precision')}><input type="number" min="0" max="6" step="1" required value={draft.precision} aria-invalid={!Number.isInteger(numeric(draft.precision)) || numeric(draft.precision) < 0 || numeric(draft.precision) > 6}
            onChange={event => { setDraft(previous => ({ ...previous, precision: event.target.value })); setMessage(''); }} /></Field>
          <Field label={`${label('nudge')} (${draft.unit})`}><input type="number" min="0" max={maxCadNudge(draft.unit)} step="any" required value={draft.nudge} aria-invalid={!Number.isFinite(numeric(draft.nudge)) || numeric(draft.nudge) <= 0 || numeric(draft.nudge) > maxCadNudge(draft.unit)}
            onChange={event => { setDraft(previous => ({ ...previous, nudge: event.target.value })); setMessage(''); }} /></Field>
          {(['superNudge', 'microNudge'] as const).map(key =>
            <Field key={key} label={label(key)}><input type="number" min="1" max="1000" step="any" required
              value={draft[key]} aria-invalid={!validNudgeFactor(numeric(draft[key]))}
              onChange={event => { setDraft(previous => ({ ...previous, [key]: event.target.value })); setMessage(''); }} /></Field>)}
          <button type="submit" disabled={!proposed} data-testid="drawing-cad-apply">{label('apply')}</button>
        </fieldset>
        <p id={settingsErrorId} className={`drawing-help${!proposed ? ' is-error' : ''}`} role={!proposed ? 'alert' : undefined}>{!proposed ? label('settingsInvalid') : label('scaleHelp')}</p>
      </form>
      {settings && <div className="drawing-cad-origin" aria-label={label('origin')}>
        <p className="drawing-help">{label('coordinateHelp')}</p>
        <button type="button" disabled={controls.readOnly || !controls.selected} onClick={() => perform(setCadOriginToSelection(editor, settings), 'settingsSaved')}>{label('selectionOrigin')}</button>
        <button type="button" disabled={controls.readOnly || settings.originX === 0 && settings.originY === 0} onClick={() => perform(writeCadSettings(editor, { ...settings, originX: 0, originY: 0 }), 'settingsSaved')}>{label('resetOrigin')}</button>
      </div>}
    </details>
    {message && <Message text={label(message)} error={message === 'failed'} />}
    <details className="drawing-cad-section">
      <summary>{label('measure')}</summary>
      {selected ? <dl className="drawing-cad-values" aria-label={label('selectionSize')}>
        <dt>{label('width')}</dt><dd>{format(selected.w, precision)} {unit}</dd>
        <dt>{label('height')}</dt><dd>{format(selected.h, precision)} {unit}</dd>
      </dl> : <p className="drawing-help">{label('selectionRequired')}</p>}
      <CadDimensionControls settings={settings} />
      <p className="drawing-help">{label('dimensionHelp')}</p>
      <form onSubmit={event => { event.preventDefault(); if (settings && selected && numeric(known) > 0) perform(calibrateCadSelection(editor, numeric(known), axis, settings), 'calibrated'); }}>
        <fieldset className="drawing-cad-fields" disabled={!settings || !selected || controls.readOnly}>
          <Field label={label('calibrateAxis')}><select value={axis} onChange={event => setAxis(event.target.value as typeof axis)}>
            <option value="width">{label('width')}</option><option value="height">{label('height')}</option>
          </select></Field>
          <Field label={`${label('knownLength')} (${unit})`}><input type="number" min="0.000001" step="any" value={known} required aria-invalid={knownInvalid} aria-describedby={knownInvalid ? knownErrorId : undefined} onChange={event => setKnown(event.target.value)} /></Field>
          <button type="submit" disabled={!Number.isFinite(numeric(known)) || numeric(known) <= 0}>{label('calibrate')}</button>
        </fieldset>
      </form>
      {knownInvalid && <p id={knownErrorId} className="drawing-help is-error" role="alert">{label('invalidLength')}</p>}
      <p className="drawing-help">{label('calibrateHelp')}</p>
    </details>
    </div>
    <div hidden={task !== 'draw'}><GeometryForm settings={settings} disabled={controls.readOnly} /></div>
    <div hidden={task !== 'edit'}>
      <PathVertices settings={settings} disabled={!controls.canEditSelection} />
      <ArcFields settings={settings} disabled={!controls.canEditSelection} />
    </div>
    <CadAdvancedPanel settings={settings} focusRequest={focusRequest} task={task} importQueue={importQueue}
      joinRequest={joinRequest} onReviewJoin={toleranceMm => { setJoinRequest({ toleranceMm }); setTask('edit'); }}
      onOpenDxf={scope => {
      setPreflightScope(scope);
      setTask('files');
    }} />
    <div hidden={task !== 'files'}><DxfExport settings={settings} preflightScope={preflightScope}
      focusSequence={task === 'files' && focusRequest?.section === 'exportDxf' ? focusRequest.sequence : undefined} /></div>
  </div>;
}

type GeometryKind = 'rectangle' | 'ellipse' | 'circle' | 'line' | 'arc' | 'ellipseArc' | 'polyline';
function GeometryForm({ settings, disabled }: { settings: CadSettings | null; disabled: boolean }) {
  const editor = useEditor(); const { label } = useCadText();
  const [kind, setKind] = useState<GeometryKind>('rectangle');
  const [values, setValues] = useState({ x: '0', y: '0', width: '100', height: '50', radius: '25', radiusY: '15', length: '100', angle: '0', rotation: '0', startAngle: '0', endAngle: '90' });
  const [vertices, setVertices] = useState('0,0\n100,0\n100,50');
  const previousUnit = useRef(settings?.unit ?? 'mm');
  useEffect(() => {
    const unit = settings?.unit ?? 'mm', factor = unitMm(previousUnit.current) / unitMm(unit);
    previousUnit.current = unit;
    if (factor === 1) return;
    const convert = (text: string) => Number.isFinite(numeric(text)) ? String(Number((numeric(text) * factor).toPrecision(14))) : text;
    setValues(current => ({ ...current, ...Object.fromEntries(['x', 'y', 'width', 'height', 'radius', 'radiusY', 'length'].map(key => [key, convert(current[key as keyof typeof current])])) }));
    setVertices(current => current.split('\n').map(line => { const pair = line.split(','); return pair.length === 2 ? pair.map(convert).join(',') : line; }).join('\n'));
  }, [settings?.unit]);
  const [closed, setClosed] = useState(false);
  const [message, setMessage] = useState<CadLabel | ''>('');
  const errorId = useId();
  const elliptic = kind === 'ellipseArc';
  const arc = elliptic || kind === 'arc';
  const fields: (keyof typeof values)[] = kind === 'polyline' ? [] : ['x', 'y', ...(kind === 'line' ? ['length', 'angle'] as const :
    elliptic ? ['radius', 'radiusY', 'rotation', 'startAngle', 'endAngle'] as const :
    arc ? ['radius', 'startAngle', 'endAngle'] as const : kind === 'circle' ? ['radius'] as const : ['width', 'height', 'rotation'] as const)];
  const points = parsePoints(vertices, closed);
  const isPositive = (field: string) => ['width', 'height', 'length', 'radius', 'radiusY'].includes(field);
  const valid = kind === 'polyline' ? !!points : fields.every(field => Number.isFinite(numeric(values[field])) && Math.abs(numeric(values[field])) <= 1_000_000 && (!isPositive(field) || numeric(values[field]) > 0)) &&
    (!arc || numeric(values.endAngle) - numeric(values.startAngle) > 0 && numeric(values.endAngle) - numeric(values.startAngle) < 360);
  return <details className="drawing-cad-section">
    <summary>{label('create')}</summary>
    <form onSubmit={event => {
      event.preventDefault(); if (!valid || !settings) return;
      const n = (key: keyof typeof values) => numeric(values[key]);
      let input: CadGeometryInput;
      if (kind === 'polyline') input = { kind, points: points!, closed };
      else if (kind === 'line') input = { kind, x: n('x'), y: n('y'), length: n('length'), angle: n('angle') };
      else if (kind === 'arc' || kind === 'ellipseArc') input = { kind: 'arc', x: n('x'), y: n('y'), radius: n('radius'),
        ...(elliptic ? { radiusY: n('radiusY'), rotation: n('rotation') } : {}), startAngle: n('startAngle'), endAngle: n('endAngle') };
      else if (kind === 'circle') input = { kind: 'ellipse', x: n('x') - n('radius'), y: n('y') - n('radius'), width: n('radius') * 2, height: n('radius') * 2 };
      else input = { kind, x: n('x'), y: n('y'), width: n('width'), height: n('height'), rotation: n('rotation') };
      setMessage(createCadGeometry(editor, input, settings) ? 'created' : 'failed');
    }}>
      <fieldset className="drawing-cad-fields" disabled={disabled || !settings} aria-describedby={errorId}>
        <Field label={label('kind')}><select value={kind} onChange={event => { setKind(event.target.value as GeometryKind); setMessage(''); }}>
          {(['rectangle', 'ellipse', 'circle', 'line', 'arc', 'ellipseArc', 'polyline'] as const).map(value => <option key={value} value={value}>{label(value)}</option>)}
        </select></Field>
        {fields.map(field => <Field key={field} label={`${label(arcFieldLabel(field, elliptic))}${['angle', 'rotation', 'startAngle', 'endAngle'].includes(field) ? '' : ` (${settings?.unit ?? 'mm'})`}`}>
          <input type="number" step="any" required value={values[field]} min={isPositive(field) ? 0.000001 : undefined} aria-invalid={!Number.isFinite(numeric(values[field])) || isPositive(field) && numeric(values[field]) <= 0}
            onChange={event => { setValues(previous => ({ ...previous, [field]: event.target.value })); setMessage(''); }} />
        </Field>)}
        {kind === 'polyline' && <>
          <label className="drawing-cad-points"><span>{label('points')} ({settings?.unit ?? 'mm'})</span><textarea value={vertices} rows={5} maxLength={16384} spellCheck={false} aria-invalid={!points} onChange={event => { setVertices(event.target.value); setMessage(''); }} /></label>
          <label className="drawing-cad-check"><input type="checkbox" checked={closed} onChange={event => { setClosed(event.target.checked); setMessage(''); }} /><span>{label('closed')}</span></label>
        </>}
        <button type="submit" disabled={!valid} data-testid="drawing-cad-create">{label('createObject')}</button>
      </fieldset>
      <p id={errorId} className={`drawing-help${settings && !valid ? ' is-error' : ''}`} role={settings && !valid ? 'alert' : undefined}>
        {kind === 'polyline' ? label(valid ? 'pointsHelp' : 'invalidPoints') : label(valid ? elliptic ? 'ellipseArcHelp' : 'geometryHelp' : 'invalidGeometry')}
      </p>
      <Message text={message ? label(message) : ''} error={message === 'failed'} />
    </form>
  </details>;
}

function PathVertices({ settings, disabled }: { settings: CadSettings | null; disabled: boolean }) {
  const editor = useEditor(); const { label } = useCadText();
  const selected = useValue('cad path vertex editor', () => settings ? getCadPathPoints(editor, settings) : null, [editor, settings]);
  const selectedId = useValue('cad path selection', () => editor.getOnlySelectedShape()?.id ?? '', [editor]);
  const canConvert = useValue('cad straight line', () => { const shape = editor.getOnlySelectedShape(); return shape?.type === 'line' && (shape.props as { spline?: string }).spline === 'line'; }, [editor]);
  const signature = JSON.stringify([selectedId, selected]);
  const [text, setText] = useState(''); const [closed, setClosed] = useState(false); const [message, setMessage] = useState<CadLabel | ''>('');
  const errorId = useId();
  useEffect(() => {
    // Keep enough digits to avoid rounding untouched vertices during a node edit.
    setText(selected ? selected.points.map(point => `${Number(point.x.toPrecision(14))},${Number(point.y.toPrecision(14))}`).join('\n') : '');
    setClosed(selected?.closed ?? false); setMessage('');
  }, [signature]);
  const points = parsePoints(text, closed);
  return <details className="drawing-cad-section">
    <summary>{label('editPoints')}</summary>
    {!selected ? <><p className="drawing-help">{label('noPath')}</p>
      {canConvert && <><button type="button" disabled={disabled || !settings} onClick={() => setMessage(convertSelectionToCadPath(editor) ? 'converted' : 'failed')}>{label('convertPath')}</button><p className="drawing-help">{label('copyContourHelp')}</p></>}
      <Message text={message ? label(message) : ''} error={message === 'failed'} />
    </> : <form onSubmit={event => { event.preventDefault(); if (points && settings) setMessage(updateCadPathPoints(editor, points, closed, settings) ? 'pointsUpdated' : 'failed'); }}>
      <fieldset className="drawing-cad-fields" disabled={disabled || !settings} aria-describedby={errorId}>
        <label className="drawing-cad-points"><span>{label('points')} ({settings?.unit})</span><textarea rows={6} maxLength={16384} value={text} aria-invalid={!points} spellCheck={false} onChange={event => { setText(event.target.value); setMessage(''); }} /></label>
        <label className="drawing-cad-check"><input type="checkbox" checked={closed} onChange={event => { setClosed(event.target.checked); setMessage(''); }} /><span>{label('closed')}</span></label>
        <button type="submit" disabled={!points}>{label('updatePoints')}</button>
      </fieldset>
      <p id={errorId} className={`drawing-help${!points ? ' is-error' : ''}`} role={!points ? 'alert' : undefined}>{label(points ? 'pointsHelp' : 'invalidPoints')}</p>
      <Message text={message ? label(message) : ''} error={message === 'failed'} />
    </form>}
  </details>;
}

function arcFieldLabel(field: CadLabel, elliptic: boolean): CadLabel {
  if (!elliptic) return field;
  if (field === 'radius') return 'radiusX';
  if (field === 'startAngle') return 'startParameter';
  if (field === 'endAngle') return 'endParameter';
  return field;
}

function ArcFields({ settings, disabled }: { settings: CadSettings | null; disabled: boolean }) {
  const editor = useEditor(); const { label } = useCadText(); const errorId = useId();
  const selected = useValue('cad selected arc', () => settings ? getCadArc(editor, settings) : null, [editor, settings]);
  const selectedId = useValue('cad arc selection', () => editor.getOnlySelectedShape()?.id ?? '', [editor]);
  const signature = JSON.stringify([selectedId, selected]);
  const [values, setValues] = useState({ x: '', y: '', radius: '', radiusY: '', rotation: '', startAngle: '', endAngle: '' });
  const [message, setMessage] = useState<CadLabel | ''>('');
  useEffect(() => {
    const field = (value: number | undefined) => value === undefined ? '' : String(Number(value.toPrecision(14)));
    if (selected) setValues({ x: field(selected.x), y: field(selected.y), radius: field(selected.radius), radiusY: field(selected.radiusY),
      rotation: field(selected.rotation), startAngle: field(selected.startAngle), endAngle: field(selected.endAngle) });
    setMessage('');
  }, [signature]);
  const elliptic = selected?.radiusY !== undefined;
  const fields = elliptic ? ['x', 'y', 'radius', 'radiusY', 'rotation', 'startAngle', 'endAngle'] as const : ['x', 'y', 'radius', 'startAngle', 'endAngle'] as const;
  const isRadius = (key: string) => key === 'radius' || key === 'radiusY';
  const valid = fields.every(key => Number.isFinite(numeric(values[key])) && (!isRadius(key) || numeric(values[key]) > 0)) &&
    numeric(values.endAngle) - numeric(values.startAngle) > 0 && numeric(values.endAngle) - numeric(values.startAngle) < 360;
  return <details className="drawing-cad-section">
    <summary>{label('arcEdit')}</summary>
    {!selected ? <p className="drawing-help">{label('noArc')}</p> : <form onSubmit={event => {
      event.preventDefault(); if (!valid || !settings) return;
      setMessage(updateCadArc(editor, { x: numeric(values.x), y: numeric(values.y), radius: numeric(values.radius),
        ...(elliptic ? { radiusY: numeric(values.radiusY), rotation: numeric(values.rotation) } : {}),
        startAngle: numeric(values.startAngle), endAngle: numeric(values.endAngle) }, settings) ? 'arcUpdated' : 'failed');
    }}>
      <fieldset className="drawing-cad-fields" disabled={disabled || !settings} aria-describedby={errorId}>
        {fields.map(key => <Field key={key} label={`${label(arcFieldLabel(key, elliptic))}${key === 'x' || key === 'y' || isRadius(key) ? ` (${settings?.unit})` : ''}`}>
          <input type="number" value={values[key]} required step="any" min={isRadius(key) ? 0.000001 : undefined} aria-invalid={!Number.isFinite(numeric(values[key])) || isRadius(key) && numeric(values[key]) <= 0}
            onChange={event => { setValues(previous => ({ ...previous, [key]: event.target.value })); setMessage(''); }} />
        </Field>)}
        <button type="submit" disabled={!valid}>{label('updateArc')}</button>
      </fieldset>
      {(!valid || elliptic) && <p id={errorId} className={`drawing-help${valid ? '' : ' is-error'}`} role={valid ? undefined : 'alert'}>{label(valid ? 'ellipseArcHelp' : 'invalidGeometry')}</p>}
      <Message text={message ? label(message) : ''} error={message === 'failed'} />
    </form>}
  </details>;
}

type DxfScopeChoice = 'selected' | 'all' | 'preflight';
const dxfSelectionKey = (editor: Editor, scope: DxfScopeChoice) =>
  scope === 'selected' ? JSON.stringify(editor.getSelectedShapeIds()) : '';
const dxfExportErrorLabels: Partial<Record<CadDxfError['code'], CadLabel>> = {
  empty: 'noEntities',
  limit: 'dxfExportLimit',
  'common-lines-limit': 'dxfCommonLineLimit',
};

function DxfExport({ settings, preflightScope, focusSequence }: {
  settings: CadSettings | null; preflightScope?: PreflightDxfScope; focusSequence?: number;
}) {
  const editor = useEditor(); const { label, language } = useCadText();
  const preflightLabel = usePreflightText();
  const details = useRef<HTMLDetailsElement>(null);
  const [scope, setScope] = useState<DxfScopeChoice>('selected');
  const [curves, setCurves] = useState<'spline' | 'polyline'>('spline');
  const [layerMode, setLayerMode] = useState<'standard' | 'color' | 'production'>('standard');
  const [productionTarget, setProductionTarget] = useState('');
  const [preserveProductionColors, setPreserveProductionColors] = useState(false);
  const colorLayers = layerMode === 'color';
  const productionLayers = useValue('DXF production layers', () => readProductionLayers(editor), [editor]);
  const enabledLayers = productionLayers.filter(layer => layer.includeInDxf);
  const productionLayer = enabledLayers.find(layer => layer.id === productionTarget);
  const [commonLines, setCommonLines] = useState(false);
  const [cutOrder, setCutOrder] = useState(false);
  const [tolerance, setTolerance] = useState('0.01');
  const toleranceErrorId = useId();
  const validTolerance = Number.isFinite(numeric(tolerance)) && numeric(tolerance) >= 0.001 && numeric(tolerance) <= 1;
  const validTarget = layerMode !== 'production' || !productionTarget || !!productionLayer;
  const validOptions = (curves === 'spline' || validTolerance) && validTarget;
  const optionsKey = JSON.stringify([curves, tolerance, layerMode, productionTarget, preserveProductionColors, commonLines, cutOrder]);
  const [report, setReport] = useState<{
    data: ReturnType<typeof buildCadDxf>; revision: string; selectionKey: string; source: DxfExportScope;
    optionsKey: string; curves: 'spline' | 'polyline'; toleranceMm: number; commonLines: boolean;
    release: CanvasDxfRelease;
  } | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [message, setMessage] = useState<CadLabel | ''>('');
  useEffect(() => {
    if (!preflightScope) return;
    setScope('preflight'); setReport(null); setAcknowledged(false); setMessage('');
    if (details.current) {
      details.current.open = true;
      details.current.querySelector('summary')?.focus();
    }
  }, [preflightScope]);
  useEffect(() => {
    if (focusSequence === undefined || !details.current) return;
    details.current.open = true;
    details.current.querySelector('summary')?.focus();
  }, [focusSequence]);
  const source = scope === 'preflight' ? preflightScope : scope;
  const revision = useValue('cad dxf drawing revision', () => preflightRevision(editor), [editor]);
  const selectionKey = useValue('cad dxf selection key', () => dxfSelectionKey(editor, scope), [editor, scope]);
  const hasObjects = useValue('cad dxf scope availability', () => scope === 'selected' ? !!editor.getSelectedShapeIds().length
    : scope === 'all' ? !!editor.getCurrentPageShapeIds().size : !!preflightScope?.shapeIds.length, [editor, scope, preflightScope]);
  const captureStale = scope === 'preflight' && preflightScope?.revision !== revision;
  const stale = !!report && (report.revision !== revision || report.selectionKey !== selectionKey || report.source !== source || report.optionsKey !== optionsKey);
  const reviewedCutOrder = stale ? undefined : report?.release.cutOrder;
  const reasonLabels: Record<string, CadLabel> = { unsupported: 'unsupported', text: 'annotation', annotation: 'annotation', form: 'form', invalid: 'invalid', curved: 'curved', clipped: 'clipped', empty: 'empty' };
  const cutLengths = !stale && !captureStale ? report?.data.cutLengths : undefined;
  const cutLengthLabel = (length: number | null) =>
    length === null ? label('dxfCutLengthUnavailable') : format(length, 2) + ' mm';
  // Round 6 · machine time per reviewed layer (pierces = entities on the layer).
  const estimateLayers = useMemo(() => {
    if (!cutLengths || !report) return [];
    const names = productionDxfNames(productionLayers);
    const productionNames = new Map(productionLayers.map(layer => [names.get(layer.id)!, layer.name]));
    return report.data.layers.map(layer => ({
      name: layer.name, entities: layer.entities, lengthMm: cutLengths.byLayer[layer.name],
      productionName: productionNames.get(layer.name),
    }));
  }, [cutLengths, report, productionLayers]);

  function prepare() {
    if (!settings || !validOptions || !source || (scope === 'preflight' && preflightScope?.revision !== preflightRevision(editor))) return;
    setAcknowledged(false); setMessage('');
    const toleranceMm = validTolerance ? numeric(tolerance) : 0.01;
    try {
      const production = layerMode === 'production'
        ? { only: productionTarget || undefined, preserveColors: preserveProductionColors }
        : undefined;
      const data = buildCadDxf(editor, source, settings, { curves, toleranceMm, colorLayers, commonLines, cutOrder, includePreview: true, productionLayers: production });
      const page = editor.getCurrentPage();
      const release: CanvasDxfRelease = {
        reviewId: createUuid(), revision: sha256(revision).toString(), pageId: page.id,
        pageName: page.name.slice(0, 80).trim() || page.id.slice(0, 80),
        scope, curves, toleranceMm: curves === 'spline' ? null : toleranceMm,
        colorLayers, commonLines, omitted: data.omitted.length,
        ...(scope === 'preflight' && preflightScope ? { preflight: preflightScope.preflight } : {}),
        ...(data.cutOrder ? { cutOrder: {
          status: data.cutOrder.nestingIncomplete ? 'incomplete' : data.cutOrder.reordered ? 'reordered' : 'kept',
          beforeMm: data.cutOrder.beforeMm, afterMm: data.cutOrder.afterMm,
        } } : {}),
        ...(production ? { productionLayers: {
          layerName: productionLayer?.name ?? null, filtered: data.filteredByLayer ?? 0,
          ...(production.preserveColors ? { preserveColors: true } : {}),
        } } : {}),
      };
      setReport({ data, revision, selectionKey, source, optionsKey, curves, toleranceMm, commonLines, release });
    }
    catch (error) {
      setReport(null);
      const message = error instanceof CadDxfError ? dxfExportErrorLabels[error.code] : undefined;
      setMessage(message ?? 'exportFailed');
    }
  }
  const canExport = !!report && !!settings && !captureStale && !stale && !!report.data.entities && (!report.data.omitted.length || acknowledged);
  function createFile() {
    if (!report || !canExport || report.revision !== preflightRevision(editor) || report.selectionKey !== dxfSelectionKey(editor, scope))
      throw new Error('changed');
    return new Blob([report.data.text], { type: 'application/dxf' });
  }
  function locateOmission(id: string) {
    if (!report || stale || captureStale || report.revision !== preflightRevision(editor)) return;
    const bounds = editor.getShapePageBounds(id as TLShapeId);
    if (bounds) editor.zoomToBounds(bounds);
  }
  function download() {
    if (!canExport) return;
    try {
      const url = URL.createObjectURL(createFile());
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'oms-drawing-mm.dxf'; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000); setMessage('exported');
    } catch { setMessage('exportFailed'); }
  }
  return <details className="drawing-cad-section" ref={details} open>
    <summary>{label('dxf')}</summary>
    <p className="drawing-help">{label('dxfHelp')}</p>
    <div className="drawing-cad-fields">
      <Field label={label('exportScope')}><select value={scope} onChange={event => { setScope(event.target.value as typeof scope); setAcknowledged(false); setMessage(''); }}>
        <option value="selected">{label('selected')}</option><option value="all">{label('all')}</option>
        {preflightScope && <option value="preflight" disabled={preflightScope.revision !== revision}>{label('dxfPreflightScope')}</option>}
      </select></Field>
      {captureStale && <Message text={label('dxfRefreshPreflight')} error />}
      <Field label={label('curveExport')}><select value={curves} onChange={event => { setCurves(event.target.value as typeof curves); setAcknowledged(false); setMessage(''); }}>
        <option value="spline">{label('splineExport')}</option><option value="polyline">{label('polylineExport')}</option>
      </select></Field>
      <Field label={label('exportTolerance')}><input type="number" min="0.001" max="1" step="any" value={tolerance} disabled={curves === 'spline'} aria-invalid={curves === 'polyline' && !validTolerance} aria-describedby={curves === 'polyline' && !validTolerance ? toleranceErrorId : undefined} onChange={event => { setTolerance(event.target.value); setAcknowledged(false); setMessage(''); }} /></Field>
      <p className="drawing-help">{label(curves === 'spline' ? 'splineExportHelp' : 'polylineExportHelp')}</p>
      {curves === 'polyline' && !validTolerance && <p id={toleranceErrorId} className="drawing-help is-error" role="alert">{label('exportToleranceInvalid')}</p>}
      <Field label={label('dxfLayers')}><select value={layerMode} onChange={event => { setLayerMode(event.target.value as typeof layerMode); setAcknowledged(false); setMessage(''); }}>
        <option value="standard">{label('dxfStandardLayers')}</option>
        <option value="color">{label('dxfColorLayers')}</option>
        <option value="production">{label('productionLayers')}</option>
      </select></Field>
      {layerMode === 'production' && <>
        <Field label={label('productionTarget')}><select value={productionTarget} aria-invalid={!validTarget}
          onChange={event => { setProductionTarget(event.target.value); setAcknowledged(false); setMessage(''); }}>
          <option value="">{label('productionAllEnabled')}</option>
          {productionTarget && !productionLayers.some(layer => layer.id === productionTarget) &&
            <option value={productionTarget} disabled>{label('productionLayerUnavailable')}</option>}
          {productionLayers.map(layer => <option key={layer.id} value={layer.id} disabled={!layer.includeInDxf}>{layer.name}</option>)}
        </select></Field>
        <p className="drawing-help">{label(validTarget ? 'productionDxfHelp' : 'productionTargetUnavailable')}</p>
        <label className="drawing-cad-check">
          <input type="checkbox" checked={preserveProductionColors} onChange={event => {
            setPreserveProductionColors(event.target.checked); setAcknowledged(false); setMessage('');
          }} />
          <span>{label('productionColors')}</span>
        </label>
      </>}
      {colorLayers && <p className="drawing-help">{label('dxfColorLayersHelp')}</p>}
      <label className="drawing-cad-check"><input type="checkbox" checked={commonLines} onChange={event => { setCommonLines(event.target.checked); setAcknowledged(false); setMessage(''); }} />
        <span>{label('dxfCommonLines')}</span>
      </label>
      {commonLines && <p className="drawing-help">{label(layerMode === 'production'
        ? preserveProductionColors ? 'productionColorCommonLinesHelp' : 'productionCommonLinesHelp'
        : 'dxfCommonLinesHelp')}</p>}
      <label className="drawing-cad-check"><input type="checkbox" checked={cutOrder} data-testid="drawing-cad-cut-order"
        onChange={event => { setCutOrder(event.target.checked); setAcknowledged(false); setMessage(''); }} />
        <span>{label('dxfCutOrder')}</span>
      </label>
      {cutOrder && <p className="drawing-help">{label('dxfCutOrderHelp')}</p>}
      <button type="button" disabled={!settings || !hasObjects || !validOptions || captureStale} onClick={prepare} data-testid="drawing-cad-review">{label('review')}</button>
    </div>
    {report && <div className="drawing-cad-report" data-testid="drawing-cad-report">
      {cutLengths && report.data.preview && <DxfReviewPreview
        preview={report.data.preview} layerLengths={cutLengths.byLayer} formatLength={cutLengthLabel} />}
      <dl className="drawing-cad-values">
        <dt>{label('curveExport')}</dt><dd>{label(report.curves === 'spline' ? 'splineExport' : 'polylineExport')}</dd>
        {report.curves === 'polyline' && <><dt>{label('exportTolerance')}</dt><dd>{format(report.toleranceMm, 4)}</dd></>}
        <dt>{label('entities')}</dt><dd>{report.data.entities}</dd>
        <dt>{label('closedContours')}</dt><dd>{report.data.closedContours}</dd>
        <dt>{label('openContours')}</dt><dd>{report.data.openContours}</dd>
        <dt>{label('dxfLayers')}</dt><dd>{report.release.productionLayers
          ? report.release.productionLayers.layerName ?? label('productionAllEnabled')
          : label(report.release.colorLayers ? 'dxfColorLayers' : 'dxfStandardLayers')}</dd>
        {report.release.productionLayers?.preserveColors && <><dt>{label('productionColorMode')}</dt><dd>{label('productionExactColors')}</dd></>}
        {report.data.filteredByLayer !== undefined && <><dt>{label('productionFiltered')}</dt><dd>{report.data.filteredByLayer}</dd></>}
        {report.commonLines && <>
          <dt>{label('dxfSharedEdges')}</dt><dd>{report.data.sharedEdges}</dd>
          <dt>{label('dxfPassesRemoved')}</dt><dd>{report.data.passesRemoved}</dd>
        </>}
        <dt>{label('dimensions')}</dt><dd>{format(report.data.widthMm, 4)} × {format(report.data.heightMm, 4)}</dd>
        {cutLengths && <><dt>{label('dxfCutLength')}</dt><dd>{cutLengthLabel(cutLengths.totalMm)}</dd></>}
        {reviewedCutOrder && canvasDxfCutOrderRows(reviewedCutOrder, language).map(row => <React.Fragment key={row.label}>
          <dt>{row.label}</dt><dd data-testid={row.kind === 'travel' ? 'drawing-cad-rapid' : undefined}>
            {row.value}
            {row.kind === 'travel' && reviewedCutOrder.beforeMm > 0 && reviewedCutOrder.afterMm < reviewedCutOrder.beforeMm &&
              <span className="drawing-cad-saving"> −{Math.round((1 - reviewedCutOrder.afterMm / reviewedCutOrder.beforeMm) * 100)}%</span>}
          </dd>
        </React.Fragment>)}
        <dt>{label('omitted')}</dt><dd>{report.data.omitted.length}</dd>
      </dl>
      {report.data.cutOrder?.nestingIncomplete && !stale && <p className="drawing-help" role="status">{label('dxfNestingIncomplete')}</p>}
      {report.release.preflight && !stale && <details>
        <summary>{preflightLabel('title')}</summary>
        <dl className="drawing-cad-values">
          {canvasDxfPreflightRows(report.release.preflight, language).map(row => <React.Fragment key={row.label}>
            <dt>{row.label}</dt><dd>{row.value}</dd>
          </React.Fragment>)}
        </dl>
      </details>}
      {!!report.data.filteredByLayer && report.data.productionFilter && <details>
        <summary>{label('productionFilterDetails')}</summary>
        <dl className="drawing-cad-values">
          <dt>{label('productionFilteredUnassigned')}</dt><dd>{report.data.productionFilter.unassigned}</dd>
          <dt>{label('productionFilteredExcluded')}</dt><dd>{report.data.productionFilter.excluded}</dd>
          <dt>{label('productionFilteredOther')}</dt><dd>{report.data.productionFilter.otherLayers}</dd>
        </dl>
      </details>}
      {(cutLengths || report.release.colorLayers || report.data.sharedEdges > 0) && !!report.data.layers.length && <details>
        <summary>{label(cutLengths ? 'dxfLayerCutLengths' : 'dxfLayerContents')} ({report.data.layers.length})</summary>
        <ul className="drawing-cad-omissions">{report.data.layers.slice(0, 20).map(layer => {
          const length = cutLengths?.byLayer[layer.name];
          return <li key={layer.name}>
            <strong>{layer.name}</strong>
            <span>{layer.entities}{length !== undefined ? ' · ' + cutLengthLabel(length) : ''}</span>
          </li>;
        })}</ul>
        {report.data.layers.length > 20 && <p className="drawing-help">{label('dxfLayerContentsMore')}</p>}
      </details>}
      {cutLengths && estimateLayers.length > 0 && <CutEstimatePanel layers={estimateLayers} formatLength={cutLengthLabel} />}
      {report.data.omitted.length ? <>
        <ul className="drawing-cad-omissions">{report.data.omitted.map(item => <li key={item.id}>
          <strong>{item.name}</strong><span>{label(reasonLabels[item.reason] ?? 'unsupported')}</span>
          <button type="button" disabled={stale || captureStale} onClick={() => locateOmission(item.id)}
            aria-label={`${preflightLabel('locate')} · ${item.name}`}>{preflightLabel('locate')}</button>
        </li>)}</ul>
        <label className="drawing-cad-check"><input type="checkbox" checked={acknowledged} disabled={stale} onChange={event => setAcknowledged(event.target.checked)} /><span>{label('acknowledge')}</span></label>
      </> : <p className="drawing-help">{label('noOmissions')}</p>}
      {stale && !captureStale && <Message text={label('stale')} error />}
      {!report.data.entities && <Message text={label('noEntities')} error />}
      <button type="button" disabled={!canExport} onClick={download} data-testid="drawing-cad-download">{label('download')}</button>
      <ProductionSaveButton extension="dxf" source={report} disabled={!canExport} createFile={createFile} release={report.release} />
    </div>}
    <Message text={message ? label(message) : ''} error={message !== 'exported'} />
  </details>;
}
