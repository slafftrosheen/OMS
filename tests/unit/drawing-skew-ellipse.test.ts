import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import type { VectorMatrix } from '../../src/lib/components/canvas/cad-appearance';
import { affineEllipseBounds, decomposeSkewEllipse } from '../../src/lib/components/canvas/drawing-skew-ellipse';

function close(actual: number, expected: number, tolerance = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)),
    `expected ${expected}, got ${actual}`);
}
function at([a, b, c, d, e, f]: VectorMatrix, x: number, y: number) {
  return { x: a * x + c * y + e, y: b * x + d * y + f };
}

describe('Analytic ellipse shear', () => {
  const cases: { w: number; h: number; matrix: VectorMatrix }[] = [
    { w: 100, h: 100, matrix: [1, 0, -.73, 1, 28, -50] },
    { w: 60, h: 190, matrix: [1, 1.2, 0, 1, -120, 15] },
    { w: 170, h: 20, matrix: [1.5, .5, -.5, .5, 300, 19] },
    { w: 44, h: 90, matrix: [-1, .25, 0, 1, 30, 80] },
  ];
  for (const { w, h, matrix } of cases) {
    it(`preserves the entire ${w} × ${h} conic and local paint registration`, () => {
      const result = decomposeSkewEllipse(w, h, matrix);
      const c = Math.cos(result.rotation), s = Math.sin(result.rotation);
      const frame: VectorMatrix = [c, s, -s, c, result.origin.x, result.origin.y];
      for (let i = 0; i < 97; i++) {
        const t = 2 * Math.PI * i / 97;
        const x = w / 2 * (1 + Math.cos(t)), y = h / 2 * (1 + Math.sin(t));
        const local = at(result.paintMatrix, x, y);
        close((2 * local.x / result.w - 1) ** 2 + (2 * local.y / result.h - 1) ** 2, 1);
        const actual = at(frame, local.x, local.y), expected = at(matrix, x, y);
        close(actual.x, expected.x); close(actual.y, expected.y);
      }
      close(result.w * result.h, Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]) * w * h);
      const originalBounds = affineEllipseBounds(w, h, matrix), newBounds = affineEllipseBounds(result.w, result.h, frame);
      for (const key of ['x', 'y', 'w', 'h'] as const) close(originalBounds[key], newBounds[key]);
    });
  }
  it('keeps height and width on their original axes under pure translation', () => {
    for (const [w, h] of [[17, 60], [60, 17], [30, 30]]) {
      const result = decomposeSkewEllipse(w, h, [1, 0, 0, 1, 3, -5]);
      close(result.w, w); close(result.h, h); close(result.rotation, 0);
      close(result.origin.x, 3); close(result.origin.y, -5);
      assert.deepEqual(result.paintMatrix, [1, 0, 0, 1, 0, 0]);
    }
  });
  it('retains area for an ellipse whose smaller eigenvalue would round to zero', () => {
    const w = 7e4, h = 1e-5;
    const result = decomposeSkewEllipse(w, h, [1, 5, 0, 1, 0, 0]);
    assert.ok(result.w > w && result.h > 0);
    close(result.w * result.h, w * h, 1e-12);
  });
  it('computes support bounds including extrema between the original quadrant points', () => {
    const matrix: VectorMatrix = [1, .6, -1.2, 1, 3, -1];
    const bounds = affineEllipseBounds(80, 40, matrix);
    const extremum = (t: number) => at(matrix, 40 * (1 + Math.cos(t)), 20 * (1 + Math.sin(t)));
    const xAngle = Math.atan2(-1.2 * 20, 40), yAngle = Math.atan2(20, .6 * 40);
    close(extremum(xAngle).x, bounds.x + bounds.w); close(extremum(xAngle + Math.PI).x, bounds.x);
    close(extremum(yAngle).y, bounds.y + bounds.h); close(extremum(yAngle + Math.PI).y, bounds.y);
  });
  it('rejects collapsed, non-finite and oversized analytic output', () => {
    for (const matrix of [[1, 1, 1, 1, 0, 0], [Infinity, 0, 0, 1, 0, 0], [1e6, 0, 0, 1, 0, 0]] as VectorMatrix[])
      assert.throws(() => decomposeSkewEllipse(100, 50, matrix), /bounds/);
  });
});
