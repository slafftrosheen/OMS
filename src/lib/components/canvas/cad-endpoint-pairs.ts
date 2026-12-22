import type { CadPoint } from './cad-settings';

/** Search nearby endpoints in their original index space. The visitor can
 * ignore pairs whose source contours are ineligible for a connection. */
export function visitNearbyEndpointPairs(
  points: readonly CadPoint[], tolerance: number,
  visit: (first: number, second: number, gap: number) => void,
  comparisonLimit = Infinity,
): boolean {
  const order = points.map((_, index) => index).sort((a, b) => points[a].x - points[b].x);
  for (let i = 0; i < order.length; i++) {
    const first = order[i], from = points[first];
    for (let j = i + 1; j < order.length; j++) {
      const second = order[j], to = points[second], dx = to.x - from.x;
      if (dx > tolerance) break;
      if (--comparisonLimit < 0) return false;
      const gap = Math.hypot(dx, to.y - from.y);
      if (gap <= tolerance) visit(first, second, gap);
    }
  }
  return true;
}
