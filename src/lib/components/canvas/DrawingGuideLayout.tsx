import React, { useEffect, useRef, useState } from 'react';
import { useEditor, useValue } from '@tldraw/tldraw';
import { canvasLengthToUnit, convertCadUnit, type CadSettings } from './cad-settings';
import { drawingPageBounds } from './drawing-pages';
import { MAX_DRAWING_GUIDES, type DrawingGuideGeometry } from './drawing-guides';
import { TRANSFORM_ANCHORS, type TransformAnchor } from './drawing-transform';
import { useTransformText } from './transform-copy';
import type { GraphPaperLayout } from './cad-graph-paper';
import { drawingGuideLayout, graphPaperFromGuides, selectionGuideFrame, type GuideLayoutFrame, type GuideLayoutLine,
  type GuideLayoutOptions, type GuideLayoutPlacement } from './drawing-guide-layout';
import { useGuideText } from './guide-copy';

const numeric = (value: string) => value.trim() ? Number(value) : NaN;
const distances = ['left', 'right', 'top', 'bottom', 'columnGap', 'rowGap', 'cellWidth', 'cellHeight'] as const;
const initial = { left: '0', right: '0', top: '0', bottom: '0', columns: '2', rows: '2', columnGap: '0', rowGap: '0', cellWidth: '', cellHeight: '' };
type Source = 'page' | 'selection';

export function DrawingGuideLayout({ settings, edges, existing, disabled, add, drawGrid }: {
  settings: CadSettings | null;
  edges: DrawingGuideGeometry[];
  existing: DrawingGuideGeometry[];
  disabled: boolean;
  drawGrid?: (frame: GuideLayoutFrame, grid: GraphPaperLayout) => boolean;
  add: (source: Source, frame: GuideLayoutFrame, guides: DrawingGuideGeometry[]) => void;
}) {
  const t = useGuideText(), transform = useTransformText(), editor = useEditor();
  const page = useValue('Layout page bounds', () => drawingPageBounds(editor), [editor]);
  const selection = selectionGuideFrame(edges);
  const [source, setSource] = useState<Source>(() => selection ? 'selection' : 'page');
  const [fixed, setFixed] = useState(false);
  const [anchor, setAnchor] = useState<TransformAnchor>('center');
  const [placement, setPlacement] = useState<GuideLayoutPlacement>('edges');
  const [linked, setLinked] = useState(true), [draft, setDraft] = useState(initial);
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<{ key: string; ok: boolean } | null>(null);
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
  const toUnit = (px: number) => settings ? canvasLengthToUnit(px, settings) : px;
  const display = (px: number) => Number(toUnit(px).toPrecision(8));
  const options: GuideLayoutOptions = {
    left: numeric(draft.left), right: numeric(linked ? draft.left : draft.right),
    top: numeric(linked ? draft.left : draft.top), bottom: numeric(linked ? draft.left : draft.bottom),
    columnGap: !fixed && numeric(draft.columns) === 1 ? 0 : numeric(draft.columnGap),
    rowGap: !fixed && numeric(draft.rows) === 1 ? 0 : numeric(draft.rowGap),
    placement,
    ...(fixed ? { mode: 'fixed' as const, cellWidth: numeric(draft.cellWidth), cellHeight: numeric(draft.cellHeight), anchor }
      : { mode: 'count' as const, columns: numeric(draft.columns), rows: numeric(draft.rows) }),
  };
  const layout = open && frame ? drawingGuideLayout(frame, options, settings, existing) : null;
  const grid = source === 'page' && drawGrid ? graphPaperFromGuides(layout) : null;
  const gridKey = JSON.stringify(grid);
  const path = (lines: GuideLayoutLine[]) => !frame ? '' : lines.map(line =>
    line.axis === 'x' ? `M${line.position - frame.x},0v${frame.h}` : `M0,${line.position - frame.y}h${frame.w}`
  ).join(' ');
  const setSize = (w: number, h: number) => setDraft(current => ({ ...current,
    cellWidth: String(Number(toUnit(w).toPrecision(15))), cellHeight: String(Number(toUnit(h).toPrecision(15))) }));
  const field = (key: keyof typeof initial, label: string) => {
    const count = key === 'columns' || key === 'rows';
    const inactive = options.mode === 'count' && (key === 'columnGap' && options.columns === 1 || key === 'rowGap' && options.rows === 1);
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
        <label><span>{t('layoutMode')}</span>
          <select data-testid="drawing-guide-layout-mode" value={fixed ? 'fixed' : 'count'} onChange={event => {
            const next = event.target.value === 'fixed';
            if (next && !draft.cellWidth && !draft.cellHeight && layout) setSize(layout.cellWidth, layout.cellHeight);
            setFixed(next);
          }}>
            <option value="count">{t('layoutCount')}</option>
            <option value="fixed">{t('layoutFixed')}</option>
          </select>
        </label>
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
          {fixed ? <>{field('cellWidth', t('layoutCellWidth'))}{field('cellHeight', t('layoutCellHeight'))}</>
            : <>{field('columns', t('layoutColumns'))}{field('rows', t('layoutRows'))}</>}
          {field('columnGap', t('layoutColumnGap'))}{field('rowGap', t('layoutRowGap'))}
        </div>
        {fixed && <>
          {source === 'page' && selection && <button type="button" data-testid="drawing-guide-layout-use-selection"
            onClick={() => setSize(selection.w, selection.h)}>{t('layoutUseSelection')}</button>}
          <label><span>{t('layoutAnchor')}</span>
            <select data-testid="drawing-guide-layout-anchor" value={anchor}
              onChange={event => setAnchor(event.target.value as TransformAnchor)}>
              {TRANSFORM_ANCHORS.map(key => <option key={key} value={key}>{transform(key)}</option>)}
            </select>
          </label>
        </>}
        <label><span>{t('layoutPlacement')}</span>
          <select data-testid="drawing-guide-layout-placement" value={placement}
            onChange={event => setPlacement(event.target.value as GuideLayoutPlacement)}>
            <option value="edges">{t('layoutEdges')}</option>
            <option value="centers">{t('layoutCenters')}</option>
            <option value="both">{t('layoutBoth')}</option>
          </select>
        </label>
        {frame && layout ? <>
          <svg width="100%" height="112" viewBox={`0 0 ${frame.w} ${frame.h}`} overflow="visible"
            aria-label={t('layoutTitle')} role="img" data-testid="drawing-guide-layout-preview">
            <rect width={frame.w} height={frame.h} fill="none" stroke="currentColor" opacity=".55" vectorEffect="non-scaling-stroke" />
            <rect x={layout.bounds.x - frame.x} y={layout.bounds.y - frame.y} width={layout.bounds.w}
              height={layout.bounds.h} fill="var(--brand)" fillOpacity=".08" />
            <path fill="none" stroke="var(--brand)" vectorEffect="non-scaling-stroke" d={path(layout.edges)} />
            <path fill="none" stroke="currentColor" strokeDasharray="4 2" vectorEffect="non-scaling-stroke" d={path(layout.centers)} />
          </svg>
          <div className="drawing-help" role="status" data-testid="drawing-guide-layout-summary">
            <strong data-testid="drawing-guide-layout-counts">{layout.columns} × {layout.rows}</strong>
            {' · '}{display(layout.bounds.w)} × {display(layout.bounds.h)} {unit}<br />
            {t('layoutCell')} · {display(layout.cellWidth)} × {display(layout.cellHeight)} {unit}<br />
            {t('layoutPitch')} · {display(layout.pitchX)} × {display(layout.pitchY)} {unit}<br />
            {t('layoutNew')} · {layout.guides.length} · {t('layoutExisting')} · {layout.skipped}
            {!layout.fits && <p className="drawing-help is-error">{t('layoutCapacity')} · {layout.available}</p>}
          </div>
        </> : <p className="drawing-help is-error" role="status">{t(!frame
          ? source === 'page' ? 'layoutPageRequired' : 'layoutSelectionRequired' : fixed ? 'layoutFixedInvalid' : 'layoutInvalid')}</p>}
        <button type="submit" disabled={!layout?.fits || !layout.guides.length} data-testid="drawing-guide-layout-add">
          {t('layoutAdd')}
        </button>
        {grid && frame && drawGrid && <>
          <button type="button" data-testid="drawing-guide-layout-draw"
            onClick={() => setResult({ key: gridKey, ok: drawGrid(frame, grid) })}>
            {t(grid.shared ? 'layoutDrawLines' : 'layoutDrawCells')}
          </button>
          {result?.key === gridKey && <p className="drawing-help" role="status">
            {t(result.ok ? 'layoutDrawn' : 'layoutDrawFailed')}
          </p>}
        </>}
      </fieldset>
    </form>}
  </details>;
}
