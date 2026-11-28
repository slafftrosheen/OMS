import { atom, Box, react, type Editor, type TLEventInfo, type TLShape, type TLShapeId } from '@tldraw/tldraw';
import { arrangementRoots } from './drawing-arrange';
import { getCadShapePageBounds } from './cad-bounds';
import { assertCadEditable } from './cad-plans';
import { isCadNodeEditing } from './cad-node-selection';
import { validCadPoint, type CadPoint } from './cad-settings';
import { isCadSnapSuppressed, readCadSnapSettings } from './cad-snap-settings';
import { drawingGuideLine, drawingGuidesAreValid, drawingGuidesRevision, projectToDrawingGuide, readDrawingGuides, type DrawingGuide, type DrawingGuideGeometry } from './drawing-guides';
import { isDrawingPointerGestureActive } from './drawing-pointer-gesture';
import { drawingPageBounds, readDrawingPageSize } from './drawing-pages';
import { nearestDrawingPageSnap, type DrawingPageSnap } from './drawing-page-snap';
import { pickSnapTargets } from './cad-snap-targets';
import { findCadSnap, type CadSnapResult } from './cad-snap';

export type PickGuideAnchor = 'start' | 'center' | 'end' | 'grab';
export interface DrawingPickGuideSnap {
  guides: Array<DrawingGuideGeometry & { id: string; anchor: PickGuideAnchor }>;
  page?: DrawingPageSnap;
  object?: CadSnapResult;
  /** The target of an explicit geometric grab, including grid, page or guide. */
  feature?: CadSnapResult;
  /** One page-space correction shared by every moving selection root. */
  delta: CadPoint;
}
const indicators = new WeakMap<Editor, ReturnType<typeof atom<DrawingPickGuideSnap | null>>>();
export function drawingPickGuideSnap(editor: Editor) {
  let value = indicators.get(editor);
  if (!value) { value = atom<DrawingPickGuideSnap | null>('Pick guideline snapping', null); indicators.set(editor, value); }
  return value;
}

const grabIndicators = new WeakMap<Editor, ReturnType<typeof atom<CadSnapResult | null>>>();
export function drawingPickGrabIndicator(editor: Editor) {
  let indicator = grabIndicators.get(editor);
  if (!indicator) { indicator = atom<CadSnapResult | null>('Pick grab point', null); grabIndicators.set(editor, indicator); }
  return indicator;
}

export const MAX_PICK_GUIDE_ROOTS = 100;
export const MAX_PICK_GUIDE_SHAPES = 500;
const EPS = 1e-6;
const pointingPaths = new Set(['select.pointing_shape', 'select.pointing_selection', 'select.pointing_pick_member']);
const TYPES = new Set(['group', 'geo', 'draw', 'highlight', 'line', 'text', 'image', 'cad-path', 'cad-bezier', 'cad-ellipse', 'cad-arc', 'cad-dimension']);
type Root = { shape: TLShape; point: CadPoint };
interface Snapshot {
  roots: Map<TLShapeId, Root>;
  members: Set<TLShapeId>;
  ancestors: Set<TLShapeId>;
  bounds: Box;
  average: CadPoint;
  /** The actual feature grabbed, before any translation or native bbox snap. */
  grab?: CadSnapResult;
  cache?: { key: string; result: DrawingPickGuideSnap | null };
}
interface Gesture {
  pageId: string;
  revision: string;
  guides: DrawingGuide[];
  sheet: Box | null;
  objectIds: Set<TLShapeId>;
  targetsAt: ReturnType<typeof pickSnapTargets>;
  snapshots: Map<string, Snapshot>;
  created: Set<TLShapeId>;
  invalid: boolean;
  translated: boolean;
  nativeAxes: Set<'x' | 'y'>;
}
const selectedKey = (editor: Editor) => JSON.stringify([...editor.getSelectedShapeIds()].sort());
const samePoint = (a: CadPoint, b: CadPoint) => Math.abs(a.x - b.x) <= EPS && Math.abs(a.y - b.y) <= EPS;
const coordinateOnly = (a: TLShape, b: TLShape) => a.type === b.type && a.parentId === b.parentId && a.index === b.index &&
  a.rotation === b.rotation && a.opacity === b.opacity && a.isLocked === b.isLocked && a.props === b.props && a.meta === b.meta;
const validBounds = (b: Box | undefined): b is Box => !!b && b.w >= 0 && b.h >= 0 &&
  validCadPoint({ x: b.x, y: b.y }) && validCadPoint({ x: b.maxX, y: b.maxY });
const anchors = [
  [.5, .5, 'center'], [0, 0, 'start'], [1, 0, 'end'], [0, 1, 'start'], [1, 1, 'end'],
  [.5, 0, 'center'], [.5, 1, 'center'], [0, .5, 'start'], [1, .5, 'end'],
] as const;

function pickTargetRevision(editor: Editor): string {
  const target = readCadSnapSettings(editor);
  return JSON.stringify([drawingGuidesRevision(editor), target, target.page && readDrawingPageSize(editor)]);
}

/** Match the center X drawn in the selection foreground, including rotated
 * asymmetric paths whose axis-aligned envelope has a different center. */
function pickSelectionCenter(editor: Editor): CadPoint | undefined {
  const bounds = editor.getSelectionRotatedPageBounds();
  if (!bounds) return;
  const rotation = editor.getSelectionRotation(), c = Math.cos(rotation), s = Math.sin(rotation);
  return { x: bounds.x + (bounds.w * c - bounds.h * s) / 2, y: bounds.y + (bounds.w * s + bounds.h * c) / 2 };
}

function pickGrabPoint(editor: Editor, point: CadPoint, members: Set<TLShapeId>, selectionCenter?: CadPoint): CadSnapResult | undefined {
  const settings = readCadSnapSettings(editor);
  const snap = findCadSnap(editor, point, null, null, { onlyIds: members, enabled: true,
    settings: { objects: true, guidelines: false, page: false, grid: false, nearest: false, intersections: false, perpendicular: false, tangent: false },
  });
  if (selectionCenter && settings.centers) {
    const distance = Math.hypot(selectionCenter.x - point.x, selectionCenter.y - point.y);
    if (distance <= settings.tolerance / editor.getZoomLevel() &&
        (!snap || distance < Math.hypot(snap.point.x - point.x, snap.point.y - point.y))) return { kind: 'centers', point: selectionCenter };
  }
  return snap ?? undefined;
}

function snapshot(editor: Editor): Snapshot | null {
  try {
    const ids = arrangementRoots(editor);
    // Native Translating moves the selected IDs. Overlapping selected ancestors
    // and descendants cannot safely receive an additional common correction.
    if (!ids.length || ids.length > MAX_PICK_GUIDE_ROOTS || ids.length !== editor.getSelectedShapeIds().length) return null;
    assertCadEditable(editor, ids);
    const members = editor.getShapeAndDescendantIds(ids);
    if (members.size > MAX_PICK_GUIDE_SHAPES) return null;
    const ancestors = new Set<TLShapeId>(), boxes: Box[] = [], roots = new Map<TLShapeId, Root>();
    for (const id of members) {
      const shape = editor.getShape(id);
      if (!shape || !TYPES.has(shape.type) || editor.getShapeMask(id) || (shape.meta.omsVectorPaint as any)?.clips?.length || editor.getBindingsInvolvingShape(id).length) return null;
      let parent = editor.getShape(shape.parentId as TLShapeId); const seen = new Set<TLShapeId>([id]);
      while (parent) {
        if (seen.has(parent.id) || parent.type !== 'group' || editor.getBindingsInvolvingShape(parent.id).length) return null;
        seen.add(parent.id);
        if (!members.has(parent.id)) ancestors.add(parent.id);
        parent = editor.getShape(parent.parentId as TLShapeId);
      }
      if (shape.type !== 'group') { const box = getCadShapePageBounds(editor, shape); if (!validBounds(box)) return null; boxes.push(box); }
    }
    if (!boxes.length) return null;
    let x = 0, y = 0;
    for (const id of ids) {
      const shape = editor.getShape(id)!, point = editor.getShapePageTransform(shape).point();
      if (!validCadPoint(point)) return null;
      roots.set(id, { shape, point: { x: point.x, y: point.y } }); x += point.x; y += point.y;
    }
    return { roots, members, ancestors, bounds: Box.Common(boxes), average: { x: x / ids.length, y: y / ids.length } };
  } catch { return null; }
}

/** The same public input displacement and optional grid used by native 2.4.6
 * Translating. We only accept records matching this result. Native object
 * nudges, utility-specific translation changes and history restores pass through. */
function nativeDisplacement(editor: Editor, source: Snapshot): { delta: CadPoint; raw: CadPoint; locked: 'x' | 'y' | null } | null {
  const inputs = editor.inputs;
  const delta = { x: inputs.currentPagePoint.x - inputs.originPagePoint.x, y: inputs.currentPagePoint.y - inputs.originPagePoint.y };
  if (!validCadPoint(delta)) return null;
  const locked = inputs.shiftKey ? Math.abs(delta.x) < Math.abs(delta.y) ? 'x' : 'y' : null;
  if (locked) delta[locked] = 0;
  const raw = { ...delta };
  if (editor.getInstanceState().isGridMode && !inputs.ctrlKey) {
    const grid = editor.getDocumentSettings().gridSize;
    if (!Number.isFinite(grid) || grid <= 0) return null;
    delta.x = Math.round((source.average.x + delta.x) / grid) * grid - source.average.x;
    delta.y = Math.round((source.average.y + delta.y) / grid) * grid - source.average.y;
  }
  return { delta, raw, locked };
}

/** Edges and center of the entire selection use one delta, so multiple roots
 * retain their spacing. Hidden and locked guides have the existing eligibility. */
function pickSnapCorrection(editor: Editor, source: Snapshot, targets: Pick<Gesture, 'guides' | 'sheet' | 'targetsAt'>,
  delta: CadPoint, raw: CadPoint, blocked: ReadonlySet<'x' | 'y'>, tolerance: number,
): DrawingPickGuideSnap | null {
  const { guides, sheet } = targets;
  const correction: DrawingPickGuideSnap = { guides: [], delta: { x: 0, y: 0 } };
  // A deliberately grabbed endpoint/midpoint/center is a more precise source
  // than the selection's rectangular envelope. Query from the raw pointer so
  // a native bbox/grid nudge cannot hide a nearby real geometry target.
  if (source.grab) {
    const grab = source.grab.point;
    const point = { x: grab.x + raw.x, y: grab.y + raw.y };
    const snap = findCadSnap(editor, point, null, null, {
      shapes: targets.targetsAt(point, tolerance, source.members), excludeIds: source.members,
      settings: { guidelines: guides.length > 0, page: !!sheet, perpendicular: false, tangent: false },
    });
    const locked = editor.inputs.shiftKey ? Math.abs(raw.x) < Math.abs(raw.y) ? 'x' : 'y' : null;
    if (snap && (!locked || Math.abs(snap.point[locked] - grab[locked]) <= EPS)) {
      correction.feature = snap;
      if (snap.kind === 'guidelines') {
        for (const guide of guides) if (samePoint(projectToDrawingGuide(guide, snap.point), snap.point)) {
          correction.guides.push({ ...guide, anchor: 'grab' });
        }
      } else if (snap.kind === 'page' && sheet) {
        correction.page = nearestDrawingPageSnap(sheet, point, tolerance) ?? undefined;
      } else if (snap.kind !== 'grid') correction.object = snap;
      correction.delta = { x: snap.point.x - grab.x - delta.x, y: snap.point.y - grab.y - delta.y };
    }
  }
  if (!correction.feature) {
    for (const axis of ['x', 'y'] as const) {
      if (blocked.has(axis)) continue;
      const start = source.bounds[axis] + raw[axis], size = axis === 'x' ? source.bounds.w : source.bounds.h;
      let nearest = tolerance, match: DrawingPickGuideSnap['guides'][number] | undefined;
      for (const guide of guides) {
        if (guide.axis !== axis) continue;
        for (const [anchor, ratio] of [['center', .5], ['start', 0], ['end', 1]] as const) {
          const distance = guide.position - start - ratio * size;
          if (Math.abs(distance) <= nearest && (!match || Math.abs(distance) < nearest - 1e-10)) {
            nearest = Math.abs(distance); correction.delta[axis] = raw[axis] - delta[axis] + distance;
            match = { id: guide.id, axis, position: guide.position, anchor };
          }
        }
      }
      if (match) correction.guides.push(match);
    }
    const canX = !blocked.has('x') && !correction.guides.some(guide => guide.axis === 'x');
    const canY = !blocked.has('y') && !correction.guides.some(guide => guide.axis === 'y');
    if (canX || canY) {
      const base = { x: source.bounds.x + delta.x + correction.delta.x, y: source.bounds.y + delta.y + correction.delta.y };
      // Acquire on raw pointer geometry but project the proposed native position
      // onto the guide. This keeps its displacement along the guide and never
      // shifts an axis already claimed by a straight guide, object snap or Shift.
      const query = { x: canX ? source.bounds.x + raw.x : base.x, y: canY ? source.bounds.y + raw.y : base.y };
      let winner: { guide: DrawingPickGuideSnap['guides'][number]; delta: CadPoint } | undefined;
      let nearest = tolerance;
      for (const guide of guides) {
        if (guide.axis !== 'angle') continue;
        const { point, normal } = drawingGuideLine(guide);
        const nx = canX ? normal.x : 0, ny = canY ? normal.y : 0, weight = nx * nx + ny * ny;
        if (weight < 1e-10) continue;
        for (const [rx, ry, anchor] of anchors) {
          const ax = rx * source.bounds.w, ay = ry * source.bounds.h;
          const rawOffset = ((point.x - query.x - ax) * normal.x + (point.y - query.y - ay) * normal.y) / weight;
          const distance = Math.abs(rawOffset) * Math.sqrt(weight);
          if (distance <= nearest && (!winner || distance < nearest - 1e-10)) {
            nearest = distance;
            const nativeOffset = ((point.x - base.x - ax) * normal.x + (point.y - base.y - ay) * normal.y) / weight;
            winner = { guide: { id: guide.id, axis: guide.axis, angle: guide.angle, pivot: guide.pivot, anchor },
              delta: { x: nx * nativeOffset, y: ny * nativeOffset } };
          }
        }
      }
      if (winner) {
        correction.guides.push(winner.guide);
        correction.delta.x += winner.delta.x; correction.delta.y += winner.delta.y;
      }
    }
    if (sheet && (canX || canY) && !correction.guides.some(guide => guide.axis === 'angle')) {
      const unavailable = new Set<'x' | 'y'>();
      if (!canX) unavailable.add('x');
      if (!canY) unavailable.add('y');
      const baseX = source.bounds.x + delta.x + correction.delta.x;
      const baseY = source.bounds.y + delta.y + correction.delta.y;
      let chosen: { snap: DrawingPageSnap; move: CadPoint; priority: number; distance: number } | null = null;
      for (const [rx, ry] of anchors) {
        const point = { x: baseX + rx * source.bounds.w, y: baseY + ry * source.bounds.h };
        // Search from the unrounded drag on free axes. A large document grid
        // must not hide a nearby sheet edge or pull the pointer to a distant one.
        const query = { x: canX ? point.x + raw.x - delta.x : point.x, y: canY ? point.y + raw.y - delta.y : point.y };
        let snap = nearestDrawingPageSnap(sheet, query, tolerance, unavailable);
        if (!snap) continue;
        const distance = Math.hypot(snap.point.x - query.x, snap.point.y - query.y);
        if (snap.target === 'edge') {
          const along = snap.axis === 'x' ? 'y' : 'x';
          const lower = along === 'x' ? sheet.minX : sheet.minY;
          const upper = along === 'x' ? sheet.maxX : sheet.maxY;
          if (point[along] < lower || point[along] > upper) continue;
          // Keep the native displacement along the edge, including grid snap.
          snap = { ...snap, point: { ...snap.point, [along]: point[along] } };
        }
        const move = { x: canX ? snap.point.x - point.x : 0, y: canY ? snap.point.y - point.y : 0 };
        const priority = snap.target === 'edge' ? 1 : 0;
        if (!chosen || priority < chosen.priority || priority === chosen.priority && distance < chosen.distance) {
          chosen = { snap, move, priority, distance };
        }
      }
      if (chosen) {
        correction.page = chosen.snap;
        correction.delta.x += chosen.move.x;
        correction.delta.y += chosen.move.y;
      }
    }
  }
  if (!correction.guides.length && !correction.page && !correction.feature) return null;
  const dx = delta.x + correction.delta.x, dy = delta.y + correction.delta.y;
  if (!validCadPoint({ x: source.bounds.x + dx, y: source.bounds.y + dy }) || !validCadPoint({ x: source.bounds.maxX + dx, y: source.bounds.maxY + dy })) return null;
  for (const root of source.roots.values()) {
    const page = { x: root.point.x + dx, y: root.point.y + dy };
    if (!validCadPoint(page) || !validCadPoint(editor.getPointInParentSpace(root.shape, page))) return null;
  }
  return correction;
}

function cachedPickSnap(editor: Editor, source: Snapshot, targets: Gesture, delta: CadPoint,
  raw: CadPoint, blocked: ReadonlySet<'x' | 'y'>, tolerance: number): DrawingPickGuideSnap | null {
  const key = JSON.stringify([delta, raw, [...blocked], tolerance, !!editor.inputs.shiftKey]);
  // A stationary pointer produces many ticks. Geometry and target changes
  // invalidate the gesture, so repeat ticks can reuse this exact query.
  if (source.cache?.key !== key) source.cache = { key, result: pickSnapCorrection(editor, source, targets, delta, raw, blocked, tolerance) };
  return source.cache.result;
}

/** Native indicators are public output, not injected targets. Their aligned
 * axis remains authoritative while the other axis can acquire a guideline. */
function nativeSnapAxes(editor: Editor): Set<'x' | 'y'> {
  const axes = new Set<'x' | 'y'>();
  for (const indicator of editor.snaps.getIndicators()) {
    if (indicator.type === 'gaps') { axes.add(indicator.direction === 'horizontal' ? 'x' : 'y'); continue; }
    const points = indicator.points;
    if (points.length < 2) { axes.add('x'); axes.add('y'); continue; }
    const x = points.every(p => Math.abs(p.x - points[0].x) <= EPS), y = points.every(p => Math.abs(p.y - points[0].y) <= EPS);
    if (x) axes.add('x'); if (y) axes.add('y');
    if (!x && !y) { axes.add('x'); axes.add('y'); }
  }
  return axes;
}

/** Adds guideline targets to ordinary native Pick translation through public
 * side effects. It neither starts a tool nor creates history marks/shape records.
 * Native pointer-up, Escape, Alt duplication and undo keep their own lifecycle. */
export function installDrawingPickGuideSnapping(editor: Editor): () => void {
  let gesture: Gesture | null = null, applying = false;
  const indicator = drawingPickGuideSnap(editor);
  const grabIndicator = drawingPickGrabIndicator(editor);
  const clearGrab = () => grabIndicator.set(null);
  const clear = () => { gesture = null; indicator.set(null); clearGrab(); };
  const invalidate = () => { if (gesture) gesture.invalid = true; indicator.set(null); clearGrab(); };
  function hover(info: Extract<TLEventInfo, { type: 'pointer' }>) {
    if (editor.getInstanceState().isReadonly || isCadNodeEditing(editor) || isDrawingPointerGestureActive(editor) ||
        isCadSnapSuppressed(editor) || editor.user.getIsSnapMode() === !!editor.inputs.ctrlKey ||
        info.target === 'selection' && !!info.handle) { clearGrab(); return; }
    const settings = readCadSnapSettings(editor);
    if (!settings.objects && !settings.guidelines && !settings.page && !settings.grid) { clearGrab(); return; }
    // Native hover already hit-tested the drawing. Acquire landmarks only from
    // this leaf or the current selection, never by scanning all page objects.
    const hit = info.target === 'shape' ? info.shape.id : editor.getHoveredShapeId();
    const selected = editor.getSelectedShapeIds();
    const roots = hit ? [hit] : selected;
    if (!roots.length || roots.length > MAX_PICK_GUIDE_ROOTS) { clearGrab(); return; }
    const bounds = hit ? editor.getShapePageBounds(hit) : editor.getSelectionPageBounds();
    const point = editor.inputs.currentPagePoint, tolerance = settings.tolerance / editor.getZoomLevel();
    if (!bounds || point.x < bounds.minX - tolerance || point.x > bounds.maxX + tolerance ||
        point.y < bounds.minY - tolerance || point.y > bounds.maxY + tolerance) { clearGrab(); return; }
    const members = editor.getShapeAndDescendantIds(roots);
    if (members.size > MAX_PICK_GUIDE_SHAPES || roots.some(id => editor.isShapeOrAncestorLocked(id))) { clearGrab(); return; }
    const selectedCenter = !hit || selected.includes(hit) || editor.isAncestorSelected(hit) ? pickSelectionCenter(editor) : undefined;
    const commonCenter = selectedCenter ?? (editor.getShape(roots[0])?.type === 'group' ? bounds.center : undefined);
    const grab = pickGrabPoint(editor, point, members, commonCenter);
    const previous = grabIndicator.get();
    if (!grab || !previous || grab.kind !== previous.kind || !samePoint(grab.point, previous.point)) grabIndicator.set(grab ?? null);
  }
  const event = (info: TLEventInfo) => {
    if (info.type === 'pointer' && info.name === 'pointer_move' && editor.isIn('select.idle') && !gesture) {
      hover(info); return;
    }
    if (info.type === 'pointer' && info.name === 'pointer_down' && info.button === 0) {
      clear();
      if (editor.getCurrentToolId() !== 'select' || !pointingPaths.has(editor.getPath()) ||
          editor.getInstanceState().isReadonly || isCadNodeEditing(editor) || isDrawingPointerGestureActive(editor)) return;
      const options = readCadSnapSettings(editor);
      const guides = options.guidelines && drawingGuidesAreValid(editor) ? readDrawingGuides(editor).guides : [];
      const sheet = options.page ? drawingPageBounds(editor) : null;
      if (!guides.length && !sheet && !options.objects && !options.grid) return;
      const source = snapshot(editor);
      if (!source) return;
      source.grab = pickGrabPoint(editor, editor.inputs.originPagePoint, source.members, pickSelectionCenter(editor));
      if (!isCadSnapSuppressed(editor) && editor.user.getIsSnapMode() !== !!editor.inputs.ctrlKey) grabIndicator.set(source.grab ?? null);
      const objectShapes = source.grab && options.objects ? editor.getCurrentPageShapesSorted() : [];
      const objectIds = new Set(objectShapes.map(shape => shape.id));
      gesture = { pageId: editor.getCurrentPageId(), revision: pickTargetRevision(editor), guides, sheet, objectIds,
        targetsAt: pickSnapTargets(editor, objectShapes, source.members),
        snapshots: new Map([[selectedKey(editor), source]]), created: new Set(), invalid: false, translated: false, nativeAxes: new Set() };
    }
    if (gesture && editor.isIn('select.translating')) {
      clearGrab(); gesture.translated = true; gesture.nativeAxes = nativeSnapAxes(editor); reconcile();
    } else if (!pointingPaths.has(editor.getPath())) {
      if (gesture?.translated) reconcile(true, info.type === 'pointer' && info.name === 'pointer_up'); else clear();
    }
  };
  editor.on('event', event);
  const beforeCreate = editor.sideEffects.registerBeforeCreateHandler('shape', (shape, source) => {
    // A new child changes the captured selection's bounds, including a new
    // nested group whose descendants will arrive later in the same operation.
    if (gesture && [...gesture.snapshots.values()].some(captured => captured.members.has(shape.parentId as TLShapeId))) invalidate();
    if (source === 'user' && gesture && editor.isIn('select.translating')) gesture.created.add(shape.id);
    return shape;
  });
  const beforeDelete = editor.sideEffects.registerBeforeDeleteHandler('shape', (shape, source) => {
    if (gesture?.objectIds.has(shape.id) && ![...gesture.snapshots.values()].some(captured => captured.members.has(shape.id))) invalidate();
    if (!gesture || ![...gesture.snapshots.values()].some(captured => captured.members.has(shape.id) || captured.ancestors.has(shape.id))) return;
    const active = gesture.snapshots.get(selectedKey(editor));
    // Native Alt reset restores the original selection before removing copied
    // records. Only that inactive, known-created subtree may disappear without
    // invalidating the restored originals. Deleting an active copy still does.
    const revertingCopies = source === 'user' && editor.isIn('select.translating') && gesture.created.has(shape.id) && active &&
      !active.members.has(shape.id) && !active.ancestors.has(shape.id) && [...active.roots.keys()].every(id => !gesture!.created.has(id));
    if (!revertingCopies) invalidate();
  });
  const beforeBinding = editor.sideEffects.registerBeforeCreateHandler('binding', (binding) => {
    if (gesture && [...gesture.snapshots.values()].some(source => source.members.has(binding.fromId) || source.members.has(binding.toId) || source.ancestors.has(binding.fromId) || source.ancestors.has(binding.toId))) invalidate();
    return binding;
  });
  const beforeChange = editor.sideEffects.registerBeforeChangeHandler('shape', (prev, next, source) => {
    if (applying) return next;
    if (!gesture || gesture.invalid) return next;
    if (gesture.objectIds.has(prev.id) && ![...gesture.snapshots.values()].some(captured => captured.members.has(prev.id))) {
      invalidate(); return next;
    }
    // Any edited member or unselected ancestor changes the captured geometry.
    // Pure root translation is handled below; remote edits never receive snaps.
    for (const captured of gesture.snapshots.values()) {
      if (captured.ancestors.has(prev.id) || captured.members.has(prev.id) && (!captured.roots.has(prev.id) || !coordinateOnly(prev, next) || source !== 'user' || !editor.isIn('select.translating'))) { invalidate(); return next; }
    }
    if (!editor.isIn('select.translating')) return next;
    gesture.translated = true;
    if (source !== 'user' || editor.getCurrentToolId() !== 'select' || editor.getInstanceState().isReadonly || isCadNodeEditing(editor) || isDrawingPointerGestureActive(editor)) { indicator.set(null); return next; }
    if (gesture.pageId !== editor.getCurrentPageId() || gesture.revision !== pickTargetRevision(editor)) { invalidate(); return next; }
    const key = selectedKey(editor);
    let captured = gesture.snapshots.get(key);
    if (!captured) {
      // Alt's native duplicate branch selects newly created roots. Other changes
      // to selection are stale, not a new drag with guessed starting positions.
      if (!editor.getSelectedShapeIds().every(id => gesture!.created.has(id))) { invalidate(); return next; }
      captured = snapshot(editor) ?? undefined;
      if (!captured) { invalidate(); return next; }
      const original = gesture.snapshots.values().next().value as Snapshot | undefined;
      if (original?.grab) captured.grab = { ...original.grab, point: {
        x: original.grab.point.x + captured.average.x - original.average.x,
        y: original.grab.point.y + captured.average.y - original.average.y } };
      gesture.snapshots.set(key, captured);
    }
    const root = captured.roots.get(prev.id);
    if (!root || !coordinateOnly(prev, next)) return next;
    gesture.nativeAxes = nativeSnapAxes(editor);
    // History's native bailToMark restores these exact baseline coordinates even
    // while the statechart still says translating. Never snap a rollback.
    if (samePoint(next, root.shape)) { indicator.set(null); return next; }
    const options = readCadSnapSettings(editor);
    if (isCadSnapSuppressed(editor) || editor.user.getIsSnapMode() === !!editor.inputs.ctrlKey || editor.inputs.pointerVelocity.len() >= .5) { indicator.set(null); return next; }
    const movement = nativeDisplacement(editor, captured), tolerance = options.tolerance / editor.getZoomLevel();
    if (!movement || !Number.isFinite(tolerance) || tolerance <= 0) return next;
    const parent = editor.getShapeParentTransform(next);
    const proposed = parent ? parent.applyToPoint(next) : next;
    const nativeAxes = gesture.nativeAxes, blocked = new Set(nativeAxes);
    if (movement.locked) blocked.add(movement.locked);
    if (blocked.size === 2 && !captured.grab) { indicator.set(null); return next; }
    const actual = { x: proposed.x - root.point.x, y: proposed.y - root.point.y };
    if ((['x', 'y'] as const).some(axis => !nativeAxes.has(axis) && Math.abs(actual[axis] - movement.delta[axis]) > EPS)) { indicator.set(null); return next; }
    const snap = cachedPickSnap(editor, captured, gesture, actual, movement.raw, blocked, tolerance);
    indicator.set(snap);
    if (!snap) return next;
    const local = editor.getPointInParentSpace(next, { x: proposed.x + snap.delta.x, y: proposed.y + snap.delta.y });
    return { ...next, x: local.x, y: local.y };
  });
  /** A stationary pointer can produce no native store write at all. Public
   * event/tick handlers run after native processing, outside nested UI writes
   * whose history is deliberately ignored. No extra history mark is created. */
  function reconcile(ended = false, released = false) {
    if (applying || !gesture) return;
    const moving = editor.isIn('select.translating');
    try {
      if (gesture.invalid || !gesture.translated || editor.getCurrentToolId() !== 'select' || editor.getInstanceState().isReadonly ||
          isCadNodeEditing(editor) || isDrawingPointerGestureActive(editor) || gesture.pageId !== editor.getCurrentPageId() || gesture.revision !== pickTargetRevision(editor)) return;
      const captured = gesture.snapshots.get(selectedKey(editor)), options = readCadSnapSettings(editor);
      if (!captured || isCadSnapSuppressed(editor) || editor.user.getIsSnapMode() === !!editor.inputs.ctrlKey || moving && editor.inputs.pointerVelocity.len() >= .5) { indicator.set(null); return; }
      const displacement = nativeDisplacement(editor, captured), tolerance = options.tolerance / editor.getZoomLevel();
      if (!displacement || !Number.isFinite(tolerance) || tolerance <= 0) return;
      const roots = [...captured.roots.values()], current = roots.map(root => editor.getShapePageTransform(root.shape.id)?.point());
      if (current.some(point => !point)) return;
      // Native Escape/Alt rollback always restores the baseline; no guide may
      // turn that cancellation into a new edit beside the original position.
      if (current.every((point, i) => samePoint(point!, roots[i].point))) {
        // Native grid rounding can leave the selection origin in its original
        // cell even after the grabbed node or selection edge reaches a target.
        // A cancelled translation never receives this stationary correction.
        const gridHeldOrigin = (moving || released) && editor.getInstanceState().isGridMode &&
          samePoint(displacement.delta, { x: 0, y: 0 }) && !samePoint(displacement.raw, { x: 0, y: 0 });
        if (!gridHeldOrigin) return;
      }
      const actual = { x: current[0]!.x - roots[0].point.x, y: current[0]!.y - roots[0].point.y };
      if (current.some((point, i) => !samePoint(point!, { x: roots[i].point.x + actual.x, y: roots[i].point.y + actual.y }))) { invalidate(); return; }
      const nativeAxes = moving ? nativeSnapAxes(editor) : gesture.nativeAxes, blocked = new Set(nativeAxes);
      if (displacement.locked) blocked.add(displacement.locked);
      if (blocked.size === 2 && !captured.grab) { indicator.set(null); return; }
      const native = { ...displacement.delta };
      for (const axis of nativeAxes) native[axis] = actual[axis];
      const snap = cachedPickSnap(editor, captured, gesture, native, displacement.raw, blocked, tolerance);
      if (!snap) { indicator.set(null); return; }
      const target = { x: native.x + snap.delta.x, y: native.y + snap.delta.y };
      if (samePoint(actual, target)) { indicator.set(snap); return; }
      if (!samePoint(actual, native)) { indicator.set(null); return; }
      const updates = roots.map(root => {
        const local = editor.getPointInParentSpace(root.shape, { x: root.point.x + target.x, y: root.point.y + target.y });
        return { id: root.shape.id, type: root.shape.type, x: local.x, y: local.y };
      });
      applying = true;
      try {
        editor.updateShapes(updates);
        // Native Alt-copy records its repeat-duplicate offset before onExit. If
        // the final release first acquired this guide, keep that public state
        // consistent with the actual copied artwork as part of the same batch.
        const duplicate = editor.getInstanceState().duplicateProps;
        if (ended && duplicate && roots.every(root => gesture!.created.has(root.shape.id)) &&
            JSON.stringify([...duplicate.shapeIds].sort()) === selectedKey(editor)) {
          editor.updateInstanceState({ duplicateProps: { ...duplicate, offset: { x: duplicate.offset.x + snap.delta.x, y: duplicate.offset.y + snap.delta.y } } });
        }
        indicator.set(snap);
      } finally { applying = false; }
    } finally { if (ended) clear(); }
  }
  const tick = () => { if (gesture && editor.isIn('select.translating')) reconcile(); };
  editor.on('tick', tick);
  const container = editor.getContainer();
  container.addEventListener('pointerleave', clearGrab);
  let previousPage = editor.getCurrentPageId();
  const stop = react('clear inactive Pick guideline snap', () => {
    const path = editor.getPath(), readonly = editor.getInstanceState().isReadonly, pageId = editor.getCurrentPageId();
    const grab = grabIndicator.get();
    if (grab) {
      const targets = readCadSnapSettings(editor);
      if (readonly || pageId !== previousPage || path !== 'select.idle' && !pointingPaths.has(path) || isCadNodeEditing(editor) ||
          isCadSnapSuppressed(editor) || editor.user.getIsSnapMode() === !!editor.inputs.ctrlKey || !targets[grab.kind] ||
          !(targets.objects || targets.guidelines || targets.page || targets.grid)) clearGrab();
    }
    previousPage = pageId;
    if (!gesture) return;
    if (!pointingPaths.has(path) && path !== 'select.translating') { clear(); return; }
    if (readonly || pageId !== gesture.pageId || pickTargetRevision(editor) !== gesture.revision || isCadNodeEditing(editor)) invalidate();
  });
  return () => { editor.off('event', event); editor.off('tick', tick); container.removeEventListener('pointerleave', clearGrab); beforeCreate(); beforeDelete(); beforeBinding(); beforeChange(); stop(); clear(); };
}

