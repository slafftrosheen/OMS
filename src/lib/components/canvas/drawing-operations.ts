import { drawingSaveBudget } from './drawing-budget';
import { Box, type Editor, type TLShape, type TLShapeId } from '@tldraw/tldraw';
import { drawingTransaction } from './drawing-commands';
import { getCadSelectionPageBounds, getCadShapePageBounds } from './cad-bounds';
import { curveBounds, mapContours } from './cad-curves';
import { TRANSFORM_ANCHORS, transformAnchorPoint, type TransformAnchor } from './drawing-transform';
import { drawingPageBounds } from './drawing-pages';
import { CAD_APPEARANCE_TYPES, cadAppearanceGeometry, cadPaintHasFill, cadPaintHasStroke, cadShapePaint } from './cad-shape-appearance';

const NAME_KEY = 'omsObjectName';
const ORDER_FORMS = new Set(['order-details', 'order-address', 'profile-7st']);
const ARTWORK_TYPES = new Set(['geo', 'draw', 'highlight', 'line', 'arrow', 'text', 'note', 'image', 'cad-bezier', 'cad-path', 'cad-ellipse', 'cad-arc', 'cad-dimension']);
export const MAX_REPEAT_SHAPES = 500;
export const MAX_REPEAT_AXIS = 20;
export const MAX_EXPORT_PIXELS = 32_000_000;
export const MAX_EXPORT_SIDE = 8192;

/** Read only the PNG header: browsers may clamp raster output below the requested size. */
export async function drawingPngSize(blob: Blob): Promise<{ width: number; height: number }> {
  const bytes = new Uint8Array(await blob.slice(0, 24).arrayBuffer());
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length !== 24 || signature.some((value, index) => bytes[index] !== value)) throw new Error('Invalid PNG');
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (header.getUint32(8) !== 13 || header.getUint32(12) !== 0x49484452) throw new Error('Invalid PNG header');
  const width = header.getUint32(16), height = header.getUint32(20);
  if (!width || !height) throw new Error('Empty PNG');
  return { width, height };
}

export function drawingObjectName(shape: TLShape): string {
  const alias = shape.meta?.[NAME_KEY];
  const props = shape.props as Record<string, unknown>;
  return (typeof alias === 'string' && alias.trim() ? alias : String(props.title || props.name || props.text || (shape.type === 'geo' ? props.geo : shape.type))).slice(0, 90);
}
export function drawingObjectAlias(shape: TLShape): string {
  return typeof shape.meta?.[NAME_KEY] === 'string' ? String(shape.meta[NAME_KEY]) : '';
}
export function renameDrawingObject(editor: Editor, id: TLShapeId, name: string): boolean {
  const shape = editor.getShape(id);
  if (!shape || editor.getInstanceState().isReadonly || name.length > 80 ||
      [...editor.getShapeAndDescendantIds([id])].some(child => editor.isShapeOrAncestorLocked(child))) return false;
  const value = name.trim();
  if (value === drawingObjectAlias(shape)) return true;
  const meta = { ...shape.meta };
  if (value) meta[NAME_KEY] = value; else delete meta[NAME_KEY];
  // Never rename props.title/text/name: those belong to order data or artwork.
  return drawingTransaction(editor, () => { editor.updateShapes([{ id, type: shape.type, meta }]); });
}

export function numberedObjectName(prefix: string, start: string, index: number): string | null {
  const base = prefix.trim();
  if (!base || !/^\d{1,8}$/.test(start)) return null;
  const name = `${base} ${String(Number(start) + index).padStart(start.length, '0')}`;
  return name.length <= 80 ? name : null;
}

/** Number a selection in displayed stacking order, in a single undo step. */
export function numberDrawingObjects(editor: Editor, ids: readonly TLShapeId[], prefix: string, start: string): boolean {
  if (editor.getInstanceState().isReadonly || ids.length < 2) return false;
  const selected = new Set(editor.getSelectedShapeIds());
  const current = editor.getCurrentPageShapesSorted().filter(shape => selected.has(shape.id)).reverse();
  if (current.length !== ids.length || current.some((shape, index) => shape.id !== ids[index])) return false;
  for (const id of editor.getShapeAndDescendantIds([...ids])) if (editor.isShapeOrAncestorLocked(id)) return false;
  const updates = [];
  for (const [index, shape] of current.entries()) {
    const name = numberedObjectName(prefix, start, index);
    if (!name) return false;
    if (name !== drawingObjectAlias(shape)) updates.push({ id: shape.id, type: shape.type, meta: { ...shape.meta, [NAME_KEY]: name } });
  }
  return !updates.length || drawingTransaction(editor, () => editor.updateShapes(updates));
}

interface RepeatSpacing {
  gapX: number;
  gapY: number;
  stagger?: 'none' | 'rows' | 'columns';
  staggerPercent?: number;
  /** Positive length in page units, along the signed pitch. Overrides the default 50%. */
  staggerDistance?: number;
  turn?: 'none' | 'rows' | 'columns' | 'checker';
  directionX?: 1 | -1;
  directionY?: 1 | -1;
}
export interface RepeatGridOptions extends RepeatSpacing {
  mode?: 'manual';
  rows: number;
  columns: number;
  spacing?: 'gap' | 'offset';
}
export interface RepeatSheetOptions extends RepeatSpacing {
  mode: 'sheet';
  /** Explicit anchors move the original into the first cell on apply. */
  anchor?: 'original' | TransformAnchor;
  margin: number;
  spacing?: 'gap';
}
export type RepeatOptions = RepeatGridOptions | RepeatSheetOptions;
export type DrawingOperationError = 'selectionRequired' | 'selectionChanged' | 'repeatProtected' | 'repeatLimit' | 'invalidOptions' | 'exportEmpty' | 'exportTooLarge' | 'pageNeedsSize' | 'changedFailed';
export type RepeatError = DrawingOperationError | 'repeatShiftRange' | 'repeatTurnUnavailable' | 'repeatOutsideSheet' | 'repeatNoRoom';
type Result<T, E = DrawingOperationError> = { ok: true; value: T } | { ok: false; error: E };
type RepeatBounds = { x: number; y: number; w: number; h: number };
type RepeatSheet = { bounds: RepeatBounds; move?: { x: number; y: number }; margin: number; limit: 'axis' | 'capacity' | null };
type RepeatOffset = { x: number; y: number; turned?: true };
export interface RepeatGridPlan {
  revision: string;
  selected: TLShapeId[];
  roots: TLShapeId[];
  options: RepeatOptions;
  bounds: RepeatBounds;
  rows: number;
  columns: number;
  sheet?: RepeatSheet;
  offsets: RepeatOffset[];
  generated: number;
}

/** Preview and apply use a document revision, so geometry and selection
 * cannot silently change between review and mutation. Camera movement is harmless. */
export function repeatDrawingRevision(editor: Editor, sheet = false): string {
  return JSON.stringify([editor.getCurrentPageId(), editor.getCurrentPageShapesSorted(), editor.getSelectedShapeIds(),
    sheet ? drawingPageBounds(editor) : null]);
}

function fitSheetRepeat(editor: Editor, artwork: RepeatBounds, options: RepeatSheetOptions):
  Result<{ rows: number; columns: number; sheet: RepeatSheet }, RepeatError> {
  const page = drawingPageBounds(editor);
  if (!page) return { ok: false, error: 'pageNeedsSize' };
  const { margin, gapX, gapY, directionX = 1, directionY = 1 } = options;
  const left = page.x + margin, top = page.y + margin;
  const right = page.x + page.w - margin, bottom = page.y + page.h - margin;
  const endX = artwork.x + artwork.w, endY = artwork.y + artwork.h;
  const epsilon = 1e-8;
  if (right <= left || bottom <= top ||
      artwork.x < left - epsilon || artwork.y < top - epsilon || endX > right + epsilon || endY > bottom + epsilon)
    return { ok: false, error: 'repeatOutsideSheet' };
  const stepX = artwork.w + gapX, stepY = artwork.h + gapY;
  const roomX = directionX === 1 ? right - endX : artwork.x - left;
  const roomY = directionY === 1 ? bottom - endY : artwork.y - top;
  const columns = stepX > epsilon ? 1 + Math.floor((Math.max(0, roomX) + epsilon) / stepX) : 1;
  const rows = stepY > epsilon ? 1 + Math.floor((Math.max(0, roomY) + epsilon) / stepY) : 1;
  if (rows * columns < 2) return { ok: false, error: 'repeatNoRoom' };
  return { ok: true, value: {
    rows: Math.min(rows, MAX_REPEAT_AXIS), columns: Math.min(columns, MAX_REPEAT_AXIS),
    sheet: { bounds: page, margin, limit: rows > MAX_REPEAT_AXIS || columns > MAX_REPEAT_AXIS ? 'axis' : null }
  } };
}

/** Use the largest complete rectangle that fits the remaining copy budget. */
function capSheetGrid(rows: number, columns: number, cells: number) {
  let best = { rows: 1, columns: Math.min(columns, cells) };
  for (let row = 2; row <= Math.min(rows, cells); row++) {
    const column = Math.min(columns, Math.floor(cells / row));
    if (row * column > best.rows * best.columns) best = { rows: row, columns: column };
  }
  return best;
}

function topLevelIds(editor: Editor, ids: readonly TLShapeId[]): TLShapeId[] {
  const selected = new Set(ids);
  return [...selected].filter(id => {
    let parent = editor.getShape(id)?.parentId;
    const seen = new Set<string>();
    while (parent && !seen.has(parent)) {
      if (selected.has(parent as TLShapeId)) return false;
      seen.add(parent); parent = editor.getShape(parent as TLShapeId)?.parentId;
    }
    return true;
  });
}

/** Reflect a root's page origin through the cell centre. A half-turn keeps
 * the complete motif's page-axis bounds unchanged, even for rotated roots. */
function halfTurnOrigin(p: { x: number; y: number }, bounds: RepeatBounds) {
  return { x: 2 * bounds.x + bounds.w - p.x, y: 2 * bounds.y + bounds.h - p.y };
}

export function prepareRepeatGrid(editor: Editor, options: RepeatOptions, expectedIds: readonly TLShapeId[]): Result<RepeatGridPlan, RepeatError> {
  const { gapX, gapY, spacing = 'gap', directionX = 1, directionY = 1 } = options;
  const { stagger = 'none', staggerPercent = 50, staggerDistance, turn = 'none' } = options;
  const turning = turn !== 'none';
  const fit = options.mode === 'sheet';
  const anchor = fit && options.anchor !== undefined && options.anchor !== 'original' ? options.anchor : undefined;
  if (anchor !== undefined && !TRANSFORM_ANCHORS.includes(anchor)) return { ok: false, error: 'invalidOptions' };
  if ((!fit && (!Number.isInteger(options.rows) || !Number.isInteger(options.columns) ||
      options.rows < 1 || options.columns < 1 || options.rows > MAX_REPEAT_AXIS || options.columns > MAX_REPEAT_AXIS ||
      options.rows * options.columns < 2)) ||
      (fit && (!Number.isFinite(options.margin) || options.margin < 0 || gapX < 0 || gapY < 0 || spacing !== 'gap')) ||
      !Number.isFinite(gapX) || !Number.isFinite(gapY) || Math.abs(gapX) > 10_000 || Math.abs(gapY) > 10_000 ||
      !['none', 'rows', 'columns', 'checker'].includes(turn) ||
      !['none', 'rows', 'columns'].includes(stagger) ||
      (staggerDistance !== undefined && (stagger === 'none' || options.staggerPercent !== undefined ||
        !Number.isFinite(staggerDistance) || staggerDistance <= 0)) ||
      (stagger !== 'none' && !(Number.isFinite(staggerPercent) && staggerPercent > 0 && staggerPercent < 100)) ||
      !['gap', 'offset'].includes(spacing) || ![1, -1].includes(directionX) || ![1, -1].includes(directionY) ||
      (spacing === 'offset' && (gapX < 0 || gapY < 0))) return { ok: false, error: 'invalidOptions' };
  if (!expectedIds.length) return { ok: false, error: 'selectionRequired' };
  const current = editor.getSelectedShapeIds();
  if (current.length !== expectedIds.length || !current.every(id => expectedIds.includes(id))) return { ok: false, error: 'selectionChanged' };
  const roots = topLevelIds(editor, expectedIds);
  const descendants = [...editor.getShapeAndDescendantIds(roots)];
  if (editor.getInstanceState().isReadonly || descendants.some(id => {
    const shape = editor.getShape(id);
    if (!shape || (shape.type !== 'group' && !ARTWORK_TYPES.has(shape.type)) || editor.isShapeOrAncestorLocked(shape) || editor.getShapeMask(id)) return true;
    if (turning && !['group', 'cad-arc', 'line', 'arrow'].includes(shape.type) && editor.getShapeUtil(shape).hideRotateHandle(shape)) return true;
    if ((anchor || turning) && (editor.getBindingsInvolvingShape(shape.id).length || (shape.meta.omsVectorPaint as any)?.clips?.length ||
        (shape.type === 'cad-dimension' && (shape.props as any).link))) return true;
    let parent = editor.getShape(shape.parentId as TLShapeId);
    const seen = new Set<string>();
    while (parent && !seen.has(parent.id)) {
      if (ORDER_FORMS.has(parent.type) || ((anchor || turning) && parent.type !== 'group')) return true;
      seen.add(parent.id); parent = editor.getShape(parent.parentId as TLShapeId);
    }
    return false;
  })) return { ok: false, error: 'repeatProtected' };
  let bounds: Box | null | undefined;
  try {
    // Use exact CAD extents for the sheet edge and gap calculations.
    bounds = fit || turning || staggerDistance !== undefined ? getCadSelectionPageBounds(editor) : editor.getSelectionPageBounds();
  } catch {
    return { ok: false, error: 'invalidOptions' };
  }
  if (!descendants.length || !bounds || ![bounds.x, bounds.y, bounds.w, bounds.h].every(Number.isFinite) ||
      bounds.w < 0 || bounds.h < 0) return { ok: false, error: 'selectionRequired' };
  let rows: number, columns: number, sheet: RepeatSheet | undefined;
  const source = bounds;
  if (fit) {
    if (anchor) {
      // Start at the leading corner to find all cells the sheet can hold.
      // Alignment uses the actual survivors after stagger and capacity checks.
      const page = drawingPageBounds(editor);
      if (!page) return { ok: false, error: 'pageNeedsSize' };
      if (bounds.w > page.w - 2 * options.margin + 1e-8 || bounds.h > page.h - 2 * options.margin + 1e-8)
        return { ok: false, error: 'repeatNoRoom' };
      bounds = new Box(page.x + (directionX === 1 ? options.margin : page.w - options.margin - bounds.w),
        page.y + (directionY === 1 ? options.margin : page.h - options.margin - bounds.h), bounds.w, bounds.h);
    }
    const result = fitSheetRepeat(editor, bounds, options);
    if (result.ok === false) return result;
    ({ rows, columns, sheet } = result.value);
  } else {
    ({ rows, columns } = options);
  }
  const objectBudget = Math.min(MAX_REPEAT_SHAPES, editor.options.maxShapesPerPage - editor.getCurrentPageShapeIds().size);
  let availableCopies = Math.floor(objectBudget / descendants.length);
  if (editor.store) {
    const availableBytes = 1_850_000 - JSON.stringify(editor.store.getStoreSnapshot()).length;
    const bytesPerCopy = JSON.stringify(descendants.map(id => editor.getShape(id))).length;
    availableCopies = Math.min(availableCopies, Math.floor(availableBytes / bytesPerCopy));
  }
  // Ordinary rectangular layouts keep the largest complete subgrid. Staggered
  // sheets have shorter lanes, so count only cells that survive the margin check.
  if (rows * columns - 1 > availableCopies && (!sheet || stagger === 'none')) {
    if (!sheet || availableCopies < 1) return { ok: false, error: 'repeatLimit' };
    ({ rows, columns } = capSheetGrid(rows, columns, availableCopies + 1));
    sheet.limit = 'capacity';
  }
  const stepX = (spacing === 'gap' ? bounds.w + gapX : gapX) * directionX;
  const stepY = (spacing === 'gap' ? bounds.h + gapY : gapY) * directionY;
  if (columns > 1 && Math.abs(stepX) < 1e-8 || rows > 1 && Math.abs(stepY) < 1e-8) return { ok: false, error: 'invalidOptions' };
  const shiftPitch = stagger === 'rows' ? stepX : stepY;
  if (staggerDistance !== undefined && staggerDistance >= Math.abs(shiftPitch) - 1e-8)
    return { ok: false, error: 'repeatShiftRange' };
  const shift = staggerDistance === undefined ? shiftPitch * staggerPercent / 100 : Math.sign(shiftPitch) * staggerDistance;
  const offsets: RepeatOffset[] = [];
  let lastRow = 0, lastColumn = 0;
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    if (row === 0 && column === 0) continue;
    const x = stagger === 'rows' && row % 2 ? stepX * column + shift : stepX * column;
    const y = stagger === 'columns' && column % 2 ? stepY * row + shift : stepY * row;
    if (sheet && stagger !== 'none') {
      const { bounds: page, margin } = sheet;
      const left = bounds.x + x, top = bounds.y + y;
      if (left < page.x + margin - 1e-8 || top < page.y + margin - 1e-8 ||
        left + bounds.w > page.x + page.w - margin + 1e-8 || top + bounds.h > page.y + page.h - margin + 1e-8) continue;
      if (offsets.length >= availableCopies) { sheet.limit = 'capacity'; continue; }
    }
    // Determine parity from the actual cell, never the filtered copy index.
    const parity = turn === 'checker' ? row + column : turn === 'rows' ? row : turn === 'columns' ? column : 0;
    offsets.push(parity % 2 ? { x, y, turned: true } : { x, y });
    lastRow = Math.max(lastRow, row); lastColumn = Math.max(lastColumn, column);
  }
  if (!offsets.length) return { ok: false, error: sheet?.limit === 'capacity' ? 'repeatLimit' : 'repeatNoRoom' };
  if (turning && !offsets.some(offset => offset.turned)) return { ok: false, error: 'repeatTurnUnavailable' };
  rows = lastRow + 1; columns = lastColumn + 1;
  const generated = offsets.length * descendants.length;
  if (sheet && anchor) {
    const { bounds: page, margin } = sheet;
    const dx = [0, ...offsets.map(p => p.x)], dy = [0, ...offsets.map(p => p.y)];
    const left = Math.min(...dx), top = Math.min(...dy);
    const slackX = page.w - 2 * margin - bounds.w - (Math.max(...dx) - left);
    const slackY = page.h - 2 * margin - bounds.h - (Math.max(...dy) - top);
    if (slackX < -1e-8 || slackY < -1e-8) return { ok: false, error: 'repeatNoRoom' };
    const position = transformAnchorPoint({ x: page.x + margin - left, y: page.y + margin - top,
      w: Math.max(0, slackX), h: Math.max(0, slackY) }, anchor);
    sheet.move = { x: position.x - source.x, y: position.y - source.y };
    bounds = new Box(position.x, position.y, source.w, source.h);
  }
  const move = sheet?.move;
  const placements: RepeatOffset[] = move ? [move, ...offsets.map(p => ({ ...p, x: move.x + p.x, y: move.y + p.y }))] : offsets;
  if (placements.some(offset => ![source.x + offset.x, source.x + source.w + offset.x,
      source.y + offset.y, source.y + source.h + offset.y].every(value => Number.isFinite(value) && Math.abs(value) <= 1_000_000)))
    return { ok: false, error: 'invalidOptions' };
  for (const id of roots) {
    const shape = editor.getShape(id)!, origin = editor.getShapePageTransform(shape).point();
    for (const offset of placements) {
      const start = offset.turned ? halfTurnOrigin(origin, source) : origin;
      const target = { x: start.x + offset.x, y: start.y + offset.y };
      const local = editor.getPointInParentSpace(shape, target);
      if (![target.x, target.y, local.x, local.y].every(value => Number.isFinite(value) && Math.abs(value) <= 1_000_000))
        return { ok: false, error: 'invalidOptions' };
    }
  }
  return { ok: true, value: { revision: repeatDrawingRevision(editor, fit), selected: [...expectedIds], roots,
    options: { ...options }, bounds: {x:bounds.x,y:bounds.y,w:bounds.w,h:bounds.h}, rows, columns, sheet, offsets, generated } };
}

/** A complete reviewed grid is one undo operation; native duplication remaps
 * group ancestry and bindings for every copy of the original roots. */
export function applyRepeatGrid(editor: Editor, plan: RepeatGridPlan): Result<number, RepeatError> {
  const fit = plan.options.mode === 'sheet';
  if (plan.revision !== repeatDrawingRevision(editor, fit)) return { ok: false, error: 'selectionChanged' };
  editor.complete(); editor.setCurrentTool('select');
  if (plan.revision !== repeatDrawingRevision(editor, fit)) return { ok: false, error: 'selectionChanged' };
  const refreshed = prepareRepeatGrid(editor, plan.options, plan.selected);
  if (refreshed.ok === false) return refreshed;
  const fresh = refreshed.value;
  if (fresh.sheet?.move?.x !== plan.sheet?.move?.x || fresh.sheet?.move?.y !== plan.sheet?.move?.y ||
      fresh.rows !== plan.rows || fresh.columns !== plan.columns || fresh.generated !== plan.generated ||
      fresh.offsets.length !== plan.offsets.length || fresh.offsets.some(({ x, y, turned }, i) =>
        x !== plan.offsets[i].x || y !== plan.offsets[i].y || turned !== plan.offsets[i].turned)) return { ok: false, error: 'selectionChanged' };
  const descendants = editor.getShapeAndDescendantIds(fresh.roots).size;
  const camera = { ...editor.getCamera() };
  const success = drawingTransaction(editor, () => {
    const move = fresh.sheet?.move;
    if (move && (move.x || move.y)) {
      const targets = fresh.roots.map(id => {
        const shape = editor.getShape(id)!, origin = editor.getShapePageTransform(shape).point();
        const point = { x: origin.x + move.x, y: origin.y + move.y };
        const local = editor.getPointInParentSpace(shape, point);
        return { point, update: { id, type: shape.type, x: local.x, y: local.y } };
      });
      editor.updateShapes(targets.map(t => t.update));
      for (const { point, update } of targets) {
        const actual = editor.getShapePageTransform(update.id).point();
        if (!(Math.hypot(actual.x - point.x, actual.y - point.y) <= 1e-6)) throw new Error('Sheet move refused');
      }
    }
    // Sheet alignment promises exact placement, including in rotated parents.
    // Native duplication may reorder the selected roots, so match by type and position.
    const origins = (move || fresh.offsets.some(p => p.turned) || fresh.options.staggerDistance !== undefined) && fresh.roots.map(id => ({
      type: editor.getShape(id)!.type, point: editor.getShapePageTransform(id).point()
    }));
    const created: TLShapeId[] = [];
    for (const offset of fresh.offsets) {
      const before = new Set(editor.getCurrentPageShapeIds());
      editor.duplicateShapes(fresh.roots, { x: offset.x, y: offset.y });
      const copied = [...editor.getSelectedShapeIds()];
      if (editor.getCurrentPageShapeIds().size - before.size !== descendants ||
          copied.length !== fresh.roots.length || copied.some(id => before.has(id))) throw new Error('Incomplete grid copy');
      if (origins) {
        const unmatched = [...origins];
        for (const id of copied) {
          const type = editor.getShape(id)?.type, p = editor.getShapePageTransform(id).point();
          const index = unmatched.findIndex(origin => origin.type === type &&
            Math.hypot(p.x - origin.point.x - offset.x, p.y - origin.point.y - offset.y) <= 1e-6);
          if (index < 0) throw new Error('Sheet copy displaced');
          unmatched.splice(index, 1);
        }
      }
      if (offset.turned) {
        const cell = { ...fresh.bounds, x: fresh.bounds.x + offset.x, y: fresh.bounds.y + offset.y };
        const targets = copied.map(id => {
          const shape = editor.getShape(id)!, matrix = editor.getShapePageTransform(shape);
          const point = halfTurnOrigin(matrix.point(), cell);
          const local = editor.getPointInParentSpace(shape, point);
          const rotation = (shape.rotation + Math.PI) % (2 * Math.PI);
          return { point, angle: matrix.rotation() + Math.PI, update: { id, type: shape.type, x: local.x, y: local.y, rotation } };
        });
        editor.updateShapes(targets.map(t => t.update));
        for (const { point, angle, update } of targets) {
          const matrix = editor.getShapePageTransform(update.id), actual = matrix.point();
          if (!(Math.hypot(actual.x - point.x, actual.y - point.y) <= 1e-6 &&
              Math.abs(Math.sin((matrix.rotation() - angle) / 2)) <= 1e-8)) throw new Error('Grid rotation refused');
        }
      }
      created.push(...copied);
    }
    if (editor.store && JSON.stringify(editor.store.getStoreSnapshot()).length > drawingSaveBudget(editor)) throw new Error('Drawing payload limit');
    editor.setSelectedShapes([...fresh.roots, ...created]);
  });
  editor.setCamera(camera);
  return success ? { ok: true, value: fresh.generated } : { ok: false, error: 'changedFailed' };
}

export function repeatDrawingSelection(editor: Editor, options: RepeatGridOptions, expectedIds: readonly TLShapeId[]): Result<number, RepeatError> {
  const planned = prepareRepeatGrid(editor, options, expectedIds);
  return planned.ok === true ? applyRepeatGrid(editor, planned.value) : planned;
}

export interface DrawingExportOptions { scope: 'selected' | 'all' | 'page'; scale: 1 | 2 | 4; background: boolean; padding: number; }
export interface DrawingExportPlan {
  ids: TLShapeId[]; omitted: number; width: number; height: number;
  bounds: { x: number; y: number; w: number; h: number };
  nativeScale: number;
}

/** Export frames include CAD paint, while native bounds remain geometric for
 * dimensions and snaps. Padding is additional user whitespace, not a hidden
 * allowance for a pen that might be much wider than the default padding. */
function drawingExportBounds(editor: Editor, shape: TLShape): Box | undefined {
  for (let ancestor: TLShape | undefined = shape; ancestor; ancestor = editor.getShape(ancestor.parentId)) {
    if (ancestor.opacity === 0) return;
  }
  if (!CAD_APPEARANCE_TYPES.has(shape.type)) return editor.getShapeMaskedPageBounds(shape.id);
  const paint = cadShapePaint(shape), stroke = cadPaintHasStroke(paint);
  if (!stroke && !cadPaintHasFill(paint)) return;
  let bounds: Box | undefined;
  try { cadAppearanceGeometry(shape); bounds = getCadShapePageBounds(editor, shape); }
  catch { bounds = editor.getShapePageBounds(shape); }
  if (!bounds) return;
  bounds = bounds.clone();
  if (stroke) {
    const props = shape.props as any;
    const joins = shape.type === 'cad-bezier' ? props.contours.some((c: any) => c.closed || c.nodes.length > 2)
      : shape.type === 'cad-path' && (props.closed || props.points.length > 2);
    // A disk bounds round/bevel joins. Square caps can project sqrt(2) radii
    // onto an axis; miter joins are conservatively bounded by their limit.
    const reach = Math.max(paint.lineCap === 'square' ? Math.SQRT2 : 1,
      joins && paint.lineJoin === 'miter' ? paint.miterLimit : 1) * paint.strokeWidth / 2;
    bounds.expandBy(reach);
  }
  const intersect = (clip: { x: number; y: number; w: number; h: number }) => {
    const x = Math.max(bounds!.x, clip.x), y = Math.max(bounds!.y, clip.y);
    const right = Math.min(bounds!.maxX, clip.x + clip.w), bottom = Math.min(bounds!.maxY, clip.y + clip.h);
    if (right < x || bottom < y) return false;
    bounds = new Box(x, y, right - x, bottom - y); return true;
  };
  const matrix = editor.getShapePageTransform(shape);
  for (const clip of paint.clips ?? []) {
    if (!intersect(curveBounds(mapContours(clip.contours, point => matrix.applyToPoint(point))))) return;
  }
  const mask = editor.getShapeMask(shape.id);
  if (mask && (!mask.length || !intersect(Box.FromPoints(mask)))) return;
  return bounds;
}

export function isDrawingArtwork(shape: TLShape): boolean {
  return ARTWORK_TYPES.has(shape.type);
}

function collectArtwork(editor: Editor, candidates: Iterable<TLShapeId>, page?: Box | null) {
  const ids: TLShapeId[] = [];
  let omitted = 0;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const id of candidates) {
    const shape = editor.getShape(id);
    if (!shape) continue;
    if (!isDrawingArtwork(shape)) { if (shape.type !== 'group') omitted++; continue; }
    const bounds = drawingExportBounds(editor, shape);
    if (!bounds) continue;
    if (page && (bounds.maxX < page.minX || bounds.minX > page.maxX || bounds.maxY < page.minY || bounds.minY > page.maxY)) continue;
    ids.push(id); minX = Math.min(minX, bounds.x); minY = Math.min(minY, bounds.y);
    maxX = Math.max(maxX, bounds.x + bounds.w); maxY = Math.max(maxY, bounds.y + bounds.h);
  }
  return { ids, omitted, extents: ids.length ? new Box(minX, minY, maxX - minX, maxY - minY) : null };
}

export function fitDrawingArtwork(editor: Editor): boolean {
  const { extents } = collectArtwork(editor, editor.getCurrentPageShapeIds());
  if (!extents) return false;
  editor.zoomToBounds(extents);
  return true;
}

export function planDrawingExport(editor: Editor, format: 'svg' | 'png', options: DrawingExportOptions): Result<DrawingExportPlan> {
  if (!['selected', 'all', 'page'].includes(options.scope) || ![1, 2, 4].includes(options.scale) || typeof options.background !== 'boolean' ||
      options.scope !== 'page' && (!Number.isFinite(options.padding) || options.padding < 0 || options.padding > 1000)) return { ok: false, error: 'invalidOptions' };
  const page = options.scope === 'page' ? drawingPageBounds(editor) : null;
  if (options.scope === 'page' && !page) return { ok: false, error: 'pageNeedsSize' };
  const candidates = options.scope === 'selected' ? [...editor.getShapeAndDescendantIds([...editor.getSelectedShapeIds()])] : [...editor.getCurrentPageShapeIds()];
  const { ids, omitted, extents } = collectArtwork(editor, candidates, page);
  if (!extents) return { ok: false, error: 'exportEmpty' };
  const scale = format === 'png' ? options.scale : 1;
  const { x, y, w, h } = page ?? extents;
  const bounds = { x, y, w, h };
  const padding = page ? 0 : options.padding;
  const width = Math.ceil((bounds.w + padding * 2) * scale);
  const height = Math.ceil((bounds.h + padding * 2) * scale);
  if (![width, height].every(value => Number.isFinite(value) && value > 0) ||
      format === 'png' && (width > MAX_EXPORT_SIDE || height > MAX_EXPORT_SIDE || width * height > MAX_EXPORT_PIXELS)) return { ok: false, error: 'exportTooLarge' };
  return { ok: true, value: { ids, omitted, width, height, bounds,
    // tldraw 2.4 exportToBlob rasterizes its SVG at a fixed 2× scale. Divide
    // here so the UI's 1×/2×/4× are the actual PNG output dimensions.
    nativeScale: format === 'png' ? options.scale / 2 : 1 } };
}

