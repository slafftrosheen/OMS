import { drawingSaveBudget } from './drawing-budget';
import { Box, type Editor, type TLShape, type TLShapeId } from '@tldraw/tldraw';
import { getCadShapePageBounds } from './cad-bounds';
import { CAD_PROJECTION_LIMIT, getCadShapePageProjection, type CadProjectionRange } from './cad-projected-bounds';
import { assertCadEditable, cadRevision, CadOperationError } from './cad-plans';
import { validCadPoint, canvasLengthToUnit, unitLengthToCanvas, type CadSettings, type CadPoint } from './cad-settings';
import { drawingTransaction } from './drawing-commands';
import { drawingPageBounds } from './drawing-pages';

type DistributionAxis = 'x' | 'y' | { angle: number };
export type ArrangeOptions =
  | { kind: 'center-page'; together?: boolean }
  | { kind: 'page-gaps'; axis: 'x' | 'y' }
  | { kind: 'align'; axis: 'x' | 'y'; alignment: 'start' | 'center' | 'end'; reference: 'selection' | 'last' | 'page' | TLShapeId | { position: number; together?: boolean }; together?: boolean }
  | { kind: 'align-guide'; point: CadPoint; normal: CadPoint; alignment?: 'start' | 'center' | 'end'; together?: boolean }
  | { kind: 'distribute'; axis: DistributionAxis; mode: 'centers' | 'gaps' | 'start' | 'end' }
  | { kind: 'space'; axis: DistributionAxis; gap: number; anchor: 'start' | 'end' | TLShapeId };
interface Item { id: TLShapeId; bounds: Box; leaves: Array<{ id: TLShapeId; bounds: Box; rotation: number }> }
export interface ArrangePlan {
  revision: string;
  options: ArrangeOptions;
  selected: TLShapeId[];
  moved: number;
  gap?: number;
  placements: Array<{ id: TLShapeId; delta: CadPoint }>;
}
const TYPES = new Set(['group', 'geo', 'draw', 'highlight', 'line', 'text', 'image', 'cad-path', 'cad-bezier', 'cad-ellipse', 'cad-arc', 'cad-dimension']);
export const MAX_ARRANGE_GAP = 100_000;
/** Accept the displayed maximum despite conversion roundoff, without accepting
 * a value above it or relaxing the geometry engine's coordinate limit. */
export function arrangeGapFromDisplay(value: number, settings: CadSettings | null): number | undefined {
  const max = settings ? canvasLengthToUnit(MAX_ARRANGE_GAP, settings) : MAX_ARRANGE_GAP;
  if (!Number.isFinite(value) || value < 0 || value > max) return undefined;
  const canvas = settings ? unitLengthToCanvas(value, settings) : value;
  return Number.isFinite(canvas) ? Math.min(MAX_ARRANGE_GAP, canvas) : undefined;
}
const EPSILON = 1e-7;

/** A selected group is one item, even if a descendant is also selected. */
export function arrangementRoots(editor: Editor): TLShapeId[] {
  const selected = new Set(editor.getSelectedShapeIds());
  return [...selected].filter(id => {
    let shape = editor.getShape(id); const seen = new Set<string>();
    while (shape && !seen.has(shape.id)) {
      seen.add(shape.id);
      if (selected.has(shape.parentId as TLShapeId)) return false;
      shape = editor.getShape(shape.parentId as TLShapeId);
    }
    return true;
  });
}
const validBounds = (b: Box | undefined): b is Box => !!b && b.w >= 0 && b.h >= 0 &&
  validCadPoint({ x: b.x, y: b.y }) && validCadPoint({ x: b.maxX, y: b.maxY });
export function arrangementSelection(editor: Editor, minimum = 2): Item[] {
  const roots = arrangementRoots(editor);
  if (roots.length < minimum || roots.length > 500) throw new CadOperationError('arrangeSelection');
  try { assertCadEditable(editor, roots); } catch { throw new CadOperationError('arrangeProtected'); }
  return roots.map(id => {
    const members = [...editor.getShapeAndDescendantIds([id])].map(id => editor.getShape(id));
    if (members.some(s => !s || !TYPES.has(s.type))) throw new CadOperationError('arrangeProtected');
    for (const shape of members as TLShape[]) {
      if (editor.getShapeMask(shape.id) || (shape.meta.omsVectorPaint as any)?.clips?.length || editor.getBindingsInvolvingShape(shape.id).length)
        throw new CadOperationError('arrangeUnsupported');
      // Even a currently unclipped frame child can become clipped after moving.
      // Production pockets and forms must not participate in artwork arrangement.
      let parent = editor.getShape(shape.parentId as TLShapeId); const seen = new Set<string>();
      while (parent && !seen.has(parent.id)) {
        if (parent.type !== 'group') throw new CadOperationError('arrangeUnsupported');
        seen.add(parent.id); parent = editor.getShape(parent.parentId as TLShapeId);
      }
    }
    const leaves = (members as TLShape[]).filter(s => s.type !== 'group').map(s => {
      const bounds = getCadShapePageBounds(editor, s);
      if (!validBounds(bounds)) throw new CadOperationError('arrangeBounds');
      return { id: s.id, bounds, rotation: editor.getShapePageTransform(s).rotation() };
    });
    if (!leaves.length) throw new CadOperationError('arrangeBounds');
    return { id, leaves, bounds: Box.Common(leaves.map(s => s.bounds)) };
  });
}
const position = (b: Box, axis: 'x' | 'y', alignment: 'start' | 'center' | 'end') =>
  b[axis] + (axis === 'x' ? b.w : b.h) * (alignment === 'center' ? 0.5 : alignment === 'end' ? 1 : 0);
const commonProjection = (ranges: CadProjectionRange[]): CadProjectionRange => ({
  min: Math.min(...ranges.map(range => range.min)), max: Math.max(...ranges.map(range => range.max)),
});
function guideProjections(editor: Editor, items: Item[], unit: CadPoint) {
  const budget = { remaining: CAD_PROJECTION_LIMIT }, ranges = new Map<TLShapeId, CadProjectionRange>();
  for (const item of items) {
    let min = Infinity, max = -Infinity;
    for (const leaf of item.leaves) {
      const shape = editor.getShape(leaf.id), range = shape && getCadShapePageProjection(editor, shape, unit, budget);
      if (!range) throw new CadOperationError('arrangeGuideGeometry');
      min = Math.min(min, range.min); max = Math.max(max, range.max);
    }
    ranges.set(item.id, { min, max });
  }
  return ranges;
}
function guideAxisBounds(editor: Editor, items: Item[]) {
  const x = guideProjections(editor, items, { x: 1, y: 0 }), y = guideProjections(editor, items, { x: 0, y: 1 });
  return new Map(items.map(item => {
    const horizontal = x.get(item.id)!, vertical = y.get(item.id)!;
    return [item.id, new Box(horizontal.min, vertical.min, horizontal.max - horizontal.min, vertical.max - vertical.min)];
  }));
}

/** One-dimensional layout uses the artwork's support interval on its travel axis.
 * Only the component parallel to that axis changes. */
function distribute(editor: Editor, items: Item[], ranges: Map<TLShapeId, CadProjectionRange>,
  options: Extract<ArrangeOptions, { kind: 'distribute' | 'space' | 'page-gaps' }>) {
  if (options.kind === 'distribute' && (items.length < 3 || !['centers', 'gaps', 'start', 'end'].includes(options.mode)))
    throw new CadOperationError('arrangeSelection');
  const mode = options.kind === 'distribute' ? options.mode : 'gaps';
  const ordered = items.map(({ id }) => {
    const { min, max } = ranges.get(id)!;
    // A wide object's trailing edge can follow that of a later, narrower one.
    const key = mode === 'centers' ? (min + max) / 2 : mode === 'end' ? max : min;
    return { id, start: min, size: max - min, key };
  }).sort((a, b) => a.key - b.key || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const first = ordered[0], last = ordered.at(-1)!;
  const shifts = new Map<TLShapeId, number>();
  if (mode !== 'gaps') {
    const step = (last.key - first.key) / (ordered.length - 1);
    for (const [i, item] of ordered.entries()) shifts.set(item.id, first.key + i * step - item.key);
    return { shifts, gap: undefined };
  }
  let gap: number, anchor = 0, origin = first.start;
  if (options.kind === 'space') {
    gap = options.gap;
    if (!Number.isFinite(gap) || gap < 0 || gap > MAX_ARRANGE_GAP) throw new CadOperationError('arrangeGap');
    anchor = options.anchor === 'start' ? 0 : options.anchor === 'end' ? ordered.length - 1 : ordered.findIndex(item => item.id === options.anchor);
    if (anchor < 0) throw new CadOperationError('arrangeSelection');
    origin = ordered[anchor].start;
  } else {
    const occupied = ordered.reduce((total, item) => total + item.size, 0);
    if (options.kind === 'page-gaps') {
      const page = drawingPageBounds(editor);
      if (!page) throw new CadOperationError('arrangePage');
      const extent = options.axis === 'x' ? page.w : page.h;
      gap = (extent - occupied) / (ordered.length + 1);
      origin = page[options.axis] + Math.max(0, gap);
    } else {
      gap = (last.start + last.size - first.start - occupied) / (ordered.length - 1);
    }
    if (gap < -EPSILON) throw new CadOperationError(options.kind === 'page-gaps' ? 'arrangePageOverflow' : 'arrangeOverlap');
    gap = Math.max(0, gap);
  }
  shifts.set(ordered[anchor].id, origin - ordered[anchor].start);
  let edge = origin + ordered[anchor].size;
  for (let i = anchor + 1; i < ordered.length; i++) {
    const item = ordered[i], start = edge + gap;
    shifts.set(item.id, start - item.start);
    edge = start + item.size;
  }
  edge = origin;
  for (let i = anchor - 1; i >= 0; i--) {
    const item = ordered[i], start = edge - gap - item.size;
    shifts.set(item.id, start - item.start);
    edge = start;
  }
  return { shifts, gap };
}

function minimumRoots(options: ArrangeOptions) {
  return options.kind === 'align-guide' || options.kind === 'center-page' ||
    (options.kind === 'align' && (typeof options.reference === 'object' || options.reference === 'page')) ? 1 : 2;
}

/** Axis layout uses page-axis bounds. Angled edges use exact geometry support
 * perpendicular to the guide. Both exclude outline thickness. Sorting ties by
 * stable shape ID keeps coincident items independent of selection order. */
export function prepareArrangePlan(editor: Editor, options: ArrangeOptions): ArrangePlan {
  if (!options || !['align', 'align-guide', 'center-page', 'distribute', 'space', 'page-gaps'].includes(options.kind)) throw new CadOperationError('arrangeFailed');
  const angled = (options.kind === 'distribute' || options.kind === 'space') && typeof options.axis === 'object';
  if (options.kind !== 'align-guide' && options.kind !== 'center-page' && !angled && options.axis !== 'x' && options.axis !== 'y') throw new CadOperationError('arrangeFailed');
  const items = arrangementSelection(editor, minimumRoots(options));
  const deltas = new Map<TLShapeId, CadPoint>();
  let gap: number | undefined;
  if (options.kind === 'center-page') {
    const page = drawingPageBounds(editor);
    if (!page) throw new CadOperationError('arrangePage');
    if (options.together !== undefined && typeof options.together !== 'boolean') throw new CadOperationError('arrangeFailed');
    const common = Box.Common(items.map(item => item.bounds)).center;
    for (const item of items) {
      const center = options.together === false ? item.bounds.center : common;
      deltas.set(item.id, { x: page.center.x - center.x, y: page.center.y - center.y });
    }
  } else if (options.kind === 'align-guide') {
    const { point, normal } = options;
    const alignment = options.alignment ?? 'center';
    if (!['start', 'center', 'end'].includes(alignment)) throw new CadOperationError('arrangeFailed');
    const length = normal && Math.hypot(normal.x, normal.y);
    if (!point || !validCadPoint(point) || !Number.isFinite(length) || length < EPSILON ||
        options.together !== undefined && typeof options.together !== 'boolean') throw new CadOperationError('arrangeBounds');
    const unit = { x: normal.x / length, y: normal.y / length }, common = Box.Common(items.map(item => item.bounds));
    if (alignment === 'center') {
      // Retain the established page-bounds-center behavior for existing plans.
      for (const item of items) {
        const center = (options.together === false ? item.bounds : common).center;
        const distance = (point.x - center.x) * unit.x + (point.y - center.y) * unit.y;
        deltas.set(item.id, { x: distance * unit.x, y: distance * unit.y });
      }
    } else {
      const ranges = guideProjections(editor, items, unit), range = commonProjection([...ranges.values()]);
      for (const item of items) {
        const support = options.together === false ? ranges.get(item.id)! : range;
        const distance = point.x * unit.x + point.y * unit.y - (alignment === 'start' ? support.min : support.max);
        deltas.set(item.id, { x: distance * unit.x, y: distance * unit.y });
      }
    }
  } else if (options.kind === 'align') {
    if (!['start', 'center', 'end'].includes(options.alignment)) throw new CadOperationError('arrangeFailed');
    const axis = options.axis;
    const translate = (item: Item, offset: number) => deltas.set(item.id, axis === 'x' ? { x: offset, y: 0 } : { x: 0, y: offset });
    if (typeof options.reference === 'object' || options.reference === 'page') {
      const page = options.reference === 'page' ? drawingPageBounds(editor) : null;
      if (options.reference === 'page' && !page) throw new CadOperationError('arrangePage');
      const reference = typeof options.reference === 'object' ? options.reference
        : { position: position(page!, axis, options.alignment), together: options.together };
      if (!reference || !validCadPoint({ x: axis === 'x' ? reference.position : 0, y: axis === 'y' ? reference.position : 0 }) ||
          reference.together !== undefined && typeof reference.together !== 'boolean') throw new CadOperationError('arrangeBounds');
      // A guide can move the selection as one motif, preserving the spacing
      // between roots, or align each root independently when explicitly chosen.
      const common = Box.Common(items.map(item => item.bounds));
      for (const item of items) translate(item, reference.position -
        position(reference.together === false ? item.bounds : common, axis, options.alignment));
    } else {
      const reference = options.reference === 'selection' ? Box.Common(items.map(i => i.bounds))
        : options.reference === 'last' ? items.at(-1)!.bounds : items.find(i => i.id === options.reference)?.bounds;
      if (!reference) throw new CadOperationError('arrangeSelection');
      const target = position(reference, axis, options.alignment);
      for (const item of items) translate(item, target - position(item.bounds, axis, options.alignment));
    }
  } else {
    const axis = options.axis;
    let unit: CadPoint, ranges: Map<TLShapeId, CadProjectionRange>;
    if (axis === 'x' || axis === 'y') {
      unit = axis === 'x' ? { x: 1, y: 0 } : { x: 0, y: 1 };
      ranges = new Map(items.map(({ id, bounds }) => [id, { min: bounds[axis], max: axis === 'x' ? bounds.maxX : bounds.maxY }]));
    } else {
      if (!axis || !Number.isFinite(axis.angle) || Math.abs(axis.angle) > 36000) throw new CadOperationError('arrangeAngle');
      const radians = (axis.angle % 360) * Math.PI / 180;
      // Exact cardinal components keep tied positions stable at quarter turns.
      const x = Math.cos(radians), y = -Math.sin(radians);
      unit = { x: Math.abs(x) < 1e-14 ? 0 : x, y: Math.abs(y) < 1e-14 ? 0 : y };
      ranges = guideProjections(editor, items, unit);
    }
    const layout = distribute(editor, items, ranges, options);
    gap = layout.gap;
    for (const [id, shift] of layout.shifts) deltas.set(id, { x: shift * unit.x, y: shift * unit.y });
  }
  // Native cubic hit-test bounds can miss a small interior extremum. Exact
  // edge plans must also stay inside the page-coordinate envelope in X and Y.
  const edgeBounds = angled || options.kind === 'align-guide' && (options.alignment === 'start' || options.alignment === 'end')
    ? guideAxisBounds(editor, items) : null;
  const placements = arrangementPlacements(editor, items, deltas, edgeBounds);
  return { revision: cadRevision(editor), selected: [...editor.getSelectedShapeIds()], options: structuredClone(options), gap,
    placements, moved: placements.filter(p => Math.hypot(p.delta.x, p.delta.y) > EPSILON).length };
}

/** Check target geometry in page and parent coordinates before preview. */
export function arrangementPlacements(editor: Editor, items: Item[], deltas: Map<TLShapeId, CadPoint>,
  edgeBounds?: Map<TLShapeId, Box> | null): ArrangePlan['placements'] {
  return items.map(item => {
    const delta = deltas.get(item.id)!;
    const shape = editor.getShape(item.id)!, origin = editor.getShapePageTransform(shape).point();
    const target = { x: origin.x + delta.x, y: origin.y + delta.y };
    if (!validCadPoint(target) || !validCadPoint(editor.getPointInParentSpace(shape, target)) ||
        !validCadPoint({ x: item.bounds.x + delta.x, y: item.bounds.y + delta.y }) ||
        !validCadPoint({ x: item.bounds.maxX + delta.x, y: item.bounds.maxY + delta.y })) throw new CadOperationError('arrangeBounds');
    const exact = edgeBounds?.get(item.id);
    if (exact && (!validCadPoint({ x: exact.x + delta.x, y: exact.y + delta.y }) ||
        !validCadPoint({ x: exact.maxX + delta.x, y: exact.maxY + delta.y }))) throw new CadOperationError('arrangeBounds');
    return { id: item.id, delta };
  });
}

export function applyArrangePlan(editor: Editor, plan: ArrangePlan): boolean {
  return !!plan && applyArrangementTranslations(editor, plan.revision, () => prepareArrangePlan(editor, plan.options));
}

/** Recompute after finishing gestures, and verify page-space geometry after
 * native updates. Refused/adjusted or partly applied moves roll back together. */
export function applyArrangementTranslations(editor: Editor, revision: string,
  rebuild: () => Pick<ArrangePlan, 'placements' | 'moved'> & { options?: ArrangeOptions }): boolean {
  try {
    if (revision !== cadRevision(editor)) return false;
    editor.complete(); editor.setCurrentTool('select');
    if (revision !== cadRevision(editor)) return false;
    const fresh = rebuild(), items = arrangementSelection(editor, fresh.options ? minimumRoots(fresh.options) : 2);
    if (!fresh.moved) return true;
    const updates = fresh.placements.map(({ id, delta }) => {
      const shape = editor.getShape(id)!, origin = editor.getShapePageTransform(shape).point();
      const local = editor.getPointInParentSpace(shape, { x: origin.x + delta.x, y: origin.y + delta.y });
      return { id, type: shape.type, x: local.x, y: local.y };
    }).filter((_, i) => Math.hypot(fresh.placements[i].delta.x, fresh.placements[i].delta.y) > EPSILON);
    return drawingTransaction(editor, () => {
      editor.updateShapes(updates);
      for (const item of items) {
        const delta = fresh.placements.find(p => p.id === item.id)!.delta;
        for (const leaf of item.leaves) {
          const shape = editor.getShape(leaf.id), bounds = shape && getCadShapePageBounds(editor, shape);
          if (!validBounds(bounds) || Math.abs(bounds.x - leaf.bounds.x - delta.x) > 1e-6 || Math.abs(bounds.y - leaf.bounds.y - delta.y) > 1e-6 ||
              Math.abs(bounds.w - leaf.bounds.w) > 1e-6 || Math.abs(bounds.h - leaf.bounds.h) > 1e-6 ||
              Math.abs(Math.sin((editor.getShapePageTransform(shape!).rotation() - leaf.rotation) / 2)) > 1e-8)
            throw new CadOperationError('arrangeFailed');
        }
      }
      const options = fresh.options;
      if (options?.kind === 'align-guide' && (options.alignment === 'start' || options.alignment === 'end')) {
        if ([...guideAxisBounds(editor, items).values()].some(bounds => !validBounds(bounds)))
          throw new CadOperationError('arrangeBounds');
        const length = Math.hypot(options.normal.x, options.normal.y), unit = { x: options.normal.x / length, y: options.normal.y / length };
        const ranges = [...guideProjections(editor, items, unit).values()];
        const support = options.together === false ? ranges : [commonProjection(ranges)];
        const target = options.point.x * unit.x + options.point.y * unit.y;
        if (support.some(range => Math.abs((options.alignment === 'start' ? range.min : range.max) - target) > 1e-6))
          throw new CadOperationError('arrangeFailed');
      }
      if (editor.store && JSON.stringify(editor.store.getStoreSnapshot()).length > drawingSaveBudget(editor)) throw new CadOperationError('arrangeBounds');
    });
  } catch { return false; }
}
