import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { prepareBatchJoin } from '../../src/lib/components/canvas/cad-join-batch';
import { applyCadPlan } from '../../src/lib/components/canvas/cad-plans';
import { DEFAULT_CAD_SETTINGS } from '../../src/lib/components/canvas/cad-settings';
import { nodeAt, type CadContour } from '../../src/lib/components/canvas/cad-curves';
import { buildCadDxf } from '../../src/lib/components/canvas/cad-dxf';

const settings = { ...DEFAULT_CAD_SETTINGS, scale: 96 / 25.4 };
const options = { mode: 'bridge' as const, toleranceMm: .1, close: true };
const path = (...points: number[][]): CadContour => ({
  closed: false, nodes: points.map(([x, y]) => nodeAt({ x, y }))
});
function setup(...paths: CadContour[]) {
  const f = fixture();
  const ids = paths.map((contour, i) => {
    const id = 'shape:' + i;
    f.editor.createShape({ id, type: 'cad-bezier', props: { contours: [contour] } });
    return id;
  });
  f.editor.setSelectedShapes(ids);
  return f;
}
const edges = () => [
  path([0, 0], [20, 0]), path([0, 30], [20, 30]),
  path([0, 0], [0, 30]), path([20, 30], [20, 0])
];

describe('Join curves in batch', () => {
  it('orders reversed edges, retains a deliberate open seam and exports a single closed contour', () => {
    const { editor, marks, shapes, only } = setup(...edges());
    const open = prepareBatchJoin(editor, settings, { ...options, close: false });
    assert.equal(open.closed, 0);
    assert.equal(open.joints.length, 3);
    assert.equal(open.plan.contours[0].nodes.length, 5);
    const result = prepareBatchJoin(editor, settings, options);
    assert.equal(result.closed, 1);
    assert.equal(result.joints.length, 4);
    assert.equal(shapes.size, 4);
    assert.ok(applyCadPlan(editor, result.plan));
    assert.equal(only().props.contours[0].nodes.length, 4);
    assert.equal(shapes.size, 1);
    assert.match(buildCadDxf(editor, 'selected', settings).text, /OMS_CLOSED/);
    editor.bailToMark(marks[0].id);
    assert.equal(shapes.size, 4);
  });

  it('bridges gaps in calibrated millimetres and merges at the midpoint without losing cubic controls', () => {
    const a = path([0, 0], [15, 5]), b = path([40, 0], [15.05, 5]);
    a.nodes[1].inY = 3;
    b.nodes[1].inX = 7;
    const { editor } = setup(a, b);
    const inches = { ...settings, unit: 'in' as const };
    const bridge = prepareBatchJoin(editor, inches, options);
    assert.ok(Math.abs(bridge.maxGapMm - .05) < 1e-8);
    assert.equal(bridge.plan.contours[0].nodes.length, 4);
    assert.equal(bridge.plan.contours[0].nodes[2].outX, 7);
    const merged = prepareBatchJoin(editor, settings, { ...options, mode: 'merge' });
    const joint = merged.plan.contours[0].nodes[1];
    assert.equal(joint.x, 15.025);
    assert.equal(joint.x + joint.inX, 15);
    assert.equal(joint.y + joint.inY, 8);
    assert.equal(joint.x + joint.outX, 22.05);
    assert.throws(() => prepareBatchJoin(editor, { ...settings, scale: 12 }, options), /noMatch/);
  });

  it('keeps separated chains distinct, skips unmatched objects and retains isolated compound subpaths', () => {
    const f = setup(...edges(), path([70, 0], [90, 0]), path([90, 0], [90, 20]), path([200, 0], [220, 0]));
    f.editor.updateShape({ id: 'shape:0', props: { contours: [edges()[0], path([150, 0], [170, 0])] } });
    const result = prepareBatchJoin(f.editor, settings, options);
    assert.equal(result.unmatched, 2);
    assert.equal(result.closed, 1);
    assert.equal(result.plan.contours.length, 3);
    assert.equal(result.plan.removeIds.length, 6);
    assert.ok(applyCadPlan(f.editor, result.plan));
    assert.ok(f.shapes.has('shape:6'));
  });

  it('joins a single broken loop and keeps the original seam handles', () => {
    const c = path([0, 0], [20, 0], [20, 20], [0, 0]);
    c.nodes[0].outY = -8;
    c.nodes[3].inY = 9;
    const { editor } = setup(c);
    assert.throws(() => prepareBatchJoin(editor, settings, { ...options, close: false }), /noMatch/);
    const { plan } = prepareBatchJoin(editor, settings, options);
    assert.equal(plan.contours[0].nodes[0].inY, 9);
    assert.equal(plan.contours[0].nodes[0].outY, -8);
  });

  it('keeps closed outlines in mixed selections, including holes in repaired compounds', () => {
    const hole = { ...path([5, 5], [8, 5], [7, 8]), closed: true };
    const separate = { ...path([50, 0], [60, 0], [58, 15]), closed: true };
    const f = setup(...edges(), separate);
    f.editor.updateShape({ id: 'shape:0', props: { contours: [edges()[0], hole] } });
    const original = structuredClone(f.shapes.get('shape:4'));
    const result = prepareBatchJoin(f.editor, settings, options);
    assert.equal(result.retainedClosed, 2);
    assert.equal(result.closed, 2);
    assert.equal(result.plan.removeIds.length, 4);
    assert.deepEqual(result.plan.contours[1], hole);
    assert.ok(applyCadPlan(f.editor, result.plan));
    assert.deepEqual(f.shapes.get('shape:4'), original);
    const dxf = buildCadDxf(f.editor, 'selected', settings);
    assert.equal(dxf.closedContours, 2);
    assert.equal(dxf.openContours, 0);
  });

  it('refuses ambiguous, duplicate and closed-only selections without editing', () => {
    const { editor, marks } = setup(...edges(), path([20.03, 0], [30, 0]));
    assert.throws(() => prepareBatchJoin(editor, settings, options), /ambiguous/);
    assert.throws(() => prepareBatchJoin(editor, settings, { ...options, toleranceMm: 0 }), /tolerance/);
    assert.throws(() => prepareBatchJoin(setup(edges()[0], edges()[0]).editor, settings, options), /degenerate/);
    assert.throws(() => prepareBatchJoin(setup({ ...path([0, 0], [10, 0], [10, 10]), closed: true }).editor, settings, options), /noMatch/);
    assert.equal(marks.length, 0);
  });

  it('rolls back the joined path if the editor refuses to delete even one source', () => {
    const { editor, marks, shapes } = setup(...edges());
    const before = structuredClone([...shapes.values()]);
    const result = prepareBatchJoin(editor, settings, options);
    const remove = editor.deleteShapes;
    editor.deleteShapes = (ids: string[]) => remove(ids.slice(1));
    assert.equal(applyCadPlan(editor, result.plan), false);
    assert.deepEqual([...shapes.values()], before);
    assert.equal(marks.length, 0);
  });

  it('rejects stale reviews, cross-layer joins, bound, locked and read-only artwork and rolls back refused creation', () => {
    const { editor, state, shapes, marks } = setup(...edges());
    const result = prepareBatchJoin(editor, settings, options);
    editor.updateShape({ id: 'shape:0', meta: { omsProductionLayer: 'cut' } });
    assert.equal(applyCadPlan(editor, result.plan), false);
    assert.throws(() => prepareBatchJoin(editor, settings, options), /incompatible/);
    editor.updateShape({ id: 'shape:0', meta: {}, isLocked: true });
    assert.throws(() => prepareBatchJoin(editor, settings, options), /locked/);
    editor.updateShape({ id: 'shape:0', isLocked: false });
    state.isReadonly = true;
    assert.throws(() => prepareBatchJoin(editor, settings, options), /readonly/);
    state.isReadonly = false; state.bindings = [{}];
    assert.throws(() => prepareBatchJoin(editor, settings, options), /bound/);
    state.bindings = []; state.failCreation = true;
    assert.equal(applyCadPlan(editor, prepareBatchJoin(editor, settings, options).plan), false);
    assert.equal(shapes.size, 4);
    assert.equal(marks.length, 0);
  });
});
