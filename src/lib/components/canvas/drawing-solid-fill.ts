import { drawingSaveBudget } from './drawing-budget';
import type { Editor, TLShape, TLShapeId } from '@tldraw/tldraw';
import { CAD_APPEARANCE_TYPES } from './cad-shape-appearance';
import { paintMetadata } from './cad-vector';
import { assertCadEditable } from './cad-plans';
import { drawingTransaction } from './drawing-commands';
import { canWriteCadSnapSettings } from './cad-snap-settings';
import { readOutlineSelection, readVectorPaintSource } from './drawing-outline';

export type DrawingPaintSource = ReturnType<typeof readVectorPaintSource>;

/** Properties can show individual artwork in a frame and CAD-only groups. */
export function readPropertyPaintSelection(editor: Editor): DrawingPaintSource[] | null {
  const single = editor.getOnlySelectedShape();
  try {
    if (single && single.type !== 'group') return CAD_APPEARANCE_TYPES.has(single.type) ? [readVectorPaintSource(single)] : null;
    return readOutlineSelection(editor);
  } catch { return null; }
}

export function drawingSolidFillSource(editor: Editor) {
  const shape = editor.getOnlySelectedShape();
  if (!shape || !CAD_APPEARANCE_TYPES.has(shape.type)) return null;
  try {
    const source = readVectorPaintSource(shape);
    return source.closed ? { ...source, signature: JSON.stringify(shape) } : null;
  } catch { return null; }
}

/** Replace only the fill ink and its material/gradient. Validate the complete
 * batch before opening history and roll it back if the editor refuses a member. */
function applySolidFill(editor: Editor, sources: DrawingPaintSource[], fill: string): boolean {
  if (!/^(none|#[0-9a-f]{6})$/i.test(fill) || !sources.length || sources.some(source => !source.closed)) return false;
  try {
    assertCadEditable(editor, sources.map(({shape}) => shape.id));
    const updates = sources.map(({shape,paint}) => {
      const next = { ...paint, fill };
      delete next.fillInk;
      delete next.gradient;
      delete next.raster;
      return { shape, meta: { ...shape.meta, omsMaterialTexture: null, omsVectorPaint: paintMetadata(next) } };
    });
    return writeDrawingPaintBatch(editor, updates);
  } catch { return false; }
}

/** Validate capacity and atomically commit the selected immutable records. */
export function writeDrawingPaintBatch(editor: Editor, updates: { shape: TLShape; meta: TLShape['meta'] }[]): boolean {
  const oldSize = updates.reduce((n, {shape}) => n + JSON.stringify(shape.meta).length, 0);
  const current = editor.store ? JSON.stringify(editor.store.getStoreSnapshot()).length : oldSize;
  const nextSize = current - oldSize + updates.reduce((n, {meta}) => n + JSON.stringify(meta).length, 0);
  if (nextSize > drawingSaveBudget(editor) && nextSize >= current) return false;
  return drawingTransaction(editor, () => {
    for (const {shape,meta} of updates) editor.updateShape({ id: shape.id, type: shape.type, meta });
    for (const {shape,meta} of updates) {
      if (JSON.stringify(editor.getShape(shape.id)) !== JSON.stringify({...shape, meta})) throw new Error('fill-failed');
    }
  });
}

/** The full fill editor exposes a staged plan for one source. */
export function applyDrawingSolidFill(editor: Editor, id: TLShapeId, signature: string, fill: string): boolean {
  const source = drawingSolidFillSource(editor);
  return !!source && source.shape.id === id && source.signature === signature && applySolidFill(editor, [source], fill);
}

/** A property control edits the immutable records it last displayed. */
export function applyDrawingSelectionFill(editor: Editor, expected: readonly TLShape[], fill: string): boolean {
  if (!canWriteCadSnapSettings(editor)) return false;
  const sources = readPropertyPaintSelection(editor);
  return !!sources && sources.length === expected.length && sources.every(({shape}, i) => shape === expected[i]) &&
    applySolidFill(editor, sources, fill);
}
