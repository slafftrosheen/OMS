import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { nodeAt } from '../../src/lib/components/canvas/cad-curves';
import { DEFAULT_CAD_SETTINGS } from '../../src/lib/components/canvas/cad-settings';
import { VECTOR_DEFAULT_PAINT } from '../../src/lib/components/canvas/cad-paint';
import { prepareNativeCdrExport } from '../../src/lib/components/canvas/cad-cdr-export';
import { inkPreviewHex } from '../../src/lib/components/canvas/cad-print-ink';

const rect = (x: number, y: number, width: number, height: number) => ({ closed: true,
  nodes: [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }].map(nodeAt) });
const fill = { ...VECTOR_DEFAULT_PAINT, fill: '#123456', stroke: 'none' };
const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-8);

describe('editable CDR export review', () => {
  it('retains full stock, crops selection in physical units, and guards nonzero-fill topology', () => {
    const { editor } = fixture();
    editor.updatePage({ meta: { omsPageSize: { widthMm: 6000, heightMm: 3000 } } });
    const outer = rect(0, 0, 96, 48), hole = rect(12, 9, 40, 20);
    editor.createShape({ id: 'shape:wrong', type: 'cad-bezier', x: 0, y: 0, props: { contours: [outer, hole], fillRule: 'nonzero' },
      meta: { omsObjectName: 'Nested solids', omsVectorPaint: fill } });
    editor.createShape({ id: 'shape:valid', type: 'cad-bezier', x: 9000, y: -400, rotation: Math.PI / 2,
      props: { contours: [outer, { ...hole, nodes: [...hole.nodes].reverse() }], fillRule: 'nonzero' }, meta: { omsVectorPaint: fill } });
    const settings = { ...DEFAULT_CAD_SETTINGS, unit: 'in' as const, scale: 2 };
    const all = prepareNativeCdrExport(editor, settings, 'all');
    assert.deepEqual(all.omitted, [{ name: 'Nested solids', reason: 'winding' }]);
    assert.equal(all.count, 1); assert.equal(all.widthMm, 6000); assert.equal(all.heightMm, 3000);
    editor.setSelectedShapes(['shape:valid']);
    const selected = prepareNativeCdrExport(editor, settings, 'selected');
    near(selected.widthMm, 25.4); near(selected.heightMm, 50.8);
    assert.deepEqual(selected.omitted, []);
    assert.equal(new TextDecoder().decode(selected.bytes!.subarray(8, 12)), 'CDR6');
  });
  it('identifies spot inks, opacity and art-altering clips before creating a partial file', () => {
    const { editor } = fixture();
    const obj = rect(0, 0, 40, 40);
    const spot = { kind: 'spot' as const, name: 'White', tint: 100, alternate: { c: 0, m: 0, y: 0, k: 0 } };
    const paints = [
      { ...fill, fill: inkPreviewHex(spot), fillInk: spot },
      { ...fill, fillOpacity: .5 },
      { ...fill, clips: [{ contours: [rect(4, 4, 10, 10)], fillRule: 'evenodd' }] },
      { ...fill, clips: [{ contours: [rect(-5, -5, 50, 50)], fillRule: 'evenodd' }] },
    ];
    for (const [i, paint] of paints.entries()) editor.createShape({ id: 'shape:ink'+i, type: 'cad-bezier',
      props: { contours: [obj] }, meta: { omsVectorPaint: paint } });
    const review = prepareNativeCdrExport(editor, DEFAULT_CAD_SETTINGS, 'all');
    assert.deepEqual(review.omitted.map(item => item.reason).sort(), ['appearance','clipped','spot']);
    assert.equal(review.count, 1); assert.ok(review.bytes?.length);
  });
});
