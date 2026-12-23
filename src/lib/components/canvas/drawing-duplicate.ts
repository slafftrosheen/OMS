import { drawingSaveBudget } from './drawing-budget';
import type { Editor, TLShape, TLShapeId } from '@tldraw/tldraw';
import { getCadShapePageBounds } from './cad-bounds';
import { CAD_MAX_COORDINATE, canvasLengthToUnit, unitLengthToCanvas, validCadPoint, type CadPoint, type CadSettings } from './cad-settings';
import { assertCadEditable } from './cad-plans';
import { canRotateDrawingShape } from './drawing-radial';
import { arrangementRoots } from './drawing-arrange';
import { drawingTransaction } from './drawing-commands';
import { canWriteCadSnapSettings } from './cad-snap-settings';

export const DRAWING_DUPLICATE_META_KEY = 'omsDuplicate';
export const DEFAULT_DRAWING_DUPLICATE_OFFSET: Readonly<CadPoint> = { x: 24, y: 24 };
export function drawingCopyFitsDocument(editor: Editor): boolean {
  return !editor.store || JSON.stringify(editor.store.getStoreSnapshot()).length <= drawingSaveBudget(editor);
}
const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1e-7, Math.abs(b) * 1e-10);
const sameIds = (a: readonly TLShapeId[], b: readonly TLShapeId[]) => {
  const ids = new Set(a);
  return a.length === b.length && ids.size === a.length && b.every(id => ids.delete(id));
};

/** Offsets are stored in page coordinates, independent of display units/zoom.
 * The property form presents CAD directions: positive X right, positive Y up. */
export function readDrawingDuplicateOffset(editor: Editor): CadPoint {
  const value = editor.getCurrentPage().meta[DRAWING_DUPLICATE_META_KEY] as { version?: unknown; x?: unknown; y?: unknown } | undefined;
  return value?.version === 1 && typeof value.x === 'number' && typeof value.y === 'number' && validCadPoint(value as CadPoint)
    ? { x: value.x, y: value.y } : { ...DEFAULT_DRAWING_DUPLICATE_OFFSET };
}

export function drawingDuplicateOffsetFromDisplay(value: CadPoint, settings: CadSettings | null): CadPoint | null {
  const limit = settings ? canvasLengthToUnit(CAD_MAX_COORDINATE, settings) : CAD_MAX_COORDINATE;
  if (![value.x, value.y].every(n => Number.isFinite(n) && Math.abs(n) <= limit)) return null;
  const convert = (n: number) => Math.max(-CAD_MAX_COORDINATE, Math.min(CAD_MAX_COORDINATE, settings ? unitLengthToCanvas(n, settings) : n));
  return { x: convert(value.x), y: -convert(value.y) };
}

export function drawingDuplicateOffsetToDisplay(offset: CadPoint, settings: CadSettings | null): CadPoint {
  const convert = (n: number) => settings ? canvasLengthToUnit(n, settings) : n;
  return { x: convert(offset.x), y: -convert(offset.y) };
}

interface PagePose {
  point: CadPoint;
  rotation: number;
  type: TLShape['type'];
  parentId: TLShape['parentId'];
}
interface DuplicateMemory {
  pageId: string;
  roots: TLShapeId[];
  offset: CadPoint;
  // Page poses of the original artwork, paired with the copy IDs.
  sources: PagePose[];
  signature: string;
}
const memories = new WeakMap<Editor, DuplicateMemory>();

function shapeSignature(editor: Editor, roots: TLShapeId[]): string {
  const rootIds = new Set(roots);
  return JSON.stringify([...editor.getShapeAndDescendantIds(roots)].sort().map(id => {
    const shape = editor.getShape(id);
    // A change of pose is allowed on the roots only. Keep all child geometry,
    // group membership, paint, etc. in the signature.
    return shape && rootIds.has(id) ? { ...shape, x: 0, y: 0, rotation: 0 } : shape;
  }));
}

export function writeDrawingDuplicateOffset(editor: Editor, offset: CadPoint): boolean {
  // An unfinished CAD tool can later bail to its own history mark. Saving a
  // separate page setting inside that draft would disappear on Escape.
  if (!canWriteCadSnapSettings(editor) || !validCadPoint(offset)) return false;
  const page = editor.getCurrentPage(), next = { version: 1, x: offset.x, y: offset.y };
  const meta = { ...page.meta, [DRAWING_DUPLICATE_META_KEY]: next };
  if (editor.store && JSON.stringify(editor.store.getStoreSnapshot()).length +
      JSON.stringify(meta).length - JSON.stringify(page.meta).length > drawingSaveBudget(editor)) return false;
  const changed = JSON.stringify(page.meta[DRAWING_DUPLICATE_META_KEY]) !== JSON.stringify(next);
  if (changed && !drawingTransaction(editor, () => {
    editor.updatePage({ id: page.id, meta });
    if (JSON.stringify(editor.getPage(page.id)?.meta[DRAWING_DUPLICATE_META_KEY]) !== JSON.stringify(next))
      throw new Error('Duplicate offset was not saved');
  })) return false;
  // Applying an explicit default must also stop a preceding Alt-drag repeat,
  // including when the saved offset already has the requested value.
  editor.updateInstanceState({ duplicateProps: null });
  memories.delete(editor);
  return true;
}

function pagePose(editor: Editor, id: TLShapeId): PagePose {
  const shape = editor.getShape(id)!, matrix = editor.getShapePageTransform(shape);
  return { point: matrix.point(), rotation: matrix.rotation(), type: shape.type, parentId: shape.parentId };
}

interface DuplicateStep { offset: CadPoint; angle: number }
const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
function advance(point: CadPoint, { angle, offset }: DuplicateStep): CadPoint {
  const c = Math.cos(angle), s = Math.sin(angle);
  return { x: c * point.x - s * point.y + offset.x, y: s * point.x + c * point.y + offset.y };
}
function matches(source: PagePose, target: PagePose, step: DuplicateStep): boolean {
  const expected = advance(source.point, step);
  return source.type === target.type && source.parentId === target.parentId &&
    near(expected.x, target.point.x) && near(expected.y, target.point.y) &&
    Math.abs(angleDelta(source.rotation + step.angle, target.rotation)) <= 1e-9;
}

function stepForSelection(editor: Editor, roots: TLShapeId[]): DuplicateStep {
  const native = editor.getInstanceState().duplicateProps;
  if (!native || !sameIds(native.shapeIds, roots) || !validCadPoint(native.offset))
    return { offset: readDrawingDuplicateOffset(editor), angle: 0 };
  const fallback = { offset: { ...native.offset }, angle: 0 }, memory = memories.get(editor);
  if (!memory || memory.pageId !== editor.getCurrentPageId() || !sameIds(memory.roots, roots) ||
      !near(memory.offset.x, native.offset.x) || !near(memory.offset.y, native.offset.y) ||
      shapeSignature(editor, memory.roots) !== memory.signature) return fallback;

  // Recover the common page-space transform p' = R p + t. This includes
  // rotation about a moved pivot and a subsequent nudge, in either order.
  const current = memory.roots.map(id => pagePose(editor, id)), first = memory.sources[0];
  const delta = angleDelta(current[0].rotation, first.rotation);
  const angle = Math.abs(delta) < 1e-12 ? 0 : delta;
  const rotated = advance(first.point, { angle, offset: { x: 0, y: 0 } });
  const step = { angle, offset: { x: current[0].point.x - rotated.x, y: current[0].point.y - rotated.y } };
  return current.every((pose, i) => matches(memory.sources[i], pose, step)) ? step : fallback;
}

// Native selection order can change. Consume each source exactly once, including
// coincident shapes, and preserve the common ordered case in linear time.
function matchCopies(sources: PagePose[], copies: PagePose[], offset: CadPoint): PagePose[] {
  const remaining = [...sources].reverse(), step = { offset, angle: 0 };
  return copies.map(copy => {
    const last = remaining.length - 1;
    const i = matches(remaining[last], copy, step) ? last : remaining.findIndex(s => matches(s, copy, step));
    if (i < 0) throw new Error('Duplicate pose was not applied');
    const source = remaining[i];
    remaining[i] = remaining[last];
    remaining.pop();
    return source;
  });
}

function validateCopy(editor: Editor, roots: TLShapeId[], offset: CadPoint, created = false): TLShape[] | null {
  if (!roots.length || !validCadPoint(offset) || editor.getInstanceState().isReadonly) return null;
  assertCadEditable(editor, roots);
  const currentPageIds = editor.getCurrentPageShapeIds();
  const descendants = [...editor.getShapeAndDescendantIds(roots)];
  if (!descendants.length || (created ? 0 : descendants.length) + currentPageIds.size > editor.options.maxShapesPerPage) return null;
  const shapes: TLShape[] = [];
  for (const id of descendants) {
    const shape = editor.getShape(id);
    if (!shape || !currentPageIds.has(id)) return null;
    const origin = editor.getShapePageTransform(shape).point();
    if (!validCadPoint({ x: origin.x + offset.x, y: origin.y + offset.y })) return null;
    if (shape.type !== 'group') {
      const bounds = getCadShapePageBounds(editor, shape);
      if (!bounds || bounds.w < 0 || bounds.h < 0 ||
          !validCadPoint({ x: bounds.x + offset.x, y: bounds.y + offset.y }) ||
          !validCadPoint({ x: bounds.maxX + offset.x, y: bounds.maxY + offset.y })) return null;
    }
    shapes.push(shape);
  }
  for (const id of roots) {
    const shape = editor.getShape(id)!, origin = editor.getShapePageTransform(shape).point();
    if (!validCadPoint(editor.getPointInParentSpace(shape, { x: origin.x + offset.x, y: origin.y + offset.y }))) return null;
  }
  if (!created && editor.store && JSON.stringify(editor.store.getStoreSnapshot()).length + JSON.stringify(shapes).length > drawingSaveBudget(editor)) return null;
  return shapes;
}

/** A drag can request a copy after native translation has already begun. */
export function canDuplicateMovingSelection(editor: Editor): boolean {
  try { return !!validateCopy(editor, arrangementRoots(editor), { x: 0, y: 0 }); }
  catch { return false; }
}

/** Shared toolbar, Ctrl+D and in-place copy command. Native duplication keeps
 * editable groups, paint, assets and bindings; rejection cannot leave half a copy.
 * An explicit offset bypasses remembered displacement (e.g. numpad + at {0,0}). */
export function duplicateDrawingSelection(editor: Editor, explicitOffset?: CadPoint): boolean {
  if (!canWriteCadSnapSettings(editor) || !editor.getSelectedShapeIds().length) return false;
  editor.complete(); editor.setCurrentTool('select');
  let roots: TLShapeId[], step: DuplicateStep, offset: CadPoint, source: TLShape[];
  try {
    roots = arrangementRoots(editor);
    step = explicitOffset ? { offset: { ...explicitOffset }, angle: 0 } : stepForSelection(editor, roots);
    // A rotated repeat starts in place. Its translation term can be much larger
    // than the drawing itself, so validate the resulting geometry instead.
    offset = step.angle ? { x: 0, y: 0 } : step.offset;
    const checked = validateCopy(editor, roots, offset);
    if (!checked || (step.angle && checked.some(shape => editor.getShapeMask(shape.id) ||
        editor.getBindingsInvolvingShape(shape.id).length || !canRotateDrawingShape(editor, shape)))) return false;
    source = checked;
  } catch { return false; }
  const before = new Set(editor.getCurrentPageShapeIds()), camera = { ...editor.getCamera() };
  const previousDuplicate = editor.getInstanceState().duplicateProps;
  const poses = roots.map(id => pagePose(editor, id));
  const previousSelection = [...editor.getSelectedShapeIds()];
  let copies: TLShapeId[] = [], sources: PagePose[] = [];
  const success = drawingTransaction(editor, () => {
    editor.duplicateShapes(roots, step.angle ? undefined : offset);
    copies = [...editor.getSelectedShapeIds()];
    if (copies.length !== roots.length || new Set(copies).size !== copies.length || copies.some(id => before.has(id)) ||
        editor.getCurrentPageShapeIds().size - before.size !== source.length)
      throw new Error('Incomplete duplicate');
    sources = matchCopies(poses, copies.map(id => pagePose(editor, id)), offset);
    if (step.angle) {
      const tau = 2 * Math.PI;
      editor.updateShapes(copies.map((id, i) => {
        const shape = editor.getShape(id)!, target = advance(sources[i].point, step);
        const point = editor.getPointInParentSpace(shape, target);
        if (!validCadPoint(target) || !validCadPoint(point)) throw new Error('Duplicate outside drawing');
        return { id, type: shape.type, x: point.x, y: point.y, rotation: ((shape.rotation + step.angle) % tau + tau) % tau };
      }));
      if (copies.some((id, i) => !matches(sources[i], pagePose(editor, id), step)) ||
          validateCopy(editor, copies, offset, true)?.length !== source.length)
        throw new Error('Duplicate rotation was not applied');
    }
    if (!drawingCopyFitsDocument(editor))
      throw new Error('Duplicate exceeds drawing capacity');
  });
  if (!success) {
    editor.setSelectedShapes(previousSelection);
    editor.updateInstanceState({ duplicateProps: previousDuplicate });
    editor.stopCameraAnimation(); editor.setCamera(camera);
    return false;
  }
  editor.updateInstanceState({ duplicateProps: { shapeIds: copies, offset } });
  memories.set(editor, { pageId: editor.getCurrentPageId(), roots: copies, offset: { ...offset },
    sources, signature: shapeSignature(editor, copies) });
  editor.focus();
  return true;
}

export { CAD_MAX_COORDINATE as MAX_DRAWING_DUPLICATE_OFFSET };
