import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { DEFAULT_CAD_SETTINGS, cadMmPerPixel } from '../../src/lib/components/canvas/cad-settings';
import { registerCanvasDraft } from '../../src/lib/components/canvas/canvas-document';
import { createDrawingViewHistory, currentDrawingPose, showDrawingPose } from '../../src/lib/components/canvas/drawing-camera';
import {
  changeDrawingViews, readDrawingViews, recallDrawingView, fitDrawingPageAxis, VIEW_LIMIT
} from '../../src/lib/components/canvas/drawing-views';

function setup() {
  const page = { id: 'page:a', meta: { omsCad: { ...DEFAULT_CAD_SETTINGS }, retained: 4 } as any };
  const viewport = { w: 800, h: 600 }, options = { isLocked: false, zoomSteps: [.00005, 1, 8] };
  const camera = { id: 'camera:a', x: 70, y: -50, z: 2 };
  const state = { isReadonly: false, followingUserId: '' };
  const marks: Array<{ id: string; meta: unknown }> = [];
  let listener: any;
  const editor: any = {
    inputs: {},
    getCurrentPage: () => page, getCurrentPageId: () => page.id, getEditingShapeId: () => null,
    getCamera: () => camera, getCameraOptions: () => options, getInstanceState: () => state,
    getBaseZoom: () => 1, getViewportScreenBounds: () => viewport,
    setCamera(value: any) {
      const before = { ...camera };
      Object.assign(camera, value);
      listener?.(before, { ...camera }, 'user');
    },
    sideEffects: { registerAfterChangeHandler: (_type: string, handler: any) => {
      listener = handler;
      return () => { listener = undefined; };
    } },
    updatePage: (value: any) => Object.assign(page, value),
    mark: (id: string) => marks.push({ id, meta: structuredClone(page.meta) }),
    run: (fn: () => void) => fn(),
    bailToMark(id: string) {
      const index = marks.findIndex(mark => mark.id === id);
      page.meta = marks[index].meta;
      marks.splice(index);
    },
    store: { getStoreSnapshot: () => page.meta }
  };
  return { editor, page, viewport, state, options, marks, camera, read: () => readDrawingViews(editor)! };
}

describe('View Manager and page navigation', () => {
  it('recalls the same page-space detail after a resize and a metadata round trip, even read only', () => {
    const { editor, read, page, viewport, state, marks } = setup();
    const before = currentDrawingPose(editor);
    assert.ok(changeDrawingViews(editor, read(), { kind: 'add', name: '  Letter A  ' }));
    page.meta = JSON.parse(JSON.stringify(page.meta));
    assert.deepEqual(read().views, [{ name: 'Letter A', ...before }]);
    assert.equal(page.meta.retained, 4);
    const saved = read();
    state.isReadonly = true;
    viewport.w = 1200;
    viewport.h = 860;
    editor.setCamera({ x: -40, y: 1, z: .1 });
    assert.ok(recallDrawingView(editor, saved, 0));
    assert.deepEqual(currentDrawingPose(editor), before);
    assert.equal(changeDrawingViews(editor, saved, { kind: 'delete', index: 0 }), false);
    assert.equal(marks.length, 2);
    editor.bailToMark(marks[0].id);
    assert.deepEqual(read().views, []);
  });

  it('renames independently of zoom, replaces position, deletes and detects stale entries', () => {
    const { editor, read, page, marks } = setup();
    assert.ok(changeDrawingViews(editor, read(), { kind: 'add', name: 'Panel' }));
    const first = read();
    editor.setCamera({ z: .25 });
    assert.ok(changeDrawingViews(editor, first, { kind: 'rename', index: 0, name: 'Door' }));
    assert.equal(read().views[0].zoom, 2);
    assert.equal(changeDrawingViews(editor, first, { kind: 'delete', index: 0 }), false);
    assert.equal(recallDrawingView(editor, first, 0), false);
    assert.ok(changeDrawingViews(editor, read(), { kind: 'update', index: 0 }));
    assert.equal(read().views[0].zoom, .25);
    assert.ok(changeDrawingViews(editor, read(), { kind: 'delete', index: 0 }));
    assert.equal('omsDrawingViews' in page.meta, false);
    editor.bailToMark(marks[6].id);
    assert.equal(read().views[0].name, 'Door');
    const foreign = read();
    page.id = 'page:b';
    assert.equal(recallDrawingView(editor, foreign, 0), false);
    assert.equal(changeDrawingViews(editor, foreign, { kind: 'update', index: 0 }), false);
  });

  it('guards names, malformed imported records and the page limit without creating history', () => {
    const { editor, page, read, marks } = setup();
    const pose = currentDrawingPose(editor);
    page.meta.omsDrawingViews = [{ name: 'Šablons', ...pose }];
    for (const name of ['', '  ', 'S\u030cABLONS', 'Šablons ', 'two\nlines', 'x'.repeat(65)])
      assert.equal(changeDrawingViews(editor, read(), { kind: 'add', name }), false);
    const valid = read();
    for (const value of [false, [{ name: 'A', ...pose, zoom: 0 }], [{ name: 'A', ...pose, x: Infinity }], [{ ...pose }]]) {
      page.meta.omsDrawingViews = value;
      assert.equal(readDrawingViews(editor), null);
      assert.equal(changeDrawingViews(editor, valid, { kind: 'delete', index: 0 }), false);
    }
    page.meta.omsDrawingViews = Array.from({ length: VIEW_LIMIT }, (_, i) => ({ name: 'View ' + i, ...pose }));
    assert.equal(changeDrawingViews(editor, read(), { kind: 'add', name: 'Extra' }), false);
    assert.equal(marks.length, 0);
  });

  it('refuses locked cameras, following users and unfinished gestures, rolls back rejected and oversize writes', () => {
    const { editor, options, read, state, marks } = setup();
    const add = () => changeDrawingViews(editor, read(), { kind: 'add', name: 'B' });
    options.isLocked = true; assert.equal(add(), false); options.isLocked = false;
    state.followingUserId = 'user:other'; assert.equal(add(), false); state.followingUserId = '';
    editor.inputs.isDragging = true; assert.equal(add(), false); editor.inputs.isDragging = false;
    const stop = registerCanvasDraft(editor, () => ({ id: 'shape:test' as any, props: null }));
    assert.equal(add(), false); stop();
    const write = editor.updatePage;
    editor.updatePage = () => {};
    assert.equal(add(), false);
    editor.updatePage = write;
    editor.store.getStoreSnapshot = () => 'x'.repeat(1_900_000);
    assert.equal(add(), false);
    assert.deepEqual(read().views, []);
    assert.equal(marks.length, 0);
  });

  it('fits a calibrated sheet by either axis with screen margins, and honours zoom limits', () => {
    const { editor, page, viewport } = setup();
    assert.equal(fitDrawingPageAxis(editor, 'width'), false);
    page.meta.omsPageSize = { widthMm: 210, heightMm: 297 };
    page.meta.omsCad.scale = 2;
    const mm = cadMmPerPixel(page.meta.omsCad);
    for (const axis of ['width', 'height'] as const) {
      assert.ok(fitDrawingPageAxis(editor, axis));
      const { x, y, zoom } = currentDrawingPose(editor);
      assert.ok(Math.abs(x * mm - 105) < 1e-8 && Math.abs(y * mm - 148.5) < 1e-8);
      const span = (axis === 'width' ? 210 : 297) / mm;
      assert.ok(Math.abs(zoom * span + 32 - (axis === 'width' ? viewport.w : viewport.h)) < 1e-8);
    }
    assert.ok(showDrawingPose(editor, { x: 0, y: 0, zoom: 999 }));
    assert.equal(currentDrawingPose(editor).zoom, 8);
    assert.equal(showDrawingPose(editor, { x: NaN, y: 0, zoom: 1 }), false);
  });

  it('walks back and forward per page, grouping a pan and discarding only the changed branch', () => {
    const { editor, page, state, marks } = setup(), history = createDrawingViewHistory(editor);
    const root = new EventTarget();
    const stop = history.listen(root as HTMLElement);
    const start = currentDrawingPose(editor);
    editor.inputs.isPointing = true;
    editor.setCamera({ x: 4 }); editor.setCamera({ x: 10 });
    editor.inputs.isPointing = false;
    const end = currentDrawingPose(editor);
    state.isReadonly = true;
    assert.ok(history.restore());
    assert.deepEqual(currentDrawingPose(editor), start);
    assert.equal(history.available(), false);
    assert.ok(history.hasNext());
    page.id = 'page:b';
    assert.equal(history.next(), false);
    editor.setCamera({ x: 45 });
    page.id = 'page:a';
    assert.ok(history.next());
    assert.deepEqual(currentDrawingPose(editor), end);
    assert.ok(history.restore());
    root.dispatchEvent(new Event('pointerdown'));
    editor.setCamera({ x: 125 });
    assert.equal(history.hasNext(), false);
    assert.equal(marks.length, 0);
    stop();
  });
});
