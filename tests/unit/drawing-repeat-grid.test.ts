import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { prepareRepeatGrid, applyRepeatGrid, type RepeatOptions } from '../../src/lib/components/canvas/drawing-operations';
import { DEFAULT_CAD_SETTINGS } from '../../src/lib/components/canvas/cad-settings';

const grid = { rows: 2, columns: 2, gapX: 10, gapY: 10, turn: 'checker' } as const;

function setup() {
  const f = fixture(), { editor, shapes } = f;
  const ids = ['shape:a', 'shape:b'];
  editor.createShape({ id: ids[0], type: 'geo', x: 10, y: 10, props: { w: 60, h: 40 } });
  editor.createShape({ id: ids[1], type: 'geo', x: 90, y: 15, props: { w: 20, h: 10 } });
  editor.setSelectedShapes(ids);
  editor.updatePage({ meta: { omsCad: { ...DEFAULT_CAD_SETTINGS, scale: 96 / 25.4 }, omsPageSize: { widthMm: 340, heightMm: 160 } } });
  editor.getCamera = () => ({ x: 0, y: 0, z: 1 });
  editor.setCamera = () => {};
  let sequence = 0;
  editor.duplicateShapes = (roots: string[], offset: { x: number; y: number }) => {
    sequence++;
    const created = roots.map(id => {
      const shape = shapes.get(id), point = editor.getShapePageTransform(shape).point();
      const p = editor.getPointInParentSpace(shape, { x: point.x + offset.x, y: point.y + offset.y });
      const copyId = id + '-' + sequence;
      editor.createShape({ ...shape, id: copyId, ...p });
      return copyId;
    });
    editor.setSelectedShapes(created.reverse());
  };
  const prepare = (options: RepeatOptions = grid) => prepareRepeatGrid(editor, options, editor.getSelectedShapeIds());
  const plan = (options: RepeatOptions = grid) => {
    const result = prepare(options);
    if (result.ok === false) throw new Error(result.error);
    return result.value;
  };
  return { ...f, ids, prepare, plan };
}

describe('Oriented Step and Repeat layouts', () => {
  it('turns the whole cell around its own centre, regardless of native copy order, and undoes as one grid', () => {
    const { editor, shapes, ids, plan, marks } = setup();
    const reviewed = plan({ ...grid, stagger: 'rows', staggerDistance: 7 });
    assert.deepEqual(reviewed.offsets, [
      { x: 110, y: 0, turned: true }, { x: 7, y: 50, turned: true }, { x: 117, y: 50 }
    ]);
    assert.equal(shapes.size, 2);
    assert.deepEqual(applyRepeatGrid(editor, reviewed), { ok: true, value: 6 });
    const pose = (id: string) => {
      const { x, y, rotation } = shapes.get(id);
      return [x, y, rotation];
    };
    assert.deepEqual(pose('shape:a-1'), [220, 50, Math.PI]);
    assert.deepEqual(pose('shape:b-1'), [140, 45, Math.PI]);
    assert.deepEqual(pose('shape:a-2'), [117, 100, Math.PI]);
    assert.deepEqual(pose('shape:a-3'), [127, 60, 0]);
    assert.deepEqual(pose(ids[0]), [10, 10, 0]);
    assert.equal(marks.length, 2);
    editor.bailToMark(marks[0].id);
    assert.deepEqual([...shapes.keys()], ids);
    assert.deepEqual(editor.getSelectedShapeIds(), ids);
  });

  it('counts parity by actual rows and columns after sheet margins remove a shifted cell', () => {
    const { editor, plan, shapes } = setup();
    const options = { mode: 'sheet', anchor: 'center', margin: 10, gapX: 10, gapY: 10,
      stagger: 'rows', staggerDistance: 15, turn: 'checker' } as const;
    const sheet = plan(options);
    assert.deepEqual(sheet.offsets.map(p => !!p.turned), [true, false, true, false, false, true, false]);
    assert.equal(sheet.offsets[2].x, 15);
    assert.equal(plan({ ...options, turn: 'rows' }).offsets.filter(p => p.turned).length, 2);
    assert.equal(plan({ ...options, turn: 'columns' }).offsets.filter(p => p.turned).length, 3);
    assert.deepEqual(applyRepeatGrid(editor, sheet), { ok: true, value: 14 });
    assert.equal(shapes.get('shape:a-5').rotation, 0);
    assert.equal(shapes.get('shape:a-6').rotation, Math.PI);
  });

  it('keeps an absolute shift independent of pitch on reversed axes and rejects invalid settings', () => {
    const { plan, prepare } = setup();
    const options = { ...grid, directionX: -1, directionY: -1, stagger: 'columns', staggerDistance: 8 } as const;
    assert.equal(plan(options).offsets[0].y, -8);
    assert.equal(plan({ ...options, gapY: 90 }).offsets[2].y, -138);
    assert.equal(plan({ ...options, spacing: 'offset', gapY: 9 }).offsets[2].y, -17);
    for (const staggerDistance of [-1, 0, 50, 90, NaN, Infinity])
      assert.equal(prepare({ ...options, staggerDistance }).ok, false);
    assert.equal(prepare({ ...options, staggerPercent: 20 }).ok, false);
    assert.equal(prepare({ ...grid, turn: 'invalid' } as any).ok, false);
    assert.deepEqual(prepare({ ...grid, turn: 'rows', rows: 1 }), { ok: false, error: 'repeatTurnUnavailable' });
  });

  it('keeps world positions accurate under a rotated parent and preserves the original rotation', () => {
    const { editor, plan, ids, shapes } = setup();
    editor.createShape({ id: 'shape:parent', type: 'group', x: 23, y: 5, rotation: Math.PI / 3 });
    editor.updateShape({ id: ids[0], parentId: 'shape:parent', rotation: .17 });
    editor.setSelectedShapes([ids[0]]);
    const reviewed = plan({ ...grid, rows: 1, turn: 'columns' });
    const origin = editor.getShapePageTransform(ids[0]).point();
    assert.ok(applyRepeatGrid(editor, reviewed).ok);
    const copy = editor.getShapePageTransform('shape:a-1').point(), { x, y, w, h } = reviewed.bounds;
    assert.ok(Math.abs(copy.x - (2 * x + w - origin.x + reviewed.offsets[0].x)) < 1e-7);
    assert.ok(Math.abs(copy.y - (2 * y + h - origin.y)) < 1e-7);
    assert.equal(shapes.get('shape:a-1').rotation, .17 + Math.PI);
    assert.equal(shapes.get(ids[0]).rotation, .17);
  });

  it('requires valid final positions as well as legal source origins', () => {
    const { editor, prepare, ids } = setup();
    editor.setSelectedShapes([ids[0]]);
    editor.updateShape({ id: ids[0], type: 'cad-path', x: -999900, y: 0,
      props: { points: [{ x: 999900, y: 0 }, { x: 999950, y: 20 }] } });
    assert.deepEqual(prepare({ ...grid, gapX: 200 }), { ok: false, error: 'invalidOptions' });
  });

  it('rejects altered orientation previews and rolls back a silently refused rotation', () => {
    const { editor, plan, shapes, ids, prepare, state } = setup();
    const modified = plan();
    delete modified.offsets[0].turned;
    assert.deepEqual(applyRepeatGrid(editor, modified), { ok: false, error: 'selectionChanged' });
    const reviewed = plan();
    editor.updateShapes = () => {};
    assert.deepEqual(applyRepeatGrid(editor, reviewed), { ok: false, error: 'changedFailed' });
    assert.deepEqual([...shapes.keys()], ids);
    state.bindings = [{}];
    assert.deepEqual(prepare(), { ok: false, error: 'repeatProtected' });
    state.bindings = [];
    editor.updateShape({ id: ids[0], isLocked: true });
    assert.deepEqual(prepare(), { ok: false, error: 'repeatProtected' });
  });
});
