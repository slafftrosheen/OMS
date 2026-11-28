import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {fetchAllOrderFiles,fetchOrderFilePage,fetchOrderFileWindow,fetchOrderFilesCount,orderFilePageUrl} from '../../src/lib/order/order-files-client';

const read=(path:string)=>readFileSync(path,'utf8');
const records=Array.from({length:237},(_,i)=>({id:`file-${i}`,mimeType:'application/pdf'}));
function mockFetch(rows=records,overrideTotal?:number): typeof fetch {
  return (async (input:RequestInfo|URL)=>{
    const params=new URL(String(input),'https://localhost').searchParams;
    const offset=Number(params.get('offset')),limit=Number(params.get('limit'));
    return new Response(JSON.stringify(rows.slice(offset,offset+limit)),{
      headers:{'X-Total-Count':String(overrideTotal??rows.length)}
    });
  }) as typeof fetch;
}
describe('OMS-R18 canonical attachment pagination',()=>{
  it('preserves plain-array response compatibility while validating exact totals',async()=>{
    const result=await fetchOrderFilePage('order-1',50,50,mockFetch());
    expect(result.total).toBe(237);
    expect(result.files).toHaveLength(50);
    expect(result.files[0].id).toBe('file-50');
    expect(await fetchOrderFilesCount('order-1',mockFetch())).toBe(237);
  });
  it('opens a bounded file window and returns to the final surviving page after deletions',async()=>{
    const calls:number[]=[];
    const fetcher:typeof fetch=(input,init)=>{
      calls.push(Number(new URL(String(input),'https://localhost').searchParams.get('offset')));
      return mockFetch(records.slice(0,62))(input,init);
    };
    const page=await fetchOrderFileWindow('order-1',200,fetcher);
    expect(calls).toEqual([200,50]);
    expect(page.offset).toBe(50);
    expect(page.files).toHaveLength(12);
    expect(page.files[11].id).toBe('file-61');
    await expect(fetchOrderFileWindow('order-1',0,mockFetch(records.slice(0,2),3))).rejects.toThrow();
    await expect(fetchOrderFileWindow('order-1',0,mockFetch([records[0],records[0]]))).rejects.toThrow();
  });
  it('loads all pages, including files beyond both historical limits',async()=>{
    const all=await fetchAllOrderFiles('order-1',mockFetch());
    expect(all).toHaveLength(237);
    expect(all[236].id).toBe('file-236');
  });
  it('rejects missing counts and inconsistent page totals',async()=>{
    const noHeader=(async()=>new Response('[]')) as typeof fetch;
    await expect(fetchOrderFilePage('id',0,50,noHeader)).rejects.toThrow('exact count');
    await expect(fetchAllOrderFiles('id',mockFetch(records,999))).rejects.toThrow();
    expect(()=>orderFilePageUrl('id',-1,50)).toThrow();
    expect(()=>orderFilePageUrl('id',0,101)).toThrow();
  });
  it('counts RLS-visible junction links, not one arbitrary capped page',()=>{
    const api=read('src/routes/api/files/+server.ts');
    expect(api).toContain("{ count: 'exact' }");
    expect(api).toContain("'X-Total-Count': String(count)");
    expect(api).toContain("'Cache-Control': 'private, no-store'");
    expect(api).toContain(".order('id', { ascending: false })");
  });
  it('uses shared pagination everywhere that displays order file choices and counts',()=>{
    for(const p of ['src/lib/order/RevisionIntelligence.svelte',
      'src/lib/order/OrderIntakeAssistant.svelte'])
      expect(read(p)).toContain('fetchAllOrderFiles');
    expect(read('src/lib/order/OrderFiles.svelte')).toContain('loadFiles(false)');
    const editor=read('src/routes/orders/[id]/edit/+page.svelte');
    const detail=read('src/routes/orders/[id]/+page.svelte');
    expect(editor).toContain('fetchOrderFilesCount(id,');
    expect(editor).toContain('signal:scope.signal');
    expect(editor).toContain('if(!scope.isCurrent())return null;');
    expect(detail).toContain('fetchOrderFilesCount(requestedId,');
    expect(detail).toContain('version === requestVersion');
    expect(read('src/routes/orders/[id]/edit/+page.ts')).not.toContain('const filesRes');
  });
  it('updates local views only after successful mutation and retains error feedback',()=>{
    const panel=read('src/lib/order/OrderFiles.svelte');
    expect(panel).toContain('announceOrderFilesChanged(id)');
    expect(panel).toContain('onChanged?.()');
    expect(panel).toContain('if (mounted && id === orderId && failed.length) fileError');
    expect(panel).toContain('if (version !== requestVersion || id !== orderId) return');
  });
  it('preserves delete errors across a reconciliation refresh and rejects inconsistent next pages',()=>{
    const panel=read('src/lib/order/OrderFiles.svelte');
    expect(panel).toContain('if (mounted && id === orderId && deletionError) fileError = deletionError');
    expect(panel).toContain('if (!reset && files.length < result.total && !result.files.length)');
    expect(panel).toContain('if (!reset && result.files.some(f => files.some');
  });
  it('localizes all newly exposed file operations',()=>{
    for(const lang of ['en','ru','lv']){
      const translations=JSON.parse(read(`src/locales/${lang}.json`)).orderFiles;
      expect(Object.keys(translations).length).toBe(11);
      expect(translations.loadMore.length).toBeGreaterThan(5);
    }
  });
});
