import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { canvasCardPreviewFile, orderDocumentFileKind } from '../../src/lib/components/canvas/canvas-document-file';

describe('canvas document file routing', () => {
  it('uses the shared file classifier for new order placements', () => {
    assert.equal(orderDocumentFileKind('proof.PDF', 'application/octet-stream'), 'pdf');
    assert.equal(orderDocumentFileKind('part', 'application/x-pdf'), 'pdf');
    assert.equal(orderDocumentFileKind('photo.png', ''), 'image');
    assert.equal(orderDocumentFileKind('drawing.eps', 'image/x-eps'), 'file');
    assert.equal(orderDocumentFileKind('drawing.dxf', 'image/vnd.dxf'), 'file');
    assert.equal(orderDocumentFileKind('proof.pdf', 'text/html'), 'file');
  });

  it('opens stored bytes at the deployment prefix and keeps originals downloadable', () => {
    for (const url of ['/api/files/part', '/api/files/part?download=true', '/factory/api/files/part/download?inline=true']) {
      const preview = canvasCardPreviewFile({ title: 'part.cdr', url }, '/factory');
      assert.equal(preview?.src, '/factory/api/files/part/download?inline=true');
      assert.equal(preview?.downloadUrl, '/factory/api/files/part/download');
    }
    const toolkit = canvasCardPreviewFile({ title: 'proof.png', url: '/api/toolkit/assets/board/proof?download=1' }, '/factory');
    assert.equal(toolkit?.src, '/factory/api/toolkit/assets/board/proof');
    assert.equal(toolkit?.downloadUrl, '/factory/api/toolkit/assets/board/proof?download=1');
    const external = 'https://media.example.com/part.csv?signature=abc';
    assert.equal(canvasCardPreviewFile({ title: 'part.csv', url: external }, '')?.src, external);
    assert.equal(canvasCardPreviewFile({ title: 'stale.xlsx', url: 'blob:https://oms.invalid/stale' }, ''), null);
    assert.equal(canvasCardPreviewFile({ title: 'part.csv', url: 'data:text/plain,part' }, ''), null);
  });

  it('passes the live draft File to the viewer even when the snapshot has an obsolete URL', () => {
    const file = new File(['material,mm'], 'live.csv', { type: 'text/csv' });
    const preview = canvasCardPreviewFile({ title: 'old.csv', url: '/api/files/stale' }, '', {
      originalName: file.name, mimeType: file.type, file, url: '/draft/current.csv'
    });
    assert.equal(preview?.file, file);
    assert.equal(preview?.name, 'live.csv');
    assert.equal(preview?.src, '/draft/current.csv');
  });
});
