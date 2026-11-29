import ClipperLib from 'clipper-lib';
import type { Editor, TLShape } from '@tldraw/tldraw';
import { flattenContours, type CadContour } from './cad-curves';
import { cadShapeHasCuttingClip, cadShapeHasNonCuttingRaster, cadShapeIsClipped } from './cad-dxf';
import { shapeCadLocalContours } from './cad-editing';
import { cadMmPerPixel, type CadPoint, type CadSettings } from './cad-settings';
import type { Polygon } from './cad-shaping-curves';

type ObjectArea = { area: number; approximate: boolean; work: number };
const GRID = 1_000_000;
const MAX_VERTICES = 4096;
const MAX_REGION_WORK = 80_000;
const MAX_INTERSECTION_CANDIDATES = 12_000;
class AreaLimit extends Error {
  constructor(readonly work: number) { super('area-limit'); }
}

// Clipper can generate an intersection for any pair of crossing edges. Bound
// that work before passing user artwork to its synchronous boolean operation.
function regionWork(paths: Polygon[], limit: number) {
  const edges = paths.flatMap(path => path.map((a, index) => {
    const b = path[(index + 1) % path.length];
    return { start: Math.min(a.X, b.X), end: Math.max(a.X, b.X), top: Math.min(a.Y, b.Y), bottom: Math.max(a.Y, b.Y) };
  })).sort((a, b) => a.start - b.start);
  let work = edges.length, candidates = 0;
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length && edges[j].start <= edges[i].end; j++) {
      if (++work > limit) throw new AreaLimit(limit);
      if (edges[j].top <= edges[i].bottom && edges[j].bottom >= edges[i].top &&
          ++candidates > MAX_INTERSECTION_CANDIDATES) throw new AreaLimit(work);
    }
  }
  return work;
}

function polygonArea(contours: CadContour[], evenOdd: boolean, tolerance: number, budget: number): ObjectArea {
  const vertexLimit = Math.min(MAX_VERTICES, budget);
  let flat: CadPoint[][];
  try { flat = flattenContours(contours, tolerance, vertexLimit); }
  catch (error) {
    if (error instanceof Error && error.message === 'limit') throw new AreaLimit(vertexLimit);
    throw error;
  }
  const origin = flat[0][0];
  let approximate = contours.some(c => c.nodes.some(n => n.inX || n.inY || n.outX || n.outY));
  const vertices = new Set<string>();
  const paths = flat.map(path => path.map(p => {
    const x = (p.x - origin.x) * GRID, y = (p.y - origin.y) * GRID;
    const X = Math.round(x), Y = Math.round(y);
    approximate ||= Math.abs(x - X) > 1e-7 || Math.abs(y - Y) > 1e-7;
    vertices.add(`${X},${Y}`);
    return { X, Y };
  }));
  const work = regionWork(paths, budget);
  const engine = new ClipperLib.Clipper();
  const result: Polygon[] = [];
  if (engine.AddPaths(paths, ClipperLib.PolyType.ptSubject, true)) {
    const fill = evenOdd ? ClipperLib.PolyFillType.pftEvenOdd : ClipperLib.PolyFillType.pftNonZero;
    if (!engine.Execute(ClipperLib.ClipType.ctUnion, result, fill, fill)) throw new Error('area-region');
  }
  // The union outputs positively oriented exteriors and negative holes.
  // Take cross products about each ring's own origin to retain small details
  // on artwork stored far from the document origin.
  let doubleArea = 0;
  for (const ring of result) {
    const first = ring[0];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      approximate ||= !vertices.has(`${a.X},${a.Y}`); // Rounded intersection.
      doubleArea += (a.X - first.X) * (b.Y - first.Y) - (a.Y - first.Y) * (b.X - first.X);
    }
  }
  return { area: Math.abs(doubleArea) / (2 * GRID * GRID), approximate, work };
}

/** Even-odd fill is a subset of nonzero fill for the same paths. Compare
 * the two regions on the same bounded physical grid before writing a format
 * with only even-odd fill. The emitted curves themselves stay unflattened. */
export function compatibleEvenOddFill(contoursMm: CadContour[], budget: { remaining: number }): boolean {
  try {
    if (budget.remaining < 3) return false;
    const evenOdd = polygonArea(contoursMm, true, .001, budget.remaining);
    budget.remaining -= evenOdd.work;
    if (budget.remaining < 3) return false;
    const nonzero = polygonArea(contoursMm, false, .001, budget.remaining);
    budget.remaining -= nonzero.work;
    return Math.abs(evenOdd.area - nonzero.area) <= 1e-12;
  } catch (error) {
    if (error instanceof AreaLimit) budget.remaining = Math.max(0, budget.remaining - error.work);
    return false;
  }
}

function localArea(editor: Editor, shape: TLShape, tolerance: number, budget: number): ObjectArea | null {
  const p = shape.props as Record<string, any>;
  if (shape.type === 'line' || shape.type === 'cad-path' && !p.closed) return null;
  if (shape.type === 'cad-arc') {
    const sweep = p.endAngle - p.startAngle;
    if (!(p.radius > 0 && sweep > 0 && sweep < 360)) throw new Error('area-invalid');
    return null;
  }
  if (shape.type === 'cad-ellipse' || shape.type === 'geo' && p.geo === 'ellipse' && !p.text?.trim()) {
    const native = shape.type === 'geo';
    const width = native ? Math.max(1, p.w) : p.w;
    const height = native ? Math.max(1, p.h + (p.growY ?? 0)) : p.h;
    const area = Math.PI * width * height / 4;
    if (!(width > 0 && height > 0) || !Number.isFinite(area)) throw new Error('area-invalid');
    return { area, approximate: false, work: 0 };
  }
  const closed = shapeCadLocalContours(editor, shape).filter(c => c.closed);
  if (!closed.length) return null;
  return polygonArea(closed, p.fillRule !== 'nonzero', tolerance, budget);
}

const cache = new WeakMap<Editor, WeakMap<object, { type: string; tolerance: number; value: ObjectArea | null }>>();

/** Enclosed area in square canvas units. Open contours are ignored. Holes
 * follow the object's fill rule; overlapping independent objects each count. */
export function measureCadSelectionArea(editor: Editor, settings: CadSettings | null) {
  const result = { area: 0, measured: 0, omitted: 0, approximate: false };
  const tolerance = settings ? 0.005 / cadMmPerPixel(settings) : 0.005;
  let remaining = MAX_REGION_WORK;
  let local = cache.get(editor);
  if (!local) { local = new WeakMap(); cache.set(editor, local); }
  for (const id of editor.getShapeAndDescendantIds([...editor.getSelectedShapeIds()])) {
    const shape = editor.getShape(id);
    if (!shape || shape.type === 'group') continue;
    try {
      if (cadShapeIsClipped(editor, shape) || cadShapeHasCuttingClip(shape) || cadShapeHasNonCuttingRaster(shape)) {
        result.omitted++;
        continue;
      }
      let entry = local.get(shape.props);
      if (!entry || entry.type !== shape.type || entry.tolerance !== tolerance) {
        const value = localArea(editor, shape, tolerance, remaining);
        entry = { type: shape.type, tolerance, value };
        local.set(shape.props, entry);
      }
      if (!entry.value) continue;
      if (entry.value.work > remaining) throw new Error('area-limit');
      remaining -= entry.value.work;
      result.measured++;
      result.area += entry.value.area;
      result.approximate ||= entry.value.approximate;
    } catch (error) {
      if (error instanceof AreaLimit) remaining = Math.max(0, remaining - error.work);
      result.omitted++;
    }
  }
  return result;
}
