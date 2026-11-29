import { fixture } from '../helpers/cad-editor';
import { CadBezierShapeUtil } from '../../src/lib/components/canvas/shapes/CadBezierShape';
import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { Box, Polygon2d, Vec, Mat, Editor, createTLStore, defaultShapeUtils, PageRecordType, getIndices } from '@tldraw/tldraw';
import { DEFAULT_CAD_SETTINGS as defaults, cadNudgeDistance, canvasNudgeDistance, convertCadUnit, validateCadSettings, readCadSettings, writeCadSettings, canvasLengthToUnit, unitLengthToCanvas, cadPointToCanvas, canvasPointToCad } from '../../src/lib/components/canvas/cad-settings';
import { buildCadDxf, serializeCadDxf, CadDxfError } from '../../src/lib/components/canvas/cad-dxf';
import { createCadGeometry, getCadSelection, transformCadSelection, getCadPathPoints, updateCadPathPoints, calibrateCadSelection, setCadOriginToSelection, nudgeCadSelection, createCadDimension, detachCadDimension, relinkCadDimension, convertSelectionToCadPath, getCadArc, updateCadArc } from '../../src/lib/components/canvas/cad-geometry';
import { CadPathShapeUtil, CadEllipseShapeUtil, CadArcShapeUtil, CadDimensionShapeUtil } from '../../src/lib/components/canvas/shapes/CadShapes';
import { getDimensionEndpoints } from '../../src/lib/components/canvas/cad-dimension-links';
import { getCadSelectionPageBounds } from '../../src/lib/components/canvas/cad-bounds';
import { snapCadPoint } from '../../src/lib/components/canvas/cad-snap';
import { installCadTransforms } from '../../src/lib/components/canvas/cad-transforms';
import { CadPolylineTool } from '../../src/lib/components/canvas/CadPolylineTool';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);

function pairs(text: string) { const lines = text.trim().split(/\r?\n/); const groups = []; for (let i = 0; i < lines.length; i += 2) groups.push([Number(lines[i]), lines[i + 1]] as const); return groups; }
function dxfEntities(text: string) {
  const groups = pairs(text); let active = false; const entities: Array<Array<readonly [number, string]>> = [];
  for (const p of groups) { if (p[0] === 2 && p[1] === 'ENTITIES') { active = true; continue; } if (!active) continue; if (p[0] === 0 && p[1] === 'ENDSEC') break; if (p[0] === 0) entities.push([]); entities.at(-1)?.push(p); }
  return entities;
}
const value = (entity: ReadonlyArray<readonly [number, string]>, code: number) => Number(entity.find(p => p[0] === code)?.[1]);

describe('CAD physical coordinates and saved settings', () => {
  it('round-trips all CAD shape schemas and document units through the native serialized store', () => {
    const shapeUtils = [...defaultShapeUtils, CadPathShapeUtil, CadEllipseShapeUtil, CadArcShapeUtil, CadDimensionShapeUtil, CadBezierShapeUtil];
    const store = createTLStore({ shapeUtils });
    const page = PageRecordType.create({ id: PageRecordType.createId('cad'), name: 'CAD', index: getIndices(1)[0], meta: { omsCad: { ...defaults, scale: 10 } } });
    const f = fixture(), indices = getIndices(5);
    const records = Object.entries(f.utils).map(([type, util], i) => store.schema.types.shape.create({ id: `shape:cad${i}` as any, type, parentId: page.id, index: indices[i], props: util.getDefaultProps() }));
    store.put([page, ...records]);
    const snapshot = JSON.parse(JSON.stringify(store.getStoreSnapshot('document')));
    const restored = createTLStore({ shapeUtils }); restored.loadStoreSnapshot(snapshot);
    assert.deepEqual(restored.get(page.id), page);
    records.forEach(record => assert.deepEqual(restored.get(record.id), record));
  });
  it('serializes a dimension reference alongside existing manual annotations', () => {
    const shapeUtils = [...defaultShapeUtils, CadDimensionShapeUtil];
    const source = PageRecordType.create({ id: PageRecordType.createId('linked'), name: 'Linked', index: getIndices(1)[0] });
    const store = createTLStore({ shapeUtils });
    const props = fixture().utils['cad-dimension'].getDefaultProps();
    const record = store.schema.types.shape.create({ id: 'shape:linked-dimension' as any, type: 'cad-dimension',
      parentId: source.id, index: getIndices(1)[0],
      props: { ...props, link: { kind: 'horizontal', sourceIds: ['shape:panel'] } } });
    store.put([source, record]);
    const restored = createTLStore({ shapeUtils });
    restored.loadStoreSnapshot(JSON.parse(JSON.stringify(store.getStoreSnapshot('document'))));
    assert.deepEqual(restored.get(record.id), record);
  });
  it('updates linked extents through group transforms and restores a broken reference on undo', () => {
    const { editor, shapes, only, marks } = fixture();
    editor.createShape({ id: 'shape:carrier', type: 'group', x: 50, y: 20 });
    editor.createShape({ id: 'shape:panel', type: 'cad-path', parentId: 'shape:carrier',
      props: { closed: true, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 30 }, { x: 0, y: 30 }] } });
    editor.setSelectedShapes(['shape:carrier']);
    assert.equal(createCadDimension(editor, defaults, 'horizontal'), true);
    const dimension = only();
    const endpoints = () => getDimensionEndpoints(editor, shapes.get(dimension.id));
    near(endpoints().end.x - endpoints().start.x, 100);
    editor.updateShape({ id: 'shape:carrier', type: 'group', x: 300, rotation: Math.PI / 2 });
    near(endpoints().end.x - endpoints().start.x, 30);
    near(endpoints().start.x, 220);
    assert.deepEqual(shapes.get(dimension.id).props, dimension.props);
    const mark = marks.length;
    editor.mark('delete-source');
    editor.deleteShapes(['shape:panel']);
    assert.equal(endpoints().status, 'broken');
    assert.equal(detachCadDimension(editor), false);
    editor.bailToMark(marks[mark].id);
    assert.equal(endpoints().status, 'linked');
    editor.updateShape({ id: 'shape:carrier', type: 'group', parentId: 'page:other' });
    assert.equal(endpoints().status, 'broken');
  });
  it('flags changed path topology and allows reattachment and detachment in place', () => {
    const { editor, only } = fixture();
    const points = [{ x: 0, y: 0 }, { x: 60, y: 30 }, { x: 100, y: 0 }];
    editor.createShape({ id: 'shape:edge', type: 'cad-path', props: { points, closed: false } });
    editor.setSelectedShapes(['shape:edge']);
    assert.equal(createCadDimension(editor, defaults, 'aligned'), true);
    const dimension = only();
    editor.updateShape({ id: 'shape:edge', type: 'cad-path', props: { points: [...points, { x: 160, y: 0 }] } });
    assert.equal(getDimensionEndpoints(editor, dimension).status, 'broken');
    editor.setSelectedShapes([dimension.id, 'shape:edge']);
    assert.equal(relinkCadDimension(editor, 'aligned'), true);
    assert.deepEqual(only().props.link.path, { vertices: 4, closed: false });
    editor.updateShape({ id: 'shape:edge', type: 'cad-path', x: 90 });
    assert.equal(detachCadDimension(editor), true);
    near(only().x, 90);
    near(only().props.endX, 160);
    editor.deleteShapes(['shape:edge']);
    assert.equal(getDimensionEndpoints(editor, only()).status, 'free');
  });
  it('measures an arc through the visible sweep even when its parent is rotated', () => {
    const { editor, only } = fixture();
    editor.createShape({ id: 'shape:arc-holder', type: 'group', x: 300, y: 130, rotation: Math.PI / 2 });
    editor.createShape({ id: 'shape:bend', type: 'cad-arc', parentId: 'shape:arc-holder', x: 20, y: 10,
      props: { radius: 64, startAngle: 350, endAngle: 370 } });
    editor.setSelectedShapes(['shape:bend']);
    assert.equal(createCadDimension(editor, defaults, 'radius'), true);
    const dimension = only();
    const current = () => getDimensionEndpoints(editor, dimension);
    assert.equal(current().radialKind, 'radius');
    near(current().end.x - current().start.x, 0);
    near(current().end.y - current().start.y, 64);
    editor.updateShape({ id: 'shape:bend', type: 'cad-arc', props: { radius: 100, startAngle: 80, endAngle: 100 } });
    near(current().end.x - current().start.x, 100);
    near(current().end.y - current().start.y, 0);
    editor.setSelectedShapes([dimension.id, 'shape:bend']);
    assert.equal(relinkCadDimension(editor, 'diameter'), true);
    const diameter = getDimensionEndpoints(editor, only());
    assert.equal(diameter.radialKind, 'diameter');
    near(diameter.end.x - diameter.start.x, 200);
    assert.equal(detachCadDimension(editor), true);
    editor.updateShape({ id: 'shape:bend', type: 'cad-arc', props: { radius: 120 } });
    const detached = getDimensionEndpoints(editor, only());
    assert.equal(detached.status, 'free');
    assert.equal(detached.radialKind, 'diameter');
    near(detached.end.x, 200);
  });
  it('breaks and restores radial references when a circle becomes an ellipse', () => {
    const { editor, only } = fixture();
    editor.createShape({ id: 'shape:round-part', type: 'cad-ellipse', props: { w: 100, h: 100 } });
    editor.setSelectedShapes(['shape:round-part']);
    assert.equal(createCadDimension(editor, defaults, 'diameter'), true);
    const dimension = only();
    const current = () => getDimensionEndpoints(editor, dimension);
    near(current().end.x - current().start.x, 100);
    editor.updateShape({ id: 'shape:round-part', type: 'cad-ellipse', props: { w: 140 } });
    assert.equal(current().status, 'broken');
    editor.setSelectedShapes(['shape:round-part']);
    assert.equal(createCadDimension(editor, defaults, 'radius'), false);
    editor.updateShape({ id: 'shape:round-part', type: 'cad-ellipse', props: { h: 140 } });
    near(current().end.x - current().start.x, 140);
    assert.equal(current().status, 'linked');
    editor.setSelectedShapes(['shape:round-part']);
    assert.equal(createCadDimension(editor, defaults, 'radius', false), true);
    const manual = getDimensionEndpoints(editor, only());
    assert.equal(manual.status, 'free');
    assert.equal(manual.radialKind, 'radius');
    near(manual.end.x, 70);
  });
  it('measures a reflex arc and freezes its sweep on detachment', () => {
    const { editor, only } = fixture();
    editor.createShape({ id: 'shape:reflex', type: 'cad-arc', rotation: Math.PI / 3,
      props: { radius: 80, startAngle: 45, endAngle: 315 } });
    editor.setSelectedShapes(['shape:reflex']);
    assert.equal(createCadDimension(editor, defaults, 'angular'), true);
    const dimension = only();
    near(getDimensionEndpoints(editor, dimension).angleSweep!, -3 * Math.PI / 2);
    editor.updateShape({ id: 'shape:reflex', type: 'cad-arc', props: { endAngle: 225 } });
    near(getDimensionEndpoints(editor, dimension).angleSweep!, -Math.PI);
    assert.equal(detachCadDimension(editor), true);
    editor.deleteShapes(['shape:reflex']);
    assert.equal(getDimensionEndpoints(editor, only()).status, 'free');
    near(getDimensionEndpoints(editor, only()).angleSweep!, -Math.PI);
  });
  it('tracks the shared endpoint of two edges and an open CAD corner', () => {
    const { editor, only } = fixture();
    const edge = (id: string, points: Array<{x: number; y: number}>) =>
      editor.createShape({ id, type: 'cad-path', props: { points, closed: false } });
    const vertex = { x: 0, y: 0 };
    edge('shape:leg-a', [vertex, { x: 100, y: 0 }]);
    edge('shape:leg-b', [vertex, { x: 0, y: 80 }]);
    editor.setSelectedShapes(['shape:leg-a', 'shape:leg-b']);
    assert.equal(createCadDimension(editor, defaults, 'angular'), true);
    const dimension = only();
    near(getDimensionEndpoints(editor, dimension).angleSweep!, Math.PI / 2);
    editor.updateShape({ id: 'shape:leg-b', type: 'cad-path', x: 1 });
    assert.equal(getDimensionEndpoints(editor, dimension).status, 'broken');
    edge('shape:corner', [{ x: 80, y: 0 }, vertex, { x: 40, y: 40 }]);
    editor.setSelectedShapes([dimension.id, 'shape:corner']);
    assert.equal(relinkCadDimension(editor, 'angular'), true);
    near(getDimensionEndpoints(editor, only()).angleSweep!, Math.PI / 4);
    editor.updateShape({ id: 'shape:corner', type: 'cad-path', props: { closed: true } });
    assert.equal(getDimensionEndpoints(editor, only()).status, 'broken');
  });
  it('preserves physical size across units and converts Y-up independently of view zoom', () => {
    for (const unit of ['mm', 'cm', 'm', 'in'] as const) for (const scale of [0.1, 1, 10, 100]) {
      const settings = { ...defaults, unit, scale, originX: 13, originY: 27 };
      near(unitLengthToCanvas(canvasLengthToUnit(378, settings), settings), 378);
      const p = canvasPointToCad(cadPointToCanvas({ x: -24, y: 75 }, settings), settings); near(p.x, -24); near(p.y, 75);
    }
    near(canvasLengthToUnit(96, defaults), 25.4); near(canvasLengthToUnit(96, { ...defaults, unit: 'in' }), 1);
  });
  it('leaves legacy drawings uncalibrated until explicitly configured, persists metadata and guards invalid/readonly writes', () => {
    const f = fixture(); assert.equal(readCadSettings(f.editor), null);
    assert.equal(writeCadSettings(f.editor, defaults), true); assert.equal(f.editor.getCurrentPage().meta.retained, 'metadata');
    assert.deepEqual(readCadSettings(f.editor), defaults); assert.equal(f.marks.length, 2);
    f.editor.bailToMark(f.marks[0].id); assert.equal(readCadSettings(f.editor), null);
    for (const patch of [{ scale: 0 }, { scale: Infinity }, { unit: 'px' }, { precision: 1.5 }, { nudge: 0 }, { originX: NaN }]) assert.equal(validateCadSettings({ ...defaults, ...patch }), null);
    f.state.isReadonly = true; assert.equal(writeCadSettings(f.editor, defaults), false);
  });
  it('preserves legacy keyboard steps and the physical distance of custom nudges across units', () => {
    const { superNudge, microNudge, ...legacy } = defaults;
    const keys = { shiftKey: false, ctrlKey: false, metaKey: false };
    assert.deepEqual(validateCadSettings(legacy), defaults);
    near(cadNudgeDistance(defaults, { ...keys, ctrlKey: true }), defaults.nudge / microNudge);
    near(cadNudgeDistance(defaults, { ...keys, shiftKey: true }), defaults.nudge * superNudge);
    const f = fixture(), settings = { ...defaults, nudge: 2.54, superNudge: 4, microNudge: 5 };
    assert.ok(writeCadSettings(f.editor, settings));
    assert.deepEqual(readCadSettings(f.editor), settings);
    for (const modifier of [{}, { shiftKey: true }, { ctrlKey: true }, { metaKey: true }]) {
      const input = { ...keys, ...modifier };
      const units = { ...settings, unit: 'in' as const, nudge: convertCadUnit(settings.nudge, 'mm', 'in') };
      near(canvasNudgeDistance(units, input), canvasNudgeDistance(settings, input));
    }
    near(cadNudgeDistance(settings, { ...keys, shiftKey: true, ctrlKey: true }), 10.16);
    near(cadNudgeDistance(settings, { ...keys, metaKey: true }), .508);
    near(canvasNudgeDistance(null, { ...keys, shiftKey: true }), 10);
    assert.ok(validateCadSettings({ ...settings, nudge: convertCadUnit(10000, 'm', 'mm') }));
    for (const factor of [0, .5, -1, NaN, null, '10', Infinity, 1001]) {
      assert.equal(validateCadSettings({ ...settings, microNudge: factor }), null);
      assert.equal(validateCadSettings({ ...settings, superNudge: factor }), null);
    }
  });
  it('calibrates a known span and changes origin without moving the drawing', () => {
    const f = fixture(); createCadGeometry(f.editor, { kind: 'rectangle', x: 10, y: 20, width: 100, height: 50 }, defaults);
    const before = structuredClone(f.only());
    assert.equal(calibrateCadSelection(f.editor, 200, 'width', defaults), true); near(readCadSettings(f.editor)!.scale, 2);
    assert.deepEqual(f.only(), before);
    assert.equal(setCadOriginToSelection(f.editor, defaults), true);
    const position = getCadSelection(f.editor, readCadSettings(f.editor)!, 'bottom-left')!; near(position.x, 0); near(position.y, 0);
    f.editor.updateShape({ id: f.only().id, rotation: Math.PI / 4 });
    assert.equal(calibrateCadSelection(f.editor, 100, 'width', defaults), true); near(readCadSettings(f.editor)!.scale, 1);
  });
});

describe('Precise CAD geometry and editing', () => {
  it('measures subpixel ellipses and rotated arcs analytically, including native selection vertices', () => {
    const f = fixture();
    f.editor.createShape({ id: 'shape:tiny', type: 'cad-ellipse', props: { w: 0.2, h: 0.4 } });
    f.editor.setSelectedShapes(['shape:tiny']);
    near(f.editor.getSelectionPageBounds().w, 0.2); near(getCadSelectionPageBounds(f.editor)!.h, 0.4);
    assert.equal(createCadDimension(f.editor, defaults, 'horizontal'), true); near(f.only().props.endX, 0.2);
    f.editor.createShape({ id: 'shape:arc', type: 'cad-arc', rotation: 37 * Math.PI / 180, props: { radius: 100, startAngle: 0, endAngle: 180 } });
    f.editor.setSelectedShapes(['shape:arc']);
    assert.ok(f.editor.getSelectionPageBounds().minY <= -100); near(getCadSelectionPageBounds(f.editor)!.minY, -100);
    assert.equal(setCadOriginToSelection(f.editor, defaults), true);
    near(readCadSettings(f.editor)!.originY, 100 * Math.sin(37 * Math.PI / 180));
    assert.equal(createCadDimension(f.editor, defaults, 'vertical'), true);
    near(-f.only().props.endY, 100 + 100 * Math.sin(37 * Math.PI / 180));
  });
  it('uses native mirrored/resized geometry for arcs and dimensions, including rotated shapes', () => {
    for (const type of ['cad-path', 'cad-arc', 'cad-dimension']) for (const rotation of [0, 37 * Math.PI / 180]) for (const parentRotation of [0, Math.PI / 3]) {
      const f = fixture();
      f.editor.createShape({ id: 'shape:parent', type: 'group', x: 50, y: 20, rotation: parentRotation });
      f.editor.createShape({ id: 'shape:subject', type, parentId: 'shape:parent', x: 100, y: 80, rotation, props: type === 'cad-arc' ? { radius: 100, startAngle: 15, endAngle: 140 } : type === 'cad-path' ? { points: [{ x: 0, y: 0 }, { x: 80, y: 30 }, { x: 50, y: -20 }], closed: true } : { endX: 80, endY: -30, offset: 24 } });
      f.editor.setSelectedShapes(['shape:subject']);
      const before = structuredClone(f.only()), oldBounds = f.editor.getShapePageBounds(before);
      const endpoints = (shape: any) => {
        const points = type === 'cad-arc' ? [shape.props.startAngle, shape.props.endAngle].map(a => ({ x: shape.props.radius * Math.cos(a * Math.PI / 180), y: -shape.props.radius * Math.sin(a * Math.PI / 180) })) : type === 'cad-path' ? shape.props.points : [{ x: 0, y: 0 }, { x: shape.props.endX, y: shape.props.endY }];
        return points.map(p => f.editor.getShapePageTransform(shape).applyToPoint(p));
      };
      const originalPoints = endpoints(before);
      f.editor.flipShapes(['shape:subject'], 'horizontal');
      const mirrored = endpoints(f.only()); if (type === 'cad-arc') mirrored.reverse();
      originalPoints.forEach((p, i) => { near(mirrored[i].x, 2 * oldBounds.center.x - p.x); near(mirrored[i].y, p.y); });
      const beforeResize = endpoints(f.only());
      f.editor.resizeShape(f.only(), { x: 2, y: 2 }, { scaleOrigin: { x: 0, y: 0 }, scaleAxisRotation: 0 });
      const afterResize = endpoints(f.only());
      beforeResize.forEach((p, i) => { near(afterResize[i].x, p.x * 2); near(afterResize[i].y, p.y * 2); });
      if (type === 'cad-arc') near(f.only().props.radius, 200);
      else if (type === 'cad-dimension') near(Math.hypot(f.only().props.endX, f.only().props.endY), 2 * Math.hypot(80, 30));
      else near(Math.hypot(f.only().props.points[1].x, f.only().props.points[1].y), 2 * Math.hypot(80, 30));
    }
  });
  it('creates exact geometry below native one-pixel limits and sizes it without losing the anchor', () => {
    const f = fixture(), settings = { ...defaults, scale: 10 };
    assert.equal(createCadGeometry(f.editor, { kind: 'rectangle', x: 10, y: 20, width: 0.1, height: 0.2 }, settings), true);
    let size = getCadSelection(f.editor, settings, 'bottom-left')!; near(size.w, 0.1); near(size.h, 0.2); near(size.x, 10); near(size.y, 20);
    assert.equal(transformCadSelection(f.editor, 'w', 0.2, settings, 'bottom-left', true), true);
    size = getCadSelection(f.editor, settings, 'bottom-left')!; near(size.w, 0.2); near(size.h, 0.4); near(size.x, 10); near(size.y, 20);
    assert.equal(transformCadSelection(f.editor, 'rotation', 37, settings, 'bottom-left', false), true);
    size = getCadSelection(f.editor, settings, 'bottom-left')!; near(size.rotation, 37); near(size.x, 10); near(size.y, 20);
  });
  it('edits world coordinates through rotated parents and preserves the selected reference point', () => {
    const f = fixture(); f.editor.createShape({ id: 'shape:group', type: 'group', x: 200, y: -150, rotation: Math.PI / 3, props: {} });
    createCadGeometry(f.editor, { kind: 'rectangle', x: 0, y: 0, width: 100, height: 50 }, defaults);
    f.editor.updateShape({ id: f.only().id, parentId: 'shape:group', rotation: Math.PI / 5 });
    assert.equal(transformCadSelection(f.editor, 'x', 300, defaults, 'center', false), true);
    assert.equal(transformCadSelection(f.editor, 'y', -125, defaults, 'center', false), true);
    const p = getCadSelection(f.editor, defaults, 'center')!; near(p.x, 300); near(p.y, -125);
    assert.equal(nudgeCadSelection(f.editor, 1, 2, defaults), true);
    const nudged = getCadSelection(f.editor, defaults, 'center')!; near(nudged.x, 301); near(nudged.y, -123);
  });
  it('rejects invalid sizes, too many/degenerate nodes, protected forms, locks and read-only edits', () => {
    const f = fixture(); assert.equal(createCadGeometry(f.editor, { kind: 'arc', x: 0, y: 0, radius: 50, startAngle: 0, endAngle: 360 }, defaults), false);
    assert.equal(createCadGeometry(f.editor, { kind: 'polyline', points: Array(257).fill({ x: 0, y: 0 }), closed: false }, defaults), false);
    createCadGeometry(f.editor, { kind: 'line', x: 0, y: 0, length: 100, angle: 30 }, defaults);
    const id = f.only().id; f.editor.updateShape({ id, isLocked: true });
    assert.equal(updateCadPathPoints(f.editor, [{ x: 0, y: 0 }, { x: 10, y: 10 }], false, defaults), false);
    assert.equal(transformCadSelection(f.editor, 'x', 10, defaults, 'center', false), false);
    f.editor.updateShape({ id, isLocked: false, type: 'order-details' }); assert.equal(nudgeCadSelection(f.editor, 1, 0, defaults), false);
    f.state.isReadonly = true; assert.equal(createCadGeometry(f.editor, { kind: 'ellipse', x: 0, y: 0, width: 1, height: 1 }, defaults), false);
  });
  it('edits contour nodes without smoothing, and converts a native line atomically without overlapping originals', () => {
    const f = fixture(); f.editor.createShape({ id: 'shape:line', type: 'line', x: 12, y: 8, props: { color: 'black', spline: 'line', points: { a: { x: 0, y: 0, index: 'a1' }, b: { x: 100, y: 50, index: 'a2' } } } }); f.editor.setSelectedShapes(['shape:line']);
    f.state.bindings = [{}]; assert.equal(convertSelectionToCadPath(f.editor), false); f.state.bindings = [];
    assert.equal(convertSelectionToCadPath(f.editor), true); assert.equal(f.shapes.size, 1); assert.equal(f.shapes.has('shape:line'), false);
    const points = [{ x: 5, y: 10 }, { x: 105, y: 10 }, { x: 105, y: 60 }];
    assert.equal(updateCadPathPoints(f.editor, points, true, defaults), true);
    const result = getCadPathPoints(f.editor, defaults)!; assert.equal(result.closed, true); result.points.forEach((p, i) => { near(p.x, points[i].x); near(p.y, points[i].y); });
  });
  it('edits arc centre/radius/angles independently of shape rotation and keeps extrema precise', () => {
    const f = fixture(); createCadGeometry(f.editor, { kind: 'arc', x: 10, y: 20, radius: 25, startAngle: 10, endAngle: 190 }, defaults);
    const b = f.editor.getShapeGeometry(f.only()).bounds; near(b.minX, -unitLengthToCanvas(25, defaults));
    f.editor.updateShape({ id: f.only().id, rotation: 0.4 });
    const values = { x: 100, y: 75, radius: 40, startAngle: -10, endAngle: 90 };
    assert.equal(updateCadArc(f.editor, values, defaults), true);
    const actual = getCadArc(f.editor, defaults)!; Object.keys(values).forEach(key => near(actual[key], values[key]));
  });
  it('creates a measured endpoint snapshot that is separate from cut geometry and honours page capacity', () => {
    const f = fixture(); createCadGeometry(f.editor, { kind: 'line', x: 0, y: 0, length: 125, angle: 37 }, defaults);
    assert.equal(createCadDimension(f.editor, defaults, 'aligned'), true); const dimension = f.only();
    near(canvasLengthToUnit(Math.hypot(dimension.props.endX, dimension.props.endY), defaults), 125);
    const result = buildCadDxf(f.editor, 'selected', defaults); assert.equal(result.entities, 0); assert.equal(result.omitted[0].reason, 'text');
    f.editor.options.maxShapesPerPage = f.shapes.size; assert.equal(createCadGeometry(f.editor, { kind: 'line', x: 0, y: 0, length: 10, angle: 0 }, defaults), false);
  });
  it('rolls back a refused native creation instead of reporting success', () => {
    const f = fixture(); f.state.failCreation = true;
    assert.equal(createCadGeometry(f.editor, { kind: 'line', x: 0, y: 0, length: 10, angle: 0 }, defaults), false); assert.equal(f.shapes.size, 0); assert.equal(f.marks.length, 0);
  });
});

describe('CAD polyline interaction', () => {
  it('snaps to exact transformed endpoints and centres with zoom tolerance and Ctrl override', () => {
    const f = fixture(); f.state.snap = true;
    f.editor.updatePage({ meta: { omsCadSnap: { grid: false, page: false } } });
    f.editor.createShape({ id: 'shape:target', type: 'cad-path', x: 100, y: 50, rotation: Math.PI / 2, props: { points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] } });
    let p = snapCadPoint(f.editor, { x: 103, y: 148 }, null); near(p.x, 100); near(p.y, 150);
    f.state.zoom = 4; p = snapCadPoint(f.editor, { x: 103, y: 148 }, null); near(p.x, 103);
    f.state.zoom = 1; f.editor.inputs.ctrlKey = true;
    p = snapCadPoint(f.editor, { x: 103, y: 148 }, null); near(p.x, 103);
    f.state.snap = false; p = snapCadPoint(f.editor, { x: 103, y: 148 }, null); near(p.x, 100);
    p = snapCadPoint(f.editor, { x: 103, y: 148 }, 'shape:target' as any); near(p.x, 103);
  });
  it('closes a click contour without retaining the rubber-band preview, and cancels in one rollback', () => {
    const f = fixture(); const tool = new CadPolylineTool(f.editor); tool.onEnter();
    const click = (x: number, y: number) => { f.editor.inputs.currentPagePoint = { x, y }; tool.onPointerDown({ button: 0 } as any); };
    click(0, 0); click(100, 0); click(100, 50); f.editor.inputs.currentPagePoint = { x: 200, y: 90 }; tool.onPointerMove(); click(0, 0);
    assert.equal(f.only().props.closed, true); assert.equal(f.only().props.points.length, 3); assert.equal(f.state.tool, 'select');
    const count = f.shapes.size; tool.onEnter(); click(200, 200); click(250, 200); tool.onCancel(); assert.equal(f.shapes.size, count);
  });
  it('constrains drafting to 45-degree increments and finishes only committed points', () => {
    const f = fixture(); const tool = new CadPolylineTool(f.editor); tool.onEnter();
    f.editor.inputs.currentPagePoint = { x: 0, y: 0 }; tool.onPointerDown({ button: 0 } as any);
    f.editor.inputs.shiftKey = true; f.editor.inputs.currentPagePoint = { x: 100, y: 91 }; tool.onPointerDown({ button: 0 } as any);
    f.editor.inputs.currentPagePoint = { x: 200, y: 190 }; tool.onPointerMove(); tool.onKeyDown({ key: 'Enter' } as any);
    assert.equal(f.only().props.points.length, 2); near(f.only().props.points[1].x, f.only().props.points[1].y);
  });
});

describe('Production DXF geometry', () => {
  it('preserves native fractional-index order across upper and lower case keys', () => {
    const f = fixture(), indices = ['a8', 'a9', 'aA', 'aB', 'aZ', 'aa', 'ab'];
    f.editor.createShape({ id: 'shape:line', type: 'line', props: { spline: 'line', points: Object.fromEntries(indices.map((index, x) => [index, { index, x: x * 100, y: x % 2 * 10 }])) } });
    f.editor.setSelectedShapes(['shape:line']);
    const entity = dxfEntities(buildCadDxf(f.editor, 'selected', defaults).text)[0];
    entity.filter(p => p[0] === 10).forEach((p, i) => near(Number(p[1]), canvasLengthToUnit(i * 100, defaults)));
  });
  it('exports actual full-size millimetres at drawing scale 1:10, including inch display, with no view padding', () => {
    const f = fixture(), settings = { ...defaults, scale: 10, unit: 'in' as const };
    createCadGeometry(f.editor, { kind: 'rectangle', x: 2, y: 3, width: 40, height: 20 }, settings);
    f.state.zoom = 0.25;
    const result = buildCadDxf(f.editor, 'selected', settings); near(result.widthMm, 1016); near(result.heightMm, 508);
    assert.equal(result.closedContours, 1); assert.equal(result.omitted.length, 0);
    const poly = dxfEntities(result.text)[0]; assert.equal(poly[0][1], 'LWPOLYLINE'); near(value(poly, 10), 50.8); assert.equal(value(poly, 70), 1);
    assert.match(result.text, /\$INSUNITS\r\n70\r\n4/); assert.doesNotMatch(result.text, /NaN|Infinity/);
  });
  it('keeps circles, rotated ellipses and wrapped arcs analytic and separates open/closed layers', () => {
    const result = serializeCadDxf([{ type: 'circle', center: { x: 100, y: 200 }, radius: 25 }, { type: 'ellipse', center: { x: 0, y: 0 }, major: { x: 100, y: 100 }, ratio: 0.123456789123 },
      { type: 'arc', center: { x: 0, y: 0 }, radius: 50, start: 350, end: 80 }, { type: 'polyline', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }], closed: false }]);
    const entities = dxfEntities(result.text); assert.deepEqual(entities.map(e => e[0][1]), ['CIRCLE', 'ELLIPSE', 'ARC', 'LINE']);
    near(value(entities[0], 40), 25); assert.equal(value(entities[1], 42), Math.PI * 2); assert.equal(value(entities[1], 40), 0.123456789123);
    assert.equal(value(entities[2], 50), 350); assert.equal(value(entities[2], 51), 80);
    assert.equal(entities[0].find(p => p[0] === 8)?.[1], 'OMS_CLOSED'); assert.equal(entities[3].find(p => p[0] === 8)?.[1], 'OMS_OPEN');
  });
  it('reports unsupported content and incomplete frame geometry rather than silently exporting it', () => {
    const f = fixture(); createCadGeometry(f.editor, { kind: 'rectangle', x: 0, y: 0, width: 100, height: 50 }, defaults);
    const a = f.only(); f.editor.createShape({ id: 'shape:form', type: 'order-details', props: {} });
    let result = buildCadDxf(f.editor, 'all', defaults); assert.equal(result.entities, 1); assert.deepEqual(result.omitted.map(o => o.reason), ['unsupported']);
    f.editor.updateShape({ id: a.id, mask: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }] });
    result = buildCadDxf(f.editor, 'all', defaults); assert.equal(result.entities, 0); assert.equal(result.text, ''); assert.equal(result.omitted[0].reason, 'clipped');
    f.editor.setSelectedShapes([]); assert.throws(() => buildCadDxf(f.editor, 'selected', defaults), (e: any) => e.code === 'empty');
  });
  it('rejects degenerate contours, non-finite geometry and allocation-exceeding requests', () => {
    for (const entity of [{ type: 'circle', center: { x: 0, y: 0 }, radius: Infinity }, { type: 'polyline', points: [{ x: 0, y: 0 }, { x: 0, y: 0 }], closed: false },
      { type: 'ellipse', center: { x: 0, y: 0 }, major: { x: 10, y: 0 }, ratio: 2 }]) assert.throws(() => serializeCadDxf([entity as any]), CadDxfError);
    assert.throws(() => serializeCadDxf(Array(4001).fill({ type: 'circle', center: { x: 0, y: 0 }, radius: 1 })), (e: any) => e.code === 'limit');
  });
});
