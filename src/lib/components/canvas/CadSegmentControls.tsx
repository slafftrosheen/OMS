import React from 'react';
import { useEditor, useValue } from '@tldraw/tldraw';
import { CAD_CURVE_NODE_LIMIT } from './cad-curves';
import { editSelectedCadSegments } from './cad-editing';
import { getSelectedCadNodes, selectedCadSegments } from './cad-node-selection';
import { DrawingIcon } from './drawing-icons';
import { useNodeArrangeText } from './node-arrange-copy';
import type { CadBezierShape } from './shapes/CadBezierShape';

export function CadSegmentControls({ disabled, onResult }: { disabled: boolean; onResult: (ok: boolean) => void }) {
  const editor = useEditor(), t = useNodeArrangeText();
  const state = useValue('Selected Bézier segments', () => {
    const shape = editor.getOnlySelectedShape() as CadBezierShape | undefined;
    if (shape?.type !== 'cad-bezier') return null;
    const segments = selectedCadSegments(shape.props.contours, getSelectedCadNodes(editor));
    const curves = segments.filter(s => s.curved).length;
    const lines = segments.filter(s => !s.curved && !s.coincident).length;
    const nodes = shape.props.contours.reduce((sum, contour) => sum + contour.nodes.length, 0);
    return { count: segments.length, line: curves > 0, curve: lines > 0,
      split: lines + curves > 0 && nodes + lines + curves <= CAD_CURVE_NODE_LIMIT };
  }, [editor]);
  if (!state) return null;
  return <>
    <span className="drawing-unit" title={t('segmentSelectionHint')} data-testid="drawing-selected-segments">{t('segments')} · {state.count}</span>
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
  </>;
}
