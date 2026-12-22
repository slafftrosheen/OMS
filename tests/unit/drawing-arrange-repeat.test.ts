import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import type { TLShapeId } from '@tldraw/tldraw';
import { fixture } from '../helpers/cad-editor';
import { enArrange } from '../../src/lib/components/canvas/arrange-copy';
import { DEFAULT_CAD_SETTINGS } from '../../src/lib/components/canvas/cad-settings';
import { applyArrangePlan, prepareArrangePlan, type ArrangeOptions } from '../../src/lib/components/canvas/drawing-arrange';
import { arrangementRepeatTitle, canRepeatArrangement, rememberArrangement } from '../../src/lib/components/canvas/drawing-arrange-repeat';

function setup() {
  const { editor, state, marks } = fixture();
  for (const [id, x] of [['a', 0], ['b', 100], ['c', 300], ['d', 450]] as const) {
    editor.createShape({ id: `shape:${id}`, type: 'cad-ellipse', x, y: x, props: { w: 20, h: 10 } });
  }
  editor.setSelectedShapes(['shape:a', 'shape:b']);
  function apply(options: ArrangeOptions) {
    const plan = prepareArrangePlan(editor, options);
    assert.equal(applyArrangePlan(editor, plan), true);
    return plan;
  }
  return { editor, state, marks, apply };
}
const label = (key: keyof typeof enArrange) => enArrange[key];

describe('Arrange docker repeat', () => {
  it('recomputes spacing for new artwork, preserves the end anchor and ignores a no-op', () => {
    const { editor, apply, marks } = setup();
    const plan = apply({ kind: 'space', axis: 'x', gap: 7, anchor: 'end' });
    const repeat = rememberArrangement(editor, plan)!;
    assert.equal(arrangementRepeatTitle(repeat, label, null), 'Exact gap 7 px · Horizontal');
    assert.equal(rememberArrangement(editor, apply(repeat.options)), null);
    editor.setSelectedShapes(['shape:c', 'shape:d']);
    editor.updateShape({ id: 'shape:c', props: { w: 35 } });
    assert.equal(canRepeatArrangement(editor, repeat), true);
    const before = marks.length;
    apply(repeat.options);
    assert.equal(editor.getShape('shape:c').x, 408);
    assert.equal(editor.getShape('shape:d').x, 450);
    assert.equal(editor.getShape('shape:a').x, 73);
    editor.bailToMark(marks[before].id);
    assert.equal(editor.getShape('shape:c').x, 300);
    assert.equal(editor.getShape('shape:a').x, 73);
  });

  it('does not silently replace a missing named key with a different object', () => {
    const { editor, apply } = setup();
    const key = 'shape:b' as TLShapeId;
    const align = rememberArrangement(editor, apply({ kind: 'align', axis: 'x', alignment: 'end', reference: key }))!;
    const space = rememberArrangement(editor, apply({ kind: 'space', axis: 'y', gap: 5, anchor: key }))!;
    editor.setSelectedShapes(['shape:a', 'shape:c']);
    for (const repeat of [align, space]) assert.equal(canRepeatArrangement(editor, repeat), false);
    editor.setSelectedShapes(['shape:b', 'shape:c']);
    for (const repeat of [align, space]) assert.equal(canRepeatArrangement(editor, repeat), true);
    apply(align.options);
    assert.equal(editor.getShape('shape:c').x, 100);
  });

  it('resolves last-selected references again and checks locked ancestors, descendants, forms and read-only state', () => {
    const { editor, apply, state } = setup();
    const repeat = rememberArrangement(editor, apply({ kind: 'align', axis: 'y', alignment: 'start', reference: 'last' }))!;
    editor.setSelectedShapes(['shape:d', 'shape:c']);
    assert.equal(canRepeatArrangement(editor, repeat), true);
    apply(repeat.options);
    assert.equal(editor.getShape('shape:d').y, 300);
    state.isReadonly = true;
    assert.equal(canRepeatArrangement(editor, repeat), false);
    state.isReadonly = false;
    editor.createShape({ id: 'shape:group', type: 'group', isLocked: true });
    editor.updateShape({ id: 'shape:d', parentId: 'shape:group' });
    assert.equal(canRepeatArrangement(editor, repeat), false);
    editor.updateShape({ id: 'shape:group', isLocked: false });
    editor.setSelectedShapes(['shape:group', 'shape:d']);
    assert.equal(canRepeatArrangement(editor, repeat), false);
    editor.setSelectedShapes(['shape:group', 'shape:c']);
    assert.equal(canRepeatArrangement(editor, repeat), true);
    editor.updateShape({ id: 'shape:d', isLocked: true });
    assert.equal(canRepeatArrangement(editor, repeat), false);
    editor.createShape({ id: 'shape:form', type: 'order-details', parentId: 'shape:group' });
    editor.updateShape({ id: 'shape:d', isLocked: false });
    assert.equal(canRepeatArrangement(editor, repeat), false);
  });

  it('retains the angle and edge mode and requires three independent objects', () => {
    const { editor, apply } = setup();
    editor.setSelectedShapes(['shape:a', 'shape:b', 'shape:c']);
    const plan = apply({ kind: 'distribute', mode: 'start', axis: { angle: 30 } });
    const repeat = rememberArrangement(editor, plan)!;
    assert.deepEqual(repeat.options, { kind: 'distribute', mode: 'start', axis: { angle: 30 } });
    assert.equal(arrangementRepeatTitle(repeat, label, null), 'Left / top edges · 30°');
    assert.equal(canRepeatArrangement(editor, repeat), true);
    editor.setSelectedShapes(['shape:b', 'shape:c']);
    assert.equal(canRepeatArrangement(editor, repeat), false);
  });

  it('uses the current physical page size and refuses missing or different pages', () => {
    const { editor, apply } = setup();
    const resize = (widthMm: number) => editor.updatePage({ meta: { omsCad: DEFAULT_CAD_SETTINGS, omsPageSize: { widthMm, heightMm: 127 } } });
    resize(254);
    const margins = rememberArrangement(editor, apply({ kind: 'page-gaps', axis: 'x' }))!;
    const center = rememberArrangement(editor, apply({ kind: 'center-page', together: false }))!;
    resize(127);
    editor.setSelectedShapes(['shape:c']);
    assert.equal(canRepeatArrangement(editor, center), true);
    assert.equal(canRepeatArrangement(editor, margins), false);
    apply(center.options);
    assert.ok(Math.abs(editor.getShape('shape:c').x - 230) < 1e-6);
    editor.setSelectedShapes(['shape:c', 'shape:d']);
    assert.equal(canRepeatArrangement(editor, margins), true);
    editor.updatePage({ meta: {} });
    for (const repeat of [center, margins]) assert.equal(canRepeatArrangement(editor, repeat), false);
    resize(254);
    editor.updatePage({ id: 'page:two' });
    for (const repeat of [center, margins]) assert.equal(canRepeatArrangement(editor, repeat), false);
  });
});
