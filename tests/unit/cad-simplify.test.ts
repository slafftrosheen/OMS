import { describe, it } from 'vitest';
import { createShapeId } from '@tldraw/tldraw';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { prepareCadShaping } from '../../src/lib/components/canvas/cad-shaping';
import { applyCadPlan } from '../../src/lib/components/canvas/cad-plans';
import { DEFAULT_CAD_SETTINGS } from '../../src/lib/components/canvas/cad-settings';
import { curveBounds, nodeAt, type CadContour } from '../../src/lib/components/canvas/cad-curves';
import { VECTOR_DEFAULT_PAINT } from '../../src/lib/components/canvas/cad-paint';
import { buildCadDxf } from '../../src/lib/components/canvas/cad-dxf';

const options = { operation: 'simplify' as const, toleranceMm: .005, join: 'round' as const, keepSources: false, offset: 1 };
const settings = { ...DEFAULT_CAD_SETTINGS, scale: 96 / 25.4 };
const points = (w: number, h: number, x = 0, y = 0) => [
  { x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }
];
const panel = (id: string, x: number, width: number, fill = '#1155cc') => ({
  id: 'shape:' + id, type: 'cad-path', x, y: 0, opacity: .7,
  props: { points: points(width, 40), closed: true, color: 'black' },
  meta: { omsObjectName: id, omsProductionLayer: 'cut', omsVectorPaint: { ...VECTOR_DEFAULT_PAINT, fill } }
});
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, a + ' != ' + b);
const width = (contours: unknown) => curveBounds(contours as CadContour[]).w;

describe('Simplify overlaps', () => {
  it('subtracts the full stack of cutters once, retains the front source and restores the selection on undo', () => {
    const { editor, shapes, marks } = fixture();
    editor.createShape(panel('a', 0, 100));
    editor.createShape(panel('b', 30, 80, '#448844'));
    editor.createShape(panel('c', 60, 60, '#cc3311'));
    const ids = ['shape:b', 'shape:c', 'shape:a'];
    editor.setSelectedShapes(ids);
    const before = structuredClone([...shapes.values()]);
    const plan = prepareCadShaping(editor, settings, options);
    assert.deepEqual([...shapes.values()], before);
    assert.deepEqual(plan.retainedIds, ['shape:c']);
    assert.deepEqual(plan.removeIds, ['shape:a', 'shape:b']);
    assert.equal(plan.shapes?.length, 2);
    assert.deepEqual(plan.reviewPieces?.map(p => p.id), ['shape:a', 'shape:b', 'shape:c']);
    near(curveBounds(plan.reviewPieces![1].contours).x, 30);
    near(width(plan.reviewPieces![1].contours), 30);
    for (const shape of plan.shapes!) near(width(shape.props.contours), 30);
    assert.ok(applyCadPlan(editor, plan));
    assert.equal(shapes.size, 3);
    const sorted = editor.getSortedChildIdsForParent('page:one').map((id: string) => shapes.get(id));
    assert.deepEqual(sorted.map((s: any) => s.meta.omsObjectName), ['a', 'b', 'c']);
    assert.deepEqual(sorted.map((s: any) => s.meta.omsVectorPaint.fill), ['#1155cc', '#448844', '#cc3311']);
    assert.ok(sorted.every((s: any) => s.opacity === .7 && s.meta.omsProductionLayer === 'cut'));
    assert.deepEqual(shapes.get('shape:c'), before[2]);
    assert.deepEqual([...editor.getSelectedShapeIds()].sort(), sorted.map((s: any) => s.id).sort());
    editor.bailToMark(marks[0].id);
    assert.deepEqual([...shapes.values()], before);
    assert.deepEqual(editor.getSelectedShapeIds(), ids);
  });

  it('can give priority to the back object and preserves the local coordinates of a rotated parent', () => {
    const { editor, shapes } = fixture();
    editor.createShape({ id: 'shape:g', type: 'group', x: -40, y: 13, rotation: Math.PI / 2 });
    for (const shape of [panel('a', 0, 50), panel('b', 30, 50)])
      editor.createShape({ ...shape, parentId: 'shape:g' });
    editor.setSelectedShapes(['shape:g']);
    const plan = prepareCadShaping(editor, settings, { ...options, simplifyFrom: 'back' });
    assert.deepEqual(plan.retainedIds, ['shape:a']);
    const replacement = plan.shapes![0];
    const bounds = curveBounds(replacement.props.contours as CadContour[]);
    near(bounds.x, 20); near(bounds.y, 0); near(bounds.w, 30); near(bounds.h, 40);
    assert.ok(applyCadPlan(editor, plan));
    assert.equal(shapes.size, 3);
    assert.ok(editor.getSelectedShapes().every((s: any) => s.parentId === 'shape:g'));
    assert.equal(shapes.get('shape:a').type, 'cad-path');
  });

  it('leaves material visible through a compound counter and keeps disjoint native DXF circles', () => {
    const { editor } = fixture();
    editor.createShape(panel('a', 0, 100));
    const contours = [points(100, 40), points(30, 20, 20, 10)].map(ps => ({ nodes: ps.map(nodeAt), closed: true }));
    editor.createShape({ id: 'shape:b', type: 'cad-bezier', props: { contours, fillRule: 'evenodd', color: 'black' } });
    editor.createShape({ id: 'shape:c', type: 'cad-ellipse', x: 200, props: { w: 40, h: 40 } });
    editor.setSelectedShapes(['shape:c', 'shape:b', 'shape:a']);
    const plan = prepareCadShaping(editor, settings, options);
    assert.deepEqual(plan.retainedIds, ['shape:b', 'shape:c']);
    near(width(plan.shapes![0].props.contours), 30);
    assert.ok(applyCadPlan(editor, plan));
    const dxf = buildCadDxf(editor, 'selected', settings);
    assert.equal(dxf.text.split(/\r?\n/).filter(code => code === 'CIRCLE').length, 1);
  });

  it('handles a fully covered source without cloning its cutter and rolls back a refused deletion', () => {
    const { editor, shapes, marks } = fixture();
    editor.createShape(panel('a', 15, 20));
    editor.createShape(panel('b', 0, 50));
    editor.setSelectedShapes(['shape:a', 'shape:b']);
    const plan = prepareCadShaping(editor, settings, options);
    assert.deepEqual(plan.shapes, []);
    assert.deepEqual(plan.removeIds, ['shape:a']);
    assert.equal(applyCadPlan(editor, { ...plan, retainedIds: [] }), false);
    assert.equal(applyCadPlan(editor, { ...plan, retainedIds: [createShapeId('a')] }), false);
    const remove = editor.deleteShapes;
    editor.deleteShapes = () => {};
    assert.equal(applyCadPlan(editor, plan), false);
    assert.equal(shapes.size, 2);
    editor.deleteShapes = remove;
    assert.ok(applyCadPlan(editor, plan));
    assert.deepEqual([...shapes.keys()], ['shape:b']);
    assert.deepEqual(editor.getSelectedShapeIds(), ['shape:b']);
    editor.bailToMark(marks[0].id);
    assert.equal(shapes.size, 2);
  });

  it('treats tangent, touching and disjoint sources as a no-op', () => {
    const { editor, marks } = fixture();
    editor.createShape(panel('a', 0, 30));
    editor.createShape(panel('b', 30, 20));
    editor.createShape({ id: 'shape:c', type: 'cad-ellipse', x: 50, props: { w: 20, h: 20 } });
    editor.setSelectedShapes(['shape:a', 'shape:b', 'shape:c']);
    assert.throws(() => prepareCadShaping(editor, settings, options), /no-overlap/);
    assert.equal(marks.length, 0);
  });

  it('refuses clipped or bound replacements, stale plans, locks, partial writes and read-only editing', () => {
    const { editor, state, shapes } = fixture();
    editor.createShape(panel('a', 0, 50));
    editor.createShape(panel('b', 20, 50));
    editor.setSelectedShapes(['shape:a', 'shape:b']);
    const plan = prepareCadShaping(editor, settings, options);
    state.bindings = [{}];
    assert.throws(() => prepareCadShaping(editor, settings, options), /bound/);
    assert.equal(applyCadPlan(editor, plan), false);
    state.bindings = [];
    state.isReadonly = true;
    assert.equal(applyCadPlan(editor, plan), false);
    state.isReadonly = false;
    state.failCreation = true;
    assert.equal(applyCadPlan(editor, plan), false);
    state.failCreation = false;
    editor.updateShape({ id: 'shape:b', x: 10 });
    assert.equal(applyCadPlan(editor, plan), false);
    editor.updateShape({ id: 'shape:b', mask: [] });
    assert.throws(() => prepareCadShaping(editor, settings, options), /unsupported/);
    editor.updateShape({ id: 'shape:b', isLocked: true });
    assert.throws(() => prepareCadShaping(editor, settings, options), /locked/);
    assert.deepEqual([...shapes.keys()], ['shape:a', 'shape:b']);
  });
});
