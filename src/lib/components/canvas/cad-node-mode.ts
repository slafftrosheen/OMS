import type { CadBezierNode, CadContour, CadNodeMode } from './cad-curves';
import type { NodeIndex } from './cad-node-topology';

export const cadNodeModes = ['corner', 'smooth', 'symmetric'] as const;

/** A collapsed control can belong to a cubic. Look at its other endpoint
 * before mirroring across this anchor, including across a closed seam. */
function canMirror(contour: CadContour, index: number, node: CadBezierNode): boolean {
  const { nodes, closed } = contour;
  const incoming = !!(node.inX || node.inY), outgoing = !!(node.outX || node.outY);
  if (incoming === outgoing) return true;
  if (outgoing) {
    const previous = nodes[index - 1] ?? (closed ? nodes.at(-1) : undefined);
    return !previous || !!(previous.outX || previous.outY);
  }
  const next = nodes[index + 1] ?? (closed ? nodes[0] : undefined);
  return !next || !!(next.inX || next.inY);
}

export function cadNodeModeState(contours: CadContour[], selected: readonly NodeIndex[]) {
  const counts = { corner: 0, smooth: 0, symmetric: 0 };
  let mirror = true;
  for (const { contourIndex, nodeIndex } of selected) {
    const contour = contours[contourIndex], node = contour?.nodes[nodeIndex];
    if (!node) return null;
    counts[node.mode]++;
    if (!canMirror(contour, nodeIndex, node)) mirror = false;
  }
  return selected.length ? { counts, mirror, total: selected.length } : null;
}

/** All vectors are anchor-relative. Explicit edits drive from the edited
 * side, even when it collapses. Mode changes prefer the outgoing tangent. */
export function constrainCadNode(
  contour: CadContour, index: number, node: CadBezierNode, edited?: 'in' | 'out'
): CadBezierNode | null {
  if (node.mode === 'corner') return node;
  const incoming = edited ? edited === 'in' : !(node.outX || node.outY);
  const x = incoming ? node.inX : node.outX, y = incoming ? node.inY : node.outY;
  const length = Math.hypot(x, y);
  if (node.mode === 'smooth' && !length) return node;
  if (node.mode === 'symmetric' && length && !canMirror(contour, index, node)) return null;
  const opposite = incoming ? Math.hypot(node.outX, node.outY) : Math.hypot(node.inX, node.inY);
  const ratio = node.mode === 'symmetric' ? 1 : opposite / length;
  const dx = x && ratio ? -x * ratio : 0, dy = y && ratio ? -y * ratio : 0;
  return incoming ? { ...node, outX: dx, outY: dy } : { ...node, inX: dx, inY: dy };
}
