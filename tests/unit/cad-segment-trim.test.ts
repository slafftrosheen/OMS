import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { contourSegments, nodeAt, splitCubic, type CadContour } from '../../src/lib/components/canvas/cad-curves';
import { trimContourInterval, trimIntersections, trimSpan } from '../../src/lib/components/canvas/cad-segment-trim';

const path = (points: number[][], closed = false): CadContour => ({
  closed, nodes: points.map(([x, y]) => nodeAt({ x, y }))
});
const spans = (contour: CadContour) => Array.from(contourSegments(contour), trimSpan);
const crossing = (x: number) => spans(path([[x, -20], [x, 20]]))[0];
const coordinates = (contour: CadContour) => contour.nodes.map(({ x, y }) => [x, y]);

describe('virtual segment trim', () => {
  it('finds bounds across authored nodes and retains both disconnected tails', () => {
    const target = path([[0, 0], [40, 0], [100, 0]]);
    const segments = spans(target);
    const contacts = trimIntersections(segments, [...segments, crossing(20), crossing(75)], false);
    const result = trimContourInterval(target, contacts, 1)!;
    assert.deepEqual(coordinates(result.removed), [[20, 0], [40, 0], [75, 0]]);
    assert.deepEqual(result.retained.map(coordinates), [[[0, 0], [20, 0]], [[75, 0], [100, 0]]]);
    assert.deepEqual(trimContourInterval(target, contacts, 0.1)!.retained.map(coordinates), [[[20, 0], [40, 0], [100, 0]]]);
  });

  it('wraps a closed contour at its seam without introducing a straight closing edge', () => {
    const target = path([[0, 0], [80, 0], [80, 60], [0, 60]], true);
    const segments = spans(target);
    const guide = spans(path([[20, -20], [20, 80]]))[0];
    const contacts = trimIntersections(segments, [...segments, guide], true);
    const result = trimContourInterval(target, contacts, 0)!;
    assert.deepEqual(coordinates(result.removed), [[20, 60], [0, 60], [0, 0], [20, 0]]);
    assert.deepEqual(result.retained.map(coordinates), [[[20, 0], [80, 0], [80, 60], [20, 60]]]);
    assert.equal(result.retained[0].closed, false);
    assert.equal(trimContourInterval(target, contacts, contacts[0]), null);
  });

  it('preserves both retained cubic subspans at the true intersections', () => {
    const target = path([[0, 0], [100, 0]]);
    Object.assign(target.nodes[0], { outX: 100 / 3, outY: 40 });
    Object.assign(target.nodes[1], { inX: -100 / 3, inY: 40 });
    const targetSpans = spans(target);
    const guide = (x: number) => spans(path([[x, -50], [x, 50]]))[0];
    const contacts = trimIntersections(targetSpans, [...targetSpans, guide(25), guide(75)], false);
    const result = trimContourInterval(target, contacts, 0.5)!;
    const remaining = result.retained.flatMap(contour => [...contourSegments(contour)]);
    const expected = [splitCubic(targetSpans[0].points, 0.25)[0], splitCubic(targetSpans[0].points, 0.75)[1]];
    for (let i = 0; i < 2; i++) for (let j = 0; j < 4; j++) {
      assert.ok(Math.hypot(remaining[i][j].x - expected[i][j].x, remaining[i][j].y - expected[i][j].y) < 1e-10);
    }
  });

  it('uses the exact rotated ellipse boundary and respects visible arc sweeps', () => {
    const target = path([[-80, 0], [80, 0]]);
    const targetSpans = spans(target);
    const ellipse = { center: { x: 0, y: 0 }, rx: 30, ry: 15, rotation: Math.PI / 4, start: 0, end: 360 };
    const bounds = { minX: -30, maxX: 30, minY: -30, maxY: 30 };
    const contacts = trimIntersections(targetSpans, [...targetSpans, { ellipse, bounds }], false);
    assert.equal(contacts.length, 2);
    const expected = 1 / Math.sqrt(0.5 / 30 ** 2 + 0.5 / 15 ** 2);
    const result = trimContourInterval(target, contacts, 0.5)!;
    assert.ok(Math.abs(result.removed.nodes[0].x + expected) < 1e-10);
    assert.ok(Math.abs(result.removed.nodes[1].x - expected) < 1e-10);
    const arc = { ...ellipse, start: 0, end: 180 };
    assert.equal(trimIntersections(targetSpans, [...targetSpans, { ellipse: arc, bounds }], false).length, 1);
  });

  it('finds a self-crossing in an open cubic without using flattened edges', () => {
    const target = path([[0, 0], [100, 0]]);
    Object.assign(target.nodes[0], { outX: 160, outY: 100 });
    Object.assign(target.nodes[1], { inX: -160, inY: 100 });
    const segments = spans(target);
    const contacts = trimIntersections(segments, segments, false);
    assert.equal(contacts.length, 2);
    const result = trimContourInterval(target, contacts, 0.5)!;
    const [a, b] = result.removed.nodes;
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-8);
    assert.equal(result.retained.length, 2);
  });

  it('ignores ordinary joins and collinear overlaps', () => {
    const target = path([[0, 0], [50, 0], [50, 50]]);
    const segments = spans(target);
    const overlay = spans(path([[10, 0], [30, 0]]))[0];
    assert.deepEqual(trimIntersections(segments, [...segments, overlay], false), []);
    assert.equal(trimContourInterval(target, [], 0.5), null);
  });
});
