import type { TLShapeId } from '@tldraw/tldraw';
import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { readPickLine, editPickLine } from '../../src/lib/components/canvas/drawing-pick-line';
import { makeDimensionLink, resolveDimensionLink } from '../../src/lib/components/canvas/cad-dimension-links';
import { canvasPointToCad, DEFAULT_CAD_SETTINGS } from '../../src/lib/components/canvas/cad-settings';

describe('Pick line dimensions', () => {
  for (const type of ['cad-path', 'line']) it('edits '+type+' in page space about its first node', () => {
    const { editor } = fixture();
    const id = 'shape:segment' as TLShapeId;
    const start = { x: 2, y: 5 }, end = { x: 22, y: 12 };
    const points = { b: { ...end, id:'b', index:'a2' }, a: { ...start, id:'a', index:'a1' } };
    editor.createShape({ id:'shape:group', type:'group', x:30, y:60, rotation:0.7 });
    editor.createShape({ id, type, parentId:'shape:group', x:14, y:20, rotation:0.4,
      props:type === 'line' ? {spline:'line', points} : {closed:false, points:[start,end]} });
    editor.setSelectedShapes([id]);
    const settings = {...DEFAULT_CAD_SETTINGS, unit:'cm' as const, scale:3};
    const initial = readPickLine(editor,settings)!;
    assert.ok(editPickLine(editor,id,settings,'length',25));
    assert.ok(editPickLine(editor,id,settings,'bearing',-45));
    const actual = readPickLine(editor,settings)!;
    assert.ok(Math.abs(actual.length - 25) < 1e-8);
    assert.ok(Math.abs(actual.bearing - 315) < 1e-8);
    assert.deepEqual(actual.start,initial.start);
    assert.deepEqual(editor.getSelectedShapeIds(),[id]);
    if(type === 'line') assert.equal(editor.getShape(id).props.points.b.index, 'a2');
    assert.equal(editPickLine(editor,id,settings,'length',0),false);
    editor.updateShape({id:'shape:group',type:'group',isLocked:true});
    assert.equal(editPickLine(editor,id,settings,'bearing',90),false);
    assert.deepEqual(readPickLine(editor,settings),actual);
  });

  for (const type of ['cad-path', 'line']) it('pins the midpoint and last node of a nested '+type+' without reversing direction', () => {
    const { editor, marks } = fixture();
    const id = 'shape:line' as TLShapeId;
    const a = { x: 2, y: 1 }, b = { x: 37, y: -7 };
    const points = { b:{...b, id:'b', index:'a2'}, a:{...a, id:'a', index:'a1'} };
    editor.createShape({ id:'shape:parent', type:'group', x:30, y:60, rotation:0.7 });
    editor.createShape({ id, type, parentId:'shape:parent', rotation:-0.4,
      props:type === 'line' ? {spline:'line',points} : {closed:false,points:[a,b]} });
    editor.setSelectedShapes([id]);
    const settings = { ...DEFAULT_CAD_SETTINGS, unit:'in' as const, scale:2, originX:24, originY:35 };
    const read = () => readPickLine(editor, settings)!;
    const initial = read();
    assert.ok(editPickLine(editor, id, settings, 'length', 5, 'middle'));
    assert.equal(marks.length, 2);
    assert.ok(editPickLine(editor, id, settings, 'bearing', 450, 'middle'));
    const centred = read();
    for (const axis of ['x','y'] as const) {
      assert.ok(Math.abs(centred.start[axis] + centred.end[axis] - initial.start[axis] - initial.end[axis]) < 1e-8);
    }
    assert.ok(Math.abs(centred.end.y - centred.start.y + 240) < 1e-8);
    assert.ok(editPickLine(editor, id, settings, 'length', 8, 'end'));
    assert.ok(editPickLine(editor, id, settings, 'bearing', -30, 'end'));
    const pinned = read();
    assert.deepEqual(pinned.end, centred.end);
    assert.ok(Math.abs(pinned.length - 8) < 1e-8);
    assert.ok(Math.abs(pinned.bearing - 330) < 1e-8);
    assert.ok(editPickLine(editor, id, settings, 'startY', 1.25));
    assert.deepEqual(read().end, pinned.end);
    assert.ok(Math.abs(canvasPointToCad(read().start, settings).y - 1.25) < 1e-8);
    assert.ok(Math.abs(read().start.x - pinned.start.x) < 1e-8);
    if (type === 'line') {
      const updated = editor.getShape(id).props.points;
      assert.deepEqual([updated.a.id,updated.a.index,updated.b.id,updated.b.index], ['a','a1','b','a2']);
    }
  });

  it('updates both absolute endpoints in drawing units and keeps aligned dimensions attached', () => {
    const { editor } = fixture();
    const id = 'shape:source' as TLShapeId;
    editor.createShape({ id, type:'cad-path', x:80, y:140, props:{closed:false,points:[{x:0,y:0},{x:120,y:20}]} });
    editor.setSelectedShapes([id]);
    const link = makeDimensionLink(editor.getSelectedShapes(), 'aligned');
    const settings = { ...DEFAULT_CAD_SETTINGS, originX:100, originY:200, scale:3, unit:'cm' as const };
    for (const [field, value] of [['startX',-12],['startY',2.5],['endX',19],['endY',-6]] as const) {
      assert.ok(editPickLine(editor, id, settings, field, value));
    }
    const { start, end } = readPickLine(editor, settings)!;
    assert.deepEqual(resolveDimensionLink(editor, link, editor.getCurrentPageId()), {start,end});
    const a = canvasPointToCad(start, settings), b = canvasPointToCad(end, settings);
    assert.ok(Math.hypot(a.x + 12, a.y - 2.5, b.x - 19, b.y + 6) < 1e-8);
    assert.ok(editPickLine(editor, id, null, 'endY', 240));
    assert.equal(readPickLine(editor, null)!.end.y, 240);
  });

  it('rejects collapsed, oversized, bound, stale, protected or read-only edits and rolls back an ignored write', () => {
    const { editor, state, marks } = fixture();
    const id = 'shape:protected' as TLShapeId;
    editor.createShape({ id, type:'cad-path', props:{closed:false,points:[{x:0,y:0},{x:120,y:0}]} });
    editor.setSelectedShapes([id]);
    const before = readPickLine(editor, null);
    assert.equal(editPickLine(editor, id, null, 'startX', 120), false);
    assert.equal(editPickLine(editor, id, null, 'length', 2e6, 'middle'), false);
    assert.equal(editPickLine(editor, id, null, 'bearing', NaN, 'end'), false);
    assert.equal(editPickLine(editor, 'shape:stale' as TLShapeId, null, 'endY', 7), false);
    state.bindings = [{}];
    assert.equal(editPickLine(editor, id, null, 'length', 80, 'end'), false);
    state.bindings = [];
    state.isReadonly = true;
    assert.equal(editPickLine(editor, id, null, 'endY', 12), false);
    state.isReadonly = false;
    editor.createShape({ id:'shape:order', type:'order-details' });
    editor.updateShape({ id, parentId:'shape:order' });
    assert.equal(editPickLine(editor, id, null, 'startY', 12), false);
    editor.updateShape({ id, parentId:editor.getCurrentPageId() });
    editor.updateShape = () => {};
    assert.equal(editPickLine(editor, id, null, 'length', 13, 'middle'), false);
    assert.equal(marks.length, 0);
    assert.deepEqual(readPickLine(editor, null), before);
  });
});
