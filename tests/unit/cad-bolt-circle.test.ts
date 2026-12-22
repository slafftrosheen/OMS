import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { cadBoltCircle, selectedBoltReference, type BoltCircleOptions } from '../../src/lib/components/canvas/cad-bolt-circle';
import { MAX_DRILL_HOLES } from '../../src/lib/components/canvas/cad-drill-row';
import { buildCadDxf, cadShapeDxfGeometry } from '../../src/lib/components/canvas/cad-dxf';
import { cadMmPerPixel, DEFAULT_CAD_SETTINGS, type CadSettings } from '../../src/lib/components/canvas/cad-settings';
import { validContours } from '../../src/lib/components/canvas/cad-curves';

const mm = DEFAULT_CAD_SETTINGS;
const circle = { center: { x: 25, y: -70 }, radius: 50 };
const base = { count: 6, diameter: 6, inset: 10, start: 0, sweep: 360 };
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

function layout(changes: Partial<BoltCircleOptions>, settings: CadSettings = mm) {
  const pattern = cadBoltCircle(circle, settings, { ...base, ...changes });
  if (typeof pattern === 'string') throw new Error(pattern);
  assert.ok(validContours(pattern.contours));
  assert.equal(pattern.shapes.length, pattern.contours.length);
  const factor = cadMmPerPixel(settings);
  const centres = pattern.shapes.map((shape, i) => {
    near(shape.props.h, shape.props.w);
    near(shape.x + shape.props.w, pattern.contours[i].nodes[0].x);
    return {
      x: (shape.x + shape.props.w / 2 - settings.originX) * factor,
      y: (settings.originY - shape.y - shape.props.h / 2) * factor
    };
  });
  return { ...pattern, centres };
}

describe('Bolt circle', () => {
  it('creates six distinct holes on a full turn with the correct chord and inset', () => {
    const pattern = layout({});
    assert.equal(pattern.shapes.length, 6);
    near(pattern.pitchDiameter, 80);
    near(pattern.step, 60);
    near(pattern.chord, 40);
    near(pattern.centres[0].x, 65);
    near(pattern.centres[0].y, -70);
    pattern.centres.forEach((p, i, all) => {
      const next = all[(i + 1) % all.length];
      near(Math.hypot(p.x - next.x, p.y - next.y), 40);
    });
    near(layout({ sweep: -360 }).step, -60);
  });

  it('includes both ends of a clockwise arc, with positive Y up and negative insets outside', () => {
    const pattern = layout({ count: 3, start: 90, sweep: -180, inset: -10 });
    near(pattern.step, -90);
    near(pattern.pitchDiameter, 120);
    const expected = [[25, -10], [85, -70], [25, -130]];
    pattern.centres.forEach((p, i) => { near(p.x, expected[i][0]); near(p.y, expected[i][1]); });
    assert.equal(pattern.touchesSource, false);
    assert.equal(layout({ inset: 0 }).touchesSource, true);
    assert.equal(layout({ inset: -3 }).touchesSource, true);
  });

  it('rejects overlap across a nearly complete turn as well as neighbouring tangencies', () => {
    const result = (change: Partial<BoltCircleOptions>) => cadBoltCircle(circle, mm, { ...base, ...change });
    assert.equal(result({ sweep: 359 }), 'drillOverlap');
    assert.equal(result({ sweep: -359, count: 2 }), 'drillOverlap');
    assert.equal(result({ diameter: 40 }), 'drillOverlap');
    assert.equal(result({ sweep: .01 }), 'drillOverlap');
    assert.equal(layout({ count: 2, sweep: 240 }).centres.length, 2);
  });

  it('round-trips model dimensions through DXF circle geometry in calibrated inches', () => {
    const settings = { ...mm, originX: 123, originY: -41, unit: 'in' as const, scale: 5 };
    const { editor } = fixture();
    const pattern = layout({ count: 4, diameter: .25, inset: .5, sweep: 360 }, settings);
    near(pattern.pitchDiameter, 100 / 25.4 - 1);
    const ids = pattern.shapes.map((shape, i) => {
      const id = 'shape:hole-' + i;
      editor.createShape({ ...shape, id });
      const { entity } = cadShapeDxfGeometry(editor, editor.getShape(id), settings);
      if (entity?.type !== 'circle') throw new Error('Expected a native DXF circle');
      near(entity.radius, 3.175);
      near(entity.center.x, circle.center.x + 37.3 * Math.cos(i * Math.PI / 2));
      near(entity.center.y, circle.center.y + 37.3 * Math.sin(i * Math.PI / 2));
      return id;
    });
    editor.setSelectedShapes(ids);
    const output = buildCadDxf(editor, 'selected', settings);
    assert.deepEqual(output.omitted, []);
    assert.equal(output.text.split(/\r?\n/).filter(code => code === 'CIRCLE').length, 4);
  });

  it('takes its centre from rotated artwork and refuses protected, locked or elliptical sources', () => {
    const { editor, state } = fixture(), id = 'shape:reference';
    editor.createShape({ id: 'shape:g', type: 'group', x: -40, y: 120, rotation: .5 });
    editor.createShape({ id, type: 'cad-ellipse', parentId: 'shape:g', x: 30, y: 10, rotation: Math.PI / 2, props: { w: 200, h: 200 } });
    editor.setSelectedShapes([id]);
    const source = selectedBoltReference(editor, mm)!;
    const center = editor.getShapePageTransform('shape:g').applyToPoint({ x: -70, y: 110 });
    near(source.center.x, center.x * cadMmPerPixel(mm));
    near(source.center.y, -center.y * cadMmPerPixel(mm));
    near(source.radius, 100 * cadMmPerPixel(mm));
    state.isReadonly = true;
    assert.equal(selectedBoltReference(editor, mm), undefined);
    state.isReadonly = false;
    editor.updateShape({ id, props: { h: 190 } });
    assert.equal(selectedBoltReference(editor, mm), undefined);
    editor.updateShape({ id, props: { h: 200 }, isLocked: true });
    assert.equal(selectedBoltReference(editor, mm), undefined);
    editor.createShape({ id: 'shape:form', type: 'order-details' });
    editor.updateShape({ id, parentId: 'shape:form', isLocked: false });
    assert.equal(selectedBoltReference(editor, mm), undefined);
  });

  it('guards the sweep, radius, count and coordinate limits', () => {
    const result = (change: Partial<BoltCircleOptions>) => cadBoltCircle(circle, mm, { ...base, ...change });
    for (const change of [{ count: 1 }, { count: 2.5 }, { diameter: 0 }, { inset: NaN }, { start: Infinity }, { sweep: -361 }, { sweep: 0 }]) {
      assert.equal(result(change), 'boltInvalid');
    }
    assert.equal(result({ inset: 50 }), 'boltRadius');
    assert.equal(result({ count: MAX_DRILL_HOLES + 1 }), 'drillLimit');
    assert.equal(result({ inset: -1e6 }), 'drillRange');
    assert.equal(result({ diameter: 1e-9 }), 'drillRange');
    assert.equal(layout({ count: MAX_DRILL_HOLES, diameter: .5 }).shapes.length, MAX_DRILL_HOLES);
  });
});
