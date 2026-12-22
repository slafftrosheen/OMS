import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { Editor, getIndices } from '@tldraw/tldraw';
import { fixture } from '../helpers/cad-editor';
import { applyPickQuickTransform, pickQuickAvailability } from '../../src/lib/components/canvas/drawing-pick-quick-transform';
import { getCadSelection } from '../../src/lib/components/canvas/cad-geometry';
import { TRANSFORM_ANCHORS } from '../../src/lib/components/canvas/drawing-transform';
import { registerCanvasDraft } from '../../src/lib/components/canvas/canvas-document';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
const points = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 13, y: 20 }];
function setup() {
  const f = fixture();
  let camera = { x: 12, y: 34, z: 1 };
  Object.assign(f.editor, {
    getCamera: () => camera, setCamera: (value: any) => { camera = value; },
    store: { extractingChanges: (fn: () => void) => { fn(); return { added: {}, removed: {}, updated: {} }; },
      applyDiff: () => {}, getStoreSnapshot: () => ({ shapes: [...f.shapes.values()] }) },
    createShapes: (shapes: any[]) => shapes.forEach(s => f.editor.createShape(s)),
    createBindings: () => {}, deleteBindings: () => {}, duplicateShapes: Editor.prototype.duplicateShapes
  });
  f.editor.createShape({ id: 'shape:panel', index: getIndices(1)[0], type: 'cad-path', x: 100, y: 40,
    props: { points, closed: true }, meta: { omsObjectName: 'Panel' } });
  f.editor.setSelectedShapes(['shape:panel']);
  return f;
}
function world(f: ReturnType<typeof setup>, shape = f.only()) {
  const matrix = f.editor.getShapePageTransform(shape);
  return shape.props.points.map((p: { x:number; y:number }) => matrix.applyToPoint(p));
}

describe('Pick bar quick transforms', () => {
  it('rotates through all nine references and restores the original in one undo', () => {
    for (const anchor of TRANSFORM_ANCHORS) {
      const f = setup(), before = structuredClone(f.only()), original = world(f);
      const pivot = getCadSelection(f.editor, null, anchor)!;
      assert.ok(applyPickQuickTransform(f.editor, 'rotate-left', anchor));
      world(f).forEach((p: any, i: number) => {
        near(p.x, pivot.x + original[i].y - pivot.y);
        near(p.y, pivot.y - original[i].x + pivot.x);
      });
      assert.equal(f.marks.length, 2);
      f.editor.bailToMark(f.marks[0].id);
      assert.deepEqual(f.only(), before);
    }
  });

  it('mirrors the actual vertices about page axes through the chosen point inside rotated groups', () => {
    for (const action of ['flip-horizontal', 'flip-vertical'] as const) {
      const f = setup();
      f.editor.createShape({ id: 'shape:group', type: 'group', x: 230, y: -70, rotation: .51 });
      f.editor.updateShape({ id: 'shape:panel', rotation: .31, parentId: 'shape:group' });
      const pivot = getCadSelection(f.editor, null, 'bottom-left')!, original = world(f);
      assert.ok(applyPickQuickTransform(f.editor, action, 'bottom-left'));
      world(f).forEach((p: any, i: number) => {
        near(p.x, action === 'flip-horizontal' ? 2 * pivot.x - original[i].x : original[i].x);
        near(p.y, action === 'flip-vertical' ? 2 * pivot.y - original[i].y : original[i].y);
      });
      assert.equal(f.only().parentId, 'shape:group');
      assert.equal(f.only().meta.omsObjectName, 'Panel');
    }
  });

  it('selects only the transformed copy and keeps the original and viewport', () => {
    for (const action of ['flip-horizontal', 'rotate-right'] as const) {
      const f = setup(), before = structuredClone(f.only());
      assert.ok(applyPickQuickTransform(f.editor, action, 'right', true));
      assert.equal(f.shapes.size, 2);
      assert.deepEqual(f.editor.getShape(before.id), before);
      assert.notEqual(f.only().id, before.id);
      const first = world(f)[0];
      near(first.x, action === 'rotate-right' ? 150 : 180);
      near(first.y, action === 'rotate-right' ? 10 : 40);
      assert.deepEqual(f.editor.getCamera(), { x: 12, y: 34, z: 1 });
      assert.equal(f.marks.length, 2);
      f.editor.bailToMark(f.marks[0].id);
      assert.equal(f.shapes.size, 1);
    }
  });

  it('mirrors a group and another object around a shared reference exactly once', () => {
    const f = setup();
    f.editor.createShape({ id: 'shape:group', type: 'group' });
    f.editor.updateShape({ id: 'shape:panel', parentId: 'shape:group' });
    f.editor.createShape({ id: 'shape:ring', type: 'cad-ellipse', x: 200, y: 40, props: { w: 60, h: 30 } });
    f.editor.setSelectedShapes(['shape:group', 'shape:panel', 'shape:ring']);
    assert.ok(applyPickQuickTransform(f.editor, 'flip-horizontal', 'center'));
    near(world(f, f.editor.getShape('shape:panel'))[0].x, 260);
    near(f.editor.getShape('shape:ring').x, 100);
    assert.deepEqual(f.editor.getSelectedShapeIds(), ['shape:group', 'shape:ring']);
  });

  it('refuses locked, read-only, bound, protected and active draft selections', () => {
    for (const kind of ['locked', 'readonly', 'binding', 'form', 'draft', 'clipped']) {
      const f = setup();
      if (kind === 'locked') f.editor.updateShape({ id: f.only().id, isLocked: true });
      if (kind === 'readonly') f.state.isReadonly = true;
      if (kind === 'binding') f.state.bindings.push({});
      if (kind === 'clipped') f.editor.updateShape({ id: f.only().id, mask: [{ x: 1, y: 2 }] });
      if (kind === 'form') {
        f.editor.createShape({ id: 'shape:form', type: 'order-details' });
        f.editor.updateShape({ id: f.only().id, parentId: 'shape:form' });
      }
      if (kind === 'draft') registerCanvasDraft(f.editor, () => ({ id: f.only().id, props: null }));
      const original = structuredClone(f.only());
      assert.equal(applyPickQuickTransform(f.editor, 'rotate-right', 'top-left'), false);
      assert.equal(applyPickQuickTransform(f.editor, 'flip-horizontal', 'right', true), false);
      assert.deepEqual(f.only(), original);
      assert.equal(f.marks.length, 0);
    }
  });

  it('blocks unsupported artwork, partial updates, and incomplete or oversized copies', () => {
    const f = setup(), original = structuredClone(f.only());
    f.editor.updateShapes = () => {};
    assert.equal(applyPickQuickTransform(f.editor, 'flip-vertical', 'center'), false);
    assert.deepEqual(f.only(), original);
    f.editor.duplicateShapes = () => {};
    assert.equal(applyPickQuickTransform(f.editor, 'flip-horizontal', 'right', true), false);
    f.editor.options.maxShapesPerPage = 1;
    assert.equal(applyPickQuickTransform(f.editor, 'flip-horizontal', 'right', true), false);
    assert.equal(f.marks.length, 0);
    f.editor.updateShape({ id: f.only().id, type: 'text' });
    assert.equal(pickQuickAvailability(f.editor).mirror, false);
  });
});
