import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import DxfParser, { type ILineEntity } from 'dxf-parser';
import { commonCircularTangents, type CircularTangentSource } from '../../src/lib/components/canvas/cad-common-tangents';
import { prepareCadShaping } from '../../src/lib/components/canvas/cad-shaping';
import { applyCadPlan } from '../../src/lib/components/canvas/cad-plans';
import { buildCadDxf } from '../../src/lib/components/canvas/cad-dxf';
import { DEFAULT_CAD_SETTINGS, type CadPoint } from '../../src/lib/components/canvas/cad-settings';
import { fixture } from '../helpers/cad-editor';

const source = (x: number, y: number, radius: number): CircularTangentSource =>
  ({ center: { x, y }, radius, rotation: 0, start: 0, end: 360 });
const near = (a: number, b: number, tolerance = 1e-8) => assert.ok(Math.abs(a - b) <= tolerance, `${a} != ${b}`);
function checkTangency([p, q]: [CadPoint, CadPoint], a: CircularTangentSource, b: CircularTangentSource) {
  const length = Math.hypot(p.x - q.x, p.y - q.y);
  for (const [point, circle] of [[p, a], [q, b]] as const) {
    const rx = point.x - circle.center.x, ry = point.y - circle.center.y;
    near(Math.hypot(rx, ry), circle.radius, 1e-6);
    near((rx * (p.x - q.x) + ry * (p.y - q.y)) / (length * circle.radius), 0, 1e-6);
  }
}

describe('common tangents', () => {
  it('builds both families for unequal circles and keeps both contacts analytic under translation', () => {
    const a = source(800000, -900000, 30), b = source(800160, -899940, 45);
    const outer = commonCircularTangents(a, b, 'outer'), crossed = commonCircularTangents(a, b, 'crossed');
    assert.equal(outer.length, 2);
    assert.equal(crossed.length, 2);
    for (const line of [...outer, ...crossed]) checkTangency(line, a, b);
    for (const [line, side] of [[outer[0], 1], [crossed[0], -1]] as const) {
      const [p, q] = line;
      near((p.x - a.center.x) * (q.x - b.center.x) + (p.y - a.center.y) * (q.y - b.center.y), side * a.radius * b.radius, 1e-6);
    }
  });

  it('retains outer lines on overlap and refuses concentric, contained and zero-length contacts', () => {
    const a = source(0, 0, 50);
    assert.equal(commonCircularTangents(a, source(70, 0, 50)).length, 2);
    assert.equal(commonCircularTangents(a, source(100, 0, 50)).length, 2);
    assert.deepEqual(commonCircularTangents(a, source(0, 0, 50)), []);
    assert.deepEqual(commonCircularTangents(a, source(20, 0, 30)), []);
    assert.deepEqual(commonCircularTangents(a, source(60, 0, 0)), []);
    assert.equal(commonCircularTangents(a, source(100.0001, 0, 50), 'crossed').length, 2);
  });

  it('requires both contact directions inside independently rotated and wrapped sweeps', () => {
    const a = { ...source(0, 0, 30), start: 350, end: 410, rotation: -Math.PI / 3 };
    const b = { ...source(160, 0, 30), start: 350, end: 380, rotation: -Math.PI / 2 };
    const [upper, ...rest] = commonCircularTangents(a, b, 'outer');
    assert.deepEqual(rest, []);
    assert.ok(upper);
    checkTangency(upper, a, b);
    near(upper[0].y, -30); near(upper[1].y, -30);
    assert.deepEqual(commonCircularTangents(a, { ...b, rotation: Math.PI / 2 }, 'outer'), []);
  });

  it('reviews two editable paths, preserves native inputs, and exports tangent LINE geometry in mm', () => {
    const { editor, shapes } = fixture(), settings = { ...DEFAULT_CAD_SETTINGS, scale: 10 };
    editor.createShape({ id: 'shape:a', type: 'cad-ellipse', x: -30, y: -30, props: { w: 60, h: 60 } });
    editor.createShape({ id: 'shape:b', type: 'cad-ellipse', x: 120, y: -40, props: { w: 80, h: 80 } });
    editor.setSelectedShapes(['shape:a', 'shape:b']);
    const prepare = () => prepareCadShaping(editor, settings, { operation: 'commonTangents', tangentFamily: 'crossed',
      keepSources: false, join: 'round', toleranceMm: .01, offset: 0 });
    const plan = prepare();
    assert.equal(plan.reviewContext?.length, 2);
    assert.deepEqual(plan.removeIds, []);
    editor.updateShape({ id: 'shape:b', x: 140 });
    assert.equal(applyCadPlan(editor, plan), false);
    assert.equal(applyCadPlan(editor, prepare()), true);
    assert.equal(shapes.size, 4);
    const result = buildCadDxf(editor, 'selected', settings);
    assert.equal(result.omitted.length, 0);
    const lines = new DxfParser().parseSync(result.text)!.entities as ILineEntity[];
    const factor = 25.4 / 96 * 10, a = source(0, 0, 30 * factor), b = source(180 * factor, 0, 40 * factor);
    assert.equal(lines.length, 2);
    for (const line of lines) {
      assert.equal(line.type, 'LINE');
      assert.equal(line.vertices.length, 2);
      checkTangency([line.vertices[0], line.vertices[1]], a, b);
    }
    editor.setSelectedShapes(['shape:a', 'shape:b']);
    editor.updateShape({ id: 'shape:b', props: { h: 70 } });
    assert.throws(prepare, /tangent-sources/);
  });
});
