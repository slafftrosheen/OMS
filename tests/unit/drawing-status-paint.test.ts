import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import type { TLShape } from '@tldraw/tldraw';
import { VECTOR_DEFAULT_PAINT, type VectorPaint } from '../../src/lib/components/canvas/cad-paint';
import { summarizeDrawingSelection } from '../../src/lib/components/canvas/drawing-status';

const shape = (changes: Partial<VectorPaint>, closed = true) => ({
  type: 'cad-path', props: { closed }, meta: { omsVectorPaint: { ...VECTOR_DEFAULT_PAINT, ...changes } },
}) as unknown as TLShape;
const summary = (...shapes: TLShape[]) => summarizeDrawingSelection(shapes, {});

describe('drawing status paint wells', () => {
  it('uses the translated ellipse type for both native and CAD ellipses', () => {
    const ellipse = { type: 'cad-ellipse', props: { w: 80, h: 40 }, meta: {} } as unknown as TLShape;
    const native = { type: 'geo', props: { geo: 'ellipse' }, meta: {} } as unknown as TLShape;
    assert.equal(summary(ellipse, native).type, 'ellipse');
  });

  it('identifies fountain fills and distinguishes shared and mixed gradients', () => {
    const gradient: NonNullable<VectorPaint['gradient']> = { type: 'linear', matrix: [1, 0, 0, 1, 0, 0],
      start: [0, 0], end: [10, 0], r0: 0, r1: 0, stops: [{ offset: 0, color: '#000000' }, { offset: 1, color: '#ffffff' }] };
    assert.equal(summary(shape({ gradient }), shape({ gradient })).fill?.kind, 'gradient');
    assert.equal(summary(shape({ gradient }), shape({ gradient: { ...gradient, end: [0, 10] } })).fill?.kind, 'mixed');
    assert.equal(summary(shape({ gradient }, false)).fill?.kind, 'none');
  });

  it('shows a bitmap fill without loading its image or writing the source into a swatch', () => {
    const id = '00000000-1111-2222-3333-444444444444';
    const raster: NonNullable<VectorPaint['raster']> = { width: 50, height: 50, matrix: [1, 0, 0, 1, 0, 0],
      png: `/api/files/${id}/download`, fileId: id, external: true, hasAlpha: false };
    assert.deepEqual(summary(shape({ raster })).fill, { kind: 'bitmap', source: id });
  });

  it('does not present an absent or invisible outline as a shared physical width', () => {
    const transparent = shape({ strokeOpacity: 0 });
    assert.equal(summary(transparent).outline?.kind, 'none');
    assert.equal(summary(transparent).outlineWidth, null);
    const unrelated = { type: 'image', props: {}, meta: {} } as unknown as TLShape;
    assert.equal(summary(shape({}), unrelated).outline?.kind, 'mixed');
    assert.equal(summary(shape({}), unrelated).outlineWidth, null);
    assert.equal(summary(shape({ hairline: true })).outlineHairline, true);
  });
});
