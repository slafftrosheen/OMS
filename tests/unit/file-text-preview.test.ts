import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { File as NodeFile } from 'node:buffer';
import { loadTextPreview, TEXT_PREVIEW_BYTES } from '../../src/lib/files/file-text-preview';

function read(data: BlobPart, name = 'instructions.txt', type = 'text/plain') {
  const file = new NodeFile([data as any], name, {type}) as unknown as File;
  return loadTextPreview(file, name, type, new AbortController().signal);
}

async function withUrl(fetcher: typeof fetch, fn: () => Promise<void>) {
  const original = globalThis.fetch, descriptor = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', { configurable: true, value: new URL('https://oms.test/files') });
  globalThis.fetch = fetcher;
  try { await fn(); } finally {
    globalThis.fetch = original;
    if (descriptor) Object.defineProperty(globalThis, 'location', descriptor);
    else Reflect.deleteProperty(globalThis, 'location');
  }
}

describe('bounded instruction and parts-list previews', () => {
  it('decodes Unicode BOMs, preserves original newlines and literal content, and accepts empty files', async () => {
    const original = 'Rīga\r\nЛицевая панель < 8 × 30';
    assert.deepEqual(await read('\ufeff' + original), { text: original, partial: false });
    const le = Buffer.from('\ufeff' + original, 'utf16le');
    for (const bytes of [le, Buffer.from(le).swap16()]) {
      const result = await read(new Uint8Array(bytes), 'instructions.txt', 'text/plain;charset=us-ascii');
      assert.equal(result.text, original);
    }
    assert.deepEqual(await read(''), { text: '', partial: false });
  });

  it('displays delimited values without treating quoted text, newlines or formula cells as markup', async () => {
    const us = await read('Material,Notes\r\n"ALU, 3mm","edge\r\nfinish ""mirror"""\r\n,=2+2\r\n', 'bill.csv');
    assert.deepEqual(us.rows, [['Material', 'Notes'], ['ALU, 3mm', 'edge\r\nfinish "mirror"'], ['', '=2+2']]);
    assert.deepEqual((await read('Platums;Augstums\n10,5;30,2', 'bill.csv')).rows, [['Platums','Augstums'], ['10,5','30,2']]);
    assert.deepEqual((await read('1\t"two\tparts"\t', 'bill.tsv')).rows, [['1','two\tparts','']]);
    assert.equal((await read('one,"unclosed', 'bill.csv')).text, 'one,"unclosed');
  });

  it('bounds bytes, rows, columns and partial records without cutting characters in half', async () => {
    const data = 'x'.repeat(TEXT_PREVIEW_BYTES - 1) + 'Ā more';
    assert.deepEqual(await read(data), { text: data.slice(0, TEXT_PREVIEW_BYTES - 1), partial: true });
    const rows = Array.from({ length: 210 }, (_, i) => String(i));
    assert.deepEqual(await read(rows.join('\n')), { text: rows.slice(0, 200).join('\n'), partial: true });
    const csv = await read(rows.join(',') + '\n' + 'c\n'.repeat(209), 'bill.csv');
    assert.equal(csv.rows?.length, 200); assert.equal(csv.rows?.[0].length, 32); assert.ok(csv.partial);
    const partial = await read('A,B\nLong,"' + 'e'.repeat(TEXT_PREVIEW_BYTES) + '"', 'bill.csv');
    assert.deepEqual(partial.rows, [['A','B']]); assert.ok(partial.partial);
  });

  it('requests and consumes only the prefix, including when Storage ignores the Range', async () => {
    const signal = new AbortController().signal;
    let calls = 0, canceled = false;
    await withUrl(async (_url, init) => {
      assert.equal(new Headers(init?.headers).get('range'), 'bytes=0-' + TEXT_PREVIEW_BYTES);
      assert.equal(init?.credentials, 'same-origin'); assert.equal(init?.signal, signal);
      if (++calls === 1) return new Response('one\ntwo\nrest', {
        status: 206, headers: { 'Content-Range': 'bytes 0-11/250000', 'Content-Type': 'text/plain' }
      });
      return new Response(new ReadableStream<Uint8Array>({
        start(controller) { controller.enqueue(new Uint8Array(TEXT_PREVIEW_BYTES + 8192).fill(65)); },
        cancel() { canceled = true; }
      }));
    }, async () => {
      const file = '/api/files/order_file/download';
      const slice = await loadTextPreview(file, 'work.txt', 'text/plain', signal);
      assert.deepEqual(slice, { text: 'one\ntwo\nrest', partial: true });
      const ignored = await loadTextPreview(file, 'work.txt', '', signal);
      assert.ok(ignored.partial); assert.equal(ignored.text.length, TEXT_PREVIEW_BYTES); assert.ok(canceled);
    });
  });

  it('rejects binary data, markup responses, unexpected ranges and pre-aborted reads', async () => {
    await assert.rejects(read('before\0after'));
    await assert.rejects(read('<svg viewBox="0 0 2 2"/>', 'note.txt'));
    await assert.rejects(read('<html>Login</html>', 'sheet.csv'));
    await assert.rejects(read('snippet', 'snippet.svg', 'text/plain'));
    const controller = new AbortController(), file = '/api/chat/attachments/file';
    let calls = 0;
    await withUrl(async () => ++calls === 1 ? new Response('log in', { headers: { 'Content-Type': 'text/html' } })
      : new Response('oops', { status: 206, headers: { 'Content-Range': 'bytes 10-13/50' } }), async () => {
      await assert.rejects(loadTextPreview(file, 'notes.txt', '', controller.signal));
      await assert.rejects(loadTextPreview(file, 'notes.txt', '', controller.signal));
      controller.abort(); await assert.rejects(loadTextPreview(file, 'notes.txt', '', controller.signal));
      assert.equal(calls, 2);
    });
  });
});

