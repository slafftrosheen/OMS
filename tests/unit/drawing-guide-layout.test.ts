import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { DEFAULT_CAD_SETTINGS, CAD_MAX_COORDINATE } from '../../src/lib/components/canvas/cad-settings';
import { drawingPageBounds } from '../../src/lib/components/canvas/drawing-pages';
import { drawingGuideLayout, selectionGuideFrame } from '../../src/lib/components/canvas/drawing-guide-layout';
import { applyDrawingGuideChange, prepareDrawingGuideChange, readDrawingGuides, MAX_DRAWING_GUIDES } from '../../src/lib/components/canvas/drawing-guides';

const frame = { x: -30, y: 80, w: 340, h: 230 };
const grid = { columns: 3, rows: 2, left: 10, right: 20, top: 20, bottom: 10, columnGap: 5, rowGap: 0 };
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);

describe('Margin and gutter guidelines', () => {
  it('uses the artwork edges, distinct insets and paired gutter boundaries', () => {
    const selection = selectionGuideFrame([{ axis: 'x', position: 310 }, { axis: 'x', position: -30 },
      { axis: 'y', position: 310 }, { axis: 'y', position: 80 }]);
    assert.deepEqual(selection, frame);
    assert.equal(selectionGuideFrame([{ axis: 'x', position: 10 }, { axis: 'y', position: 300 }]), null);
    const layout = drawingGuideLayout(selection!, grid, null, [])!;
    assert.equal(layout.cellWidth, 100);
    assert.equal(layout.cellHeight, 100);
    assert.deepEqual(layout.guides.map(g => g.position), [-20, 80, 85, 185, 190, 290, 100, 200, 300]);
    assert.equal(layout.skipped, 0);
  });

  it('converts inches at drawing scale without moving the physical page to the datum', () => {
    const f = fixture();
    const settings = { ...DEFAULT_CAD_SETTINGS, scale: 2, unit: 'in' as const, originX: 123, originY: -444 };
    f.editor.updatePage({ id: 'page:one', meta: { omsPageSize: { widthMm: 254, heightMm: 152.4 }, omsCad: settings } });
    const layout = drawingGuideLayout(drawingPageBounds(f.editor)!, { ...grid, columns: 2, left: 1, right: 1,
      top: 1, bottom: 1, columnGap: 0, rowGap: 0.5 }, settings, [])!;
    near(layout.cellWidth, 192);
    near(layout.cellHeight, 84);
    [48, 240, 432, 48, 132, 156, 240].forEach((value, i) => near(layout.guides[i].position, value));
  });

  it('skips existing guides including rotated axes and leaves near misses alone', () => {
    const partial = drawingGuideLayout(frame, grid, null, [
      { axis: 'angle', angle: 270, pivot: { x: 85, y: 9 } },
      { axis: 'angle', angle: 180, pivot: { x: 15, y: 200 } },
      { axis: 'x', position: 185 + 1e-9 }, { axis: 'x', position: 290.001 },
      { axis: 'angle', angle: 45, pivot: { x: 80, y: 100 } },
    ])!;
    assert.equal(partial.skipped, 3);
    assert.deepEqual(partial.guides.map(g => g.position), [-20, 80, 190, 290, 100, 300]);
    assert.equal(drawingGuideLayout(frame, grid, null, partial.lines)!.guides.length, 0);
  });

  it('rejects invalid counts, collapsed cells, unsafe coordinates and partial grids', () => {
    for (const patch of [{ columns: 0 }, { columns: 1.5 }, { rows: Infinity }, { rows: MAX_DRAWING_GUIDES + 1 },
      { bottom: NaN }, { top: -5 }, { rowGap: 200 }, { columnGap: 155 }, { columnGap: -1 }, { left: 330 }])
      assert.equal(drawingGuideLayout(frame, { ...grid, ...patch }, null, []), null);
    assert.equal(drawingGuideLayout({ ...frame, x: CAD_MAX_COORDINATE }, grid, null, []), null);
    const large = drawingGuideLayout(frame, { ...grid, columns: 128, columnGap: 1 }, null, [])!;
    assert.equal(large.fits, false);
    assert.equal(large.guides.length, 259);
    const full = drawingGuideLayout(frame, { ...grid, columns: 253, rows: 1, columnGap: 0 }, null, [])!;
    assert.equal(full.fits, true);
    assert.equal(full.guides.length, MAX_DRAWING_GUIDES);
  });

  it('commits one guide transaction, keeps the artwork selected and supports undo', () => {
    const f = fixture();
    f.editor.createShape({ id: 'shape:panel', type: 'cad-ellipse', props: { w: 100, h: 60 } });
    f.editor.setSelectedShapes(['shape:panel']);
    const layout = drawingGuideLayout(frame, grid, null, [])!;
    const plan = prepareDrawingGuideChange(f.editor, { kind: 'add-many', guides: layout.guides });
    assert.ok(applyDrawingGuideChange(f.editor, plan));
    assert.equal(readDrawingGuides(f.editor).guides.length, 9);
    assert.equal(f.only().id, 'shape:panel');
    assert.equal(f.marks.length, 2);
    assert.equal(applyDrawingGuideChange(f.editor, plan), false);
    f.editor.bailToMark(f.marks[0].id);
    assert.equal(readDrawingGuides(f.editor).guides.length, 0);
    assert.equal(f.only().id, 'shape:panel');
    f.state.isReadonly = true;
    assert.equal(applyDrawingGuideChange(f.editor, plan), false);
  });
});
