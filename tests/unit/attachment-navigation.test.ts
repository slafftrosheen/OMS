import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { adjacentAttachment, nextPagedAttachment } from '../../src/lib/files/attachment-navigation';

const accepts = (name: string) => name.endsWith('.png');

describe('attachment review navigation', () => {
  it('preserves list order, skips download-only entries and stops at both ends', () => {
    const rows = ['first.png', 'archive.zip', 'second.png'];
    assert.equal(adjacentAttachment(rows, 0, 1, accepts), 'second.png');
    assert.equal(adjacentAttachment(rows, 2, -1, accepts), 'first.png');
    assert.equal(adjacentAttachment(rows, 2, 1, accepts), undefined);
    assert.equal(adjacentAttachment(rows, 0, -1, accepts), undefined);
    assert.equal(adjacentAttachment(rows, -1, 1, accepts), undefined);
  });

  it('reads metadata through an unsupported-only page and stops at the first matching page', async () => {
    const pages = [['source.zip'], ['proof.png', 'other.png'], ['unused.png']];
    const found = await nextPagedAttachment(async () => pages.shift(), () => pages.length > 0, accepts, () => true);
    assert.equal(found, 'proof.png');
    assert.deepEqual(pages, [['unused.png']]);
  });

  it('stops reading after an empty or failed page, allowing the caller to retry', async () => {
    for (const page of [undefined, []]) {
      let reads = 0;
      assert.equal(await nextPagedAttachment(async () => { reads++; return page; }, () => true, accepts, () => true), undefined);
      assert.equal(reads, 1);
    }
  });

  it('ignores a page completed after dismissal or a change of order', async () => {
    let active = true;
    let complete!: (files: string[]) => void;
    let reads = 0;
    const pending = nextPagedAttachment(() => {
      reads++;
      return new Promise<string[]>(resolve => complete = resolve);
    }, () => true, accepts, () => active);
    active = false;
    complete(['stale.png']);
    assert.equal(await pending, undefined);
    assert.equal(reads, 1);
  });
});
