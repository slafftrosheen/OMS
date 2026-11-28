import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { filePreviewKind, filePreviewUrl, previewFilename } from '../../src/lib/files/file-preview';
import { previewFetchOptions } from '../../src/lib/files/preview-source';
import { MAX_PDF_CANVAS_PIXELS, MAX_PDF_CANVAS_SIDE, pdfRasterSize } from '../../src/lib/pdf/raster-size';
import { DXF_PREVIEW_MAX_BYTES, loadDxfPreview } from '../../src/lib/order/dxf-preview';
import { decodeDxf } from '../../src/lib/components/canvas/cad-dxf-decode';

describe('file previews', () => {
  it('recovers browser and CAD formats from generic upload metadata', () => {
    for (const [name, mime, kind] of [
      ['drawing.DXF', 'text/plain; charset=utf-8', 'dxf'], ['drawing', 'image/vnd.dxf', 'dxf'],
      ['sign.PDF', 'binary/octet-stream', 'pdf'], ['paint.tiff', 'image/tiff', 'other'],
      ['photo.AVIF', null, 'image'], ['download', 'video/mp4', 'video'],
      ['memo.ogg', 'audio/ogg; codecs=opus', 'audio'], ['file.EPS', 'application/postscript', 'eps'],
      ['art.CDR', 'application/octet-stream', 'cdr'], ['asset', 'application/vnd.corel-draw', 'cdr'],
      ['document.ps', 'application/postscript', 'other'], ['document.cdr', 'text/html', 'other'],
      ['production.csv', 'application/octet-stream', 'text'], ['notes.txt', 'text/plain', 'text'],
      ['estimate.XLSX', 'application/zip', 'xlsx'], ['brief.docx', null, 'docx'],
      ['result', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx'],
      ['result', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
      ['invalid.docx', 'text/html', 'other'], ['archive.zip', 'application/zip', 'other'],
      ['notes.tsv', 'text/tab-separated-values', 'text'], ['download', 'text/csv', 'text'],
      ['page.html', 'text/plain', 'other'], ['art.svg', 'text/csv', 'other'], ['a.csv', 'text/html', 'other'],
      ['photo.PNG', 'text/html', 'other'], ['x.constructor', null, 'other']
    ] as const) assert.equal(filePreviewKind(name, mime), kind, name);
  });

  it('accepts signed and relative file paths and rejects active URL schemes', () => {
    assert.equal(filePreviewUrl('/api/files/1/download?inline=true'), '/api/files/1/download?inline=true');
    assert.equal(filePreviewUrl('https://files.example/file?signature=keep'), 'https://files.example/file?signature=keep');
    for (const bad of ['javascript:alert(1)', 'data:text/html,test', 'https://user:password@example.com/x',
      'blob:https://other.invalid/x', 'file:///etc/test', '']) assert.equal(filePreviewUrl(bad, true), '');
  });

  it('reads Unicode filenames from signed URLs and internationalized download headers', () => {
    const url = '/files/Za%C4%BC%C5%A1.PDF?token=private';
    assert.equal(previewFilename(url), 'Zaļš.PDF');
    assert.equal(previewFilename(url, "attachment; filename=ascii.pdf; filename*=UTF-8''R%C4%ABga.pdf"), 'Rīga.pdf');
    assert.equal(previewFilename('/download', 'attachment; filename="part; A.dxf"'), 'part; A.dxf');
    assert.equal(previewFilename(url, "inline; filename*=UTF-8''bad%Q"), 'Zaļš.PDF');
  });

  it('authenticates OMS attachment previews and bounds explicitly opened external files', async () => {
    const originalLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
    const originalFetch = globalThis.fetch;
    Object.defineProperty(globalThis, 'location', { value: new URL('https://oms.test/mount/files'), configurable: true });
    const modes: RequestCredentials[] = [];
    globalThis.fetch = async (_input, init) => {
      modes.push(init!.credentials!);
      return new Response(null, { headers: { 'Content-Length': String(DXF_PREVIEW_MAX_BYTES + 1) } });
    };
    try {
      const signal = new AbortController().signal;
      for (const url of ['/api/files/abc/download', '/api/chat/attachments/abc', '/api/station-attachments/abc', '/api/toolkit/assets/board/asset',
        'https://storage.test/files/shape.dxf?token=signed', '/private/file.dxf'])
        await assert.rejects(loadDxfPreview(url, signal, true), /limit/);
      assert.deepEqual(modes, ['same-origin', 'same-origin', 'same-origin', 'same-origin', 'omit', 'omit']);
      for (const url of ['/mount/api/files/abc/download', '/mount/api/toolkit/assets/board/asset', '/api/files/abc/download']) {
        assert.equal(previewFetchOptions(url, false, '/mount').credentials, 'same-origin');
      }
      const outside = '/other/api/files/abc/download';
      assert.throws(() => previewFetchOptions(outside, false, '/mount'), /source/);
      assert.equal(previewFetchOptions(outside, true, '/mount').credentials, 'omit');
      await assert.rejects(loadDxfPreview('https://storage.test/files/shape.dxf', signal), /source/);
      await assert.rejects(loadDxfPreview('javascript:void(0)', signal, true), /source/);
      assert.equal(modes.length, 6);
    } finally {
      globalThis.fetch = originalFetch;
      if (originalLocation) Object.defineProperty(globalThis, 'location', originalLocation);
      else Reflect.deleteProperty(globalThis, 'location');
    }
  });

  it('previews local and streamed binary R12 and R2010 geometry identically to ASCII DXF', async () => {
    const originalLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
    const originalFetch = globalThis.fetch;
    Object.defineProperty(globalThis, 'location', { value: new URL('https://oms.test/files'), configurable: true });
    try {
      const signal = new AbortController().signal;
      for (const version of ['R12', 'R2010']) {
        const binary = Buffer.from(readFileSync(`tests/fixtures/cad-external/binary-${version}.base64`, 'utf8'), 'base64');
        const ascii = await loadDxfPreview(new File([decodeDxf(binary)], 'reference.dxf'), signal);
        assert.ok(ascii.paths.length > 0);
        assert.deepEqual(await loadDxfPreview(new File([new Uint8Array(binary)], 'production.dxf'), signal), ascii);
        globalThis.fetch = async () => new Response(new ReadableStream({
          start(controller) { controller.enqueue(binary.subarray(0, 17)); controller.enqueue(binary.subarray(17)); controller.close(); }
        }));
        assert.deepEqual(await loadDxfPreview('/api/files/production/download', signal), ascii);
      }
    } finally {
      globalThis.fetch = originalFetch;
      if (originalLocation) Object.defineProperty(globalThis, 'location', originalLocation);
      else Reflect.deleteProperty(globalThis, 'location');
    }
  });
});

describe('PDF display resolution', () => {
  it('preserves high-DPI detail for ordinary pages', () => {
    assert.deepEqual(pdfRasterSize(600, 800, 2), {width: 1200, height: 1600, scaleX: 2, scaleY: 2});
    assert.equal(pdfRasterSize(600, 800, NaN).scaleX, 1);
  });

  it('bounds backing pixels on production sheets and high zoom while keeping display coordinates', () => {
    for (const [w, h] of [[17008, 4252], [4252, 17008], [12000, 12000], [60000, .2], [.2, 60000]]) {
      const r = pdfRasterSize(w, h, 4);
      assert.ok(r.width >= 1 && r.height >= 1);
      assert.ok(Math.max(r.width, r.height) <= MAX_PDF_CANVAS_SIDE);
      assert.ok(r.width * r.height <= MAX_PDF_CANVAS_PIXELS);
      assert.ok(Math.abs(r.width / r.scaleX - w) < 1e-8);
      assert.ok(Math.abs(r.height / r.scaleY - h) < 1e-8);
    }
    assert.throws(() => pdfRasterSize(Infinity, 600, 2));
    assert.throws(() => pdfRasterSize(600, 0, 2));
  });
});
