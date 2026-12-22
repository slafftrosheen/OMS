import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { nodeAt, cubicAt, cubicPoints, type CadContour } from '../../src/lib/components/canvas/cad-curves';
import { DEFAULT_CAD_SETTINGS as settings } from '../../src/lib/components/canvas/cad-settings';
import { divideCadCurveSegment, setCadCurveClosed, splitCadCurveSegment } from '../../src/lib/components/canvas/cad-editing';
import { getSelectedCadNodes, selectCadNode, setSelectedCadNodes } from '../../src/lib/components/canvas/cad-node-selection';
import { registerCanvasDraft } from '../../src/lib/components/canvas/canvas-document';

const near = (a: number, b: number, tolerance = 1e-7) => assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);
const point = (x: number, y = 0) => nodeAt({ x, y });
function setup(nodes = [point(0), point(96)], closed = false, extra: CadContour[] = []) {
  const f = fixture();
  f.editor.createShape({ id: 'shape:curve', type: 'cad-bezier', props: { contours: [{ closed, nodes }, ...extra] } });
  f.editor.setSelectedShapes(['shape:curve']);
  return f;
}

// Independent reference for the measured arc lengths of the resulting cubics.
function sampledLength(a: ReturnType<typeof point>, b: ReturnType<typeof point>) {
  const points = cubicPoints(a, b);
  let length = 0, prev = points[0];
  for (let i = 1; i <= 4096; i++) {
    const next = cubicAt(points, i / 4096);
    length += Math.hypot(next.x - prev.x, next.y - prev.y);
    prev = next;
  }
  return length;
}

describe('Measured division in the Shape inspector', () => {
  it('distinguishes the measured midpoint from t=0.5 even on a collinear cubic', () => {
    const nodes = [point(0), { ...point(96), inX: -96 }];
    const f = setup(nodes), g = setup(nodes);
    assert.ok(splitCadCurveSegment(f.editor, 0, 0, 0.5));
    near(f.only().props.contours[0].nodes[1].x, 12);
    assert.ok(divideCadCurveSegment(g.editor, settings, 0, 0, 'fromStart', 12.7));
    near(g.only().props.contours[0].nodes[1].x, 48);
    assert.deepEqual(getSelectedCadNodes(g.editor).map(n => n.nodeIndex), [1]);
  });

  it('divides an asymmetric cubic into five equal arcs in one undo and selects only inserted anchors', () => {
    const nodes = [{ ...point(0), outX: 14, outY: 190 }, { ...point(170, 20), inX: -105, inY: -120 }];
    const second = { closed: false, nodes: [point(25), point(40)] };
    const f = setup(nodes, false, [second]), original = structuredClone(f.only());
    assert.ok(divideCadCurveSegment(f.editor, settings, 0, 0, 'parts', 5));
    const [curve, other] = f.only().props.contours;
    assert.deepEqual(other, second);
    assert.equal(curve.nodes.length, 6);
    const expected = sampledLength(nodes[0], nodes[1]) / 5;
    for (let i = 0; i < 5; i++) near(sampledLength(curve.nodes[i], curve.nodes[i + 1]), expected, 0.001);
    assert.deepEqual(getSelectedCadNodes(f.editor).map(n => [n.contourIndex, n.nodeIndex]), [[0, 1], [0, 2], [0, 3], [0, 4]]);
    assert.equal(f.marks.length, 2);
    f.editor.bailToMark(f.marks[0].id);
    assert.deepEqual(f.only(), original);
  });

  it('uses the drawing scale and distance from the end of a rotated closing edge', () => {
    const f = setup([point(0), point(96, 96), point(96)], true);
    f.editor.updateShape({ id: 'shape:curve', rotation: Math.PI / 3, x: 45, y: 30 });
    selectCadNode(f.editor, 0, 2);
    assert.ok(divideCadCurveSegment(f.editor, { ...settings, unit: 'in', scale: 2 }, 0, 2, 'fromEnd', 0.5));
    assert.deepEqual(f.only().props.contours[0].nodes[3], point(24));
    assert.equal(getSelectedCadNodes(f.editor)[0].nodeIndex, 3);
    const g = setup();
    assert.ok(divideCadCurveSegment(g.editor, { ...settings, unit: 'cm' }, 0, 0, 'fromStart', 1.27));
    near(g.only().props.contours[0].nodes[1].x, 48);
  });

  it('keeps the active seam available for the next split after rejoining an open contour', () => {
    const f = setup([point(0), point(96), point(96, 96), point(0)]);
    setSelectedCadNodes(f.editor, [0, 2, 3].map(nodeIndex => ({ contourIndex: 0, nodeIndex })));
    assert.ok(setCadCurveClosed(f.editor, 0, true));
    assert.deepEqual(getSelectedCadNodes(f.editor).map(n => n.nodeIndex), [2, 0]);
    assert.ok(divideCadCurveSegment(f.editor, settings, 0, 0, 'parts', 2));
    near(f.only().props.contours[0].nodes[1].x, 48);
    assert.ok(setCadCurveClosed(f.editor, 0, false));
    assert.deepEqual(getSelectedCadNodes(f.editor).map(n => n.nodeIndex), [1]);
  });

  it('refuses endpoints, zero-length edges, invalid counts, stale nodes and the end of an open contour', () => {
    const f = setup(), original = structuredClone(f.only());
    for (const value of [-1, 0, 25.4, 26, NaN, Infinity])
      assert.equal(divideCadCurveSegment(f.editor, settings, 0, 0, 'fromStart', value), false);
    for (const value of [0, 1, 2.2, 4096, NaN, Infinity])
      assert.equal(divideCadCurveSegment(f.editor, settings, 0, 0, 'parts', value), false);
    selectCadNode(f.editor, 0, 1);
    assert.equal(divideCadCurveSegment(f.editor, settings, 0, 1, 'parts', 2), false);
    assert.equal(divideCadCurveSegment(f.editor, settings, 0, 0, 'parts', 2), false);
    setSelectedCadNodes(f.editor, []);
    assert.equal(divideCadCurveSegment(f.editor, settings, 0, 0, 'parts', 2), false);
    assert.deepEqual(f.only(), original);
    assert.equal(f.marks.length, 0);
    const g = setup([point(0), point(0)]);
    assert.equal(divideCadCurveSegment(g.editor, settings, 0, 0, 'parts', 2), false);
  });

  it('leaves protected or unsavable documents alone and rolls back a dropped update', () => {
    const f = setup(), original = structuredClone(f.only());
    const blocked = () => {
      assert.equal(divideCadCurveSegment(f.editor, settings, 0, 0, 'parts', 3), false);
      assert.equal(f.marks.length, 0);
      assert.deepEqual(f.only().props, original.props);
      assert.equal(getSelectedCadNodes(f.editor)[0].nodeIndex, 0);
    };
    f.state.isReadonly = true; blocked(); f.state.isReadonly = false;
    f.editor.updateShape({ id: original.id, isLocked: true }); blocked();
    f.editor.updateShape({ id: original.id, isLocked: false });
    f.state.bindings.push({}); blocked(); f.state.bindings.pop();
    const clearDraft = registerCanvasDraft(f.editor, () => ({ id: original.id, props: null }));
    blocked(); clearDraft();
    f.editor.store = { getStoreSnapshot: () => 'x'.repeat(1_900_000) };
    blocked(); delete f.editor.store;
    f.editor.updateShapes = () => {};
    blocked();
  });
});
