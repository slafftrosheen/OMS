import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { getCadShapePageBounds } from '../../src/lib/components/canvas/cad-bounds';
import { TRANSFORM_ANCHORS } from '../../src/lib/components/canvas/drawing-transform';
import { prepareSwapPlan, applySwapPlan, type SwapOptions } from '../../src/lib/components/canvas/drawing-swap';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, a + ' != ' + b);
const options: SwapOptions = { axis: 'both', anchor: 'center' };
const ids = ['shape:a', 'shape:b'];
function setup() {
  const f = fixture();
  f.editor.createShape({ id: ids[0], type: 'cad-ellipse', x: 10, y: 30, props: { w: 60, h: 20 },
    meta: { omsObjectName: 'First', omsProductionLayer: 'cut' } });
  f.editor.createShape({ id: ids[1], type: 'cad-ellipse', x: 120, y: 55, props: { w: 10, h: 40 }, opacity: .7 });
  f.editor.setSelectedShapes(ids);
  return f;
}

describe('Swap positions', () => {
  for (const [i, anchor] of TRANSFORM_ANCHORS.entries()) it(`exchanges ${anchor} references without resizing or reordering`, () => {
    const { editor, shapes, marks } = setup(), before = structuredClone([...shapes.values()]);
    const plan = prepareSwapPlan(editor, { ...options, anchor });
    assert.deepEqual([...shapes.values()], before);
    assert.ok(applySwapPlan(editor, plan));
    for (const [index, id] of ids.entries()) {
      const now = shapes.get(id), other = before[1 - index];
      near(now.x, other.x + (other.props.w - now.props.w) * (i % 3) / 2);
      near(now.y, other.y + (other.props.h - now.props.h) * Math.floor(i / 3) / 2);
      assert.deepEqual(now, { ...before[index], x: now.x, y: now.y });
    }
    assert.deepEqual(editor.getSelectedShapeIds(), ids);
    assert.equal(marks.length, 2);
    editor.bailToMark(marks[0].id);
    assert.deepEqual([...shapes.values()], before);
  });

  for (const axis of ['x', 'y'] as const) it(`swaps only ${axis} for rotated siblings and restores on a second swap`, () => {
    const { editor } = setup();
    editor.createShape({ id: 'shape:holder', type: 'group', x: -40, y: 26, rotation: Math.PI / 3 });
    ids.forEach((id, i) => editor.updateShape({ id, parentId: 'shape:holder', rotation: .34 - i * .77 }));
    const positions = () => ids.map(id => getCadShapePageBounds(editor, editor.getShape(id))!.center);
    const before = positions(), other = axis === 'x' ? 'y' : 'x';
    assert.ok(applySwapPlan(editor, prepareSwapPlan(editor, { ...options, axis })));
    positions().forEach((p, i) => { near(p[axis], before[1 - i][axis]); near(p[other], before[i][other]); });
    assert.ok(applySwapPlan(editor, prepareSwapPlan(editor, { ...options, axis })));
    positions().forEach((p, i) => { near(p.x, before[i].x); near(p.y, before[i].y); });
  });

  it('moves an entire rotated group once when a child is also selected', () => {
    const { editor, shapes } = setup();
    editor.createShape({ id: 'shape:g', type: 'group', x: -60, y: -8, rotation: .53 });
    editor.updateShape({ id: ids[0], parentId: 'shape:g' });
    editor.createShape({ id: 'shape:c', type: 'cad-ellipse', parentId: 'shape:g', x: -30, props: { w: 10, h: 15 } });
    editor.setSelectedShapes(['shape:g', ...ids]);
    const children = [shapes.get(ids[0]), shapes.get('shape:c')];
    const plan = prepareSwapPlan(editor, options);
    assert.ok(applySwapPlan(editor, plan));
    assert.deepEqual([shapes.get(ids[0]), shapes.get('shape:c')], children);
    const p = getCadShapePageBounds(editor, shapes.get(ids[1]))!.center;
    near(p.x, plan.sources[0].point.x); near(p.y, plan.sources[0].point.y);
  });

  it('refuses invalid axes, selection counts, coincident points and excessive extents', () => {
    const { editor, marks } = setup();
    assert.throws(() => prepareSwapPlan(editor, { ...options, axis: 'z' as any }), /invalid/);
    assert.throws(() => prepareSwapPlan(editor, { ...options, anchor: 'other' as any }), /invalid/);
    editor.setSelectedShapes([ids[0]]);
    assert.throws(() => prepareSwapPlan(editor, options), /selection/);
    editor.setSelectedShapes(ids);
    editor.updateShape({ id: ids[1], x: 35 });
    assert.throws(() => prepareSwapPlan(editor, { ...options, axis: 'x' }), /coincident/);
    editor.updateShape({ id: ids[1], x: 999990 });
    assert.throws(() => prepareSwapPlan(editor, options), /arrangeBounds/);
    assert.equal(marks.length, 0);
  });

  it('rejects protected, bound and masked sources, including form children', () => {
    for (const reason of ['binding', 'mask', 'form', 'lock', 'readonly', 'drag']) {
      const { editor, state, marks } = setup();
      if (reason === 'binding') state.bindings = [{}];
      if (reason === 'mask') editor.updateShape({ id: ids[0], mask: [{}] });
      if (reason === 'form') {
        editor.createShape({ id: 'shape:form', type: 'order-details' });
        editor.updateShape({ id: ids[0], parentId: 'shape:form' });
      }
      if (reason === 'lock') editor.updateShape({ id: ids[1], isLocked: true });
      if (reason === 'readonly') state.isReadonly = true;
      if (reason === 'drag') editor.inputs.isDragging = true;
      assert.throws(() => prepareSwapPlan(editor, options));
      assert.equal(marks.length, 0);
    }
  });

  it('invalidates old reviews and rolls back partial or oversized updates', () => {
    for (const reason of ['selection', 'move', 'permission', 'binding', 'partial', 'capacity', 'tamper']) {
      const { editor, state, shapes, marks } = setup(), plan = prepareSwapPlan(editor, options);
      if (reason === 'selection') editor.setSelectedShapes([ids[1]]);
      if (reason === 'move') editor.updateShape({ id: ids[1], x: 121 });
      if (reason === 'permission') state.isReadonly = true;
      if (reason === 'binding') state.bindings = [{}];
      if (reason === 'partial') editor.updateShapes = ([first]: any[]) => editor.updateShape(first);
      if (reason === 'capacity') editor.store = { getStoreSnapshot: () => 'x'.repeat(1_900_001) };
      if (reason === 'tamper') plan.swap.anchor = 'bottom';
      const before = structuredClone([...shapes.values()]);
      assert.equal(applySwapPlan(editor, plan), false);
      assert.deepEqual([...shapes.values()], before);
      assert.equal(marks.length, 0);
    }
  });
});
