import type { Box, Editor, TLShape } from '@tldraw/tldraw';
import { CAD_PROJECTION_LIMIT, getCadShapePageProjection, type CadProjectionRange } from './cad-projected-bounds';
import type { CadPoint } from './cad-settings';
import { drawingGuideLine, type DrawingGuide } from './drawing-guides';

export const PICK_BOX_ANCHORS = [
  [.5, .5, 'center'], [0, 0, 'start'], [1, 0, 'end'], [0, 1, 'start'], [1, 1, 'end'],
  [.5, 0, 'center'], [.5, 1, 'center'], [0, .5, 'start'], [1, .5, 'end'],
] as const;

type Anchor = 'start' | 'center' | 'end';
type AngleGuide = Extract<DrawingGuide, { axis: 'angle' }>;
type Target = { guide: AngleGuide; normal: CadPoint; stops: Array<{ anchor: Anchor; distance: number }> };
type Match = { guide: Pick<AngleGuide, 'id' | 'axis' | 'angle' | 'pivot'> & { anchor: Anchor }; delta: CadPoint };
const dot = (p: CadPoint, n: CadPoint) => p.x * n.x + p.y * n.y;

/** Take one immutable set of contact distances before native translation moves
 * any parent. Parallel guides share exact extrema. The entire drag snapshot
 * gets one geometry budget, including every child of every selected group. */
export function capturePickAngleSnap(editor: Editor, leaves: readonly TLShape[], bounds: Box, guides: readonly DrawingGuide[]) {
  const targets: Target[] = [], ranges = new Map<number, CadProjectionRange>();
  // An ordinary page-aligned rectangle already has nine useful, real targets.
  // Keep its corner and side handles, including when a parent cancels rotation.
  const only = leaves.length === 1 ? leaves[0] : undefined;
  const box = only && (only.type === 'image' || only.type === 'text' ||
    only.type === 'geo' && (only.props as { geo?: string }).geo === 'rectangle') &&
    guides.some(guide => guide.axis === 'angle') && Math.abs(Math.sin(2 * editor.getShapePageTransform(only).rotation())) < 1e-12;
  const budget = { remaining: box ? 0 : CAD_PROJECTION_LIMIT };

  function support(guide: AngleGuide, normal: CadPoint) {
    const cached = ranges.get(guide.angle);
    if (cached) return cached;
    if (!leaves.length || budget.remaining < leaves.length) return;
    let min = Infinity, max = -Infinity;
    for (const shape of leaves) {
      const range = getCadShapePageProjection(editor, shape, normal, budget);
      // A partial group range is unsafe. Unsupported artwork or a spent budget
      // uses the original box anchors for the entire selection.
      if (!range) { budget.remaining = 0; return; }
      min = Math.min(min, range.min);
      max = Math.max(max, range.max);
    }
    ranges.set(guide.angle, { min, max });
    ranges.set((guide.angle + 180) % 360, { min: -max, max: -min });
    return { min, max };
  }

  for (const guide of guides) {
    if (guide.axis !== 'angle') continue;
    const { normal } = drawingGuideLine(guide);
    const line = dot(guide.pivot, normal), range = support(guide, normal);
    const stops: Target['stops'] = range ? [
      { anchor: 'center', distance: line - dot(bounds.center, normal) },
      { anchor: 'start', distance: line - range.min },
      { anchor: 'end', distance: line - range.max },
    ] : PICK_BOX_ANCHORS.map(([x, y, anchor]) => ({
      anchor, distance: line - (bounds.x + x * bounds.w) * normal.x - (bounds.y + y * bounds.h) * normal.y,
    }));
    targets.push({ guide, normal, stops });
  }

  // Acquire on the raw pointer. Correct the native grid position only along
  // free axes, preserving Shift, straight guide and native object constraints.
  return (base: CadPoint, raw: CadPoint, canX: boolean, canY: boolean, tolerance: number): Match | undefined => {
    const query = { x: canX ? raw.x : base.x, y: canY ? raw.y : base.y };
    let winner: Match | undefined, nearest = tolerance;
    for (const { guide, normal, stops } of targets) {
      const nx = canX ? normal.x : 0, ny = canY ? normal.y : 0, weight = nx * nx + ny * ny;
      if (weight < 1e-10) continue;
      const length = Math.sqrt(weight), movement = dot(query, normal);
      for (const stop of stops) {
        const distance = Math.abs(stop.distance - movement) / length;
        if (distance <= nearest && (!winner || distance < nearest - 1e-10)) {
          nearest = distance;
          const amount = (stop.distance - dot(base, normal)) / weight;
          winner = { guide: { id: guide.id, axis: guide.axis, angle: guide.angle, pivot: guide.pivot, anchor: stop.anchor },
            delta: { x: nx * amount, y: ny * amount } };
        }
      }
    }
    return winner;
  };
}
