import { it } from 'vitest';
import assert from 'node:assert/strict';
import { pdfOperatorsToVectors } from '../../src/lib/components/canvas/cad-pdf';

const ops = { constructPath: 1, rectangle: 2, eoFill: 3 };
function sheet(count: number, compound: boolean, orderDrawing: boolean, nested = false) {
  const fnArray: number[] = [], argsArray: any[] = [];
  const rectangles = Array.from({ length: count }, (_, i) =>
    nested ? [i, i, 2000 - 2 * i, 2000 - 2 * i] : [i * 3, 0, 2, 2]);
  for (const group of compound ? [rectangles] : rectangles.map(r => [r])) {
    fnArray.push(ops.constructPath, ops.eoFill);
    argsArray.push([group.map(() => ops.rectangle), group.flat()], []);
  }
  return pdfOperatorsToVectors({ fnArray, argsArray }, ops,
    { width: 8000, height: 3000, transform: [1, 0, 0, 1, 0, 0] },
    { orderDrawing, get: () => undefined });
}

it('allows larger order sheets without changing the general PDF path budget', () => {
  assert.throws(() => sheet(513, false, false), /limit/);
  assert.equal(sheet(513, false, true).paths.length, 513);
  assert.throws(() => sheet(2001, false, true), /limit/);
});

it('batches independent perforations and refuses to split a nested fill', () => {
  const paths = sheet(861, true, true).paths;
  assert.deepEqual(paths.map(p => p.contours.length), [512, 349]);
  assert.ok(paths.every(p => p.fillRule === 'evenodd'));
  assert.throws(() => sheet(513, true, true, true), /limit/);
  assert.throws(() => sheet(513, true, false), /limit/);
});
