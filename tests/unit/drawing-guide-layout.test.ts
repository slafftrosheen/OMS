import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { DEFAULT_CAD_SETTINGS, CAD_MAX_COORDINATE } from '../../src/lib/components/canvas/cad-settings';
import { drawingPageBounds } from '../../src/lib/components/canvas/drawing-pages';
import { drawingGuideLayout, graphPaperFromGuides, selectionGuideFrame } from '../../src/lib/components/canvas/drawing-guide-layout';
import { applyDrawingGuideChange, prepareDrawingGuideChange, readDrawingGuides, MAX_DRAWING_GUIDES } from '../../src/lib/components/canvas/drawing-guides';

const frame = { x: -30, y: 80, w: 340, h: 230 };
const grid = { columns: 3, rows: 2, left: 10, right: 20, top: 20, bottom: 10, columnGap: 5, rowGap: 0 };
const fixed = { mode: 'fixed', anchor: 'center', cellWidth: 90, cellHeight: 80, left: 10, right: 20,
  top: 20, bottom: 10, columnGap: 5, rowGap: 10 } as const;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);

describe('Margin and gutter guidelines', () => {
  it('draws exact anchored cells or single shared boundaries without copying mixed gutters or centre guides', () => {
    const source = drawingGuideLayout(frame, fixed, null, [])!;
    const cells = graphPaperFromGuides(source)!;
    assert.equal(cells.shared, false);
    assert.deepEqual([cells.x, cells.y, cells.w, cells.h], [source.bounds.x, source.bounds.y, source.bounds.w, source.bounds.h]);
    assert.deepEqual([cells.gapX, cells.gapY], [5, 10]);
    const lines = graphPaperFromGuides(drawingGuideLayout(frame, { ...grid, columnGap: 0 }, null, []))!;
    assert.equal(lines.shared, true);
    assert.equal(graphPaperFromGuides(drawingGuideLayout(frame, grid, null, [])), null);
    assert.equal(graphPaperFromGuides(drawingGuideLayout(frame, { ...fixed, placement: 'both' }, null, [])), null);
    assert.equal(graphPaperFromGuides(drawingGuideLayout(frame, { ...grid, columns: 21, rows: 20, rowGap: 2 }, null, [])), null);
  });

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

  it('fits whole physical cells in the inset area and aligns the resulting grid at all nine anchors', () => {
    const anchors = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'] as const;
    for (const [i, anchor] of anchors.entries()) {
      const layout = drawingGuideLayout(frame, { ...fixed, anchor }, null, [])!;
      assert.deepEqual([layout.columns, layout.rows, layout.pitchX, layout.pitchY], [3, 2, 95, 90]);
      assert.deepEqual(layout.bounds, { x: -20 + 15 * (i % 3), y: 100 + 15 * Math.floor(i / 3), w: 280, h: 170 });
      assert.equal(layout.guides.length, 10);
      assert.equal(layout.centers.length, 0);
    }
  });

  it('places centerlines for hole patterns, skipping existing edges and centers on either axis', () => {
    const only = drawingGuideLayout(frame, { ...fixed, placement: 'centers' }, null, [])!;
    assert.deepEqual(only.guides.map(g => g.position), [40, 135, 230, 155, 245]);
    const both = drawingGuideLayout(frame, { ...fixed, placement: 'both' }, null, [
      ...only.guides, { axis: 'angle', angle: 90, pivot: { x: 85, y: 12 } }
    ])!;
    assert.equal(both.skipped, 6);
    assert.deepEqual(both.guides.map(g => g.position), [-5, 90, 180, 185, 275, 115, 195, 205, 285]);
    const counted = drawingGuideLayout(frame, { ...grid, placement: 'centers' }, null, [])!;
    assert.deepEqual(counted.guides.map(g => g.position), [30, 135, 240, 150, 250]);
  });

  it('keeps the last cell at an exact calibrated fit, but drops it if slightly too wide', () => {
    const settings = { ...DEFAULT_CAD_SETTINGS, scale: 2, originX: 900, originY: -444 };
    const px = (mm: number) => mm * 96 / 25.4 / settings.scale;
    const sheet = { x: -11, y: 20, w: px(604), h: px(300) };
    const cells = { ...fixed, left: 10, right: 10, top: 10, bottom: 10, cellWidth: 45, cellHeight: 40, columnGap: 4, rowGap: 0 };
    const fit = drawingGuideLayout(sheet, cells, settings, [])!;
    assert.deepEqual([fit.columns, fit.rows, fit.lines.length], [12, 7, 32]);
    near(fit.bounds.x, -11 + px(10)); near(fit.bounds.y, 20 + px(10));
    near(fit.bounds.w, px(584)); near(fit.bounds.h, px(280));
    const less = drawingGuideLayout(sheet, { ...cells, cellWidth: 45.0001 }, settings, [])!;
    assert.equal(less.columns, 11);
    near(less.cellWidth, px(45.0001));
  });

  it('rejects invalid fixed layouts and never truncates an oversized guide pattern', () => {
    for (const patch of [{ cellWidth: 0 }, { cellWidth: 311 }, { cellHeight: NaN }, { cellHeight: 201 },
      { cellWidth: 0.1, columnGap: 0 }, { columnGap: Infinity }, { placement: 'bad' }, { anchor: 'bad' }]) {
      assert.equal(drawingGuideLayout(frame, { ...fixed, ...patch } as any, null, []), null);
    }
    const cells = { ...fixed, cellWidth: 2, columnGap: 0, placement: 'both' as const };
    const large = drawingGuideLayout(frame, cells, null, [])!;
    assert.equal(large.columns, 155);
    assert.equal(large.fits, false);
    assert.equal(large.guides.length, 317);
    const centers = drawingGuideLayout(frame, { ...cells, placement: 'centers' }, null, [])!;
    assert.equal(centers.fits, true);
    assert.equal(centers.guides.length, 157);
  });

  it('adds only missing guides in a single undo and rejects a stale sizing calibration', () => {
    const f = fixture();
    const settings = { ...DEFAULT_CAD_SETTINGS, scale: 96 / 25.4 };
    f.editor.updatePage({ id: 'page:one', meta: { omsCad: settings } });
    const first = prepareDrawingGuideChange(f.editor, { kind: 'add', axis: 'x', position: 40 });
    assert.ok(applyDrawingGuideChange(f.editor, first));
    const prior = readDrawingGuides(f.editor);
    const layout = drawingGuideLayout(frame, { ...fixed, placement: 'centers' }, settings, prior.guides)!;
    assert.equal(layout.guides.length, 4);
    const mark = f.marks.length;
    const plan = prepareDrawingGuideChange(f.editor, { kind: 'add-many', guides: layout.guides });
    assert.ok(applyDrawingGuideChange(f.editor, plan));
    assert.equal(readDrawingGuides(f.editor).guides.length, 5);
    f.editor.bailToMark(f.marks[mark].id);
    assert.deepEqual(readDrawingGuides(f.editor), prior);
    f.editor.updatePage({ id: 'page:one', meta: { ...f.editor.getCurrentPage().meta, omsCad: DEFAULT_CAD_SETTINGS } });
    assert.equal(applyDrawingGuideChange(f.editor, plan), false);
    assert.deepEqual(readDrawingGuides(f.editor), prior);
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
