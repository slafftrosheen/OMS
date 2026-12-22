import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import type { TLShapeId } from '@tldraw/tldraw';
import { prepareSelectSame, applySelectSame, selectSameRevision, selectSameResults, type SelectSameFields } from '../../src/lib/components/canvas/drawing-select-same';
import { VECTOR_DEFAULT_PAINT } from '../../src/lib/components/canvas/cad-paint';

import { drawingCurveClosure, selectPageArtwork } from '../../src/lib/components/canvas/drawing-contour-selection';

const fields = (values: Partial<SelectSameFields>): SelectSameFields => ({ type: false, fill: false, outline: false, opacity: false, ...values });
function shape(id: string, type = 'geo', props: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): any {
  return { id, type, parentId: 'page:a', x: 0, y: 0, rotation: 0, opacity: 1, meta: {}, isLocked: false,
    props: { geo: 'rectangle', color: 'red', fill: 'solid', dash: 'draw', size: 'm', ...props }, ...extra };
}
function canvas(shapes: any[], selected = [shapes[0]?.id]) {
  const records = new Map(shapes.map(s => [s.id, structuredClone(s)]));
  let ids = [...selected], readonly = false, idle = true, page = 'page:a', rejectOnce = false;
  const editor: any = {
    getShape: (id: string) => records.get(id),
    getCurrentPageId: () => page,
    getCurrentPageShapesSorted: () => [...records.values()].filter(s => s.parentId !== 'page:b'),
    getSelectedShapeIds: () => [...ids], getInstanceState: () => ({ isReadonly: readonly }),
    isIn: () => idle,
    setSelectedShapes: (next: string[]) => { if (rejectOnce) { rejectOnce = false; ids = [next[0]]; } else ids = [...next]; },
  };
  return { editor, records, selection: () => [...ids], setSelection: (next: string[]) => { ids = [...next]; },
    setReadonly: () => { readonly = true; idle = false; }, busy: () => { idle = false; },
    page: () => { page = 'page:b'; }, reject: () => { rejectOnce = true; } };
}
function plan(editor: any, options: SelectSameFields) {
  const result = prepareSelectSame(editor, options);
  assert.equal(result.ok, true);
  return result.value;
}
const paintShape = (id: string, type = 'cad-bezier', paint: Record<string, unknown> = {}, props: Record<string, unknown> = {}) =>
  shape(id, type, { w: 100, h: 100, radius: 100, startAngle: 0, endAngle: 90, closed: true,
    points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }],
    contours: [{ closed: true, nodes: [{ x: 0, y: 0, inX: 0, inY: 0, outX: 0, outY: 0, mode: 'corner' },
      { x: 100, y: 0, inX: 0, inY: 0, outX: 0, outY: 0, mode: 'corner' },
      { x: 100, y: 100, inX: 0, inY: 0, outX: 0, outY: 0, mode: 'corner' }] }], ...props }, { meta: { omsVectorPaint: { ...structuredClone(VECTOR_DEFAULT_PAINT), fill: '#FF0000', ...paint } } });

describe('Select Same artwork', () => {
  it('matches geometric subtype and searches group members without selecting forms, files, frames or other pages', () => {
    const c = canvas([shape('source'), shape('rect'), shape('ellipse', 'geo', { geo: 'ellipse' }),
      shape('group', 'group'), shape('child', 'geo', {}, { parentId: 'group' }),
      shape('frame', 'frame'), shape('in-frame', 'geo', {}, { parentId: 'frame' }),
      shape('form', 'profile-7st'), shape('in-form', 'geo', {}, { parentId: 'form' }),
      shape('document', 'document'), shape('other', 'geo', {}, { parentId: 'page:b' })]);
    const p = plan(c.editor, fields({ type: true }));
    assert.deepEqual(p.ids, ['source', 'rect', 'child']);
    assert.equal(p.inspected, 4);
    assert.deepEqual(c.selection(), ['source']);
  });
  it('requires every checked native property and leaves text/font/geometry untouched', () => {
    const c = canvas([shape('source'), shape('same'), shape('blue', 'geo', { color: 'blue' }),
      shape('thin', 'geo', { size: 's' }), shape('faint', 'geo', {}, { opacity: 0.5 })]);
    const before = structuredClone([...c.records.values()]);
    const p = plan(c.editor, fields({ fill: true, outline: true, opacity: true }));
    assert.deepEqual(p.ids, ['source', 'same']);
    assert.deepEqual(applySelectSame(c.editor, p, 'replace'), { ok: true, value: 2 });
    assert.deepEqual([...c.records.values()], before);
  });
  it('permits read-only and locked artwork selection with no record or history mutation', () => {
    const c = canvas([shape('source'), shape('locked', 'geo', {}, { isLocked: true })]);
    c.setReadonly(); const revision = selectSameRevision(c.editor);
    assert.deepEqual(applySelectSame(c.editor, plan(c.editor, fields({ type: true })), 'replace'), { ok: true, value: 2 });
    assert.equal(selectSameRevision(c.editor), revision);
    assert.deepEqual(c.selection(), ['source', 'locked']);
  });
  it('compares CAD hex colors case-insensitively and separates CAD from native style tokens', () => {
    const c = canvas([paintShape('source'), paintShape('ellipse', 'cad-ellipse', { fill: '#ff0000' }),
      shape('native'), paintShape('blue', 'cad-bezier', { fill: '#0000ff' })]);
    assert.deepEqual(plan(c.editor, fields({ fill: true })).ids, ['source', 'ellipse']);
  });
  it('uses effective open-curve paint and exact CAD outline widths and dashes', () => {
    const c = canvas([paintShape('source', 'cad-arc', { strokeWidth: 3, dash: [4, 2] }),
      paintShape('path', 'cad-path', { fill: '#0000ff', strokeWidth: 3, dash: [4, 2] }, { closed: false }),
      paintShape('thin', 'cad-arc', { strokeWidth: 1, dash: [4, 2] }),
      paintShape('dash', 'cad-arc', { strokeWidth: 3, dash: [2, 2] })]);
    assert.deepEqual(plan(c.editor, fields({ fill: true, outline: true })).ids, ['source', 'path']);
  });
  it('matches device hairlines regardless of fallback width without matching an equal numeric stroke', () => {
    const c = canvas([paintShape('source', 'cad-path', { hairline: true, strokeWidth: .04 }),
      paintShape('hairline', 'cad-path', { hairline: true, strokeWidth: .02 }),
      paintShape('numeric', 'cad-path', { strokeWidth: .04 })]);
    assert.deepEqual(plan(c.editor, fields({ outline: true })).ids, ['source', 'hairline']);
  });
  it('matches the same gradient definition independent of property insertion order', () => {
    const gradient = { type: 'linear', matrix: [1, 0, 0, 1, 0, 0], start: [0, 0], end: [100, 0], r0: 0, r1: 1,
      stops: [{ offset: 0, color: '#ff0000' }, { offset: 1, color: '#0000ff' }] };
    const reversed = Object.fromEntries(Object.entries(gradient).reverse());
    const c = canvas([paintShape('source', 'cad-bezier', { gradient }),
      paintShape('same', 'cad-bezier', { gradient: reversed }),
      paintShape('other', 'cad-bezier', { gradient: { ...gradient, end: [200, 0] } })]);
    assert.deepEqual(plan(c.editor, fields({ fill: true })).ids, ['source', 'same']);
  });
  it('normalizes fitted gradient mapping across differently sized analytic shapes', () => {
    const gradient = { type: 'linear', matrix: [1, 0, 0, 1, 0, 0], start: [0, 0], end: [100, 0], r0: 0, r1: 1,
      stops: [{ offset: 0, color: '#ff0000' }, { offset: 1, color: '#0000ff' }] };
    const c = canvas([paintShape('source', 'cad-ellipse', { gradient }),
      paintShape('larger', 'cad-ellipse', { gradient: { ...gradient, matrix: [2, 0, 0, 3, 0, 0] } }, { w: 200, h: 300 }),
      paintShape('unaligned', 'cad-ellipse', { gradient }, { w: 200, h: 300 })]);
    assert.deepEqual(plan(c.editor, fields({ fill: true })).ids, ['source', 'larger']);
  });
  it('ignores inactive fill colors and hidden CAD outline attributes', () => {
    const c = canvas([paintShape('source', 'cad-ellipse', { fillOpacity: 0, strokeWidth: 0 }),
      paintShape('none', 'cad-ellipse', { fill: 'none', stroke: 'none', strokeWidth: 30 }),
      paintShape('visible', 'cad-ellipse')]);
    assert.deepEqual(plan(c.editor, fields({ fill: true, outline: true })).ids, ['source', 'none']);
    const n = canvas([shape('red', 'geo', { fill: 'none' }), shape('blue', 'geo', { fill: 'none', color: 'blue' })]);
    assert.deepEqual(plan(n.editor, fields({ fill: true })).ids, ['red', 'blue']);
  });
  it('rejects unsupported image/text criteria and an empty property set without clearing selection', () => {
    const image = canvas([shape('image', 'image'), shape('image2', 'image')]);
    assert.deepEqual(plan(image.editor, fields({ type: true })).ids, ['image', 'image2']);
    assert.deepEqual(prepareSelectSame(image.editor, fields({ fill: true })), { ok: false, error: 'unsupported' });
    assert.deepEqual(prepareSelectSame(image.editor, fields({})), { ok: false, error: 'fieldsRequired' });
    const text = canvas([shape('text', 'text')]);
    assert.deepEqual(prepareSelectSame(text.editor, fields({ outline: true })), { ok: false, error: 'unsupported' });
    assert.deepEqual(image.selection(), ['image']); assert.deepEqual(text.selection(), ['text']);
  });
  it('matches solid colour independently of appearance and ignores inactive paint', () => {
    const c = canvas([paintShape('source'), paintShape('faint', 'cad-ellipse', { fillOpacity: 0.1, fill: '#ff0000' }),
      paintShape('hidden', 'cad-bezier', { fillOpacity: 0 }), paintShape('open', 'cad-arc'),
      paintShape('gradient', 'cad-bezier', { gradient: {
        type: 'linear', matrix: [1, 0, 0, 1, 0, 0], start: [0, 0], end: [100, 0], r0: 0, r1: 1,
        stops: [{ offset: 0, color: '#ff0000' }, { offset: 1, color: '#0000ff' }]
      } })]);
    assert.deepEqual(plan(c.editor, fields({ fillColor: true })).ids, ['source', 'faint']);
    assert.deepEqual(plan(c.editor, fields({ fill: true })).ids, ['source']);
    c.setSelection(['gradient']);
    assert.deepEqual(prepareSelectSame(c.editor, fields({ fillColor: true })), { ok: false, error: 'unsupported' });
  });

  it('distinguishes spot names, exact process values and overprint despite identical RGB previews', () => {
    const alternate = { c: 0, m: 100, y: 100, k: 0 };
    const spot = { kind: 'spot', name: 'Red', tint: 100, alternate };
    const process = { kind: 'process', ...alternate };
    const sample = (id: string, ink: object) => paintShape(id, 'cad-bezier', { stroke: '#FF0000', strokeInk: ink, fillInk: ink });
    const c = canvas([sample('spot', spot), sample('renamed', { ...spot, name: 'RED' }),
      sample('overprint', { ...spot, overprint: true }), sample('process', process),
      sample('different', { ...process, m: 99.99 }), paintShape('rgb', 'cad-ellipse', { stroke: '#ff0000' })]);
    for (const key of ['fillColor', 'outlineColor'] as const) {
      assert.deepEqual(plan(c.editor, fields({ [key]: true })).ids, ['spot', 'overprint']);
    }
    for (const key of ['fill', 'outline'] as const) {
      assert.deepEqual(plan(c.editor, fields({ [key]: true })).ids, ['spot']);
    }
    c.setSelection(['process']);
    assert.deepEqual(plan(c.editor, fields({ fillColor: true })).ids, ['process']);
  });

  it('matches CAD width separately from colour, hairline, dashes and visibility', () => {
    const c = canvas([paintShape('source'), paintShape('blue', 'cad-path', { stroke: '#0000ff', dash: [4, 2] }),
      paintShape('different', 'cad-bezier', { strokeWidth: 1.00001 }),
      paintShape('hairline', 'cad-ellipse', { hairline: true }),
      paintShape('hidden', 'cad-ellipse', { strokeOpacity: 0 }), shape('native')]);
    assert.deepEqual(plan(c.editor, fields({ outlineWidth: true })).ids, ['source', 'blue']);
    assert.deepEqual(plan(c.editor, fields({ outlineColor: true })).ids, ['source', 'different', 'hairline']);
    assert.deepEqual(plan(c.editor, fields({ outlineWidth: true, outlineColor: true })).ids, ['source']);
    c.setSelection(['hidden']);
    assert.deepEqual(prepareSelectSame(c.editor, fields({ outlineWidth: true })), { ok: false, error: 'unsupported' });
  });

  it('compares native style tokens and assigned production layers independently', () => {
    const cut = { meta: { omsProductionLayer: 'cut' } };
    const c = canvas([shape('reference', 'geo', {}, cut), shape('text', 'text', {}, cut),
      shape('thin', 'geo', { size: 's', fill: 'pattern' }), shape('blue', 'line', { color: 'blue' }),
      shape('image', 'image', {}, cut), shape('form', 'order-details', {}, cut)]);
    assert.deepEqual(plan(c.editor, fields({ layer: true })).ids, ['reference', 'text', 'image']);
    assert.deepEqual(plan(c.editor, fields({ fillColor: true })).ids, ['reference', 'text', 'thin']);
    assert.deepEqual(plan(c.editor, fields({ outlineColor: true })).ids, ['reference', 'thin']);
    assert.deepEqual(plan(c.editor, fields({ outlineWidth: true })).ids, ['reference', 'blue']);
    c.setSelection(['thin']);
    assert.deepEqual(plan(c.editor, fields({ layer: true })).ids, ['thin', 'blue']);
  });

  it('previews and refines a later selection in pick order with the reference excluded', () => {
    const c = canvas([shape('source'), shape('a'), shape('b'), shape('other', 'text')]);
    const p = plan(c.editor, fields({ type: true }));
    const current = ['other', 'b', 'source', 'a'];
    const expected = { replace: ['a', 'b'], add: current, subtract: ['other', 'source'], intersect: ['b', 'a'] };
    assert.deepEqual(selectSameResults(p, current as TLShapeId[], false), expected);
    c.setReadonly();
    for (const mode of ['replace', 'add', 'subtract', 'intersect'] as const) {
      c.setSelection(current);
      assert.deepEqual(applySelectSame(c.editor, p, mode, false), { ok: true, value: expected[mode].length });
      assert.deepEqual(c.selection(), expected[mode]);
    }
    c.setSelection(['a']);
    assert.deepEqual(applySelectSame(c.editor, p, 'subtract'), { ok: true, value: 0 });
    assert.deepEqual(c.selection(), []);
  });

  it('protects the current selection on exclusion with no matches and during read-only gestures', () => {
    const c = canvas([shape('source'), shape('other', 'text')]);
    const p = plan(c.editor, fields({ type: true }));
    c.setSelection(['other']);
    assert.deepEqual(applySelectSame(c.editor, p, 'replace', false), { ok: false, error: 'noMatches' });
    c.setReadonly(); c.editor.inputs = { isDragging: true };
    assert.deepEqual(applySelectSame(c.editor, p, 'intersect'), { ok: false, error: 'pickRequired' });
    assert.deepEqual(c.selection(), ['other']);
  });

  it('keeps the reviewed reference while adding matches to a later selection', () => {
    const c = canvas([shape('source'), shape('same'), shape('ellipse', 'geo', { geo: 'ellipse' })]);
    const p = plan(c.editor, fields({ type: true }));
    c.setSelection(['ellipse']);
    assert.deepEqual(applySelectSame(c.editor, p, 'add'), { ok: true, value: 3 });
    assert.deepEqual(c.selection(), ['ellipse', 'source', 'same']);
  });
  it('recomputes reviewed matches rather than trusting modified cached ids', () => {
    const c = canvas([shape('source'), shape('same'), shape('form', 'order-details')]);
    const p = plan(c.editor, fields({ type: true })); p.ids = ['form' as TLShapeId];
    assert.deepEqual(applySelectSame(c.editor, p, 'replace'), { ok: true, value: 2 });
    assert.deepEqual(c.selection(), ['source', 'same']);
  });
  it('rejects document and page changes with selection preserved', () => {
    const c = canvas([shape('source'), shape('same')]);
    const p = plan(c.editor, fields({ fill: true }));
    c.records.get('same').props.color = 'blue'; c.setSelection(['same']);
    assert.deepEqual(applySelectSame(c.editor, p, 'replace'), { ok: false, error: 'changed' });
    assert.deepEqual(c.selection(), ['same']);
    const p2 = plan(c.editor, fields({ type: true })); c.page();
    assert.deepEqual(applySelectSame(c.editor, p2, 'replace'), { ok: false, error: 'changed' });
    assert.deepEqual(c.selection(), ['same']);
  });
  it('refuses a live drawing gesture without completing or changing tools', () => {
    const c = canvas([shape('source'), shape('same')]);
    const p = plan(c.editor, fields({ type: true })); c.busy();
    assert.deepEqual(applySelectSame(c.editor, p, 'replace'), { ok: false, error: 'pickRequired' });
    assert.deepEqual(c.selection(), ['source']);
  });
  it('restores the previous selection if the editor rejects part of the result', () => {
    const c = canvas([shape('source'), shape('same'), shape('old', 'geo', { geo: 'ellipse' })]);
    const p = plan(c.editor, fields({ type: true })); c.setSelection(['old']); c.reject();
    assert.deepEqual(applySelectSame(c.editor, p, 'replace'), { ok: false, error: 'failed' });
    assert.deepEqual(c.selection(), ['old']);
  });
});

describe('page contour selection', () => {
  it('uses authored closure for compound contours, lines and arcs independently of fill', () => {
    const curve = (closed: boolean[]) => shape('b', 'cad-bezier', { contours: closed.map(closed => ({ closed })) });
    assert.equal(drawingCurveClosure(curve([true, false])), 'open');
    assert.equal(drawingCurveClosure(curve([true, true])), 'closed');
    assert.equal(drawingCurveClosure(curve([])), null);
    assert.equal(drawingCurveClosure(shape('line', 'cad-path', { closed: false, points: [{ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 0, y: 0 }], fill: 'solid' })), 'open');
    assert.equal(drawingCurveClosure(shape('arc', 'cad-arc', { radius: 20, startAngle: 10, endAngle: 230 })), 'open');
    assert.equal(drawingCurveClosure(shape('label', 'geo', { geo: 'rectangle', text: 'Panel' })), null);
  });

  it('selects text, bitmaps or outer artwork groups while excluding mixed production groups and locked children', () => {
    const child = (id: string, type: string, parentId: string) => shape(id, type, {}, { parentId });
    const c = canvas([shape('art', 'group'), child('subgroup', 'group', 'art'), child('title', 'text', 'subgroup'),
      shape('photo', 'image'), shape('other-page', 'image', {}, { parentId: 'page:b' }),
      shape('mixed', 'group'), child('form', 'order-details', 'mixed'), child('order-label', 'text', 'form'),
      shape('protected', 'group'), shape('locked', 'image', {}, { parentId: 'protected', isLocked: true })]);
    const children: Record<string, string[]> = { art: ['art', 'subgroup', 'title'], mixed: ['mixed', 'form', 'order-label'], protected: ['protected', 'locked'] };
    const editor = { ...c.editor, inputs: {}, getEditingShapeId: () => null,
      isShapeOrAncestorLocked: (s: any) => s.isLocked, getShapeAndDescendantIds: ([id]: string[]) => children[id] };
    for (const [kind, expected] of [['text', 'title'], ['image', 'photo'], ['group', 'art']] as const) {
      assert.equal(selectPageArtwork(editor, kind), 1);
      assert.deepEqual(c.selection(), [expected]);
    }
  });

  it('includes PDF image objects alongside native bitmaps and skips material fills on vectors', () => {
    const raster = { width: 2, height: 1, png: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAD91JpzAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
      rgb: 'eJz7z8AAAAMBAQA=', matrix: [1, 0, 0, 1, 0, 0] };
    const c = canvas([shape('image', 'image'), paintShape('pdf-image', 'cad-bezier', { raster }),
      paintShape('wood-sign', 'cad-bezier', { raster: { ...raster, usage: 'material' } })]);
    const editor = { ...c.editor, inputs: {}, getEditingShapeId: () => null, isShapeOrAncestorLocked: () => false };
    assert.equal(selectPageArtwork(editor, 'image'), 2);
    assert.deepEqual(c.selection(), ['image', 'pdf-image']);
  });

  it('inspects current-page group children and skips protected, clipped and locked artwork', () => {
    const c = canvas([shape('source'), shape('group', 'group'), shape('nested', 'geo', { geo: 'ellipse' }, { parentId: 'group' }),
      shape('lock', 'group', {}, { isLocked: true }), shape('locked-curve', 'line', {}, { parentId: 'lock' }),
      shape('foreign', 'geo', {}, { parentId: 'page:b' }), shape('frame', 'frame'), shape('framed', 'geo', {}, { parentId: 'frame' }),
      shape('clipped', 'cad-ellipse', {}, { meta: { omsVectorPaint: { clips: [{}] } } }), shape('form', 'order-details')]);
    const editor = { ...c.editor, inputs: { isPointing: false, isDragging: false }, getEditingShapeId: () => null,
      isShapeOrAncestorLocked: (s: any) => s.isLocked || c.records.get(s.parentId)?.isLocked };
    assert.equal(selectPageArtwork(editor, 'closed'), 2);
    assert.deepEqual(c.selection(), ['source', 'nested']);
    assert.equal(selectPageArtwork(editor, 'open'), 0);
    assert.deepEqual(c.selection(), ['source', 'nested']);
    c.busy();
    assert.equal(selectPageArtwork(editor, 'closed'), null);
  });
});
