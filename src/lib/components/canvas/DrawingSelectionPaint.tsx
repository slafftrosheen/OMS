import React, { useMemo } from 'react';
import { DefaultColorStyle, getDefaultColorTheme, useEditor, type TLShape } from '@tldraw/tldraw';
import { cadAppearanceGeometry } from './cad-shape-appearance';
import { canvasLengthToUnit, type CadSettings } from './cad-settings';
import { validVectorPaint, vectorPaint } from './cad-vector';
import { useDrawingCommandText } from './drawing-command-copy';
import { useDrawingText } from './drawing-copy';
import { applyOutlinePlan, prepareOutlinePlan, type OutlineInput } from './drawing-outline';
import { applyDrawingSolidFill, drawingSolidFillSource } from './drawing-solid-fill';
import { useGradientFillText } from './gradient-fill-copy';
import { useMaterialTextureText } from './material-texture-copy';
import { useOutlineText } from './outline-copy';

const palette = DefaultColorStyle.values.map(name => ({
  name, hex: getDefaultColorTheme({ isDarkMode: false })[name].solid.toLowerCase(),
}));

/** The common paint edits stay beside the selected object; the full editors retain
 * catalogues, gradients, materials, dash patterns, and other production controls. */
export function DrawingSelectionPaint({ shape, settings, disabled, onOpen, onError }: {
  shape: TLShape; settings: CadSettings | null; disabled: boolean;
  onOpen: (section: 'paint' | 'outline') => void; onError: () => void;
}) {
  const editor = useEditor();
  const { label } = useDrawingText(), words = useDrawingCommandText(), outline = useOutlineText();
  const gradient = useGradientFillText(), material = useMaterialTextureText();
  const source = useMemo(() => {
    try {
      if (shape.meta.omsVectorPaint && !validVectorPaint(shape.meta.omsVectorPaint)) return null;
      const { closed } = cadAppearanceGeometry(shape);
      return { closed, paint: vectorPaint(shape.meta, (shape.props as { color?: string }).color) };
    } catch { return null; }
  }, [shape]);
  if (!source) return <div className="drawing-inspector-links">
    <button type="button" onClick={() => onOpen('paint')}>{words.commands.paint}</button>
    <button type="button" onClick={() => onOpen('outline')}>{words.commands.outline}</button>
  </div>;
  const { closed, paint } = source;
  const current = () => !disabled && editor.isIn('select.idle') && editor.getOnlySelectedShape() === shape;
  function setOutline(input: OutlineInput) {
    if (!settings || !current()) return;
    try {
      if (!applyOutlinePlan(editor, prepareOutlinePlan(editor, input, settings))) onError();
    } catch { onError(); }
  }
  function setFill(value: string) {
    if (!current()) return;
    const fill = drawingSolidFillSource(editor);
    if (!fill || !applyDrawingSolidFill(editor, shape.id, fill.signature, value)) onError();
  }
  const width = settings ? String(Number(canvasLengthToUnit(paint.strokeWidth, settings).toPrecision(8))) : '';
  function colourRow(kind: 'fill' | 'outline') {
    const fill = kind === 'fill';
    const name = words.ui[kind], command = words.commands[fill ? 'paint' : 'outline'];
    const value = fill && paint.gradient ? 'gradient' : fill && paint.raster ? 'raster' : (fill ? paint.fill : paint.stroke).toLowerCase();
    return <div className="drawing-inspector-paint-row">
      <label><span>{name}</span><select aria-label={name} data-testid={`drawing-inspector-${kind}`} value={value}
        disabled={disabled || !fill && !settings}
        onChange={event => {
          const next = event.currentTarget.value;
          if (fill) setFill(next);
          else setOutline({ stroke: next, ...(next !== 'none' && !paint.strokeWidth ? { hairline: true } : {}) });
        }}>
        {value === 'gradient' && <option value={value} disabled>{gradient('title')}</option>}
        {value === 'raster' && <option value={value} disabled>{material('title')}</option>}
        <option value="none">{fill ? words.ui.noFill : words.ui.noOutline}</option>
        {value.startsWith('#') && !palette.some(colour => colour.hex === value) && <option value={value}>{value.toUpperCase()}</option>}
        {palette.map(colour => <option key={colour.name} value={colour.hex}>{label(colour.name)}</option>)}
      </select></label>
      <button type="button" className={`drawing-button drawing-status-paint--${kind}`} aria-label={command} title={command}
        onClick={() => onOpen(fill ? 'paint' : 'outline')}>
        <span aria-hidden="true" className={`drawing-status-chip${value === 'none' ? ' is-none' : value.startsWith('#') ? '' : ' is-mixed'}`}
          style={value.startsWith('#') ? (fill ? {backgroundColor: value} : {borderColor: value}) : undefined}/>
      </button>
    </div>;
  }
  return <div className="drawing-inspector-paint" data-testid="drawing-inspector-paint">
    {closed && colourRow('fill')}
    {colourRow('outline')}
    {settings && <div className="drawing-inspector-width">
      <label><span>{outline('strokeWidth')} ({settings.unit})</span>
        <input key={JSON.stringify([shape.id, width, !!paint.hairline, settings.unit, settings.scale])}
          type="number" min="0" step="any" disabled={disabled} defaultValue={paint.hairline ? '' : width}
          placeholder={paint.hairline ? outline('hairline') : undefined} data-testid="drawing-inspector-outline-width"
          onBlur={event => {
            const input = event.currentTarget, previous = paint.hairline ? '' : width;
            if (input.value === previous) return;
            if (!input.value || !input.validity.valid || !Number.isFinite(input.valueAsNumber)) { input.value = previous; return; }
            const next = input.valueAsNumber;
            input.value = previous;
            setOutline({ strokeWidth: next });
          }}
          onKeyDown={event => {
            if (event.key !== 'Enter' && event.key !== 'Escape') return;
            event.stopPropagation();
            if (event.key === 'Escape') event.currentTarget.value = paint.hairline ? '' : width;
            event.currentTarget.blur();
          }}/>
      </label>
      <label className="drawing-inspector-hairline"><input type="checkbox" checked={!!paint.hairline}
        disabled={disabled} onChange={event => setOutline({ hairline: event.currentTarget.checked })}/>{outline('hairline')}</label>
    </div>}
  </div>;
}
