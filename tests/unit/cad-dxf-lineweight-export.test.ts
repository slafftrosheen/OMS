import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import DxfParser from 'dxf-parser';
import { fixture } from '../helpers/cad-editor';
import { buildCadDxf, serializeCadDxf, type DxfEntity } from '../../src/lib/components/canvas/cad-dxf';
import { buildDxfCommonLines } from '../../src/lib/components/canvas/cad-dxf-common-lines';
import { readCadDxf } from '../../src/lib/components/canvas/cad-import';
import { DEFAULT_CAD_SETTINGS, cadMmPerPixel } from '../../src/lib/components/canvas/cad-settings';
import { VECTOR_DEFAULT_PAINT } from '../../src/lib/components/canvas/cad-paint';

const parsed = (text: string) => new DxfParser().parseSync(text)!.entities;
const settings = { ...DEFAULT_CAD_SETTINGS, unit: 'in' as const, scale: 4, originX: 120, originY: 85 };

describe('production DXF lineweights', () => {
  it('round-trips hairlines and standard widths on all seven production reference contours', () => {
    const source = readFileSync('tests/fixtures/cad/production-reference.dxf', 'utf8').replace(/\r\n/g, '\n');
    const marker = '0\nSECTION\n2\nENTITIES\n', [header, body] = source.split(marker);
    const weights = [0, 5, 35, 53, 90, 158, 211];
    let i = 0;
    const weighted = header + marker + body.replace(/100\nAcDbEntity\n8\n[^\n]+\n/g, match => match + '370\n' + weights[i++] + '\n');
    assert.equal(i, weights.length);
    const drawing = readCadDxf(settings, weighted, { keepCoordinates: true });
    const f = fixture();
    drawing.shapes.forEach((shape, index) => f.editor.createShape({ ...shape, id: 'shape:ink' + index }));
    const out = buildCadDxf(f.editor, 'all', settings);
    assert.deepEqual(out.omitted, []);
    assert.deepEqual(parsed(out.text).map(e => e.lineweight), weights);
    assert.deepEqual(parsed(out.text).map(e => e.type), parsed(source).map(e => e.type));
    assert.ok(Math.abs(out.widthMm - 1220) < 1e-6 && Math.abs(out.heightMm - 600) < 1e-6);
    const read = readCadDxf(settings, out.text, { keepCoordinates: true });
    assert.deepEqual(read.shapes.map(s => {
      const paint = s.meta!.omsVectorPaint;
      return paint.hairline ? 0 : Math.round(paint.strokeWidth * cadMmPerPixel(settings) * 100);
    }), weights);
    const flat = buildCadDxf(f.editor, 'all', settings, { colorLayers: true, curves: 'polyline', cutOrder: true });
    assert.deepEqual(parsed(flat.text).map(e => e.lineweight).sort((a,b) => a-b), weights);
  });

  it('quantizes explicit physical widths, leaves unstyled or fill-only paths ByLayer, and keeps their centerlines', () => {
    const f = fixture(), factor = cadMmPerPixel(settings);
    for (const [index, width] of [0.001, 0.37, 12, 0, undefined].entries()) {
      const paint = { ...VECTOR_DEFAULT_PAINT, strokeWidth: (width || 1) / factor };
      if (width === 0) { paint.stroke = 'none'; paint.fill = '#ff0000'; }
      f.editor.createShape({ id: 'shape:ink' + index, type: 'cad-path', x: 0, y: index * 10,
        meta: width === undefined ? {} : { omsVectorPaint: paint }, props: { points: [{ x: 0, y: 0 }, { x: 50, y: 0 }], closed: false } });
    }
    const output = parsed(buildCadDxf(f.editor, 'all', settings).text);
    assert.deepEqual(output.map(e => e.lineweight), [5,35,211,undefined,undefined]);
    assert.ok(output.every(e => e.type === 'LINE'));
    const baseline = buildCadDxf(f.editor, 'all', settings).text.replace(/370\r\n\d+\r\n/g, '');
    for (const shape of f.shapes.values()) f.editor.updateShape({ id: shape.id, type: shape.type, meta: {} });
    assert.equal(buildCadDxf(f.editor, 'all', settings).text, baseline);
    assert.throws(() => serializeCadDxf([{ type: 'circle', center: { x: 0, y: 0 }, radius: 1, lineweight: 42 }]), /invalid/);
  });

  it('retains each unshared outline and writes each shared interval once with its widest participating weight', () => {
    const box = (x: number, y: number, w: number, h: number, lineweight: number): DxfEntity => ({
      type: 'polyline', closed: true, lineweight, productionLayer: 'OMS_JOB_CUT', rgb: '#334455',
      points: [{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}]
    });
    const parts = [box(0,0,10,30,0), box(10,0,15,30,0), box(10,10,6,10,140)];
    const merged = buildDxfCommonLines(parts);
    const baseline = buildDxfCommonLines(parts.map(({ lineweight: _, ...part }) => part));
    assert.deepEqual(merged.entities.map(({ lineweight: _, ...e }) => e), baseline.entities);
    assert.equal(merged.passesRemoved, baseline.passesRemoved);
    const intervals = merged.entities.flatMap(e => e.commonLine && e.type === 'polyline' && e.points.every(p => p.x === 10)
      ? [[e.points[0].y,e.points[1].y,e.lineweight]] : []);
    assert.deepEqual(intervals, [[0,10,0],[10,20,140],[20,30,0]]);
    assert.ok(merged.entities.some(e => !e.commonLine && e.lineweight === 140));
    const written = parsed(serializeCadDxf(merged.entities, { productionLayers: { preserveColors: true } }).text);
    assert.ok(written.every(e => e.layer === 'OMS_JOB_CUT' && e.color === 0x334455));
    assert.deepEqual(written.map(e => e.lineweight), merged.entities.map(e => e.lineweight));
  });
});
