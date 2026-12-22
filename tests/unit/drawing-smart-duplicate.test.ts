import { describe, it } from 'vitest';
import { createShapeId } from '@tldraw/tldraw';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { CAD_MAX_COORDINATE } from '../../src/lib/components/canvas/cad-settings';
import { registerCanvasDraft } from '../../src/lib/components/canvas/canvas-document';
import { canDuplicateMovingSelection, duplicateDrawingSelection } from '../../src/lib/components/canvas/drawing-duplicate';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
const zero = { x: 0, y: 0 };
const quarter = Math.PI / 2;

function setup() {
  const f = fixture();
  const { editor, state } = f;
  let next = 0;
  Object.assign(editor, {
    getCamera: () => ({ ...zero, z: 1 }), setCamera() {}, stopCameraAnimation() {},
    updateInstanceState: (patch: object) => Object.assign(state, patch),
    duplicateShapes(ids: string[], offset = zero) {
      // Exercise an editor returning the copies in the opposite order.
      const copies = ids.map(id => {
        const shape = editor.getShape(id), point = editor.getShapePageTransform(shape).point();
        const local = editor.getPointInParentSpace(shape, { x: point.x + offset.x, y: point.y + offset.y });
        const copyId = `shape:copy${++next}`;
        editor.createShape({ ...shape, id: copyId, x: local.x, y: local.y });
        return copyId;
      });
      editor.setSelectedShapes(copies.reverse());
    }
  });
  const add = (name: string, x: number, y: number, parentId = 'page:one') => {
    const id = 'shape:' + name;
    editor.createShape({ id, type: 'geo', x, y, parentId, props: { w: 20, h: 10 } });
    return id;
  };
  return { ...f, add };
}

describe('Pick smart duplicate', () => {
  it('continues a common pivot plus translation on a reversed selection through several turns', () => {
    const { editor, add, marks } = setup();
    const a = add('a', 100, 10), b = add('b', 140, 40);
    editor.setSelectedShapes([a, b]);
    assert.equal(duplicateDrawingSelection(editor, zero), true);
    for (const shape of editor.getSelectedShapes()) {
      editor.updateShape({ id: shape.id, x: 200 - shape.y, y: 20 + shape.x, rotation: quarter });
    }
    const before = marks.length;
    for (const target of [[[40, 180], [80, 210]], [[-10, 100], [20, 60]], [[140, 40], [100, 10]]]) {
      assert.equal(duplicateDrawingSelection(editor), true);
      const positions = editor.getSelectedShapes().map((s: any) => [Math.round(s.x), Math.round(s.y)]);
      assert.deepEqual(positions.sort((l: number[], r: number[]) => l[0] - r[0]), target.slice().sort((l, r) => l[0] - r[0]));
    }
    editor.bailToMark(marks[before].id);
    assert.equal(editor.getCurrentPageShapeIds().size, 4);
    assert.equal(editor.getShape(a).x, 100);
  });

  it('computes page rotation through a rotated parent and respects an explicit in-place reset', () => {
    const { editor, add, only } = setup();
    editor.createShape({ id: 'shape:group', type: 'group', x: 100, rotation: quarter });
    editor.setSelectedShapes([add('a', 20, 0, 'shape:group')]);
    assert.equal(duplicateDrawingSelection(editor, zero), true);
    editor.updateShape({ id: only().id, x: 0, y: 20, rotation: quarter });
    assert.equal(duplicateDrawingSelection(editor), true);
    near(only().x, -20); near(only().y, 0); near(only().rotation, Math.PI);
    assert.equal(duplicateDrawingSelection(editor, zero), true);
    assert.equal(duplicateDrawingSelection(editor), true);
    near(only().x, -20); near(only().rotation, Math.PI);
  });

  it('keeps the normal displacement after a non-rigid edit or style change', () => {
    for (const change of [{ x: 125 }, { rotation: quarter }, { opacity: .6 }]) {
      const { editor, add } = setup();
      editor.setSelectedShapes([add('a', 0, 0), add('b', 100, 0)]);
      assert.equal(duplicateDrawingSelection(editor, { x: 10, y: 2 }), true);
      const [first, second] = editor.getSelectedShapes();
      editor.updateShape({ id: first.id, ...change });
      assert.equal(duplicateDrawingSelection(editor), true);
      const [copy] = editor.getSelectedShapes();
      near(copy.x, second.x + 10); near(copy.y, second.y + 2); near(copy.rotation, 0);
    }
  });

  it('rolls back a refused rotation and can retry the identical step without extra capacity', () => {
    const { editor, add, only, marks } = setup();
    editor.setSelectedShapes([add('a', 20, 0)]);
    assert.equal(duplicateDrawingSelection(editor, zero), true);
    const id = only().id;
    editor.updateShape({ id, x: 0, y: 20, rotation: quarter });
    const native = editor.updateShapes, before = marks.length;
    editor.updateShapes = () => {};
    assert.equal(duplicateDrawingSelection(editor), false);
    assert.equal(only().id, id); assert.equal(marks.length, before);
    assert.equal(editor.getCurrentPageShapeIds().size, 2);
    editor.updateShapes = native;
    editor.options.maxShapesPerPage = 3;
    assert.equal(duplicateDrawingSelection(editor), true);
    near(only().x, -20); near(only().rotation, Math.PI);
  });

  it('rejects a rotated result outside the drawing even if its origin fits', () => {
    const { editor, add, only } = setup();
    editor.setSelectedShapes([add('a', 0, 0)]);
    assert.equal(duplicateDrawingSelection(editor, zero), true);
    const id = only().id;
    editor.updateShape({ id, x: -CAD_MAX_COORDINATE + 15, y: 0, rotation: quarter });
    assert.equal(duplicateDrawingSelection(editor), false);
    assert.equal(only().id, id); assert.equal(editor.getCurrentPageShapeIds().size, 2);
  });

  it('protects order records, their ancestors and children, and leaves active CAD drafts alone', () => {
    const { editor, add } = setup();
    const group = 'shape:group', form = 'shape:form';
    editor.createShape({ id: group, type: 'group' });
    editor.createShape({ id: form, type: 'order-details', parentId: group });
    for (const id of [group, form, add('child', 0, 0, form)]) {
      editor.setSelectedShapes([id]);
      assert.equal(canDuplicateMovingSelection(editor), false);
      assert.equal(duplicateDrawingSelection(editor), false);
    }
    editor.setSelectedShapes([add('free', 200, 300)]);
    const release = registerCanvasDraft(editor, () => ({ id: createShapeId('preview'), props: null }));
    assert.equal(duplicateDrawingSelection(editor), false);
    release();
    assert.equal(duplicateDrawingSelection(editor), true);
  });
});
