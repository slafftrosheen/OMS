import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { mkdtemp, open, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { localStoragePath, openLegacyLocalFile } from '../../src/lib/server/storage/local-file-response';
import { servePrivateFile, fetchPrivateObject } from '../../src/lib/server/files/private-response';

const source = new TextEncoder().encode('0123456789');
const info = { name: 'Rīga – Чертёж 1.pdf', mime: 'application/pdf', size: source.length, inline: true };
const req = (headers: Record<string, string> = {}, method = 'GET') => new Request('http://oms.test/file', { method, headers });
const never = async () => { throw new Error('Storage should not open'); };

describe('private file delivery', () => {
  it('answers HEAD with Unicode filename, complete size and no storage call', async () => {
    const res = await servePrivateFile(req({}, 'HEAD'), info, never);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Content-Length'), '10');
    assert.equal(res.headers.get('Cache-Control'), 'private, no-store');
    const disposition = res.headers.get('Content-Disposition')!;
    assert.ok(disposition.startsWith('inline; filename="R_ga'));
    assert.equal(decodeURIComponent(disposition.split("filename*=UTF-8''")[1]), info.name);
    assert.equal(res.body, null);
  });

  it('passes only the requested interval to storage, including suffix ranges', async () => {
    for (const [value, start, end] of [['bytes=3-4', 3, 4], ['bytes=-4', 6, 9], ['bytes=7-', 7, 9]] as const) {
      const res = await servePrivateFile(req({ Range: value }), info, async range => {
        assert.equal(range, `bytes=${start}-${end}`);
        return new Response(source.slice(start, end + 1), { status: 206,
          headers: { 'Content-Range': `bytes ${start}-${end}/10`, 'Content-Length': String(end - start + 1) } });
      });
      assert.equal(res.status, 206);
      assert.equal(res.headers.get('Content-Range'), `bytes ${start}-${end}/10`);
      assert.deepEqual(new Uint8Array(await res.arrayBuffer()), source.slice(start, end + 1));
    }
  });

  it('rejects invalid ranges and mismatched storage data', async () => {
    for (const value of ['bytes=10-', 'bytes=-0', 'bytes=1-0', 'bytes=0-1,4-5']) {
      const res = await servePrivateFile(req({ range: value }), info, never);
      assert.equal(res.status, 416);
      assert.equal(res.headers.get('content-range'), 'bytes */10');
    }
    const wrong = await servePrivateFile(req({ range: 'bytes=2-3' }), info, async () =>
      new Response(source.slice(2, 4), { status: 206, headers: { 'Content-Range': 'bytes 3-4/10' } }));
    assert.equal(wrong.status, 503);
    const truncated = await servePrivateFile(req(), info, async () => new Response(source, { headers: { 'Content-Length': '8' } }));
    assert.equal(truncated.status, 503);
    const chunked = await servePrivateFile(req(), info, async () => new Response(source.slice(0, 7)));
    await assert.rejects(chunked.arrayBuffer());
  });

  it('keeps the complete response when storage ignores Range or when If-Range cannot match', async () => {
    const ignored = await servePrivateFile(req({ Range: 'bytes=3-4' }), info, async () => new Response(source));
    assert.equal(ignored.status, 200);
    assert.equal(ignored.headers.get('accept-ranges'), 'none');
    assert.deepEqual(new Uint8Array(await ignored.arrayBuffer()), source);
    const whole = await servePrivateFile(req({ Range: 'bytes=2-3', 'If-Range': '"previous"' }), info, async range => {
      assert.equal(range, null); return new Response(source);
    });
    assert.equal(whole.headers.get('content-range'), null);
    assert.deepEqual(new Uint8Array(await whole.arrayBuffer()), source);
  });

  it('seeks a file with no recorded size in one upstream request and verifies the selected interval', async () => {
    for (const [value, start, end] of [['bytes=-3', 7, 9], ['bytes=7-', 7, 9], ['bytes=8-200', 8, 9]] as const) {
      let calls = 0;
      const res = await servePrivateFile(req({ range: value }), { ...info, size: null }, async range => {
        calls++;
        assert.equal(range, value);
        return new Response(source.slice(start, end + 1), { status: 206, headers: { 'Content-Range': `bytes ${start}-${end}/10` } });
      });
      assert.equal(calls, 1);
      assert.equal(res.status, 206);
      assert.equal(res.headers.get('Content-Length'), String(end + 1 - start));
      assert.deepEqual(new Uint8Array(await res.arrayBuffer()), source.slice(start, end + 1));
    }
    for (const contentRange of ['bytes 6-9/10', 'bytes 7-9/12', 'bytes 7-9/*']) {
      const wrong = await servePrivateFile(req({ range: 'bytes=-3' }), { ...info, size: null }, async () =>
        new Response(source.slice(7), { status: 206, headers: { 'Content-Range': contentRange } }));
      assert.equal(wrong.status, 503);
    }
  });

  it('returns the discovered length on an unsatisfied range and handles stores that only serve full files', async () => {
    const unsatisfied = async () => new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */10' } });
    const unknown = { ...info, size: undefined };
    const outside = await servePrivateFile(req({ range: 'bytes=11-' }), unknown, unsatisfied);
    assert.equal(outside.status, 416);
    assert.equal(outside.headers.get('Content-Range'), 'bytes */10');
    assert.equal((await servePrivateFile(req({ range: 'bytes=2-3' }), unknown, unsatisfied)).status, 503);
    assert.equal((await servePrivateFile(req({ range: 'bytes=1-3,5-7' }), unknown, never)).status, 416);
    const full = await servePrivateFile(req({ range: 'bytes=-3' }), unknown, async () => new Response(source, { headers: { 'Content-Length': '10' } }));
    assert.equal(full.status, 200);
    assert.equal(full.headers.get('accept-ranges'), 'none');
    assert.deepEqual(new Uint8Array(await full.arrayBuffer()), source);
  });

  it('reads only the requested disk interval for historical orders and releases the descriptor on cancellation', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'oms-order-file-'));
    const filename = localStoragePath(dir, 'part..v2.bin');
    const size = 16 * 1024 * 1024;
    try {
      const handle = await open(filename, 'w');
      try {
        await handle.truncate(size);
        await handle.write(source, 0, source.length, size - source.length);
      } finally { await handle.close(); }
      const read = (request: Request) => servePrivateFile(request, { ...info, size: null },
        range => openLegacyLocalFile(request, filename, range));
      const head = await read(req({}, 'HEAD'));
      assert.equal(head.body, null);
      assert.equal(head.headers.get('Content-Length'), String(size));
      assert.equal(head.headers.get('Accept-Ranges'), 'bytes');
      const end = await read(req({ range: 'bytes=-4' }));
      assert.equal(end.status, 206);
      assert.equal(end.headers.get('Content-Length'), '4');
      assert.equal(await end.text(), '6789');
      const outside = await read(req({ range: `bytes=${size}-` }));
      assert.equal(outside.status, 416);
      const stream = (await read(req())).body!.getReader();
      assert.ok((await stream.read()).value!.length < size);
      await stream.cancel();
      assert.equal((await openLegacyLocalFile(req(), path.join(dir, 'missing'), null)).status, 404);
    } finally {
      await rm(filename, { force: true });
      await rmdir(dir);
    }
  });

  it('serves SVG and HTML as downloads, never echoes control characters, and preserves bytes', async () => {
    for (const mime of ['image/svg+xml', 'text/html']) {
      const res = await servePrivateFile(req(), { ...info, name: 'a/b\r\n"c', mime }, async () => new Response(source));
      assert.ok(res.headers.get('content-disposition')!.startsWith('attachment; filename="a_b___c"'));
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.deepEqual(new Uint8Array(await res.arrayBuffer()), source);
    }
  });

  it('signs the authorized object on demand and forwards Range and abort without cookies', async () => {
    let signed = 0, fetched = 0;
    const request = req({ Range: 'bytes=4-5', Cookie: 'session=private' });
    const locals = { supabase: { storage: { from(bucket: string) {
      assert.equal(bucket, 'files');
      return { createSignedUrl: async (key: string, ttl: number) => {
        signed++; assert.equal(key, 'orders/k'); assert.ok(ttl <= 60);
        return { data: { signedUrl: 'https://storage.test/signed' }, error: null };
      } };
    } } } } as any;
    const res = await servePrivateFile(request, info, range => fetchPrivateObject(locals, 'files', 'orders/k', request, range,
      async (url, init) => {
        fetched++; assert.equal(url, 'https://storage.test/signed'); assert.equal(init?.signal, request.signal);
        assert.equal(init?.redirect, 'error'); assert.equal(init?.credentials, 'omit');
        const h = new Headers(init?.headers); assert.equal(h.get('range'), 'bytes=4-5'); assert.equal(h.get('cookie'), null);
        return new Response(source.slice(4, 6), { status: 206, headers: { 'Content-Range': 'bytes 4-5/10' } });
      }));
    assert.equal(await res.text(), '45'); assert.equal(signed, 1); assert.equal(fetched, 1);
    assert.equal(res.headers.get('Location'), null);
  });

  it('starts displaying a response before its final chunk and cancels storage on close', async () => {
    let canceled = false;
    const upstream = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(source.slice(0, 2)); },
      cancel() { canceled = true; }
    });
    const res = await servePrivateFile(req(), info, async () => new Response(upstream, { headers: { 'Content-Length': '10' } }));
    const reader = res.body!.getReader();
    assert.deepEqual((await reader.read()).value, source.slice(0, 2));
    await reader.cancel();
    assert.ok(canceled);
  });
});
