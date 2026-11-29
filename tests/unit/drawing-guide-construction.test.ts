import { describe, it } from 'vitest';
import { CubicSpline2d, Vec } from '@tldraw/tldraw';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { bisectDrawingGuides, divideParallelGuides, guideThroughPoint, parallelGuideCopies, drawingGuidesFromSelection, middleDrawingGuide } from '../../src/lib/components/canvas/drawing-guide-construction';
import { snapDrawingGuideToObjects } from '../../src/lib/components/canvas/drawing-guide-object-snap';
import { drawingGuideLine, projectToDrawingGuide, type DrawingGuideGeometry } from '../../src/lib/components/canvas/drawing-guides';
import { cubicAt, nodeAt } from '../../src/lib/components/canvas/cad-curves';
import { VECTOR_DEFAULT_PAINT } from '../../src/lib/components/canvas/cad-paint';
import { CAD_MAX_COORDINATE } from '../../src/lib/components/canvas/cad-settings';

const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} != ${expected}`);
const signedDistance = (guide: DrawingGuideGeometry, point: { x: number; y: number }) => {
  const line = drawingGuideLine(guide);
  return (point.x - line.point.x) * line.normal.x + (point.y - line.point.y) * line.normal.y;
};

describe('Guideline construction from existing geometry', () => {
  it('constructs X/Y ruler guides and directed angled guides through a point', () => {
    const point = { x: 95, y: -78 };
    for (const axis of ['x', 'y'] as const) {
      const reference = { axis, position: 35 };
      const other = axis === 'x' ? 'y' : 'x';
      assert.deepEqual(guideThroughPoint(reference, 'parallel', point), { axis, position: point[axis] });
      assert.deepEqual(guideThroughPoint(reference, 'perpendicular', point), { axis: other, position: point[other] });
      assert.equal(guideThroughPoint(reference, 'parallel', { x: 35, y: 35 }), null);
    }
    const source = { axis: 'angle' as const, pivot: { x: 0, y: 0 }, angle: 305 };
    for (const relation of ['parallel', 'perpendicular'] as const) {
      const result = guideThroughPoint(source, relation, point)!;
      near(signedDistance(result, point), 0);
      assert.equal(result.angle, relation === 'parallel' ? 305 : 35);
    }
    assert.equal(guideThroughPoint(source, 'parallel', { x: Infinity, y: 1 }), null);
  });

  it('constructs both exact angle bisectors, including the obtuse sector', () => {
    const first: DrawingGuideGeometry = { axis: 'y', position: 40 };
    const second: DrawingGuideGeometry = { axis: 'angle', pivot: { x: 180, y: 40 - 100 * Math.sqrt(3) }, angle: 60 };
    const result = bisectDrawingGuides(first, second)!;
    assert.ok(result); assert.equal(result.perpendicular, false);
    near(result.intersection.x, 80); near(result.intersection.y, 40);
    assert.deepEqual(result.angles, [60, 120]);
    assert.deepEqual(result.guides.map(guide => guide.angle), [30, 120]);
    for (const guide of result.guides) {
      const line = drawingGuideLine(guide);
      for (const distance of [-500, 0, 370]) {
        const point = { x: line.point.x + distance * line.along.x, y: line.point.y + distance * line.along.y };
        near(Math.abs(signedDistance(first, point)), Math.abs(signedDistance(second, point)));
      }
    }
    const a = drawingGuideLine(result.guides[0]).along, b = drawingGuideLine(result.guides[1]).along;
    near(a.x * b.x + a.y * b.y, 0);
  });

  it('keeps the acute and obtuse solutions stable across source order and reversed line directions', () => {
    const first: DrawingGuideGeometry = { axis: 'angle', pivot: { x: 50, y: 30 }, angle: 10 };
    const second: DrawingGuideGeometry = { axis: 'angle', pivot: { x: 50, y: 30 }, angle: 150 };
    const original = bisectDrawingGuides(first, second)!;
    assert.deepEqual(original.angles, [40, 140]);
    assert.deepEqual(original.guides.map(guide => guide.angle), [170, 80]);
    for (const a of [first, { ...first, angle: 190 }]) for (const b of [second, { ...second, angle: -30 }]) {
      assert.deepEqual(bisectDrawingGuides(a, b), original);
      assert.deepEqual(bisectDrawingGuides(b, a), original);
    }
    const along = drawingGuideLine(first).along;
    const reversed = bisectDrawingGuides({ ...first, pivot: { x: 50 + along.x * 700, y: 30 + along.y * 700 }, angle: 190 }, second)!;
    near(reversed.intersection.x, 50); near(reversed.intersection.y, 30);
    assert.deepEqual(reversed.guides.map(guide => guide.angle), [170, 80]);
  });

  it('gives perpendicular sources two equal angles and deterministic A/B directions', () => {
    const first: DrawingGuideGeometry = { axis: 'x', position: 20 }, second: DrawingGuideGeometry = { axis: 'y', position: 70 };
    const result = bisectDrawingGuides(first, second)!;
    assert.equal(result.perpendicular, true); assert.deepEqual(result.angles, [90, 90]);
    near(result.intersection.x, 20); near(result.intersection.y, 70);
    assert.deepEqual(result.guides.map(guide => guide.angle), [45, 135]);
    assert.deepEqual(bisectDrawingGuides(second, first), result);
    const tilted = bisectDrawingGuides({ axis: 'angle', pivot: { x: 0, y: 0 }, angle: 120 }, { axis: 'angle', pivot: { x: 0, y: 0 }, angle: 30 })!;
    assert.equal(tilted.perpendicular, true); assert.deepEqual(tilted.guides.map(guide => guide.angle), [75, 165]);
  });

  it('rejects coincident, parallel, unstable and out-of-range intersections', () => {
    const first: DrawingGuideGeometry = { axis: 'y', position: 0 };
    for (const second of [
      { axis: 'y', position: 100 },
      { axis: 'angle', pivot: { x: 100, y: 0 }, angle: 180 },
      { axis: 'angle', pivot: { x: 0, y: 0 }, angle: 0.000001 },
      { axis: 'angle', pivot: { x: 0, y: CAD_MAX_COORDINATE }, angle: 0.01 },
      { axis: 'x', position: CAD_MAX_COORDINATE + 1 },
      { axis: 'angle', pivot: { x: NaN, y: 0 }, angle: 45 },
      { axis: 'angle', pivot: { x: 0, y: 0 }, angle: Infinity },
    ] as DrawingGuideGeometry[]) assert.equal(bisectDrawingGuides(first, second), null);
    assert.equal(middleDrawingGuide(first, { axis: 'angle', pivot: { x: 0, y: 50 }, angle: 0.000001 }), null,
      'almost parallel lines are not presented as an exact parallel middle');
    for (const x of [-CAD_MAX_COORDINATE, CAD_MAX_COORDINATE]) for (const y of [-CAD_MAX_COORDINATE, CAD_MAX_COORDINATE]) {
      const boundary = bisectDrawingGuides({ axis: 'x', position: x }, { axis: 'y', position: y })!;
      assert.deepEqual(boundary.intersection, { x, y });
    }
  });

  it('extends transformed selected straight paths to their intersection without changing source artwork', () => {
    const f = fixture();
    f.editor.createShape({ id: 'shape:group', type: 'group', x: 100, y: 200, rotation: Math.PI / 6 });
    f.editor.createShape({ id: 'shape:a', type: 'cad-path', parentId: 'shape:group',
      props: { points: [{ x: 100, y: 0 }, { x: 200, y: 0 }], closed: false } });
    f.editor.createShape({ id: 'shape:b', type: 'cad-bezier', parentId: 'shape:group',
      props: { contours: [{ closed: false, nodes: [nodeAt({ x: 0, y: 50 }), nodeAt({ x: 0, y: 100 })] }] } });
    f.editor.setSelectedShapes(['shape:a', 'shape:b']);
    const before = structuredClone([...f.shapes.values()]);
    const result = drawingGuidesFromSelection(f.editor);
    assert.ok(result.bisectors); assert.equal(result.parallel, null);
    near(result.bisectors.intersection.x, 100); near(result.bisectors.intersection.y, 200);
    assert.deepEqual(result.bisectors.angles, [90, 90]);
    near(result.bisectors.guides[0].angle, 15); near(result.bisectors.guides[1].angle, 105);
    assert.deepEqual([...f.shapes.values()], before);
    assert.deepEqual(f.editor.getSelectedShapeIds(), ['shape:a', 'shape:b']);
    f.shapes.get('shape:b').props.contours[0].nodes[0].outX = 20;
    assert.equal(drawingGuidesFromSelection(f.editor).bisectors, null, 'a bowed cubic does not define an infinite straight source');
  });

  it('uses signed perpendicular spacing and rejects an invalid or out-of-range batch as a whole', () => {
    assert.deepEqual(parallelGuideCopies({ axis: 'y', position: 300 }, 10, 2),
      [{ axis: 'y', position: 290 }, { axis: 'y', position: 280 }]);
    assert.deepEqual(parallelGuideCopies({ axis: 'x', position: 300 }, -10, 2),
      [{ axis: 'x', position: 290 }, { axis: 'x', position: 280 }]);
    assert.deepEqual(parallelGuideCopies({ axis: 'x', position: CAD_MAX_COORDINATE - 15 }, 10, 2), []);
    assert.deepEqual(parallelGuideCopies({ axis: 'x', position: 0 }, 10, 1.5), []);
    const first: DrawingGuideGeometry = { axis: 'angle', pivot: { x: 20, y: 70 }, angle: 30 };
    const partner: DrawingGuideGeometry = { axis: 'angle', pivot: { x: 100, y: 100 }, angle: 210 };
    const cuts = divideParallelGuides(first, partner, 4);
    assert.equal(cuts.length, 3);
    const span = signedDistance(first, partner.pivot);
    cuts.forEach((guide, i) => near(signedDistance(first, drawingGuideLine(guide).point), span * (i + 1) / 4));
    assert.deepEqual(divideParallelGuides(first, { ...partner, angle: 209 }, 4), []);
  });

  it('constructs the exact middle of oppositely directed angled guides without averaging their angles', () => {
    const first: DrawingGuideGeometry = { axis: 'angle', pivot: { x: 120, y: 80 }, angle: 30 };
    const second: DrawingGuideGeometry = { axis: 'angle', pivot: { x: 240, y: 40 }, angle: 210 };
    const middle = middleDrawingGuide(first, second)!;
    assert.equal(middle.axis, 'angle');
    near(middle.angle!, 30);
    const line = drawingGuideLine(middle), separation = signedDistance(first, drawingGuideLine(second).point);
    for (const t of [-500, 0, 270]) {
      const point = { x: line.point.x + t * line.along.x, y: line.point.y + t * line.along.y };
      near(signedDistance(first, point), separation / 2);
      near(Math.abs(signedDistance(second, point)), Math.abs(separation) / 2);
    }
    assert.deepEqual(middleDrawingGuide({ axis: 'x', position: 20 }, { axis: 'x', position: 100 }), { axis: 'x', position: 60 });
    assert.equal(middleDrawingGuide(first, { ...second, angle: 200 }), null, 'crossing lines do not have a unique middle');
    assert.equal(middleDrawingGuide({ axis: 'y', position: 20 }, { axis: 'y', position: 20 }), null);
  });

  it('distinguishes the selection center from the gap between objects of different sizes', () => {
    const f = fixture();
    f.editor.createShape({ id: 'shape:left', type: 'cad-ellipse', x: 0, y: 10, props: { w: 100, h: 40 } });
    f.editor.createShape({ id: 'shape:right', type: 'cad-ellipse', x: 200, y: 20, props: { w: 40, h: 40 } });
    f.editor.setSelectedShapes(['shape:right', 'shape:left']);
    const before = structuredClone([...f.shapes.values()]);
    const result = drawingGuidesFromSelection(f.editor);
    assert.deepEqual(result.centers, [{ axis: 'x', position: 120 }, { axis: 'y', position: 35 }]);
    assert.deepEqual(result.gapX, { axis: 'x', position: 150 });
    assert.equal(result.gapY, null, 'overlapping Y extents have no external Y gap');
    assert.equal(result.parallel, null, 'ellipses do not supply a pair of straight lines');
    assert.deepEqual([...f.shapes.values()], before);
  });

  it('uses whole group bounds once, including nested transforms', () => {
    const f = fixture();
    f.editor.createShape({ id: 'shape:group', type: 'group', x: 100, y: 50, rotation: Math.PI / 2 });
    f.editor.createShape({ id: 'shape:one', type: 'cad-path', parentId: 'shape:group', props: { points: [{ x: 0, y: 0 }, { x: 100, y: 20 }], closed: false } });
    f.editor.createShape({ id: 'shape:two', type: 'cad-path', parentId: 'shape:group', x: 10, y: 10, props: { points: [{ x: 0, y: 0 }, { x: 30, y: 20 }], closed: false } });
    f.editor.setSelectedShapes(['shape:group', 'shape:one']);
    const result = drawingGuidesFromSelection(f.editor);
    near(result.centers[0].position!, 85);
    near(result.centers[1].position!, 100);
    assert.equal(result.parallel, null);
  });

  it('creates an equidistant guide between straight paths even when lengths and drawing directions differ', () => {
    const f = fixture();
    f.editor.createShape({ id: 'shape:a', type: 'cad-path', x: 100, y: 100, rotation: Math.PI / 6,
      props: { points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], closed: false } });
    f.editor.createShape({ id: 'shape:b', type: 'cad-bezier', x: 100, y: 140, rotation: Math.PI / 6,
      props: { contours: [{ closed: false, nodes: [nodeAt({ x: 200, y: 0 }), nodeAt({ x: 30, y: 0 })] }] } });
    f.editor.setSelectedShapes(['shape:a', 'shape:b']);
    const result = drawingGuidesFromSelection(f.editor);
    assert.ok(result.parallel && result.parallel.axis === 'angle');
    const line = drawingGuideLine(result.parallel), first = { x: 100, y: 100 }, second = { x: 100, y: 140 };
    near(Math.abs(signedDistance(result.parallel, first)), Math.abs(signedDistance(result.parallel, second)));
    near(line.along.y / line.along.x, Math.tan(Math.PI / 6));
    const shape = f.shapes.get('shape:b');
    shape.props.contours[0].nodes[0].outY = 20;
    assert.equal(drawingGuidesFromSelection(f.editor).parallel, null, 'a bowed cubic is not labeled straight');
  });
});

describe('Moving guidelines onto geometric object targets', () => {
  function target() {
    const f = fixture();
    f.editor.createShape({ id: 'shape:target', type: 'cad-path', props: { points: [{ x: 160, y: 45 }, { x: 200, y: 45 }], closed: false } });
    return f;
  }

  it('snaps the dragged angled line through a nearby endpoint using only a normal correction', () => {
    const f = target(), geometry: DrawingGuideGeometry = { axis: 'angle', pivot: { x: 100, y: 100 }, angle: 45 };
    // Pointer is slightly off the grab line; its projection is the snap reference.
    const result = snapDrawingGuideToObjects(f.editor, geometry, { x: 162, y: 42 }, true)!;
    assert.ok(result && result.geometry.axis === 'angle');
    assert.equal(result.snap.kind, 'endpoints');
    assert.deepEqual(result.snap.point, { x: 160, y: 45 });
    near(result.geometry.angle, 45);
    near(result.geometry.pivot.x, 102.5); near(result.geometry.pivot.y, 102.5);
    const projected = projectToDrawingGuide(result.geometry, result.snap.point);
    near(projected.x, result.snap.point.x); near(projected.y, result.snap.point.y);
  });

  it('aligns a nearly parallel guide to a reversed diagonal segment along its length', () => {
    const f = fixture();
    f.editor.createShape({ id: 'shape:slope', type: 'cad-path', props: {
      points: [{ x: 200, y: 0 }, { x: 0, y: 200 }], closed: false,
    } });
    const geometry: DrawingGuideGeometry = { axis: 'angle', pivot: { x: 52, y: 150 }, angle: 43 };
    const result = snapDrawingGuideToObjects(f.editor, geometry, geometry.pivot, true);
    assert.ok(result && result.geometry.axis === 'angle');
    near(result.geometry.angle, 45);
    for (const point of [{ x: 200, y: 0 }, { x: 0, y: 200 }]) {
      const projected = projectToDrawingGuide(result.geometry, point);
      near(projected.x, point.x); near(projected.y, point.y);
    }
  });

  it('places a translated angled guide tangent to a Bézier inside a rotated group', () => {
    const f = fixture();
    f.editor.createShape({ id: 'shape:group', type: 'group', x: 310, y: 210, rotation: .42 });
    f.editor.createShape({ id: 'shape:curve', type: 'cad-bezier', parentId: 'shape:group',
      props: { contours: [{ closed: false, nodes: [{ ...nodeAt({ x: 0, y: 0 }), outY: 120 },
        { ...nodeAt({ x: 160, y: 0 }), inY: 120 }] }] } });
    const matrix = f.editor.getShapePageTransform('shape:curve');
    const t = .25;
    const contact = matrix.applyToPoint(cubicAt([{ x: 0, y: 0 }, { x: 0, y: 120 }, { x: 160, y: 120 }, { x: 160, y: 0 }], t));
    const dx = 960*t*(1-t), dy = 360*(1-2*t);
    const angle = -(Math.atan2(dy, dx) + matrix.rotation()) * 180 / Math.PI;
    const geometry = { axis: 'angle' as const, pivot: { x: contact.x+2, y: contact.y+3 }, angle };
    const result = snapDrawingGuideToObjects(f.editor, geometry, geometry.pivot, true)!;
    assert.equal(result.snap.kind, 'tangent');
    near(result.snap.point.x, contact.x); near(result.snap.point.y, contact.y);
    near(result.geometry.angle!, angle); near(signedDistance(result.geometry, contact), 0);
    f.editor.updatePage({ meta: { omsCadSnap: { tangent: false, nearest: false } } });
    assert.equal(snapDrawingGuideToObjects(f.editor, geometry, geometry.pivot, true), null);
  });

  it('snaps to visible PDF/EPS artwork inside a page clip and skips a cropped contour', () => {
    const f = fixture();
    const rect = (size: number) => ({ closed: true, nodes: [[0, 0], [size, 0], [size, size], [0, size]].map(([x,y]) => nodeAt({x,y})) });
    const paint = (size: number) => ({ ...VECTOR_DEFAULT_PAINT, clips: [{ fillRule: 'nonzero', contours: [rect(size)] }] });
    f.editor.createShape({ id: 'shape:import', type: 'cad-bezier', props: { contours: [rect(40)] }, meta: { omsVectorPaint: paint(60) } });
    const guide = { axis: 'x' as const, position: 42 }, point = { x: 42, y: 1 };
    assert.equal(snapDrawingGuideToObjects(f.editor, guide, point, true)?.geometry.position, 40);
    f.editor.updateShape({ id: 'shape:import', meta: { omsVectorPaint: paint(30) } });
    assert.equal(snapDrawingGuideToObjects(f.editor, guide, point, true), null);
  });

  it('clips parallel arc tangencies to the stored sweep across zero and rotates about an external pivot', () => {
    const f = fixture();
    f.editor.createShape({ id: 'shape:arc', type: 'cad-arc', props: { radius: 100, startAngle: 300, endAngle: 400 } });
    f.editor.updatePage({ meta: { omsCadSnap: { quadrants: false, nearest: false, endpoints: false, midpoints: false } } });
    const vertical: DrawingGuideGeometry = { axis: 'x', position: 103 };
    const contact = snapDrawingGuideToObjects(f.editor, vertical, { x: 103, y: 4 }, true);
    assert.equal(contact?.snap.kind, 'tangent'); near(contact!.geometry.position!, 100);
    assert.equal(snapDrawingGuideToObjects(f.editor, { axis: 'x', position: -101 }, { x: -101, y: 4 }, true), null);
    const angle = 30 * Math.PI / 180;
    const target = { x: 100 * Math.cos(angle), y: -100 * Math.sin(angle) };
    const pivot = { x: target.x - 90 * Math.sin(angle), y: target.y - 90 * Math.cos(angle) };
    const result = snapDrawingGuideToObjects(f.editor, { axis: 'angle', pivot, angle: 0 },
      { x: target.x + 2, y: target.y - 3 }, true, true)!;
    assert.equal(result.snap.kind, 'tangent'); near(result.snap.point.x, target.x); near(result.snap.point.y, target.y);
    assert.deepEqual(result.geometry.pivot, pivot); near(signedDistance(result.geometry, target), 0);
  });

  it('snaps to the rendered body and directional tangency of a native spline between handles', () => {
    const f = fixture();
    const spline = new CubicSpline2d({ points: [new Vec(0, 0), new Vec(130, 100), new Vec(260, 0)] });
    f.editor.createShape({ id: 'shape:spline', type: 'line', x: 35, y: 50, props: { spline: 'cubic' } });
    f.editor.getShapeGeometry = () => spline;
    const { a, b, c, d } = spline.segments[0];
    const t = .7, u = 1-t, contact = cubicAt([a,b,c,d], t);
    const dx = u*u*(b.x-a.x)+2*u*t*(c.x-b.x)+t*t*(d.x-c.x);
    const dy = u*u*(b.y-a.y)+2*u*t*(c.y-b.y)+t*t*(d.y-c.y);
    const point = { x: 35+contact.x, y: 50+contact.y };
    const geometry = { axis: 'angle' as const, pivot: { x: point.x+3, y: point.y+1 }, angle: -Math.atan2(dy, dx)*180/Math.PI };
    const result = snapDrawingGuideToObjects(f.editor, geometry, geometry.pivot, true)!;
    assert.equal(result.snap.kind, 'tangent'); near(result.snap.point.x, point.x); near(result.snap.point.y, point.y);
    f.editor.updatePage({ meta: { omsCadSnap: { tangent: false } } });
    assert.equal(snapDrawingGuideToObjects(f.editor, geometry, geometry.pivot, true)?.snap.kind, 'nearest');
  });

  it('rotates through the snapped endpoint while keeping the chosen pivot fixed', () => {
    const f = target();
    const geometry: DrawingGuideGeometry = { axis: 'angle', pivot: { x: 100, y: 100 }, angle: 0 };
    const result = snapDrawingGuideToObjects(f.editor, geometry, { x: 162, y: 42 }, true, true);
    assert.ok(result && result.geometry.axis === 'angle');
    assert.deepEqual(result.geometry.pivot, geometry.pivot);
    near(result.geometry.angle, Math.atan2(55, 60) * 180 / Math.PI);
  });

  it('honors explicit bypass, target options and zoom without snapping back to the old guide', () => {
    const f = target();
    f.editor.updatePage({ meta: { omsGuides: { version: 1, visible: true, locked: false, guides: [
      { id: 'guide:old', axis: 'x', position: 156, visible: true, locked: false },
    ] } } });
    const geometry: DrawingGuideGeometry = { axis: 'x', position: 155 };
    assert.equal(snapDrawingGuideToObjects(f.editor, geometry, { x: 155, y: 45 }, false), null);
    assert.equal(snapDrawingGuideToObjects(f.editor, geometry, { x: 155, y: 45 }, true)?.geometry.position, 160);
    f.state.zoom = 2;
    assert.equal(snapDrawingGuideToObjects(f.editor, geometry, { x: 155, y: 45 }, true), null, '5 page units is 10 screen pixels at 2×');
    f.state.zoom = 1;
    f.editor.updatePage({ meta: { ...f.editor.getCurrentPage().meta, omsCadSnap: { objects: false } } });
    assert.equal(snapDrawingGuideToObjects(f.editor, geometry, { x: 155, y: 45 }, true), null);
  });
});
