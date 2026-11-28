import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import type { Editor, TLShape, TLShapeId } from '@tldraw/tldraw';
import { pickSnapTargets } from '../../src/lib/components/canvas/cad-snap-targets';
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
  it('narrows dense sheets before the precise solver with the same result as a full page query', () => {
    const shapes = Array.from({ length: 2000 }, (_, index) => ({
      id: `shape:${index}`, type: 'cad-path', opacity: 1, meta: {}, x: index % 40 * 80, y: Math.floor(index / 40) * 80,
      props: { closed: false, points: [{ x: 0, y: 0 }, { x: 40, y: 20 }] }
    })) as unknown as TLShape[];
    let boundsReads = 0, maskReads = 0;
    const editor = {
      inputs: { ctrlKey: false }, user: { getIsSnapMode: () => true }, getZoomLevel: () => 1,
      getShapeMask: () => { maskReads++; return null; },
      getCurrentPage: () => ({ meta: { omsCadSnap: { centers: false, grid: false, page: false, guidelines: false } } }),
      getCurrentPageShapesSorted: () => shapes,
      getShapePageBounds: (s: TLShape) => { boundsReads++; return { minX: s.x, maxX: s.x + 40, minY: s.y, maxY: s.y + 20 }; },
      getShapePageTransform: (s: TLShape) => ({ rotation: () => 0, applyToPoint: (p: CadPoint) => ({ x: p.x + s.x, y: p.y + s.y }) })
    } as unknown as Editor;
    const excluded = new Set<TLShapeId>(), targets = pickSnapTargets(editor, shapes, excluded);
    assert.equal(boundsReads, 0, 'selecting without dragging should not build an index');
    const probes = Array.from({ length: 100 }, (_, i) => {
      const s = shapes[i * 19];
      return { x: s.x + (i % 2 ? 38 : 1), y: s.y + (i % 2 ? 22 : 2) };
    });
    const full = probes.map(point => findCadSnap(editor, point, null));
    assert.ok(full.every(hit => hit?.kind === 'endpoints'));
    const fullReads = maskReads;
    boundsReads = maskReads = 0;
    const indexed = probes.map(point => findCadSnap(editor, point, null, null, { shapes: targets(point, 8, excluded) }));
    assert.deepEqual(indexed, full);
    assert.equal(maskReads, probes.length);
    assert.ok(boundsReads <= shapes.length + probes.length);
    assert.equal(fullReads, shapes.length * probes.length);
  });

  it('keeps page-order ties, unbounded candidates, original objects and the full analytic envelope', () => {
    const shape = (id: string, type = 'cad-path', props = {}) =>
      ({ id: 'shape:' + id, type, props, meta: {}, opacity: 1 } as unknown as TLShape);
    const arc = shape('arc', 'cad-arc', { radius: 50, startAngle: 0, endAngle: 10 });
    const ellipse = shape('ellipse', 'cad-ellipse', { w: 100, h: 20 });
    const original = shape('original'), first = shape('first'), next = shape('next'), unknown = shape('unknown');
    const shapes = [original, first, arc, unknown, ellipse, next, ...Array.from({ length: 80 }, (_, i) => shape(String(i)))];
    const editor = {
      getShapePageBounds: (s: TLShape) => {
        if (s === arc || s === ellipse || s === original) throw Error('unsafe static bounds');
        if (s === unknown) return;
        const offset = s === first || s === next ? 0 : 1000;
        return { minX: offset, maxX: offset + 5, minY: offset, maxY: offset + 5 };
      },
      getShapePageTransform: (s: TLShape) => {
        const angle = s === ellipse ? Math.PI / 4 : 0, c = Math.cos(angle), sin = Math.sin(angle);
        return { rotation: () => angle, applyToPoint: (p: CadPoint) => ({ x: c * p.x - sin * p.y, y: sin * p.x + c * p.y }) };
      }
    } as unknown as Editor;
    const originals = new Set([original.id]), targets = pickSnapTargets(editor, shapes, originals);
    assert.deepEqual(targets({ x: 2, y: 2 }, 8, originals), [first, arc, unknown, ellipse, next]);
    assert.deepEqual(targets({ x: 2, y: 2 }, 8, new Set()), [original, first, arc, unknown, ellipse, next]);
    // The rotated ellipse extends beyond the native sampled hull. The arc's
    // center is valid even though its ten-degree sweep is on the far right.
    assert.deepEqual(targets({ x: 64, y: 43 }, 1, originals), [unknown, ellipse]);
  });

});
