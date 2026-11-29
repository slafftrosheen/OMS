import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { createDraftCurveMeasure, polylineDraftLength } from '../../src/lib/components/canvas/cad-draft-length';
import { nodeAt } from '../../src/lib/components/canvas/cad-curves';

describe('live drawing path length', () => {
  it('includes the closing edge exactly once and the current open leg once', () => {
    const points = [{ x: 1, y: 2 }, { x: 4, y: 2 }, { x: 4, y: 6 }];
    assert.equal(polylineDraftLength(points, false), 7);
    assert.equal(polylineDraftLength(points, true), 12);
  });

  it('measures a dragged cubic and updates appended, withdrawn and replaced anchors', () => {
    const measure = createDraftCurveMeasure();
    const a = { ...nodeAt({ x: 0, y: 0 }), outY: 10 };
    const b = { ...nodeAt({ x: 10, y: 0 }), inY: 10 };
    const c = nodeAt({ x: 15, y: 0 });
    assert.equal(measure([a], .00001), null);
    // For control points (0,0), (0,10), (10,10), (10,0), the exact arc length is 20.
    assert.ok(Math.abs(measure([a, b, c], .00001)!.total - 25) < .00001);
    assert.ok(Math.abs(measure([a, b], .00001)!.total - 20) < .00001);
    const shorter = measure([a, { ...b, inY: 2 }], .00001)!;
    assert.ok(shorter.approximate && shorter.total < 20 && shorter.total > 10);
    const straight = measure([nodeAt(a), nodeAt(b), c], .001)!;
    assert.equal(straight.total, 15);
    assert.equal(straight.approximate, false);
  });
});
