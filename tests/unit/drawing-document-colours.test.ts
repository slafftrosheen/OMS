import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import type { Editor } from '@tldraw/tldraw';
import { observeDocumentColours } from '../../src/lib/components/canvas/drawing-document-colours';

const native = new Map([['black', '#112233']]);
const shape = (id: string, fill: string, parentId: string = 'page:a') => ({
  id, parentId, typeName: 'shape', type: 'cad-path', props: { closed: true }, meta: {
    omsVectorPaint: { fill, stroke: '#333333', strokeWidth: 1, strokeOpacity: 1, fillOpacity: 1 },
  },
});
function fixture(initial: any[]) {
  const rows = new Map(initial.map(row => [row.id, row]));
  let scans = 0, reads = 0, listen: ((event: any) => void) | undefined;
  const editor = { store: {
    allRecords: () => { scans++; return [...rows.values()]; },
    listen: (fn: (event: any) => void, options: unknown) => {
      assert.deepEqual(options, { scope: 'document' }); listen = fn; return () => { listen = undefined; };
    },
  }, getShape(id: string) { reads++; return rows.get(id); } } as unknown as Editor;
  return { editor, get scans() { return scans; }, get reads() { return reads; },
    set(row: any) {
      const previous = rows.get(row.id); rows.set(row.id, row);
      listen?.({ changes: { added: previous ? {} : { [row.id]: row }, removed: {}, updated: previous ? { [row.id]: [previous, row] } : {} } });
    },
    remove(id: string) {
      const row = rows.get(id); rows.delete(id);
      if (row) listen?.({ changes: { added: {}, updated: {}, removed: { [id]: row } } });
    } };
}

describe('document colour inventory', () => {
  it('keeps inks from all pages until the last use is removed, including gradient stops', () => {
    const gradient = { ...shape('g', '#010203'), meta: { omsVectorPaint: {
      fill: '#010203', fillOpacity: 1, gradient: { stops: [{ color: '#ABCDEF' }, { color: '#123456' }] },
      strokeWidth: 0, stroke: '#222222',
    } } };
    const store = fixture([shape('a', '#abcdef'), shape('b', '#abcdef', 'page:b'), gradient,
      { id: 'native', typeName: 'shape', type: 'geo', props: { color: 'black' }, meta: {} }]);
    const snapshots: string[][] = [];
    const stop = observeDocumentColours(store.editor, native, inks => snapshots.push(inks));
    assert.deepEqual(new Set(snapshots.at(-1)), new Set(['#abcdef', '#333333', '#123456', '#112233']));
    store.remove('a'); store.remove('b');
    assert.ok(snapshots.at(-1)!.includes('#abcdef'));
    store.remove('g');
    assert.deepEqual(snapshots.at(-1), ['#112233']);
    stop();
  });

  it('reads a large drawing in batches and absorbs edits before its initial scan completes', async () => {
    const many = Array.from({ length: 4000 }, (_, i) => shape(String(i), '#111111'));
    many[3999] = shape('3999', '#ff0000');
    const store = fixture(many);
    let done!: () => void;
    const all = new Promise<void>(resolve => done = resolve);
    const snapshots: string[][] = [];
    const stop = observeDocumentColours(store.editor, native, inks => {
      snapshots.push(inks);
      if (store.reads === many.length) done();
    });
    assert.ok(store.reads > 0 && store.reads < many.length);
    store.remove('3999'); store.set(shape('3900', '#aa00cc'));
    await all;
    assert.deepEqual(new Set(snapshots.at(-1)), new Set(['#333333', '#111111', '#aa00cc']));
    const notifications = snapshots.length, reads = store.reads;
    for (let i = 0; i < 2000; i++) store.set({ ...many[1], x: i });
    assert.equal(store.scans, 1);
    assert.equal(store.reads, reads);
    assert.equal(snapshots.length, notifications);
    stop();
  });
});
