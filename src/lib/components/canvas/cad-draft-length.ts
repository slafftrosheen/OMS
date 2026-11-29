import { cubicLength } from './cad-curve-length';
import { cubicPoints, type CadBezierNode } from './cad-curves';
import type { CadPoint } from './cad-settings';

export function polylineDraftLength(points: readonly CadPoint[], closed: boolean): number {
  let length = 0;
  for (let index = 1; index < points.length; index++) {
    length += Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y);
  }
  if (closed && points.length > 1) {
    const first = points[0], last = points[points.length - 1];
    length += Math.hypot(first.x - last.x, first.y - last.y);
  }
  return length;
}

/** Construction appends immutable nodes and replaces the last node on a handle drag.
 * Earlier spans keep their integrals as the pointer moves. A removed node can be collected. */
export function createDraftCurveMeasure() {
  const edges = new WeakMap<CadBezierNode, { from: CadBezierNode; tolerance: number; length: number }>();
  return (nodes: readonly CadBezierNode[], tolerance: number) => {
    if (nodes.length < 2) return null;
    // A power-of-two bucket keeps the total error within tolerance without invalidating
    // every span when just one more anchor is added.
    const spanTolerance = tolerance / 2 ** Math.ceil(Math.log2(nodes.length - 1));
    const budget = { remaining: 16000 };
    let total = 0, last = 0, approximate = false;
    for (let i = 1; i < nodes.length; i++) {
      const a = nodes[i - 1], b = nodes[i];
      if (a.outX || a.outY || b.inX || b.inY) {
        approximate = true;
        const saved = edges.get(b);
        if (saved?.from === a && saved.tolerance <= spanTolerance) last = saved.length;
        else {
          last = cubicLength(cubicPoints(a, b), spanTolerance, budget);
          edges.set(b, { from: a, tolerance: spanTolerance, length: last });
        }
      } else last = Math.hypot(b.x - a.x, b.y - a.y);
      total += last;
    }
    return { total, approximate };
  };
}
