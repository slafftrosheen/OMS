import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { drawingGridVisible } from '../../src/lib/components/canvas/drawing-grid-state';
import { findCadSnap } from '../../src/lib/components/canvas/cad-snap';
import { createRequire } from 'node:module';

const { JSDOM } = createRequire(`${process.cwd()}/package.json`)('jsdom');
const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-5, `${actual} != ${expected}`);
function environment() {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
  const win = dom.window; win.fetch = globalThis.fetch.bind(globalThis);
  const media = () => ({ matches: false, media: '', addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  win.matchMedia = media;
  const values: Record<string, unknown> = { matchMedia: media, getComputedStyle: win.getComputedStyle.bind(win),
    requestAnimationFrame: win.requestAnimationFrame.bind(win), cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } };
  for (const key of ['window', 'document', 'navigator', 'self', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement',
    'HTMLSelectElement', 'SVGElement', 'Node', 'Event', 'CustomEvent', 'MouseEvent', 'KeyboardEvent', 'FocusEvent', 'DOMRect', 'MutationObserver', 'Image', 'localStorage']) {
    values[key] = key === 'window' || key === 'self' ? win : win[key];
  }
  win.HTMLElement.prototype.setPointerCapture = () => {}; win.HTMLElement.prototype.releasePointerCapture = () => {};
  win.HTMLElement.prototype.hasPointerCapture = () => false; win.HTMLImageElement.prototype.decode = async () => {};
  // Native long-press uses window timers; canceling them must use that timer
  // namespace while the test runner keeps its Node timer handles.
  const clearNodeTimeout = globalThis.clearTimeout, clearNodeInterval = globalThis.clearInterval;
  values.clearTimeout = (id: any) => typeof id === 'number' ? win.clearTimeout(id) : clearNodeTimeout(id);
  values.clearInterval = (id: any) => typeof id === 'number' ? win.clearInterval(id) : clearNodeInterval(id);
  const previous = new Map(Object.keys(values).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(values)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  return { win, restore() { dom.window.close(); for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key);
  } } };
}

/** Real pinned Editor, Store, native translating state, side effects, Alt-copy
 * and HistoryManager. Only DOM measurement is provided by jsdom. */
async function harness(run: (h: any) => Promise<void>) {
  const env = environment(), tl = await import('@tldraw/tldraw');
  const snapping = await import('../../src/lib/components/canvas/drawing-pick-guide-snap');
  const guides = await import('../../src/lib/components/canvas/drawing-guides');
  const snaps = await import('../../src/lib/components/canvas/cad-snap-settings');
  const cad = await import('../../src/lib/components/canvas/cad-settings');
  const { CadPathShapeUtil, CadEllipseShapeUtil } = await import('../../src/lib/components/canvas/shapes/CadShapes');
  const { CadBezierShapeUtil } = await import('../../src/lib/components/canvas/shapes/CadBezierShape');
  const { getCadSelectionPageBounds } = await import('../../src/lib/components/canvas/cad-bounds');
  const { nodeAt } = await import('../../src/lib/components/canvas/cad-curves');
  class Form extends tl.BaseBoxShapeUtil<any> {
    static override type = 'order-details'; static override props = { w: tl.T.number, h: tl.T.number };
    getDefaultProps() { return { w: 80, h: 40 }; } component() { return null; } indicator() { return null; }
  }
  const container = document.createElement('div'); document.body.append(container);
  const rect = env.win.DOMRect.fromRect({ x: 120, y: 80, width: 1000, height: 800 }); container.getBoundingClientRect = () => rect;
  const shapeUtils = [...tl.defaultShapeUtils, CadPathShapeUtil, CadEllipseShapeUtil, CadBezierShapeUtil, Form];
  const editor = new tl.Editor({ store: tl.createTLStore({ shapeUtils, bindingUtils: tl.defaultBindingUtils }),
    shapeUtils, bindingUtils: tl.defaultBindingUtils, tools: [...tl.defaultTools, ...tl.defaultShapeTools], getContainer: () => container, initialState: 'select' });
  editor.updateViewportScreenBounds(new tl.Box(rect.x, rect.y, rect.width, rect.height)); editor.updateInstanceState({ isFocused: true });
  editor.user.updateUserPreferences({ isSnapMode: true });
  // Each case opts in to the extra target classes it exercises. An unrelated
  // grid/edge cannot mask a failure to acquire an expected guide or node.
  editor.updatePage({ id: editor.getCurrentPageId(), meta: { omsCadSnap: {
    grid: false, page: false, midpoints: false, intersections: false, perpendicular: false, tangent: false, nearest: false,
  } } });
  const dispose = snapping.installDrawingPickGuideSnapping(editor);
  const tick = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));
  const pointer = async (name: string, page: { x: number; y: number }, extra = {}) => {
    const point = editor.pageToScreen(page);
    editor.dispatch({ type: 'pointer', name, point: { ...point, z: .5 }, target: 'canvas', button: 0, pointerId: 1, isPen: false,
      shiftKey: false, ctrlKey: false, altKey: false, ...extra } as any); await tick();
  };
  const key = async (name: 'key_down' | 'key_up', key: 'Alt' | 'Control' | 'Shift', extra = {}) => {
    editor.dispatch({ type: 'keyboard', name, key, code: `${key}Left`, shiftKey: false, ctrlKey: false, altKey: false, ...extra }); await tick(name === 'key_up' ? 190 : 30);
  };
  const add = (id = 'shape:art', x = 100, y = 100, w = 80, h = 40) => {
    editor.createShape({ id: id as any, type: 'geo', x, y, props: { geo: 'rectangle', w, h, fill: 'solid', dash: 'solid', size: 's' } }); return id;
  };
  const addGroup = () => {
    editor.createShapes([{ id: 'shape:group' as any, type: 'group', x: 100, y: 100 },
      ...[0, 120, 240].map((x, i) => ({ id: `shape:child-${i}` as any, type: 'geo' as const, parentId: 'shape:group' as any, x, y: 0, props: { w: 80, h: 40 } }))]);
    return 'shape:group';
  };
  const addGuide = (axis: 'x' | 'y', position: number, id = `guide:${axis}`) =>
    assert.equal(guides.applyDrawingGuideChange(editor, guides.prepareDrawingGuideChange(editor, { kind: 'add', axis, position, id })), true);
  const ready = (...ids: string[]) => { editor.select(...ids as any); editor.mark('pick-guide-ready'); };
  const down = async (page: { x: number; y: number }, extra = {}) => { await pointer('pointer_down', page, { target: 'selection', handle: 'background', ...extra }); await tick(150); };
  const move = async (page: { x: number; y: number }, extra = {}) => {
    await pointer('pointer_move', page, extra);
    // tldraw flushes pointer moves on a tick and samples their velocity on
    // the following frame. Wait for the native drag to settle even at low FPS.
    const frame = () => new Promise<void>(resolve => editor.once('tick', () => resolve()));
    await frame();
    for (let i = 0; i < 32; i++) {
      await frame();
      if (editor.inputs.pointerVelocity.len() === 0) break;
    }
    assert.equal(editor.inputs.pointerVelocity.len(), 0, 'native pointer did not settle');
    await pointer('pointer_move', page, extra);
  };
  const up = (page: { x: number; y: number }, extra = {}) => pointer('pointer_up', page, extra);
  const snapshot = () => structuredClone(editor.store.getStoreSnapshot('document'));
  try { await run({ env, editor, tl, snapping, guides, snaps, cad, nodeAt, add, addGroup, addGuide, ready, down, move, up, pointer, key, tick, snapshot,
    bounds: () => getCadSelectionPageBounds(editor), dispose }); }
  finally { dispose(); editor.dispose(); container.remove(); env.restore(); }
}

describe('ordinary Pick guideline snapping through native public hooks', () => {
  it('clears a stationary grab marker when its target or master preference is turned off', async () => {
    await harness(async ({ editor, snaps, snapping, add, ready, pointer, tick }) => {
      const source = add(); ready(source);
      const show = async () => {
        await pointer('pointer_move', { x: 141, y: 101 }, { target: 'shape', shape: editor.getShape(source) });
        assert.equal(snapping.drawingPickGrabIndicator(editor).get()?.kind, 'midpoints');
      };
      snaps.writeCadSnapSettings(editor, { midpoints: true });
      await show();
      snaps.writeCadSnapSettings(editor, { midpoints: false });
      await tick();
      assert.equal(snapping.drawingPickGrabIndicator(editor).get(), null);
      snaps.writeCadSnapSettings(editor, { midpoints: true });
      await show();
      editor.user.updateUserPreferences({ isSnapMode: false });
      await tick();
      assert.equal(snapping.drawingPickGrabIndicator(editor).get(), null);
    });
  });

  it('shows the hovered geometric source and aligns a grabbed midpoint with the target center', async () => {
    await harness(async ({ editor, snaps, snapping, add, ready, pointer, down, move, up, snapshot }) => {
      const source = add(), target = add('shape:target', 600, 400);
      assert.equal(snaps.writeCadSnapSettings(editor, { midpoints: true, intersections: true }), true);
      ready(source); const before = snapshot();
      await pointer('pointer_move', { x: 141, y: 101 }, { target: 'shape', shape: editor.getShape(source) });
      assert.deepEqual(snapping.drawingPickGrabIndicator(editor).get(), { kind: 'midpoints', point: { x: 140, y: 100 } });
      await down({ x: 141, y: 101 }); await move({ x: 643, y: 420 });
      const hit = snapping.drawingPickGuideSnap(editor).get();
      assert.equal(hit?.feature?.kind, 'centers');
      near(editor.getShape(source).x + 40, editor.getShape(target).x + 40);
      near(editor.getShape(source).y, editor.getShape(target).y + 20);
      await up({ x: 643, y: 420 });
      assert.equal(snapping.drawingPickGrabIndicator(editor).get(), null);
      editor.undo(); assert.deepEqual(snapshot(), before);
    });
  });

  for (const target of ['guidelines', 'page', 'grid'] as const) {
    it(`uses the internal node held by the mouse as the ${target} snap origin`, async () => {
      await harness(async ({ editor, cad, snaps, snapping, addGuide, ready, down, move, up, snapshot }) => {
        editor.createShape({ id: 'shape:art', type: 'cad-path', x: 100, y: 100, props: {
          closed: false, points: [{ x: 0, y: 0 }, { x: 23, y: 47 }, { x: 86, y: 92 }],
        } });
        const page = editor.getCurrentPage();
        editor.updatePage({ id: page.id, meta: { ...page.meta, omsCad: cad.DEFAULT_CAD_SETTINGS,
          omsPageSize: { widthMm: 254, heightMm: 127 } } });
        const disposeGrid = snaps.installDrawingSnapTargets(editor);
        try {
          assert.equal(snaps.writeCadSnapSettings(editor, { objects: false, guidelines: target === 'guidelines',
            page: target === 'page', grid: target === 'grid', gridSpacing: 50 }), true);
          if (target === 'guidelines') { addGuide('x', 300); addGuide('y', 400); }
          const expected = target === 'page' ? { x: 480, y: 240 } : { x: 300, y: 400 };
          const pointer = { x: expected.x + 3, y: expected.y + 2 };
          ready('shape:art'); const before = snapshot();
          await down({ x: 124, y: 148 }); await move(pointer); await up(pointer);
          near(editor.getShape('shape:art').x + 23, expected.x);
          near(editor.getShape('shape:art').y + 47, expected.y);
          assert.equal(snapping.drawingPickGuideSnap(editor).get(), null);
          editor.undo(); assert.deepEqual(snapshot(), before);
        } finally { disposeGrid(); }
      });
    });
  }

  it('moves two selected shapes by their shared center onto a corner without changing their spacing', async () => {
    await harness(async ({ editor, snapping, add, ready, down, move, up }) => {
      const left = add('shape:left', 100, 100), right = add('shape:right', 300, 100);
      add('shape:target', 653, 497); ready(left, right);
      await down({ x: 240, y: 120 });
      assert.equal(snapping.drawingPickGrabIndicator(editor).get()?.kind, 'centers');
      await move({ x: 655, y: 498 }); await up({ x: 655, y: 498 });
      near(editor.getShape(left).x, 513); near(editor.getShape(right).x, 713);
      near(editor.getShape(left).y, 477); near(editor.getShape(right).y, 477);
    });
  });

  it('snaps an internal node across a grid line while the native selection origin stays in its original cell', async () => {
    await harness(async ({ editor, snaps, ready, down, move, up, snapshot }) => {
      editor.createShape({ id: 'shape:grid', type: 'cad-path', x: 100, y: 100, props: {
        closed: false, points: [{ x: 0, y: 0 }, { x: 23, y: 47 }, { x: 86, y: 92 }],
      } });
      const stop = snaps.installDrawingSnapTargets(editor);
      try {
        assert.equal(snaps.writeCadSnapSettings(editor, { objects: false, grid: true, gridSpacing: 50 }), true);
        ready('shape:grid'); const before = snapshot();
        await down({ x: 124, y: 148 }); await move({ x: 103, y: 152 });
        near(editor.getShape('shape:grid').x, 77); near(editor.getShape('shape:grid').y, 103);
        await up({ x: 103, y: 152 });
        editor.undo(); assert.deepEqual(snapshot(), before);
      } finally { stop(); }
    });
  });

  it('rechecks a stationary geometric snap when Shift locks an otherwise unchanged pointer axis', async () => {
    await harness(async ({ editor, snapping, ready, down, move, up, key }) => {
      editor.createShapes([
        { id: 'shape:source', type: 'cad-path', x: 100, y: 100, props: { closed: false, points: [{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 200 }] } },
        { id: 'shape:target', type: 'cad-path', x: 600, y: 204, props: { closed: false, points: [{ x: 0, y: 0 }, { x: 80, y: 30 }] } },
      ]);
      ready('shape:source');
      await down({ x: 200, y: 200 }); await move({ x: 603, y: 200 });
      near(editor.getShape('shape:source').x, 500); near(editor.getShape('shape:source').y, 104);
      assert.equal(snapping.drawingPickGuideSnap(editor).get()?.object?.kind, 'endpoints');
      // Raw Y was already zero, so only the modifier distinguishes this query.
      await key('key_down', 'Shift', { shiftKey: true });
      near(editor.getShape('shape:source').y, 100);
      assert.equal(snapping.drawingPickGuideSnap(editor).get()?.object, undefined);
      await key('key_up', 'Shift');
      near(editor.getShape('shape:source').x, 500); near(editor.getShape('shape:source').y, 104);
      assert.equal(snapping.drawingPickGuideSnap(editor).get()?.object?.kind, 'endpoints');
      await up({ x: 603, y: 200 });
    });
  });

  it('snaps a grabbed internal path node to real geometry without guides or a sheet', async () => {
    await harness(async ({ editor, snapping, ready, down, move, up, snapshot }) => {
      editor.createShapes([
        { id: 'shape:source', type: 'cad-path', x: 100, y: 100, props: { closed: false, points: [{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 200 }] } },
        { id: 'shape:target', type: 'cad-path', x: 600, y: 400, props: { closed: false, points: [{ x: 0, y: 0 }, { x: 80, y: 30 }] } },
      ]);
      ready('shape:source'); const before = snapshot();
      await down({ x: 200, y: 200 }); await move({ x: 603, y: 402 });
      near(editor.getShape('shape:source').x, 500); near(editor.getShape('shape:source').y, 300);
      assert.equal(snapping.drawingPickGuideSnap(editor).get()?.object?.kind, 'endpoints');
      await up({ x: 603, y: 402 }); near(editor.getShape('shape:source').x, 500);
      editor.undo(); assert.deepEqual(snapshot(), before);
    });
  });

  it('retains geometry snapping when native Alt dragging creates a copy on a dense sheet', async () => {
    await harness(async ({ editor, snapping, ready, down, move, up, snapshot }) => {
      editor.createShapes([
        { id: 'shape:source', type: 'cad-path', x: 100, y: 100, props: { closed: false, points: [{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 200 }] } },
        { id: 'shape:target', type: 'cad-path', x: 600, y: 400, props: { closed: false, points: [{ x: 0, y: 0 }, { x: 80, y: 30 }] } },
      ]);
      editor.createShapes(Array.from({ length: 100 }, (_, i) => ({
        id: `shape:distant-${i}`, type: 'cad-path', x: 4000 + i * 100, y: 3000,
        props: { closed: false, points: [{ x: 0, y: 0 }, { x: 70, y: 40 }] }
      })));
      ready('shape:source'); const before = snapshot();
      await down({ x: 200, y: 200 }, { altKey: true }); await move({ x: 603, y: 402 }, { altKey: true });
      const copy = editor.getOnlySelectedShape();
      assert.notEqual(copy.id, 'shape:source'); near(copy.x, 500); near(copy.y, 300);
      near(editor.getShape('shape:source').x, 100);
      assert.equal(snapping.drawingPickGuideSnap(editor).get()?.object?.kind, 'endpoints');
      await up({ x: 603, y: 402 }, { altKey: true });
      near(editor.getInstanceState().duplicateProps.offset.x, 400); near(editor.getInstanceState().duplicateProps.offset.y, 200);
      editor.undo(); assert.deepEqual(snapshot(), before);
    });
  });

  it('temporarily bypasses geometric Pick snapping without changing saved preferences', async () => {
    await harness(async ({ editor, snaps, snapping, ready, down, move, up }) => {
      const disposeNativeTargets = snaps.installDrawingSnapTargets(editor);
      try {
      editor.createShapes([
        { id: 'shape:source', type: 'cad-path', x: 100, y: 100, props: { closed: false, points: [{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 200 }] } },
        { id: 'shape:target', type: 'cad-path', x: 600, y: 400, props: { closed: false, points: [{ x: 0, y: 0 }, { x: 80, y: 30 }] } },
      ]);
      ready('shape:source'); const preferences = structuredClone(editor.getCurrentPage().meta);
      await down({ x: 200, y: 200 });
      snaps.setCadSnapSuppressed(editor, true);
      await move({ x: 603, y: 402 });
      near(editor.getShape('shape:source').x, 503); near(editor.getShape('shape:source').y, 302);
      assert.equal(snapping.drawingPickGuideSnap(editor).get(), null);
      snaps.setCadSnapSuppressed(editor, false);
      await move({ x: 602, y: 401 }); await up({ x: 602, y: 401 });
      near(editor.getShape('shape:source').x, 500); near(editor.getShape('shape:source').y, 300);
      assert.deepEqual(editor.getCurrentPage().meta, preferences);
      } finally { disposeNativeTargets(); }
    });
  });

  it('snaps Pick to an actual sheet edge with no guide or object targets in one undo', async () => {
    await harness(async ({ editor, cad, snapping, add, ready, down, move, up, snapshot }) => {
      const id = add(), page = editor.getCurrentPage();
      editor.updatePage({ id: page.id, meta: { ...page.meta, omsCad: cad.DEFAULT_CAD_SETTINGS,
        omsPageSize: { widthMm: 127, heightMm: 105.83333333333333 },
        omsCadSnap: { page: true, objects: false }, omsGuides: 'invalid' } });
      ready(id); const before = snapshot();
      await down({ x: 110, y: 110 }); await move({ x: 412, y: 150 });
      near(editor.getShape(id).x, 400); near(editor.getShape(id).y, 140);
      const snap = snapping.drawingPickGuideSnap(editor).get();
      assert.equal(snap?.page?.target, 'edge'); assert.deepEqual(snap?.guides, []);
      await up({ x: 412, y: 150 });
      near(editor.getShape(id).x, 400); assert.equal(snapping.drawingPickGuideSnap(editor).get(), null);
      editor.undo(); assert.deepEqual(snapshot(), before);
    });
  });

  it('picks a nearby sheet edge from the raw drag and keeps grid snapping along the edge', async () => {
    await harness(async ({ editor, cad, snaps, snapping, add, ready, down, move, up, snapshot }) => {
      const id = add('shape:grid-sheet', 100, 100, 50, 40), page = editor.getCurrentPage();
      editor.updatePage({ id: page.id, meta: { ...page.meta, omsCad: cad.DEFAULT_CAD_SETTINGS,
        omsPageSize: { widthMm: 127, heightMm: 105.83333333333333 } } });
      const disposeGrid = snaps.installDrawingSnapTargets(editor);
      try {
        assert.equal(snaps.writeCadSnapSettings(editor, { page: true, grid: true, gridSpacing: 100, objects: false }), true);
        await Promise.resolve();
        ready(id); const before = snapshot();
        await down({ x: 110, y: 110 }); await move({ x: 442, y: 152 });
        near(editor.getShape(id).x, 430); near(editor.getShape(id).y, 100);
        const snap = snapping.drawingPickGuideSnap(editor).get()?.page;
        assert.equal(snap?.target, 'edge'); near(snap.point.x, 480);
        await move({ x: 426, y: 152 });
        near(editor.getShape(id).x, 400); near(editor.getShape(id).y, 100);
        assert.equal(snapping.drawingPickGuideSnap(editor).get(), null);
        await up({ x: 426, y: 152 });
        editor.undo(); assert.deepEqual(snapshot(), before);
      } finally { disposeGrid(); }
    });
  });

  for (const angled of [false, true]) it(`acquires a ${angled ? 'diagonal' : 'vertical'} guide from the raw bounds on a 10 mm grid`, async () => {
    await harness(async ({ editor, guides, snaps, snapping, add, addGuide, ready, down, move, up, snapshot }) => {
      const grid = 10 * 96 / 25.4, guideX = 8 * grid;
      const id = add('shape:grid-guides', 0, 0, 160, 60);
      const raw = { x: guideX - 160, y: angled ? 21 : 50 };
      const native = { x: Math.round(raw.x / grid) * grid, y: Math.round(raw.y / grid) * grid };
      const pointer = { x: 30 + raw.x, y: 18 + raw.y };
      const stop = snaps.installDrawingSnapTargets(editor);
      try {
        assert.equal(snaps.writeCadSnapSettings(editor, { objects: false, grid: true, gridSpacing: grid }), true);
        if (angled) {
          const plan = guides.prepareDrawingGuideChange(editor, { kind: 'add', id: 'guide:diagonal', axis: 'angle',
            pivot: { x: raw.x + 80, y: raw.y + 30 }, angle: 45 });
          assert.equal(guides.applyDrawingGuideChange(editor, plan), true);
        } else addGuide('x', guideX);
        ready(id); const before = snapshot();
        await down({ x: 30, y: 18 }); await move(pointer);
        assert.equal(snapping.drawingPickGuideSnap(editor).get()?.guides[0]?.anchor, angled ? 'center' : 'end');
        await up(pointer);
        if (angled) {
          const offset = (raw.x + raw.y - native.x - native.y) / 2;
          near(editor.getShape(id).x, native.x + offset); near(editor.getShape(id).y, native.y + offset);
        } else {
          near(editor.getShape(id).x + 160, guideX); near(editor.getShape(id).y, native.y);
        }
        editor.undo(); assert.deepEqual(snapshot(), before);
      } finally { stop(); }
    });
  });

  it('centers with Pick and stops acquiring an obsolete sheet after a remote resize', async () => {
    await harness(async ({ editor, cad, snapping, add, ready, down, move, up, tick }) => {
      const id = add(), page = editor.getCurrentPage();
      editor.updatePage({ id: page.id, meta: { ...page.meta, omsCad: cad.DEFAULT_CAD_SETTINGS,
        omsPageSize: { widthMm: 127, heightMm: 105.83333333333333 }, omsCadSnap: { page: true } } });
      ready(id);
      await down({ x: 110, y: 110 }); await move({ x: 213, y: 186 });
      near(editor.getShape(id).x, 200); near(editor.getShape(id).y, 180);
      assert.equal(snapping.drawingPickGuideSnap(editor).get()?.page?.target, 'center');
      const changed = editor.getCurrentPage();
      editor.store.mergeRemoteChanges(() => editor.store.put([{ ...changed,
        meta: { ...changed.meta, omsPageSize: { widthMm: 254, heightMm: 127 } } }]));
      await tick();
      assert.equal(snapping.drawingPickGuideSnap(editor).get(), null);
      await move({ x: 214, y: 187 }); await up({ x: 214, y: 187 });
      near(editor.getShape(id).x, 204); near(editor.getShape(id).y, 177);
    });
  });

  it('snaps Pick and CAD to a hidden grid only while grid snapping is enabled', async () => {
    await harness(async ({ editor, snaps, add, ready, down, move, up }) => {
      const disposeGrid = snaps.installDrawingSnapTargets(editor);
      try {
        const id = add();
        assert.equal(drawingGridVisible(editor).get(), false);
        assert.equal(snaps.writeCadSnapSettings(editor, { grid: true }), true);
        await Promise.resolve();
        assert.equal(editor.getInstanceState().isGridMode, true);
        assert.equal(drawingGridVisible(editor).get(), false);
        assert.equal(findCadSnap(editor, { x: 303, y: 363 }, null)?.kind, 'grid');
        ready(id); await down({ x: 110, y: 110 }); await move({ x: 313, y: 373 }); await up({ x: 313, y: 373 });
        near(editor.getShape(id).x, 300); near(editor.getShape(id).y, 360);
        editor.user.updateUserPreferences({ isSnapMode: false });
        await Promise.resolve();
        drawingGridVisible(editor).set(true);
        assert.equal(editor.getInstanceState().isGridMode, false);
        assert.equal(findCadSnap(editor, { x: 503, y: 363 }, null), null);
        ready(id); await down({ x: 310, y: 370 }); await move({ x: 333, y: 393 }); await up({ x: 333, y: 393 });
        near(editor.getShape(id).x, 323); near(editor.getShape(id).y, 383);
        editor.user.updateUserPreferences({ isSnapMode: true });
        await Promise.resolve();
        assert.equal(editor.getInstanceState().isGridMode, true);
        assert.equal(drawingGridVisible(editor).get(), true);
      } finally { disposeGrid(); }
    });
  });

  for (const [angle, anchor] of [[45, 'end'], [225, 'start']] as const) {
    it(`places a circle tangent to a hidden ${angle}° guide and preserves native undo`, async () => {
      await harness(async ({ editor, guides, snapping, ready, down, move, up, snapshot }) => {
        const id = 'shape:ring';
        editor.createShape({ id, type: 'cad-ellipse', x: 100, y: 100, props: { w: 100, h: 100 } });
        const pivot = { x: 350 + 50 * Math.SQRT1_2, y: 300 + 50 * Math.SQRT1_2 };
        for (const change of [{ kind: 'add', id: 'guide:ring', axis: 'angle', pivot, angle },
          { kind: 'settings', visible: false, locked: true }]) {
          assert.equal(guides.applyDrawingGuideChange(editor, guides.prepareDrawingGuideChange(editor, change)), true);
        }
        ready(id); const before = snapshot();
        const target = { x: 322, y: 287 };
        await down({ x: 125, y: 140 }); await move(target);
        const hit = snapping.drawingPickGuideSnap(editor).get();
        assert.equal(hit?.guides[0].id, 'guide:ring');
        assert.equal(hit?.guides[0].anchor, anchor);
        await up(target);
        near(editor.getShape(id).x, 300); near(editor.getShape(id).y, 250);
        editor.undo(); assert.deepEqual(snapshot(), before);
      });
    });
  }

  it('snaps the selection center perpendicularly to an angled guide and preserves Undo', async () => {
    await harness(async ({ editor, guides, snapping, add, ready, down, move, up, snapshot }) => {
      const id = add();
      assert.equal(guides.applyDrawingGuideChange(editor, guides.prepareDrawingGuideChange(editor,
        { kind: 'add', id: 'guide:diagonal', axis: 'angle', pivot: { x: 340, y: 320 }, angle: 45 })), true);
      ready(id); const before = snapshot();
      await down({ x: 110, y: 110 }); await move({ x: 313, y: 314 });
      const hit = snapping.drawingPickGuideSnap(editor).get();
      assert.equal(hit?.guides[0].id, 'guide:diagonal');
      assert.equal(hit?.guides[0].anchor, 'center');
      near(editor.getShape(id).x, 299.5); near(editor.getShape(id).y, 300.5);
      await up({ x: 313, y: 314 });
      near(editor.getShape(id).x, 299.5); near(editor.getShape(id).y, 300.5);
      editor.undo(); assert.deepEqual(snapshot(), before);
    });
  });

  for (const duplicate of [false, true]) it(`acquires the exact fast release${duplicate ? ' on native Alt copies' : ''} before the same Undo completes`, async () => {
    await harness(async ({ editor, add, addGuide, ready, down, snapshot, tick }) => {
      const id = add(); addGuide('x', 300); addGuide('y', 500); ready(id); const before = snapshot();
      await down({ x: 110, y: 110 }, { altKey: duplicate });
      editor.inputs.pointerVelocity.set(10, 10);
      const point = editor.pageToScreen({ x: 313, y: 514 });
      for (const name of ['pointer_move', 'pointer_up']) editor.dispatch({ type: 'pointer', name, point: { ...point, z: .5 }, target: 'canvas', button: 0,
        pointerId: 1, isPen: false, shiftKey: false, ctrlKey: false, altKey: duplicate });
      await tick(); const shape = editor.getOnlySelectedShape(); near(shape.x, 300); near(shape.y, 500); assert.equal(editor.getPath(), 'select.idle');
      if (duplicate) { assert.notEqual(shape.id, id); near(editor.getInstanceState().duplicateProps.offset.x, 200); near(editor.getInstanceState().duplicateProps.offset.y, 400); }
      const after = snapshot(); editor.undo(); assert.deepEqual(snapshot(), before); editor.redo(); assert.deepEqual(snapshot(), after);
    });
  });

  it('acquires a stationary pointer after native updateShapes skips an unchanged record', async () => {
    await harness(async ({ editor, snapping, add, addGuide, ready, down, pointer, tick, up, snapshot }) => {
      const id = add(); addGuide('x', 300); ready(id); const before = snapshot(); await down({ x: 110, y: 110 });
      editor.inputs.pointerVelocity.set(20, 20);
      await pointer('pointer_move', { x: 313, y: 370 }); near(editor.getShape(id).x, 303);
      await tick(300); near(editor.getShape(id).x, 300); assert.equal(snapping.drawingPickGuideSnap(editor).get()?.guides[0].id, 'guide:x');
      await up({ x: 313, y: 370 }); near(editor.getShape(id).x, 300);
      const after = snapshot(); editor.undo(); assert.deepEqual(snapshot(), before); editor.redo(); assert.deepEqual(snapshot(), after);
    });
  });

  it('snaps a moving selection to two guides and keeps one native Undo/Redo without helper records', async () => {
    await harness(async ({ editor, snapping, add, addGuide, ready, down, move, up, snapshot }) => {
      const id = add(); addGuide('x', 300); addGuide('y', 300); ready(id); const before = snapshot();
      await down({ x: 110, y: 110 }); await move({ x: 313, y: 314 });
      assert.equal(editor.getPath(), 'select.translating'); near(editor.getShape(id).x, 300); near(editor.getShape(id).y, 300);
      assert.deepEqual(snapping.drawingPickGuideSnap(editor).get()?.guides.map((g: any) => [g.id, g.anchor]), [['guide:x', 'start'], ['guide:y', 'start']]);
      await up({ x: 313, y: 314 }); near(editor.getShape(id).x, 300); near(editor.getShape(id).y, 300);
      assert.equal(editor.getCurrentPageShapeIds().size, 1); assert.equal(snapping.drawingPickGuideSnap(editor).get(), null);
      const after = snapshot(); editor.undo(); assert.deepEqual(snapshot(), before); editor.redo(); assert.deepEqual(snapshot(), after);
    });
  });

  for (const [anchor, guide, raw, expected] of [['center', 350, 307, 310], ['end', 400, 323, 320]] as const) {
    it(`acquires the ${anchor} anchor of the selection bounds`, async () => {
      await harness(async ({ editor, snapping, add, addGuide, ready, down, move, up }) => {
        const id = add(); addGuide('x', guide); ready(id);
        await down({ x: 110, y: 110 }); await move({ x: raw + 10, y: 370 });
        near(editor.getShape(id).x, expected); assert.equal(snapping.drawingPickGuideSnap(editor).get()?.guides[0].anchor, anchor);
        await up({ x: raw + 10, y: 370 }); near(editor.getShape(id).x, expected);
      });
    });
  }

  it('lets native Escape restore exact original coordinates even beside a guide', async () => {
    await harness(async ({ editor, snapping, add, addGuide, ready, down, move, snapshot, tick }) => {
      const id = add(); addGuide('x', 103, 'guide:near-start'); addGuide('x', 300, 'guide:finish'); ready(id); const before = snapshot();
      await down({ x: 110, y: 110 }); await move({ x: 313, y: 370 }); near(editor.getShape(id).x, 300);
      editor.cancel(); await tick(); assert.equal(editor.getPath(), 'select.idle'); assert.deepEqual(snapshot(), before);
      assert.equal(snapping.drawingPickGuideSnap(editor).get(), null);
    });
  });

  it('preserves native object snapping on its axis and acquires a guide on the free axis', async () => {
    await harness(async ({ editor, snapping, add, addGuide, ready, down, move, up }) => {
      const id = add(); add('shape:reference', 306, 200, 60, 60); addGuide('x', 300); addGuide('y', 500); ready(id);
      await down({ x: 110, y: 110 }); await move({ x: 310, y: 475 });
      near(editor.getShape(id).x, 296); near(editor.getShape(id).y, 460);
      assert.ok(editor.snaps.getIndicators().length); assert.deepEqual(snapping.drawingPickGuideSnap(editor).get()?.guides.map((g: any) => g.axis), ['y']);
      await up({ x: 310, y: 475 }); near(editor.getShape(id).x, 296); near(editor.getShape(id).y, 460);
    });
  });

  it('switches native object targets off without affecting guide movement, and restores them on undo', async () => {
    await harness(async ({ editor, snaps, snapping, add, addGuide, ready, down, move, up }) => {
      const id = add(), reference = add('shape:reference', 306, 200, 60, 60);
      addGuide('x', 300); addGuide('y', 500); ready(id);
      const disposeTargets = snaps.installDrawingSnapTargets(editor);
      try {
        const handle = { currentShapeId: id, handle: { id: 'test', type: 'vertex', index: 'a1', x: 203, y: 110 } };
        assert.ok(editor.snaps.getSnappableShapes().has(reference));
        assert.ok(editor.snaps.handles.snapHandle(handle));
        assert.equal(snaps.writeCadSnapSettings(editor, { objects: false }), true);
        assert.equal(editor.user.getIsSnapMode(), true);
        assert.equal(editor.snaps.getSnappableShapes().size, 0);
        assert.equal(editor.snaps.handles.snapHandle(handle), null);
        ready(id);
        await down({ x: 110, y: 110 }); await move({ x: 313, y: 475 });
        near(editor.getShape(id).x, 300); near(editor.getShape(id).y, 460);
        assert.deepEqual(snapping.drawingPickGuideSnap(editor).get()?.guides.map((g: any) => g.axis), ['x', 'y']);
        assert.equal(snaps.writeCadSnapSettings(editor, { objects: true }), false);
        await up({ x: 313, y: 475 });
        editor.undo(); editor.undo();
        assert.equal(snaps.readCadSnapSettings(editor).objects, true);
        assert.ok(editor.snaps.getSnappableShapes().has(reference));
        assert.ok(editor.snaps.handles.snapHandle(handle));
      } finally { disposeTargets(); }
    });
  });

  it('keeps Alt duplication, repeat-duplicate offset and native cancel/undo exact', async () => {
    await harness(async ({ editor, add, addGuide, ready, down, move, up, snapshot, tick }) => {
      const original = add(); addGuide('x', 300); addGuide('y', 500); ready(original); const before = snapshot();
      await down({ x: 110, y: 110 }, { altKey: true }); await move({ x: 313, y: 514 }, { altKey: true });
      const copy = editor.getOnlySelectedShape(); assert.notEqual(copy.id, original); near(copy.x, 300); near(copy.y, 500);
      near(editor.getShape(original).x, 100); near(editor.getShape(original).y, 100);
      await up({ x: 313, y: 514 }, { altKey: true });
      const props = editor.getInstanceState().duplicateProps; assert.deepEqual(props.shapeIds, [copy.id]); near(props.offset.x, 200); near(props.offset.y, 400);
      const after = snapshot(); editor.undo(); assert.deepEqual(snapshot(), before); editor.redo(); assert.deepEqual(snapshot(), after);
      editor.undo(); editor.select(original); await tick(200);
      await down({ x: 110, y: 110 }, { altKey: true }); await move({ x: 313, y: 514 }, { altKey: true });
      editor.cancel(); await tick(); assert.deepEqual(snapshot(), before); assert.equal(editor.getCurrentPageShapeIds().size, 1);
    });
  });

  it('applies one page-space delta to a rotated group and a child of a different rotated parent', async () => {
    await harness(async ({ editor, addGuide, ready, down, move, up, snapshot, bounds }) => {
      editor.createShapes([
        { id: 'shape:g1', type: 'group', x: 160, y: 160, rotation: .35 },
        { id: 'shape:g2', type: 'group', x: 500, y: 200, rotation: -.55 },
        { id: 'shape:a', type: 'geo', parentId: 'shape:g1', x: 0, y: 0, props: { w: 80, h: 40 } },
        { id: 'shape:a2', type: 'geo', parentId: 'shape:g1', x: 130, y: 60, props: { w: 40, h: 30 } },
        { id: 'shape:b', type: 'geo', parentId: 'shape:g2', x: 0, y: 0, props: { w: 60, h: 50 } },
        { id: 'shape:b2', type: 'geo', parentId: 'shape:g2', x: 160, y: 130, props: { w: 70, h: 40 } },
      ]);
      editor.select('shape:g1', 'shape:b'); const initial = bounds();
      addGuide('x', initial.x + 500); addGuide('y', initial.y + 300); ready('shape:g1', 'shape:b');
      const before = snapshot(), roots = ['shape:g1', 'shape:b'].map(id => editor.getShapePageTransform(id).point());
      const fixed = ['shape:a', 'shape:a2', 'shape:g2', 'shape:b2'].map(id => structuredClone(editor.getShape(id)));
      const start = { x: initial.center.x, y: initial.center.y }, finish = { x: start.x + 503, y: start.y + 304 };
      await down(start); await move(finish); await up(finish);
      for (const [i, id] of ['shape:g1', 'shape:b'].entries()) {
        const point = editor.getShapePageTransform(id).point(); near(point.x - roots[i].x, 500); near(point.y - roots[i].y, 300);
      }
      near(bounds().x, initial.x + 500); near(bounds().y, initial.y + 300);
      assert.equal(editor.getShape('shape:b').parentId, 'shape:g2');
      for (const shape of fixed) assert.deepEqual(editor.getShape(shape.id), shape);
      const after = snapshot(); editor.undo(); assert.deepEqual(snapshot(), before); editor.redo(); assert.deepEqual(snapshot(), after);
    });
  });

  it('preserves native Alt press/release rollback while a snapped translation is active', async () => {
    await harness(async ({ editor, add, addGuide, ready, down, move, up, key, snapshot }) => {
      const id = add(); addGuide('x', 300); addGuide('y', 500); ready(id); const before = snapshot();
      await down({ x: 110, y: 110 }); await move({ x: 313, y: 514 }); near(editor.getShape(id).x, 300);
      await key('key_down', 'Alt', { altKey: true });
      const copy = editor.getOnlySelectedShape(); assert.notEqual(copy.id, id); near(copy.x, 300); near(copy.y, 500);
      near(editor.getShape(id).x, 100); near(editor.getShape(id).y, 100);
      await key('key_up', 'Alt'); assert.equal(editor.getOnlySelectedShape().id, id); assert.equal(editor.getShape(copy.id), undefined);
      near(editor.getShape(id).x, 300); near(editor.getShape(id).y, 500);
      await up({ x: 313, y: 514 }); assert.equal(editor.getCurrentPageShapeIds().size, 1);
      const after = snapshot(); editor.undo(); assert.deepEqual(snapshot(), before); editor.redo(); assert.deepEqual(snapshot(), after);
    });
  });

  for (const [name, master, ctrl, enabled, hidden, expected] of [
    ['disabled guidelines', true, false, false, false, 303],
    ['master disabled', false, false, true, false, 303],
    ['Ctrl enabling the disabled master', false, true, true, false, 300],
    ['Ctrl disabling the enabled master', true, true, true, false, 303],
    ['hidden and locked guidelines', true, false, true, true, 300],
  ] as const) it(`respects ${name} during ordinary dragging`, async () => {
    await harness(async ({ editor, snaps, add, addGuide, ready, down, pointer, move, up, key }) => {
      const id = add(); addGuide('x', 300); snaps.writeCadSnapSettings(editor, { guidelines: enabled });
      editor.user.updateUserPreferences({ isSnapMode: master });
      if (hidden) {
        const page = editor.getCurrentPage(), state = page.meta.omsGuides;
        editor.updatePage({ id: page.id, meta: { ...page.meta, omsGuides: { ...state, visible: false, locked: true,
          guides: state.guides.map((guide: any) => ({ ...guide, visible: false, locked: true })) } } });
      }
      ready(id); await down({ x: 110, y: 110 }); await pointer('pointer_move', { x: 313, y: 370 });
      if (ctrl) await key('key_down', 'Control', { ctrlKey: true });
      await move({ x: 313, y: 370 }, { ctrlKey: ctrl }); await up({ x: 313, y: 370 }, { ctrlKey: ctrl }); near(editor.getShape(id).x, expected);
    });
  });

  it('respects Shift locked axes and screen-pixel tolerance at zoom', async () => {
    await harness(async ({ editor, snapping, add, addGuide, ready, down, move, up, tick }) => {
      const id = add(); addGuide('x', 103); addGuide('y', 300); ready(id);
      await down({ x: 110, y: 110 }, { shiftKey: true }); await move({ x: 112, y: 314 }, { shiftKey: true });
      near(editor.getShape(id).x, 100); near(editor.getShape(id).y, 300);
      assert.deepEqual(snapping.drawingPickGuideSnap(editor).get()?.guides.map((guide: any) => guide.axis), ['y']);
      editor.cancel(); await tick(200);
      editor.setCamera({ x: 0, y: 0, z: 2 }); addGuide('x', 300, 'guide:zoom'); ready(id);
      await down({ x: 110, y: 110 }); await move({ x: 316, y: 370 }); near(editor.getShape(id).x, 306);
      await move({ x: 313, y: 370 }); near(editor.getShape(id).x, 300); await up({ x: 313, y: 370 }); near(editor.getShape(id).x, 300);
    });
  });

  for (const kind of ['protected-form', 'locked-child', 'bound-shape', 'readonly'] as const) it(`does not add guide correction to ${kind}`, async () => {
    await harness(async ({ editor, snapping, add, addGuide, ready, down, move, up }) => {
      let id = 'shape:art';
      if (kind === 'protected-form') editor.createShape({ id, type: 'order-details', x: 100, y: 100 });
      else if (kind === 'locked-child') {
        id = 'shape:g'; editor.createShapes([{ id, type: 'group', x: 100, y: 100 },
          { id: 'shape:locked', type: 'geo', parentId: id, isLocked: true, props: { w: 80, h: 40 } },
          { id: 'shape:other', type: 'geo', parentId: id, x: 100, props: { w: 30, h: 40 } }]);
      } else {
        add();
        if (kind === 'bound-shape') {
          editor.createShape({ id: 'shape:arrow', type: 'arrow', x: 800, y: 600 });
          editor.createBinding({ id: 'binding:test', type: 'arrow', fromId: 'shape:arrow', toId: id,
            props: { terminal: 'start', normalizedAnchor: { x: .5, y: .5 }, isExact: false, isPrecise: true } });
        }
      }
      addGuide('x', 300); ready(id); if (kind === 'readonly') editor.updateInstanceState({ isReadonly: true });
      await down({ x: 110, y: 110 }); await move({ x: 313, y: 370 }); await up({ x: 313, y: 370 });
      assert.equal(snapping.drawingPickGuideSnap(editor).get(), null);
      near(editor.getShape(id).x, kind === 'readonly' ? 100 : 303);
    });
  });

  for (const change of ['guide-position', 'selected-geometry', 'ancestor-transform'] as const) it(`invalidates a drag after a stale ${change}`, async () => {
    await harness(async ({ editor, snapping, add, addGuide, ready, down, move, up }) => {
      const id = add();
      if (change === 'ancestor-transform') {
        add('shape:spare', 800, 600); editor.groupShapes([id, 'shape:spare'], { groupId: 'shape:parent' });
      }
      addGuide('x', 300); ready(id); const initial = editor.getShapePageTransform(id).point();
      await down({ x: initial.x + 10, y: initial.y + 10 });
      if (change === 'guide-position') {
        const page = editor.getCurrentPage(), state = page.meta.omsGuides;
        editor.updatePage({ id: page.id, meta: { ...page.meta, omsGuides: { ...state, guides: state.guides.map((guide: any) => ({ ...guide, position: 302 })) } } });
      } else if (change === 'selected-geometry') editor.updateShape({ id, type: 'geo', props: { w: 84 } });
      else editor.updateShape({ id: 'shape:parent', type: 'group', x: editor.getShape('shape:parent').x + 10 });
      await move({ x: initial.x + 213, y: initial.y + 270 }); await up({ x: initial.x + 213, y: initial.y + 270 });
      assert.equal(snapping.drawingPickGuideSnap(editor).get(), null);
      near(editor.getShapePageTransform(id).point().x, change === 'ancestor-transform' ? 313 : 303);
    });
  });

  for (const source of ['user', 'remote'] as const) for (const operation of ['create', 'delete'] as const) {
    it(`invalidates guideline correction after ${source} descendant ${operation} without blocking the edit`, async () => {
      await harness(async ({ editor, snapping, addGroup, addGuide, ready, down, move, up }) => {
        const id = addGroup(); addGuide('x', 300); ready(id);
        await down({ x: 110, y: 110 }); await move({ x: 313, y: 370 }); near(editor.getShape(id).x, 300);
        assert.equal(snapping.drawingPickGuideSnap(editor).get()?.guides[0].id, 'guide:x');
        const change = () => operation === 'create'
          ? editor.createShape({ id: 'shape:new-child', type: 'geo', parentId: id, x: -60, y: 0, props: { w: 30, h: 40 } })
          : editor.deleteShape('shape:child-2');
        if (source === 'remote') editor.store.mergeRemoteChanges(change); else change();
        assert.equal(snapping.drawingPickGuideSnap(editor).get(), null);
        await move({ x: 314, y: 371 }); await up({ x: 314, y: 371 }); near(editor.getShape(id).x, 304);
        if (operation === 'create') { assert.equal(editor.getShape('shape:new-child').parentId, id); near(editor.getShape('shape:new-child').x, -60); }
        else assert.equal(editor.getShape('shape:child-2'), undefined);
      });
    });
  }

  it('keeps guideline correction active when unrelated shapes are created and deleted', async () => {
    await harness(async ({ editor, snapping, add, addGroup, addGuide, ready, down, move, up }) => {
      const id = addGroup(); add('shape:unrelated', 2000, 2000); addGuide('x', 300); ready(id);
      await down({ x: 110, y: 110 }); await move({ x: 313, y: 370 }); near(editor.getShape(id).x, 300);
      editor.store.mergeRemoteChanges(() => { add('shape:new-unrelated', 2500, 2500); editor.deleteShape('shape:unrelated'); });
      assert.equal(snapping.drawingPickGuideSnap(editor).get()?.guides[0].id, 'guide:x');
      await move({ x: 314, y: 371 }); await up({ x: 314, y: 371 }); near(editor.getShape(id).x, 300);
      assert.ok(editor.getShape('shape:new-unrelated')); assert.equal(editor.getShape('shape:unrelated'), undefined);
    });
  });

  it('keeps a snapped Alt group rollback exact when native reset deletes its copied subtree', async () => {
    await harness(async ({ editor, addGroup, addGuide, ready, down, move, up, key, snapshot }) => {
      const id = addGroup(); addGuide('x', 300); ready(id); const before = snapshot();
      await down({ x: 110, y: 110 }); await move({ x: 313, y: 370 }); near(editor.getShape(id).x, 300);
      await key('key_down', 'Alt', { altKey: true }); const copy = editor.getOnlySelectedShape();
      assert.notEqual(copy.id, id); near(copy.x, 300); assert.equal(editor.getCurrentPageShapeIds().size, 8); near(editor.getShape(id).x, 100);
      await key('key_up', 'Alt'); assert.equal(editor.getOnlySelectedShape().id, id); assert.equal(editor.getCurrentPageShapeIds().size, 4);
      near(editor.getShape(id).x, 300); await up({ x: 313, y: 370 }); near(editor.getShape(id).x, 300);
      const after = snapshot(); editor.undo(); assert.deepEqual(snapshot(), before); editor.redo(); assert.deepEqual(snapshot(), after);
    });
  });

  it('invalidates an active Alt copy when its descendant is externally deleted', async () => {
    await harness(async ({ editor, snapping, addGroup, addGuide, ready, down, move, up }) => {
      const original = addGroup(); addGuide('x', 700); ready(original);
      await down({ x: 110, y: 110 }, { altKey: true }); await move({ x: 713, y: 370 }, { altKey: true });
      const copy = editor.getOnlySelectedShape(); assert.notEqual(copy.id, original); near(copy.x, 700);
      const child = editor.getSortedChildIdsForParent(copy.id)[2]; editor.deleteShape(child);
      assert.equal(snapping.drawingPickGuideSnap(editor).get(), null);
      await move({ x: 714, y: 371 }, { altKey: true }); await up({ x: 714, y: 371 }, { altKey: true });
      near(editor.getShape(copy.id).x, 704); near(editor.getShape(original).x, 100); assert.equal(editor.getShape(child), undefined);
      assert.equal(editor.getSortedChildIdsForParent(original).length, 3);
    });
  });
});

