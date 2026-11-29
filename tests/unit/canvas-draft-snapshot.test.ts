import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { CameraRecordType, InstancePageStateRecordType, TLINSTANCE_ID, createTLStore, defaultShapeUtils, getIndices, getSnapshot, PageRecordType, type TLShapeId } from '@tldraw/tldraw';
import { fixture } from '../helpers/cad-editor';
import { captureCanvasDocument, registerCanvasDraft } from '../../src/lib/components/canvas/canvas-document';
import { captureOrderCanvasSnapshot } from '../../src/lib/components/canvas/capture-order-canvas-snapshot';
import { CadPolylineTool } from '../../src/lib/components/canvas/CadPolylineTool';
import { CadBezierTool } from '../../src/lib/components/canvas/CadBezierTool';
import { CadBSplineTool, openDrawingBSpline } from '../../src/lib/components/canvas/CadBSplineTool';
import { readBSpline } from '../../src/lib/components/canvas/cad-bspline-controls';
import { cubicPoints } from '../../src/lib/components/canvas/cad-curves';
import { buildCadDxf } from '../../src/lib/components/canvas/cad-dxf';
import { DEFAULT_CAD_SETTINGS } from '../../src/lib/components/canvas/cad-settings';
import { CadCircleTool, CadDimensionTool } from '../../src/lib/components/canvas/CadTwoPointTool';
import { CadArcThreePointTool, CadCircleThreePointTool } from '../../src/lib/components/canvas/CadThreePointTool';
import { CadAngularDimensionTool } from '../../src/lib/components/canvas/CadAngularDimensionTool';
import { CadBezierShapeUtil } from '../../src/lib/components/canvas/shapes/CadBezierShape';
import { CadPathShapeUtil, CadEllipseShapeUtil, CadArcShapeUtil, CadDimensionShapeUtil } from '../../src/lib/components/canvas/shapes/CadShapes';

const shapeUtils = [...defaultShapeUtils, CadPathShapeUtil, CadBezierShapeUtil, CadEllipseShapeUtil, CadArcShapeUtil, CadDimensionShapeUtil];
function setup(Tool: any) {
  const f = fixture(), tool = new Tool(f.editor);
  f.editor.store = { getStoreSnapshot: () => {
    const native = createTLStore({ shapeUtils }), indices = getIndices(f.shapes.size);
    native.put([PageRecordType.create({ ...f.editor.getCurrentPage(), name: 'Draft save', index: getIndices(1)[0] }),
      ...[...f.shapes.values()].map((shape, i) => native.schema.types.shape.create({ ...shape, index: indices[i] }))]);
    return native.getStoreSnapshot();
  } };
  f.state.tool = Tool.id; tool.onEnter();
  const move = (x: number, y: number) => { f.editor.inputs.currentPagePoint = { x, y }; tool.onPointerMove?.(); };
  const click = (x: number, y: number) => { f.editor.inputs.currentPagePoint = { x, y }; tool.onPointerDown({ button: 0 }); tool.onPointerUp?.(); };
  const saved = () => {
    const snapshot = JSON.parse(JSON.stringify(captureCanvasDocument(f.editor))), native = createTLStore({ shapeUtils });
    native.loadStoreSnapshot(snapshot.document);
    return Object.values(snapshot.document.store).filter((record: any) => record.typeName === 'shape') as any[];
  };
  return { ...f, tool, click, move, saved };
}

describe('CAD drafts at the persistence boundary', () => {
  it('persists only confirmed original B-spline controls in mid-gesture JSON and the finished drawing', () => {
    const f = setup(CadBSplineTool), confirmed = [[0,0],[16,72],[35,-24],[88,30],[100,0]];
    for (const [x,y] of confirmed) f.click(x,y);
    f.move(101,-51);
    const mid = f.saved()[0];
    assert.deepEqual(mid.meta.omsBSpline.controls, confirmed);
    assert.deepEqual(readBSpline(mid), confirmed.map(([x,y]) => ({x,y})));
    f.tool.onKeyDown({ key:'Enter' });
    assert.deepEqual(readBSpline(f.saved()[0]), readBSpline(mid));
  });
  it('authors exact clamped B-splines and reduces two or three controls to a line or quadratic', () => {
    const controls = [{x:0,y:0},{x:6,y:12},{x:12,y:12},{x:18,y:0},{x:24,y:6}];
    const nodes = openDrawingBSpline(controls)!.nodes;
    assert.equal(nodes.length, 3); assert.equal(nodes[1].mode, 'smooth');
    const round = (points: {x:number;y:number}[]) => points.map(({ x,y }) => [Math.round(x*1e8)/1e8,Math.round(y*1e8)/1e8]);
    assert.deepEqual(round(cubicPoints(nodes[0], nodes[1])), [[0,0],[6,12],[9,12],[12,9]]);
    assert.deepEqual(round(cubicPoints(nodes[1], nodes[2])), [[12,9],[15,6],[18,0],[24,6]]);
    assert.equal(openDrawingBSpline(controls.slice(0, 2))!.nodes[0].outX, 0);
    const quad = openDrawingBSpline(controls.slice(0, 3))!.nodes;
    assert.deepEqual(round(cubicPoints(quad[0], quad[1])), [[0,0],[4,8],[8,12],[12,12]]);
    assert.equal(openDrawingBSpline([{ x:NaN,y:1 }, controls[0]]), null);
  });
  it('drops hover-only controls from autosave, supports backing up, and exports committed cubic spans', () => {
    const f = setup(CadBSplineTool);
    f.click(0, 0); f.move(10, 80); assert.deepEqual(f.saved(), []);
    f.click(10, 70); f.click(45, 65); f.click(70, 20); f.click(90, -10);
    const end = (shape: any) => shape.props.contours[0].nodes.at(-1).x;
    f.move(200, 70); f.move(160, -40);
    assert.equal(end([...f.shapes.values()][0]), 160); assert.equal(end(f.saved()[0]), 90);
    f.tool.onKeyDown({ key: 'Backspace' }); assert.equal(end(f.saved()[0]), 70);
    f.click(100, 20); f.move(240, 0); f.tool.onDoubleClick();
    assert.equal(end(f.only()), 100);
    const dxf = buildCadDxf(f.editor, 'selected', DEFAULT_CAD_SETTINGS);
    assert.equal(dxf.entities, 1); assert.match(dxf.text, /\bSPLINE\b/);
    for (const change of ['escape', 'readOnly']) {
      const abandoned = setup(CadBSplineTool); abandoned.click(0, 0); abandoned.click(30, 50);
      if (change === 'readOnly') { abandoned.state.isReadonly = true; abandoned.tool.onPointerMove(); }
      else abandoned.tool.onKeyDown({ key: 'Escape' });
      assert.equal(abandoned.shapes.size, 0);
    }
  });
  it('saves only committed polyline vertices without completing or changing the live preview', () => {
    const f = setup(CadPolylineTool); f.click(10, 20); f.click(110, 20); f.move(140, 80);
    const before = JSON.stringify([...f.shapes.values()]), marks = f.marks.length;
    assert.equal([...f.shapes.values()][0].props.points.length, 3);
    const [saved] = f.saved(); assert.deepEqual(saved.props.points, [{ x: 0, y: 0 }, { x: 100, y: 0 }]);
    assert.equal(JSON.stringify([...f.shapes.values()]), before); assert.equal(f.marks.length, marks);
    assert.equal(f.state.tool, 'cad-polyline');
    f.click(110, 120); f.tool.onComplete();
    assert.equal(f.saved()[0].props.points.length, 3);
  });
  for (const Tool of [CadPolylineTool, CadBezierTool]) it(`omits the one-point ${Tool.id} placeholder and retains a completed curve`, () => {
    const f = setup(Tool); f.click(10, 20); assert.equal(f.shapes.size, 1); assert.equal(f.saved().length, 0);
    f.click(110, 20); assert.equal(f.saved().length, 1); f.tool.onComplete(); assert.equal(f.saved().length, 1);
  });
  it('preserves Bezier handles in a reloadable checkpoint and remains independent of later edits', () => {
    const f = setup(CadBezierTool); f.click(10, 20);
    f.editor.inputs.currentPagePoint = { x: 110, y: 20 }; f.tool.onPointerDown({ button: 0 }); f.move(130, 50); f.tool.onPointerUp();
    const saved = f.saved()[0]; assert.equal(saved.props.contours[0].nodes[1].outY, 30);
    f.click(210, 20); assert.equal(saved.props.contours[0].nodes.length, 2); assert.equal(f.saved()[0].props.contours[0].nodes.length, 3);
  });
  for (const Tool of [CadCircleTool, CadDimensionTool, CadArcThreePointTool, CadCircleThreePointTool, CadAngularDimensionTool]) it(`omits unconfirmed ${Tool.id} previews, then retains the confirmed shape`, () => {
    const f = setup(Tool); f.click(10, 20);
    if (Tool === CadArcThreePointTool || Tool === CadCircleThreePointTool || Tool === CadAngularDimensionTool) f.click(110, 20);
    f.move(110, 120); assert.equal(f.shapes.size, 1); assert.equal(f.saved().length, 0);
    f.click(110, 120); assert.equal(f.saved().length, 1);
  });
  it('keeps drafts isolated per editor and drops a canceled preview without touching other artwork', () => {
    const a = setup(CadPolylineTool), b = setup(CadPolylineTool);
    a.click(0, 0); a.click(100, 0); b.click(0, 0);
    assert.equal(a.saved().length, 1); assert.equal(b.saved().length, 0);
    a.tool.onCancel(); assert.equal(a.saved().length, 0); b.click(100, 100); assert.equal(b.saved().length, 1);
  });
  it('does not let a stale tool cleanup erase the next tool reader', () => {
    const f = setup(CadPolylineTool); f.click(0, 0); const id = [...f.shapes.keys()][0] as any;
    const old = registerCanvasDraft(f.editor, () => null);
    const next = registerCanvasDraft(f.editor, () => ({ id, props: null })); old();
    assert.equal(f.saved().length, 0); next(); assert.equal(f.saved().length, 1);
  });
  it('cancels a Bezier draft when editing becomes readonly before Backspace', () => {
    const f = setup(CadBezierTool); f.click(10, 20); f.click(110, 20); f.click(210, 20);
    f.state.isReadonly = true; f.tool.onKeyDown({ key: 'Backspace' });
    assert.equal(f.state.tool, 'select'); assert.equal(f.shapes.size, 0); assert.equal(f.saved().length, 0);
  });

  function orderStore(f: ReturnType<typeof setup>) {
    const store = createTLStore({ shapeUtils }), pageId = f.editor.getCurrentPageId();
    store.loadStoreSnapshot(f.editor.store.getStoreSnapshot());
    store.put([store.schema.types.instance.create({ id: TLINSTANCE_ID, currentPageId: pageId, exportBackground: true, isGridMode: true }),
      CameraRecordType.create({ id: CameraRecordType.createId(pageId), x: 17, y: -23, z: 2 }),
      InstancePageStateRecordType.create({ id: InstancePageStateRecordType.createId(pageId), pageId, selectedShapeIds: [...f.shapes.keys()] as any })]);
    f.editor.store = store;
    return store;
  }

  it('Order Save captures current committed vertices while preserving the native camera/session and the live gesture', () => {
    const f = setup(CadPolylineTool); f.click(10, 20); f.click(110, 20); f.move(140, 80);
    const store = orderStore(f), raw = getSnapshot(store), marks = f.marks.length;
    const shapeId = [...f.shapes.keys()][0] as TLShapeId, rawShape = raw.document.store[shapeId] as any;
    assert.equal(rawShape.props.points.length, 3, 'the previous raw Order save retained the pointer-only endpoint');
    const before = JSON.stringify(store.getStoreSnapshot()), snapshot = captureOrderCanvasSnapshot(f.editor);
    const savedShape = snapshot.document.store[shapeId] as any;
    assert.deepEqual(savedShape.props.points, [{ x: 0, y: 0 }, { x: 100, y: 0 }]);
    assert.deepEqual(snapshot.session, raw.session);
    assert.deepEqual(snapshot.session.pageStates[0].camera, { x: 17, y: -23, z: 2 });
    assert.equal(snapshot.session.isGridMode, true); assert.equal(snapshot.session.exportBackground, true);
    const restored = createTLStore({ shapeUtils }); restored.loadStoreSnapshot(JSON.parse(JSON.stringify(snapshot.document)));
    assert.deepEqual((restored.get(shapeId) as any).props.points, savedShape.props.points);
    assert.equal(JSON.stringify(store.getStoreSnapshot()), before); assert.equal(f.marks.length, marks); assert.equal(f.state.tool, 'cad-polyline');
  });

  for (const Tool of [CadPolylineTool, CadBezierTool, CadCircleTool, CadDimensionTool, CadArcThreePointTool, CadCircleThreePointTool, CadAngularDimensionTool]) {
    it(`Order Save omits an unconfirmed ${Tool.id} shape instead of persisting a canceled preview`, () => {
      const f = setup(Tool); f.click(10, 20);
      if (Tool === CadArcThreePointTool || Tool === CadCircleThreePointTool || Tool === CadAngularDimensionTool) f.click(110, 20);
      if (Tool !== CadPolylineTool && Tool !== CadBezierTool) f.move(110, 120);
      const store = orderStore(f), raw = getSnapshot(store), shapeId = [...f.shapes.keys()][0] as TLShapeId, marks = f.marks.length;
      assert.ok(raw.document.store[shapeId], 'the previous raw save included an unconfirmed preview');
      const snapshot = captureOrderCanvasSnapshot(f.editor);
      assert.equal(snapshot.document.store[shapeId], undefined);
      assert.deepEqual(snapshot.session, raw.session);
      const restored = createTLStore({ shapeUtils }); restored.loadStoreSnapshot(JSON.parse(JSON.stringify(snapshot.document)));
      assert.equal(restored.get(shapeId), undefined); assert.ok(store.get(shapeId), 'the live draft is neither deleted nor completed by Save');
      assert.equal(f.marks.length, marks); assert.equal(f.state.tool, Tool.id);
    });
  }
});
