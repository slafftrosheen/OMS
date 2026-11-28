<script lang="ts">
  import {onDestroy, untrack} from 'svelte';
  import {t} from 'svelte-i18n';
  import {base} from '$app/paths';
  import {orderDetailUrl,workspaceUrl} from '$lib/order/workspace-navigation';
  import OrderProfileSheet from '$lib/order/OrderProfileSheet.svelte';
  import {orderSheetAccountKey, readOrderSheetSnapshot, type OrderSheetSnapshot} from '$lib/order/order-sheet';
  import {currentUser} from '$lib/auth/authState.svelte';
  import {fetchOrderFileWindow, ORDER_FILE_PAGE_SIZE} from '$lib/order/order-files-client';
  import FilePreviewDialog from '$lib/files/FilePreviewDialog.svelte';
  import {filePreviewKind} from '$lib/files/file-preview';
  import {stageStateLabel} from '$lib/order/operator-ui';

  type FileRow={id:string;originalName?:string;mimeType?:string;size?:number};
  type ConsumptionRow={station:string;sku?:string|null;name?:string|null;
    total_quantity:number|string;last_logged_at?:string|null};
  let {orderId,station,onClose}:{
    orderId:string;station:string;onClose:()=>void;
  }=$props();

  let busy=$state(true);
  let issue=$state('');
  let order=$state<OrderSheetSnapshot|null>(null);
  let loadedAccount=$state<string|null>(null);
  let loadedStation=$state<string|null>(null);
  let ownerKey=$derived(orderSheetAccountKey($currentUser));
  let currentOrderVisible=$derived(order?.id===orderId && loadedStation===station &&
    !!ownerKey && loadedAccount===ownerKey);
  let files=$state<FileRow[]>([]);
  let fileTotal=$state<number|null>(null);
  let fileOffset=$state(0), loadingFiles=$state(false), failedOffset=$state<number|null>(null);
  let previewFile=$state<FileRow|null>(null);
  const downloadUrl=(id:string)=>`${base}/api/files/${encodeURIComponent(id)}/download`;

  function fileWindow(id:string, offset:number, signal:AbortSignal) {
    return fetchOrderFileWindow<FileRow>(id,offset,(path,options)=>fetch(`${base}${path}`,{...options,signal}));
  }
  async function showFilePage(offset:number) {
    if (busy || loadingFiles || !currentOrderVisible) return;
    const version=requestVersion, signal=controller.signal;
    const id=orderId, account=ownerKey, fromStation=station;
    const current=()=>version===requestVersion && !signal.aborted && account===ownerKey &&
      id===orderId && fromStation===station;
    loadingFiles=true;failedOffset=null;
    try {
      const page=await fileWindow(id,offset,signal);
      if (!current()) return;
      files=page.files;fileOffset=page.offset;fileTotal=page.total;
    } catch {
      if (current()) failedOffset=offset;
    } finally {
      if (current()) loadingFiles=false;
    }
  }
  let currentStage=$state<{state:string;blocked_reason?:string|null;notes?:string|null;
    consumption_skipped?:boolean;consumption_skipped_reason?:string|null}|null>(null);
  let consumed=$state<ConsumptionRow[]>([]);
  let consumptionUnavailable=$state(false);
  let requestVersion=0;
  let controller=new AbortController();
  async function refresh(){
    const version=++requestVersion;
    const requestedId=orderId, requestedStation=station, account=ownerKey;
    controller.abort();
    controller=new AbortController();
    const signal=controller.signal;
    const isCurrent=()=>version===requestVersion && !signal.aborted && orderId===requestedId &&
      station===requestedStation && ownerKey===account;
    busy=true;issue='';
    fileOffset=0;loadingFiles=false;failedOffset=null;previewFile=null;
    order=null;files=[];fileTotal=null;currentStage=null;
    consumed=[];consumptionUnavailable=false;
    if(!account){busy=false;issue=$t('orderSheet.accessDenied');return;}
    try{
      // These are existing authenticated RLS-backed endpoints, never
      // model-created specifications or caller-supplied profile JSON.
      const firstFiles=fileWindow(requestedId,0,signal).catch(()=>null);
      const [orderResponse,stagesResponse,consumptionResponse]=await Promise.all([
        fetch(`${base}/api/draft-orders/${encodeURIComponent(requestedId)}`,{cache:'no-store',signal}),
        fetch(`${base}/api/orders/${encodeURIComponent(requestedId)}/stages`,{cache:'no-store',signal}),
        fetch(`${base}/api/orders/${encodeURIComponent(requestedId)}/consumption`,{cache:'no-store',signal})
      ]);
      if(!orderResponse.ok)throw Error($t(orderResponse.status===401 || orderResponse.status===403
        ? 'orderSheet.accessDenied' : 'productionPacket.loadFailed'));
      const snapshot=readOrderSheetSnapshot(await orderResponse.json(),requestedId);
      if(!snapshot || !['CONFIRMED','IN_PRODUCTION','READY_TO_LOAD','ON_HOLD'].includes(snapshot.status))
        throw Error($t('productionPacket.loadFailed'));
      if(!stagesResponse.ok)throw Error($t('productionPacket.loadFailed'));
      const stages=await stagesResponse.json();
      const found=Array.isArray(stages)?stages.find(
        (row:{station?:string;draft_order_id?:string;state?:string})=>
          row.station===requestedStation && row.draft_order_id===requestedId &&
          typeof row.state==='string'
      ):null;
      if(!found)throw Error($t('productionPacket.loadFailed'));
      let ledger:ConsumptionRow[]=[];
      let ledgerError=!consumptionResponse.ok;
      if(!ledgerError){
        const rows=await consumptionResponse.json().catch(()=>null);
        if(!Array.isArray(rows))ledgerError=true;
        else ledger=rows.filter((row:unknown)=>row!==null&&typeof row==='object'&&
          typeof (row as ConsumptionRow).station==='string'&&
          (typeof (row as ConsumptionRow).total_quantity==='number'||
            typeof (row as ConsumptionRow).total_quantity==='string'))
          .slice(0,100);
      }
      if(!isCurrent())return;
      currentStage={state:found.state,blocked_reason:found.blocked_reason,notes:found.notes,
        consumption_skipped:found.consumption_skipped,
        consumption_skipped_reason:found.consumption_skipped_reason};
      consumed=ledger;consumptionUnavailable=ledgerError;
      order=snapshot;loadedAccount=account;loadedStation=requestedStation;
      busy=false;loadingFiles=true;
      const filePage=await firstFiles;
      if (!isCurrent()) return;
      loadingFiles=false;
      if (filePage) {
        files=filePage.files;fileTotal=filePage.total;fileOffset=filePage.offset;
      } else failedOffset=0;
    }catch(error){
      if(isCurrent()){
        // Never present an old production profile as current after a failed refresh.
        order=null;files=[];fileTotal=null;currentStage=null;
        consumed=[];consumptionUnavailable=false;
        issue=error instanceof Error && error.message===$t('orderSheet.accessDenied')
          ? error.message : $t('productionPacket.loadFailed');
      }
    }finally{if(isCurrent())busy=false;}
  }
  $effect(()=>{
    const id=orderId, selectedStation=station, account=ownerKey;
    untrack(()=>{if(id && selectedStation)void refresh();});
  });
  onDestroy(()=>{requestVersion++;controller.abort();});
  const fileSize=(bytes?:number)=>typeof bytes==='number'
    ?(bytes/1024/1024).toFixed(2)+' MiB':'—';
</script>

<section class="packet" aria-label={$t('productionPacket.title')}>
  <header class="packet-heading">
    <div>
      <h2>{$t('productionPacket.title')} · {station}</h2>
      <p>{$t('productionPacket.originalOnly')}</p>
    </div>
    <button type="button" onclick={onClose} aria-label={$t('productionPacket.close')}>
      ×
    </button>
  </header>
  {#if currentOrderVisible && currentStage && !busy && !issue}
    <div class="packet-status">
      <strong>{stageStateLabel(currentStage.state)}</strong>
      {#if currentStage.state==='BLOCKED' || currentStage.state==='REWORK'}
        <p role="alert">{$t('productionPacket.held')}</p>
      {/if}
      {#if currentStage.blocked_reason &&
        (currentStage.state==='BLOCKED' || currentStage.state==='REWORK')}
        <p class="reason">{$t('productionPacket.blockReason')}: {currentStage.blocked_reason}</p>
      {/if}
      {#if currentStage.notes}
        <p class="reason">{$t('productionPacket.stationNotes')}: {currentStage.notes}</p>
      {/if}
      {#if currentStage.consumption_skipped===true}
        <p role="status">{$t('productionExecution.materialSkipRecorded')}
          {currentStage.consumption_skipped_reason??''}</p>
      {/if}
    </div>
  {/if}
  <button class="refresh" type="button" disabled={busy} onclick={refresh}>
    {$t('productionPacket.refresh')}
  </button>
  {#if busy}
    <p role="status">{$t('productionPacket.loading')}</p>
  {:else if issue}
    <p role="alert" class="alert">{issue}</p>
  {:else if currentOrderVisible && order}
    <p class="order-meta">
      <strong>{order.poNumber??order.title??order.id}</strong>
      · {order.clientName??'—'}
      · {$t('productionPacket.deadline')}: {order.deadline??'—'}
    </p>
    <nav class="packet-links" aria-label={$t('orderSheet.supportTitle')}>
      <a class="order-link" href={base+workspaceUrl(order.id,'canvas')}>{$t('orderWorkspace.sections.canvas')}</a>
      <a class="order-link" href={base+orderDetailUrl(order.id,'files')}>{$t('orderWorkspace.sections.files')}</a>
      <a class="order-link" href={base+orderDetailUrl(order.id,'consumption')}>{$t('orderDetail.tabs.consumption')}</a>
    </nav>
    {#key `${loadedAccount}:${order.id}:${order.updatedAt}`}
      <OrderProfileSheet profiles={order.profiles} />
    {/key}
    <h3>{$t('productionPacket.drawings')} ({fileTotal??'—'})</h3>
    {#if failedOffset!==null}
      <p class="alert" role="alert">{$t('orderFiles.loadError')}
        <button type="button" onclick={()=>void showFilePage(failedOffset ?? 0)}>{$t('common.retry')}</button>
      </p>
    {/if}
    {#if fileTotal===0}
      <p class="alert" role="alert">{$t('productionPacket.noFiles')}</p>
    {:else if files.length}
      <ul class="files packet-files" aria-busy={loadingFiles}>
        {#each files as file (file.id)}
          {@const name=file.originalName || file.id}
          <li>
            {#if filePreviewKind(name,file.mimeType)!=='other'}
              <button class="file-name" type="button" onclick={()=>previewFile=file}
                aria-label={`${$t('common.preview')} · ${name}`}>{name}</button>
            {:else}<span class="file-name">{name}</span>{/if}
            <small>{fileSize(file.size)}</small>
            <a href={downloadUrl(file.id)} download={name} aria-label={`${$t('orderFiles.download')} · ${name}`}>
              {$t('orderFiles.download')}
            </a>
          </li>
        {/each}
      </ul>
      {#if fileTotal!==null && fileTotal>ORDER_FILE_PAGE_SIZE}
        <nav class="packet-pages" aria-label={$t('productionPacket.drawings')}>
          <button type="button" disabled={loadingFiles || !fileOffset}
            onclick={()=>void showFilePage(Math.max(0,fileOffset-ORDER_FILE_PAGE_SIZE))}>{$t('common.previous_page')}</button>
          <small>{fileOffset+1}–{fileOffset+files.length} / {fileTotal}</small>
          <button type="button" disabled={loadingFiles || fileOffset+files.length>=fileTotal}
            onclick={()=>void showFilePage(fileOffset+ORDER_FILE_PAGE_SIZE)}>{$t('common.next_page')}</button>
        </nav>
      {/if}
    {/if}
    {#if loadingFiles}<p role="status">{$t('orderFiles.loading')}</p>{/if}
    {#if previewFile}
      <FilePreviewDialog src={downloadUrl(previewFile.id)+'?inline=true'} downloadUrl={downloadUrl(previewFile.id)}
        name={previewFile.originalName || previewFile.id} mime={previewFile.mimeType} onClose={()=>previewFile=null}/>
    {/if}
    <h3>{$t('productionExecution.ledger')}</h3>
    {#if consumptionUnavailable}
      <p class="alert" role="status">{$t('productionExecution.ledgerUnavailable')}</p>
    {:else if consumed.length===0}
      <p class="muted">{$t('productionExecution.noDeclaredMaterials')}</p>
    {:else}
      <ul class="files">
        {#each consumed as item,i (i)}
          <li>
            <span>{item.station} · {item.sku??item.name??'—'}</span>
            <strong>{item.total_quantity}</strong>
          </li>
        {/each}
      </ul>
      {#if consumed.length>=100}
        <p class="muted">{$t('productionExecution.ledgerPartial')}</p>
      {/if}
    {/if}
    <a class="order-link" href={`${base}/orders/${encodeURIComponent(orderId)}`}>
      {$t('productionPacket.fullOrder')}
    </a>
  {/if}
</section>

<style>
  .packet{display:grid;gap:.8rem;max-height:min(90vh,1000px);overflow:auto;
    padding:1rem;color:var(--text);background:var(--bg-1);min-width:min(620px,85vw)}
  .packet-heading{display:flex;justify-content:space-between;align-items:flex-start;gap:1rem}
  .packet-heading h2{margin:0;font-size:1.1rem}
  .packet-heading p,.muted{color:var(--muted);font-size:.81rem;margin:.3rem 0}
  .packet-heading button{min-width:44px;min-height:44px}
  .packet h3{margin:.7rem 0 0;font-size:1rem}
  .packet-links{display:flex;gap:.5rem;flex-wrap:wrap}
  .packet-status{border:1px solid var(--border);border-radius:10px;padding:.75rem;
    overflow-wrap:anywhere}
  .packet-status{background:var(--bg-2)}
  .packet-status p{margin:.3rem 0}
  .reason,.alert{color:var(--error)}
  .order-meta{font-size:.84rem;overflow-wrap:anywhere}
  button,.order-link{cursor:pointer;border:1px solid var(--border);
    border-radius:8px;padding:.55rem .75rem;background:var(--bg-2);color:var(--text);
    width:fit-content;min-height:38px;text-decoration:none}
  button:disabled{opacity:.5;cursor:default}
  .files{display:grid;gap:.4rem;margin:0;padding-left:1.2rem}
  .files li{display:flex;justify-content:space-between;gap:.8rem;
    flex-wrap:wrap;font-size:.84rem;overflow-wrap:anywhere}
  .files a{color:var(--brand);min-width:0}
  .packet-files li,.packet-pages{align-items:center}
  .packet-files .file-name{flex:1 1 12rem;text-align:start;overflow-wrap:anywhere}
  .packet-files button.file-name{border:0;background:transparent;color:var(--brand);padding:0;text-decoration:underline}
  .packet-pages{display:flex;gap:.65rem;flex-wrap:wrap}
  .files small{color:var(--muted)}
  @media(max-width:640px){.packet{min-width:0;width:100%;padding:.65rem}}
</style>
