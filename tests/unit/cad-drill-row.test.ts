import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { buildCadDxf, cadShapeDxfGeometry } from '../../src/lib/components/canvas/cad-dxf';
import { cadDrillRow, MAX_DRILL_HOLES, type DrillRow, type DrillRowOptions } from '../../src/lib/components/canvas/cad-drill-row';
import { cadMmPerPixel, DEFAULT_CAD_SETTINGS, type CadSettings } from '../../src/lib/components/canvas/cad-settings';
import { validContours } from '../../src/lib/components/canvas/cad-curves';

const line = { start: { x: 0, y: 0 }, end: { x: 100, y: 0 } };
const options = { mode: 'count', count: 4, diameter: 6, start: 10, end: 15, offset: 4 } as const;
const mm = DEFAULT_CAD_SETTINGS;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

function layout(edge = line, settings: CadSettings = mm, input: DrillRowOptions = options): DrillRow {
  const row = cadDrillRow(edge, settings, input);
  if (typeof row === 'string') throw new Error(row);
  assert.ok(validContours(row.contours));
  assert.equal(row.contours.length, row.shapes.length);
  return row;
}
function centres(row: DrillRow, settings = mm) {
  const factor = cadMmPerPixel(settings);
  return row.shapes.map((shape, i) => {
    assert.equal(shape.type, 'cad-ellipse');
    assert.equal(shape.props.w, shape.props.h);
    near(row.contours[i].nodes[0].x, shape.x + shape.props.w);
    near(row.contours[i].nodes[0].y, shape.y + shape.props.h / 2);
    return {
      x: (shape.x + shape.props.w / 2 - settings.originX) * factor,
      y: (settings.originY - shape.y - shape.props.h / 2) * factor,
      d: shape.props.w * factor
    };
  });
}

describe('Drill row', () => {
  it('pins the first and last centres at unequal insets and spaces native circles evenly', () => {
    const row = layout();
    assert.equal(row.shapes.length, 4);
    near(row.pitch, 25);
    centres(row).forEach(({ x, y, d }, i) => { near(x, 10 + 25 * i); near(y, 4); near(d, 6); });
  });

  it('exports the four holes as individual DXF circles at their calibrated centres', () => {
    const { editor } = fixture();
    const settings = { ...mm, originX: 123, originY: -78, scale: 5 };
    const row = layout(line, settings);
    const ids = row.shapes.map((shape, i) => {
      const id = 'shape:hole-' + i;
      editor.createShape({ ...shape, id });
      const { entity } = cadShapeDxfGeometry(editor, editor.getShape(id), settings);
      if (entity?.type !== 'circle') throw new Error('Expected native DXF circle');
      near(entity.center.x, 10 + 25 * i);
      near(entity.center.y, 4);
      near(entity.radius, 3);
      return id;
    });
    editor.setSelectedShapes(ids);
    const output = buildCadDxf(editor, 'selected', settings);
    assert.deepEqual(output.omitted, []);
    assert.equal(output.text.split(/\r?\n/).filter(code => code === 'CIRCLE').length, 4);
  });

  it('uses the directed normal on sloped edges and honours negative offsets', () => {
    const edge = { start: { x: 10, y: 20 }, end: { x: 70, y: 100 } };
    const [first] = centres(layout(edge));
    near(first.x, 12.8); near(first.y, 30.4);
    const [opposite] = centres(layout(edge, mm, { ...options, offset: -4 }));
    near(opposite.x, 19.2); near(opposite.y, 25.6);
    const [reversed] = centres(layout({ start: edge.end, end: edge.start }));
    near(reversed.x, 67.2); near(reversed.y, 89.6);
  });

  it('fits a maximum pitch in inches at a nonzero origin and a non-default drawing scale', () => {
    const settings = { ...mm, unit: 'in' as const, originX: 450, originY: -120, scale: 4 };
    const row = layout({ start: line.start, end: { x: 254, y: 0 } }, settings,
      { mode: 'pitch', pitch: 3, start: 1, end: 1, diameter: .25, offset: -.5 });
    assert.equal(row.shapes.length, 4);
    near(row.pitch, 8 / 3);
    centres(row, settings).forEach(({ x, y, d }, i) => {
      near(x, 25.4 * (1 + i * 8 / 3)); near(y, -12.7); near(d, 6.35);
    });
  });

  it('avoids an extra hole at an exact multiple and includes both ends on a short edge', () => {
    const fit = (pitch: number) => layout(line, mm, { ...options, mode: 'pitch', pitch });
    assert.equal(fit(25).shapes.length, 4);
    assert.equal(fit(24.999).shapes.length, 5);
    assert.equal(fit(90).shapes.length, 2);
  });

  it('rejects invalid counts, collapsed spans, touching holes and excessive requests before allocation', () => {
    for (const change of [{ count: 1 }, { count: 2.5 }, { diameter: 0 }, { offset: NaN }, { end: -1 }, { start: 85 }]) {
      assert.equal(cadDrillRow(line, mm, { ...options, ...change }), 'drillInvalid');
    }
    assert.equal(cadDrillRow(line, mm, { ...options, diameter: 25 }), 'drillOverlap');
    assert.equal(cadDrillRow(line, mm, { ...options, mode: 'pitch', pitch: 6.1 }), 'drillOverlap');
    assert.equal(cadDrillRow(line, mm, { ...options, count: MAX_DRILL_HOLES + 1 }), 'drillLimit');
    assert.equal(cadDrillRow(line, mm, { ...options, mode: 'pitch', pitch: 1e-300 }), 'drillLimit');
    assert.equal(cadDrillRow(line, mm, { ...options, offset: 1e6 }), 'drillRange');
    assert.equal(cadDrillRow(line, { ...mm, scale: 10000 }, { ...options, offset: 1e8 }), 'drillRange');
    assert.equal(cadDrillRow({ start: line.start, end: line.start }, mm, options), 'drillInvalid');
  });
});
