import React from 'react';
import { useEditor, useValue } from '@tldraw/tldraw';
import { graphPaperSession } from './CadGraphPaperTool';
import {
  graphPaperDraft, graphPaperOptions, graphPaperPaths, GRAPH_AXIS_LIMIT, type GraphPaperDraft
} from './cad-graph-paper';
import { canvasLengthToUnit, type CadSettings } from './cad-settings';
import { useDrawingCommandText } from './drawing-command-copy';

export function GraphPaperControls({ settings }: { settings: CadSettings | null }) {
  const editor = useEditor(), state = graphPaperSession(editor);
  const { paper: t } = useDrawingCommandText();
  const values = useValue('Graph paper values', () => state.draft.get(), [editor]);
  const draft = graphPaperDraft(settings, values), options = graphPaperOptions(draft, settings);
  const preview = useValue('Graph paper dimensions', () => state.preview.get(), [editor]);
  const issue = useValue('Graph paper error', () => state.issue.get(), [editor]);
  const problem = !options ? 'invalid' : issue;
  const change = (patch: Partial<GraphPaperDraft>) => {
    state.preview.set(null);
    state.issue.set(null);
    state.draft.set({ ...draft, ...patch });
  };
  const measure = (value: number) => Number((settings ? canvasLengthToUnit(value, settings) : value)
    .toFixed(settings?.precision ?? 2));
  function field(key: 'columns' | 'rows' | 'width' | 'height' | 'gapX' | 'gapY') {
    const count = key === 'columns' || key === 'rows';
    const title = count ? t[key] : t[key] + ' (' + draft.unit + ')';
    const disabled = (key === 'gapX' && Number(draft.columns) === 1) || (key === 'gapY' && Number(draft.rows) === 1);
    return <label className="drawing-property-field" style={{ width: count ? 88 : 115 }}>
      <span>{t[key]}</span>
      <input type="number" aria-label={title} title={title} data-testid={'graph-paper-' + key}
        min={count ? 1 : 0} step={count ? 1 : 'any'} max={count ? GRAPH_AXIS_LIMIT : undefined}
        disabled={disabled} value={draft[key]} onChange={event => change({ [key]: event.currentTarget.value })}/>
    </label>;
  }
  return <div className="drawing-property-actions" data-testid="graph-paper-controls"
    onKeyDown={event => {
      if (event.key === 'Enter' && event.target instanceof HTMLInputElement && options) {
        event.preventDefault(); editor.focus();
      }
    }}>
    {field('columns')}{field('rows')}
    <label className="drawing-property-field" style={{ width: 156 }}><span>{t.output}</span>
      <select aria-label={t.output} value={draft.shared ? 'lines' : 'cells'} data-testid="graph-paper-output"
        onChange={event => change({ shared: event.currentTarget.value === 'lines' })}>
        <option value="cells">{t.cells}</option><option value="lines">{t.lines}</option>
      </select>
    </label>
    {!draft.shared && <>{field('gapX')}{field('gapY')}</>}
    <label className="drawing-eyedropper-field"><input type="checkbox" checked={draft.fixed}
      data-testid="graph-paper-fixed" onChange={event => change({ fixed: event.currentTarget.checked })}/>{t.fixed}</label>
    {draft.fixed && <>{field('width')}{field('height')}</>}
    <span className="drawing-unit" data-testid="graph-paper-size">
      {problem ? <span role="alert">{t[problem]}</span> : preview ?
        <>{measure(preview.w)} × {measure(preview.h)} {draft.unit} · {t.cell} {measure(preview.cell.w)} × {measure(preview.cell.h)} {draft.unit}</>
        : draft.unit}
    </span>
  </div>;
}

export function GraphPaperOverlay() {
  const editor = useEditor();
  const preview = useValue('Graph paper overlay', () => {
    if (editor.getCurrentToolId() !== 'cad-graph-paper' || editor.getInstanceState().isReadonly) return null;
    return graphPaperSession(editor).preview.get();
  }, [editor]);
  if (!preview) return null;
  const d = graphPaperPaths(preview).map(({ closed, points }) =>
    'M' + points.map(p => p.x + ' ' + p.y).join('L') + (closed ? 'Z' : '')).join('');
  return <svg width={1} height={1} className="drawing-repeat-overlay" data-testid="graph-paper-overlay" aria-hidden="true">
    <path d={d} transform={'translate(' + preview.x + ' ' + preview.y + ')'}
      stroke="var(--color-selected, #4169e1)" strokeWidth={1.5} fill="none" vectorEffect="non-scaling-stroke" />
  </svg>;
}
