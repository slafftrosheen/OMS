import { readFileSync } from 'node:fs';
import { cadAttachment } from '../../src/lib/server/files/cad-attachment';
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { GET as listChat } from '../../src/routes/api/chat/attachments/+server';
import { GET as roomMessages } from '../../src/routes/api/chat/messages/+server';
import { GET as listStation, POST as uploadStation } from '../../src/routes/api/station-attachments/+server';
import { GET as openChatFile } from '../../src/routes/api/chat/attachments/[id]/+server';

const pdf = { id: 'drawing-id', message_id: 'message-id', file_name: 'Cut sheet.pdf', file_type: 'application/pdf',
  file_size: 4096, attachment_kind: 'file', storage_bucket: 'chat-attachments' };

function database(tables: Record<string, unknown[]>, calls: string[] = []) {
  return {
    from(table: string) {
      calls.push(table);
      const data = tables[table] ?? [];
      const query: any = {
        select: () => query, eq: () => query, in: () => query, order: () => query, limit: () => query,
        range: (from: number, to: number) => { calls.push(`range ${from} ${to}`); return query; },
        maybeSingle: async () => ({ data: data[0] ?? null, error: null }),
        then: (resolve: any, reject: any) => Promise.resolve({ data, error: null, count: data.length }).then(resolve, reject)
      };
      return query;
    }
  };
}

describe('chat and station attachment views', () => {
  it('lists files with durable URLs without signing each object or exposing its bucket key', async () => {
    const response = await listChat({ url: new URL('https://oms/api/chat/attachments?roomId=general'),
      locals: { user: { id: 'actor' }, supabase: database({ chat_attachments: [{ ...pdf, storage_path: 'private/path' }] }) }
    } as any);
    assert.equal(response.status, 200);
    const [file] = (await response.json()).attachments;
    assert.match(file.url, /\/api\/chat\/attachments\/drawing-id$/);
    assert.equal(file.messageId, pdf.message_id);
    assert.equal(file.fileName, pdf.file_name);
    assert.equal(file.storage_path, undefined);
  });

  it('room history restores linked files and replaces an expired JSON copy while keeping legacy links', async () => {
    const message = { id: pdf.message_id, room_id: 'general', created_at: '2026-11-20T10:00:00Z', text: 'proof',
      attachments: ['legacy.pdf', { id: pdf.id, url: 'https://old.invalid/expired', kind: 'file' }] };
    const response = await roomMessages({ url: new URL('https://oms/api/chat/messages?roomId=general'),
      locals: { user: {}, supabase: database({ chat_messages: [message], chat_attachments: [pdf] }) } } as any);
    assert.equal(response.status, 200);
    const files = (await response.json()).messages[0].attachments;
    assert.equal(files.length, 2);
    assert.equal(files[0], 'legacy.pdf');
    assert.match(files[1].url, /\/api\/chat\/attachments\/drawing-id$/);
  });

  it('uses a single public profile lookup per station page and delivers original and thumbnail on demand', async () => {
    const calls: string[] = [];
    const row = { id: 'proof', uploaded_by: 'maker', file_name: 'proof.jpg', thumbnail_path: 'thumb.jpg' };
    const response = await listStation({ url: new URL('https://oms/api/station-attachments?page=2&limit=10'),
      locals: { user: {}, supabase: database({ station_attachments: [row], profiles: [{ id: 'maker', display_name: 'Maker' }] }, calls) }
    } as any);
    assert.deepEqual(calls, ['station_attachments', 'range 10 19', 'profiles']);
    const [file] = (await response.json()).data;
    assert.match(file.url, /\/api\/station-attachments\/proof$/);
    assert.equal(file.thumbnailUrl, file.url + '?thumbnail=1');
    assert.equal(file.uploaded_by_user.display_name, 'Maker');
  });

  it('keeps revoked files and voice bytes out of the general file route', async () => {
    for (const rows of [[], [{ ...pdf, attachment_kind: 'voice' }], [{ ...pdf, file_type: 'audio/ogg' }]]) {
      await assert.rejects(() => openChatFile({ locals: { user: {}, supabase: database({ chat_attachments: rows }) },
        params: { id: pdf.id }, url: new URL('https://oms/file'), request: new Request('https://oms/file') } as any) as Promise<Response>,
        (err: any) => err.status === 404);
    }
  });

  it('accepts generic browser MIME for PDF and rejects a conflicting image type before storage', async () => {
    const inserts: any[] = [], uploads: any[] = [];
    const locals = { user: { id: 'actor' }, supabase: {
      storage: { from: () => ({ upload: async (path: string, _data: unknown, options: any) => { uploads.push({ path, payload: _data, ...options }); return {}; } }) },
      from: () => ({ insert: (row: any) => { inserts.push(row); return { select: () => ({ single: async () => ({ data: { id: 'file', ...row } }) }) }; } })
    } };
    const submit = (type: string, name = 'Proof.pdf', data: BlobPart = '%PDF-1.7') => {
      const form = new FormData();
      form.set('file', new File([data], name, { type }));
      form.set('orderId', 'order'); form.set('station', 'CNC');
      return uploadStation({ locals, request: new Request('https://oms/api/station-attachments', { method: 'POST', body: form }) } as any) as Promise<Response>;
    };
    assert.equal((await submit('application/octet-stream')).status, 201);
    assert.equal(uploads[0].contentType, 'application/pdf');
    assert.ok(uploads[0].payload instanceof Blob);
    assert.equal(uploads[0].payload.type,'application/pdf');
    assert.equal(await uploads[0].payload.text(),'%PDF-1.7');
    assert.ok(uploads[0].path.endsWith('.pdf'));
    assert.equal(inserts[0].file_type, 'application/pdf');
    await assert.rejects(() => submit('image/png'), (err: any) => err.status === 400);
    await assert.rejects(() => submit('application/octet-stream','Wrong.cdr'), (err: any) => err.status === 400);
    assert.equal(uploads.length, 1);
    const dxf = readFileSync('tests/fixtures/cad/production-reference.dxf');
    const eps = readFileSync('tests/fixtures/cad-external/artwork.eps');
    for (const [name, data, mime] of [
      ['Cut.dfx',dxf,'application/dxf'], ['Cut.DXF',dxf,'application/dxf'], ['Proof.eps',eps,'application/postscript']
    ] as const) {
      assert.equal((await submit('text/plain', name, new Uint8Array(data))).status, 201);
      assert.equal(uploads.at(-1).contentType, mime);
      assert.equal(inserts.at(-1).file_name, name);
      assert.equal(inserts.at(-1).mime_type, mime);
    }
    assert.equal(cadAttachment({ name:'wrong.dxf',type:'text/plain' },eps),null);
    assert.equal(cadAttachment({ name:'wrong.cdr',type:'application/zip' },eps),null);
    assert.equal(cadAttachment({ name:'wrong.eps',type:'image/png' },eps),null);
  });
});
