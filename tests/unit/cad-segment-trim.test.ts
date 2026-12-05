import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { contourSegments, nodeAt, splitCubic, type CadContour } from '../../src/lib/components/canvas/cad-curves';
import { circularTrimIntersections, circularTrimPosition, trimCircularInterval, trimContourInterval, trimIntersections, trimSpan } from '../../src/lib/components/canvas/cad-segment-trim';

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

describe('virtual trim of circular geometry', () => {
  const circle = { center: { x: 0, y: 0 }, rx: 60, ry: 60, rotation: 0, start: 0, end: 360 };
  const bounds = { minX: -60, minY: -60, maxX: 60, maxY: 60 };
  const chord = (x: number) => spans(path([[x, -100], [x, 100]]))[0];
  const arcAt = (angle: number, rotation = 0) => {
    const radians = angle * Math.PI / 180 - rotation;
    return { x: 60 * Math.cos(radians), y: -60 * Math.sin(radians) };
  };
  const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`);

  it('cuts across the circle seam and keeps one arc with the original radius', () => {
    const contacts = circularTrimIntersections({ bounds, ellipse: circle }, [chord(30), chord(30)]);
    assert.equal(contacts.length, 2);
    near(contacts[0], 60);
    near(contacts[1], 300);
    const result = trimCircularInterval(circle, contacts, 0)!;
    assert.equal(result.retained.length, 1);
    assert.equal(result.retained[0].radius, 60);
    near(result.retained[0].startAngle, 60);
    near(result.retained[0].endAngle, 300);
    near(result.removed.startAngle, 300);
    near(result.removed.endAngle, 420);
    assert.equal(trimCircularInterval(circle, contacts, contacts[0]), null);
  });

  it('splits an open rotated and wrapped sweep between exact ellipse contacts', () => {
    const arc = { ...circle, start: 330, end: 540, rotation: Math.PI / 6 };
    const reference = { ...circle, rx: 120, ry: 30, rotation: arc.rotation };
    const contacts = circularTrimIntersections({ bounds, ellipse: arc }, [
      { bounds: { minX: -120, minY: -120, maxX: 120, maxY: 120 }, ellipse: reference },
    ]);
    const first = Math.asin(Math.sqrt((1 / 60 ** 2 - 1 / 120 ** 2) / (1 / 30 ** 2 - 1 / 120 ** 2))) * 180 / Math.PI;
    assert.equal(contacts.length, 3);
    near(contacts[0], 30 - first);
    near(contacts[1], 30 + first);
    near(contacts[2], 210 - first);
    const position = circularTrimPosition(arc, arcAt(90, arc.rotation));
    const result = trimCircularInterval(arc, contacts, position)!;
    near(result.removed.startAngle, first);
    near(result.removed.endAngle, 180 - first);
    assert.equal(result.retained.length, 2);
    assert.equal(result.retained[0].startAngle, 330);
    near(result.retained[0].endAngle, 360 + first);
    near(result.retained[1].startAngle, 180 - first);
    near(result.retained[1].endAngle, 180);
  });

  it('accepts a measured Bézier crossing and an arc endpoint, and refuses a single circle tangency', () => {
    const arc = { ...circle, end: 180 };
    const curve = path([[30, -110], [30, 0]]);
    Object.assign(curve.nodes[0], { outY: 35 });
    Object.assign(curve.nodes[1], { inY: -15 });
    const contacts = circularTrimIntersections({ bounds, ellipse: arc }, spans(curve));
    assert.equal(contacts.length, 1);
    near(contacts[0], 60);
    const result = trimCircularInterval(arc, contacts, 25)!;
    near(result.removed.startAngle, 0);
    near(result.removed.endAngle, 60);
    assert.equal(result.retained[0].endAngle, 180);
    const tangent = circularTrimIntersections({ bounds, ellipse: circle }, [chord(60)]);
    assert.deepEqual(tangent, [0]);
    assert.equal(trimCircularInterval(circle, tangent, 30), null);
  });
});
