import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { CAD_CURVE_NODE_LIMIT, nodeAt, type CadContour, type CadNodeMode } from '../../src/lib/components/canvas/cad-curves';
import { applyCadNodeFilter, cadNodeFilterCounts, type CadNodeFilter } from '../../src/lib/components/canvas/cad-node-filters';
import { getSelectedCadNodes, setCadNodeEditing, setSelectedCadNodes } from '../../src/lib/components/canvas/cad-node-selection';

function contour(closed: boolean, y: number, modes: CadNodeMode[]): CadContour {
  return { closed, nodes: modes.map((mode, i) => ({ ...nodeAt({ x: i * 10, y: y + i % 2 }), mode })) };
}

function setup(contours = [
  contour(true, 0, ['corner', 'smooth', 'symmetric', 'corner']),
  contour(false, 40, ['smooth', 'corner', 'symmetric']),
  contour(false, 80, ['corner', 'smooth'])
]) {
  const f = fixture(), { editor } = f;
  const id = 'shape:curve';
  editor.createShape({ id, type: 'cad-bezier', props: { contours } });
  editor.setSelectedShapes([id]);
  setCadNodeEditing(editor, true);
  if (contours.length > 1) setSelectedCadNodes(editor, [{ contourIndex: 0, nodeIndex: 0 }, { contourIndex: 1, nodeIndex: 1 }]);
  const read = () => ({ id, contours: f.only().props.contours, nodes: getSelectedCadNodes(editor) });
  const apply = (filter: CadNodeFilter) => applyCadNodeFilter(editor, filter, read());
  const indices = () => read().nodes.map(n => [n.contourIndex, n.nodeIndex]);
  return { ...f, id, read, apply, indices };
}

describe('Shape property bar node selection', () => {
  it('counts all contours and expands the active one without changing geometry, history or the active node', () => {
    const { read, apply, indices, marks, only } = setup();
    const before = structuredClone(only()), { contours, nodes } = read();
    assert.deepEqual(cadNodeFilterCounts(contours, nodes), {
      all: 9, contour: 3, endpoints: 4, corner: 4, smooth: 3, symmetric: 2, invert: 7, clear: 0
    });
    assert.equal(apply('contour'), true);
    assert.deepEqual(indices(), [[1, 0], [1, 2], [1, 1]]);
    assert.equal(apply('all'), true);
    assert.equal(indices().length, 9);
    assert.deepEqual(indices().at(-1), [1, 1]);
    assert.deepEqual(only(), before);
    assert.equal(marks.length, 0);
  });

  it('selects by stored mode across contours and preserves the active node only if it matches', () => {
    const { apply, indices } = setup();
    assert.equal(apply('corner'), true);
    assert.deepEqual(indices(), [[0, 0], [0, 3], [2, 0], [1, 1]]);
    assert.equal(apply('smooth'), true);
    assert.deepEqual(indices(), [[0, 1], [1, 0], [2, 1]]);
    assert.equal(apply('symmetric'), true);
    assert.deepEqual(indices(), [[0, 2], [1, 2]]);
  });

  it('selects both ends of open contours and leaves a closed-only selection intact', () => {
    const { apply, indices } = setup();
    assert.equal(apply('endpoints'), true);
    assert.deepEqual(indices(), [[1, 0], [1, 2], [2, 0], [2, 1]]);
    const closed = setup([contour(true, 0, ['corner', 'corner', 'corner']), contour(true, 20, ['corner', 'corner', 'corner'])]);
    const initial = closed.indices();
    assert.equal(closed.apply('endpoints'), false);
    assert.equal(closed.apply('smooth'), false);
    assert.deepEqual(closed.indices(), initial);
  });

  it('inverts on the entire compound and accepts both empty and full sets', () => {
    const { apply, indices } = setup(), initial = indices();
    assert.equal(apply('invert'), true);
    assert.deepEqual(indices(), [[0, 1], [0, 2], [0, 3], [1, 0], [1, 2], [2, 0], [2, 1]]);
    assert.equal(apply('invert'), true);
    assert.deepEqual(indices(), initial);
    assert.equal(apply('clear'), true);
    assert.equal(apply('contour'), false);
    assert.deepEqual(indices(), []);
    assert.equal(apply('invert'), true);
    assert.equal(indices().length, 9);
    assert.equal(apply('invert'), true);
    assert.deepEqual(indices(), []);
  });

  it('refuses stale selection order, replaced contours and switched objects', () => {
    const { editor, read, id, indices } = setup();
    const old = read();
    setSelectedCadNodes(editor, [...old.nodes].reverse());
    assert.equal(applyCadNodeFilter(editor, 'contour', old), false);
    assert.deepEqual(indices(), [[1, 1], [0, 0]]);
    const before = read();
    editor.updateShape({ id, props: { contours: structuredClone(before.contours) } });
    setSelectedCadNodes(editor, before.nodes);
    assert.equal(applyCadNodeFilter(editor, 'invert', before), false);
    const current = read();
    editor.createShape({ id: 'shape:other', type: 'cad-bezier', props: { contours: current.contours } });
    editor.setSelectedShapes(['shape:other']);
    setSelectedCadNodes(editor, current.nodes);
    assert.equal(applyCadNodeFilter(editor, 'clear', current), false);
    assert.deepEqual(indices(), [[1, 1], [0, 0]]);
  });

  it('checks Shape mode, read-only, live pointer state and parent locks before changing the set', () => {
    const { editor, apply, indices, state, id } = setup(), initial = indices();
    setCadNodeEditing(editor, false);
    assert.equal(apply('all'), false);
    setCadNodeEditing(editor, true);
    state.isReadonly = true;
    assert.equal(apply('clear'), false);
    state.isReadonly = false;
    editor.inputs.isDragging = true;
    assert.equal(apply('invert'), false);
    editor.inputs.isDragging = false;
    editor.createShape({ id: 'shape:parent', type: 'group', isLocked: true });
    editor.updateShape({ id, parentId: 'shape:parent' });
    assert.equal(apply('all'), false);
    assert.deepEqual(indices(), initial);
  });

  it('includes nodes beyond the interactive handle display limit', () => {
    const { editor, apply, indices } = setup([contour(false, 0, Array(CAD_CURVE_NODE_LIMIT).fill('corner'))]);
    setSelectedCadNodes(editor, [{ contourIndex: 0, nodeIndex: 2500 }]);
    assert.equal(apply('corner'), true);
    assert.equal(indices().length, CAD_CURVE_NODE_LIMIT);
    assert.deepEqual(indices().at(-1), [0, 2500]);
    assert.equal(apply('invert'), true);
    assert.deepEqual(indices(), []);
  });
});
