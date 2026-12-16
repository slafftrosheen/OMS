import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import DxfParser, { type IArcEntity, type ICircleEntity } from 'dxf-parser';
import { fixture } from '../helpers/cad-editor';
import { prepareCadShaping } from '../../src/lib/components/canvas/cad-shaping';
import { applyCadPlan } from '../../src/lib/components/canvas/cad-plans';
import { buildCadDxf } from '../../src/lib/components/canvas/cad-dxf';
import { VECTOR_DEFAULT_PAINT } from '../../src/lib/components/canvas/cad-paint';
import { DEFAULT_CAD_SETTINGS, cadMmPerPixel } from '../../src/lib/components/canvas/cad-settings';

const settings = { ...DEFAULT_CAD_SETTINGS, scale: 96 / 25.4 };
const options = { operation: 'offset' as const, toleranceMm: .02, offset: 5, join: 'round' as const, keepSources: true };
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
const circle = (id: string, radius: number, rotation = 0) => ({
  id, type: 'cad-ellipse', rotation, props: { w: 2 * radius, h: 2 * radius },
  x: 120 - radius * (Math.cos(rotation) - Math.sin(rotation)),
  y: 80 - radius * (Math.cos(rotation) + Math.sin(rotation))
});

describe('analytic circle construction', () => {
  for (const offset of [.25, -.25]) {
    it(`offsets by ${offset} inch in a rotated group without moving the centre or gradient`, () => {
      const { editor, only, marks, shapes } = fixture();
      const inches = { ...settings, unit: 'in' as const, scale: 2, originX: 24, originY: -10 };
      const factor = cadMmPerPixel(inches), delta = offset * 25.4 / factor;
      const gradient = { type: 'linear', matrix: [1, 0, 0, 1, 7, 9], start: [0, 0], end: [80, 0],
        r0: 0, r1: 0, stops: [{ offset: 0, color: '#000000' }, { offset: 1, color: '#ffaa00' }] };
      editor.createShape({ id: 'shape:group', type: 'group', x: -40, y: 240, rotation: -.44 });
      editor.createShape({ ...circle('shape:a', 40, .82), parentId: 'shape:group', opacity: .7,
        meta: { omsProductionLayer: 'cut', omsVectorPaint: { ...VECTOR_DEFAULT_PAINT, gradient } } });
      editor.setSelectedShapes(['shape:a']);
      const center = editor.getShapePageTransform('shape:a').applyToPoint({ x: 40, y: 40 });
      const plan = prepareCadShaping(editor, inches, { ...options, offset });
      assert.equal(plan.warnings.includes('curves-approximated'), false);
      assert.ok(plan.warnings.includes('sources-overlap'));
      near(plan.widthMm, 80 * factor + 2 * offset * 25.4);
      near(plan.heightMm, plan.widthMm);
      for (const node of plan.contours[0].nodes) near(Math.hypot(node.x - center.x, node.y - center.y), 40 + delta);
      assert.equal(applyCadPlan(editor, plan), true);
      const result = only();
      assert.equal(result.type, 'cad-ellipse');
      assert.equal(result.parentId, 'shape:group');
      assert.equal(result.opacity, .7);
      assert.equal(result.meta.omsProductionLayer, 'cut');
      near(result.meta.omsVectorPaint.gradient.matrix[4], 7 + delta);
      near(result.meta.omsVectorPaint.gradient.matrix[5], 9 + delta);
      assert.equal(shapes.get('shape:a').meta.omsVectorPaint.gradient.matrix[4], 7);
      const dxf = buildCadDxf(editor, 'selected', inches, { curves: 'polyline' });
      assert.equal(dxf.omitted.length, 0);
      const entities = new DxfParser().parseSync(dxf.text)!.entities as ICircleEntity[];
      assert.equal(entities.length, 1);
      assert.equal(entities[0].type, 'CIRCLE');
      near(entities[0].center.x, (center.x - inches.originX) * factor);
      near(entities[0].center.y, (inches.originY - center.y) * factor);
      near(entities[0].radius, 40 * factor + offset * 25.4);
      assert.equal(marks.length, 2);
      assert.equal(marks[1].id, `${marks[0].id}-complete`);
      editor.bailToMark(marks[0].id);
      assert.equal(only().id, 'shape:a');
      assert.equal(shapes.size, 2);
    });
  }

  it('updates both explicit radii and exports an ARC after an inward left offset', () => {
    const { editor, only, shapes } = fixture();
    editor.createShape({ id: 'shape:arc', type: 'cad-arc', x: 30, y: 20,
      props: { radius: 50, radiusY: 50, startAngle: 350, endAngle: 385 } });
    editor.setSelectedShapes(['shape:arc']);
    const plan = prepareCadShaping(editor, settings, { ...options, keepSources: false });
    assert.equal(applyCadPlan(editor, plan), true);
    assert.equal(shapes.has('shape:arc'), false);
    near(only().props.radius, 45);
    near(only().props.radiusY, 45);
    const [arc] = new DxfParser().parseSync(buildCadDxf(editor, 'selected', settings).text)!.entities as IArcEntity[];
    assert.equal(arc.type, 'ARC');
    near(arc.center.x, 30); near(arc.center.y, -20); near(arc.radius, 45);
    near(arc.startAngle * 180 / Math.PI, 350); near(arc.endAngle * 180 / Math.PI, 25);
  });

  it('ignores rotated seams for concentric auto centrelines and honours explicit pairing or distance mode', () => {
    const { editor, only } = fixture();
    editor.createShape(circle('shape:a', 60));
    editor.createShape({ ...circle('shape:b', 80, Math.PI / 9), opacity: .8, meta: { omsProductionLayer: 'letters' } });
    editor.setSelectedShapes(['shape:a', 'shape:b']);
    const midline = { ...options, operation: 'midline' as const };
    for (const override of [{ midlinePairing: 'same' } as const, { midlineMatching: 'length' } as const])
      assert.equal(prepareCadShaping(editor, settings, { ...midline, ...override }).shapes![0].type, 'cad-bezier');
    const plan = prepareCadShaping(editor, settings, midline);
    assert.equal(plan.reviewContext?.length, 2);
    assert.ok(plan.warnings.includes('reference-appearance'));
    near(plan.widthMm, 140);
    assert.equal(applyCadPlan(editor, plan), true);
    assert.equal(only().meta.omsProductionLayer, 'letters');
    assert.equal(only().opacity, .8);
    const [result] = new DxfParser().parseSync(buildCadDxf(editor, 'selected', settings).text)!.entities as ICircleEntity[];
    assert.equal(result.type, 'CIRCLE');
    near(result.center.x, 120); near(result.center.y, -80); near(result.radius, 70);
  });

  it('keeps eccentric circles, ellipses and multiple closed offsets on their existing paths', () => {
    const { editor } = fixture();
    editor.createShape(circle('shape:a', 60));
    editor.createShape(circle('shape:b', 80));
    editor.updateShape({ id: 'shape:b', x: 40.001 });
    editor.setSelectedShapes(['shape:a', 'shape:b']);
    const midline = { ...options, operation: 'midline' as const };
    assert.equal(prepareCadShaping(editor, settings, midline).shapes![0].type, 'cad-bezier');
    assert.equal(prepareCadShaping(editor, settings, options).shapes![0].type, 'cad-bezier');
    editor.setSelectedShapes(['shape:b']);
    editor.updateShape({ id: 'shape:b', props: { h: 140 } });
    assert.equal(prepareCadShaping(editor, settings, options).shapes![0].type, 'cad-bezier');
  });

  it('rejects collapse, stale plans and bound replacements without changing the source', () => {
    const { editor, state, only, marks } = fixture();
    editor.createShape(circle('shape:a', 40));
    editor.setSelectedShapes(['shape:a']);
    const prepare = (offset: number) => prepareCadShaping(editor, settings, { ...options, offset, keepSources: false });
    assert.throws(() => prepare(-40), /offset-collapse/);
    assert.throws(() => prepare(-41), /offset-collapse/);
    const stale = prepare(2);
    editor.updateShape({ id: 'shape:a', x: 44 });
    assert.equal(applyCadPlan(editor, stale), false);
    state.bindings = [{}];
    assert.equal(applyCadPlan(editor, prepare(2)), false);
    assert.equal(marks.length, 0);
    state.bindings = [];
    const replacement = prepare(-2);
    assert.deepEqual(replacement.warnings, []);
    assert.equal(applyCadPlan(editor, replacement), true);
    near(only().props.w, 76);
    editor.bailToMark(marks[0].id);
    assert.equal(only().id, 'shape:a');
    near(only().props.w, 80);
  });
});
