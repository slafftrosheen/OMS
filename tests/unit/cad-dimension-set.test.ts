import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { DEFAULT_CAD_SETTINGS, CAD_MAX_COORDINATE, unitLengthToCanvas } from '../../src/lib/components/canvas/cad-settings';
import { relinkCadDimension } from '../../src/lib/components/canvas/cad-geometry';
import { createCadDimensionSet } from '../../src/lib/components/canvas/cad-dimension-set';
import { CAD_DIMENSION_SOURCE_LIMIT, resolveDimensionLink } from '../../src/lib/components/canvas/cad-dimension-links';
import { DEFAULT_CAD_DIMENSION_DEFAULTS } from '../../src/lib/components/canvas/cad-dimension-defaults';

const settings = { ...DEFAULT_CAD_SETTINGS, scale: 2, unit: 'in' as const };
function setup() {
  const h = fixture(), { editor } = h;
  editor.updatePage({ meta: { omsCad: settings } });
  editor.createShape({ id: 'shape:source', type: 'geo', x: 10, y: 30, props: { w: 70, h: 40 } });
  editor.setSelectedShapes(['shape:source']);
  return h;
}

describe('overall selection dimensions', () => {
  it('creates a linked pair in one transaction using the view defaults and original edge convention', () => {
    const { editor, state, marks, shapes } = setup();
    state.zoom = 2;
    assert.ok(createCadDimensionSet(editor, settings, 'bottomLeft'));
    const [width, height] = editor.getSelectedShapes();
    assert.deepEqual(width.props.link, { kind: 'horizontal', sourceIds: ['shape:source'] });
    assert.deepEqual(height.props.link, { kind: 'vertical', sourceIds: ['shape:source'] });
    assert.deepEqual([width.props.offset, height.props.offset, height.props.decorationScale], [15, -15, .5]);
    assert.equal(marks.length, 2);
    editor.bailToMark(marks[0].id);
    assert.deepEqual(editor.getSelectedShapeIds(), ['shape:source']);
    assert.equal(shapes.size, 1);
  });

  it('follows all four edges when a second source moves, preserving the physical style and override', () => {
    const { editor } = setup();
    const defaults = { ...DEFAULT_CAD_DIMENSION_DEFAULTS, mode: 'physical', offsetMm: -10, precision: 3, marker: 'arrow', showUnit: false };
    editor.updatePage({ meta: { omsCad: settings, omsDimensionDefaults: defaults } });
    editor.createShape({ id: 'shape:other', type: 'geo', x: 100, y: 0, props: { w: 80, h: 30 } });
    editor.setSelectedShapes(['shape:source', 'shape:other']);
    assert.ok(createCadDimensionSet(editor, settings, 'allSides', true, .5));
    const dimensions = editor.getSelectedShapes(), gap = unitLengthToCanvas(.5, settings);
    assert.deepEqual(dimensions.map((s: any) => s.props.offset), [gap, -gap, -gap, gap]);
    for (const { props } of dimensions) assert.deepEqual([props.precision, props.marker, props.showUnit], [3, 'arrow', false]);
    assert.deepEqual(editor.getCurrentPage().meta.omsDimensionDefaults, defaults);
    editor.updateShape({ id: 'shape:other', x: 140, y: -50 });
    const endpoints = dimensions.map((s: any) => resolveDimensionLink(editor, JSON.parse(JSON.stringify(s.props.link)), editor.getCurrentPageId()));
    assert.deepEqual(endpoints, [
      { start: { x: 10, y: 70 }, end: { x: 220, y: 70 } },
      { start: { x: 10, y: 70 }, end: { x: 10, y: -50 } },
      { start: { x: 10, y: -50 }, end: { x: 220, y: -50 } },
      { start: { x: 220, y: 70 }, end: { x: 220, y: -50 } },
    ]);
  });

  it('retains the top or right witness edge when relinking to another part on the same axis', () => {
    const { editor } = setup();
    assert.ok(createCadDimensionSet(editor, settings, 'topRight'));
    const dimensions = editor.getSelectedShapes();
    editor.createShape({ id: 'shape:other', type: 'geo', x: 100, y: 120, props: { w: 80, h: 30 } });
    for (const shape of dimensions) {
      editor.setSelectedShapes([shape.id, 'shape:other']);
      assert.ok(relinkCadDimension(editor, shape.props.link.kind));
      const next = editor.getShape(shape.id);
      assert.deepEqual(next.props.link, { kind: shape.props.link.kind, sourceIds: ['shape:other'], oppositeEdge: true });
      assert.deepEqual([next.x, next.y], shape.props.link.kind === 'horizontal' ? [100, 120] : [180, 150]);
    }
  });

  it('uses the magnitude of the signed physical offset and preflights the outer annotation bounds', () => {
    const { editor, shapes } = setup();
    const defaults = { ...DEFAULT_CAD_DIMENSION_DEFAULTS, mode: 'physical', offsetMm: -12 };
    editor.updatePage({ meta: { omsCad: settings, omsDimensionDefaults: defaults } });
    editor.updateShape({ id: 'shape:source', x: CAD_MAX_COORDINATE - 72 });
    assert.equal(createCadDimensionSet(editor, settings, 'topRight'), false);
    assert.equal(shapes.size, 1);
    editor.updateShape({ id: 'shape:source', x: 10 });
    assert.ok(createCadDimensionSet(editor, settings, 'topRight'));
    const [top, right] = editor.getSelectedShapes();
    assert.ok(Math.abs(top.props.offset + unitLengthToCanvas(12 / 25.4, settings)) < 1e-8);
    assert.equal(right.props.offset, -top.props.offset);
  });

  it('supports independent, unlinked measurements of a transformed selection', () => {
    const { editor } = setup();
    editor.updateShape({ id: 'shape:source', rotation: Math.PI / 2 });
    assert.ok(createCadDimensionSet(editor, settings, 'topRight', false));
    const [width, height] = editor.getSelectedShapes();
    assert.ok(!width.props.link && !height.props.link);
    assert.ok(Math.abs(width.props.endX - 40) < 1e-8 && Math.abs(height.props.endY + 70) < 1e-8);
    assert.ok(Math.abs(width.y - 30) < 1e-8 && Math.abs(height.x - 10) < 1e-8);
  });

  it('rejects invalid gaps, stale units, locked or flat artwork, and insufficient page capacity before writing', () => {
    const { editor, marks, shapes } = setup();
    for (const gap of [-1, NaN, Infinity, CAD_MAX_COORDINATE])
      assert.equal(createCadDimensionSet(editor, settings, 'bottomRight', true, gap), false);
    assert.equal(createCadDimensionSet(editor, DEFAULT_CAD_SETTINGS, 'bottomRight'), false);
    editor.updateShape({ id: 'shape:source', isLocked: true });
    assert.equal(createCadDimensionSet(editor, settings, 'bottomRight'), false);
    editor.updateShape({ id: 'shape:source', isLocked: false, props: { h: 0 } });
    assert.equal(createCadDimensionSet(editor, settings, 'topLeft'), false);
    editor.updateShape({ id: 'shape:source', props: { h: 20 } });
    editor.options.maxShapesPerPage = 4;
    assert.equal(createCadDimensionSet(editor, settings, 'allSides'), false);
    assert.equal(marks.length, 0);
    assert.equal(shapes.size, 1);
  });

  it('enforces the source cap for linked sets and excludes order forms', () => {
    const { editor, shapes } = setup();
    editor.createShape({ id: 'shape:form', type: 'order-details', props: {} });
    editor.setSelectedShapes([...shapes.keys()]);
    assert.equal(createCadDimensionSet(editor, settings, 'bottomRight', false), false);
    editor.deleteShapes(['shape:form']);
    for (let i = 0; i < CAD_DIMENSION_SOURCE_LIMIT; i++)
      editor.createShape({ id: `shape:s${i}`, type: 'geo', props: { w: 5, h: 10 } });
    editor.setSelectedShapes([...shapes.keys()]);
    assert.equal(createCadDimensionSet(editor, settings, 'topLeft'), false);
    assert.ok(createCadDimensionSet(editor, settings, 'topLeft', false));
  });

  it('restores the original drawing when the complete dimension set exceeds the save limit', () => {
    const { editor, shapes } = setup();
    editor.store = { getStoreSnapshot: () => 'x'.repeat(1_900_000) };
    assert.equal(createCadDimensionSet(editor, settings, 'allSides'), false);
    assert.deepEqual([...shapes.keys()], ['shape:source']);
    assert.deepEqual(editor.getSelectedShapeIds(), ['shape:source']);
  });

  it('rolls back the first dimension and restores selection when the second write is refused', () => {
    const { editor, shapes, marks } = setup();
    const create = editor.createShape;
    editor.createShape = (shape: any) => { if (shape.props.link.kind === 'horizontal') create(shape); };
    assert.equal(createCadDimensionSet(editor, settings, 'bottomRight'), false);
    assert.deepEqual([...shapes.keys()], ['shape:source']);
    assert.deepEqual(editor.getSelectedShapeIds(), ['shape:source']);
    assert.equal(marks.length, 0);
  });
});
