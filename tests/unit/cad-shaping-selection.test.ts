import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { fixture } from '../helpers/cad-editor';
import { closedShapingSelection } from '../../src/lib/components/canvas/cad-editing';

describe('closed shaping commands', () => {
  it('uses all selected leaves and refuses open, locked or read-only artwork', () => {
    const { editor, state } = fixture();
    editor.createShape({ id: 'shape:group', type: 'group' });
    editor.createShape({ id: 'shape:a', type: 'cad-path', parentId: 'shape:group', props: { closed: true } });
    editor.createShape({ id: 'shape:b', type: 'cad-ellipse', parentId: 'shape:group' });
    editor.setSelectedShapes(['shape:a']);
    assert.deepEqual(closedShapingSelection(editor), { multiple: false, boundary: true });
    editor.setSelectedShapes(['shape:group']);
    assert.deepEqual(closedShapingSelection(editor), { multiple: true, boundary: true });
    editor.updateShape({ id: 'shape:a', props: { closed: false } });
    assert.equal(closedShapingSelection(editor), null);
    editor.updateShape({ id: 'shape:a', props: { closed: true }, isLocked: true });
    assert.equal(closedShapingSelection(editor), null);
    editor.updateShape({ id: 'shape:a', isLocked: false });
    state.isReadonly = true;
    assert.equal(closedShapingSelection(editor), null);
  });

  it('allows framed siblings to merge and enables Boundary only for unmasked artwork', () => {
    const { editor } = fixture();
    editor.createShape({ id: 'shape:frame', type: 'frame' });
    for (const id of ['shape:a', 'shape:b'])
      editor.createShape({ id, type: 'cad-ellipse', parentId: 'shape:frame', mask: [{ x: 0, y: 0 }] });
    editor.setSelectedShapes(['shape:a']);
    assert.equal(closedShapingSelection(editor), null);
    editor.setSelectedShapes(['shape:a', 'shape:b']);
    assert.deepEqual(closedShapingSelection(editor), { multiple: true, boundary: false });
    editor.updateShape({ id: 'shape:b', parentId: editor.getCurrentPageId() });
    assert.equal(closedShapingSelection(editor), null);
  });
});
