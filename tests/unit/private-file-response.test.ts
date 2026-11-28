import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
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
        assert.deepEqual(range, { start, end });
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
