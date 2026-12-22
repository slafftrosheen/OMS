import React, { useEffect, useRef, useState } from 'react';
import { useEditor, useValue } from '@tldraw/tldraw';
import { canvasLengthToUnit, convertCadUnit, type CadSettings } from './cad-settings';
import { drawingPageBounds } from './drawing-pages';
import { MAX_DRAWING_GUIDES, type DrawingGuideGeometry } from './drawing-guides';
import { drawingGuideLayout, selectionGuideFrame, type GuideLayoutFrame, type GuideLayoutOptions } from './drawing-guide-layout';
import { useGuideText } from './guide-copy';

const numeric = (value: string) => value.trim() ? Number(value) : NaN;
const distances = ['left', 'right', 'top', 'bottom', 'columnGap', 'rowGap'] as const;
const initial = { left: '0', right: '0', top: '0', bottom: '0', columns: '2', rows: '2', columnGap: '0', rowGap: '0' };
type Source = 'page' | 'selection';

export function DrawingGuideLayout({ settings, edges, existing, disabled, add }: {
  settings: CadSettings | null;
  edges: DrawingGuideGeometry[];
  existing: DrawingGuideGeometry[];
  disabled: boolean;
  add: (source: Source, frame: GuideLayoutFrame, guides: DrawingGuideGeometry[]) => void;
}) {
  const t = useGuideText(), editor = useEditor();
  const page = useValue('Layout page bounds', () => drawingPageBounds(editor), [editor]);
  const selection = selectionGuideFrame(edges);
  const [source, setSource] = useState<Source>(() => selection ? 'selection' : 'page');
  const [linked, setLinked] = useState(true), [draft, setDraft] = useState(initial);
  const [open, setOpen] = useState(false);
  const previous = useRef(settings?.unit);
  useEffect(() => {
    const from = previous.current, to = settings?.unit;
    previous.current = to;
    if (from && to && from !== to) setDraft(current => {
      const converted = { ...current };
      for (const key of distances) if (current[key].trim()) converted[key] = String(convertCadUnit(Number(current[key]), from, to));
      return converted;
    });
  }, [settings?.unit]);
  const frame = source === 'page' ? page : selection;
  const unit = settings?.unit ?? 'px';
  const display = (px: number) => Number((settings ? canvasLengthToUnit(px, settings) : px).toPrecision(8));
  const options: GuideLayoutOptions = {
    left: numeric(draft.left), right: numeric(linked ? draft.left : draft.right),
    top: numeric(linked ? draft.left : draft.top), bottom: numeric(linked ? draft.left : draft.bottom),
    columns: numeric(draft.columns), rows: numeric(draft.rows),
    columnGap: numeric(draft.columns) === 1 ? 0 : numeric(draft.columnGap),
    rowGap: numeric(draft.rows) === 1 ? 0 : numeric(draft.rowGap),
  };
  const layout = open && frame ? drawingGuideLayout(frame, options, settings, existing) : null;
  const field = (key: keyof GuideLayoutOptions, label: string) => {
    const count = key === 'columns' || key === 'rows';
    const inactive = key === 'columnGap' && options.columns === 1 || key === 'rowGap' && options.rows === 1;
    return <label><span>{label}{!count && ` (${unit})`}</span>
      <input type="number" step={count ? 1 : 'any'} min={count ? 1 : 0} max={count ? MAX_DRAWING_GUIDES : undefined}
        required disabled={inactive} value={draft[key]} data-testid={`drawing-guide-layout-${key}`}
        onChange={event => setDraft({ ...draft, [key]: event.target.value })} />
    </label>;
  };
  return <details className="drawing-guide-construction" data-testid="drawing-guide-layout"
    onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t('layoutTitle')}</summary>
    {open && <form onSubmit={event => {
      event.preventDefault();
      if (!disabled && frame && layout?.fits && layout.guides.length) add(source, frame, layout.guides);
    }}>
      <fieldset className="drawing-workbench-fields" disabled={disabled}>
        <label><span>{t('layoutSource')}</span><select data-testid="drawing-guide-layout-source" value={source}
          onChange={event => setSource(event.target.value as Source)}>
          <option value="page">{t('layoutPage')}</option>
          <option value="selection">{t('layoutSelection')}</option>
        </select></label>
        <label className="drawing-cad-check"><input type="checkbox" checked={linked} data-testid="drawing-guide-layout-linked"
          onChange={event => {
            if (!event.target.checked) setDraft({ ...draft, right: draft.left, top: draft.left, bottom: draft.left });
            setLinked(event.target.checked);
          }} /><span>{t('layoutLinked')}</span></label>
        {linked ? field('left', t('layoutMargin')) : <div className="drawing-guide-actions">
          {field('left', t('layoutLeft'))}{field('right', t('layoutRight'))}
          {field('top', t('layoutTop'))}{field('bottom', t('layoutBottom'))}
        </div>}
        <div className="drawing-guide-actions">
          {field('columns', t('layoutColumns'))}{field('rows', t('layoutRows'))}
          {field('columnGap', t('layoutColumnGap'))}{field('rowGap', t('layoutRowGap'))}
        </div>
        {frame && layout ? <>
          <svg width="100%" height="112" viewBox={`0 0 ${frame.w} ${frame.h}`} overflow="visible"
            aria-label={t('layoutTitle')} role="img" data-testid="drawing-guide-layout-preview">
            <rect width={frame.w} height={frame.h} fill="none" stroke="currentColor" opacity=".55" vectorEffect="non-scaling-stroke" />
            <path fill="none" stroke="var(--brand)" vectorEffect="non-scaling-stroke" d={layout.lines.map(line =>
              line.axis === 'x' ? `M${line.position - frame.x},0v${frame.h}` : `M0,${line.position - frame.y}h${frame.w}`
            ).join(' ')} />
          </svg>
          <div className="drawing-help" role="status" data-testid="drawing-guide-layout-summary">
            {t('layoutCell')} · {display(layout.cellWidth)} × {display(layout.cellHeight)} {unit}<br />
            {t('layoutNew')} · {layout.guides.length} · {t('layoutExisting')} · {layout.skipped}
            {!layout.fits && <p className="drawing-help is-error">{t('layoutCapacity')} · {layout.available}</p>}
          </div>
        </> : <p className="drawing-help is-error" role="status">{t(!frame
          ? source === 'page' ? 'layoutPageRequired' : 'layoutSelectionRequired' : 'layoutInvalid')}</p>}
        <button type="submit" disabled={!layout?.fits || !layout.guides.length} data-testid="drawing-guide-layout-add">
          {t('layoutAdd')}
        </button>
      </fieldset>
    </form>}
  </details>;
}
