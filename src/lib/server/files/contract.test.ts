import { describe, expect, it } from 'vitest';
import { buildOrderFileLink, formatFileRecord, safeDownloadFilename, storageKeyFromFileRow, canDeleteGlobalFile } from './contract';
import assert from 'node:assert/strict';
import { typedOrderFile } from '../../order/file-limits';
import { filePreviewKind } from '../../files/file-preview';
import { matchesOrderFileSignature, normalizeOrderFile } from './order-storage';

describe('order file storage and DTO contract', () => {
  it('accepts the DXF MIME type supplied by Chromium file selection', () => {
    expect(normalizeOrderFile({name:'sign.dxf',type:'image/vnd.dxf',size:613}).mime)
      .toBe('application/dxf');
  });
  it('keeps OS-provided MIME aliases consistent from intake to upload and preview', async () => {
    for (const [ext, declared, canonical] of [
      ['docx', 'application/zip', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      ['xlsx', 'application/x-zip-compressed', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
      ['dxf', 'text/plain', 'application/dxf'], ['dxf', 'image/x-dxf', 'application/dxf'],
      ['pdf', 'application/x-pdf', 'application/pdf']
    ]) {
      const file = new File(['original bytes'], `proof.${ext}`, { type: declared, lastModified: 12345 });
      assert.equal(filePreviewKind(file.name, file.type), ext);
      assert.equal(normalizeOrderFile(file).mime, canonical);
      const typed = typedOrderFile(file);
      assert.equal(typed.type, canonical);
      assert.equal(typed.lastModified, file.lastModified);
      assert.equal(await typed.text(), 'original bytes');
      assert.equal(typedOrderFile(typed), typed);
    }
    for (const [name, type] of [['a.xlsx', 'text/html'], ['a.docx', 'application/pdf'], ['a.png', 'image/jpeg']]) {
      const mismatched = new File(['data'], name, { type });
      assert.throws(() => normalizeOrderFile(mismatched), /MIME/);
      assert.equal(typedOrderFile(mismatched), mismatched);
    }
  });
  it('distinguishes Office packages from empty ZIPs and malformed ZIP prefixes', () => {
    const bytes = (a: number, b: number) => Uint8Array.of(0x50, 0x4b, a, b);
    assert.equal(matchesOrderFileSignature('docx', bytes(3,4)), true);
    assert.equal(matchesOrderFileSignature('xlsx', bytes(5,6)), false);
    assert.equal(matchesOrderFileSignature('zip', bytes(5,6)), true);
    assert.equal(matchesOrderFileSignature('zip', bytes(3,8)), false);
  });
  it('links file metadata through the deployed junction columns', () => {
    expect(buildOrderFileLink('order-1', 'file-1', 'sketch', 'drawing.pdf')).toEqual({
      draft_order_id: 'order-1', file_id: 'file-1', file_type: 'sketch', display_name: 'drawing.pdf'
    });
  });
  it('formats file metadata from files table columns', () => {
    const row = formatFileRecord({ id: 'file-1', filename: 'key.pdf', original_name: 'drawing.pdf', mimetype: 'application/pdf', size: 100, filepath: 'orders/1/key.pdf', uploaded_by: 'u1', created_at: 'now' });
    expect(row.id).toBe('file-1');
    expect(row.file_name).toBe('drawing.pdf');
    expect(row.mime_type).toBe('application/pdf');
    expect(row.file_size).toBe(100);
  });
  it('uses storage metadata key where present and sanitizes disposition filenames', () => {
    expect(storageKeyFromFileRow({ filepath: 'legacy/file.pdf', metadata: { storage_key: 'bucket/key.pdf' } })).toBe('bucket/key.pdf');
    expect(safeDownloadFilename('x\"\r\n.pdf')).toBe('x___.pdf');
  });
  it('prevents deleting a shared file if any link is inaccessible', () => {
    expect(canDeleteGlobalFile(2, 1)).toBe(false);
    expect(canDeleteGlobalFile(2, 2)).toBe(true);
  });
});

it('recognizes CAD aliases across form uploads, saved attachments and drawing intake', async () => {
  const { drawingFileKind } = await import('../../components/canvas/drawing-file-types');
  for (const [name, type, kind] of [
    ['work.CDR','application/zip','cdr'],['plate.cdr','application/x-cdr','cdr'],
    ['print.EPS','text/plain','eps'],['print.eps','application/x-postscript','eps'],
    ['plan.DFX','text/plain','dxf'],['shape.dxf','application/acad','dxf']
  ]) {
    const file = new File(['bytes'],name,{type});
    assert.equal(filePreviewKind(name,type),kind);
    assert.equal(drawingFileKind(file),kind);
    assert.equal(filePreviewKind(name,normalizeOrderFile(file).mime),kind);
  }
  assert.ok(normalizeOrderFile(new File(['x'],'x'.repeat(240)+'.cdr')).fileName.endsWith('.cdr'));
  assert.throws(()=>normalizeOrderFile(new File(['x'],'part.cdr',{type:'text/html'})));
});
