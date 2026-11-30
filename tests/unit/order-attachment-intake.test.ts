import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { MAX_ORDER_FILE_BYTES, ORDER_FILE_ACCEPT, orderFileProblem, typedOrderFile } from '../../src/lib/order/file-limits';

describe('order attachment intake', () => {
  it('accepts supported manufacturing files at the upload boundary', () => {
    for (const name of ['pocket.DXF', 'Izmēri.svg', 'План.EPS', 'doc.pdf', 'assembly.xlsx']) {
      assert.equal(orderFileProblem({ name, size: MAX_ORDER_FILE_BYTES }), null);
      assert.ok(ORDER_FILE_ACCEPT.split(',').includes('.' + name.split('.').pop()!.toLowerCase()));
      assert.equal(orderFileProblem({ name, size: MAX_ORDER_FILE_BYTES + 1 }), 'fileSizeLimit');
      assert.equal(orderFileProblem({ name, size: 0 }), 'fileSizeLimit');
    }
    for (const name of ['design', 'design.html', 'design.constructor', 'drawing.dxf.exe'])
      assert.equal(orderFileProblem({ name, size: 10 }), 'unsupportedFile');
  });

  it('accepts CDR originals through 30 MiB and rejects larger or empty files', () => {
    const limit = 30 * 1024 * 1024;
    assert.ok(ORDER_FILE_ACCEPT.split(',').includes('.cdr'));
    for (const name of ['part.cdr', 'part.CDR', 'part.CdR']) {
      assert.equal(orderFileProblem({ name, size: MAX_ORDER_FILE_BYTES + 1 }), null);
      assert.equal(orderFileProblem({ name, size: limit }), null);
      assert.equal(orderFileProblem({ name, size: limit + 1 }), 'fileSizeLimit');
      assert.equal(orderFileProblem({ name, size: 0 }), 'fileSizeLimit');
    }
  });

  it('supplies a missing MIME for preview and intake without changing bytes or identity metadata', async () => {
    for (const type of ['', 'application/octet-stream']) {
      const input = new File(['%PDF-data'], 'Plāns.PDF', { type, lastModified: 721 });
      const normalized = typedOrderFile(input);
      assert.equal(normalized.type, 'application/pdf');
      assert.equal(normalized.name, input.name);
      assert.equal(normalized.lastModified, input.lastModified);
      assert.equal(await normalized.text(), await input.text());
    }
    const declared = new File(['opaque'], 'drawing.pdf', { type: 'image/png' });
    assert.equal(typedOrderFile(declared), declared);
    const unknown = new File(['unknown'], 'part.tool');
    assert.equal(typedOrderFile(unknown), unknown);
  });
});
