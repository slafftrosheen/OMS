import type { Editor, TLShape, TLShapeId } from '@tldraw/tldraw';
import type { CadPoint } from './cad-settings';
import { cadShapeHasCuttingClip } from './cad-vector-clip';
import { cadSnapGeometry, nearSnapBounds } from './cad-snap-spans';

interface Bounds { minX: number; minY: number; maxX: number; maxY: number }
interface Entry { shape: TLShape; order: number }
type BoundedEntry = Entry & { bounds: Bounds };
type Branch = Bounds & ({ entries: BoundedEntry[] } | { left: Branch; right: Branch });

export function isCadSnapTarget(shape: TLShape) {
  return shape.opacity !== 0 && !['group', 'order-details', 'order-address', 'profile-7st', 'cad-dimension'].includes(shape.type) &&
    !cadShapeHasCuttingClip(shape);
}

export function isSnapEllipse(shape: TLShape) {
  return shape.type === 'cad-ellipse' || shape.type === 'cad-arc' ||
    shape.type === 'geo' && (shape.props as { geo?: string }).geo === 'ellipse';
}

/** Short arcs still offer their center. Native sampled page bounds can also
 * undershoot a rotated ellipse, so both search stages use its full envelope. */
export function snapEllipseFrame(shape: TLShape, matrix: ReturnType<Editor['getShapePageTransform']>) {
  const p = shape.props as Record<string, any>;
  const arc = shape.type === 'cad-arc', native = shape.type === 'geo';
  const rx = arc ? p.radius : (native ? Math.max(1, p.w) : p.w) / 2;
  const ry = arc ? p.radiusY ?? p.radius : (native ? Math.max(1, p.h + (p.growY ?? 0)) : p.h) / 2;
  const cx = arc ? 0 : rx, cy = arc ? 0 : ry, center = matrix.applyToPoint({ x: cx, y: cy });
  const rotation = matrix.rotation(), c = Math.cos(rotation), s = Math.sin(rotation);
  const w = Math.hypot(rx * c, ry * s), h = Math.hypot(rx * s, ry * c);
  return { cx, cy, rx, ry, center, rotation, minX: center.x - w, minY: center.y - h, maxX: center.x + w, maxY: center.y + h };
}

/** Sampled hit-test bounds can miss the tops of large or highly zoomed
 * curves. Cached control hulls contain every point of the rendered spline. */
export function curveSnapBounds(editor: Editor, shape: TLShape) {
  if (shape.type === 'cad-bezier' || shape.type === 'line' && (shape.props as { spline?: string }).spline === 'cubic')
    return cadSnapGeometry(editor, shape, editor.getShapePageTransform(shape));
  return editor.getShapePageBounds(shape);
}

function branch(entries: BoundedEntry[]): Branch {
  const bounds: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const { bounds: box } of entries) {
    bounds.minX = Math.min(bounds.minX, box.minX); bounds.minY = Math.min(bounds.minY, box.minY);
    bounds.maxX = Math.max(bounds.maxX, box.maxX); bounds.maxY = Math.max(bounds.maxY, box.maxY);
  }
  if (entries.length <= 16) return { ...bounds, entries };
  const alongX = bounds.maxX - bounds.minX >= bounds.maxY - bounds.minY;
  const center = ({ bounds: b }: BoundedEntry) => alongX ? b.minX + b.maxX : b.minY + b.maxY;
  entries.sort((a, b) => center(a) - center(b));
  const middle = Math.floor(entries.length / 2);
  return { ...bounds, left: branch(entries.slice(0, middle)), right: branch(entries.slice(middle)) };
}

/** The Pick gesture already monitors changes to fixed targets and their
 * ancestors. Build only on its first target query, never on a selection click.
 * Keep originals unindexed so switching between moving them and an Alt copy
 * never acquires their transient native drag position. */
export function pickSnapTargets(editor: Editor, shapes: TLShape[], originals: ReadonlySet<TLShapeId>) {
  let indexed = false, root: Branch | undefined;
  const dynamic: Entry[] = [];
  return (point: CadPoint, tolerance: number, excluded: ReadonlySet<TLShapeId>): TLShape[] => {
    if (shapes.length < 64) return shapes;
    if (!indexed) {
      const fixed: BoundedEntry[] = [];
      for (const [order, shape] of shapes.entries()) {
        if (!isCadSnapTarget(shape)) continue;
        if (originals.has(shape.id)) { dynamic.push({ shape, order }); continue; }
        const bounds = isSnapEllipse(shape) ? snapEllipseFrame(shape, editor.getShapePageTransform(shape)) : curveSnapBounds(editor, shape);
        if (bounds && Number.isFinite(bounds.minX) && Number.isFinite(bounds.minY) &&
            Number.isFinite(bounds.maxX) && Number.isFinite(bounds.maxY)) fixed.push({ shape, order, bounds });
        else dynamic.push({ shape, order });
      }
      if (fixed.length) root = branch(fixed);
      indexed = true;
    }
    const hits = dynamic.filter(entry => !excluded.has(entry.shape.id));
    function visit(node: Branch) {
      if (!nearSnapBounds(node, point, tolerance)) return;
      if ('entries' in node) {
        for (const entry of node.entries) if (nearSnapBounds(entry.bounds, point, tolerance) && !excluded.has(entry.shape.id)) hits.push(entry);
      } else { visit(node.left); visit(node.right); }
    }
    if (root) visit(root);
    // Equal-distance landmarks and bounded intersection pairs follow page order.
    return hits.sort((a, b) => a.order - b.order).map(entry => entry.shape);
  };
}
