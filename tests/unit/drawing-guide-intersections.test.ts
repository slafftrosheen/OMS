import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { fixture } from '../helpers/cad-editor';
import { nodeAt } from '../../src/lib/components/canvas/cad-curves';
import { CAD_MAX_COORDINATE } from '../../src/lib/components/canvas/cad-settings';
import { findCadSnap, type CadSnapResult } from '../../src/lib/components/canvas/cad-snap';
import { setCadSnapSuppressed } from '../../src/lib/components/canvas/cad-snap-settings';
import { drawingGuidesFromSelection } from '../../src/lib/components/canvas/drawing-guide-construction';
import type { DrawingGuideGeometry } from '../../src/lib/components/canvas/drawing-guides';

function setup(guide: DrawingGuideGeometry) {
  const f = fixture();
  f.state.snap = true;
  f.editor.updatePage({ meta: {
    omsCadSnap: { endpoints: false, centers: false, midpoints: false, quadrants: false, grid: false, page: false },
    omsGuides: { version: 1, visible: false, locked: true,
      guides: [{ ...guide, id: 'guide:one', visible: false, locked: true }] },
  } });
  return f;
}

function crossing(hit: CadSnapResult | null, x: number, y: number) {
  assert.ok(hit && hit.kind === 'intersections', JSON.stringify(hit));
  assert.ok(Math.hypot(hit.point.x - x, hit.point.y - y) < 1e-7, JSON.stringify(hit.point));
}

describe('Artwork crossing an infinite guideline', () => {
  const diagonal = { axis: 'angle' as const, angle: 45, pivot: { x: 0, y: 150 } };
  const point = { x: 103, y: 48 };
  function withEdge() {
    const f = setup(diagonal);
    f.editor.createShape({ id: 'shape:edge', type: 'cad-path', y: 50,
      props: { closed: false, points: [{ x: 0, y: 0 }, { x: 160, y: 0 }] } });
    return f;
  }

  it('prefers the crossing to a closer projection, including hidden and locked guides', () => {
    const { editor, state } = withEdge();
    crossing(findCadSnap(editor, point, null), 100, 50);
    state.zoom = 3;
    assert.equal(findCadSnap(editor, point, null)?.kind, 'guidelines');
    state.zoom = 1;
    editor.updateShape({ id: 'shape:edge', props: { points: [{ x: 0, y: 0 }, { x: 99, y: 0 }] } });
    assert.equal(findCadSnap(editor, point, null)?.kind, 'guidelines', 'finite edges do not extend');
  });

  it('respects object, guide and intersection switches, exclusions, Ctrl and Q', () => {
    const { editor } = withEdge();
    for (const settings of [{ objects: false }, { intersections: false }]) {
      assert.equal(findCadSnap(editor, point, null, null, { settings })?.kind, 'guidelines');
    }
    assert.equal(findCadSnap(editor, point, null, null, { settings: { guidelines: false } })?.kind, 'nearest');
    assert.equal(findCadSnap(editor, point, editor.getShape('shape:edge').id)?.kind, 'guidelines');
    editor.inputs.ctrlKey = true;
    assert.equal(findCadSnap(editor, point, null), null);
    editor.inputs.ctrlKey = false;
    setCadSnapSuppressed(editor, true);
    assert.equal(findCadSnap(editor, point, null), null);
  });

  it('limits a pivot to its own line even with a closer object intersection', () => {
    const { editor } = withEdge();
    editor.createShape({ id: 'shape:other', type: 'cad-path', x: 104,
      props: { closed: false, points: [{ x: 0, y: 49 }, { x: 0, y: 80 }] } });
    const pivot = { x: 103, y: 47 };
    crossing(findCadSnap(editor, pivot, null), 104, 50);
    crossing(findCadSnap(editor, pivot, null, null, { pivotGuide: diagonal }), 100, 50);
    editor.deleteShapes(['shape:edge']);
    assert.equal(findCadSnap(editor, pivot, null, null, { pivotGuide: diagonal }), null);
  });

  it('filters ellipse crossings by arc sweep and supports guides near the CAD limit', () => {
    const { editor } = setup({ axis: 'x', position: 30 });
    editor.createShape({ id: 'shape:arc', type: 'cad-arc',
      props: { radius: 50, radiusY: 50, startAngle: 0, endAngle: 90 } });
    crossing(findCadSnap(editor, { x: 31, y: -38 }, null), 30, -40);
    assert.equal(findCadSnap(editor, { x: 31, y: 38 }, null)?.kind, 'guidelines');
    const y = CAD_MAX_COORDINATE - 42;
    editor.updateShape({ id: 'shape:arc', y, props: { startAngle: 270, endAngle: 360 } });
    crossing(findCadSnap(editor, { x: 31, y: y + 38 }, null), 30, y + 40);
  });

  it('intersects the original cubic in a rotated group', () => {
    const { editor } = setup({ axis: 'y', position: 100 });
    editor.createShape({ id: 'shape:parent', type: 'group', x: 200, y: 50, rotation: Math.PI / 2 });
    editor.createShape({ id: 'shape:curve', type: 'cad-bezier', parentId: 'shape:parent',
      props: { contours: [{ closed: false, nodes: [{ ...nodeAt({ x: 0, y: 0 }), outY: 100 },
        { ...nodeAt({ x: 100, y: 0 }), inY: 100 }] }] } });
    crossing(findCadSnap(editor, { x: 123, y: 101 }, null), 125, 100);
  });
});

it('Along Path follows case-sensitive native point indices regardless of insertion order', () => {
  const { editor } = fixture();
  editor.createShape({ id: 'shape:line', type: 'line', x: 10, y: 20, props: { spline: 'line', points: {
    aa: { index: 'aa', x: 50, y: 50 }, aA: { index: 'aA', x: 0, y: 0 },
  } } });
  editor.setSelectedShapes(['shape:line']);
  assert.deepEqual(drawingGuidesFromSelection(editor).alongPath, { axis: 'angle', pivot: { x: 10, y: 20 }, angle: -45 });
});
