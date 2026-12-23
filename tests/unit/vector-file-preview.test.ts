import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { deflateSync, crc32 } from 'node:zlib';
import { archive } from '../fixtures/preview-archive';
import { openSavedCdrPages, createVectorRenderer, vectorPreviewError } from '../../src/lib/files/vector-preview';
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

const signal = () => new AbortController().signal;
async function firstPreview(source: File | string, owner: AbortSignal) {
  const book = await openSavedCdrPages(source, owner);
  return (await book?.thumbnail(1, owner))?.blob ?? null;
}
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
      const preview = await firstPreview(file, signal());
      assert.ok(preview); assert.equal(preview.type, 'image/png');
      assert.deepEqual(Buffer.from(await preview.arrayBuffer()), first);
      assert.deepEqual(new Uint8Array(await file.arrayBuffer()), data);
    }
  });

  it('skips oversized PNG dimensions, non-CDR packages and invalid local entries', async () => {
    const bad = png(1); bad.writeUInt32BE(32768, 16);
    for (const bytes of [archive([['content/root.dat', Buffer.alloc(20), 0], ['previews/thumbnail.png', bad, 0]]),
      archive([['previews/thumbnail.png', png(1), 0]])]) {
      assert.equal(await firstPreview(new File([bytes], 'bad.cdr'), signal()), null);
    }
    const wrongLocal = archive([['content/root.dat', Buffer.alloc(100), 0], ['previews/thumbnail.png', png(1), 0]]);
    const localName = Buffer.from(wrongLocal).indexOf('previews/thumbnail.png');
    wrongLocal[localName] ^= 1;
    assert.equal(await firstPreview(new File([wrongLocal], 'mismatch.cdr'), signal()), null);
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
    const blob = await firstPreview('/api/files/id/download', signal());
    assert.ok(blob); assert.deepEqual(Buffer.from(await blob.arrayBuffer()), png(12));
    assert.ok(transferred < 70 * 1024, 'downloading the drawing body would exceed the budget');
  }));

  it('lists sparse saved pages, reads only the selected member and keeps the cover distinct', async () => {
    const data = archive([['content/root.dat', Buffer.alloc(100), 0], ['previews/thumbnail.png', png(10), 0],
      ['previews/page8.png', png(80), 8], ['previews/page3.png', png(30), 0], ['previews/page5001.png', png(1), 0]]);
    const book = await openSavedCdrPages(new File([data], 'job.cdr'), signal());
    assert.ok(book);
    assert.deepEqual(book.pages, [3, 8]);
    assert.equal(book.pageCount, null);
    const cover = await book.thumbnail(1, signal());
    assert.equal(cover?.cover, true);
    assert.equal(await book.thumbnail(2, signal()), null);
    const page = await book.thumbnail(8, signal());
    assert.equal(page?.cover, false);
    assert.deepEqual(Buffer.from(await page!.blob.arrayBuffer()), png(80));
    await assert.rejects(book.thumbnail(3, AbortSignal.abort()), { name: 'AbortError' });
  });

  it('renders selected CDR pages from one original download and rejects invalid pages before conversion', async () => withFetch(async () => {
    const input = archive([['content/root.dat', Buffer.alloc(32), 0], ['previews/page2.png', png(15), 0]]);
    const render = createVectorRenderer('/api/files/proof/download', 'cdr');
    let originals = 0;
    const pages: string[] = [];
    globalThis.fetch = async (url, init) => {
      if (init?.method !== 'POST') {
        originals++; assert.equal(init?.credentials, 'same-origin');
        return new Response(input);
      }
      pages.push(new URL(String(url), 'https://oms.test').searchParams.get('page')!);
      assert.deepEqual(new Uint8Array(await (init.body as Blob).arrayBuffer()), input);
      return new Response('%PDF-1.7\\npage');
    };
    await assert.rejects(render(0, signal()), /page/);
    await assert.rejects(render(2.5, signal()), /page/);
    await assert.rejects(render(5001, signal()), /page/);
    assert.equal(originals, 0);
    await render(2, signal());
    await assert.rejects(render(1, AbortSignal.abort()), { name: 'AbortError' });
    await render(1, signal());
    assert.deepEqual(pages, ['2', '1']);
    assert.equal(originals, 1);
  }));

  it('rejects oversized range-ignoring origins, mismatched ranges and canceled previews', async () => withFetch(async () => {
    globalThis.fetch = async () => new Response('too large');
    await assert.rejects(previewSlices('https://files.test/f.cdr', 2, signal()), /limit/);
    globalThis.fetch = async () => new Response('RIFF', { status: 206, headers: { 'Content-Range': 'bytes 9-12/100' } });
    await assert.rejects(previewSlices('https://files.test/f.cdr', 1000, signal()), /source/);
    const aborted = AbortSignal.abort();
    await assert.rejects(firstPreview(new File([], 'x.cdr'), aborted), { name: 'AbortError' });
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
    assert.equal(await (await createVectorRenderer(file, 'eps')(1, signal())).text(), '%PDF-1.7\nconverted');
    assert.equal(posts, 1); assert.equal(await file.text(), eps);
    await assert.rejects(createVectorRenderer(new File(['<html>invalid</html>'], 'job.eps'), 'eps')(1, signal()), /format/);
    assert.equal(posts, 1);
    globalThis.fetch = async () => new Response(null, { status: 403 });
    await assert.rejects(createVectorRenderer(file, 'eps')(1, signal()), /vector-access/);
    assert.equal(vectorPreviewError(new Error('cdr-converter-unavailable')), 'converter');
  }));
});

it('previews native OMS curves locally without asking the PDF viewer to open missing bytes', async () => {
  const { buildNativeCdr } = await import('../../src/lib/components/canvas/cad-native-cdr');
  const { nodeAt } = await import('../../src/lib/components/canvas/cad-curves');
  const bytes = buildNativeCdr({widthMm: 160, heightMm: 90, paths: [{
    contours: [{closed:true,nodes:[[10,10],[150,10],[80,80]].map(([x,y])=>nodeAt({x,y}))}],
    fill:'#d42a55',stroke:'none',strokeWidthMm:0
  }]});
  const file = new File([new Uint8Array(bytes)],'triangle.CDR');
  const book = await openSavedCdrPages(file,signal());
  assert.equal(book?.pageCount,1);
  const proof = await book!.thumbnail(1,signal());
  assert.equal(proof?.blob.type,'image/svg+xml');
  const svg = await proof!.blob.text();
  assert.match(svg,/viewBox="0 0 160 90"/);
  assert.match(svg,/fill="#d42a55"/);
  assert.equal(await (await createVectorRenderer(file,'cdr')(1,signal())).text(),svg);
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()),bytes);
});
