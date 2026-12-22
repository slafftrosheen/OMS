import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { fixture } from '../helpers/cad-editor';
import { cubicAt, cubicPoints, nodeAt, type CadContour } from '../../src/lib/components/canvas/cad-curves';
import { nearestNodePlacement } from '../../src/lib/components/canvas/cad-node-placement';
import { CadNodeInsertTool, nodeInsertState } from '../../src/lib/components/canvas/CadNodeInsertTool';
import { getSelectedCadNodes, isCadNodeEditing } from '../../src/lib/components/canvas/cad-node-selection';

const line = (y: number): CadContour => ({ closed: false, nodes: [nodeAt({ x: 0, y }), nodeAt({ x: 100, y })] });
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);

function setup(contour = line(0)) {
  const f = fixture(), { editor } = f;
  editor.getContainer = () => ({ querySelector: () => null });
  editor.getEditingShapeId = () => null;
  editor.createShape({ id: 'shape:curve', type: 'cad-bezier', x: 30, y: 80, rotation: Math.PI / 2,
    props: { contours: [contour] } });
  editor.setSelectedShapes(['shape:curve']);
  editor.setCurrentTool('cad-node-insert');
  const tool = new CadNodeInsertTool(editor);
  tool.onEnter();
  const event = { pointerId: 7, button: 0, shiftKey: false } as any;
  const point = (x: number, y = 0) => { editor.inputs.currentPagePoint = { x: 30 - y, y: 80 + x }; };
  return { ...f, tool, event, point, stateUI: nodeInsertState(editor) };
}

describe('Shape tool direct node placement', () => {
  it('picks the nearest compound edge and only closes a closed contour', () => {
    const square: CadContour = { closed: true, nodes: [{ x: 0, y: 0 }, { x: 100, y: 0 },
      { x: 100, y: 100 }, { x: 0, y: 100 }].map(nodeAt) };
    const hit = nearestNodePlacement([line(0), line(5)], { x: 30, y: 4 }, 9, false, .001);
    assert.deepEqual(hit, { contourIndex: 1, nodeIndex: 0, t: .3, point: { x: 30, y: 5 } });
    const query = { x: -2, y: 25 };
    assert.deepEqual(nearestNodePlacement([square], query, 9, false, .001),
      { contourIndex: 0, nodeIndex: 3, t: .75, point: { x: 0, y: 25 } });
    assert.equal(nearestNodePlacement([{ ...square, closed: false }], query, 9, false, .001), null);
    assert.equal(nearestNodePlacement([square], { x: 0, y: 1 }, 9, false, .001), null);
    assert.equal(nearestNodePlacement([square], query, 1, false, .001), null);
  });

  it('splits the original rotated cubic at the projected parameter without changing its locus', () => {
    const contour = line(0);
    contour.nodes[0].outY = 95;
    contour.nodes[1].inY = 20;
    const points = cubicPoints(contour.nodes[0], contour.nodes[1]);
    const q = cubicAt(points, .32);
    const { point, tool, event, only, stateUI, editor, marks } = setup(contour);
    point(q.x, q.y);
    tool.onPointerMove!(event);
    near(stateUI.hover.get()!.t, .32);
    tool.onPointerDown!(event);
    point(q.x + 1, q.y);
    tool.onPointerUp!(event);
    const [a, m, b] = only().props.contours[0].nodes;
    assert.equal(m.mode, 'smooth');
    for (let i = 0; i <= 20; i++) {
      const t = i / 20, expected = cubicAt(points, t);
      const actual = t < .32 ? cubicAt(cubicPoints(a, m), t / .32) : cubicAt(cubicPoints(m, b), (t - .32) / .68);
      near(actual.x, expected.x); near(actual.y, expected.y);
    }
    assert.equal(getSelectedCadNodes(editor)[0].nodeIndex, 1);
    assert.deepEqual(marks.map(mark => mark.id), [marks[0].id, marks[0].id + '-complete']);
    tool.onCancel();
    assert.equal(isCadNodeEditing(editor), true);
    editor.bailToMark(marks[0].id);
    assert.deepEqual(only().props.contours, [contour]);
  });

  it('uses arc length for both Shift and the pen midpoint toggle on a non-uniform cubic', () => {
    for (const shiftKey of [true, false]) {
      const contour = line(0);
      contour.nodes[0].outX = 1;
      contour.nodes[1].inX = -97;
      const { tool, point, stateUI, event, only } = setup(contour);
      stateUI.midpoint.set(!shiftKey);
      point(20); event.shiftKey = shiftKey;
      tool.onPointerDown!(event);
      assert.ok(stateUI.hover.get()!.t > .7);
      tool.onPointerUp!(event);
      near(only().props.contours[0].nodes[1].x, 50);
    }
  });

  it('rejects drags, stale shapes, locks, bindings, read-only and oversized documents', () => {
    const { editor, state, tool, point, only, event, stateUI } = setup();
    point(30); tool.onPointerDown!(event); point(50); tool.onPointerUp!(event);
    tool.onPointerDown!(event);
    editor.updateShape({ id: only().id, type: 'cad-bezier', x: 31 });
    tool.onPointerUp!(event);
    tool.onPointerDown!(event); state.isReadonly = true; tool.onPointerUp!(event);
    state.isReadonly = false; state.bindings = [{}];
    tool.onPointerDown!(event); tool.onPointerUp!(event);
    state.bindings = []; only().isLocked = true;
    tool.onPointerDown!(event); tool.onPointerUp!(event);
    only().isLocked = false;
    assert.equal(only().props.contours[0].nodes.length, 2);
    editor.store = { getStoreSnapshot: () => 'x'.repeat(1_900_000) };
    tool.onPointerDown!(event); tool.onPointerUp!(event);
    assert.equal(stateUI.failed.get(), true);
    assert.equal(only().props.contours[0].nodes.length, 2);
  });
});
