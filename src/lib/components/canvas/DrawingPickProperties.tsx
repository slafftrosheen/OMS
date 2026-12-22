import React, { useId, useRef, useState } from 'react';
import { useEditor, useValue, type Editor } from '@tldraw/tldraw';
import { getCadSelection, transformCadSelection, type CadAnchor } from './cad-geometry';
import { canvasLengthToUnit, canvasPointToCad, cadPointToCanvas, unitLengthToCanvas, convertCadUnit, maxCadNudge, readCadSettings, writeCadSettings, type CadUnit, type CadSettings } from './cad-settings';
import { applyTransformPlan, getTransformSelectionBounds, prepareTransformPlan, TRANSFORM_ANCHORS, transformAnchorPoint } from './drawing-transform';
import { applyRadialPlan, prepareRadialPlan } from './drawing-radial';
import { DRAWING_PAGE_PRESETS, DRAWING_STOCK_PRESETS, readDrawingPageSize, saveDrawingPage, type DrawingPageSize } from './drawing-pages';
import { useCadText, type CadLabel } from './cad-copy';
import { useDrawingText } from './drawing-copy';
import { DrawingIcon } from './drawing-icons';
import { useTransformText } from './transform-copy';
import { readPickLine, editPickLine, type PickLineAnchor, type PickLineField } from './drawing-pick-line';
import { applyPickQuickTransform, pickQuickActions, pickQuickAvailability } from './drawing-pick-quick-transform';
import './drawing-pick-properties.css';

type Field = 'x' | 'y' | 'w' | 'h' | 'rotation';
type Props = { settings: CadSettings | null; anchor: CadAnchor; onAnchor: (value: CadAnchor) => void;
  proportional: boolean; onProportional: () => void; disabled: boolean };
const anchorLabels: Record<CadAnchor, CadLabel> = {
  'top-left':'anchorTopLeft', top:'anchorTop', 'top-right':'anchorTopRight', left:'anchorLeft', center:'anchorCenter',
  right:'anchorRight', 'bottom-left':'anchorBottomLeft', bottom:'anchorBottom', 'bottom-right':'anchorBottomRight',
};
const fieldLabel = { x:'positionX', y:'positionY', w:'width', h:'height', rotation:'rotation' } as const;
const mark = { x:'X', y:'Y', w:'W', h:'H', rotation:'∠' };

function PickValue({ name, symbol, value, precision, step, disabled, invalid, onCommit }: {
  name: string; symbol: string; value?: number; precision: number | 'exact'; step: number; disabled: boolean;
  invalid: string; onCommit: (next: number) => boolean;
}) {
  const formatted = value === undefined ? '' : precision === 'exact' ? String(value) : String(Number(value.toFixed(precision)));
  const [draft, setDraft] = useState<string | null>(null), [error, setError] = useState(false);
  const cancel = useRef(false), id = useId();
  const commit = () => {
    if (cancel.current) { cancel.current = false; return; }
    if (draft === null || disabled || draft === formatted) { setDraft(null); setError(false); return; }
    const next = draft.trim() ? Number(draft) : NaN;
    const ok = Number.isFinite(next) && onCommit(next);
    setError(!ok);
    if (ok) setDraft(null);
  };
  return <label className="drawing-pick-value" title={name}><span aria-hidden="true">{symbol}</span>
    <input type="number" aria-label={name} aria-invalid={error} aria-describedby={error ? id : undefined}
      value={draft ?? formatted} step={step} disabled={disabled} onChange={event => { setDraft(event.target.value); setError(false); }}
      onBlur={commit} onKeyDown={event => {
        event.stopPropagation();
        if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
        if (event.key === 'Escape') { event.preventDefault(); cancel.current = true; setDraft(null); setError(false); event.currentTarget.blur(); }
      }}/>
    {error && <span id={id} className="drawing-sr-only" role="alert">{invalid}</span>}
  </label>;
}

function LineProperties({line, settings, disabled}: {
  line: NonNullable<ReturnType<typeof readPickLine>>; settings: CadSettings | null; disabled: boolean;
}) {
  const editor = useEditor(), t = useTransformText(), {label:cad} = useCadText();
  const [fixed, setFixed] = useState<PickLineAnchor>('start');
  const [coordinates, setCoordinates] = useState(false);
  const unit = settings?.unit ?? 'px';
  const start = settings ? canvasPointToCad(line.start, settings) : line.start;
  const end = settings ? canvasPointToCad(line.end, settings) : line.end;
  const input = (field: PickLineField, symbol: string, value: number) =>
    <PickValue key={JSON.stringify([field, fixed, value])} name={t(field)+' ('+(field === 'bearing' ? '°' : unit)+')'}
      symbol={symbol} value={value} disabled={disabled} step={field === 'bearing' ? 1 : settings?.nudge ?? 1}
      precision={settings?.precision ?? 2} invalid={cad('invalidNumber')}
      onCommit={next => editPickLine(editor, line.id, settings, field, next, fixed)}/>;
  return <>
    <div className="drawing-pick-part">
      <button type="button" className="drawing-pick-button" title={t('lineCoordinates')} aria-label={t('lineCoordinates')}
        data-testid="drawing-pick-line-coordinates" aria-pressed={coordinates} onClick={() => setCoordinates(!coordinates)}>XY</button>
    </div>
    {coordinates ? <>
      <div className="drawing-pick-pair">{input('startX','X₁',start.x)}{input('startY','Y₁',start.y)}</div>
      <div className="drawing-pick-pair">{input('endX','X₂',end.x)}{input('endY','Y₂',end.y)}</div>
    </> : <>
      <label className="drawing-pick-preset">
        <select data-testid="drawing-pick-line-anchor" title={t('lineAnchor')} aria-label={t('lineAnchor')}
          value={fixed} disabled={disabled} onChange={event => setFixed(event.currentTarget.value as PickLineAnchor)}>
          <option value="start">{t('fixStart')}</option>
          <option value="middle">{t('fixMiddle')}</option>
          <option value="end">{t('fixEnd')}</option>
        </select>
      </label>
      <div className="drawing-pick-pair">{input('length','L',line.length)}{input('bearing','↗',line.bearing)}</div>
    </>}
  </>;
}

function Origin({anchor, onAnchor}: Pick<Props, 'anchor' | 'onAnchor'>) {
  const {label} = useCadText();
  return <div className="drawing-pick-origin" role="radiogroup" aria-label={label('anchor')}>
    {TRANSFORM_ANCHORS.map((point, i) => <button key={point} type="button" role="radio" aria-checked={point === anchor}
      aria-label={label(anchorLabels[point])} title={label(anchorLabels[point])} tabIndex={point === anchor ? 0 : -1}
      onClick={() => onAnchor(point)} onKeyDown={event => {
        const destinations: Partial<Record<string, number>> = {ArrowLeft:Math.max(0, i-1), ArrowRight:Math.min(8, i+1),
          ArrowUp:Math.max(0, i-3), ArrowDown:Math.min(8, i+3), Home:0, End:8};
        const dest = destinations[event.key];
        if (dest === undefined) return;
        event.preventDefault(); event.stopPropagation(); onAnchor(TRANSFORM_ANCHORS[dest]);
        event.currentTarget.parentElement?.querySelectorAll('button')[dest]?.focus();
      }}><span aria-hidden="true"/></button>)}
  </div>;
}

const presets: Record<string, DrawingPageSize> = {...DRAWING_PAGE_PRESETS, ...DRAWING_STOCK_PRESETS};

function PageProperties({settings}: { settings: CadSettings | null }) {
  const editor = useEditor(), {label} = useDrawingText(), {label: cad} = useCadText();
  const page = useValue('Pick page settings', () => editor.getCurrentPage(), [editor]);
  const readonly = useValue('Pick page access', () => editor.getInstanceState().isReadonly, [editor]);
  const size = readDrawingPageSize(editor);
  const unit = settings?.unit ?? 'mm';
  const preset = size && Object.keys(presets).find(key => {
    const {widthMm:w,heightMm:h} = presets[key];
    return (w === size.widthMm && h === size.heightMm) || (h === size.widthMm && w === size.heightMm);
  });
  const [failed, setFailed] = useState(false);
  const save = (next: DrawingPageSize | null) => {
    if (editor.getCurrentPageId() !== page.id || editor.getSelectedShapeIds().length) return false;
    const ok = saveDrawingPage(editor, editor.getCurrentPage().name, next); setFailed(!ok); return ok;
  };
  const saveSettings = (patch: Partial<CadSettings>) => {
    const latest = readCadSettings(editor);
    if (!latest || editor.getCurrentPageId() !== page.id || editor.getSelectedShapeIds().length || latest.unit !== unit) return false;
    const ok = writeCadSettings(editor, { ...latest, ...patch });
    setFailed(!ok);
    return ok;
  };
  return <div role="group" className="drawing-pick-bar" aria-label={label('pageSetup')} data-testid="drawing-pick-page">
    <label className="drawing-pick-preset"><DrawingIcon name="page-setup" />
      <select aria-label={label('pagePreset')} disabled={readonly} value={size ? (preset ?? 'custom') : ''}
        onChange={event => {
          const next = presets[event.target.value];
          if (!next) { if (event.target.value === 'clear') save(null); return; }
          save(size && size.widthMm > size.heightMm ? {widthMm:next.heightMm,heightMm:next.widthMm} : next);
        }}>
        {!size && <option disabled value="">{label('pagePreset')}</option>}
        {size && !preset && <option value="custom" disabled>{label('pageCustom')}</option>}
        <optgroup label={label('pagePaper')}>{Object.keys(DRAWING_PAGE_PRESETS).map(key => <option key={key}>{key}</option>)}</optgroup>
        <optgroup label={label('pageStock')}>{Object.keys(DRAWING_STOCK_PRESETS).map(key => <option key={key}>{key}</option>)}</optgroup>
        {size && <option value="clear">{label('pageClear')}</option>}
      </select>
    </label>
    {size && <><div className="drawing-pick-pair">
      {(['widthMm','heightMm'] as const).map((axis, i) => <PickValue key={axis+size[axis]+unit} symbol={i ? 'H' : 'W'} name={label(i ? 'pageHeight' : 'pageWidth')+' ('+unit+')'}
        value={convertCadUnit(size[axis], 'mm', unit)} precision={6} step={settings?.nudge ?? 1} invalid={cad('invalidNumber')} disabled={readonly}
        onCommit={next => {
          const mm = convertCadUnit(next, unit, 'mm');
          return mm >= 1 && mm <= 100000 && save({...size,[axis]:mm});
        }}/>)}
    </div>
    <button type="button" className="drawing-pick-button" aria-label={label('pageSwap')} title={label('pageSwap')}
      disabled={readonly || size.widthMm === size.heightMm} onClick={() => save({widthMm:size.heightMm,heightMm:size.widthMm})}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M3 3h9v5M3 3v14h5M8 12h13v9H8zM17 3l3 3-3 3m3-3h-6"/></svg>
    </button>{!settings && <span className="drawing-unit">mm</span>}</>}
    {settings && <>
      <label className="drawing-pick-preset">
        <select aria-label={cad('unit')} title={cad('unit')} value={unit} disabled={readonly} onChange={event => {
          const next = event.currentTarget.value as CadUnit;
          saveSettings({ unit: next, nudge: convertCadUnit(settings.nudge, unit, next) });
        }}>
          {(['mm', 'cm', 'm', 'in'] as const).map(value => <option key={value}>{value}</option>)}
        </select>
      </label>
      <div className="drawing-pick-part">
        <PickValue key={unit+settings.nudge} symbol="↔" name={cad('nudge')+' ('+unit+')'} value={settings.nudge}
          precision="exact" step={settings.nudge}
          disabled={readonly} invalid={cad('invalidNumber')} onCommit={nudge => nudge > 0 && nudge <= maxCadNudge(unit) && saveSettings({ nudge })}/>
      </div>
    </>}
    {failed && <span role="alert">{label('changedFailed')}</span>}
  </div>;
}

function batchGeometry(editor: Editor, settings: CadSettings | null, anchor: CadAnchor) {
  const bounds = getTransformSelectionBounds(editor);
  if (!bounds) return null;
  const point = transformAnchorPoint(bounds, anchor);
  const rotations = editor.getSelectedShapeIds().map(id => editor.getShapePageTransform(id).rotation());
  const same = rotations.every(angle => Math.abs(Math.sin((angle-rotations[0])/2)) < 1e-8);
  const angle = rotations[0] * 180 / Math.PI;
  return { ...(settings ? canvasPointToCad(point, settings) : point), w:settings ? canvasLengthToUnit(bounds.w, settings) : bounds.w,
    h:settings ? canvasLengthToUnit(bounds.h, settings) : bounds.h,
    rotation:same ? (settings ? ((-angle % 360) + 360) % 360 : angle) : undefined };
}

function batchEdit(editor: Editor, field: Field, value: number, settings: CadSettings | null, anchor: CadAnchor, proportional: boolean, relativeRotation: boolean) {
  const bounds = getTransformSelectionBounds(editor);
  if (!bounds) return false;
  const origin = transformAnchorPoint(bounds, anchor);
  try {
    if (field === 'rotation') {
      const angle = relativeRotation ? 0 : batchGeometry(editor, settings, anchor)?.rotation;
      if (angle === undefined) return false;
      const delta = ((value-angle) * (settings ? 1 : -1)) % 360;
      return Math.abs(delta) < 1e-8 || applyRadialPlan(editor, prepareRadialPlan(editor, {center:origin, angle:delta, copies:0, rotateCopies:true}));
    }
    if (field === 'x' || field === 'y') {
      const point = settings ? canvasPointToCad(origin, settings) : origin;
      const target = { ...point, [field]:value };
      const destination = settings ? cadPointToCanvas(target, settings) : target;
      return applyTransformPlan(editor, prepareTransformPlan(editor, {kind:'position', ...destination, relative:false, anchor, copies:0}));
    }
    const ratio = (settings ? unitLengthToCanvas(value, settings) : value) / bounds[field];
    return applyTransformPlan(editor, prepareTransformPlan(editor, {kind:'scale', x:proportional || field==='w' ? ratio : 1,
      y:proportional || field==='h' ? ratio : 1, anchor, copies:0}));
  } catch { return false; }
}

export function DrawingPickProperties({settings, anchor, onAnchor, proportional, onProportional, disabled}: Props) {
  const editor = useEditor(), {label} = useDrawingText(), {label:cad} = useCadText();
  const t = useTransformText();
  const [relative, setRelative] = useState(false);
  const [percent, setPercent] = useState(false);
  const [failedVersion, setFailedVersion] = useState('');
  const state = useValue('Pick selection properties', () => {
    const ids = editor.getSelectedShapeIds(), shape = editor.getOnlySelectedShape();
    const batch = ids.length > 1 || shape?.type === 'group';
    const values = ids.length && (batch ? batchGeometry(editor, settings, anchor) : getCadSelection(editor, settings, anchor));
    const util = shape && editor.getShapeUtil(shape);
    return {page:editor.getCurrentPageId(), ids:ids.join('|'), batch, values:values || null, line:readPickLine(editor, settings),
      quick: values ? pickQuickAvailability(editor) : null,
      resize:batch || !!(shape && util?.canResize(shape)), rotate:batch || !!(shape && (shape.type === 'cad-arc' || !util?.hideRotateHandle(shape))),
      fixed:!!(shape && !batch && util?.isAspectRatioLocked(shape))};
  }, [editor, settings, anchor]);
  if (!state.ids) return <PageProperties key={state.page} settings={settings}/>;
  const unit = settings?.unit ?? 'px';
  const version = JSON.stringify([state.page,state.ids,anchor,settings?.unit,settings?.scale,settings?.precision,settings?.originX,settings?.originY]);
  const field = (kind: Field) => {
    const current = state.values?.[kind];
    const extent = kind === 'w' || kind === 'h';
    const ratio = extent && percent, increment = !extent && relative;
    const value = ratio ? 100 : increment ? 0 : current;
    const suffix = ratio ? '%' : kind === 'rotation' ? '°' : unit;
    const name = increment ? t(kind === 'rotation' ? 'relativeAngle' : kind === 'x' ? 'xOffset' : 'yOffset') : label(fieldLabel[kind]);
    const canEdit = state.values && (current !== undefined || increment && kind === 'rotation') &&
      (!extent || state.resize && !!current) && (kind !== 'rotation' || state.rotate);
    return <PickValue key={JSON.stringify([kind, version, current, ratio, increment])}
      name={name+' ('+suffix+')'} symbol={increment ? 'Δ'+mark[kind] : mark[kind]}
      value={canEdit ? value : current} disabled={disabled || !canEdit}
      step={kind === 'rotation' || ratio ? 1 : settings?.nudge ?? 1} precision={settings?.precision ?? 2} invalid={cad('invalidNumber')}
      onCommit={input => {
        if (editor.getCurrentPageId() !== state.page || editor.getSelectedShapeIds().join('|') !== state.ids) return false;
        if (extent && input <= 0) return false;
        const batchRotation = state.batch && kind === 'rotation' && increment;
        const next = ratio ? current! * input / 100 : increment && !batchRotation ? current! + input : input;
        return state.batch ? batchEdit(editor,kind,next,settings,anchor,proportional,batchRotation) : transformCadSelection(editor,kind,next,settings,anchor,proportional);
      }}/>;
  };
  return <div className="drawing-pick-bar" role="group" aria-label={label('properties')} data-testid="drawing-pick-selection">
    <Origin anchor={anchor} onAnchor={onAnchor}/>
    <button type="button" className="drawing-pick-button" title={t('incremental')} aria-label={t('incremental')}
      aria-pressed={relative} onClick={() => setRelative(!relative)}>Δ</button>
    <div className="drawing-pick-pair">{field('x')}{field('y')}</div>
    <div className="drawing-pick-pair drawing-pick-part">{field('w')}{field('h')}</div>
    <button type="button" className="drawing-pick-button" title={cad('proportional')} aria-label={cad('proportional')}
      aria-pressed={state.fixed || proportional} disabled={disabled || !state.resize || state.fixed} onClick={onProportional} data-testid="drawing-cad-proportional">
      <DrawingIcon name={state.fixed || proportional ? 'lock' : 'unlock'}/></button>
    <button type="button" className="drawing-pick-button" title={t('scalePercent')} aria-label={t('scalePercent')}
      aria-pressed={percent} onClick={() => setPercent(!percent)} disabled={disabled || !state.resize}>%</button>
    <div className="drawing-pick-part">{field('rotation')}</div>
    <div className="drawing-pick-quick drawing-pick-part" role="group" aria-label={t('quickTransform')}>
      {pickQuickActions.map(action => {
        const enabled = action.startsWith('rotate') ? state.quick?.rotate : state.quick?.mirror;
        const hint = [t(action), cad(anchorLabels[anchor]), t('shiftCopy')].join(' · ');
        return <button key={action} type="button" className="drawing-pick-button" data-testid={`drawing-pick-${action}`}
          aria-label={t(action)} title={hint} disabled={disabled || !enabled}
          onClick={event => {
            const success = editor.getCurrentPageId() === state.page && editor.getSelectedShapeIds().join('|') === state.ids &&
              applyPickQuickTransform(editor, action, anchor, event.shiftKey);
            setFailedVersion(success ? '' : version);
            if (success) editor.focus();
          }}><DrawingIcon name={action} size={16}/></button>;
      })}
    </div>
    {failedVersion === version && <span className="drawing-pick-failure" role="alert">{t('failed')}</span>}
    {state.line && <LineProperties key={version} line={state.line} settings={settings} disabled={disabled || state.line.bound}/>}
    <span className="drawing-unit">{settings ? `${unit} · 1:${settings.scale}` : unit}</span>
  </div>;
}
