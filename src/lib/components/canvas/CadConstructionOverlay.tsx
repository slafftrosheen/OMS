import { segmentTrimHover } from './CadSegmentTrimTool';
import React from 'react';
import { useEditor, useValue } from '@tldraw/tldraw';
import { cadConstruction } from './cad-construction';

/** Page-space guides live outside the document: never saved or exported. */
export function CadConstructionOverlay() {
  const editor = useEditor();
  const state = useValue('CAD construction guides', () => ({ draft: cadConstruction(editor).get(), zoom: editor.getZoomLevel() }), [editor]);
  if (!state.draft) return null;
  const { points, pointer, valid } = state.draft, scale = 1 / state.zoom;
  const guides = state.draft.kind === 'angle' && points.length === 2
    ? [points[1], points[0], ...(pointer ? [pointer] : [])]
    : pointer ? [...points, pointer] : points;
  return <svg data-testid={state.draft.kind === 'knife' ? 'drawing-knife-blade' : undefined} aria-hidden="true" width={1} height={1} style={{ position: 'absolute', overflow: 'visible', pointerEvents: 'none', zIndex: 1000001 }}>
    <polyline points={guides.map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke="var(--color-selected, #4169e1)" strokeWidth={scale} strokeDasharray={`${4 * scale} ${4 * scale}`} />
    {state.draft.kind === 'bspline'
      ? <path data-testid="cad-bspline-controls" d={points.map(p => `M${p.x} ${p.y}h0`).join(' ')}
          fill="none" stroke="var(--color-selected, #4169e1)" strokeLinecap="round" strokeWidth={5 * scale}/>
      : points.map((p, i) => <g key={i}><circle cx={p.x} cy={p.y} r={4 * scale} fill="var(--rf-cv-sheet, white)" stroke="var(--color-selected, #4169e1)" strokeWidth={1.5 * scale}/><text x={p.x + 8 * scale} y={p.y - 8 * scale} fontSize={12 * scale} fill="var(--color-selected, #4169e1)" className="rf-cv-label">{i + 1}</text></g>)}
    {pointer && points.length === 2 && !valid && <path d={`M${pointer.x - 5 * scale},${pointer.y - 5 * scale}l${10 * scale},${10 * scale}m0,${-10 * scale}l${-10 * scale},${10 * scale}`} stroke="var(--rf-cv-snap, #dc2626)" strokeWidth={2 * scale} />}
  </svg>;
}

/** The highlighted interval is editor UI and is never part of the drawing. */
export function CadSegmentTrimOverlay() {
  const editor = useEditor();
  const review = useValue('Virtual segment highlight', () => {
    if (editor.getCurrentToolId() !== 'cad-segment-trim' || editor.getInstanceState().isReadonly) return null;
    const review = segmentTrimHover(editor).get().review;
    return review?.scene === editor.getCurrentPageShapesSorted() ? review : null;
  }, [editor]);
  if (!review) return null;
  return <svg aria-hidden="true" width={1} height={1}
    style={{ position: 'absolute', overflow: 'visible', pointerEvents: 'none', zIndex: 1000001 }}>
    <path data-testid="drawing-segment-trim-preview" d={review.removed} transform={review.transform}
      fill="none" stroke="var(--rf-cv-crossing, #23855c)" strokeWidth={4} strokeDasharray="6 3"
      strokeLinecap="round" vectorEffect="non-scaling-stroke" />
  </svg>;
}
