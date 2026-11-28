import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { deflateRawSync, deflateSync, crc32 } from 'node:zlib';
import { savedCdrPreview, renderVectorPreview, vectorPreviewError } from '../../src/lib/files/vector-preview';
import { previewSlices } from '../../src/lib/files/preview-source';

function chunk(type: string, payload: Buffer) {
  const data = Buffer.concat([Buffer.from(type), payload]), result = Buffer.alloc(payload.length + 12);
  result.writeUInt32BE(payload.length); data.copy(result, 4); result.writeUInt32BE(crc32(data), result.length - 4);
  return result;
}
function png(color: number) {
  const header = Buffer.alloc(13); header.writeUInt32BE(1); header.writeUInt32BE(1, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from([0, color, 0, 0]))), chunk('IEND', Buffer.alloc(0))]);
}

function archive(entries: [string, Buffer, number][]) {
  const contents: Buffer[] = [], dir: Buffer[] = [];
  let local = 0;
  for (const [name, data, method] of entries) {
    const encoded = Buffer.from(name), bytes = method === 8 ? deflateRawSync(data) : data;
    const header = Buffer.alloc(30), central = Buffer.alloc(46);
    header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4); header.writeUInt16LE(method, 8);
    header.writeUInt32LE(crc32(data), 14); header.writeUInt32LE(bytes.length, 18); header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(encoded.length, 26);
    central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20, 6); central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc32(data), 16); central.writeUInt32LE(bytes.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(encoded.length, 28); central.writeUInt32LE(local, 42);
    contents.push(header, encoded, bytes); dir.push(central, encoded); local += header.length + encoded.length + bytes.length;
  }
  const table = Buffer.concat(dir), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(table.length, 12); end.writeUInt32LE(local, 16);
  return new Uint8Array(Buffer.concat([...contents, table, end]));
}
const signal = () => new AbortController().signal;
async function withFetch(run: () => Promise<void>) {
  const original = globalThis.fetch, location = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', { configurable: true, value: new URL('https://oms.test/files') });
  try { await run(); } finally {
    globalThis.fetch = original;
    if (location) Object.defineProperty(globalThis, 'location', location); else Reflect.deleteProperty(globalThis, 'location');
  }
}
describe('saved and rendered production vector previews', () => {
  it('reads the saved first page for a stored and a deflated Corel ZIP without modifying it', async () => {
    const root = Buffer.alloc(16384), first = png(255), other = png(0);
    for (const method of [0, 8]) {
      const data = archive([['content/root.dat', root, 0], ['previews/thumbnail.png', other, 0], ['previews/page1.png', first, method]]);
      const file = new File([data], 'drawing.cdr');
      const preview = await savedCdrPreview(file, signal());
      assert.ok(preview); assert.equal(preview.type, 'image/png');
      assert.deepEqual(Buffer.from(await preview.arrayBuffer()), first);
      assert.deepEqual(new Uint8Array(await file.arrayBuffer()), data);
    }
  });

  it('skips oversized PNG dimensions, non-CDR packages and invalid local entries', async () => {
    const bad = png(1); bad.writeUInt32BE(32768, 16);
    for (const bytes of [archive([['content/root.dat', Buffer.alloc(20), 0], ['previews/thumbnail.png', bad, 0]]),
      archive([['previews/thumbnail.png', png(1), 0]])]) {
      assert.equal(await savedCdrPreview(new File([bytes], 'bad.cdr'), signal()), null);
    }
    const wrongLocal = archive([['content/root.dat', Buffer.alloc(100), 0], ['previews/thumbnail.png', png(1), 0]]);
    const localName = Buffer.from(wrongLocal).indexOf('previews/thumbnail.png');
    wrongLocal[localName] ^= 1;
    assert.equal(await savedCdrPreview(new File([wrongLocal], 'mismatch.cdr'), signal()), null);
  });

  it('fetches only the package directory and saved artwork across authenticated ranges', async () => withFetch(async () => {
    const bytes = archive([['content/root.dat', Buffer.alloc(2 * 1024 * 1024), 0], ['previews/thumbnail.png', png(12), 8]]);
    let transferred = 0;
    globalThis.fetch = async (_url, options) => {
      assert.equal(options?.credentials, 'same-origin'); assert.equal(options.method, undefined);
      const m = /^bytes=(\d+)-(\d+)$/.exec(new Headers(options.headers).get('range')!); assert.ok(m);
      const start = Number(m[1]), end = Number(m[2]), result = bytes.slice(start, end + 1);
      transferred += result.byteLength;
      return new Response(result, { status: 206, headers: { 'Content-Length': String(result.length), 'Content-Range': `bytes ${start}-${end}/${bytes.length}` } });
    };
    const blob = await savedCdrPreview('/api/files/id/download', signal());
    assert.ok(blob); assert.deepEqual(Buffer.from(await blob.arrayBuffer()), png(12));
    assert.ok(transferred < 70 * 1024, 'downloading the drawing body would exceed the budget');
  }));

  it('rejects oversized range-ignoring origins, mismatched ranges and canceled previews', async () => withFetch(async () => {
    globalThis.fetch = async () => new Response('too large');
    await assert.rejects(previewSlices('https://files.test/f.cdr', 2, signal()), /limit/);
    globalThis.fetch = async () => new Response('RIFF', { status: 206, headers: { 'Content-Range': 'bytes 9-12/100' } });
    await assert.rejects(previewSlices('https://files.test/f.cdr', 1000, signal()), /source/);
    const aborted = AbortSignal.abort();
    await assert.rejects(savedCdrPreview(new File([], 'x.cdr'), aborted), { name: 'AbortError' });
  }));

  it('generates a first-page PDF through the existing converter only when requested', async () => withFetch(async () => {
    const eps = '%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 10 50\nshowpage';
    const file = new File([eps], 'job.eps');
    let posts = 0;
    globalThis.fetch = async (url, init) => {
      assert.ok(String(url).endsWith('/api/canvas/convert-vector?page=1')); assert.equal(init?.method, 'POST');
      assert.equal(await (init.body as Blob).text(), eps);
      posts++; return new Response('%PDF-1.7\nconverted');
    };
    assert.equal(await (await renderVectorPreview(file, 'eps', signal())).text(), '%PDF-1.7\nconverted');
    assert.equal(posts, 1); assert.equal(await file.text(), eps);
    await assert.rejects(renderVectorPreview(new File(['<html>invalid</html>'], 'job.eps'), 'eps', signal()), /format/);
    assert.equal(posts, 1);
    globalThis.fetch = async () => new Response(null, { status: 403 });
    await assert.rejects(renderVectorPreview(file, 'eps', signal()), /vector-access/);
    assert.equal(vectorPreviewError(new Error('cdr-converter-unavailable')), 'converter');
  }));
});
