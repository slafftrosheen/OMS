import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { nodeAt } from '../../src/lib/components/canvas/cad-curves';
import { getSelectedCadNodes, setSelectedCadNodes } from '../../src/lib/components/canvas/cad-node-selection';
import { applyNodeArrange, prepareNodeArrange } from '../../src/lib/components/canvas/cad-node-arrange';
import { registerCanvasDraft } from '../../src/lib/components/canvas/canvas-document';
import { enterBSplineControls } from '../../src/lib/components/canvas/cad-bspline-edit';
import { openDrawingBSpline, splineMetadata } from '../../src/lib/components/canvas/cad-bspline-controls';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const index = (nodeIndex: number, contourIndex = 0) => ({ nodeIndex, contourIndex });
const rotate = { kind: 'rotate', degrees: 90, pivot: 'active' } as const;

function setup(angle = 0) {
  const f = fixture();
  f.editor.createShape({ id: 'shape:parent', type: 'group', x: 90, y: 120, rotation: angle });
  const a = { ...nodeAt({ x: 0, y: 0 }), inX: -5, inY: -2, outX: 5, outY: 2, mode: 'symmetric' };
  const b = nodeAt({ x: 40, y: 20 }), c = nodeAt({ x: 100, y: 50 });
  const contours = [{ closed: true, nodes: [a, b, c] }, { closed: false, nodes: [nodeAt({ x: 5, y: 20 }), nodeAt({ x: 10, y: 30 })] }];
  f.editor.createShape({ id: 'shape:curve', type: 'cad-bezier', parentId: 'shape:parent', x: 20, y: 35, opacity: 0.6,
    props: { contours, fillRule: 'evenodd' }, meta: { omsObjectName: 'Frame' } });
  f.editor.setSelectedShapes(['shape:curve']);
  setSelectedCadNodes(f.editor, [index(0), index(1, 1)]);
  return f;
}

describe('Shape tool node transforms', () => {
  it('rotates selected anchors and handles across contours, preserving the active pivot and undo', () => {
    const f = setup(), before = structuredClone(f.only()), picked = getSelectedCadNodes(f.editor);
    const plan = prepareNodeArrange(f.editor, rotate);
    assert.deepEqual(f.only(), before);
    assert.deepEqual(plan.pivot, { x: 120, y: 185 });
    assert.ok(applyNodeArrange(f.editor, plan));
    const [outer, inner] = f.only().props.contours;
    const a = outer.nodes[0];
    near(a.x, -20); near(a.y, 40);
    near(a.inX, -2); near(a.inY, 5); near(a.outX, 2); near(a.outY, -5);
    assert.equal(a.mode, 'symmetric');
    assert.deepEqual(outer.nodes.slice(1), before.props.contours[0].nodes.slice(1));
    assert.deepEqual(inner, before.props.contours[1]);
    assert.deepEqual({ ...f.only(), props: before.props }, before);
    assert.deepEqual(getSelectedCadNodes(f.editor), picked);
    assert.equal(f.marks.length, 2);
    f.editor.bailToMark(f.marks[0].id);
    assert.deepEqual(f.only(), before);
  });

  it('scales in page axes under a rotated group with no handle drift at the pivot', () => {
    const f = setup(Math.PI / 2);
    setSelectedCadNodes(f.editor, [index(1), index(0)]);
    const plan = prepareNodeArrange(f.editor, { kind: 'scale', pivot: 'active', percentX: 200, percentY: 50 });
    assert.equal(plan.moved, 2);
    assert.ok(applyNodeArrange(f.editor, plan));
    const [a, b] = f.only().props.contours[0].nodes;
    assert.equal(a.x, 0); assert.equal(a.y, 0);
    near(a.outX, 2.5); near(a.outY, 4); near(a.inX, -2.5); near(a.inY, -4);
    near(b.x, 20); near(b.y, 40);
    assert.equal(b.inX, 0); assert.equal(b.outY, 0);
  });

  it('mirrors about the selection bounds centre with non-axis-aligned parents', () => {
    for (const axis of ['x', 'y'] as const) {
      const f = setup(Math.PI / 7);
      const plan = prepareNodeArrange(f.editor, { kind: 'mirror', axis, pivot: 'center' });
      const a = plan.source[0].nodes[0], b = plan.source[1].nodes[1], after = plan.result[0].nodes[0];
      near(after.x, axis === 'x' ? b.x : a.x); near(after.y, axis === 'y' ? b.y : a.y);
      near(after.outX, axis === 'x' ? -a.outX : a.outX); near(after.outY, axis === 'y' ? -a.outY : a.outY);
      assert.ok(applyNodeArrange(f.editor, plan));
    }
  });

  it('rotates a single pair of handles without introducing a history step for a no-op', () => {
    const f = setup();
    setSelectedCadNodes(f.editor, [index(1)]);
    assert.equal(applyNodeArrange(f.editor, prepareNodeArrange(f.editor, rotate)), false);
    assert.equal(f.marks.length, 0);
    setSelectedCadNodes(f.editor, [index(0)]);
    assert.ok(applyNodeArrange(f.editor, prepareNodeArrange(f.editor, rotate)));
    near(f.only().props.contours[0].nodes[0].outY, -5);
  });

  it('rejects invalid input and unsafe page coordinates before a write', () => {
    const f = setup();
    for (const degrees of [NaN, Infinity, -361]) assert.throws(() => prepareNodeArrange(f.editor, { ...rotate, degrees }));
    for (const percentX of [0, -20, Infinity, 1e8])
      assert.throws(() => prepareNodeArrange(f.editor, { kind: 'scale', pivot: 'center', percentX, percentY: 100 }));
    f.editor.updateShape({ id: 'shape:curve', x: 999880 });
    assert.throws(() => prepareNodeArrange(f.editor, { kind: 'scale', pivot: 'center', percentX: 1000, percentY: 100 }));
    assert.equal(f.marks.length, 0);
  });

  it('rejects stale pivots, locks, drafts, over-budget snapshots and dropped writes', () => {
    const f = setup(), plan = prepareNodeArrange(f.editor, rotate), before = structuredClone(f.only());
    const blocked = () => {
      assert.equal(applyNodeArrange(f.editor, plan), false);
      assert.deepEqual(f.only(), before);
      assert.equal(f.marks.length, 0);
    };
    setSelectedCadNodes(f.editor, [index(1, 1), index(0)]); blocked();
    setSelectedCadNodes(f.editor, plan.selected);
    f.state.isReadonly = true; blocked(); f.state.isReadonly = false;
    f.editor.updateShape({ id: 'shape:parent', isLocked: true }); blocked();
    f.editor.updateShape({ id: 'shape:parent', isLocked: false });
    f.state.bindings.push({}); blocked(); f.state.bindings.pop();
    const clear = registerCanvasDraft(f.editor, () => ({ id: before.id, props: null }));
    blocked(); clear();
    f.editor.store = { getStoreSnapshot: () => 'x'.repeat(1_910_000) };
    blocked(); delete f.editor.store;
    f.editor.updateShapes = () => {};
    blocked();
  });

  it('blocks Bézier transforms while the B-spline control polygon is active', () => {
    const f = fixture(), controls = [{ x: 0, y: 0 }, { x: 15, y: 40 }, { x: 50, y: 0 }];
    f.editor.createShape({ id: 'shape:spline', type: 'cad-bezier', props: { contours: [openDrawingBSpline(controls)] },
      meta: { omsBSpline: splineMetadata(controls) } });
    f.editor.setSelectedShapes(['shape:spline']);
    assert.ok(enterBSplineControls(f.editor));
    assert.throws(() => prepareNodeArrange(f.editor, rotate));
    assert.equal(f.marks.length, 0);
  });
});
