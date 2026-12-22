import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { VECTOR_DEFAULT_PAINT } from '../../src/lib/components/canvas/cad-paint';
import {
  applyColourReplacement, replacementPalette, reviewColourReplacement, validColourOptions, type ReplaceColourOptions
} from '../../src/lib/components/canvas/drawing-replace-colour';

const options: ReplaceColourOptions = {
  source: '#ff0000', target: '#223355', scope: 'page', fill: true, outline: true, stops: true
};
const paint = { ...VECTOR_DEFAULT_PAINT, fill: '#FF0000', stroke: '#ff0000', hairline: true, dash: [2, 4], fillOpacity: .8 };
function create(editor: any, id: string, extra: Record<string, unknown> = {}, ink: object = paint) {
  editor.createShape({ id, type: 'cad-ellipse', props: { w: 40, h: 24 },
    meta: { omsObjectName: id, omsProductionLayer: 'cut', omsVectorPaint: structuredClone(ink) }, ...extra });
}

describe('Replace CAD colours', () => {
  it('counts exact matches once per object, includes group members and preserves one undo interval', () => {
    const { editor, shapes, marks } = fixture();
    editor.createShape({ id: 'shape:group', type: 'group', rotation: .35 });
    create(editor, 'shape:a', { parentId: 'shape:group', x: 10 });
    create(editor, 'shape:b', { parentId: 'shape:group', x: 24 }, { ...paint, fill: '#ff0001' });
    create(editor, 'shape:c');
    editor.setSelectedShapes(['shape:group']);
    const before = structuredClone([...shapes.values()]);
    assert.deepEqual(replacementPalette(editor, 'selection'), ['#ff0000', '#ff0001']);
    const plan = reviewColourReplacement(editor, { ...options, scope: 'selection' });
    assert.deepEqual(plan.counts, { fill: 1, outline: 2, stops: 0 });
    assert.deepEqual(plan.ids, ['shape:a', 'shape:b']);
    assert.equal(reviewColourReplacement(editor, options).ids.length, 3);
    assert.deepEqual([...shapes.values()], before);
    assert.ok(applyColourReplacement(editor, plan));
    assert.deepEqual(shapes.get('shape:a').meta.omsVectorPaint, { ...paint, fill: options.target, stroke: options.target });
    assert.equal(shapes.get('shape:b').meta.omsVectorPaint.fill, '#ff0001');
    assert.equal(shapes.get('shape:c').meta.omsVectorPaint.stroke, '#ff0000');
    assert.deepEqual(editor.getSelectedShapeIds(), ['shape:group']);
    assert.equal(marks.length, 2);
    editor.bailToMark(marks[0].id);
    assert.deepEqual([...shapes.values()], before);
  });

  it('changes only the selected channel and never edits spot or process plates', () => {
    const { editor, shapes } = fixture();
    const cmyk = { c: 0, m: 100, y: 100, k: 0 };
    const spot = { kind: 'spot', name: 'Logo Red', tint: 100, alternate: cmyk, overprint: true };
    const process = { kind: 'process', ...cmyk };
    create(editor, 'shape:a', {}, { ...paint, fillInk: spot });
    create(editor, 'shape:b', {}, { ...paint, strokeInk: process });
    create(editor, 'shape:c', {}, { ...paint, fillInk: spot, strokeInk: process });
    const plan = reviewColourReplacement(editor, { ...options, fill: false });
    assert.deepEqual(plan.ids, ['shape:a']);
    assert.ok(applyColourReplacement(editor, plan));
    assert.deepEqual(shapes.get('shape:a').meta.omsVectorPaint, { ...paint, fillInk: spot, stroke: options.target });
    assert.deepEqual(shapes.get('shape:b').meta.omsVectorPaint, { ...paint, strokeInk: process });
    assert.deepEqual(shapes.get('shape:c').meta.omsVectorPaint, { ...paint, fillInk: spot, strokeInk: process });
  });

  it('preserves imported gradient mapping, coincident stops and the hidden fallback fill', () => {
    const { editor, shapes } = fixture();
    const stops = [0, .4, .4, 1].map((offset, index) => ({ offset, color: index === 1 ? '#003344' : '#ff0000' }));
    const gradient = { type: 'radial', start: [.2,.1], end: [.4,.9], r0: 0, r1: 1, matrix: [10,1,2,20,3,7], stops };
    create(editor, 'shape:a', {}, { ...paint, gradient });
    const plan = reviewColourReplacement(editor, { ...options, outline: false });
    assert.deepEqual(plan.counts, { fill: 0, outline: 0, stops: 3 });
    assert.ok(applyColourReplacement(editor, plan));
    assert.deepEqual(shapes.get('shape:a').meta.omsVectorPaint, { ...paint, gradient: { ...gradient,
      stops: stops.map(stop => ({ ...stop, color: stop.color === '#ff0000' ? options.target : stop.color })) } });
    assert.deepEqual(reviewColourReplacement(editor, { ...options, stops: false }).counts, { fill: 0, outline: 1, stops: 0 });
  });

  it('excludes forms and descendants, frames, locked layers, locked ancestors, masks and hidden channels', () => {
    const { editor } = fixture();
    for (const type of ['order-details', 'order-address', 'profile-7st', 'frame', 'group']) {
      const parentId = 'shape:' + type;
      editor.createShape({ id: parentId, type, isLocked: type === 'group' });
      create(editor, parentId + '-child', { parentId });
    }
    create(editor, 'shape:locked', { isLocked: true });
    create(editor, 'shape:masked', { mask: [] });
    create(editor, 'shape:layer', { meta: { omsVectorPaint: paint, omsProductionLayerRestore: { hidden: true, isLocked: false, opacity: 1 } } });
    create(editor, 'shape:empty', {}, { ...paint, fillOpacity: 0, strokeWidth: 0 });
    create(editor, 'shape:open', { type: 'cad-path', props: { closed: false } }, { ...paint, stroke: 'none' });
    create(editor, 'shape:bad', {}, { ...paint, fill: 'invalid' });
    assert.deepEqual(replacementPalette(editor, 'page'), []);
    const plan = reviewColourReplacement(editor, options);
    assert.deepEqual(plan.ids, []);
    assert.equal(applyColourReplacement(editor, plan), false);
  });

  it('rejects invalid input, stale selections, changed targets and permission changes', () => {
    const { editor, state, marks } = fixture();
    create(editor, 'shape:a');
    editor.setSelectedShapes(['shape:a']);
    for (const patch of [{ source: '#fff' }, { target: '#FF0000' }, { fill: false, outline: false, stops: false }])
      assert.equal(validColourOptions({ ...options, ...patch }), false);
    const plan = reviewColourReplacement(editor, { ...options, scope: 'selection' });
    assert.equal(applyColourReplacement(editor, { ...plan, options: { ...plan.options, target: '#330033' } }), false);
    editor.selectNone();
    assert.equal(applyColourReplacement(editor, plan), false);
    editor.setSelectedShapes(['shape:a']);
    state.isReadonly = true;
    assert.equal(applyColourReplacement(editor, plan), false);
    state.isReadonly = false;
    editor.updateShape({ id: 'shape:a', isLocked: true });
    assert.equal(applyColourReplacement(editor, plan), false);
    assert.equal(marks.length, 0);
  });

  it('rolls back a partially refused edit and enforces the document save budget', () => {
    const { editor, shapes, marks } = fixture();
    create(editor, 'shape:a'); create(editor, 'shape:b');
    const before = structuredClone([...shapes.values()]), plan = reviewColourReplacement(editor, options);
    const update = editor.updateShape;
    editor.updateShape = (change: any) => { if (change.id === 'shape:a') update(change); };
    assert.equal(applyColourReplacement(editor, plan), false);
    assert.deepEqual([...shapes.values()], before);
    editor.updateShape = update;
    editor.store = { getStoreSnapshot: () => ({ large: 'x'.repeat(1_900_001) }) };
    assert.equal(applyColourReplacement(editor, plan), false);
    assert.equal(marks.length, 0);
  });
});
