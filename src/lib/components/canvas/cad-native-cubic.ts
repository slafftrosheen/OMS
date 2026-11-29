import type { CubicSpline2d, Editor, TLShape } from '@tldraw/tldraw';
import { CAD_CURVE_NODE_LIMIT, nodeAt, validContours, type CadContour } from './cad-curves';
import type { CadPoint } from './cad-settings';

/** A native line stores anchors. Its rendered geometry also supplies the control
 * points that determine the curve between them. */
export function nativeCubicContour(editor: Editor, shape: TLShape, transform: (point: CadPoint) => CadPoint): CadContour | null {
  const { segments } = editor.getShapeGeometry(shape) as CubicSpline2d;
  if (!segments?.length || segments.length >= CAD_CURVE_NODE_LIMIT) return null;
  const nodes = [nodeAt(transform(segments[0].a))];
  for (const segment of segments) {
    const previous = nodes[nodes.length - 1];
    const out = transform(segment.b), incoming = transform(segment.c), next = nodeAt(transform(segment.d));
    previous.outX = out.x - previous.x;
    previous.outY = out.y - previous.y;
    next.inX = incoming.x - next.x;
    next.inY = incoming.y - next.y;
    nodes.push(next);
  }
  const contour = { closed: false, nodes };
  return validContours([contour]) ? contour : null;
}
