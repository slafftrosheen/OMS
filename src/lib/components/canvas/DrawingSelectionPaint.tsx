import React, { useMemo } from 'react';
import { DefaultColorStyle, getDefaultColorTheme, useEditor, type TLShapeId } from '@tldraw/tldraw';
import { canvasLengthToUnit, type CadSettings } from './cad-settings';
import { useDrawingCommandText } from './drawing-command-copy';
import { useDrawingText } from './drawing-copy';
import { applyOutlinePlan, prepareOutlinePlan, type OutlineInput } from './drawing-outline';
import { applyDrawingSelectionFill, readPropertyPaintSelection, type DrawingPaintSource } from './drawing-solid-fill';
import { useGradientFillText } from './gradient-fill-copy';
import { useMaterialTextureText } from './material-texture-copy';
import { useOutlineText } from './outline-copy';

const palette = DefaultColorStyle.values.map(name => ({
  name, hex: getDefaultColorTheme({ isDarkMode: false })[name].solid.toLowerCase(),
}));

function shared<T>(sources: DrawingPaintSource[], read: (source: DrawingPaintSource) => T): T | undefined {
  const first = read(sources[0]);
  return sources.every(source => read(source) === first) ? first : undefined;
}

function selectionFields(sources: DrawingPaintSource[]) {
  let fill = shared(sources, ({paint}) => paint.gradient ? 'gradient' : paint.raster ? 'raster' : paint.fill.toLowerCase());
  if ((fill === 'gradient' || fill === 'raster') && sources.length > 1) {
    const kind = fill;
    if (shared(sources, ({paint}) => JSON.stringify(paint[kind])) === undefined) fill = undefined;
  }
  return {
    fill, stroke: shared(sources, ({paint}) => paint.stroke.toLowerCase()),
    width: shared(sources, ({paint}) => paint.hairline ? 'hairline' as const : paint.strokeWidth),
    hairline: shared(sources, ({paint}) => !!paint.hairline),
    closed: sources.every(source => source.closed)
  };
}

/** Common paint edits stay beside the selection. Advanced fill tools require a
 * single target, while the outline pen also accepts grouped CAD artwork. */
export function DrawingSelectionPaint({ sources, selectedIds, settings, disabled, onOpen, onError }: {
  sources: DrawingPaintSource[]; selectedIds: readonly TLShapeId[]; settings: CadSettings | null; disabled: boolean;
  onOpen: (section: 'paint' | 'outline') => void; onError: () => void;
}) {
  const editor = useEditor();
  const { label } = useDrawingText(), words = useDrawingCommandText(), outline = useOutlineText();
  const gradient = useGradientFillText(), material = useMaterialTextureText();
  const fields = useMemo(() => selectionFields(sources), [sources]);
  const single = sources.length === 1 && selectedIds.length === 1 && sources[0].shape.id === selectedIds[0];
  const current = () => {
    if (disabled || !editor.isIn('select.idle')) return false;
    const ids = editor.getSelectedShapeIds();
    return ids.length === selectedIds.length && ids.every((id, i) => id === selectedIds[i]);
  };
  function setOutline(input: OutlineInput) {
    if (!settings || !current()) return;
    const active = readPropertyPaintSelection(editor);
    if (!active || active.length !== sources.length || active.some((item,i) => item.shape !== sources[i].shape)) return;
    try {
      if (!applyOutlinePlan(editor, prepareOutlinePlan(editor, input, settings))) onError();
    } catch { onError(); }
  }
  function setFill(value: string) {
    if (!current()) return;
    if (!applyDrawingSelectionFill(editor, sources.map(source => source.shape), value)) onError();
  }
  const width = settings && typeof fields.width === 'number' ? String(Number(canvasLengthToUnit(fields.width, settings).toPrecision(8))) : '';
  function colourRow(kind: 'fill' | 'outline') {
    const fill = kind === 'fill';
    const name = words.ui[kind], command = words.commands[fill ? 'paint' : 'outline'];
    const value = (fill ? fields.fill : fields.stroke) ?? 'mixed';
    const swatch = <span aria-hidden="true" className={`drawing-status-chip${value === 'none' ? ' is-none' : value.startsWith('#') ? '' : ' is-mixed'}`}
      style={value.startsWith('#') ? (fill ? { backgroundColor: value } : { borderColor: value }) : undefined}/>;
    return <div className="drawing-inspector-paint-row">
      <label><span>{name}</span><select aria-label={name} data-testid={`drawing-inspector-${kind}`} value={value}
        disabled={disabled || !fill && !settings}
        onChange={event => {
          const next = event.currentTarget.value;
          if (fill) setFill(next);
          else setOutline({ stroke: next, ...(next !== 'none' && sources.every(({paint}) => !paint.strokeWidth) ? { hairline: true } : {}) });
        }}>
        {value === 'mixed' && <option value={value} disabled>{words.ui.mixed}</option>}
        {value === 'gradient' && <option value={value} disabled>{gradient('title')}</option>}
        {value === 'raster' && <option value={value} disabled>{material('title')}</option>}
        <option value="none">{fill ? words.ui.noFill : words.ui.noOutline}</option>
        {value.startsWith('#') && !palette.some(colour => colour.hex === value) && <option value={value}>{value.toUpperCase()}</option>}
        {palette.map(colour => <option key={colour.name} value={colour.hex}>{label(colour.name)}</option>)}
      </select></label>
      {(!fill || single) ? <button type="button" className={`drawing-button drawing-status-paint--${kind}`} aria-label={command} title={command}
        onClick={() => onOpen(fill ? 'paint' : 'outline')}>{swatch}</button> : swatch}
    </div>;
  }
  return <div className="drawing-inspector-paint" data-testid="drawing-inspector-paint">
    {fields.closed && colourRow('fill')}
    {colourRow('outline')}
    {settings && <div className="drawing-inspector-width">
      <label><span>{outline('strokeWidth')} ({settings.unit})</span>
        <input key={JSON.stringify([selectedIds, fields.width, settings.unit, settings.scale])}
          type="number" min="0" step="any" disabled={disabled} defaultValue={width}
          placeholder={fields.width === undefined ? words.ui.mixed : fields.hairline ? outline('hairline') : undefined} data-testid="drawing-inspector-outline-width"
          onBlur={event => {
            const input = event.currentTarget, previous = width;
            if (input.value === previous) return;
            if (!input.value || !input.validity.valid || !Number.isFinite(input.valueAsNumber)) { input.value = previous; return; }
            const next = input.valueAsNumber;
            input.value = previous;
            setOutline({ strokeWidth: next });
          }}
          onKeyDown={event => {
            if (event.key !== 'Enter' && event.key !== 'Escape') return;
            event.stopPropagation();
            if (event.key === 'Escape') event.currentTarget.value = width;
            event.currentTarget.blur();
          }}/>
      </label>
      <label className="drawing-inspector-hairline"><input type="checkbox" checked={fields.hairline === true}
        ref={input => { if (input) input.indeterminate = fields.hairline === undefined; }}
        disabled={disabled} onChange={event => setOutline({ hairline: event.currentTarget.checked })}/>{outline('hairline')}</label>
    </div>}
  </div>;
}
