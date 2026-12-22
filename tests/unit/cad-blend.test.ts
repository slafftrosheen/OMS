import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { blendFractions, MAX_BLEND_STEPS, type BlendOptions } from '../../src/lib/components/canvas/cad-blend';
import { buildCadDxf } from '../../src/lib/components/canvas/cad-dxf';
import { nodeAt } from '../../src/lib/components/canvas/cad-curves';
import { applyCadPlan } from '../../src/lib/components/canvas/cad-plans';
import { VECTOR_DEFAULT_PAINT } from '../../src/lib/components/canvas/cad-paint';
import { DEFAULT_CAD_SETTINGS } from '../../src/lib/components/canvas/cad-settings';
import { prepareCadShaping } from '../../src/lib/components/canvas/cad-shaping';

const options = { operation: 'blend' as const, toleranceMm: .02, join: 'round' as const, offset: 0, keepSources: false };
const plan = (editor: any, blend: BlendOptions) => prepareCadShaping(editor, DEFAULT_CAD_SETTINGS, { ...options, blend });
const pair = () => {
  const result = fixture(), { editor } = result;
  for (const [i, id] of ['shape:a', 'shape:b'].entries()) {
    editor.createShape({ id, type: 'cad-bezier', x: i * 120, y: i * 60, opacity: i ? .5 : 1,
      props: { contours: [{ closed: false, nodes: [{ ...nodeAt({ x: 0, y: 0 }), outY: i ? -12 : -4 },
        { ...nodeAt({ x: 50, y: 0 }), inX: i ? -30 : -10 }] }] },
      meta: { omsVectorPaint: { ...VECTOR_DEFAULT_PAINT, strokeWidth: 1 + i * 2, stroke: i ? '#0000ff' : '#ff0000' },
        omsProductionLayer: 'cut', omsObjectName: 'Source', privateSourceData: i } });
  }
  editor.setSelectedShapes(['shape:a', 'shape:b']);
  return result;
};

describe('Blend between selected paths', () => {
  it('places exact single steps and accelerates a series in either direction without copying the endpoints', () => {
    assert.deepEqual(blendFractions({ count: 1, position: 37.5 }), [.375]);
    assert.deepEqual(blendFractions({ count: 3 }), [.25, .5, .75]);
    assert.deepEqual(blendFractions({ count: 3, spacing: 'first' }), [.0625, .25, .5625]);
    assert.deepEqual(blendFractions({ count: 3, spacing: 'second' }), [.4375, .75, .9375]);
    for (const count of [NaN, 0, -1, 1.5, MAX_BLEND_STEPS + 1]) assert.throws(() => blendFractions({ count }), /geometry/);
    for (const position of [NaN, 0, 100]) assert.throws(() => blendFractions({ count: 1, position }), /geometry/);
  });

  it('interpolates cubic controls, stroke, weight and opacity in the shared parent without copying source identities', () => {
    const { editor, shapes, marks } = pair(), before = structuredClone([...shapes.values()]);
    const result = plan(editor, { count: 3, group: false });
    assert.equal(result.groupResult, false);
    assert.deepEqual(result.removeIds, []);
    assert.deepEqual(result.contours.map(c => c.nodes[0].x), [30, 60, 90]);
    assert.deepEqual(result.contours.map(c => c.nodes[0].outY), [-6, -8, -10]);
    assert.deepEqual(result.contours.map(c => c.nodes[1].inX), [-15, -20, -25]);
    assert.deepEqual(result.shapes!.map(s => s.meta!.omsVectorPaint.stroke), ['#bf0040', '#800080', '#4000bf']);
    assert.equal(result.shapes![1].meta!.omsVectorPaint.strokeWidth, 2);
    assert.equal(result.shapes![1].opacity, .75);
    assert.equal(result.shapes![1].meta!.omsProductionLayer, 'cut');
    assert.equal(result.shapes![1].meta!.privateSourceData, undefined);
    assert.equal(applyCadPlan(editor, result), true);
    assert.equal(editor.getSelectedShapes().length, 3);
    const dxf = buildCadDxf(editor, 'selected', DEFAULT_CAD_SETTINGS);
    assert.deepEqual(dxf.omitted, []);
    assert.equal(dxf.text.split(/\r?\n/).filter(line => line === 'SPLINE').length, 3);
    assert.deepEqual([...shapes.values()].slice(0, 2), before);
    assert.equal(marks.length, 2);
    editor.bailToMark(marks[0].id);
    assert.deepEqual([...shapes.values()], before);
  });

  it('swaps the displayed roles without changing selection or stacking', () => {
    const { editor } = pair();
    const result = plan(editor, { count: 1, position: 25, swap: true, mixColors: false });
    assert.equal(result.contours[0].nodes[0].x, 90);
    assert.equal(result.shapes![0].meta!.omsVectorPaint.stroke, '#ff0000');
    assert.equal(result.placement?.aboveId, 'shape:b');
    assert.deepEqual(editor.getSelectedShapeIds(), ['shape:a', 'shape:b']);
  });

  it('creates native circles between rotated sources of different sizes in a rotated group', () => {
    const { editor, only } = fixture();
    editor.createShape({ type: 'group', id: 'shape:g', x: 230, y: -70, rotation: .4 });
    for (const [i, id] of ['shape:a', 'shape:b'].entries()) {
      const r = i ? 30 : 10, angle = i ? 1.4 : -.5;
      editor.createShape({ id, type: 'cad-ellipse', parentId: 'shape:g', rotation: angle,
        x: i * 200 - (Math.cos(angle) - Math.sin(angle)) * r, y: 40 - (Math.cos(angle) + Math.sin(angle)) * r,
        props: { w: 2 * r, h: 2 * r } });
    }
    editor.setSelectedShapes(['shape:a', 'shape:b']);
    const result = plan(editor, { count: 1, position: 25 });
    assert.equal(result.groupResult, false);
    assert.equal(applyCadPlan(editor, result), true);
    const shape = only();
    assert.equal(shape.type, 'cad-ellipse');
    assert.equal(shape.parentId, 'shape:g');
    assert.equal(shape.props.w, 30);
    assert.equal(shape.props.h, 30);
    const dxf = buildCadDxf(editor, 'selected', DEFAULT_CAD_SETTINGS);
    assert.deepEqual(dxf.omitted, []);
    assert.equal(dxf.text.split(/\r?\n/).filter(line => line === 'CIRCLE').length, 1);
    assert.ok(Math.abs(shape.x - 35) < 1e-8 && Math.abs(shape.y - 25) < 1e-8);
    const centre = editor.getShapePageTransform(shape).applyToPoint({ x: 15, y: 15 });
    for (const p of result.contours[0].nodes) assert.ok(Math.abs(Math.hypot(p.x - centre.x, p.y - centre.y) - 15) < 1e-7);
  });

  it('matches opposite winding, shifts the seam and fades an absent fill without darkening it', () => {
    const { editor } = pair();
    const nodes = [[0, 0], [20, 0], [20, 10], [0, 10]].map(([x, y]) => nodeAt({ x, y }));
    for (const [i, id] of ['shape:a', 'shape:b'].entries()) {
      editor.updateShape({ id, type: 'cad-bezier', props: { contours: [{ closed: true, nodes: i ? [...nodes].reverse() : nodes }] },
        meta: { omsVectorPaint: { ...VECTOR_DEFAULT_PAINT, fill: i ? '#0033ff' : 'none' } } });
    }
    const result = plan(editor, { count: 3 });
    assert.equal(result.groupResult, true);
    assert.equal(result.contours[0].closed, true);
    assert.deepEqual(result.contours[0].nodes[0], nodeAt({ x: 30, y: 15 }));
    assert.equal(result.shapes![0].meta!.omsVectorPaint.fill, '#0033ff');
    assert.equal(result.shapes![0].meta!.omsVectorPaint.fillOpacity, .25);
    assert.equal(result.shapes![0].aboveSourceId, undefined);
  });

  it('matches unequal open paths once, preserving the ends and reporting sampled results', () => {
    const { editor } = pair();
    editor.updateShape({ id: 'shape:b', type: 'cad-bezier', props: { contours: [{ closed: false,
      nodes: [50, 30, 0].map(x => nodeAt({ x, y: 0 })) }] } });
    const result = plan(editor, { count: 3 });
    assert.deepEqual(result.warnings, ['midline-sampled']);
    assert.deepEqual(result.contours.map(c => [c.nodes[0].x, c.nodes.at(-1)!.x]), [[30, 80], [60, 110], [90, 140]]);
  });

  it('refuses incompatible mixed strokes and permits an explicit copy of the second style', () => {
    const { editor } = pair();
    editor.updateShape({ id: 'shape:a', type: 'cad-bezier', meta: { omsVectorPaint: { ...VECTOR_DEFAULT_PAINT, hairline: true } } });
    assert.throws(() => plan(editor, { count: 2 }), /blend-style/);
    const result = plan(editor, { count: 2, mixColors: false });
    assert.ok(result.shapes!.every(s => s.meta!.omsVectorPaint.stroke === '#0000ff' && s.opacity === .5));
  });

  it('rejects coincident geometry, unmatched topology, excessive nodes and order form descendants', () => {
    const { editor, shapes } = pair(), props = shapes.get('shape:a').props;
    editor.updateShape({ id: 'shape:b', type: 'cad-bezier', x: 0, y: 0, props });
    assert.throws(() => plan(editor, { count: 3 }), /blend-coincident/);
    editor.updateShape({ id: 'shape:b', type: 'cad-bezier', props: { contours: [{ ...props.contours[0], closed: true }] } });
    assert.throws(() => plan(editor, { count: 3 }), /blend-pair/);
    const nodes = Array.from({ length: 400 }, (_, x) => nodeAt({ x, y: 0 }));
    for (const id of ['shape:a', 'shape:b'])
      editor.updateShape({ id, type: 'cad-bezier', y: id === 'shape:a' ? 0 : 20, props: { contours: [{ closed: false, nodes }] } });
    assert.throws(() => plan(editor, { count: MAX_BLEND_STEPS }), /limit/);
    editor.createShape({ id: 'shape:form', type: 'order-details' });
    editor.updateShape({ id: 'shape:a', type: 'cad-bezier', parentId: 'shape:form' });
    assert.throws(() => plan(editor, { count: 1 }), /locked/);
  });

  it('requires a current review, editable sources and capacity at commit time', () => {
    const { editor, state, shapes, marks } = pair(), result = plan(editor, { count: 3 });
    state.isReadonly = true;
    assert.equal(applyCadPlan(editor, result), false);
    state.isReadonly = false;
    editor.options.maxShapesPerPage = 5;
    assert.equal(applyCadPlan(editor, result), false);
    editor.options.maxShapesPerPage = 100;
    editor.setSelectedShapes(['shape:b', 'shape:a']);
    assert.equal(applyCadPlan(editor, result), false);
    assert.equal(shapes.size, 2);
    assert.equal(marks.length, 0);
  });
});
