import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { nodeAt } from '../../src/lib/components/canvas/cad-curves';
import { getSelectedCadNodes, setSelectedCadNodes } from '../../src/lib/components/canvas/cad-node-selection';
import { applyNodeArrange, prepareNodeArrange } from '../../src/lib/components/canvas/cad-node-arrange';

const project = { kind: 'line', mode: 'project' } as const;
const space = { kind: 'line', mode: 'space' } as const;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const index = (nodeIndex: number, contourIndex = 0) => ({ nodeIndex, contourIndex });
const anchors = (...points: number[][]) => points.map(([x, y]) => nodeAt({ x, y }));

function setup(nodes = anchors([0, 0], [10, 30], [40, 10], [100, 50]), closed = false) {
  const f = fixture();
  f.editor.createShape({ id: 'shape:group', type: 'group', x: 25, y: 80, rotation: Math.PI / 3 });
  f.editor.createShape({ id: 'shape:curve', type: 'cad-bezier', parentId: 'shape:group', x: 70, y: 35,
    rotation: -Math.PI / 6, props: { contours: [{ closed, nodes }] }, meta: { omsObjectName: 'Edge' } });
  f.editor.setSelectedShapes(['shape:curve']);
  setSelectedCadNodes(f.editor, nodes.map((_, i) => index(i)));
  return f;
}

describe('Shape tool line alignment', () => {
  it('projects onto an oblique line through rotated parents and preserves endpoint records, handles and undo', () => {
    const nodes = anchors([0, 0], [10, 30], [40, 10], [100, 50]);
    Object.assign(nodes[1], { inX: -4, inY: -1, outX: 4, outY: 1, mode: 'symmetric' });
    const f = setup(nodes), before = structuredClone(f.only());
    const plan = prepareNodeArrange(f.editor, project);
    assert.deepEqual(f.only(), before);
    assert.equal(plan.moved, 2);
    assert.ok(plan.line);
    assert.ok(applyNodeArrange(f.editor, plan));
    const result = f.only().props.contours[0].nodes;
    assert.deepEqual(result[0], nodes[0]);
    assert.deepEqual(result[3], nodes[3]);
    near(result[1].x, 20); near(result[1].y, 10);
    near(result[2].x, 36); near(result[2].y, 18);
    assert.deepEqual({ ...result[1], x: 10, y: 30 }, nodes[1]);
    assert.deepEqual(f.only().meta, before.meta);
    assert.equal(f.marks.length, 2);
    f.editor.bailToMark(f.marks[0].id);
    assert.deepEqual(f.only(), before);
  });

  it('spaces in pick order across subpaths, leaving unselected nodes untouched', () => {
    const f = setup();
    f.only().props.contours.push({ closed: false, nodes: anchors([9, 8], [90, 90]) });
    const selection = [index(3), index(0, 1), index(1), index(0)];
    setSelectedCadNodes(f.editor, selection);
    const before = structuredClone(f.only().props.contours);
    const plan = prepareNodeArrange(f.editor, space);
    assert.ok(applyNodeArrange(f.editor, plan));
    const [a, b] = f.only().props.contours;
    near(b.nodes[0].x, 200 / 3); near(b.nodes[0].y, 100 / 3);
    near(a.nodes[1].x, 100 / 3); near(a.nodes[1].y, 50 / 3);
    assert.deepEqual(a.nodes[2], before[0].nodes[2]);
    assert.deepEqual(b.nodes[1], before[1].nodes[1]);
    assert.deepEqual(getSelectedCadNodes(f.editor).map(({ nodeIndex, contourIndex }) => index(nodeIndex, contourIndex)), selection);
    assert.equal(prepareNodeArrange(f.editor, space).moved, 0);
  });

  it('moves a corner to the diagonal without collapsing a closed contour', () => {
    const f = setup(anchors([0, 0], [160, 0], [160, 100], [0, 100]), true);
    assert.throws(() => prepareNodeArrange(f.editor, space), /lineConflict/);
    setSelectedCadNodes(f.editor, [index(0), index(1), index(2)]);
    const plan = prepareNodeArrange(f.editor, space);
    near(plan.contours[0].nodes[1].x, 80); near(plan.contours[0].nodes[1].y, 50);
    assert.equal(plan.moved, 1);
  });

  it('rejects coincident ends, folded runs and collisions with fixed neighbours', () => {
    for (const nodes of [
      anchors([0, 0], [5, 2], [0, 0]), anchors([0, 0], [4, 10], [4, 20], [10, 0]),
      anchors([0, 0], [12, 4], [10, 0])
    ]) assert.throws(() => prepareNodeArrange(setup(nodes).editor, project), /lineConflict/);
    const f = setup(anchors([0, 0], [9, 9], [10, 0], [5, 0]));
    setSelectedCadNodes(f.editor, [index(0), index(1), index(2)]);
    assert.throws(() => prepareNodeArrange(f.editor, space), /lineConflict/);
    assert.equal(f.marks.length, 0);
  });

  it('guards count, stale selection order, tampered preview, read-only and rejected writes', () => {
    const f = setup(), before = structuredClone(f.only());
    setSelectedCadNodes(f.editor, [index(0), index(1)]);
    assert.throws(() => prepareNodeArrange(f.editor, space), /count/);
    const selected = [index(0), index(1), index(3)];
    setSelectedCadNodes(f.editor, selected);
    const plan = prepareNodeArrange(f.editor, project);
    setSelectedCadNodes(f.editor, [...selected].reverse());
    assert.equal(applyNodeArrange(f.editor, plan), false);
    setSelectedCadNodes(f.editor, selected);
    f.state.isReadonly = true;
    assert.equal(applyNodeArrange(f.editor, plan), false);
    f.state.isReadonly = false;
    const tampered = structuredClone(plan);
    tampered.contours[0].nodes[2].x++;
    assert.equal(applyNodeArrange(f.editor, tampered), false);
    f.editor.updateShapes = () => {};
    assert.equal(applyNodeArrange(f.editor, plan), false);
    assert.deepEqual(f.only(), before);
    assert.deepEqual(getSelectedCadNodes(f.editor), plan.selected);
  });
});
