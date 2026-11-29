import { Box, getIndexBetween, PageRecordType, type Editor, type TLPageId } from '@tldraw/tldraw';
import { hasCanvasDraft } from './canvas-document';
import { CAD_MAX_COORDINATE, CAD_META_KEY, DEFAULT_CAD_SETTINGS, cadMmPerPixel, readCadSettings, type CadSettings } from './cad-settings';
import { drawingTransaction } from './drawing-commands';
import { isDrawingPointerGestureActive } from './drawing-pointer-gesture';

export type DrawingPageSize = { widthMm: number; heightMm: number };
export const DRAWING_PAGE_SIZE_KEY = 'omsPageSize';
export const DRAWING_PAGE_NAME_LIMIT = 80;
export const DRAWING_PAGE_PRESETS = {
  A4: { widthMm: 210, heightMm: 297 },
  A3: { widthMm: 297, heightMm: 420 },
  A2: { widthMm: 420, heightMm: 594 },
  A1: { widthMm: 594, heightMm: 841 },
  A0: { widthMm: 841, heightMm: 1189 }
};
export const DRAWING_STOCK_PRESETS = {
  '1000 × 2000 mm': { widthMm: 1000, heightMm: 2000 },
  '1220 × 2440 mm': { widthMm: 1220, heightMm: 2440 },
  '1250 × 2500 mm': { widthMm: 1250, heightMm: 2500 },
  '1500 × 3000 mm': { widthMm: 1500, heightMm: 3000 },
};

export function validatedDrawingPageSize(value: unknown, settings?: CadSettings): DrawingPageSize | null {
  if (!value || typeof value !== 'object') return null;
  const { widthMm, heightMm } = value as DrawingPageSize;
  if (![widthMm, heightMm].every(n => Number.isFinite(n) && n >= 1 && n <= 100_000)) return null;
  if (settings && Math.max(widthMm, heightMm) / cadMmPerPixel(settings) > CAD_MAX_COORDINATE) return null;
  return { widthMm, heightMm };
}

export function readDrawingPageSize(editor: Editor) {
  return validatedDrawingPageSize(editor.getCurrentPage().meta[DRAWING_PAGE_SIZE_KEY]);
}

export function drawingPageBounds(editor: Editor): Box | null {
  const size = readDrawingPageSize(editor), settings = readCadSettings(editor);
  if (!size || !settings) return null;
  const factor = cadMmPerPixel(settings);
  const w = size.widthMm / factor, h = size.heightMm / factor;
  // Page geometry stays anchored at drawing (0, 0), independent of CAD datum.
  return w <= CAD_MAX_COORDINATE && h <= CAD_MAX_COORDINATE ? new Box(0, 0, w, h) : null;
}

function canNavigate(editor: Editor): boolean {
  return !editor.inputs.isPointing && !editor.inputs.isDragging && !editor.getEditingShapeId() &&
    !hasCanvasDraft(editor) && !isDrawingPointerGestureActive(editor);
}

export function switchDrawingPage(editor: Editor, id: TLPageId): boolean {
  if (id === editor.getCurrentPageId()) return true;
  if (!editor.getPage(id) || !canNavigate(editor)) return false;
  editor.run(() => editor.setCurrentPage(id), { history: 'ignore' });
  return editor.getCurrentPageId() === id;
}

export function fitDrawingPage(editor: Editor): boolean {
  const bounds = drawingPageBounds(editor);
  if (!bounds || !canNavigate(editor)) return false;
  editor.zoomToBounds(bounds);
  return true;
}

export function saveDrawingPage(editor: Editor, name: string, size: DrawingPageSize | null): boolean {
  if (editor.getInstanceState().isReadonly || !canNavigate(editor)) return false;
  const page = editor.getCurrentPage(), settings = readCadSettings(editor) ?? DEFAULT_CAD_SETTINGS;
  const value = size === null ? null : validatedDrawingPageSize(size, settings);
  if (!name.trim() || name.trim().length > DRAWING_PAGE_NAME_LIMIT || size !== null && !value) return false;
  const meta = { ...page.meta };
  if (value) {
    meta[CAD_META_KEY] = { ...settings };
    meta[DRAWING_PAGE_SIZE_KEY] = { ...value };
  } else delete meta[DRAWING_PAGE_SIZE_KEY];
  const updatedName = name.trim();
  if (updatedName === page.name && JSON.stringify(meta) === JSON.stringify(page.meta)) return true;
  return drawingTransaction(editor, () => editor.updatePage({ id: page.id, name: updatedName, meta }));
}

/** The page tabs and the Page setup docker share the same localized default naming. */
export function addNumberedDrawingPage(editor: Editor, prefix: string, placement?: 'before' | 'after'): boolean {
  const pages = editor.getPages(), used = new Set(pages.map(page => page.name));
  let number = pages.length + 1;
  while (used.has(`${prefix} ${number}`)) number++;
  return addDrawingPage(editor, `${prefix} ${number}`, placement);
}

export function addDrawingPage(editor: Editor, name: string, placement?: 'before' | 'after'): boolean {
  const value = name.trim();
  if (editor.getInstanceState().isReadonly || editor.getPages().length >= editor.options.maxPages ||
      !value || value.length > DRAWING_PAGE_NAME_LIMIT || !canNavigate(editor)) return false;
  const size = readDrawingPageSize(editor) ?? DRAWING_PAGE_PRESETS.A4;
  const activeSettings = readCadSettings(editor) ?? DEFAULT_CAD_SETTINGS;
  const settings = Math.max(size.widthMm, size.heightMm) / cadMmPerPixel(activeSettings) <= CAD_MAX_COORDINATE
    ? activeSettings : DEFAULT_CAD_SETTINGS;
  const meta = {
    [CAD_META_KEY]: { ...settings, originX: 0, originY: 0 },
    [DRAWING_PAGE_SIZE_KEY]: { ...size }
  };
  const id = PageRecordType.createId();
  return drawingTransaction(editor, () => {
    const pages = editor.getPages();
    const current = pages.findIndex(page => page.id === editor.getCurrentPageId());
    if (current < 0) throw new Error('page');
    const slot = placement === 'before' ? current : current + 1;
    const index = placement && getIndexBetween(pages[slot - 1]?.index, pages[slot]?.index);
    editor.createPage({ id, name: value, meta, index });
    if (!editor.getPage(id)) throw new Error('page');
    editor.setCurrentPage(id);
  });
}

/** Move only the active sheet's index. Its contents, camera and number of pages are unchanged. */
export function moveDrawingPage(editor: Editor, direction: 'earlier' | 'later'): boolean {
  if (editor.getInstanceState().isReadonly || !canNavigate(editor)) return false;
  const pages = editor.getPages(), active = editor.getCurrentPageId();
  const current = pages.findIndex(page => page.id === active);
  const destination = current + (direction === 'earlier' ? -1 : 1);
  if (current < 0 || !pages[destination]) return false;
  const remaining = pages.filter(page => page.id !== active);
  return drawingTransaction(editor, () => {
    const index = getIndexBetween(remaining[destination - 1]?.index, remaining[destination]?.index);
    editor.updatePage({ id: active, index });
    if (editor.getPages()[destination]?.id !== active) throw new Error('page order');
  });
}

export function renameDrawingPage(editor: Editor, id: TLPageId, previousName: string, name: string): boolean {
  const page = editor.getCurrentPage(), value = name.trim();
  if (page.id !== id || page.name !== previousName || editor.getInstanceState().isReadonly ||
      !canNavigate(editor) || !value || value.length > DRAWING_PAGE_NAME_LIMIT) return false;
  if (page.name === value) return true;
  return drawingTransaction(editor, () => editor.updatePage({ id, name: value }));
}
