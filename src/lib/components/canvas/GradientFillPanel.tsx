import React, { useEffect, useId, useRef, useState } from 'react';
import { useEditor, useValue } from '@tldraw/tldraw';
import { cadRevision } from './cad-plans';
import type { CadSettings } from './cad-settings';
import { VectorPathArtwork } from './VectorArtwork';
import {
  applyGradientFill,
  editGradientStops,
  getGradientFillSettings,
  MAX_GRADIENT_STOPS,
  gradientFillSelection,
  prepareGradientFill,
  removeGradientFill,
  type GradientFillPlan,
  type GradientFillSettings,
  type GradientStopEdit,
} from './gradient-fill';
import { gradientFillError, useGradientFillText, type GradientFillLabel } from './gradient-fill-copy';
import './gradient-fill.css';

type Stop = { color: string; position: string; offset?: number };
type Draft = { type: GradientFillSettings['type']; angle: string; opacity: string; refit: boolean; stops: Stop[] };
type Review = { plan: GradientFillPlan; key: string; name: string };
type Message = { key: GradientFillLabel; error?: boolean; revision?: string };
const number = (value: string) => value.trim() ? Number(value) : NaN;
const within = (value: string, min: number, max: number) => Number.isFinite(number(value)) && number(value) >= min && number(value) <= max;
const validColor = (value: string) => /^#[0-9a-f]{6}$/i.test(value);

function stopDraft({ color, offset }: GradientFillSettings['stops'][number]): Stop {
  // Retain full imported precision until the user types a new position.
  return { color, offset, position: String(Number((offset * 100).toPrecision(15))) };
}

function readStop(stop: Stop) {
  return { color: stop.color, offset: stop.offset ?? number(stop.position) / 100 };
}

function draftFrom(settings: GradientFillSettings | null): Draft {
  return {
    type: settings?.type ?? 'linear',
    angle: String(settings?.angle ?? 0),
    opacity: String(settings?.opacity ?? 100),
    refit: false,
    stops: (settings?.stops ?? [{ offset: 0, color: '#ffffff' }, { offset: 1, color: '#000000' }])
      .map(stopDraft),
  };
}

function StopControls({ stops, valid, edit }: { stops: Stop[]; valid: boolean; edit: (action: GradientStopEdit) => void }) {
  const t = useGradientFillText();
  const [position, setPosition] = useState('50');
  const percent = number(position);
  const validInsert = percent > 0 && percent < 100;
  const full = stops.length >= MAX_GRADIENT_STOPS;
  const canDouble = valid && stops.length * 2 <= MAX_GRADIENT_STOPS;
  const ramp = valid ? stops.map(stop => `${stop.color} ${number(stop.position)}%`).join(', ') : '';
  return <>
    <input type="range" min="0.1" max="99.9" step="0.1" value={validInsert ? percent : 50} disabled={!valid || full}
      className="drawing-gradient-ramp" aria-label={t('ramp')} data-testid="gradient-fill-ramp"
      style={valid ? { backgroundImage: `linear-gradient(to right, ${ramp})` } : undefined}
      onChange={event => setPosition(event.target.value)} />
    <label className="drawing-cad-field">
      <span>{t('insertPosition')}</span>
      <input type="number" step="any" min="0" max="100" value={position} disabled={!valid || full}
        aria-invalid={!validInsert} data-testid="gradient-fill-insert-position" onChange={event => setPosition(event.target.value)} />
    </label>
    <div className="drawing-cad-actions">
      <button type="button" disabled={!valid || full || !validInsert} data-testid="gradient-fill-insert"
        onClick={() => edit({ type: 'insert', offset: percent / 100 })}>{t('insert')}</button>
      <button type="button" disabled={!valid || full} data-testid="gradient-fill-add" onClick={() => edit({ type: 'add' })}>{t('add')}</button>
      <button type="button" disabled={!valid} data-testid="gradient-fill-reverse" onClick={() => edit({ type: 'reverse' })}>{t('reverse')}</button>
      <button type="button" disabled={!valid || new Set(stops.map(stop => number(stop.position))).size < 3}
        data-testid="gradient-fill-space" onClick={() => edit({ type: 'space' })}>{t('space')}</button>
      <button type="button" disabled={!canDouble} data-testid="gradient-fill-mirror" onClick={() => edit({ type: 'mirror' })}>{t('mirror')}</button>
      <button type="button" disabled={!canDouble} data-testid="gradient-fill-repeat" onClick={() => edit({ type: 'repeat' })}>{t('repeat')}</button>
    </div>
    <p className="drawing-help">{t('insertHelp')}</p>
  </>;
}

/** Shared fill controls for the order drawing and the standalone workbench. */
export function GradientFillPanel({ settings, revision, disabled, focusSequence }: { settings: CadSettings | null; revision: string; disabled: boolean; focusSequence?: number }) {
  const editor = useEditor(), t = useGradientFillText(), id = useId();
  const selection = useValue('gradient fill selection', () => gradientFillSelection(editor), [editor]);
  const selectedId = useValue('gradient selected shape', () => editor.getOnlySelectedShape()?.id, [editor]);
  const readonly = useValue('gradient readonly', () => editor.getInstanceState().isReadonly, [editor]);
  const savedPaint = useValue('saved gradient paint', () => {
    const shape = editor.getOnlySelectedShape();
    return JSON.stringify([shape?.meta.omsVectorPaint, (shape?.props as { color?: string } | undefined)?.color]);
  }, [editor]);
  const section = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (focusSequence === undefined || !section.current) return;
    const panel = section.current;
    const parent = panel.parentElement?.closest('details');
    if (parent) parent.open = true;
    panel.open = true;
    panel.scrollIntoView({ block: 'nearest' });
    panel.querySelector('summary')?.focus();
  }, [focusSequence]);
  const previousSelection = useRef(selectedId);
  const hydratedPaint = useRef<string>();
  const [draft, setDraft] = useState<Draft>(() => draftFrom(getGradientFillSettings(editor)));
  const [review, setReview] = useState<Review>();
  const [message, setMessage] = useState<Message>();

  useEffect(() => {
    // Geometry, document units and unrelated changes only stale the review.
    // Hydrate the controls when the selected object's actual paint changes.
    if (previousSelection.current !== selectedId) {
      setMessage(undefined);
      setReview(undefined);
    }
    previousSelection.current = selectedId;
    const paintKey = JSON.stringify([selectedId, savedPaint]);
    if (hydratedPaint.current === paintKey) return;
    const current = getGradientFillSettings(editor);
    setDraft(draftFrom(current));
    setReview(undefined);
    // An initially locked curve is hydrated when it becomes editable. Toggling
    // locks after hydration preserves the user's existing draft.
    hydratedPaint.current = current ? paintKey : undefined;
  }, [editor, selectedId, savedPaint, selection?.id]);

  const validAngle = draft.type === 'radial' || within(draft.angle, -360, 360);
  const validOpacity = within(draft.opacity, 0, 100);
  const positions = draft.stops.map(stop => readStop(stop).offset);
  const validPositions = positions.map((position, index) => Number.isFinite(position) && position >= 0 && position <= 1 &&
    (index === 0 ? position === 0 : position >= positions[index - 1]) &&
    (index === positions.length - 1 ? position === 1 : position <= positions[index + 1]));
  const validStops = draft.stops.length >= 2 && draft.stops.length <= MAX_GRADIENT_STOPS &&
    validPositions.every(Boolean) && draft.stops.every(stop => validColor(stop.color));
  const valid = validAngle && validOpacity && validStops;
  const available = !disabled && !readonly && !!selection;
  const inputKey = JSON.stringify([revision, settings, selectedId, draft]);
  const stale = !!review && (!available || review.key !== inputKey || review.plan.revision !== revision || review.plan.shapeId !== selectedId);
  const bounds = review?.plan.bounds ?? null;
  const padding = bounds ? Math.max(bounds.w, bounds.h, 1) * 0.05 : 0;

  function canEdit() {
    return !disabled && !editor.getInstanceState().isReadonly && !!selectedId && gradientFillSelection(editor)?.id === selectedId;
  }

  function change(update: (current: Draft) => Draft) {
    if (!canEdit()) return;
    setDraft(update);
    setMessage(undefined);
  }

  return <details className="drawing-cad-section" ref={section} data-testid="gradient-fill-section">
    <summary>{t('title')}</summary>
    <fieldset className="drawing-cad-fields" disabled={!available} aria-describedby={`${id}-help`} data-testid="gradient-fill">
      <legend className="drawing-cad-preview-title">{t('title')}</legend>
      {readonly ? <p className="drawing-help">{t('readonly')}</p> : !selection && <p className="drawing-help">{t('selectionHelp')}</p>}
      <p id={`${id}-help`} className="drawing-help">{t('help')}</p>
      {selection?.hasTexture && <p className="drawing-help">{t('replaceTexture')}</p>}
      <label className="drawing-cad-field">
        <span>{t('type')}</span>
        <select value={draft.type} data-testid="gradient-fill-type" onChange={event => {
          const type = event.target.value as GradientFillSettings['type'];
          change(current => ({ ...current, type }));
        }}>
          <option value="linear">{t('linear')}</option>
          <option value="radial">{t('radial')}</option>
        </select>
      </label>
      {draft.type === 'linear' && <label className="drawing-cad-field">
        <span>{t('angle')}</span>
        <input type="number" min="-360" max="360" step="any" value={draft.angle} aria-invalid={!validAngle} aria-describedby={!validAngle ? `${id}-invalid` : `${id}-help`} data-testid="gradient-fill-angle" onChange={event => {
          const angle = event.target.value;
          change(current => ({ ...current, angle }));
        }} />
      </label>}
      <label className="drawing-cad-field">
        <span>{t('opacity')}</span>
        <input type="number" min="0" max="100" step="any" value={draft.opacity} aria-invalid={!validOpacity} aria-describedby={!validOpacity ? `${id}-invalid` : undefined} data-testid="gradient-fill-opacity" onChange={event => {
          const opacity = event.target.value;
          change(current => ({ ...current, opacity }));
        }} />
      </label>
      {selection?.hasGradient && <label className="drawing-cad-field">
        <span>{t('refit')}</span>
        <input type="checkbox" checked={draft.refit} data-testid="gradient-fill-refit" onChange={event => {
          const refit = event.target.checked;
          change(current => ({ ...current, refit }));
        }} />
      </label>}
      <p id={`${id}-stops-help`} className="drawing-help">{t('stopsHelp')}</p>
      <StopControls key={selectedId} stops={draft.stops} valid={validStops} edit={action => {
        if (!validStops) return;
        change(current => {
          const stops = editGradientStops(current.stops.map(readStop), action);
          return stops ? { ...current, stops: stops.map(stopDraft) } : current;
        });
      }} />
      {draft.stops.map((stop, index) => <fieldset key={index} className="drawing-cad-fields" aria-describedby={`${id}-stops-help`}>
        <legend className="drawing-cad-preview-title">{t('stop')} {index + 1}</legend>
        <label className="drawing-cad-field">
          <span>{t('color')}</span>
          <input type="color" value={stop.color} aria-label={`${t('color')} ${index + 1}`} data-testid={`gradient-fill-color-${index}`} onChange={event => {
            const color = event.target.value;
            change(current => ({ ...current, stops: current.stops.map((item, i) => i === index ? { ...item, color } : item) }));
          }} />
        </label>
        <label className="drawing-cad-field">
          <span>{t('position')}</span>
          <input type="number" min="0" max="100" step="any" value={stop.position} disabled={index === 0 || index === draft.stops.length - 1} aria-label={`${t('stop')} ${index + 1} · ${t('position')}`} aria-invalid={!validPositions[index]} aria-describedby={!validPositions[index] ? `${id}-invalid` : `${id}-stops-help`} data-testid={`gradient-fill-position-${index}`} onChange={event => {
            const position = event.target.value;
            if (index === 0 || index === draft.stops.length - 1) return;
            change(current => ({ ...current, stops: current.stops.map((item, i) => i === index ? { color: item.color, position } : item) }));
          }} />
        </label>
        {index > 0 && index < draft.stops.length - 1 && <div className="drawing-cad-actions">
          <button type="button" aria-label={`${t('removeStop')} ${index + 1}`} data-testid={`gradient-fill-remove-stop-${index}`} onClick={() => change(current => ({ ...current, stops: current.stops.filter((_, i) => i !== index) }))}>{t('removeStop')}</button>
        </div>}
      </fieldset>)}
      {!valid && <p id={`${id}-invalid`} className="drawing-help drawing-cad-message is-error" role="alert">{t('geometry')}</p>}
      <div className="drawing-cad-actions">
        <button type="button" disabled={!valid} data-testid="gradient-fill-review" onClick={() => {
          if (!canEdit() || !valid || !selection) return;
          setMessage(undefined);
          try {
            const plan = prepareGradientFill(editor, {
              type: draft.type, angle: draft.type === 'linear' ? number(draft.angle) : 0, opacity: number(draft.opacity), refit: draft.refit,
              stops: draft.stops.map(readStop),
            });
            setReview({ plan, key: inputKey, name: selection.name });
          } catch (error) {
            setReview(undefined);
            setMessage({ key: gradientFillError(error), error: true });
          }
        }}>{t('review')}</button>
        <button type="button" disabled={!selection?.hasGradient} data-testid="gradient-fill-remove" onClick={() => {
          if (!canEdit() || !gradientFillSelection(editor)?.hasGradient) return;
          setMessage(undefined);
          try {
            if (!removeGradientFill(editor)) throw new Error('gradient-failed');
            setReview(undefined);
            setMessage({ key: 'removed', revision: cadRevision(editor) });
          } catch (error) {
            setMessage({ key: gradientFillError(error), error: true });
          }
        }}>{t('remove')}</button>
      </div>
      <p className="drawing-help">{t('clearHelp')}</p>
      {review && bounds && <div className="drawing-cad-report" data-testid="gradient-fill-preview">
        <div className="drawing-vector-comparison"><figure>
          <figcaption>{t('preview')} · {review.name}</figcaption>
          <svg role="img" aria-label={t('preview')} viewBox={`${bounds.x - padding} ${bounds.y - padding} ${Math.max(bounds.w, 1) + padding * 2} ${Math.max(bounds.h, 1) + padding * 2}`}>
            <VectorPathArtwork id={`${id}-gradient-preview`} data={review.plan.data} fillRule={review.plan.fillRule} paint={review.plan.paint} />
          </svg>
        </figure></div>
        {stale && <p className="drawing-help drawing-cad-message" role="status">{t('stale')}</p>}
        <button type="button" disabled={stale || !valid} data-testid="gradient-fill-apply" onClick={() => {
          if (!canEdit() || stale || !valid) return;
          setMessage(undefined);
          try {
            if (review.plan.revision !== cadRevision(editor)) throw new Error('stale');
            if (!applyGradientFill(editor, review.plan)) throw new Error('gradient-failed');
            setReview(undefined);
            setMessage({ key: 'done', revision: cadRevision(editor) });
          } catch (error) {
            setMessage({ key: gradientFillError(error), error: true });
          }
        }}>{t('apply')}</button>
      </div>}
      {message && (!message.revision || message.revision === revision) && <p className={`drawing-help drawing-cad-message${message.error ? ' is-error' : ''}`} role={message.error ? 'alert' : 'status'}>{t(message.key)}</p>}
    </fieldset>
  </details>;
}
