import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { cubicAt, cubicPoints, nodeAt, type CadContour } from '../../src/lib/components/canvas/cad-curves';
import { divideSelectedCadSegments, editSelectedCadSegments } from '../../src/lib/components/canvas/cad-editing';
import { getSelectedCadNodes, setCadNodeEditing, setSelectedCadNodes } from '../../src/lib/components/canvas/cad-node-selection';
import { registerCanvasDraft } from '../../src/lib/components/canvas/canvas-document';

const point = (x: number, y = 0) => nodeAt({ x, y });
function setup(contours: CadContour[] = [{ closed: false, nodes: [point(0), point(90), point(120)] }]) {
  const f = fixture();
  f.editor.createShape({ id: 'shape:curve', type: 'cad-bezier', props: { contours } });
  f.editor.setSelectedShapes(['shape:curve']);
  setCadNodeEditing(f.editor, true);
  const select = (...groups: number[][]) => setSelectedCadNodes(f.editor,
    groups.flatMap((group, contourIndex) => group.map(nodeIndex => ({ contourIndex, nodeIndex }))));
  const selection = () => ({ id: f.only().id, contours: f.only().props.contours, nodes: getSelectedCadNodes(f.editor) });
  const divide = (parts: number) => divideSelectedCadSegments(f.editor, parts, selection());
  return { ...f, select, selection, divide };
}

describe('Shape property bar measured division', () => {
  it('splits adjacent edges and a closing seam, selects only new anchors, and undoes as one edit', () => {
    const f = setup([
      { closed: false, nodes: [point(0), point(90), point(120), point(170)] },
      { closed: true, nodes: [point(0), point(60, 80), point(90), point(60)] }
    ]);
    const before = structuredClone(f.only());
    f.select([2, 0, 1], [3, 0]);
    assert.ok(f.divide(3));
    const [open, closed] = f.only().props.contours;
    assert.deepEqual(open.nodes.map((n: { x: number }) => n.x), [0, 30, 60, 90, 100, 110, 120, 170]);
    assert.deepEqual(closed.nodes, [point(0), point(60, 80), point(90), point(60), point(40), point(20)]);
    assert.equal(closed.closed, true);
    assert.deepEqual(f.selection().nodes.map(n => [n.contourIndex, n.nodeIndex]),
      [[0, 1], [0, 2], [0, 4], [0, 5], [1, 4], [1, 5]]);
    assert.equal(f.marks.length, 2);
    f.editor.bailToMark(f.marks[0].id);
    assert.deepEqual(f.only(), before);
  });

  it('preserves the parameter midpoint shortcut and divides by measured length on asymmetric cubics', () => {
    const contours = [{ closed: false, nodes: [point(0), { ...point(96), inX: -96, outY: 165 },
      { ...point(180, 90), inX: -18, inY: -120 }] }];
    const f = setup(contours), g = setup(contours);
    assert.ok(editSelectedCadSegments(f.editor, 'split'));
    assert.equal(f.only().props.contours[0].nodes[1].x, 12);
    g.select([0, 1, 2]);
    assert.ok(g.divide(2));
    const nodes = g.only().props.contours[0].nodes;
    assert.ok(Math.abs(nodes[1].x - 48) < 1e-6);
    const length = (i: number) => {
      const curve = cubicPoints(nodes[i], nodes[i + 1]);
      let prev = curve[0], sum = 0;
      for (let j = 1; j <= 4096; j++) {
        const next = cubicAt(curve, j / 4096);
        sum += Math.hypot(next.x - prev.x, next.y - prev.y);
        prev = next;
      }
      return sum;
    };
    assert.ok(Math.abs(length(2) - length(3)) < 0.001);
    assert.deepEqual(g.selection().nodes.map(n => n.nodeIndex), [1, 3]);
  });

  it('rejects invalid counts, aggregate overflow, stale selection and isolated nodes', () => {
    const f = setup();
    f.select([0, 1, 2]);
    for (const parts of [-1, 0, 1, 1.5, 2048, NaN, Infinity]) assert.equal(f.divide(parts), false);
    const stale = f.selection();
    f.select([1]);
    assert.equal(divideSelectedCadSegments(f.editor, 3, stale), false);
    f.select([2]);
    assert.equal(f.divide(2), false);
    f.select([0, 2]);
    assert.equal(f.divide(2), false);
    assert.equal(f.marks.length, 0);
    f.select([1]);
    assert.ok(f.divide(3));
    assert.deepEqual(f.only().props.contours[0].nodes, [point(0), point(90), point(100), point(110), point(120)]);
  });

  it('leaves the whole selection untouched if any edge is degenerate or editing is unsafe', () => {
    const g = setup([{ closed: false, nodes: [point(0), point(0), point(50)] }]);
    g.select([0, 1, 2]);
    const original = structuredClone(g.only());
    assert.equal(g.divide(2), false);
    assert.deepEqual(g.only(), original);
    assert.equal(g.marks.length, 0);
    const f = setup();
    f.select([0, 1, 2]);
    const before = f.selection();
    f.state.bindings.push({});
    assert.equal(f.divide(2), false);
    f.state.bindings.pop();
    f.state.isReadonly = true;
    assert.equal(f.divide(2), false);
    f.state.isReadonly = false;
    const clearDraft = registerCanvasDraft(f.editor, () => ({ id: before.id, props: null }));
    assert.equal(f.divide(2), false);
    clearDraft();
    f.editor.store = { getStoreSnapshot: () => 'x'.repeat(1_900_000) };
    assert.equal(f.divide(2), false);
    delete f.editor.store;
    f.editor.updateShapes = () => {};
    assert.equal(f.divide(2), false);
    assert.deepEqual(f.selection(), before);
    assert.equal(f.marks.length, 0);
  });
});
