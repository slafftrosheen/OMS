import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { containmentDepths, entityEndpoints, optimiseCutOrder, rapidTravel } from '../../src/lib/components/canvas/cad-cut-order';
import { nodeAt } from '../../src/lib/components/canvas/cad-curves';
import { buildDxfPreview } from '../../src/lib/components/canvas/cad-dxf-preview';
import type { DxfEntity } from '../../src/lib/components/canvas/cad-dxf';

const rect = (x: number, y: number, w: number, h: number, productionLayer?: string): DxfEntity =>
  ({ type: 'polyline', closed: true, points: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], ...(productionLayer ? { productionLayer } : {}) });
const hole = (x: number, y: number, r = 5): DxfEntity => ({ type: 'circle', center: { x, y }, radius: r });

describe('cut order', () => {
  it('finds start and end points for every entity type', () => {
    assert.deepEqual(entityEndpoints(rect(0, 0, 10, 10)), { start: { x: 0, y: 0 }, end: { x: 0, y: 0 } });
    assert.deepEqual(entityEndpoints({ type: 'polyline', closed: false, points: [{ x: 0, y: 0 }, { x: 5, y: 0 }] }).end, { x: 5, y: 0 });
    const arc = entityEndpoints({ type: 'arc', center: { x: 0, y: 0 }, radius: 10, start: 0, end: 90 });
    assert.ok(Math.abs(arc.start.x - 10) < 1e-9 && Math.abs(arc.end.y - 10) < 1e-9);
    assert.deepEqual(entityEndpoints(hole(3, 4, 2)).start, { x: 5, y: 4 });
  });
  it('counts how many closed outlines hold each contour', () => {
    const depths = containmentDepths([rect(0, 0, 100, 100), rect(10, 10, 50, 50), hole(30, 30), hole(80, 80)]);
    assert.deepEqual(depths, [0, 1, 2, 1]);
  });
  it('cuts holes before the outline around them, and engraving first', () => {
    const outline = rect(0, 0, 100, 100, 'OMS_JOB_CUT');
    const engrave: DxfEntity = { type: 'polyline', closed: false, points: [{ x: 20, y: 90 }, { x: 80, y: 90 }], productionLayer: 'OMS_JOB_ENGRAVE' };
    const result = optimiseCutOrder([outline, hole(20, 20), hole(80, 20), engrave]);
    assert.equal(result.entities[0], engrave);
    assert.equal(result.entities[result.entities.length - 1], outline);
    assert.ok(result.reordered);
  });
  it('shortens rapid travel between scattered parts', () => {
    // Four parts in a row, drawn in a zig-zag order.
    const parts = [rect(0, 0, 10, 10), rect(300, 0, 10, 10), rect(100, 0, 10, 10), rect(200, 0, 10, 10)];
    const result = optimiseCutOrder(parts);
    assert.ok(result.after < result.before, `${result.after} < ${result.before}`);
    assert.deepEqual(result.entities.map(e => (e as any).points[0].x), [0, 100, 200, 300]);
    assert.equal(rapidTravel(result.entities, { x: 0, y: 0 }), 300);
  });
  it('uses the original production name when the DXF layer was sanitised', () => {
    const outline = rect(0, 0, 100, 100, 'OMS_JOB_CUT');
    const engrave = { ...hole(150, 150), productionLayer: 'OMS_JOB_LAYER' };
    const result = optimiseCutOrder([outline, engrave], undefined, new Map([['OMS_JOB_LAYER', 'Гравировка']]));
    assert.equal(result.entities[0], engrave);
  });
  it('is repeatable and leaves tiny jobs alone', () => {
    const parts = [rect(50, 0, 10, 10), rect(0, 0, 10, 10), hole(5, 5, 2)];
    assert.deepEqual(optimiseCutOrder(parts).entities, optimiseCutOrder(parts).entities);
    const single = optimiseCutOrder([rect(0, 0, 1, 1)]);
    assert.equal(single.reordered, false);
  });
  it('draws the tool travel in the preview in file order', () => {
    const entries = [rect(0, 0, 10, 10), rect(100, 0, 10, 10)].map(entity => ({ entity, layer: { name: 'OMS_CLOSED' } }));
    const preview = buildDxfPreview(entries, { minX: 0, minY: 0, maxX: 110, maxY: 10 });
    assert.equal(preview.travel?.moves, 1);
    assert.deepEqual(preview.travel?.start, { x: 0, y: 10 });
    assert.match(preview.travel!.path, /^M0,10 L100,10$/);
  });
});

describe('cut order · part by part', () => {
  it('finishes each part (holes, then its outline) before the next and starts outlines at the nearest corner', () => {
    const plate = (x: number) => [rect(x, 0, 300, 200), hole(x + 25, 25), hole(x + 275, 25), hole(x + 25, 175), hole(x + 275, 175)];
    const drawing = [...plate(0), ...plate(700), ...plate(350)];
    const result = optimiseCutOrder(drawing);
    const kinds = result.entities.map(e => e.type);
    assert.deepEqual(kinds, ['circle', 'circle', 'circle', 'circle', 'polyline', 'circle', 'circle', 'circle', 'circle', 'polyline', 'circle', 'circle', 'circle', 'circle', 'polyline']);
    assert.ok(result.after < result.before);
    // Outlines keep their shape: same vertices, rotated start.
    const outline = result.entities[4] as Extract<DxfEntity, { type: 'polyline' }>;
    assert.equal(outline.points.length, 4);
    assert.ok(outline.points.some(p => p.x === 0 && p.y === 0));
  });
  it('keeps holes first even when the drawing order was shorter', () => {
    const outline = rect(0, 0, 100, 100), inner = hole(99 - 5, 50, 4);
    const result = optimiseCutOrder([outline, inner]);
    assert.equal(result.entities[0], inner);
  });
});

describe('geometric containment for cut order', () => {
  const panel: DxfEntity = { type: 'polyline', closed: true, points: [
    { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 70, y: 100 },
    { x: 70, y: 30 }, { x: 30, y: 30 }, { x: 30, y: 100 }, { x: 0, y: 100 },
  ] };

  it('distinguishes a hole from a part in the notch and a path crossing the notch', () => {
    const inner = hole(15, 60), separate = hole(50, 70);
    const across: DxfEntity = { type: 'polyline', closed: false, points: [{ x: 20, y: 60 }, { x: 80, y: 60 }] };
    assert.deepEqual(containmentDepths([panel, inner, separate, across]), [0, 1, 0, 0]);
    const ordered = optimiseCutOrder([panel, inner, separate], { x: 20, y: 60 }).entities;
    assert.deepEqual(ordered.slice(0, 2).map(entity => entity.type), ['circle', 'polyline']);
    assert.equal(ordered[0], inner);
    assert.equal(ordered[2], separate);
  });

  it('uses the visible arc extent and excludes touching conic boundaries', () => {
    const outline = rect(70, 60, 45, 50);
    const arc: DxfEntity = { type: 'arc', center: { x: 50, y: 50 }, radius: 60, start: 20, end: 60 };
    assert.deepEqual(containmentDepths([outline, arc]), [0, 1]);
    const circle = hole(0, 0, 10), touching = hole(3, 4, 5), corner = hole(8, 8, 0.5);
    assert.deepEqual(containmentDepths([circle, touching, corner, hole(-2, -2, 1)]), [0, 0, 0, 1]);
  });

  it('rotates a Bézier boundary with the same containment result', () => {
    assert.equal(panel.type, 'polyline');
    const angle = Math.PI / 8;
    const rotate = (p: { x: number; y: number }) => ({
      x: 500 + Math.cos(angle) * p.x - Math.sin(angle) * p.y,
      y: -70 + Math.sin(angle) * p.x + Math.cos(angle) * p.y,
    });
    const spline: DxfEntity = { type: 'spline', contour: { closed: true, nodes: panel.points.map(rotate).map(nodeAt) } };
    // This bowed cubic occupies extra material above the bottom edge.
    spline.contour.nodes[0].outY = -20;
    spline.contour.nodes[1].inY = -20;
    const inside = rotate({ x: 15, y: 60 }), outside = rotate({ x: 50, y: 70 });
    assert.deepEqual(containmentDepths([spline, hole(inside.x, inside.y), hole(outside.x, outside.y)]), [0, 1, 0]);
  });

  it('preserves the input order when a crowded nesting scan runs out of budget', () => {
    const drawing = Array.from({ length: 600 }, (_, i) => hole(0, 0, i + 1));
    const review = optimiseCutOrder(drawing);
    assert.equal(review.nestingIncomplete, true);
    assert.equal(review.reordered, false);
    assert.deepEqual(review.entities, drawing);
  });
});
