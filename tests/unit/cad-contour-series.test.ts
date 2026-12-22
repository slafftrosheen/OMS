import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { prepareCadShaping } from '../../src/lib/components/canvas/cad-shaping';
import { applyCadPlan } from '../../src/lib/components/canvas/cad-plans';
import { DEFAULT_CAD_SETTINGS } from '../../src/lib/components/canvas/cad-settings';
import { buildCadDxf } from '../../src/lib/components/canvas/cad-dxf';
import { curveBounds, nodeAt } from '../../src/lib/components/canvas/cad-curves';

const settings = { ...DEFAULT_CAD_SETTINGS, scale: 96 / 25.4 };
const options = { operation: 'offset' as const, toleranceMm: .02, join: 'miter' as const, offset: 3, keepSources: false };
const series = { side: 'outside' as const, distance: 'step' as const, steps: 3, group: false };
const box = (x: number, y: number, w: number, h: number) => [
  { x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }
];
const circle = { id: 'shape:c', type: 'cad-ellipse', props: { w: 100, h: 100 } };
const line = { id: 'shape:a', type: 'cad-path', props: { points: box(0, 0, 50, 20).slice(0, 2), closed: false } };
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, a + ' != ' + b);

function nearList(actual: number[], expected: number[]) {
  assert.equal(actual.length, expected.length);
  expected.forEach((value, i) => near(actual[i], value));
}

describe('Contour series', () => {
  it('uses the total distance on each side and keeps concentric circles native inside rotated groups', () => {
    const { editor, shapes, marks } = fixture();
    editor.createShape({ id: 'shape:g', type: 'group', x: -18, y: 80, rotation: .57 });
    editor.createShape({ ...circle, parentId: 'shape:g', rotation: -.32, x: 8, y: 4, opacity: .2,
      meta: { omsProductionLayer: 'cut', omsObjectName: 'Logo', privateLink: 'source' } });
    editor.setSelectedShapes([circle.id]);
    const center = editor.getShapePageTransform(circle.id).applyToPoint({ x: 50, y: 50 });
    const plan = prepareCadShaping(editor, { ...settings, unit: 'in' }, { ...options, offset: .5,
      series: { ...series, side: 'both', steps: 2, distance: 'total' } });
    assert.equal(plan.reviewContext?.length, 1);
    assert.deepEqual(plan.removeIds, []);
    assert.equal(plan.shapes?.length, 4);
    assert.equal(shapes.size, 2);
    assert.ok(applyCadPlan(editor, plan));
    const output = editor.getSelectedShapes();
    assert.equal(output.length, 4);
    const sizes = output.map((s: any) => s.props.w).sort((a: number, b: number) => a - b);
    [74.6, 87.3, 112.7, 125.4].forEach((w, i) => near(sizes[i], w));
    for (const shape of output) {
      assert.equal(shape.type, 'cad-ellipse');
      assert.equal(shape.parentId, 'shape:g');
      assert.equal(shape.opacity, 1);
      assert.equal(shape.meta.omsProductionLayer, 'cut');
      assert.equal(shape.meta.privateLink, undefined);
      assert.notEqual(shape.meta.omsObjectName, 'Logo');
      const r = shape.props.w / 2;
      const p = editor.getShapePageTransform(shape).applyToPoint({ x: r, y: r });
      near(p.x, center.x); near(p.y, center.y);
    }
    const dxf = buildCadDxf(editor, 'selected', settings);
    assert.equal(dxf.text.split(/\r?\n/).filter(code => code === 'CIRCLE').length, 4);
    editor.bailToMark(marks[0].id);
    assert.equal(shapes.size, 2);
    assert.deepEqual(editor.getSelectedShapeIds(), [circle.id]);
  });

  it('stops at the last nonempty inside ring and never silently truncates a fixed count', () => {
    const { editor, shapes } = fixture();
    editor.createShape({ ...line, props: { points: box(0, 0, 60, 30), closed: true } });
    editor.setSelectedShapes([line.id]);
    const plan = prepareCadShaping(editor, settings, { ...options, series: { ...series, side: 'center' } });
    nearList(plan.contours.map(c => curveBounds([c]).h), [24, 18, 12, 6]);
    assert.throws(() => prepareCadShaping(editor, settings, { ...options,
      series: { ...series, side: 'inside', steps: 5 } }), /offset-collapse/);
    assert.equal(shapes.size, 1);
  });

  it('retains a compound hole until it collapses and flags the topology change', () => {
    const { editor } = fixture();
    const contours = [box(0, 0, 60, 40), box(24, 14, 12, 12)].map(points => ({ closed: true, nodes: points.map(nodeAt) }));
    editor.createShape({ id: line.id, type: 'cad-bezier', props: { contours, fillRule: 'evenodd' } });
    editor.setSelectedShapes([line.id]);
    const plan = prepareCadShaping(editor, settings, { ...options, series });
    nearList(plan.contours.map(c => curveBounds([c]).w).sort((a, b) => a - b), [6, 66, 72, 78]);
    assert.ok(plan.warnings.includes('series-topology'));
    assert.equal(plan.shapes?.length, 3);
  });

  it('steps left and right on an open path, preserving signed single offset for multiple paths', () => {
    const { editor } = fixture();
    editor.createShape(line);
    editor.setSelectedShapes([line.id]);
    const plan = prepareCadShaping(editor, settings, { ...options, series: { ...series, side: 'both', steps: 2 } });
    nearList(plan.contours.map(c => c.nodes[0].y), [-3, 3, -6, 6]);
    assert.throws(() => prepareCadShaping(editor, settings, { ...options, series: { ...series, side: 'center' } }), /series-open/);
    editor.createShape({ ...line, id: 'shape:b', y: 40 });
    editor.setSelectedShapes([line.id, 'shape:b']);
    assert.throws(() => prepareCadShaping(editor, settings, { ...options, series }), /series-open/);
    const single = prepareCadShaping(editor, settings, { ...options, offset: -3 });
    nearList(single.contours.map(c => c.nodes[0].y), [3, 43]);
  });

  it('preserves circular arcs, including explicit equal axes and sweeps through zero', () => {
    const { editor } = fixture();
    editor.createShape({ id: 'shape:arc', type: 'cad-arc', x: 31, y: -7,
      props: { radius: 50, radiusY: 50, startAngle: 350, endAngle: 395 } });
    editor.setSelectedShapes(['shape:arc']);
    const plan = prepareCadShaping(editor, settings, { ...options, series });
    assert.deepEqual(plan.shapes?.map(s => s.props.radiusY), [47, 44, 41]);
    assert.ok(applyCadPlan(editor, plan));
    assert.equal(buildCadDxf(editor, 'selected', settings).text.split(/\r?\n/).filter(code => code === 'ARC').length, 3);
  });

  it('collects solids before offsetting and stacks the new group above the top source', () => {
    const { editor } = fixture();
    for (const [id, x] of [['shape:left', 0], ['shape:right', 20]] as const)
      editor.createShape({ id, type: 'cad-path', x, props: { points: box(0, 0, 40, 20), closed: true } });
    editor.setSelectedShapes(['shape:right', 'shape:left']);
    const plan = prepareCadShaping(editor, settings, { ...options, series: { ...series, group: true } });
    assert.equal(plan.groupResult, true);
    assert.equal(plan.placement?.aboveId, 'shape:right');
    nearList(plan.contours.map(c => curveBounds([c]).w), [66, 72, 78]);
  });

  it('rejects invalid counts, sub-grid spacing and oversized automatic series before editing', () => {
    const { editor, marks } = fixture();
    editor.createShape(circle);
    editor.setSelectedShapes([circle.id]);
    for (const steps of [0, 1.5, 65, NaN])
      assert.throws(() => prepareCadShaping(editor, settings, { ...options, series: { ...series, steps } }), /geometry/);
    for (const offset of [-1, 0, .0005, 100000, Infinity])
      assert.throws(() => prepareCadShaping(editor, settings, { ...options, offset, series }), /series-spacing/);
    assert.throws(() => prepareCadShaping(editor, settings, { ...options, offset: .5,
      series: { ...series, side: 'center' } }), /series-limit/);
    assert.equal(marks.length, 0);
  });

  it('blocks stale, locked, over-capacity and read-only previews without touching the source', () => {
    const { editor, shapes, state, marks } = fixture();
    editor.createShape(circle);
    editor.setSelectedShapes([circle.id]);
    const plan = prepareCadShaping(editor, settings, { ...options, series });
    state.isReadonly = true;
    assert.equal(applyCadPlan(editor, plan), false);
    state.isReadonly = false;
    editor.options.maxShapesPerPage = 3;
    assert.equal(applyCadPlan(editor, plan), false);
    editor.options.maxShapesPerPage = 100;
    editor.updateShape({ id: circle.id, x: 42 });
    assert.equal(applyCadPlan(editor, plan), false);
    editor.updateShape({ id: circle.id, isLocked: true });
    assert.throws(() => prepareCadShaping(editor, settings, { ...options, series }), /locked/);
    assert.equal(shapes.size, 1);
    assert.equal(marks.length, 0);
  });
});
