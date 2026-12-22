import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { arcContour, nodeAt } from '../../src/lib/components/canvas/cad-curves';
import { layoutPathCopies, type PathRepeatOptions } from '../../src/lib/components/canvas/cad-path-repeat-layout';

const line = { closed: false, nodes: [{ x: 0, y: 0 }, { x: 100, y: 0 }].map(nodeAt) };
const square = { closed: true, nodes: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }, { x: 0, y: 50 }].map(nodeAt) };
const defaults = { startInset: 0, endInset: 0, offset: 0, reverse: false, followTangent: false };
const layout = (guide = line, options: PathRepeatOptions = { ...defaults, mode: 'count', count: 5 }) => {
  const result = layoutPathCopies(guide, options, 0.005);
  assert.ok(typeof result !== 'string', String(result));
  return result;
};

describe('repeat along path spacing', () => {
  it('places both endpoints and spaces copies by length, rather than Bézier parameter', () => {
    const result = layout();
    assert.deepEqual(result.positions.map(p => p.center.x), [0, 25, 50, 75, 100]);
    assert.equal(result.pitch, 25);
    assert.equal(layout(line, { ...defaults, mode: 'count', count: 1 }).positions[0].center.x, 50);
  });

  it('reverses an open guide and offsets to the left of travel', () => {
    const result = layout(line, { ...defaults, mode: 'pitch', pitch: 20, startInset: 10, endInset: 15, offset: 5, reverse: true, followTangent: true });
    assert.deepEqual(result.positions.map(p => p.center), [{ x: 90, y: 5 }, { x: 70, y: 5 }, { x: 50, y: 5 }, { x: 30, y: 5 }]);
    assert.ok(result.positions.every(p => p.angle === Math.PI));
  });

  it('does not place two copies at a closed guide seam', () => {
    const expected = square.nodes.map(({ x, y }) => ({ x, y }));
    assert.deepEqual(layout(square, { ...defaults, mode: 'count', count: 4 }).positions.map(p => p.center), expected);
    assert.deepEqual(layout(square, { ...defaults, mode: 'pitch', pitch: 50 }).positions.map(p => p.center), expected);
    assert.deepEqual(layout(square, { ...defaults, mode: 'pitch', pitch: 50, reverse: true }).positions.map(p => p.center),
      [expected[0], ...expected.slice(1).reverse()]);
  });

  it('follows a curved guide and rotates the middle copy with its tangent', () => {
    const quarter = arcContour(0, 0, 100, 100, 0, Math.PI / 2);
    const result = layout(quarter, { ...defaults, mode: 'count', count: 3, followTangent: true });
    assert.ok(Math.abs(result.length - 50 * Math.PI) < 0.05);
    assert.ok(Math.abs(result.positions[1].center.x - Math.SQRT1_2 * 100) < 1e-5);
    assert.ok(Math.abs(result.positions[1].angle - 3 * Math.PI / 4) < 0.012);
  });

  it('fits the span between insets with the fewest intervals at or below the requested maximum', () => {
    const fit = layout(line, { ...defaults, mode: 'fit', pitch: 30, startInset: 5, endInset: 15 });
    assert.equal(fit.pitch, 80 / 3);
    assert.equal(fit.positions.length, 4);
    assert.equal(fit.positions[0].center.x, 5);
    assert.equal(fit.positions.at(-1)!.center.x, 85);
    for (const pitch of [100, 120]) {
      const pair = layout(line, { ...defaults, mode: 'fit', pitch });
      assert.equal(pair.pitch, 100);
      assert.deepEqual(pair.positions.map(p => p.center.x), [0, 100]);
    }
  });

  it('includes the closing interval only on full loops', () => {
    const fit = layout(square, { ...defaults, mode: 'fit', pitch: 65, reverse: true });
    assert.equal(fit.pitch, 50);
    assert.deepEqual(fit.positions.map(p => p.center), [{ x: 0, y: 0 }, { x: 0, y: 50 }, { x: 50, y: 50 }, { x: 50, y: 0 }]);
    const inset = layout(square, { ...defaults, mode: 'fit', pitch: 65, endInset: 20 });
    assert.equal(inset.pitch, 60);
    assert.deepEqual(inset.positions.at(-1)!.center, { x: 0, y: 20 });
    const single = layout(square, { ...defaults, mode: 'fit', pitch: 250 });
    assert.equal(single.positions.length, 1);
    assert.equal(single.pitch, 200);
  });

  it('aligns the remaining space in travel order while preserving fixed pitch', () => {
    const pitch = { ...defaults, mode: 'pitch', pitch: 30, startInset: 5, endInset: 15 } as const;
    assert.deepEqual(layout(line, { ...pitch, align: 'center' }).positions.map(p => p.center.x), [15, 45, 75]);
    const reversed = layout(line, { ...pitch, align: 'end', reverse: true });
    assert.equal(reversed.positions.length, 3);
    reversed.positions.forEach((p, i) => assert.ok(Math.abs(p.center.x - (75 - i * 30)) < 1e-8));
    assert.equal(layout(line, { ...pitch, pitch: 90, align: 'center' }).positions[0].center.x, 45);
    for (const align of ['start', 'center', 'end'] as const) {
      const loop = layout(square, { ...defaults, mode: 'pitch', pitch: 50, align });
      assert.equal(loop.positions.length, 4);
      assert.equal(new Set(loop.positions.map(p => JSON.stringify(p.center))).size, 4);
    }
  });

  it('turns the motif counterclockwise and flips every second copy in travel order', () => {
    const fixed = layout(line, { ...defaults, mode: 'count', count: 3, rotationDegrees: 90, alternate: true });
    assert.deepEqual(fixed.positions.map(p => p.angle), [-Math.PI / 2, Math.PI / 2, -Math.PI / 2]);
  });

  it('rejects an invalid layout before allocating its copies', () => {
    assert.equal(layoutPathCopies(line, { ...defaults, mode: 'fit', pitch: 0.5 }, 0.01), 'pathCopyLimit');
    assert.equal(layoutPathCopies(line, { ...defaults, mode: 'fit', pitch: 0 }, 0.01), 'pathInvalid');
    assert.equal(layoutPathCopies(line, { ...defaults, mode: 'fit', pitch: 10, rotationDegrees: NaN }, 0.01), 'pathInvalid');
    assert.equal(layoutPathCopies(line, { ...defaults, mode: 'pitch', pitch: 0.01 }, 0.01), 'pathCopyLimit');
    assert.equal(layoutPathCopies(line, { ...defaults, mode: 'count', count: 5, startInset: 60, endInset: 40 }, 0.01), 'pathInsets');
    assert.equal(layoutPathCopies(line, { ...defaults, mode: 'count', count: 0 }, 0.01), 'pathInvalid');
  });
});
