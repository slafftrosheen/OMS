import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { getCadSelectionPageBounds } from '../../src/lib/components/canvas/cad-bounds';
import { CAD_PROJECTION_LIMIT } from '../../src/lib/components/canvas/cad-projected-bounds';
import { nodeAt } from '../../src/lib/components/canvas/cad-curves';
import { capturePickAngleSnap } from '../../src/lib/components/canvas/drawing-pick-projection';
import type { DrawingGuide } from '../../src/lib/components/canvas/drawing-guides';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
const zero = { x: 0, y: 0 }, n = Math.SQRT1_2;
const guide = (x: number, y: number, angle = 45, id = 'guide:one'): DrawingGuide =>
  ({ id, axis: 'angle', angle, pivot: { x, y }, visible: false, locked: true });

function capture(editor: any, ids: string[], guides: DrawingGuide[]) {
  editor.setSelectedShapes(ids);
  return capturePickAngleSnap(editor, editor.getSelectedShapes(), getCadSelectionPageBounds(editor)!, guides);
}

function circle() {
  const { editor } = fixture();
  editor.createShape({ id: 'shape:ring', type: 'cad-ellipse', props: { w: 100, h: 100 } });
  return editor;
}

describe('Pick selection support along angled guidelines', () => {
  it('uses the true circle tangent and never acquires the empty corner of its box', () => {
    const editor = circle(), base = { x: 97, y: -3 };
    const snap = capture(editor, ['shape:ring'], [guide(150 + 50 * n, 50 + 50 * n)]);
    const hit = snap(base, base, true, true, 8)!;
    assert.equal(hit.guide.anchor, 'end');
    near(hit.delta.x, 3); near(hit.delta.y, 3);
    const phantom = capture(editor, ['shape:ring'], [guide(200, 100)]);
    assert.equal(phantom(base, base, true, true, 8), undefined);
  });

  it('accounts for rotation through the parent and preserves the true minor radius', () => {
    const { editor } = fixture();
    editor.createShape({ id: 'shape:group', type: 'group', x: 50, y: 100, rotation: Math.PI / 6 });
    editor.createShape({ id: 'shape:ellipse', type: 'cad-ellipse', parentId: 'shape:group',
      rotation: Math.PI / 12, props: { w: 120, h: 40 } });
    // The local Y axis is perpendicular to a guide at -45 degrees.
    const raw = { x: 4, y: -4 };
    const hit = capture(editor, ['shape:ellipse'], [guide(50 - 40 * n, 100 + 40 * n, 315)])(raw, raw, true, true, 8)!;
    assert.equal(hit.guide.anchor, 'end');
    near(hit.delta.x, -4); near(hit.delta.y, 4);
  });

  it('uses a cubic interior extremum and keeps a finite arc inside its stored sweep', () => {
    const { editor } = fixture();
    editor.createShape({ id: 'shape:arch', type: 'cad-bezier', rotation: -Math.PI / 4,
      props: { contours: [{ closed: false, nodes: [{ ...nodeAt(zero), outY: 100 }, { ...nodeAt({ x: 100, y: 0 }), inY: 100 }] }] } });
    const raw = { x: 2, y: 2 };
    const arch = capture(editor, ['shape:arch'], [guide(75 * n, 75 * n)])(raw, raw, true, true, 8)!;
    assert.equal(arch.guide.anchor, 'end');
    near(arch.delta.x, -2); near(arch.delta.y, -2);
    editor.createShape({ id: 'shape:arc', type: 'cad-arc', props: { radius: 50, startAngle: 0, endAngle: 90 } });
    assert.equal(capture(editor, ['shape:arc'], [guide(50 * n, 50 * n)])(zero, zero, true, true, 8), undefined);
    const endpoint = capture(editor, ['shape:arc'], [guide(50, 0)])(raw, raw, true, true, 8)!;
    assert.equal(endpoint.guide.anchor, 'end');
    near(endpoint.delta.x, -2); near(endpoint.delta.y, -2);
  });

  it('acquires on raw coordinates but corrects the native grid without moving a locked axis', () => {
    const snap = capture(circle(), ['shape:ring'], [guide(70 + 50 * n, 50 + 50 * n)]);
    const base = { x: 10, y: 0 }, raw = { x: 17, y: 0 };
    assert.equal(snap(base, raw, true, false, 2.9), undefined);
    const x = snap(base, raw, true, false, 3.1)!;
    near(x.delta.x, 10); near(x.delta.y, 0);
    const y = snap({ x: 12, y: 0 }, { x: 17, y: 6 }, false, true, 3)!;
    near(y.delta.x, 0); near(y.delta.y, 8);
    assert.equal(snap(base, raw, false, false, 8), undefined);
  });

  it('captures every selected leaf once for parallel and reversed guides before translation', () => {
    const editor = circle();
    editor.createShape({ id: 'shape:other', type: 'cad-ellipse', x: 200, props: { w: 100, h: 100 } });
    const ids = ['shape:ring', 'shape:other'];
    editor.setSelectedShapes(ids);
    const bounds = getCadSelectionPageBounds(editor)!, transform = editor.getShapePageTransform;
    let reads = 0;
    editor.getShapePageTransform = (shape: any) => { reads++; return transform(shape); };
    const snap = capturePickAngleSnap(editor, editor.getSelectedShapes(), bounds, [
      guide(510, 100), guide(380, 210, 45, 'guide:two'), guide(250 + 50 * n, 50 + 50 * n, 225, 'guide:reverse'),
    ]);
    assert.equal(reads, 2);
    editor.updateShape({ id: ids[1], x: 250 });
    for (const x of [3, 5, 9]) {
      const raw = { x, y: 0 }, hit = snap(raw, raw, true, true, 8)!;
      assert.equal(hit.guide.id, 'guide:reverse');
      assert.equal(hit.guide.anchor, 'start');
      near(hit.delta.x, -x / 2); near(hit.delta.y, -x / 2);
    }
    assert.equal(reads, 2);
  });

  it('limits dense geometry work across all directions and never repeats it on ticks', () => {
    const { editor } = fixture();
    const points = Array.from({ length: 250 }, (_, x) => ({ x, y: x % 50 }));
    editor.createShape({ id: 'shape:long', type: 'cad-path', props: { points } });
    editor.setSelectedShapes(['shape:long']);
    const bounds = getCadSelectionPageBounds(editor)!, transform = editor.getShapePageTransform;
    let reads = 0;
    editor.getShapePageTransform = (shape: any) => { reads++; return transform(shape); };
    const guides = Array.from({ length: 100 }, (_, i) => guide(250, 50, i + 1, 'guide:' + i));
    const snap = capturePickAngleSnap(editor, editor.getSelectedShapes(), bounds, guides);
    for (let x = 0; x < 20; x++) snap(zero, { x, y: 1 }, true, true, 8);
    assert.equal(reads, Math.ceil(CAD_PROJECTION_LIMIT / points.length));
  });

  it('retains the actual side midpoint of a page-aligned rectangular layout', () => {
    const { editor } = fixture();
    editor.createShape({ id: 'shape:panel', type: 'geo', props: { geo: 'rectangle', w: 200, h: 40, growY: 0 } });
    const raw = { x: 2, y: 2 };
    const hit = capture(editor, ['shape:panel'], [guide(200, 20)])(raw, raw, true, true, 8)!;
    assert.equal(hit.guide.anchor, 'end');
    near(hit.delta.x, -2); near(hit.delta.y, -2);
  });

  it('falls back to the entire selection box on unsupported artwork, never to a partial range', () => {
    const editor = circle();
    editor.createShape({ id: 'shape:ink', type: 'draw', x: 200, props: { w: 100, h: 100 } });
    const raw = { x: 3, y: 3 };
    const hit = capture(editor, ['shape:ring', 'shape:ink'], [guide(300, 100)])(raw, raw, true, true, 8)!;
    assert.equal(hit.guide.anchor, 'end');
    near(hit.delta.x, -3); near(hit.delta.y, -3);
  });
});
