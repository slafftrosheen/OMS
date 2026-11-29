import type { CubicSpline2d, Editor, TLShape } from '@tldraw/tldraw';
import { getCadShapePageBounds } from './cad-bounds';
import { contourSegments, type CadContour } from './cad-curves';
import type { CadPoint } from './cad-settings';

interface Bounds { minX: number; minY: number; maxX: number; maxY: number }
interface Span extends Bounds {
  points: CadPoint[];
  localCurve?: CadPoint[];
  midpoint?: CadPoint;
}
interface Block extends Bounds { spans: Span[] }
interface SnapGeometry extends Bounds {
  blocks: Block[];
  origin: CadPoint;
  rotation: number;
  center?: CadPoint;
}
const cache = new WeakMap<TLShape, SnapGeometry>();
const blank = (): Bounds => ({ minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
function extend(box: Bounds, p: CadPoint) {
  box.minX = Math.min(box.minX, p.x); box.maxX = Math.max(box.maxX, p.x);
  box.minY = Math.min(box.minY, p.y); box.maxY = Math.max(box.maxY, p.y);
}
export function nearSnapBounds(bounds: Bounds, point: CadPoint, tolerance: number): boolean {
  return point.x >= bounds.minX - tolerance && point.x <= bounds.maxX + tolerance &&
    point.y >= bounds.minY - tolerance && point.y <= bounds.maxY + tolerance;
}

/** A parent group can move without replacing its child's immutable record.
 * Compare the complete rigid page pose before reusing world-space controls. */
export function cadSnapGeometry(editor: Editor, shape: TLShape, transform: ReturnType<Editor['getShapePageTransform']>) {
  const origin = transform.applyToPoint({ x: 0, y: 0 }), rotation = transform.rotation();
  const previous = cache.get(shape);
  if (previous && previous.origin.x === origin.x && previous.origin.y === origin.y && previous.rotation === rotation) return previous;
  const result: SnapGeometry = { ...blank(), origin, rotation, blocks: [] };
  let block: Block | undefined;
  const add = (local: CadPoint[], curved: boolean) => {
    if (!block || block.spans.length === 16) {
      block = { ...blank(), spans: [] };
      result.blocks.push(block);
    }
    const points = local.map(p => transform.applyToPoint(p));
    const span: Span = { ...blank(), points, localCurve: curved ? local : undefined };
    for (const p of points) { extend(span, p); extend(block, p); extend(result, p); }
    block.spans.push(span);
  };
  if (shape.type === 'cad-bezier') {
    for (const contour of (shape.props as { contours: CadContour[] }).contours) {
      for (const local of contourSegments(contour)) {
        const [a, b, c, d] = local;
        const straight = Math.hypot(a.x - b.x, a.y - b.y) < 1e-9 && Math.hypot(c.x - d.x, c.y - d.y) < 1e-9;
        add(straight ? [a, d] : local, !straight);
      }
    }
  } else if (shape.type === 'line') {
    for (const { a, b, c, d } of (editor.getShapeGeometry(shape) as CubicSpline2d).segments) add([a, b, c, d], true);
  } else {
    const { points, closed } = shape.props as { points: CadPoint[]; closed: boolean };
    for (let i = 0; i < points.length - (closed ? 0 : 1); i++) add([points[i], points[(i + 1) % points.length]], false);
  }
  cache.set(shape, result);
  return result;
}

export function cadSnapCenter(editor: Editor, shape: TLShape, geometry: SnapGeometry) {
  return geometry.center ??= getCadShapePageBounds(editor, shape)?.center;
}

/** Contiguous blocks reject distant geometry cheaply without changing which
 * segments enter the bounded intersection solvers first. */
export function* nearbyCadSpans(geometry: SnapGeometry, point: CadPoint, tolerance: number) {
  for (const block of geometry.blocks) if (nearSnapBounds(block, point, tolerance)) {
    for (const span of block.spans) if (nearSnapBounds(span, point, tolerance)) yield span;
  }
}
