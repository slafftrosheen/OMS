import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { nodeAt, type CadBezierNode, type CadContour } from '../../src/lib/components/canvas/cad-curves';
import { DEFAULT_CAD_SETTINGS as settings } from '../../src/lib/components/canvas/cad-settings';
import { cadNodeModeState } from '../../src/lib/components/canvas/cad-node-mode';
import { getSelectedCadNodes, setSelectedCadNodes } from '../../src/lib/components/canvas/cad-node-selection';
import { getCadCurveSelection, setSelectedCadNodeMode, updateCadCurveNode } from '../../src/lib/components/canvas/cad-editing';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const anchor = { contourIndex: 0, nodeIndex: 1 };
const handles = (node: CadBezierNode) => [node.inX, node.inY, node.outX, node.outY];
function curve(y = 0): CadContour {
  return { closed: false, nodes: [
    nodeAt({ x: 0, y }),
    { ...nodeAt({ x: 20, y }), inX: -3, inY: -4, outY: 8 },
    nodeAt({ x: 40, y })
  ] };
}
function setup(contours = [curve()]) {
  const f = fixture();
  f.editor.createShape({ id: 'shape:curve', type: 'cad-bezier', props: { contours }, meta: { retained: true } });
  f.editor.setSelectedShapes(['shape:curve']);
  setSelectedCadNodes(f.editor, [anchor]);
  return f;
}

describe('Shape tool node types', () => {
  it('changes a mixed selection across contours in one step and retains selection order', () => {
    const second = curve(60);
    second.nodes[1].mode = 'symmetric';
    second.nodes[1].inX = 0;
    second.nodes[1].inY = -8;
    const f = setup([curve(), second]), before = structuredClone(f.only());
    setSelectedCadNodes(f.editor, [{ contourIndex: 1, nodeIndex: 1 }, anchor]);
    const selected = getSelectedCadNodes(f.editor);
    const state = () => cadNodeModeState(f.only().props.contours, getSelectedCadNodes(f.editor));
    assert.deepEqual(state()?.counts, { corner: 1, smooth: 0, symmetric: 1 });
    assert.equal(setSelectedCadNodeMode(f.editor, 'smooth'), true);
    assert.deepEqual(state()?.counts, { corner: 0, smooth: 2, symmetric: 0 });
    assert.deepEqual(handles(f.only().props.contours[0].nodes[1]), [0, -5, 0, 8]);
    assert.deepEqual(handles(f.only().props.contours[1].nodes[1]), [0, -8, 0, 8]);
    assert.deepEqual(getSelectedCadNodes(f.editor), selected);
    assert.deepEqual(f.only().meta, before.meta);
    assert.equal(setSelectedCadNodeMode(f.editor, 'smooth'), false);
    assert.equal(f.marks.length, 2);
    f.editor.bailToMark(f.marks[0].id);
    assert.deepEqual(f.only(), before);
    assert.equal(setSelectedCadNodeMode(f.editor, 'corner'), false); // stale geometry
    assert.equal(f.marks.length, 0);
  });

  it('refuses to mirror into a straight closing edge, then accepts a collapsed control on a cubic seam', () => {
    const closed = curve();
    closed.closed = true;
    closed.nodes[0].outX = 7;
    const f = setup([closed]), before = structuredClone(f.only());
    setSelectedCadNodes(f.editor, [anchor, { contourIndex: 0, nodeIndex: 0 }]);
    assert.equal(cadNodeModeState([closed], getSelectedCadNodes(f.editor))?.mirror, false);
    assert.equal(setSelectedCadNodeMode(f.editor, 'symmetric'), false);
    const first = getCadCurveSelection(f.editor, settings)!.contours[0].nodes[0];
    assert.equal(updateCadCurveNode(f.editor, settings, 0, 0, { ...first, mode: 'symmetric' }), false);
    assert.deepEqual(f.only(), before);
    assert.equal(f.marks.length, 0);
    closed.nodes[2].outY = 3;
    assert.equal(setSelectedCadNodeMode(f.editor, 'symmetric'), true);
    assert.deepEqual(handles(f.only().props.contours[0].nodes[0]), [-7, 0, 7, 0]);
    assert.deepEqual(f.only().props.contours[0].nodes[2], closed.nodes[2]);
    assert.equal(setSelectedCadNodeMode(f.editor, 'corner'), true);
    assert.deepEqual(handles(f.only().props.contours[0].nodes[0]), [-7, 0, 7, 0]);
  });

  it('uses the incoming tangent at an open end and preserves an adjoining line', () => {
    const contour = curve();
    contour.nodes[2].inX = -6;
    contour.nodes[1].inX = contour.nodes[1].inY = 0;
    const f = setup([contour]);
    assert.equal(setSelectedCadNodeMode(f.editor, 'symmetric'), false);
    assert.equal(setSelectedCadNodeMode(f.editor, 'smooth'), true);
    assert.deepEqual(handles(f.only().props.contours[0].nodes[1]), [0, 0, 0, 8]);
    setSelectedCadNodes(f.editor, [{ contourIndex: 0, nodeIndex: 2 }]);
    assert.equal(setSelectedCadNodeMode(f.editor, 'symmetric'), true);
    assert.deepEqual(handles(f.only().props.contours[0].nodes[2]), [-6, 0, 6, 0]);
  });

  it('honors an incoming inspector edit under nested rotations and keeps untouched local coordinates', () => {
    const f = setup(), units = { ...settings, unit: 'cm' as const, scale: 10, originX: 5, originY: 8 };
    f.editor.createShape({ id: 'shape:parent', type: 'group', x: 200, y: 30, rotation: 0.6 });
    f.editor.updateShape({ id: 'shape:curve', parentId: 'shape:parent', rotation: 0.3 });
    const read = () => getCadCurveSelection(f.editor, units)!.contours[0].nodes[1];
    const draft = read();
    for (const key of ['x', 'y', 'outX', 'outY'] as const) draft[key] = Number(draft[key].toPrecision(14));
    const length = Math.hypot(draft.outX, draft.outY);
    assert.equal(updateCadCurveNode(f.editor, units, 0, 1, { ...draft, mode: 'smooth', inX: 3, inY: -4 }), true);
    const smooth = read();
    near(smooth.inX, 3); near(smooth.inY, -4);
    near(smooth.outX, -3 * length / 5); near(smooth.outY, 4 * length / 5);
    assert.equal(updateCadCurveNode(f.editor, units, 0, 1, { ...smooth, mode: 'symmetric', inX: 5 }), true);
    const mirrored = read();
    near(mirrored.inX, 5); near(mirrored.inY, -4); near(mirrored.outX, -5); near(mirrored.outY, 4);
    const local = f.only().props.contours[0].nodes[1];
    assert.deepEqual([local.x, local.y], [20, 0]);
  });

  it('keeps corner handles independent, preserves smooth length, and collapses both symmetric handles', () => {
    const f = setup();
    const drag = (side: string, dx: number, dy: number) => {
      const update = f.utils['cad-bezier'].onHandleDrag(
        f.only(), { handle: { id: '0:1:' + side, x: 20 + dx, y: dy } }
      );
      f.editor.updateShape(update);
      return update.props.contours[0].nodes[1];
    };
    assert.deepEqual(handles(drag('in', 0, -2)), [0, -2, 0, 8]);
    assert.equal(setSelectedCadNodeMode(f.editor, 'smooth'), true);
    assert.deepEqual(handles(drag('out', 2, 0)), [-2, 0, 2, 0]);
    assert.equal(setSelectedCadNodeMode(f.editor, 'symmetric'), true);
    assert.deepEqual(handles(drag('in', -2, 4)), [-2, 4, 2, -4]);
    assert.deepEqual(handles(drag('out', 0, 0)), [0, 0, 0, 0]);
  });

  it('refuses blocked or empty selections, and rolls back an ignored update', () => {
    const f = setup();
    f.editor.createShape({ id: 'shape:parent', type: 'group', isLocked: true });
    f.editor.updateShape({ id: 'shape:curve', parentId: 'shape:parent' });
    const before = structuredClone(f.only());
    assert.equal(setSelectedCadNodeMode(f.editor, 'smooth'), false);
    f.editor.updateShape({ id: 'shape:parent', isLocked: false });
    f.state.isReadonly = true;
    assert.equal(setSelectedCadNodeMode(f.editor, 'smooth'), false);
    f.state.isReadonly = false;
    f.state.bindings = [{}];
    assert.equal(setSelectedCadNodeMode(f.editor, 'smooth'), false);
    assert.equal(f.utils['cad-bezier'].onHandleDrag(f.only(), { handle: { id: '0:1:in', x: 3, y: 4 } }), undefined);
    f.state.bindings = [];
    setSelectedCadNodes(f.editor, []);
    assert.equal(setSelectedCadNodeMode(f.editor, 'smooth'), false);
    setSelectedCadNodes(f.editor, [anchor]);
    f.editor.updateShapes = () => {};
    assert.equal(setSelectedCadNodeMode(f.editor, 'smooth'), false);
    assert.deepEqual(f.only(), before);
    assert.equal(f.marks.length, 0);
  });
});
