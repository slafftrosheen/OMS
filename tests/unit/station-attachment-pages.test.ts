import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { emptyGallery, StationAttachmentPages, type StationAttachment } from '../../src/lib/stations/attachment-pages';

function files(...ids: string[]): StationAttachment[] {
  return ids.map(id => ({ id, file_name: id + '.jpg', url: '/files/' + id, file_type: 'image/jpeg',
    station: 'CNC', uploaded_at: '2026-11-28T00:00:00Z' }));
}

function fixture() {
  let view = emptyGallery();
  const calls: Array<{ page: number; signal: AbortSignal; finish(ids: string[], pages: number): void; fail(): void }> = [];
  const gallery = new StationAttachmentPages((page, signal) => new Promise((resolve, reject) => {
    calls.push({ page, signal, finish: (ids, pages) => resolve({ attachments: files(...ids), pages }),
      fail: () => reject(new Error('offline')) });
  }), next => { view = next; });
  const first = async () => {
    const request = gallery.refresh();
    calls[0].finish(['a', 'b'], 3); await request;
  };
  return { gallery, calls, get view() { return view; }, first };
}

describe('station gallery paging', () => {
  it('crosses both edges, keeps the preview during fetch, and coalesces repeated arrow presses', async () => {
    const h = fixture(); await h.first(); h.gallery.open('a');
    h.gallery.move(-1); h.gallery.move(1);
    assert.equal(h.view.selectedId, 'b'); assert.equal(h.calls.length, 1);
    const forward = h.gallery.move(1); h.gallery.move(1); h.gallery.move(-1);
    assert.equal(h.view.selectedId, 'b'); assert.equal(h.view.page, 1); assert.equal(h.view.loading, true);
    assert.equal(h.calls.length, 2); assert.equal(h.calls[1].page, 2);
    h.calls[1].finish(['c', 'd'], 3); await forward;
    assert.equal(h.view.selectedId, 'c'); assert.equal(h.view.page, 2);
    const back = h.gallery.move(-1); h.calls[2].finish(['a', 'b'], 3); await back;
    assert.equal(h.view.selectedId, 'b'); assert.equal(h.view.page, 1);
  });

  it('retries the failed edge or grid page without discarding already displayed files', async () => {
    const h = fixture(); await h.first(); h.gallery.open('b');
    const next = h.gallery.move(1); h.calls[1].fail(); await next;
    assert.equal(h.view.error, true); assert.equal(h.view.selectedId, 'b');
    assert.deepEqual(h.view.attachments.map(x => x.id), ['a', 'b']);
    const retry = h.gallery.retry(); h.gallery.retry();
    assert.equal(h.calls.length, 3); assert.equal(h.calls[2].page, 2);
    h.calls[2].finish(['c', 'd'], 3); await retry;
    assert.equal(h.view.selectedId, 'c'); assert.equal(h.view.error, false);
    h.gallery.close(); const grid = h.gallery.move(1); h.calls[3].fail(); await grid;
    assert.equal(h.view.page, 2); assert.deepEqual(h.view.attachments.map(x => x.id), ['c', 'd']);
    const gridRetry = h.gallery.retry(); h.calls[4].finish(['e'], 3); await gridRetry;
    assert.equal(h.view.selectedId, null); assert.equal(h.view.page, 3);
  });

  it('discards a pending preview advance when closed and stale results after filtering or unmount', async () => {
    const h = fixture(); await h.first(); h.gallery.open('b');
    const edge = h.gallery.move(1); h.gallery.close();
    assert.ok(h.calls[1].signal.aborted); h.calls[1].finish(['c', 'd'], 3); await edge;
    assert.equal(h.view.selectedId, null); assert.equal(h.view.page, 1); assert.equal(h.view.loading, false);
    const grid = h.gallery.move(1); h.gallery.dispose();
    assert.ok(h.calls[2].signal.aborted); h.calls[2].finish(['wrong'], 2); await grid;
    assert.equal(h.view.page, 1); assert.equal(h.view.error, false);
  });

  it('steps past a duplicated boundary file after a concurrent insert', async () => {
    const h = fixture(); await h.first(); h.gallery.open('b');
    const edge = h.gallery.move(1); h.calls[1].finish(['b', 'c'], 3); await edge;
    assert.equal(h.view.selectedId, 'c');
    h.gallery.move(-1); assert.equal(h.view.selectedId, 'b');
    const back = h.gallery.move(-1); h.calls[2].finish(['a', 'b'], 3); await back;
    assert.equal(h.view.selectedId, 'a');
  });

  it('preserves an unrelated preview on delete and supersedes an in-flight page read', async () => {
    const h = fixture(); await h.first(); h.gallery.open('b');
    const edge = h.gallery.move(1); const refresh = h.gallery.removed('a');
    assert.ok(h.calls[1].signal.aborted); assert.equal(h.calls[2].page, 2);
    assert.equal(h.view.selectedId, 'b'); assert.deepEqual(h.view.attachments.map(x => x.id), ['b']);
    h.calls[2].finish(['d'], 2); await refresh;
    h.calls[1].finish(['stale'], 3); await edge;
    assert.equal(h.view.selectedId, 'd'); assert.equal(h.view.pages, 2);
    const shrink = h.gallery.removed('elsewhere'); h.calls[3].finish([], 1); await Promise.resolve();
    assert.equal(h.calls[4].page, 1); h.calls[4].finish(['b', 'd'], 1); await shrink;
    assert.equal(h.view.page, 1); assert.equal(h.view.selectedId, 'd');
  });
});
