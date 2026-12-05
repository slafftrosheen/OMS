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
