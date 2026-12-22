import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { parametricShapeContours, prepareParametricShape } from '../../src/lib/components/canvas/cad-parametric-shapes';
import { validContours } from '../../src/lib/components/canvas/cad-curves';
import { DEFAULT_CAD_SETTINGS, canvasPointToCad } from '../../src/lib/components/canvas/cad-settings';
import { applyCadPlan } from '../../src/lib/components/canvas/cad-plans';

const options = { kind: 'polygon', points: 6, step: 2, innerRatio: 0.5, width: 100, height: 60,
  centerX: 0, centerY: 0, rotation: 0, corner: 'sharp', cornerSize: 2 } as const;
const contours = (patch: any = {}) => parametricShapeContours({ ...options, ...patch });
const near = (a: number, b: number, tolerance = 1e-8) => assert.ok(Math.abs(a - b) <= tolerance, a + ' != ' + b);
function fixture() {
  const shapes = new Map<string, any>(), state = { isReadonly: false }, page: any = { id: 'page:test', meta: {} };
  let selected: string[] = [];
  const history: any[] = [];
  const editor: any = {
    options: { maxShapesPerPage: 100 }, getCurrentPage: () => page, getCurrentPageId: () => page.id,
    getCurrentPageShapesSorted: () => [...shapes.values()], getCurrentPageShapeIds: () => new Set(shapes.keys()),
    getSelectedShapeIds: () => selected, getInstanceState: () => state, getShapeAndDescendantIds: (ids: any) => ids,
    getShape: (id: any) => shapes.get(id), complete() {}, setCurrentTool() {}, isShapeOrAncestorLocked: () => false,
    getBindingsInvolvingShape: () => [], createShape: (shape: any) => shapes.set(shape.id, shape),
    deleteShapes: (ids: any[]) => ids.forEach(id => shapes.delete(id)), setSelectedShapes: (ids: string[]) => { selected = ids; },
    mark: (id: string) => history.push({ id, shapes: structuredClone([...shapes.values()]), selected: [...selected] }), run: (fn: any) => fn(),
    bailToMark: (id: string) => { const h = history.find(h => h.id === id); shapes.clear(); h.shapes.forEach((s: any) => shapes.set(s.id, s)); selected = h.selected; }
  };
  return { editor, shapes, state, page, history };
}
describe('parametric polygon and star construction', () => {
  it('uses explicit center and outer ellipse dimensions, including odd-sided polygons', () => {
    const c = contours({ points: 3, centerX: 12, centerY: -8 })[0]; assert.equal(c.nodes.length, 3); assert.ok(validContours([c]));
    near(c.nodes[0].x, 12); near(c.nodes[0].y, 22);
    for (const p of c.nodes) near(((p.x - 12) / 50) ** 2 + ((p.y + 8) / 30) ** 2, 1);
    assert.ok(Math.max(...c.nodes.map(n => n.x)) - Math.min(...c.nodes.map(n => n.x)) < 100);
  });
  it('alternates simple-star outer and inner radii without adding zero-length tips', () => {
    const c = contours({ kind: 'star', points: 5, innerRatio: 0.3 })[0]; assert.equal(c.nodes.length, 10);
    c.nodes.forEach((p, i) => near(Math.hypot(p.x / 50, p.y / 30), i % 2 ? 0.3 : 1));
    assert.ok(validContours([c])); assert.throws(() => contours({ kind: 'star', innerRatio: 1 }), /shape-ratio/);
  });
  it('constructs complex-star skip cycles without losing vertices or duplicating paths', () => {
    for (const [points, step, count, length] of [[5, 2, 1, 5], [6, 2, 2, 3], [12, 4, 4, 3], [12, 5, 1, 12]]) {
      const c = contours({ kind: 'complex-star', points, step });
      assert.equal(c.length, count); c.forEach(path => { assert.equal(path.nodes.length, length); assert.equal(path.closed, true); });
      const vertices = c.flatMap(path => path.nodes); assert.equal(vertices.length, points);
      assert.equal(new Set(vertices.map(n => n.x.toFixed(8) + ',' + n.y.toFixed(8))).size, points);
      const original = contours({ points })[0].nodes;
      for (let i = 0; i < c[0].nodes.length; i++) { near(c[0].nodes[i].x, original[i * step % points].x); near(c[0].nodes[i].y, original[i * step % points].y); }
    }
  });
  it('rotates all paths around the design center using CAD counterclockwise angles', () => {
    const c = contours({ kind: 'complex-star', points: 6, rotation: 90, centerX: 20, centerY: 10 });
    near(c[0].nodes[0].x, -10); near(c[0].nodes[0].y, 10);
    assert.ok(validContours(c));
  });
  it('finishes convex polygon corners with measured chamfers or curved fillets', () => {
    const plain = contours({ points: 4 })[0];
    const chamfer = contours({ points: 4, corner: 'chamfer', cornerSize: 3 })[0];
    const fillet = contours({ points: 4, corner: 'fillet', cornerSize: 3 })[0];
    assert.equal(chamfer.nodes.length, 8); assert.ok(fillet.nodes.length >= 8);
    near(Math.hypot(chamfer.nodes[0].x - plain.nodes[0].x, chamfer.nodes[0].y - plain.nodes[0].y), 3);
    assert.ok(chamfer.nodes.every(n => n.inX === 0 && n.inY === 0 && n.outX === 0 && n.outY === 0));
    assert.ok(fillet.nodes.some(n => Math.hypot(n.inX, n.inY, n.outX, n.outY) > 0)); assert.ok(validContours([fillet]));
    assert.throws(() => contours({ corner: 'chamfer', cornerSize: 1000 }), /corner-size/);
    assert.throws(() => contours({ kind: 'star', corner: 'fillet' }), /shape-corner/);
  });
  it('rejects invalid geometry, nonfinite coordinates and ambiguous complex-star steps', () => {
    for (const width of [0, -1, NaN, Infinity]) assert.throws(() => contours({ width }), /shape-input/);
    for (const points of [2, 65, 5.5, NaN]) assert.throws(() => contours({ points }), /shape-input/);
    for (const step of [0, 1, 2.5, 3, NaN]) assert.throws(() => contours({ kind: 'complex-star', points: 6, step }), /shape-step/);
    for (const centerX of [NaN, Infinity]) assert.throws(() => contours({ centerX }), /shape-input/);
    assert.throws(() => contours({ rotation: 361 }), /shape-input/);
    assert.equal(contours({ kind: 'star', points: 64 })[0].nodes.length, 128);
  });
  it('preserves physical positions and size in all document units and scales', () => {
    const f = fixture();
    for (const unit of ['mm', 'cm', 'm', 'in'] as const) for (const scale of [0.1, 1, 10]) {
      const mm = { mm: 1, cm: 10, m: 1000, in: 25.4 }[unit], settings = { ...DEFAULT_CAD_SETTINGS, unit, scale, originX: 200, originY: -80 };
      const plan = prepareParametricShape(f.editor, settings, { ...options, points: 4, width: 100 / mm, height: 60 / mm, centerX: 20 / mm, centerY: -40 / mm });
      near(plan.widthMm, 100); near(plan.heightMm, 60);
      const first = canvasPointToCad(plan.contours[0].nodes[0], settings); near(first.x * mm, 20); near(first.y * mm, -10);
      assert.equal(f.shapes.size, 0);
    }
  });
  it('creates one editable curve with all complex-star contours and one undo boundary', () => {
    const f = fixture(), plan = prepareParametricShape(f.editor, DEFAULT_CAD_SETTINGS, { ...options, kind: 'complex-star' });
    f.state.isReadonly = true; assert.equal(applyCadPlan(f.editor, plan), false); f.state.isReadonly = false;
    f.page.meta.changed = true; assert.equal(applyCadPlan(f.editor, plan), false); delete f.page.meta.changed;
    assert.equal(applyCadPlan(f.editor, plan), true); assert.equal(f.shapes.size, 1);
    const shape = [...f.shapes.values()][0]; assert.equal(shape.type, 'cad-bezier'); assert.equal(shape.props.contours.length, 2);
    assert.deepEqual(shape.props.contours, plan.contours); assert.equal(f.history.length, 2);
    f.editor.bailToMark(f.history[0].id); assert.equal(f.shapes.size, 0);
  });
  it('rejects canvas, physical-size and page-capacity limits before creating artwork', () => {
    const f = fixture();
    assert.throws(() => prepareParametricShape(f.editor, DEFAULT_CAD_SETTINGS, { ...options, width: 1_000_001 }), /shape-input/);
    assert.throws(() => prepareParametricShape(f.editor, DEFAULT_CAD_SETTINGS, { ...options, centerX: 1e10 }), /geometry/);
    const plan = prepareParametricShape(f.editor, DEFAULT_CAD_SETTINGS, options);
    f.editor.options.maxShapesPerPage = 0; assert.equal(applyCadPlan(f.editor, plan), false); assert.equal(f.shapes.size, 0);
  });
});

describe('block arrows for signage', () => {
  const arrow = { kind: 'block-arrow', direction: 'right', corner: 'sharp', width: 150, height: 60,
    headLength: 40, shaftWidth: 24, centerX: 0, centerY: 0, rotation: 0 } as const;

  it('creates a single clockwise outline with exact head and shaft dimensions in every direction', () => {
    for (const [direction, x, y, heads] of [
      ['right', 75, 0, 1], ['left', -75, 0, 1], ['up', 0, 75, 1], ['down', 0, -75, 1],
      ['horizontal', 75, 0, 2], ['vertical', 0, 75, 2]
    ] as const) {
      const width = x ? 150 : 60, height = x ? 60 : 150;
      const paths = parametricShapeContours({ ...arrow, direction, width, height });
      assert.equal(paths.length, 1);
      const [{ nodes, closed }] = paths;
      assert.ok(closed && validContours(paths));
      assert.equal(nodes.length, heads === 2 ? 10 : 7);
      assert.equal(new Set(nodes.map(p => p.x + ',' + p.y)).size, nodes.length);
      near(nodes[0].x, x); near(nodes[0].y, y);
      if (heads === 2) { near(nodes[5].x, -x); near(nodes[5].y, -y); }
      near(Math.max(...nodes.map(p => p.x)) - Math.min(...nodes.map(p => p.x)), width);
      near(Math.max(...nodes.map(p => p.y)) - Math.min(...nodes.map(p => p.y)), height);
      near(Math.hypot(nodes[2].x - nodes[3].x, nodes[2].y - nodes[3].y), 150 - 40 * heads);
      const area = nodes.reduce((sum, p, i) => {
        const q = nodes[(i + 1) % nodes.length];
        return sum + (p.x * q.y - q.x * p.y) / 2;
      }, 0);
      near(area, -(24 * (150 - 40 * heads) + heads * 60 * 40 / 2));
    }
  });

  it('respects CAD angle, drawing origin, scale and document units', () => {
    const f = fixture();
    for (const [unit, mm] of [['mm', 1], ['cm', 10], ['m', 1000], ['in', 25.4]] as const) {
      const settings = { ...DEFAULT_CAD_SETTINGS, unit, scale: 5, originX: 120, originY: -330 };
      const plan = prepareParametricShape(f.editor, settings, { ...arrow, width: 150 / mm, height: 60 / mm,
        shaftWidth: 24 / mm, headLength: 40 / mm, rotation: 90, centerX: 20 / mm, centerY: -15 / mm });
      near(plan.widthMm, 60); near(plan.heightMm, 150);
      const tip = canvasPointToCad(plan.contours[0].nodes[0], settings);
      near(tip.x * mm, 20); near(tip.y * mm, 60);
    }
    assert.equal(f.shapes.size, 0);
  });

  it('rejects invalid directions, collapsed shoulders and overlapping heads', () => {
    for (const patch of [
      { direction: 'diagonal' }, { direction: 'horizontal', headLength: 75 }, { direction: 'vertical', headLength: 32 },
      { shaftWidth: 0 }, { shaftWidth: 60 }, { shaftWidth: NaN }, { headLength: 150 }, { headLength: -3 },
      { headLength: Infinity }, { corner: 'fillet' }, { rotation: -361 }
    ]) assert.throws(() => contours({ ...arrow, ...patch }), /shape-arrow/);
    const f = fixture();
    assert.throws(() => prepareParametricShape(f.editor, DEFAULT_CAD_SETTINGS, { ...arrow, shaftWidth: 60 - 1e-12 }), /shape-arrow/);
    assert.equal(f.shapes.size, 0);
  });

  it('rechecks the preview and creates one editable hairline curve with one undo', () => {
    const f = fixture(), plan = prepareParametricShape(f.editor, DEFAULT_CAD_SETTINGS, { ...arrow, direction: 'horizontal' });
    f.state.isReadonly = true; assert.equal(applyCadPlan(f.editor, plan), false); f.state.isReadonly = false;
    f.page.meta.changed = true; assert.equal(applyCadPlan(f.editor, plan), false); delete f.page.meta.changed;
    assert.equal(f.shapes.size, 0);
    assert.ok(applyCadPlan(f.editor, plan));
    const [shape] = f.shapes.values();
    assert.equal(shape.type, 'cad-bezier');
    assert.equal(shape.meta.omsVectorPaint.hairline, true);
    assert.deepEqual(shape.props.contours, plan.contours);
    assert.deepEqual(f.editor.getSelectedShapeIds(), [shape.id]);
    assert.equal(f.history.length, 2);
    f.editor.bailToMark(f.history[0].id);
    assert.equal(f.shapes.size, 0);
  });
});
