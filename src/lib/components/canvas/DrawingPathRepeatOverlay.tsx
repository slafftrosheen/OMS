import React from 'react';
import { atom, useEditor, useValue, type Editor } from '@tldraw/tldraw';
import type { DrawingPathRepeatPlan } from './drawing-path-repeat';

const createPreview = () => atom<DrawingPathRepeatPlan | null>('drawing path repeat preview', null);
const previews = new WeakMap<Editor, ReturnType<typeof createPreview>>();

export function drawingPathRepeatPreview(editor: Editor) {
  let preview = previews.get(editor);
  if (!preview) {
    preview = createPreview();
    previews.set(editor, preview);
  }
  return preview;
}

export function DrawingPathRepeatOverlay() {
  const editor = useEditor();
  const plan = useValue('path repeat overlay', () => drawingPathRepeatPreview(editor).get(), [editor]);
  const zoom = useValue('path repeat zoom', () => plan ? editor.getZoomLevel() : 1, [editor, plan]);
  if (!plan) return null;
  const showDirection = plan.options.alternate || plan.options.rotationDegrees || plan.options.followTangent;
  return <svg width={1} height={1} className="drawing-repeat-overlay" data-testid="drawing-path-repeat-overlay" aria-hidden="true">
    <path className="drawing-repeat-overlay-margin" d={plan.guidePath} vectorEffect="non-scaling-stroke" />
    {plan.outlines.map((outline, index) => <polygon key={index} className="drawing-repeat-overlay-copy"
      points={outline.map(point => `${point.x},${point.y}`).join(' ')} vectorEffect="non-scaling-stroke" />)}
    {showDirection && plan.positions.map(({ center, angle }, index) =>
      <path key={index} d="M0 0 H10 M7 -3 L10 0 L7 3" fill="none" stroke="var(--brand)" strokeWidth={1.5}
        transform={`translate(${center.x} ${center.y}) rotate(${angle * 180 / Math.PI}) scale(${1 / zoom})`} />)}
  </svg>;
}
