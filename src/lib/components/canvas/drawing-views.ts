import { drawingSaveBudget } from './drawing-budget';
import type { Editor, TLPageId } from '@tldraw/tldraw';
import { canMoveDrawingView, currentDrawingPose, showDrawingPose, type DrawingCameraPose } from './drawing-camera';
import { drawingTransaction } from './drawing-commands';
import { drawingPageBounds } from './drawing-pages';

export const VIEW_LIMIT = 32;
export const VIEW_NAME_LIMIT = 64;
const META_KEY = 'omsDrawingViews';
type NamedView = DrawingCameraPose & { name: string };
export type DrawingViews = { page: TLPageId; views: NamedView[] };
type ViewChange =
  | { kind: 'add'; name: string }
  | { kind: 'rename'; index: number; name: string }
  | { kind: 'update' | 'delete'; index: number };

const nameKey = (name: string) => name.normalize('NFC').toLowerCase();
export function validViewName(views: NamedView[], name: string, except = -1) {
  const clean = name.trim();
  return clean.length > 0 && clean.length <= VIEW_NAME_LIMIT && !/[\u0000-\u001f\u007f]/.test(clean) &&
    !views.some((view, index) => index !== except && nameKey(view.name) === nameKey(clean));
}

function validPose(view: DrawingCameraPose) {
  // A zoomed-out viewport can have its centre well beyond the artwork limits.
  return [view.x, view.y].every(n => Number.isFinite(n) && Math.abs(n) <= 1e9) &&
    Number.isFinite(view.zoom) && view.zoom > 0 && view.zoom <= 1e4;
}

/** Never silently replace malformed or newer data when opening an old file. */
export function readDrawingViews(editor: Editor): DrawingViews | null {
  const page = editor.getCurrentPage(), raw = page.meta[META_KEY];
  if (raw === undefined) return { page: page.id, views: [] };
  if (!Array.isArray(raw) || raw.length > VIEW_LIMIT) return null;
  const views: NamedView[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).length !== 4) return null;
    const view = item as NamedView;
    if (typeof view.name !== 'string' || view.name !== view.name.trim() ||
        !validViewName(views, view.name) || !validPose(view)) return null;
    views.push(view);
  }
  return { page: page.id, views };
}

function unchanged(editor: Editor, snapshot: DrawingViews) {
  const current = readDrawingViews(editor);
  return current?.page === snapshot.page && JSON.stringify(current.views) === JSON.stringify(snapshot.views);
}

export function changeDrawingViews(editor: Editor, snapshot: DrawingViews, change: ViewChange): boolean {
  if (editor.getInstanceState().isReadonly || !canMoveDrawingView(editor) || !unchanged(editor, snapshot)) return false;
  const views = [...snapshot.views];
  if (change.kind !== 'add' && (!Number.isInteger(change.index) || !views[change.index])) return false;
  if (change.kind === 'delete') views.splice(change.index, 1);
  else if (change.kind === 'rename') {
    if (!validViewName(views, change.name, change.index)) return false;
    views[change.index] = { ...views[change.index], name: change.name.trim() };
  } else {
    const pose = currentDrawingPose(editor);
    if (!validPose(pose)) return false;
    if (change.kind === 'add') {
      if (views.length >= VIEW_LIMIT || !validViewName(views, change.name)) return false;
      views.push({ name: change.name.trim(), ...pose });
    } else views[change.index] = { ...views[change.index], ...pose };
  }
  if (JSON.stringify(views) === JSON.stringify(snapshot.views)) return true;
  const page = editor.getCurrentPage(), meta = { ...page.meta };
  if (views.length) meta[META_KEY] = views;
  else delete meta[META_KEY];
  return drawingTransaction(editor, () => {
    editor.updatePage({ id: page.id, meta });
    if (!unchanged(editor, { page: page.id, views })) throw new Error('View change refused');
    if (change.kind !== 'delete' && JSON.stringify(editor.store.getStoreSnapshot()).length > drawingSaveBudget(editor))
      throw new Error('Drawing payload limit');
  });
}

export function recallDrawingView(editor: Editor, snapshot: DrawingViews, index: number) {
  const view = snapshot.views[index];
  return Number.isInteger(index) && !!view && unchanged(editor, snapshot) && showDrawingPose(editor, view);
}

export function fitDrawingPageAxis(editor: Editor, axis: 'width' | 'height') {
  const page = drawingPageBounds(editor);
  if (!page) return false;
  const viewport = editor.getViewportScreenBounds();
  // Leave 16 screen pixels on each edge. The other axis may extend off screen.
  const zoom = axis === 'width' ? (viewport.w - 32) / page.w : (viewport.h - 32) / page.h;
  return showDrawingPose(editor, { x: page.center.x, y: page.center.y, zoom });
}
