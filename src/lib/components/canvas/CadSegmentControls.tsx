import React, { useMemo } from 'react';
import { useEditor, useValue } from '@tldraw/tldraw';
import { useCadAdvancedText } from './cad-advanced-copy';
import { applyCadNodeFilter, cadNodeFilterCounts, cadNodeFilters, type CadNodeFilter } from './cad-node-filters';
import { cadNodeModes, cadNodeModeState } from './cad-node-mode';
import { CAD_CURVE_NODE_LIMIT } from './cad-curves';
import { breakCadCurveNodes, editSelectedCadSegments, joinSelectedCadNodes, setSelectedCadNodeMode } from './cad-editing';
import { getSelectedCadNodes, selectedCadSegments, selectedCadSegmentLength } from './cad-node-selection';
import { canJoinCadEndpoints, cadNodeBreaks } from './cad-node-topology';
import { cadMmPerPixel, canvasLengthToUnit, readCadSettings } from './cad-settings';
import { DrawingIcon } from './drawing-icons';
import { useNodeArrangeText } from './node-arrange-copy';
import type { CadBezierShape } from './shapes/CadBezierShape';

export function CadSegmentControls({ disabled, onResult }: { disabled: boolean; onResult: (ok: boolean) => void }) {
  const editor = useEditor(), t = useNodeArrangeText();
  const { label: nodeLabel } = useCadAdvancedText();
  const selection = useValue('Selected Bézier nodes', () => {
    const shape = editor.getOnlySelectedShape() as CadBezierShape | undefined;
    if (shape?.type !== 'cad-bezier') return null;
    return { id: shape.id, contours: shape.props.contours, nodes: getSelectedCadNodes(editor), bound: !!editor.getBindingsInvolvingShape(shape.id).length };
  }, [editor]);
  const settings = useValue('Segment length units', () => readCadSettings(editor), [editor]);
  const tolerance = settings ? .001 / cadMmPerPixel(settings) : .001;
  const contours = selection?.contours, selectedNodes = selection?.nodes;
  const state = useMemo(() => {
    if (!contours || !selectedNodes) return null;
    const segments = selectedCadSegments(contours, selectedNodes);
    const curves = segments.filter(s => s.curved).length;
    const lines = segments.filter(s => !s.curved && !s.coincident).length;
    const filters = cadNodeFilterCounts(contours, selectedNodes);
    return { filters, modes: cadNodeModeState(contours, selectedNodes), count: segments.length, line: curves > 0, curve: lines > 0,
      join: canJoinCadEndpoints(contours, selectedNodes), break: !!cadNodeBreaks(contours, selectedNodes),
      split: lines + curves > 0 && filters.all + lines + curves <= CAD_CURVE_NODE_LIMIT,
      measurement: selectedCadSegmentLength(contours, segments, tolerance) };
  }, [contours, selectedNodes, tolerance]);
  if (!state || !selection) return null;
  const { measurement: measured, modes } = state;
  const length = measured && (settings ? canvasLengthToUnit(measured.length, settings) : measured.length);
  const filterLabel = (filter: CadNodeFilter) => {
    if (filter === 'corner' || filter === 'smooth' || filter === 'symmetric') return nodeLabel(filter);
    if (filter === 'contour') return t('activeContour');
    return t(filter);
  };
  return <>
    <span className="drawing-property-field drawing-node-select">
      <select aria-label={t('selectNodes')} title={t('selectNodesHint')} data-testid="drawing-node-selection"
        disabled={disabled} value="" onKeyDown={event => event.stopPropagation()}
        onChange={event => {
          const applied = applyCadNodeFilter(editor, event.currentTarget.value as CadNodeFilter, selection);
          onResult(applied);
          if (applied) editor.focus();
        }}>
        <option value="" disabled>{t('selectNodes')}…</option>
        {cadNodeFilters.map(filter => (
          <option key={filter} value={filter}
            disabled={filter === 'clear' ? !selection.nodes.length : filter !== 'invert' && !state.filters[filter]}>
            {filter === 'clear' ? t('clear') : `${filterLabel(filter)} · ${state.filters[filter]}`}
          </option>
        ))}
      </select>
    </span>
    <span className="drawing-unit" title={t('segmentSelectionHint')} data-testid="drawing-selected-segments">{t('segments')} · {state.count}</span>
    {state.count > 0 && <span className="drawing-unit" data-testid="drawing-selected-segment-length"
      title={t(measured ? 'selectedSegmentLength' : 'segmentLengthUnavailable')}>
      {t('length')} {length === null ? '—' : `${measured?.approximate ? '≈ ' : ''}${length.toFixed(settings?.precision ?? 2)} ${settings?.unit ?? 'px'}`}
    </span>}
    {(['join', 'break'] as const).map(action => {
      const label = t(action === 'join' ? 'joinNodes' : 'breakNodes');
      return <button key={action} type="button" className="drawing-button" disabled={disabled || !state[action]}
        title={t(action === 'join' ? 'joinHint' : 'breakHint')} aria-label={label} data-testid={`drawing-nodes-${action}`}
        onClick={() => {
          const applied = action === 'join' ? joinSelectedCadNodes(editor) : breakCadCurveNodes(editor);
          onResult(applied);
          if (applied) editor.focus();
        }}><DrawingIcon name={action === 'join' ? 'join' : 'break-nodes'} /></button>;
    })}
    {(['split', 'line', 'curve'] as const).map(action => {
      const label = t(action === 'split' ? 'subdivide' : action === 'line' ? 'makeStraight' : 'makeCurved');
      return <button key={action} type="button" className="drawing-button" disabled={disabled || !state[action]}
        aria-label={label} title={label} data-testid={`drawing-segments-${action}`} onClick={() => {
          const applied = editSelectedCadSegments(editor, action);
          onResult(applied);
          if (applied) editor.focus();
        }}>
        {action === 'split' ? <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M2 18 11 9l11 9M12 1v6m-3-3h6"/><path d="M9 8h5v5H9z" fill="var(--bg-1,currentColor)"/>
        </svg> : <DrawingIcon name={action === 'line' ? 'line' : 'cad-bezier'} />}
      </button>;
    })}
    {cadNodeModes.map(mode => {
      const pressed = modes?.counts[mode] ? modes.counts[mode] === modes.total || 'mixed' : false;
      const needsCurve = mode === 'symmetric' && modes && !modes.mirror;
      const label = nodeLabel(mode);
      return <button key={mode} type="button" className={`drawing-button ${pressed === true ? 'is-active' : ''}`}
        data-testid={`drawing-nodes-${mode}`}
        aria-label={label} aria-pressed={pressed} title={needsCurve ? `${label} · ${nodeLabel('toCurve')}` : label}
        disabled={disabled || selection?.bound || !modes || pressed === true || !!needsCurve}
        onClick={() => {
          const applied = setSelectedCadNodeMode(editor, mode);
          onResult(applied);
          if (applied) editor.focus();
        }}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
          {mode === 'corner' ? <path d="M3 16 12 6l9 10M10 4h4v4h-4z" /> : <>
            <path d={mode === 'smooth' ? 'M6 13 21 8' : 'M3 14 21 8'}/>
            <circle cx={mode === 'smooth' ? 6 : 3} cy={mode === 'smooth' ? 13 : 14} r="1.6"/>
            <circle cx="21" cy="8" r="1.6"/>
            {mode === 'smooth' ? <rect x="10" y="9" width="4" height="4" fill="currentColor"/> :
              <circle cx="12" cy="11" r="2" fill="currentColor"/>}
          </>}
          {pressed === 'mixed' && <path d="M8 21h8" strokeWidth="2.5"/>}
        </svg>
      </button>;
    })}
  </>;
}
