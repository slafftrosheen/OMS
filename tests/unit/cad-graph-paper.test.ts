import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import {
  graphPaperDraft, graphPaperLayout, graphPaperOptions, graphPaperPaths, type GraphPaperOptions
} from '../../src/lib/components/canvas/cad-graph-paper';
import { DEFAULT_CAD_SETTINGS, canvasLengthToUnit } from '../../src/lib/components/canvas/cad-settings';
import { createGraphPaper } from '../../src/lib/components/canvas/CadGraphPaperTool';

const start = { x: 10, y: 20 }, end = { x: 130, y: 90 };
const grid: GraphPaperOptions = { columns: 3, rows: 2, cell: null, gapX: 3, gapY: 4, shared: false };
const layout = graphPaperLayout(grid, start, end)!;
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, a + ' != ' + b);

describe('Graph paper', () => {
  it('uses the entire snapped box in either drag direction with gaps only between cells', () => {
    assert.deepEqual(graphPaperLayout(grid, end, start), layout);
    assert.deepEqual(layout.cell, { w: 38, h: 33 });
    const paths = graphPaperPaths(layout);
    assert.equal(paths.length, 6);
    assert.ok(paths.every(path => path.closed && path.points.length === 4));
    assert.deepEqual(paths[5].points, [{x:82,y:37},{x:120,y:37},{x:120,y:70},{x:82,y:70}]);
  });

  it('constrains individual cells and preserves the requested centre with asymmetric gaps', () => {
    const box = graphPaperLayout(grid, start, end, true, true)!;
    assert.equal(box.cell.w, box.cell.h);
    close(box.x + box.w / 2, start.x);
    close(box.y + box.h / 2, start.y);
    close(box.w, 240);
    const reverse = graphPaperLayout(grid, end, start, true)!;
    close(reverse.x + reverse.w, end.x);
    close(reverse.y + reverse.h, end.y);
  });

  it('creates only one perimeter and one line per division for single cuts', () => {
    const shared = { ...grid, gapX: 0, gapY: 0, shared: true };
    const paths = graphPaperPaths(graphPaperLayout(shared, start, end)!);
    assert.equal(paths.length, 4);
    assert.equal(paths.filter(p => p.closed).length, 1);
    assert.deepEqual(paths.slice(1).map(p => p.points), [
      [{x:40,y:0},{x:40,y:70}], [{x:80,y:0},{x:80,y:70}], [{x:0,y:35},{x:120,y:35}]
    ]);
    const one = graphPaperLayout({ ...shared, columns: 1, rows: 1 }, start, end)!;
    assert.equal(graphPaperPaths(one).length, 1);
  });

  it('places exact cell sizes from a click and preserves physical dimensions on unit changes', () => {
    const mm = { ...DEFAULT_CAD_SETTINGS, scale: 2 };
    const d = { ...graphPaperDraft(mm), fixed: true, gapX: '5', width: '25.4', height: '12.7' };
    const inches = { ...mm, unit: 'in' as const };
    const converted = graphPaperDraft(inches, d);
    assert.equal(converted.width, '1');
    assert.equal(converted.height, '0.5');
    const fixed = graphPaperLayout(graphPaperOptions(converted, inches)!, start, start, true)!;
    close(canvasLengthToUnit(fixed.w, mm), 4 * 25.4 + 3 * 5);
    close(canvasLengthToUnit(fixed.h, mm), 3 * 12.7);
    assert.equal(fixed.x, start.x);
    const centered = graphPaperLayout(fixed, start, end, false, true)!;
    close(centered.x + centered.w / 2, end.x);
    close(centered.y + centered.h / 2, end.y);
  });

  it('keeps hidden gaps out of line output and handles an uncalibrated page in pixels', () => {
    const draft = { ...graphPaperDraft(null), gapX: '4', gapY: '3', width: '25', fixed: true };
    assert.equal(draft.unit, 'px');
    assert.equal(graphPaperOptions(draft, null)?.cell?.w, 25);
    const lines = graphPaperOptions({ ...draft, shared: true }, null)!;
    assert.deepEqual([lines.gapX, lines.gapY], [0, 0]);
    assert.equal(graphPaperOptions({ ...draft, columns: '1' }, null)?.gapX, 0);
    assert.equal(graphPaperOptions(draft, null)?.gapX, 4);
  });

  it('blocks invalid counts, blank lengths, collapsed cells and coordinate overflow', () => {
    const draft = graphPaperDraft(null);
    for (const patch of [{ columns: '' }, { rows: '2.5' }, { rows: '65' }, { gapY: '-1' },
      { gapX: '' }, { width: '', fixed: true }, { height: 'Infinity', fixed: true }, { columns: '21', rows: '20' }])
      assert.equal(graphPaperOptions({ ...draft, ...patch }, null), null);
    assert.ok(graphPaperOptions({ ...draft, columns: '64', rows: '64', shared: true }, null));
    assert.equal(graphPaperLayout(grid, start, {x: 16, y: 70}), null);
    assert.equal(graphPaperLayout(grid, start, {x: NaN, y: 70}), null);
    assert.equal(graphPaperLayout({ ...grid, cell: {w: 100, h: 50} }, start, {x: 999999, y: 0}), null);
  });
});

// Exercise the real grouped CAD plan, including its capacity and rollback checks.
function fixture() {
  const page = { id: 'page:one', meta: { omsCad: DEFAULT_CAD_SETTINGS } };
  const shapes = new Map<string, any>(), selected: string[] = [], marks: string[] = [];
  const state = { isReadonly: false, displace: false, overflow: false };
  const editor: any = {
    options: { maxShapesPerPage: 7 }, getInstanceState: () => state, getStyleForNextShape: () => 'black',
    getCurrentPage: () => page, getCurrentPageId: () => page.id, getCurrentPageShapesSorted: () => [...shapes.values()],
    getCurrentPageShapeIds: () => new Set(shapes.keys()), getShapeAndDescendantIds: () => new Set(),
    getSelectedShapeIds: () => selected, setSelectedShapes: (ids: string[]) => selected.splice(0, selected.length, ...ids),
    getShape: (id: string) => shapes.get(id), createShape: (s: any) => shapes.set(s.id, s),
    updateShape: (s: any) => shapes.set(s.id, { ...shapes.get(s.id), ...s }),
    groupShapes: (ids: string[], { groupId }: any) => {
      shapes.set(groupId, { id: groupId, type: 'group', opacity: 1, parentId: page.id, meta: {} });
      for (const id of ids) shapes.get(id).parentId = groupId;
    },
    getSortedChildIdsForParent: (id: string) => [...shapes.values()].filter(s => s.parentId === id).map(s => s.id),
    getShapePageTransform: (id: string) => ({ point: () => ({ x: shapes.get(id).x + Number(state.displace), y: shapes.get(id).y }) }),
    mark: (label: string) => marks.push(label), run: (fn: () => void) => fn(),
    bailToMark: () => { shapes.clear(); selected.length = 0; },
    store: { getStoreSnapshot: () => state.overflow && shapes.size ? 'x'.repeat(1_900_001) : [...shapes.values()] },
    complete() {}, setCurrentTool() {}, deleteShapes() {}
  };
  return { editor, state, selected, marks, shapes };
}

describe('Graph paper CAD commit', () => {
  it('groups editable paths with local origins, default hairlines and one history interval', () => {
    const { editor, selected, marks, shapes } = fixture();
    assert.ok(createGraphPaper(editor, layout));
    assert.equal(shapes.size, 7);
    assert.deepEqual(marks, [marks[0], marks[0] + '-complete']);
    assert.equal(selected.length, 1);
    assert.equal(shapes.get(selected[0]).type, 'group');
    const last = shapes.get(editor.getSortedChildIdsForParent(selected[0])[5]);
    assert.equal(last.type, 'cad-path');
    assert.equal(last.meta.omsVectorPaint.hairline, true);
    assert.deepEqual([last.x, last.y], [92, 57]);
    assert.deepEqual(last.props.points[0], { x: 0, y: 0 });
  });

  it('rejects a read-only or full page and rolls back displaced or unsaveable grids', () => {
    for (const problem of ['full', 'isReadonly', 'displace', 'overflow'] as const) {
      const { editor, state, selected, shapes } = fixture();
      if (problem === 'full') editor.options.maxShapesPerPage = 6;
      else state[problem] = true;
      assert.equal(createGraphPaper(editor, layout), false, problem);
      assert.equal(shapes.size, 0);
      assert.deepEqual(selected, []);
    }
  });
});
