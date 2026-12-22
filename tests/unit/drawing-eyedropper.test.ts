import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { DrawingEyedropperTool, appearanceBrush, changeAppearanceBrush } from '../../src/lib/components/canvas/DrawingEyedropperTool';
import { applyDrawingAppearance, getDrawingAppearance } from '../../src/lib/components/canvas/drawing-appearance';
import { firstDrawingPickHit } from '../../src/lib/components/canvas/drawing-pick-hit';
import { VECTOR_DEFAULT_PAINT } from '../../src/lib/components/canvas/cad-paint';

function setup() {
  const f = fixture(), { editor } = f;
  let hinted: string[] = [];
  editor.options.hitTestMargin = 0;
  editor.getCurrentPageRenderingShapesSorted = editor.getCurrentPageShapesSorted;
  editor.findShapeAncestor = () => undefined;
  editor.getShapePageBounds = (s: any) => ({ containsPoint: (p: any) => p.x >= s.x && p.x < s.x + 80 });
  editor.isPointInShape = () => true;
  editor.getContainer = () => ({ querySelector: () => null });
  editor.cancelDoubleClick = () => {};
  editor.setHintingShapes = (ids: string[]) => { hinted = ids; };
  editor.createShape({ id: 'shape:source', type: 'cad-ellipse', opacity: .4, isLocked: true,
    props: { w: 80, h: 40 }, meta: { omsObjectName: 'Sample', omsVectorPaint: { ...VECTOR_DEFAULT_PAINT, fill: '#ff2211', stroke: '#112233', strokeWidth: 3 } } });
  for (const [i, id] of ['shape:b', 'shape:c'].entries()) {
    editor.createShape({ id, type: 'cad-path', x: (i + 1) * 100, props: { closed: true,
      points: [{ x: 0, y: 0 }, { x: 80, y: 0 }, { x: 0, y: 60 }] },
      meta: { omsObjectName: id, omsVectorPaint: { ...VECTOR_DEFAULT_PAINT, fill: '#aaaaaa', stroke: '#22ff22' } } });
  }
  editor.setSelectedShapes(['shape:b']);
  editor.setCurrentTool('eyedropper');
  const tool = new DrawingEyedropperTool(editor);
  tool.onEnter();
  const event = (shiftKey: boolean, pointerId = 1) => ({ button: 0, pointerId, shiftKey }) as any;
  function down(x: number, shift = false) {
    editor.inputs.currentPagePoint = { x, y: 10 };
    tool.onPointerDown!(event(shift));
  }
  function click(x: number, shift = false) { down(x, shift); tool.onPointerUp!(event(shift)); }
  return { ...f, tool, click, down, event, hinted: () => hinted, brush: appearanceBrush(editor) };
}

describe('Attributes eyedropper', () => {
  it('samples a locked reference, applies selected fields repeatedly and undoes each click independently', () => {
    const { editor, marks, click, brush } = setup();
    click(10);
    assert.equal(firstDrawingPickHit(editor, editor.inputs.currentPagePoint), undefined);
    assert.equal(brush.get().phase, 'apply');
    assert.equal(getDrawingAppearance(editor)?.name, 'Sample');
    assert.equal(marks.length, 0);
    changeAppearanceBrush(editor, 'outline');
    changeAppearanceBrush(editor, 'opacity');
    const before = structuredClone(editor.getShape('shape:c'));
    click(110); click(210);
    assert.equal(marks.length, 4);
    for (const id of ['shape:b', 'shape:c']) {
      const shape = editor.getShape(id);
      assert.equal(shape.meta.omsVectorPaint.fill, '#ff2211');
      assert.equal(shape.meta.omsVectorPaint.stroke, '#22ff22');
      assert.equal(shape.opacity, 1);
      assert.equal(shape.meta.omsObjectName, id);
    }
    assert.deepEqual(editor.getSelectedShapeIds(), ['shape:b']);
    assert.equal(editor.getCurrentToolId(), 'eyedropper');
    editor.bailToMark(marks[2].id);
    assert.deepEqual(editor.getShape('shape:c'), before);
    assert.equal(editor.getShape('shape:b').meta.omsVectorPaint.fill, '#ff2211');
  });

  it('resamples with Shift and applies to a whole selection in one transaction', () => {
    const { editor, click, marks, brush } = setup();
    click(10); click(210, true);
    assert.equal(getDrawingAppearance(editor)?.name, 'shape:c');
    assert.equal(marks.length, 0);
    changeAppearanceBrush(editor, 'sample');
    click(10);
    editor.setSelectedShapes(['shape:b', 'shape:c']);
    assert.deepEqual(applyDrawingAppearance(editor, brush.get().fields, editor.getSelectedShapeIds()), { ok: true, count: 2 });
    assert.equal(marks.length, 2);
    assert.equal(editor.getCurrentToolId(), 'eyedropper');
    click(110);
    assert.equal(brush.get().notice, 'unchanged');
    assert.equal(marks.length, 2);
  });

  it('keeps the outline protected across Shift samples and rejects an empty channel mask', () => {
    const { editor, click, brush, marks } = setup();
    click(110);
    changeAppearanceBrush(editor, 'outline');
    click(10, true);
    assert.deepEqual(brush.get().fields, { fill: true, outline: false, opacity: true });
    click(210);
    const target = editor.getShape('shape:c');
    assert.equal(target.meta.omsVectorPaint.stroke, '#22ff22');
    assert.equal(target.meta.omsVectorPaint.fill, '#ff2211');
    assert.equal(target.opacity, .4);
    changeAppearanceBrush(editor, 'fill');
    changeAppearanceBrush(editor, 'opacity');
    click(110);
    assert.equal(brush.get().notice, 'fieldsRequired');
    assert.equal(marks.length, 2);
  });

  it('never applies through a locked object, into an order form or after a readonly transition', () => {
    const { editor, click, marks, state, brush } = setup();
    click(10);
    editor.createShape({ ...editor.getShape('shape:source'), id: 'shape:over', x: 100 });
    click(110);
    assert.equal(brush.get().notice, 'protected');
    editor.createShape({ id: 'shape:form', type: 'order-details', x: 400, props: {} });
    editor.updateShape({ id: 'shape:c', parentId: 'shape:form' });
    click(210);
    assert.equal(brush.get().notice, 'incompatible');
    state.isReadonly = true;
    click(110);
    assert.equal(marks.length, 0);
  });

  it('rejects a changed target, changed settings, drag, interruption and mismatched pointer', () => {
    const { editor, tool, event, marks, down, click, brush } = setup();
    click(10);
    down(110);
    editor.updateShape({ id: 'shape:b', y: 1 });
    tool.onPointerUp!(event(false));
    assert.equal(brush.get().notice, 'selectionChanged');
    down(110); changeAppearanceBrush(editor, 'fill'); tool.onPointerUp!(event(false));
    down(110); editor.inputs.isDragging = true; tool.onPointerMove!(event(false));
    editor.inputs.isDragging = false; tool.onPointerUp!(event(false));
    down(110); tool.onInterrupt(); tool.onPointerUp!(event(false));
    down(110); tool.onPointerUp!(event(false, 2)); tool.onExit();
    assert.equal(marks.length, 0);
  });

  it('drops the hover highlight on exit and keeps only the clipboard between sessions', () => {
    const { editor, tool, click, brush, hinted, event } = setup();
    click(10); tool.onPointerMove!(event(false));
    assert.deepEqual(hinted(), ['shape:source']);
    tool.onExit();
    assert.deepEqual(hinted(), []);
    tool.onEnter();
    assert.equal(brush.get().phase, 'sample');
    assert.equal(brush.get().source?.name, 'Sample');
    assert.equal(getDrawingAppearance(fixture().editor), null);
    tool.onCancel();
    assert.equal(editor.getCurrentToolId(), 'select');
  });
});
