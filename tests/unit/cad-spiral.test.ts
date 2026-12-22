import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { parametricShapeContours, prepareParametricShape } from '../../src/lib/components/canvas/cad-parametric-shapes';
import { CAD_CURVE_NODE_LIMIT, cubicAt, cubicPoints, validContours } from '../../src/lib/components/canvas/cad-curves';
import { applyCadPlan } from '../../src/lib/components/canvas/cad-plans';
import { canvasPointToCad, DEFAULT_CAD_SETTINGS, unitMm } from '../../src/lib/components/canvas/cad-settings';
import { buildCadDxf } from '../../src/lib/components/canvas/cad-dxf';

const options = { kind: 'spiral', width: 100, height: 100, centerX: 0, centerY: 0, rotation: 0, corner: 'sharp',
  turns: 3, winding: 'ccw', startRatio: 0, growth: 0 } as const;
const near = (a: number, b: number, tolerance = 1e-8) => assert.ok(Math.abs(a - b) <= tolerance, a + ' != ' + b);

describe('Spiral construction', () => {
  it('starts on the chosen radius and respects the winding, rotation and fractional final turn', () => {
    for (const winding of ['cw', 'ccw'] as const) {
      const [curve] = parametricShapeContours({ ...options, turns: 2.25, height: 60, centerX: 20, centerY: -10,
        winding, rotation: 90, startRatio: .2 });
      assert.equal(curve.closed, false);
      assert.ok(validContours([curve]));
      const first = curve.nodes[0], last = curve.nodes.at(-1)!;
      near(first.x, 20); near(first.y, 0);
      near(last.x, winding === 'cw' ? 50 : -10); near(last.y, -10);
      near(first.inX, 0); near(first.inY, 0); near(last.outX, 0); near(last.outY, 0);
      assert.ok(curve.nodes.slice(1, -1).every(n => n.mode === 'symmetric' &&
        Math.hypot(n.inX + n.outX, n.inY + n.outY) < 1e-10));
    }
  });

  it('maintains the chosen pitch ratio per full turn and reaches the requested outer radius', () => {
    for (const growth of [0, .01, .25, 1]) {
      const [curve] = parametricShapeContours({ ...options, growth });
      const perTurn = (curve.nodes.length - 1) / options.turns;
      assert.ok(Number.isInteger(perTurn));
      const [a, b, c, d] = [0, 1, 2, 3].map(i => curve.nodes[i * perTurn].x);
      near(a, 0); near(d, 50);
      near((c - b) / (b - a), 1 + growth);
      near((d - c) / (c - b), 1 + growth);
    }
  });

  it('bounds cubic error in physical units on elliptical spirals at multiple scales and origins', () => {
    const { editor } = fixture();
    for (const unit of ['mm', 'cm', 'm', 'in'] as const) for (const scale of [.5, 5]) {
      const settings = { ...DEFAULT_CAD_SETTINGS, originX: 400, originY: -780, scale, unit };
      const mm = unitMm(unit), turns = 4.37;
      for (const growth of [0, .5]) {
        const plan = prepareParametricShape(editor, settings, { ...options, growth, turns, startRatio: .15,
          centerX: 15 / mm, centerY: 22 / mm, width: 2500 / mm, height: 600 / mm });
        const { nodes } = plan.contours[0];
        assert.ok(nodes.length <= CAD_CURVE_NODE_LIMIT);
        for (let i = 0; i + 1 < nodes.length; i++) {
          const points = cubicPoints(nodes[i], nodes[i + 1]);
          for (const t of [.125, .25, .5, .75, .875]) {
            const u = (i + t) / (nodes.length - 1), theta = u * turns * 2 * Math.PI;
            const r = .15 + .85 * (growth ? ((1 + growth) ** (turns * u) - 1) / ((1 + growth) ** turns - 1) : u);
            const p = canvasPointToCad(cubicAt(points, t), settings);
            assert.ok(Math.hypot(p.x * mm - 15 - r * 1250 * Math.cos(theta), p.y * mm - 22 - r * 300 * Math.sin(theta)) <= .005);
          }
        }
      }
    }
  });

  it('keeps the spacing of tightly packed fractional turns even below the usual drawing tolerance', () => {
    const turns = 34.375, radius = 3, startRatio = .99;
    const [{ nodes }] = parametricShapeContours({ ...options, turns, startRatio, width: radius * 2, height: radius * 2 });
    const pitch = radius * (1 - startRatio) / turns;
    for (let i = 0; i + 1 < nodes.length; i++) {
      const m = cubicAt(cubicPoints(nodes[i], nodes[i + 1]), .5);
      const r = radius * (startRatio + (1 - startRatio) * (i + .5) / (nodes.length - 1));
      near(Math.hypot(m.x, m.y), r, pitch / 8);
    }
  });

  it('refuses invalid spacing, collapsed radii, out-of-range points and oversized plans', () => {
    for (const patch of [{ turns: .1 }, { turns: 65 }, { turns: NaN }, { growth: -.1 }, { growth: .002 },
      { growth: 1.01 }, { startRatio: 1 }, { startRatio: Infinity }, { winding: 'wrong' }]) {
      assert.throws(() => parametricShapeContours({ ...options, ...patch } as any), /shape-spiral/);
    }
    const { editor, shapes } = fixture();
    for (const patch of [{ turns: 64, width: 1_000_000 }, { turns: 64, growth: 1 }])
      assert.throws(() => prepareParametricShape(editor, DEFAULT_CAD_SETTINGS, { ...options, ...patch }), /spiral-limit/);
    assert.throws(() => prepareParametricShape(editor, DEFAULT_CAD_SETTINGS, { ...options, centerX: 1e9 }), /geometry/);
    assert.equal(shapes.size, 0);
  });

  it('applies one editable open hairline with exact spline export and one undo after a fresh review', () => {
    const { editor, state, shapes, only, marks } = fixture();
    const plan = prepareParametricShape(editor, DEFAULT_CAD_SETTINGS, { ...options, growth: .25 });
    state.isReadonly = true;
    assert.equal(applyCadPlan(editor, plan), false);
    state.isReadonly = false;
    const page = editor.getCurrentPage();
    editor.updatePage({ id: page.id, meta: { changed: true } });
    assert.equal(applyCadPlan(editor, plan), false);
    assert.equal(shapes.size, 0);
    const fresh = prepareParametricShape(editor, DEFAULT_CAD_SETTINGS, { ...options, growth: .25 });
    assert.ok(applyCadPlan(editor, fresh));
    assert.equal(only().type, 'cad-bezier');
    assert.equal(only().meta.omsVectorPaint.hairline, true);
    assert.deepEqual(only().props.contours, fresh.contours);
    const dxf = buildCadDxf(editor, 'selected', DEFAULT_CAD_SETTINGS);
    assert.deepEqual(dxf.omitted, []);
    assert.equal(dxf.openContours, 1);
    assert.equal(dxf.text.split(/\r?\n/).filter(code => code === 'SPLINE').length, 1);
    assert.equal(marks.length, 2);
    editor.bailToMark(marks[0].id);
    assert.equal(shapes.size, 0);
  });
});
