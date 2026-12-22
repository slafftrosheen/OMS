import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { applyNodeCorner, prepareNodeCorner, prepareSelectedNodeCorners } from '../../src/lib/components/canvas/cad-node-corners';
import { getSelectedCadNodes, setSelectedCadNodes } from '../../src/lib/components/canvas/cad-node-selection';
import { nodeAt, type CadContour } from '../../src/lib/components/canvas/cad-curves';
import { DEFAULT_CAD_SETTINGS, cadMmPerPixel } from '../../src/lib/components/canvas/cad-settings';

const settings = { ...DEFAULT_CAD_SETTINGS, scale: 2, unit: 'in' as const };
const mm = (length: number) => length * cadMmPerPixel(settings);
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
const index = (nodeIndex: number, contourIndex = 0) => ({ nodeIndex, contourIndex });
const code = (expected: string) => (error: any) => error.code === expected;
function square(x = 0): CadContour {
  return { closed: true, nodes: [[x, 0], [x + 100, 0], [x + 100, 100], [x, 100]].map(([x, y]) => nodeAt({ x, y })) };
}
function setup(contours = [square()]) {
  const f = fixture();
  f.editor.createShape({ id: 'shape:curve', type: 'cad-bezier', props: { contours, fillRule: 'evenodd' },
    opacity: .7, meta: { omsObjectName: 'Mask' } });
  f.editor.setSelectedShapes(['shape:curve']);
  return f;
}

describe('Fillet and chamfer selected Bézier nodes', () => {
  it('previews each transformed corner in pick order and remaps entry nodes across subpaths in one undo', () => {
    const f = setup([square(), square(180), square(400)]);
    f.editor.createShape({ id: 'shape:group', type: 'group', x: 900, y: 120, rotation: Math.PI / 2 });
    f.editor.updateShape({ id: 'shape:curve', parentId: 'shape:group' });
    const selection = [index(3), index(0, 1), index(0)];
    setSelectedCadNodes(f.editor, selection);
    const before = structuredClone(f.only());
    const plan = prepareSelectedNodeCorners(f.editor, settings, mm(10), 'chamfer', mm(20));
    assert.deepEqual(f.only(), before);
    assert.equal(plan.cornerBounds!.length, 3);
    near(plan.cornerBounds![0].x, 800); near(plan.cornerBounds![0].w, 20);
    near(plan.cornerBounds![1].y, 300); near(plan.cornerBounds![2].y, 120);
    near(plan.previewBounds.x, 800); near(plan.previewBounds.y, 120);
    near(plan.previewBounds.w, 100); near(plan.previewBounds.h, 200);
    assert.equal(applyNodeCorner(f.editor, plan), true);
    const { contours } = f.only().props;
    assert.deepEqual(contours[0].nodes.slice(0, 2), [nodeAt({ x: 0, y: 10 }), nodeAt({ x: 20, y: 0 })]);
    assert.deepEqual(contours[0].nodes.slice(4), [nodeAt({ x: 10, y: 100 }), nodeAt({ x: 0, y: 80 })]);
    assert.deepEqual(contours[1].nodes.slice(2), before.props.contours[1].nodes.slice(1));
    assert.deepEqual(contours[2], before.props.contours[2]);
    assert.deepEqual({ ...f.only(), props: before.props }, before);
    assert.deepEqual(getSelectedCadNodes(f.editor).map(n => index(n.nodeIndex, n.contourIndex)), [index(4), index(0, 1), index(0)]);
    assert.equal(f.marks.length, 2);
    f.editor.bailToMark(f.marks[0].id);
    assert.deepEqual(f.only(), before);
  });

  it('rounds adjacent concave and convex corners on an open path without altering other controls', () => {
    const contour = square();
    contour.closed = false;
    contour.nodes[3].x = 200;
    contour.nodes[0].inY = 19;
    contour.nodes[3].outX = -11;
    const f = setup([contour]);
    setSelectedCadNodes(f.editor, [index(2), index(1)]);
    const plan = prepareSelectedNodeCorners(f.editor, settings, mm(12), 'fillet');
    assert.equal(applyNodeCorner(f.editor, plan), true);
    const nodes = f.only().props.contours[0].nodes;
    assert.deepEqual(nodes[0], contour.nodes[0]); assert.deepEqual(nodes.at(-1), contour.nodes[3]);
    near(nodes[1].x, 88); near(nodes[2].y, 12); near(nodes[3].y, 88); near(nodes[4].x, 112);
    assert.ok(nodes[1].outX > 0 && nodes[4].inX < 0);
    assert.deepEqual(getSelectedCadNodes(f.editor).map(n => n.nodeIndex), [3, 1]);
  });

  it('checks both setbacks and exact tangent cuts on shared edges, including the closing edge', () => {
    const f = setup();
    for (const pair of [[0, 1], [3, 0], [0, 3]]) {
      setSelectedCadNodes(f.editor, pair.map(n => index(n)));
      assert.throws(() => prepareSelectedNodeCorners(f.editor, settings, mm(45), 'chamfer', mm(55)), code('corner-size'));
      assert.throws(() => prepareSelectedNodeCorners(f.editor, settings, mm(52), 'fillet'), code('corner-size'));
    }
    assert.equal(f.marks.length, 0);
    setSelectedCadNodes(f.editor, [index(0), index(2)]);
    assert.equal(applyNodeCorner(f.editor, prepareSelectedNodeCorners(f.editor, settings, mm(60), 'fillet')), true);
  });

  it('refuses the whole edit when a hole intrudes or one chosen node is curved or an open endpoint', () => {
    const hole = { closed: true, nodes: [[94, 2], [96, 2], [96, 4]].map(([x, y]) => nodeAt({ x, y })) };
    for (const reason of ['corner-intersection', 'corner-neighbours', 'corner-node']) {
      const first = square(), second = square(150);
      if (reason === 'corner-neighbours') second.nodes[0].outY = 5;
      if (reason === 'corner-node') second.closed = false;
      const f = setup(reason === 'corner-intersection' ? [first, second, hole] : [first, second]);
      setSelectedCadNodes(f.editor, [index(0, 1), index(1)]);
      const before = structuredClone(f.only());
      assert.throws(() => prepareSelectedNodeCorners(f.editor, settings, mm(15), 'fillet'), code(reason));
      assert.deepEqual(f.only(), before);
      assert.equal(f.marks.length, 0);
    }
  });

  it('rejects a stale set even when the active node stays the same and never falls back to a cleared node', () => {
    const f = setup();
    setSelectedCadNodes(f.editor, [index(0), index(1), index(2)]);
    const plan = prepareSelectedNodeCorners(f.editor, settings, mm(12), 'fillet');
    for (const nodes of [[index(1), index(0), index(2)], [index(0), index(2)], [index(3), index(1), index(2)], []]) {
      setSelectedCadNodes(f.editor, nodes);
      assert.equal(applyNodeCorner(f.editor, plan), false);
    }
    for (const prepare of [prepareNodeCorner, prepareSelectedNodeCorners])
      assert.throws(() => prepare(f.editor, settings, mm(12), 'fillet'), code('corner-node'));
    assert.equal(f.marks.length, 0);
  });

  it('refuses busy, locked, bound and silently rejected writes without leaving a partial batch', () => {
    for (const reason of ['busy', 'locked', 'bound', 'ignored', 'adjusted']) {
      const f = setup();
      setSelectedCadNodes(f.editor, [index(3), index(0)]);
      const plan = prepareSelectedNodeCorners(f.editor, settings, mm(10), 'chamfer');
      if (reason === 'busy') f.editor.inputs.isDragging = true;
      if (reason === 'locked') f.only().isLocked = true;
      if (reason === 'bound') f.state.bindings = [{}];
      if (reason === 'ignored') f.editor.updateShapes = () => {};
      if (reason === 'adjusted') f.editor.updateShapes = () => f.editor.updateShape({ id: f.only().id, props: { contours: [square(40)] } });
      const before = structuredClone(f.only());
      assert.equal(applyNodeCorner(f.editor, plan), false);
      assert.deepEqual(f.only(), before);
      assert.equal(f.marks.length, 0);
    }
  });
});
