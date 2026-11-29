import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import DxfParser from 'dxf-parser';
import { Box } from '@tldraw/tldraw';
import { fixture } from '../helpers/cad-editor';
import { nodeAt, cubicAt, cubicPoints, type CadContour } from '../../src/lib/components/canvas/cad-curves';
import { DEFAULT_CAD_SETTINGS as settings } from '../../src/lib/components/canvas/cad-settings';
import { breakCadCurveNodes, joinSelectedCadNodes, editSelectedCadSegments, deleteCadCurveNodes, getCadCurveSelection, nudgeCadCurveNodes, setCadStraightSegment, splitCadCurveSegment } from '../../src/lib/components/canvas/cad-editing';
import { getSelectedCadNode, getSelectedCadNodes, selectedCadSegments, selectedCadSegmentLength, selectAllCadNodes, selectCadNode, setSelectedCadNodes, inspectCadNodeEvent, installCadNodeSelection, setCadNodeEditing, isCadNodeEditing } from '../../src/lib/components/canvas/cad-node-selection';
import { buildCadDxf } from '../../src/lib/components/canvas/cad-dxf';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
function setup(contours: CadContour[] = [{ closed: false, nodes: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }].map(nodeAt) }]) {
  const f = fixture();
  f.editor.createShape({ id: 'shape:curve', type: 'cad-bezier', props: { contours }, meta: { retained: true } });
  f.editor.setSelectedShapes(['shape:curve']);
  return f;
}

describe('Shape tool node keyboard edits', () => {
  it('nudges selected nodes in page axes through rotations and preserves handles and selection', () => {
    const f = setup();
    f.editor.updateShape({ id: 'shape:curve', x: 80, y: 90, rotation: Math.PI / 2 });
    f.only().props.contours[0].nodes[0].outX = 12;
    const nodes = [{ contourIndex: 0, nodeIndex: 0 }, { contourIndex: 0, nodeIndex: 2 }];
    assert.equal(setSelectedCadNodes(f.editor, nodes), true);
    const original = structuredClone(f.only());
    assert.equal(nudgeCadCurveNodes(f.editor, 12, -4), true);
    const result = f.only();
    assert.deepEqual([result.x, result.y], [original.x, original.y]);
    assert.deepEqual(result.props.contours[0].nodes[1], original.props.contours[0].nodes[1]);
    for (const index of [0, 2]) {
      const node = result.props.contours[0].nodes[index], before = original.props.contours[0].nodes[index];
      near(node.x, before.x - 4); near(node.y, before.y - 12);
      assert.equal(node.outX, before.outX);
    }
    assert.equal(getSelectedCadNodes(f.editor).length, 2);
    f.editor.bailToMark(f.marks[0].id);
    assert.deepEqual(f.only(), original);
  });

  it('deletes a node set as one edit and rejects removals that invalidate any contour', () => {
    const contour = { closed: false, nodes: [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 100, y: 40 }].map(nodeAt) };
    const f = setup([contour, { ...contour, nodes: contour.nodes.map(node => ({ ...node, y: node.y + 120 })) }]);
    const before = structuredClone(f.only());
    assert.equal(selectAllCadNodes(f.editor), true);
    assert.equal(deleteCadCurveNodes(f.editor, getSelectedCadNodes(f.editor)), false);
    assert.deepEqual(f.only(), before);
    assert.equal(f.marks.length, 0);
    const set = [{ contourIndex: 0, nodeIndex: 1 }, { contourIndex: 1, nodeIndex: 1 }];
    assert.equal(deleteCadCurveNodes(f.editor, set), true);
    assert.deepEqual(f.only().props.contours.map((item: CadContour) => item.nodes.length), [2, 2]);
    f.editor.bailToMark(f.marks[0].id);
    assert.deepEqual(f.only(), before);
  });
});

describe('precise outgoing segment edits', () => {
  it('sets length and direction in document units through nested rotations and keeps adjoining relative controls', () => {
    const f = setup(), s = { ...settings, unit: 'in' as const, scale: 10, originX: 300, originY: -200 };
    f.editor.createShape({ id: 'shape:group', type: 'group', x: 400, y: -500, rotation: 0.7 });
    const contours = structuredClone(f.only().props.contours);
    contours[0].nodes[0].inX = -17; contours[0].nodes[1].outY = -20;
    f.editor.updateShape({ id: 'shape:curve', parentId: 'shape:group', rotation: 0.4, props: { contours } });
    const before = getCadCurveSelection(f.editor, s)!;
    assert.equal(setCadStraightSegment(f.editor, s, 0, 0, 2, 90), true);
    const after = getCadCurveSelection(f.editor, s)!.contours[0].nodes;
    near(after[0].x, before.contours[0].nodes[0].x); near(after[0].y, before.contours[0].nodes[0].y);
    near(after[1].x, after[0].x); near(after[1].y - after[0].y, 2);
    assert.deepEqual(after[2], before.contours[0].nodes[2]);
    assert.equal(f.only().props.contours[0].nodes[0].inX, -17);
    assert.equal(f.only().props.contours[0].nodes[1].outY, -20);
    assert.deepEqual(f.only().meta, { retained: true }); assert.equal(f.marks.length, 2);
    assert.equal(f.marks[1].id, `${f.marks[0].id}-complete`);
    f.editor.bailToMark(f.marks[0].id); assert.deepEqual(getCadCurveSelection(f.editor, s), before);
  });
  it('moves the first node when editing the closing segment and exports physical DXF coordinates', () => {
    const f = setup(); f.only().props.contours[0].closed = true;
    assert.equal(setCadStraightSegment(f.editor, settings, 0, 2, 40, 180), true);
    const nodes = getCadCurveSelection(f.editor, settings)!.contours[0].nodes;
    near(nodes[0].x, nodes[2].x - 40); near(nodes[0].y, nodes[2].y);
    const dxf = new DxfParser().parseSync(buildCadDxf(f.editor, 'selected', settings).text)!;
    const vertices = (dxf.entities[0] as any).vertices;
    near(vertices[0].x, nodes[0].x); near(vertices[0].y, nodes[0].y);
  });
  it('rejects curved segments, missing successors and invalid dimensions without changing the document', () => {
    const f = setup(), before = structuredClone(f.only());
    for (const [length, angle] of [[0, 0], [-1, 0], [NaN, 90], [1, Infinity], [1, 361], [1e12, 0]])
      assert.equal(setCadStraightSegment(f.editor, settings, 0, 0, length, angle), false);
    assert.equal(setCadStraightSegment(f.editor, settings, 0, 2, 10, 0), false);
    assert.equal(setCadStraightSegment(f.editor, settings, 9, 0, 10, 0), false);
    assert.equal(setCadStraightSegment(f.editor, { ...settings, scale: 0 }, 0, 0, 10, 0), false);
    assert.deepEqual(f.only(), before); assert.equal(f.marks.length, 0);
    f.only().props.contours[0].nodes[0].outX = 10;
    assert.equal(setCadStraightSegment(f.editor, settings, 0, 0, 10, 0), false);
  });
  it('blocks readonly, locked ancestors and protected order form descendants', () => {
    for (const guard of ['readonly', 'locked', 'form']) {
      const f = setup();
      if (guard === 'readonly') f.state.isReadonly = true;
      else {
        f.editor.createShape({ id: 'shape:parent', type: guard === 'form' ? 'order-details' : 'group', isLocked: guard === 'locked' });
        f.editor.updateShape({ id: 'shape:curve', parentId: 'shape:parent' });
      }
      const before = structuredClone(f.only());
      assert.equal(setCadStraightSegment(f.editor, settings, 0, 0, 10, 0), false);
      assert.equal(splitCadCurveSegment(f.editor, 0, 0, 0.3), false);
      assert.equal(f.utils['cad-bezier'].onHandleDrag(f.only(), { handle: { id: '0:1:node', x: 30, y: 40 } }), undefined);
      assert.deepEqual(f.only(), before); assert.equal(f.marks.length, 0);
    }
  });
});

describe('parameter splits without geometric drift', () => {
  for (const t of [0.01, 0.25, 0.75, 0.99]) it(`preserves every sampled point of a cubic split at ${t}`, () => {
    const a = { ...nodeAt({ x: -80, y: 10 }), inX: -30, inY: 100, outX: 30, outY: -100, mode: 'symmetric' as const };
    const b = { ...nodeAt({ x: 70, y: 40 }), inX: -120, inY: -90, outX: 120, outY: 90, mode: 'symmetric' as const };
    const f = setup([{ closed: false, nodes: [a, b] }]), original = cubicPoints(a, b);
    assert.equal(splitCadCurveSegment(f.editor, 0, 0, t), true);
    const n = f.only().props.contours[0].nodes;
    for (let i = 0; i <= 200; i++) {
      const u = i / 200, old = cubicAt(original, u);
      const current = cubicAt(u <= t ? cubicPoints(n[0], n[1]) : cubicPoints(n[1], n[2]), u <= t ? u / t : (u - t) / (1 - t));
      near(current.x, old.x); near(current.y, old.y);
    }
    assert.equal(n[0].inX, a.inX); assert.equal(n[2].outY, b.outY);
    assert.equal(n[0].mode, 'smooth'); assert.equal(n[2].mode, 'smooth');
    assert.equal(f.marks.length, 2);
    assert.equal(f.marks[1].id, `${f.marks[0].id}-complete`);
  });
  it('splits straight segments by distance and keeps them straight and numerically editable', () => {
    const f = setup(); assert.equal(splitCadCurveSegment(f.editor, 0, 0, 0.25), true);
    const n = f.only().props.contours[0].nodes;
    assert.deepEqual(n[1], nodeAt({ x: 25, y: 0 }));
    assert.ok(n.every((p: any) => !p.inX && !p.inY && !p.outX && !p.outY));
    assert.equal(setCadStraightSegment(f.editor, settings, 0, 1, 20, -90), true);
  });
  it('splits the closed seam without reordering its starting node or changing the closing cubic', () => {
    const f = setup(); const c = f.only().props.contours[0]; c.closed = true;
    c.nodes[2].outX = -20; c.nodes[0].inY = 70;
    const before = cubicPoints(c.nodes[2], c.nodes[0]);
    assert.equal(splitCadCurveSegment(f.editor, 0, 2, 0.3), true);
    const n = f.only().props.contours[0].nodes;
    near(n[0].x, 0); near(n[0].y, 0);
    for (const u of [0, 0.1, 0.3, 0.5, 0.8, 1]) {
      const p = cubicAt(before, u), q = cubicAt(u <= 0.3 ? cubicPoints(n[2], n[3]) : cubicPoints(n[3], n[0]), u <= 0.3 ? u / 0.3 : (u - 0.3) / 0.7);
      near(p.x, q.x); near(p.y, q.y);
    }
  });
  it('rejects endpoint splits, invalid indices and the node limit atomically', () => {
    const f = setup(), before = structuredClone(f.only());
    for (const t of [0, 1, -0.1, 1.1, NaN, Infinity]) assert.equal(splitCadCurveSegment(f.editor, 0, 0, t), false);
    for (const [ci, ni] of [[0, 2], [-1, 0], [0, -1], [0.1, 0], [0, 9]]) assert.equal(splitCadCurveSegment(f.editor, ci, ni), false);
    assert.deepEqual(f.only(), before); assert.equal(f.marks.length, 0);
    f.only().props.contours[0].nodes = Array.from({ length: 4096 }, (_, x) => nodeAt({ x, y: 0 }));
    assert.equal(splitCadCurveSegment(f.editor, 0, 0), false);
    assert.equal(f.only().props.contours[0].nodes.length, 4096); assert.equal(f.marks.length, 0);
  });
});

describe('canvas node inspection and handle targets', () => {
  it('syncs node and both control handle presses without document writes or changing tools', () => {
    const f = setup(), before = structuredClone(f.only());
    for (const kind of ['node', 'in', 'out']) {
      inspectCadNodeEvent(f.editor, { type: 'pointer', name: 'pointer_down', button: 0, target: 'handle', shape: f.only(), handle: { id: `0:1:${kind}` } } as any);
      assert.deepEqual(getSelectedCadNode(f.editor), { shapeId: 'shape:curve', contourIndex: 0, nodeIndex: 1 });
      selectCadNode(f.editor, 0, 0);
    }
    assert.deepEqual(f.only(), before); assert.equal(f.marks.length, 0); assert.equal(f.state.tool, 'select');
  });
  it('ignores unrelated or stale presses, isolates editors and safely resolves undo/deletion/selection changes', () => {
    const f = setup(), other = setup(); selectCadNode(f.editor, 0, 2);
    for (const extra of [{ button: 2 }, { name: 'pointer_move' }, { target: 'shape' }, { handle: { id: '0:99:node' } }, { handle: { id: 'top_left' } }, { shape: { ...f.only(), id: 'shape:other' } }])
      inspectCadNodeEvent(f.editor, { type: 'pointer', name: 'pointer_down', button: 0, target: 'handle', shape: f.only(), handle: { id: '0:1:node' }, ...extra } as any);
    assert.equal(getSelectedCadNode(f.editor)!.nodeIndex, 2); assert.equal(getSelectedCadNode(other.editor)!.nodeIndex, 0);
    const contour = f.only().props.contours[0];
    f.editor.updateShape({ id: f.only().id, type: 'cad-bezier', props: { contours: [{ ...contour, nodes: contour.nodes.slice(0, -1) }] } });
    assert.equal(getSelectedCadNode(f.editor)!.nodeIndex, 0);
    assert.equal(selectCadNode(f.editor, -1, 0), false); assert.equal(selectCadNode(f.editor, 0, 1.5), false);
    f.editor.selectNone(); assert.equal(getSelectedCadNode(f.editor), null);
    f.editor.deleteShapes(['shape:curve']); assert.equal(getSelectedCadNode(f.editor), null);
  });
  it('unregisters the event listener and allows readonly inspection without mutation', () => {
    const f = setup(); const listeners = new Set<(event: any) => void>();
    f.editor.on = (_: string, listener: any) => listeners.add(listener); f.editor.off = (_: string, listener: any) => listeners.delete(listener);
    const cleanup = installCadNodeSelection(f.editor); assert.equal(listeners.size, 1);
    f.state.isReadonly = true; assert.equal(selectCadNode(f.editor, 0, 1), true); assert.equal(f.marks.length, 0);
    cleanup(); assert.equal(listeners.size, 0);
  });
  it('keeps collapsed controls off the anchor and limits dense curves to visible targets', () => {
    const f = setup(), util = f.utils['cad-bezier'];
    assert.deepEqual(util.getHandles(f.only()), []); assert.equal(util.hideResizeHandles(), false);
    setCadNodeEditing(f.editor, true);
    assert.equal(util.hideResizeHandles(), true); assert.equal(util.hideRotateHandle(), true); assert.equal(util.hideSelectionBoundsFg(), true);
    assert.deepEqual(util.getHandles(f.only()).map((h: any) => h.id), ['0:0:node', '0:1:node', '0:2:node']);
    f.only().props.contours[0].nodes[1].inX = -10;
    assert.ok(util.getHandles(f.only()).some((h: any) => h.id === '0:1:in'));
    const change = util.onHandleDrag(f.only(), { handle: { id: '0:1:node', x: 120, y: 20 } });
    assert.equal(change.props.contours[0].nodes[1].x, 120); assert.equal(change.props.contours[0].nodes[1].inX, -10);
    f.only().props.contours[0].nodes = Array.from({ length: 900 }, (_, x) => nodeAt({ x: x * 10, y: 0 }));
    const overview = util.getHandles(f.only());
    assert.ok(overview.length > 1 && overview.length <= 160);
    assert.ok(overview.slice(1).every((handle: any) => handle.x <= 410));
    f.editor.getViewportPageBounds = () => new Box(2000, -40, 80, 80);
    f.state.zoom = 10;
    assert.equal(selectCadNode(f.editor, 0, 204), true);
    const detail = util.getHandles(f.only());
    assert.equal(detail[0].id, '0:204:node');
    assert.ok(detail.some((handle: any) => handle.id === '0:205:node'));
    assert.ok(detail.every((handle: any) => handle.x >= 1999 && handle.x <= 2081));
  });
  it('moves all selected anchors together without moving an unselected node or its controls', () => {
    const f = setup(), shape = f.only(), util = f.utils['cad-bezier'];
    setCadNodeEditing(f.editor, true);
    shape.props.contours[0].nodes[0].outX = 24;
    const press = (node: number, shiftKey = false, kind = 'node') =>
      inspectCadNodeEvent(f.editor, { type: 'pointer', name: 'pointer_down', button: 0, target: 'handle',
        shape: f.only(), handle: { id: `0:${node}:${kind}` }, shiftKey } as any);
    press(0);
    press(1, true);
    press(0);
    assert.deepEqual(getSelectedCadNodes(f.editor).map(node => node.nodeIndex), [1, 0]);
    const first = util.onHandleDrag(f.only(), { handle: { id: '0:0:node', x: 12, y: -8 } });
    f.editor.updateShape(first);
    const second = util.onHandleDrag(f.only(), { handle: { id: '0:0:node', x: 24, y: -16 } });
    f.editor.updateShape(second);
    assert.deepEqual(f.only().props.contours[0].nodes.map(({ x, y, outX }: any) => [x, y, outX]),
      [[24, -16, 24], [124, -16, 0], [100, 100, 0]]);
    assert.deepEqual(getSelectedCadNodes(f.editor).map(node => node.nodeIndex), [1, 0]);
    press(0, false, 'out');
    assert.deepEqual(getSelectedCadNodes(f.editor).map(node => node.nodeIndex), [0]);
    press(2);
    assert.deepEqual(getSelectedCadNodes(f.editor).map(node => node.nodeIndex), [2]);
  });
  it('returns from node editing to normal selection with V, Escape or a different native tool', () => {
    const f = setup(); let listener: (event: any) => void;
    f.editor.on = (_: string, callback: any) => { listener = callback; }; f.editor.off = () => {};
    const cleanup = installCadNodeSelection(f.editor);
    for (const key of ['v', 'Escape']) {
      setCadNodeEditing(f.editor, true); assert.equal(isCadNodeEditing(f.editor), true);
      listener!({ type: 'keyboard', name: 'key_down', key }); assert.equal(isCadNodeEditing(f.editor), false);
    }
    setCadNodeEditing(f.editor, true); f.state.tool = 'draw'; listener!({ type: 'pointer', name: 'pointer_move' });
    f.state.tool = 'select'; assert.equal(isCadNodeEditing(f.editor), false); cleanup();
  });
});


describe('selected Bézier edge lengths', () => {
  function read(editor: ReturnType<typeof setup>['editor']) {
    const contours = editor.getOnlySelectedShape()!.props.contours;
    return selectedCadSegmentLength(contours, selectedCadSegments(contours, getSelectedCadNodes(editor)), .0001);
  }
  it('adds only selected edges across contours, including the closing edge exactly once', () => {
    const f = setup([
      { closed: true, nodes: [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 40 }].map(nodeAt) },
      { closed: false, nodes: [{ x: 10, y: 0 }, { x: 22, y: 5 }, { x: 22, y: 21 }].map(nodeAt) },
    ]);
    const nodes = [{ contourIndex: 0, nodeIndex: 0 }, { contourIndex: 0, nodeIndex: 2 },
      { contourIndex: 1, nodeIndex: 0 }, { contourIndex: 1, nodeIndex: 1 }];
    setSelectedCadNodes(f.editor, [...nodes, nodes[1]]);
    assert.deepEqual(read(f.editor), { length: 63, approximate: false });
    selectAllCadNodes(f.editor);
    assert.deepEqual(read(f.editor), { length: 149, approximate: false });
    selectCadNode(f.editor, 1, 2);
    assert.equal(read(f.editor), null);
  });
  it('measures a cubic along its arc, preserves its length after subdivision and remeasures after undo', () => {
    const f = setup([{ closed: false, nodes: [
      { ...nodeAt({ x: 0, y: 0 }), outY: 60 }, { ...nodeAt({ x: 60, y: 0 }), inY: 60 },
    ] }]);
    const before = read(f.editor)!;
    assert.ok(before.approximate);
    assert.ok(Math.abs(before.length - 120) <= .0001);
    assert.ok(editSelectedCadSegments(f.editor, 'split'));
    assert.ok(Math.abs(read(f.editor)!.length - 60) <= .0001);
    selectAllCadNodes(f.editor);
    assert.ok(Math.abs(read(f.editor)!.length - 120) <= .0001);
    f.editor.bailToMark(f.marks[0].id);
    selectAllCadNodes(f.editor);
    assert.ok(Math.abs(read(f.editor)!.length - before.length) <= .0001);
  });
  it('counts the return travel of a curved segment with coincident endpoints', () => {
    const f = setup([{ closed: false, nodes: [
      { ...nodeAt({ x: 0, y: 0 }), outX: 100 }, { ...nodeAt({ x: 0, y: 0 }), inX: 100 }
    ] }]);
    assert.ok(Math.abs(read(f.editor)!.length - 150) <= .0001);
  });
});

describe('Shape property bar segment edits', () => {
  it('subdivides a closed seam and a selected open span exactly in one undo step', () => {
    const outer = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }].map(nodeAt);
    outer[3].outX = -40; outer[0].inY = 20;
    const inner = [{ x: 20, y: 20 }, { x: 80, y: 20 }, { x: 80, y: 70 }].map(nodeAt);
    const f = setup([{ closed: true, nodes: outer }, { closed: false, nodes: inner }]);
    const original = structuredClone(f.only());
    setSelectedCadNodes(f.editor, [
      { contourIndex: 1, nodeIndex: 2 }, { contourIndex: 0, nodeIndex: 3 },
      { contourIndex: 1, nodeIndex: 1 }, { contourIndex: 0, nodeIndex: 0 }
    ]);
    assert.ok(editSelectedCadSegments(f.editor, 'split'));
    const [a, b] = f.only().props.contours;
    assert.deepEqual([a.nodes.length, b.nodes.length], [5, 4]);
    assert.deepEqual(b.nodes[2], nodeAt({ x: 80, y: 45 }));
    const before = cubicPoints(outer[3], outer[0]);
    for (const t of [.1, .5, .75, 1]) {
      const expected = cubicAt(before, t);
      const actual = t <= .5 ? cubicAt(cubicPoints(a.nodes[3], a.nodes[4]), 2 * t)
        : cubicAt(cubicPoints(a.nodes[4], a.nodes[0]), 2 * t - 1);
      near(expected.x, actual.x); near(expected.y, actual.y);
    }
    assert.deepEqual(getSelectedCadNodes(f.editor).map(n => [n.contourIndex, n.nodeIndex]), [[0, 4], [1, 2]]);
    assert.equal(f.marks.length, 2);
    f.editor.bailToMark(f.marks[0].id);
    assert.deepEqual(f.only(), original);
  });

  it('converts mixed segments without flattening existing curves and selects new nodes after splitting adjacent edges', () => {
    const f = setup();
    f.only().props.contours[0].nodes[1].outX = 22;
    selectAllCadNodes(f.editor);
    assert.ok(editSelectedCadSegments(f.editor, 'curve'));
    let nodes = f.only().props.contours[0].nodes;
    near(nodes[0].outX, 100 / 3);
    assert.equal(nodes[1].outX, 22);
    assert.equal(editSelectedCadSegments(f.editor, 'curve'), false);
    assert.ok(editSelectedCadSegments(f.editor, 'line'));
    nodes = f.only().props.contours[0].nodes;
    assert.ok(nodes.every((n: typeof nodes[number]) => !n.inX && !n.outX && !n.inY && !n.outY));
    assert.ok(editSelectedCadSegments(f.editor, 'split'));
    assert.deepEqual(getSelectedCadNodes(f.editor).map(n => n.nodeIndex), [1, 3]);
    assert.equal(editSelectedCadSegments(f.editor, 'split'), false);
  });

  it('declines disconnected selections, terminal endpoints, unavailable capacity and read-only edits atomically', () => {
    const f = setup(), before = structuredClone(f.only());
    setSelectedCadNodes(f.editor, [0,2].map(nodeIndex => ({ contourIndex: 0, nodeIndex })));
    assert.equal(editSelectedCadSegments(f.editor, 'curve'), false);
    selectCadNode(f.editor, 0, 2);
    assert.equal(editSelectedCadSegments(f.editor, 'split'), false);
    selectCadNode(f.editor, 0, 0);
    f.state.isReadonly = true;
    assert.equal(editSelectedCadSegments(f.editor, 'split'), false);
    assert.deepEqual(f.only(), before);
    f.state.isReadonly = false;
    f.only().props.contours[0].nodes = Array.from({ length: 4096 }, (_, x) => nodeAt({ x, y: 0 }));
    assert.equal(editSelectedCadSegments(f.editor, 'split'), false);
    assert.equal(f.marks.length, 0);
  });
});

describe('Shape property bar endpoint repair', () => {
  const node = (x: number, y: number) => nodeAt({ x, y });
  const index = (contourIndex: number, nodeIndex: number) => ({ contourIndex, nodeIndex });
  const selected = (f: ReturnType<typeof setup>) => getSelectedCadNodes(f.editor).map(({ contourIndex, nodeIndex }) => index(contourIndex, nodeIndex));

  it('opens a curved seam then joins its exact endpoints on a rotated compound object in place', () => {
    const outer = { closed: true, nodes: [node(0, 0), { ...node(35, 12), inX: -7, outY: 20 }, node(80, 10)] };
    const counter = { closed: true, nodes: [node(15, 2), node(16, 4), node(18, 2)] };
    const f = setup([outer, counter]);
    f.editor.createShape({ id: 'shape:group', type: 'group', x: 40, y: 90, rotation: .35 });
    f.editor.updateShape({ id: 'shape:curve', parentId: 'shape:group', rotation: .67 });
    const original = structuredClone(f.only());
    selectCadNode(f.editor, 0, 1);
    assert.ok(breakCadCurveNodes(f.editor));
    assert.deepEqual(selected(f), [index(0, 0), index(0, 3)]);
    assert.equal(f.only().props.contours[0].closed, false);
    const opened = structuredClone(f.only());
    assert.ok(joinSelectedCadNodes(f.editor));
    assert.deepEqual(f.only(), { ...original, props: { ...original.props, contours: [
      { closed: true, nodes: [outer.nodes[1], outer.nodes[2], outer.nodes[0]] }, counter
    ] } });
    assert.deepEqual(selected(f), [index(0, 0)]);
    f.editor.bailToMark(f.marks[2].id);
    assert.deepEqual(f.only(), opened);
    f.editor.bailToMark(f.marks[0].id);
    assert.deepEqual(f.only(), original);
  });

  it('joins the explicitly chosen pair in all four orientations independently of click order', () => {
    const first = { closed: false, nodes: [
      { ...node(10, 0), outY: 9 }, { ...node(25, 8), inX: -4 }
    ] };
    const second = { closed: false, nodes: [
      { ...node(20, 0), outX: 7 }, { ...node(35, 8), inY: -5 }
    ] };
    const counter = { closed: true, nodes: [node(15, 2), node(16, 4), node(18, 2)] };
    for (const a of [0, 1]) for (const b of [0, 1]) {
      const f = setup([first, counter, second]);
      setSelectedCadNodes(f.editor, [index(2, b), index(0, a)]);
      assert.ok(joinSelectedCadNodes(f.editor));
      const [result, untouched] = f.only().props.contours;
      assert.deepEqual(untouched, counter);
      assert.equal(f.only().props.contours.length, 2);
      assert.deepEqual(selected(f), [index(0, 1)]);
      assert.equal(result.closed, false);
      const [start, mid, end] = result.nodes, A = first.nodes[a], B = second.nodes[b];
      assert.deepEqual([mid.x, mid.y], [(A.x + B.x) / 2, (A.y + B.y) / 2]);
      assert.deepEqual([start.x, end.x], a === 0 ? [second.nodes[1-b].x, first.nodes[1].x] : [first.nodes[0].x, second.nodes[1-b].x]);
      assert.deepEqual([mid.inX, mid.inY, mid.outX, mid.outY], a === 0
        ? [...(b === 0 ? [B.outX, B.outY] : [B.inX, B.inY]), A.outX, A.outY]
        : [A.inX, A.inY, ...(b === 0 ? [B.outX, B.outY] : [B.inX, B.inY])]);
    }
  });

  it('breaks multiple nodes on open and closed subpaths and retains all cubic segments exactly once', () => {
    const open = { closed: false, nodes: [0, 20, 45, 80].map((x, i) => ({ ...node(x, 13 * i), inY: -5, outX: 7 })) };
    const closed = { closed: true, nodes: [node(0, 0), node(20, 20), node(40, 0), node(15, -30)] };
    const f = setup([open, closed]);
    setSelectedCadNodes(f.editor, [index(0, 0), index(0, 2), index(0, 1), index(1, 1), index(1, 3)]);
    assert.ok(breakCadCurveNodes(f.editor));
    const paths: CadContour[] = f.only().props.contours;
    assert.deepEqual(paths.map(c => [c.closed, c.nodes.map(n => n.x)]), [
      [false, [0, 20]], [false, [20, 45]], [false, [45, 80]], [false, [20, 40, 15]], [false, [15, 0, 20]]
    ]);
    const cubics = (contours: CadContour[]) => contours.flatMap(c => c.nodes.slice(0, c.closed ? undefined : -1)
      .map((n, i) => cubicPoints(n, c.nodes[(i+1) % c.nodes.length]).map(({ x, y }) => [x,y]).flat().join(','))).sort();
    assert.deepEqual(cubics(paths), cubics([open, closed]));
    assert.equal(selected(f).length, 8);
    assert.equal(f.marks.length, 2);
  });

  it('rejects a two-node closure, unbreakable ends, locked artwork and topology above document limits', () => {
    const f = setup([{ closed: false, nodes: [node(0, 0), node(10, 0)] }]);
    selectAllCadNodes(f.editor);
    assert.equal(joinSelectedCadNodes(f.editor), false);
    assert.equal(breakCadCurveNodes(f.editor), false);
    f.only().props.contours[0].nodes.push(node(80, 25));
    selectCadNode(f.editor, 0, 1);
    f.state.isReadonly = true;
    assert.equal(breakCadCurveNodes(f.editor), false);
    f.state.isReadonly = false;
    f.only().props.contours[0].nodes = Array.from({ length: 4096 }, (_, x) => node(x, 5));
    selectCadNode(f.editor, 0, 1);
    assert.equal(breakCadCurveNodes(f.editor), false);
    f.only().props.contours = Array.from({ length: 512 }, () => ({ closed: false, nodes: [node(0,0),node(1,1),node(2,0)] }));
    selectCadNode(f.editor, 0, 1);
    assert.equal(breakCadCurveNodes(f.editor), false);
    setSelectedCadNodes(f.editor, [index(0, 0), index(511, 2)]);
    f.only().isLocked = true;
    assert.equal(joinSelectedCadNodes(f.editor), false);
    assert.equal(f.marks.length, 0);
  });
});
