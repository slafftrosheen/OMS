import assert from 'node:assert/strict';
import DxfParser, { type IEllipseEntity } from 'dxf-parser';
import { describe, it } from 'vitest';
import { arcPoint, degreesToRadians, type CadArcGeometry } from '../../src/lib/components/canvas/cad-arc-geometry';
import { dxfEllipsePoint, wrapEllipseParameter } from '../../src/lib/components/canvas/cad-dxf-ellipse';
import { buildCadDxf, cadShapeDxfGeometry } from '../../src/lib/components/canvas/cad-dxf';
import { createCadGeometry } from '../../src/lib/components/canvas/cad-geometry';
import { readCadDxf } from '../../src/lib/components/canvas/cad-import';
import { measureCadSelection } from '../../src/lib/components/canvas/cad-measurements';
import { angularDimensionPoints, circularDimensionPoints } from '../../src/lib/components/canvas/cad-dimension-links';
import { cadMmPerPixel, cadPointToCanvas, DEFAULT_CAD_SETTINGS } from '../../src/lib/components/canvas/cad-settings';
import { inspectDrawingPreflight } from '../../src/lib/components/canvas/drawing-preflight';
import { fixture } from '../helpers/cad-editor';

const near = (a: number, b: number, tolerance = 1e-8) => assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);

describe('native elliptical arcs', () => {
  it('round-trips an open rotated span whose major axis is local Y, across a DXF parameter seam', () => {
    const settings = { ...DEFAULT_CAD_SETTINGS, scale: 10, originX: 89, originY: 23 };
    const placement = { x: 120, y: -35, radius: 25, radiusY: 60, rotation: 37, startAngle: 60, endAngle: 135 };
    const { editor } = fixture();
    assert.equal(createCadGeometry(editor, { kind: 'arc', ...placement }, settings), true);
    const shape = editor.getOnlySelectedShape()!;
    const result = buildCadDxf(editor, 'selected', settings, { includePreview: true, cutOrder: true, curves: 'polyline' });
    assert.equal(result.closedContours, 0);
    assert.equal(result.openContours, 1);
    assert.equal(result.preview?.layers[0].name, 'OMS_OPEN');
    assert.match(result.preview!.layers[0].path, /^M.+ A/);
    const [entity] = new DxfParser().parseSync(result.text)!.entities as IEllipseEntity[];
    assert.equal(entity.type, 'ELLIPSE');
    near(entity.axisRatio, 25 / 60);
    near(entity.startAngle, 330 * degreesToRadians);
    near(entity.endAngle, 45 * degreesToRadians);
    const geometry = cadShapeDxfGeometry(editor, shape, settings).entity;
    assert.ok(geometry?.type === 'ellipse' && geometry.interval);
    const transform = editor.getShapePageTransform(shape), mm = cadMmPerPixel(settings);
    for (const [i, angle] of [placement.startAngle, placement.endAngle].entries()) {
      const expected = transform.applyToPoint(arcPoint(shape.props as CadArcGeometry, angle));
      const exported = dxfEllipsePoint(geometry, geometry.interval[i]);
      near(exported.x, (expected.x - settings.originX) * mm);
      near(exported.y, (settings.originY - expected.y) * mm);
    }
    const imported = readCadDxf(settings, result.text, { keepCoordinates: true });
    assert.deepEqual(imported.omitted, []);
    assert.deepEqual(imported.warnings, []);
    assert.equal(imported.shapes.length, 1);
    const saved = imported.shapes[0];
    assert.equal(saved.type, 'cad-arc');
    const { radius, radiusY, startAngle, endAngle } = saved.props;
    assert.ok(typeof radius === 'number' && typeof radiusY === 'number' && typeof startAngle === 'number' && typeof endAngle === 'number');
    const props = { radius, radiusY, startAngle, endAngle };
    near(props.radius * mm, 60);
    near(props.radiusY * mm, 25);
    for (const [i, angle] of [props.startAngle, props.endAngle].entries()) {
      const p = arcPoint(props, angle), c = Math.cos(saved.rotation!), s = Math.sin(saved.rotation!);
      const exported = dxfEllipsePoint(geometry, geometry.interval[i]);
      const expected = cadPointToCanvas(exported, settings);
      near(saved.x + c * p.x - s * p.y, expected.x);
      near(saved.y + s * p.x + c * p.y, expected.y);
    }
    near(wrapEllipseParameter((props.endAngle - props.startAngle) * degreesToRadians), 75 * degreesToRadians);
    const measured = measureCadSelection(editor, settings);
    near(measured.openLength * mm, result.cutLengths!.totalMm!, 0.001);
    assert.equal(measured.openLengthApproximate, true);
    assert.equal(measured.radius, undefined);
    assert.equal(circularDimensionPoints(shape), null);
    const angular = angularDimensionPoints(editor, [shape]);
    assert.ok(angular);
    near(-angular.angleSweep!, measured.sweep! * degreesToRadians);
  });

  it('measures only the emitted quadrant and reports it as open in preflight', () => {
    const { editor } = fixture();
    const settings = DEFAULT_CAD_SETTINGS;
    assert.ok(createCadGeometry(editor, { kind: 'arc', x: 0, y: 0, radius: 100, radiusY: 50, startAngle: 0, endAngle: 90 }, settings));
    const result = buildCadDxf(editor, 'selected', settings, { includePreview: true });
    near(result.widthMm, 100);
    near(result.heightMm, 50);
    near(result.cutLengths!.totalMm!, 121.105603, 0.001);
    const report = inspectDrawingPreflight(editor, settings, 'selected');
    assert.equal(report.open, 1);
    assert.equal(report.closed, 0);
    assert.deepEqual(report.issues.map(issue => issue.kind), ['open']);
  });
});

const dxf = (entities: (string | number)[], blocks: (string | number)[] = []) => [
  0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC',
  0, 'SECTION', 2, 'BLOCKS', ...blocks, 0, 'ENDSEC',
  0, 'SECTION', 2, 'ENTITIES', ...entities, 0, 'ENDSEC', 0, 'EOF', '',
].join('\n');

function importArcPoint(shape: ReturnType<typeof readCadDxf>['shapes'][number], fraction: number) {
  assert.equal(shape.type, 'cad-arc');
  const { radius, radiusY, startAngle, endAngle } = shape.props;
  assert.ok(typeof radius === 'number' && typeof radiusY === 'number' && typeof startAngle === 'number' && typeof endAngle === 'number');
  const local = arcPoint({ radius, radiusY, startAngle, endAngle }, startAngle + (endAngle - startAngle) * fraction);
  const c = Math.cos(shape.rotation ?? 0), s = Math.sin(shape.rotation ?? 0);
  return { x: shape.x + local.x * c - local.y * s, y: shape.y + local.x * s + local.y * c };
}

describe('affine DXF conics', () => {
  const settings = { ...DEFAULT_CAD_SETTINGS, scale: 4, originX: 83, originY: 41 };
  it('retains the whole visible span through rotated, stretched and mirrored nested blocks', () => {
    const source = dxf([
      0, 'INSERT', 2, 'OUTER', 10, 85, 20, 19, 41, -2, 42, 1.5, 50, -18,
    ], [
      0, 'BLOCK', 2, 'OUTER', 10, 0, 20, 0,
      0, 'INSERT', 2, 'INNER', 10, 11, 20, -8, 41, 3, 42, 0.5, 50, 31,
      0, 'ENDBLK',
      0, 'BLOCK', 2, 'INNER', 10, 0, 20, 0,
      0, 'ELLIPSE', 10, 4, 20, 7, 11, 6, 21, 8, 40, 0.4, 41, 0.2, 42, 4.7,
      0, 'ARC', 10, 8, 20, -1, 40, 7, 50, 350, 51, 125,
      0, 'ENDBLK',
    ]);
    const insert = (point: { x: number; y: number }, x: number, y: number, sx: number, sy: number, rotation: number) => {
      const c = Math.cos(rotation * degreesToRadians), s = Math.sin(rotation * degreesToRadians);
      return { x: x + point.x * sx * c - point.y * sy * s, y: y + point.x * sx * s + point.y * sy * c };
    };
    for (const projection of ['strict', 'xy'] as const) {
      const plan = readCadDxf(settings, source, { keepCoordinates: true, projection });
      assert.deepEqual(plan.omitted, []);
      assert.ok(!plan.warnings.includes('import-curves-approximated'));
      assert.deepEqual(plan.shapes.map(shape => shape.type), ['cad-arc', 'cad-arc']);
      for (const f of [0, 0.07, 0.25, 0.5, 0.8, 1]) {
        const t = 4.7 - 4.5 * f, a = (485 - 135 * f) * degreesToRadians;
        const sourcePoints = [
          { x: 4 + 6 * Math.cos(t) - 3.2 * Math.sin(t), y: 7 + 8 * Math.cos(t) + 2.4 * Math.sin(t) },
          { x: 8 + 7 * Math.cos(a), y: -1 + 7 * Math.sin(a) },
        ];
        for (const [i, point] of sourcePoints.entries()) {
          const expected = cadPointToCanvas(insert(insert(point, 11, -8, 3, 0.5, 31), 85, 19, -2, 1.5, -18), settings);
          const actual = importArcPoint(plan.shapes[i], f);
          near(actual.x, expected.x);
          near(actual.y, expected.y);
        }
      }
    }
  });

  it('preserves a tilted ellipse in XY and XZ and reports an edge-on projection', () => {
    const source = dxf([
      0, 'ELLIPSE', 10, 20, 20, 30, 30, 40, 11, 12, 21, 0, 31, 0,
      40, 0.5, 41, 0.3, 42, 1.8, 210, 0, 220, -0.8, 230, 0.6,
    ]);
    for (const [plane, centerY, minor] of [['xy', 30, 3.6], ['xz', 40, 4.8]] as const) {
      const plan = readCadDxf(settings, source, { keepCoordinates: true, projection: plane });
      assert.deepEqual(plan.omitted, []);
      assert.deepEqual(plan.warnings, ['import-3d-projection']);
      for (const fraction of [0, 0.25, 0.75, 1]) {
        const t = 0.3 + 1.5 * fraction;
        const expected = cadPointToCanvas({ x: 20 + 12 * Math.cos(t), y: centerY + minor * Math.sin(t) }, settings);
        const actual = importArcPoint(plan.shapes[0], fraction);
        near(actual.x, expected.x);
        near(actual.y, expected.y);
      }
    }
    const edge = readCadDxf(settings, source, { keepCoordinates: true, projection: 'yz' });
    assert.equal(edge.shapes[0].type, 'cad-bezier');
    assert.ok(edge.warnings.includes('import-conic-edge-on'));
    near(edge.heightMm / edge.widthMm, 4.8 / 3.6, 0.00001);
  });

  it('keeps negative-normal planar ellipses native and reverses the endpoints correctly', () => {
    const source = dxf([0, 'ELLIPSE', 10, 0, 20, 0, 11, 20, 21, 0, 40, 0.5, 41, 0, 42, Math.PI / 2, 230, -1]);
    const plan = readCadDxf(settings, source, { keepCoordinates: true });
    assert.deepEqual(plan.warnings, []);
    const start = cadPointToCanvas({ x: 0, y: -10 }, settings);
    const end = cadPointToCanvas({ x: 20, y: 0 }, settings);
    const arc = plan.shapes[0];
    near(importArcPoint(arc, 0).x, start.x);
    near(importArcPoint(arc, 0).y, start.y);
    near(importArcPoint(arc, 1).x, end.x);
    near(importArcPoint(arc, 1).y, end.y);
  });
});
