import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { GET } from '../../src/routes/api/toolkit/assets/[board]/library/+server';
import { importToolkitFiles } from '../../src/lib/components/canvas/toolkit-media-import';

const board = '12f77100-9519-49cb-aede-c3b7e5988d25';
const idOf = (n: number) => 'aaaaaaaa-0000-4000-a000-' + String(n).padStart(12, '0');
const time = '2026-11-27T15:23:17.567891+00:00';
const row = (n: number, created_at = time) => ({
  id: idOf(n), created_at, file_name: `Drawing ${n}.pdf`, mime_type: 'application/pdf', bytes: 8
});

function projectAssets(rows: ReturnType<typeof row>[]) {
  const statements: string[] = [];
  const supabase = { from(table: string) {
    statements.push(table);
    let matches = rows;
    const query = {
      select() { return query; },
      eq(column: string, value: string) {
        assert.equal(column, table === 'canvas_documents' ? 'id' : 'canvas_id'); assert.equal(value, board);
        return query;
      },
      maybeSingle: async () => ({ data: { id: board }, error: null }),
      or(filter: string) {
        const m = /^created_at\.lt\.([^,]+),and\(created_at\.eq\.([^,]+),id\.lt\.([^)]*)\)$/.exec(filter);
        assert.ok(m); assert.equal(m[1], m[2]);
        matches = matches.filter(r => r.created_at < m[1] || r.created_at === m[1] && r.id < m[3]);
        return query;
      },
      order(column: string, opts: { ascending: boolean }) { statements.push(column); assert.equal(opts.ascending, false); return query; },
      async limit(n: number) {
        return { data: [...matches].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id)).slice(0, n), error: null };
      }
    };
    return query;
  } };
  const read = async (cursor?: string, role = 'RD') => {
    const url = new URL('http://oms.test/api/toolkit/assets/' + board + '/library');
    if (cursor !== undefined) url.searchParams.set('cursor', cursor);
    return GET({ locals: { user: { id: board, role }, supabase }, params: { board }, url } as any);
  };
  return { read, statements };
}

describe('Toolkit saved files', () => {
  it('keeps older files reachable when timestamps tie and the library changes between pages', async () => {
    const rows = Array.from({ length: 123 }, (_, i) => row(i));
    const expected = [...rows].reverse().map(r => r.id);
    const { read, statements } = projectAssets(rows);
    const first = await read();
    assert.equal(first.headers.get('cache-control'), 'private, no-store');
    const { files, nextCursor } = await first.json();
    assert.equal(files.length, 50);
    assert.ok(nextCursor.startsWith(time + '|'));
    assert.equal(files[0].url, `/api/toolkit/assets/${board}/${expected[0]}`);
    rows.push(row(900, '2026-11-28T00:00:00Z'));
    rows.splice(rows.findIndex(r => r.id === files.at(-1).id), 1);
    const second = await (await read(nextCursor)).json();
    const final = await (await read(second.nextCursor)).json();
    assert.equal(final.nextCursor, null);
    assert.deepEqual([...files, ...second.files, ...final.files].map(r => r.id), expected);
    assert.deepEqual(statements.slice(0, 4), ['canvas_documents', 'toolkit_assets', 'created_at', 'id']);
  });

  it('rejects malformed page tokens before querying and requires an eligible role', async () => {
    const { read, statements } = projectAssets([]);
    for (const cursor of ['', '2026|bad', time + '|' + board + '|extra', 'now()|' + board]) {
      await assert.rejects(read(cursor), { status: 400 });
    }
    await assert.rejects(read(undefined, 'Operator'), { status: 403 });
    assert.deepEqual(statements, []);
  });

  it('keeps an acknowledged upload in its original library when its canvas is closed', async () => {
    const controller = new AbortController(), original = globalThis.fetch;
    const endpoint = '/factory/api/toolkit/assets/' + board;
    let uploads = 0, placements = 0;
    globalThis.fetch = async (url, init) => {
      assert.equal(url, endpoint); assert.equal(init?.signal, controller.signal);
      if (init?.method !== 'POST') return Response.json({ ready: true });
      uploads++; controller.abort();
      return Response.json({ id: idOf(3), mime: 'application/pdf', fileName: 'Drawing.pdf', bytes: 8 });
    };
    try {
      const file = new File(['%PDF-1.7'], 'Drawing.pdf', { type: 'application/pdf' });
      const result = await importToolkitFiles({ createShape() { placements++; } }, board, [file, file], undefined,
        undefined, { base: '/factory', signal: controller.signal });
      assert.equal(uploads, 1); assert.equal(placements, 0);
      assert.equal(result.imported, 0);
      assert.deepEqual(result.stored.map(f => f.url), [`/api/toolkit/assets/${board}/${idOf(3)}`]);
    } finally { globalThis.fetch = original; }
  });
});
