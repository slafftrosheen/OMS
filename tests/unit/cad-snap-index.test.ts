import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import type { Editor, TLShape } from '@tldraw/tldraw';
import { findCadSnap } from '../../src/lib/components/canvas/cad-snap';
import { nodeAt, type CadContour } from '../../src/lib/components/canvas/cad-curves';
import type { CadPoint } from '../../src/lib/components/canvas/cad-settings';

function scene(contours: CadContour[]) {
  const curve = { id: 'shape:curve', type: 'cad-bezier', opacity: 1, meta: {}, props: { contours } };
  const state = { pose: { x: 0, y: 0, angle: 0 }, projections: 0, targets: { endpoints: true, midpoints: true, intersections: true } };
  let shape = curve;
  const matrix = {
    rotation: () => state.pose.angle,
    applyToPoint(p: CadPoint) {
      state.projections++;
      const { x, y, angle } = state.pose, c = Math.cos(angle), s = Math.sin(angle);
      return { x: x + c * p.x - s * p.y, y: y + s * p.x + c * p.y };
    },
  };
  const editor = {
    inputs: { ctrlKey: false }, user: { getIsSnapMode: () => true },
    getZoomLevel: () => 1, getCurrentPage: () => ({ meta: { omsCadSnap: state.targets } }),
    getShapePageBounds: () => undefined, getShapePageTransform: () => matrix, getCurrentPageShapesSorted: () => [shape],
  } as unknown as Editor;
  return { state, editor, matrix, edit(next: CadContour[]) { shape = { ...shape, props: { contours: next } }; } };
}

describe('repeated geometric snapping', () => {
  it('reuses dense imported geometry at a fixed pose and respects source filters and edited group transforms', () => {
    const nodes = Array.from({ length: 2049 }, (_, i) => ({ ...nodeAt({ x: i * 30, y: (i % 2) * 10 }), outX: 8, outY: 6, inX: -8, inY: 6 }));
    const { state, editor, matrix, edit } = scene([{ closed: false, nodes }]);
    const snap = (p: CadPoint) => findCadSnap(editor, p, null);
    const first = nodes[10];
    assert.deepEqual(snap(first), { kind: 'endpoints', point: { x: first.x, y: first.y } });
    const atStart = state.projections;
    for (let index = 11; index < 111; index++) {
      const { x, y } = nodes[index];
      assert.deepEqual(snap({ x: x + .1, y }), { kind: 'endpoints', point: { x, y } });
    }
    assert.ok(state.projections - atStart < 1000, 'warm pointer queries must only project nearby geometry');
    state.pose = { x: 53, y: 22, angle: .6 };
    const changed = matrix.applyToPoint(nodes[10]);
    assert.deepEqual(snap(changed), { kind: 'endpoints', point: changed });
    const filtered = findCadSnap(editor, changed, null, null, { onlyIds: new Set(), settings: { page: false, guidelines: false, grid: false } });
    assert.equal(filtered, null);
    state.targets.endpoints = false;
    assert.equal(snap(changed)?.kind, 'intersections');
    state.targets.intersections = false;
    assert.equal(snap(changed)?.kind, 'nearest');
    state.targets.endpoints = true;
    edit([{ closed: false, nodes: [nodeAt({ x: 40, y: 20 }), nodeAt({ x: 60, y: 40 })] }]);
    assert.equal(snap(changed)?.kind === 'endpoints', false);
    assert.equal(snap(matrix.applyToPoint({ x: 40, y: 20 }))?.kind, 'endpoints');
  });

  it('defers ellipse fallback projection while a landmark wins', () => {
    const { editor, state } = scene([]);
    editor.getCurrentPageShapesSorted = () => [{ id: 'shape:ellipse', type: 'cad-ellipse', opacity: 1, meta: {}, props: { w: 100, h: 60 } } as TLShape];
    const hit = findCadSnap(editor, { x: 101, y: 30 }, null);
    assert.deepEqual(hit, { point: { x: 100, y: 30 }, kind: 'quadrants' });
    assert.ok(state.projections < 15, 'a nearby quadrant should avoid the numerical edge projection');
    const edge = findCadSnap(editor, { x: 86, y: 51 }, null);
    assert.equal(edge?.kind, 'nearest');
    assert.ok(Math.abs(((edge!.point.x - 50) / 50) ** 2 + ((edge!.point.y - 30) / 30) ** 2 - 1) < 1e-8);
  });
});
