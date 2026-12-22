import React from 'react';
import { atom, useEditor, useValue, type Editor } from '@tldraw/tldraw';
import type { RepeatGridPlan } from './drawing-operations';

function createPreview() {
  return atom<RepeatGridPlan | null>('drawing repeat preview', null);
}

const previews = new WeakMap<Editor, ReturnType<typeof createPreview>>();

export function drawingRepeatPreview(editor: Editor) {
  let preview = previews.get(editor);
  if (!preview) {
    preview = createPreview();
    previews.set(editor, preview);
  }
  return preview;
}

/** The same orientation cue is used in the docker and the camera overlay.
 * Its aspect ratio is independent of the cell's width-to-height ratio. */
export function RepeatTurnMarker({x,y,w,h}:{x:number;y:number;w:number;h:number}) {
  const size = Math.min(w || h, h || w) * .28;
  return <path d={`M ${x+w/2-size} ${y+h/2-size/2} l ${size} ${size} l ${size} ${-size}`}
    fill="none" stroke="var(--color-selected, #4169e1)" strokeWidth={2} vectorEffect="non-scaling-stroke" />;
}

/** The tldraw camera already transforms this layer from drawing to screen coordinates. */
export function DrawingRepeatOverlay() {
  const editor = useEditor();
  const plan = useValue('repeat grid overlay', () => drawingRepeatPreview(editor).get(), [editor]);
  if (!plan) return null;

  const { x, y, w, h } = plan.bounds;
  const sheet = plan.sheet;
  return <svg width={1} height={1} className="drawing-repeat-overlay" data-testid="drawing-repeat-overlay" aria-hidden="true">
    {sheet && sheet.margin > 0 && <rect className="drawing-repeat-overlay-margin"
      x={sheet.bounds.x + sheet.margin} y={sheet.bounds.y + sheet.margin}
      width={sheet.bounds.w - 2 * sheet.margin} height={sheet.bounds.h - 2 * sheet.margin} vectorEffect="non-scaling-stroke" />}
    {sheet?.move && <rect x={x} y={y} width={w} height={h} fill="none" stroke="var(--color-selected, #4169e1)"
      strokeWidth={2} vectorEffect="non-scaling-stroke" data-testid="drawing-repeat-first-cell"/>}
    {plan.offsets.map((offset, index) => <path key={index} className="drawing-repeat-overlay-copy" data-turned={offset.turned}
      d={`M ${x + offset.x} ${y + offset.y} h ${w} v ${h} h ${-w} Z`} vectorEffect="non-scaling-stroke" />)}
    {plan.offsets.filter(p=>p.turned).map((p,i)=><RepeatTurnMarker key={i} x={x+p.x} y={y+p.y} w={w} h={h}/>)}
  </svg>;
}
