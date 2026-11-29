import React, { useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { useEditor, useValue } from '@tldraw/tldraw';
import { get } from 'svelte/store';
import { locale } from 'svelte-i18n';
import { canvasLengthToUnit, type CadSettings } from './cad-settings';
import { productionLayerId, readProductionLayers } from './cad-production-layers';
import { drawingObjectAlias } from './drawing-operations';
import { useDrawingCommandText } from './drawing-command-copy';
import { useDrawingText } from './drawing-copy';
import { useCadText } from './cad-copy';
import { useOutlineText } from './outline-copy';
import { DrawingIcon } from './drawing-icons';
import type { DrawingSelectionSummary, DrawingStatusPaint } from './drawing-status';
import { formatMeasurementLength, readSelectionLengthMeasurement } from './drawing-selection-measurement';
import { useMeasurementReadoutText } from './measurement-readout-copy';
import './drawing-status-bar.css';

const text = {
  en: { pick: 'Click an object to select it. Drag on empty space to select several.', handles: 'Click the selection again for rotation and skew handles.',
    move: 'Drag the selection to move it.', pan: 'Drag to pan the page.', zoom: 'Click to zoom in.', shape: 'Drag to draw a shape.',
    type: 'Click to place text.', nodes: 'Drag a node to change the curve.', gradient: 'Fountain fill', bitmap: 'Bitmap fill' },
  lv: { pick: 'Klikšķiniet uz objekta, lai to atlasītu. Velciet tukšā vietā, lai atlasītu vairākus.', handles: 'Klikšķiniet uz atlases vēlreiz, lai pagrieztu vai sašķiebtu.',
    move: 'Velciet atlasi, lai to pārvietotu.', pan: 'Velciet, lai pārvietotu lapas skatu.', zoom: 'Klikšķiniet, lai tuvinātu.', shape: 'Velciet, lai zīmētu figūru.',
    type: 'Klikšķiniet, lai ievietotu tekstu.', nodes: 'Velciet mezglu, lai mainītu līkni.', gradient: 'Krāsu pāreja', bitmap: 'Rastra aizpildījums' },
  ru: { pick: 'Щёлкните объект для выбора. Потяните на пустом месте, чтобы выбрать несколько.', handles: 'Повторно щёлкните выделение для поворота и наклона.',
    move: 'Перетащите выделение, чтобы переместить его.', pan: 'Перетащите страницу для панорамирования.', zoom: 'Щёлкните, чтобы увеличить масштаб.', shape: 'Потяните, чтобы нарисовать фигуру.',
    type: 'Щёлкните для ввода текста.', nodes: 'Перетащите узел, чтобы изменить кривую.', gradient: 'Градиентная заливка', bitmap: 'Растровая заливка' },
};
const subscribe = (change: () => void) => locale.subscribe(change);
type PaintKind = 'fill' | 'outline';

interface Props {
  cursor: ReactNode;
  settings: CadSettings | null;
  selection: DrawingSelectionSummary;
  selectionText: string;
  tool: string;
  toolName: string;
  canSwitchHandles: boolean;
  message: string;
  onPaint: (kind: PaintKind) => void;
  onMeasure: () => void;
}

function SelectionLength({ settings, onMeasure }: Pick<Props, 'settings' | 'onMeasure'>) {
  const editor = useEditor(), t = useMeasurementReadoutText();
  const measurement = useValue('Status bar contour lengths', () => readSelectionLengthMeasurement(editor), [editor]);
  const lengths: Array<{ label: string; value: string }> = [];
  if (measurement.closed) lengths.push({ label: t('perimeter'), value: formatMeasurementLength(measurement.perimeter, settings, measurement.perimeterApproximate) });
  if (measurement.open) lengths.push({ label: t('openLength'), value: formatMeasurementLength(measurement.openLength, settings, measurement.openLengthApproximate) });

  const partial = measurement.omitted > 0 && lengths.length > 0;
  const description = lengths.map(row => `${row.label} ${row.value}`);
  if (lengths.length === 2) description.push(`${t('totalLength')} ${formatMeasurementLength(measurement.length, settings, measurement.approximate)}`);
  if (partial) description.push(t('partial'));
  if (!lengths.length) description.push(t('measurementUnavailable'));
  const title = [...description, t('showMeasurements')].join(' · ');
  return <button type="button" className="drawing-status-length" onClick={onMeasure} title={title} aria-label={title}
    data-testid="drawing-status-length">
    <DrawingIcon name="measure" size={15}/>
    <span className="drawing-status-length-values">
      {lengths.length ? lengths.map(row => <span className="drawing-length-pair" key={row.label}><span>{row.label}</span> <b>{row.value}</b></span>) : <span>{t('measurementUnavailable')}</span>}
    </span>
    {partial && <span className="drawing-status-partial">{t('partial')}</span>}
  </button>;
}

export function DrawingStatusBar({ cursor, settings, selection, selectionText, tool, toolName, canSwitchHandles, message, onPaint, onMeasure }: Props) {
  const editor = useEditor();
  const words = useDrawingCommandText();
  const { label } = useDrawingText();
  const { label: cad } = useCadText();
  const outline = useOutlineText();
  const language = useSyncExternalStore(subscribe, () => get(locale), () => 'en');
  const copy = language?.startsWith('ru') ? text.ru : language?.startsWith('lv') ? text.lv : text.en;
  const details = useValue('Status object and production layer', () => {
    const shapes = editor.getSelectedShapes();
    const alias = shapes.length === 1 ? drawingObjectAlias(shapes[0]) : '';
    const id = shapes.length ? productionLayerId(shapes[0]) : undefined;
    const layer = id && shapes.every(shape => productionLayerId(shape) === id)
      ? readProductionLayers(editor).find(entry => entry.id === id)?.name : null;
    return { alias, layer };
  }, [editor]);
  const selected = selection.count > 0;
  const subject = selected
    ? [details.alias, selectionText, details.layer && `${words.ui.onLayer} ${details.layer}`].filter(Boolean).join(' · ')
    : toolName;
  const hints: Record<string, string> = { select: selected ? canSwitchHandles ? copy.handles : copy.move : copy.pick,
    hand: copy.pan, zoom: copy.zoom, text: copy.type, nodes: copy.nodes, geo: copy.shape, rectangle: copy.shape, ellipse: copy.shape,
    pentagon: copy.shape, triangle: copy.shape, star: copy.shape, diamond: copy.shape };
  const hint = message || hints[tool] || (selected ? toolName : selectionText);

  function paintWell(kind: PaintKind, paint: DrawingStatusPaint | null) {
    const name = kind === 'fill' ? words.ui.fill : words.ui.outline;
    let value = '—';
    let style: CSSProperties | undefined;
    if (paint?.kind === 'colour') {
      value = paint.hex.toUpperCase();
      style = kind === 'fill' ? { backgroundColor: paint.hex } : { borderColor: paint.hex };
    } else if (paint?.kind === 'gradient') {
      value = copy.gradient;
      const stops = paint.gradient.stops.map(stop => `${stop.color} ${stop.offset * 100}%`).join(', ');
      style = { background: paint.gradient.type === 'radial' ? `radial-gradient(circle, ${stops})` : `linear-gradient(90deg, ${stops})` };
    } else if (paint?.kind === 'bitmap') value = copy.bitmap;
    else if (paint?.kind === 'none') value = kind === 'fill' ? words.ui.noFill : words.ui.noOutline;
    else if (paint?.kind === 'mixed') value = words.ui.mixed;
    if (kind === 'outline' && paint?.kind === 'colour') {
      if (selection.outlineHairline) value += ` · ${outline('hairline')}`;
      else if (selection.outlineWidth !== null) {
        const width = settings ? canvasLengthToUnit(selection.outlineWidth, settings) : selection.outlineWidth;
        value += ` · ${Number(width.toFixed(settings?.precision ?? 2))} ${settings?.unit ?? 'px'}`;
      }
    }
    const description = `${name}: ${value}`;
    return <button type="button" className={`drawing-status-paint drawing-status-paint--${kind}`} title={description} aria-label={description}
      disabled={!paint} onClick={() => onPaint(kind)} data-testid={`drawing-status-${kind}`}>
      <DrawingIcon name={kind === 'fill' ? 'paint' : 'outline'} />
      <span className={`drawing-status-chip is-${paint?.kind ?? 'unavailable'}`} style={style} aria-hidden="true" />
      <span className="drawing-status-paint-text">{value}</span>
    </button>;
  }

  return <div className="drawing-status-bar">
    <div className="drawing-status-position">{cursor}
      <span className="drawing-status-units" title={settings ? `${cad('nudge')}: ${settings.nudge} ${settings.unit} · ${cad('nudgeHelp')} · Shift ×${settings.superNudge} · Ctrl/⌘ ÷${settings.microNudge}` : label('units')}>
        {settings ? `${settings.unit} · 1:${settings.scale}` : label('units')}
      </span>
    </div>
    <div className="drawing-status-context">
      <span className="drawing-status-object" data-testid="drawing-status-object" title={subject}>{subject}</span>
      <span className="drawing-status-text" role="status" title={hint}>{hint}</span>
    </div>
    {selected && <SelectionLength settings={settings} onMeasure={onMeasure}/>}
    <div className="drawing-status-paints">{paintWell('fill', selection.fill)}{paintWell('outline', selection.outline)}</div>
  </div>;
}
