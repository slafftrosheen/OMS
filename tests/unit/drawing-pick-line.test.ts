import type { TLShapeId } from '@tldraw/tldraw';
import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { readPickLine, editPickLine } from '../../src/lib/components/canvas/drawing-pick-line';
import { DEFAULT_CAD_SETTINGS } from '../../src/lib/components/canvas/cad-settings';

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
});
