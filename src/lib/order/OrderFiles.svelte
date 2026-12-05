<script lang="ts">
  import ImageIcon from 'lucide-svelte/icons/image';
  import Download from 'lucide-svelte/icons/download';
  import FileIcon from 'lucide-svelte/icons/file';
  import FileText from 'lucide-svelte/icons/file-text';
  import FolderOpen from 'lucide-svelte/icons/folder-open';
  import RefreshCw from 'lucide-svelte/icons/refresh-cw';
  import Trash2 from 'lucide-svelte/icons/trash-2';
  import Upload from 'lucide-svelte/icons/upload';
  import Sparkles from 'lucide-svelte/icons/sparkles';
  import { onMount, untrack } from 'svelte';
  import { t, locale } from 'svelte-i18n';
  import { base } from '$app/paths';
  import FilePreviewDialog from '$lib/files/FilePreviewDialog.svelte';
  import AttachmentNavigation from '$lib/files/AttachmentNavigation.svelte';
  import { adjacentAttachment, nextPagedAttachment, type AttachmentDirection } from '$lib/files/attachment-navigation';
  import { filePreviewKind } from '$lib/files/file-preview';
  import { ORDER_FILE_ACCEPT, orderFileProblem } from './file-limits';
  import { readCanvasDxfRelease } from './canvas-dxf-release';
  import { canvasDxfReviewRows } from './canvas-dxf-review-rows';
  import { filePreviewCopy } from './file-preview-copy';
  import { fetchOrderFilePage, announceOrderFilesChanged, watchOrderFilesChanged, ORDER_FILE_PAGE_SIZE } from './order-files-client';

  let {
    orderId,
    compact = false,
    canUpload = true,
    onChanged,
    onAnalyze
  }: {
    orderId: string;
    compact?: boolean;
    canUpload?: boolean;
    onChanged?: () => void;
    onAnalyze?: (fileId:string)=>void;
  } = $props();

  type OrderFile = {
    id: string;
    originalName: string;
    storedName: string;
    mimeType: string | null;
    size: number;
    path: string;
    category: string;
    uploadedBy: string | null;
    uploadedAt: string;
    canvasDxfRelease?: unknown;
  };

  let files = $state<OrderFile[]>([]);
  let totalCount = $state<number|null>(null);
  let deletingId = $state('');
  let requestVersion = 0;
  let mounted = false;
  let listRequest: AbortController | undefined;
  let previewFile = $state<OrderFile | null>(null);
  let reviewVersion = 0;
  let reviewBusy = $state(false);
  let reviewFailed = $state(false);
  const supportsPreview = (file: OrderFile) => filePreviewKind(file.originalName, file.mimeType) !== 'other';
  const previewIndex = $derived(previewFile ? files.findIndex(file => file.id === previewFile?.id) : -1);
  const previous = $derived(adjacentAttachment(files, previewIndex, -1, supportsPreview));
  const next = $derived(adjacentAttachment(files, previewIndex, 1, supportsPreview));
  const moreFiles = $derived(totalCount !== null && files.length < totalCount);
  const copy = $derived(filePreviewCopy($locale));
  const downloadUrl = (id: string) => `${base}/api/files/${encodeURIComponent(id)}/download`;
  // This is the previous-order marker; the effect below handles later changes.
  let lastOrderId = $state(untrack(() => orderId));
  let loading = $state(false);
  let uploading = $state(false);
  let fileError = $state('');
  let dragOver = $state(false);
  let fileInput = $state<HTMLInputElement>();

  const formatSize = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const formatDate = (ts: string) => {
    return new Date(ts).toLocaleDateString($locale || 'en', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };



  async function loadFiles(reset = true) {
    if (!reset && (loading || uploading || deletingId)) return;
    if (reset) {
      reviewVersion++;
      reviewBusy = false;
      reviewFailed = false;
    }
    const id = orderId, version = ++requestVersion;
    listRequest?.abort();
    const request = listRequest = new AbortController();
    loading = true;
    if (reset) fileError = '';
    try {
      const result = await fetchOrderFilePage<OrderFile>(id, reset ? 0 : files.length,
        ORDER_FILE_PAGE_SIZE, (url, options) => fetch(`${base}${url}`, { ...options, signal: request.signal }));
      if (version !== requestVersion || id !== orderId) return;
      if (!reset && files.length < result.total && !result.files.length)
        throw new Error('The attachment list changed; refresh before loading more');
      if (!reset && result.files.some(f => files.some(existing => existing.id === f.id)))
        throw new Error('The attachment order changed; refresh before loading more');
      files = reset ? result.files : [...files, ...result.files];
      totalCount = result.total;
      if (reset && previewFile) previewFile = files.find(file => file.id === previewFile?.id) ?? null;
      fileError = '';
      return result.files;
    } catch (err) {
      if (version === requestVersion && id === orderId)
        fileError = err instanceof Error ? err.message : $t('orderFiles.loadError');
    } finally {
      if (version === requestVersion) loading = false;
    }
  }

  function closePreview() {
    reviewVersion++;
    reviewBusy = false;
    reviewFailed = false;
    previewFile = null;
  }

  async function movePreview(direction: AttachmentDirection) {
    if (!previewFile || previewIndex < 0 || reviewBusy || loading || uploading || deletingId) return;
    reviewFailed = false;
    const target = direction === -1 ? previous : next;
    if (target) { previewFile = target; return; }
    if (direction === -1 || !moreFiles) return;

    const version = ++reviewVersion;
    const id = orderId;
    const active = () => mounted && id === orderId && version === reviewVersion;
    reviewBusy = true;
    try {
      const following = await nextPagedAttachment(() => loadFiles(false), () => moreFiles, supportsPreview, active);
      if (active()) {
        if (following) previewFile = following;
        else reviewFailed = !!fileError;
      }
    } finally {
      if (active()) reviewBusy = false;
    }
  }

  async function uploadQueue(filesToUpload: globalThis.File[]) {
    if (uploading || deletingId || !canUpload) return;
    const id = orderId, failed: string[] = [];
    let completed = 0;
    uploading = true;
    fileError = '';
    try {
      for (const file of filesToUpload) {
        const problem = orderFileProblem(file);
        if (problem) {
          failed.push(`${file.name}: ${copy[problem]}`);
          continue;
        }
        try {
          const formData = new FormData();
          formData.append('file', file);
          formData.append('order_id', id);
          const res = await fetch(`${base}/api/files`, {method:'POST',body:formData});
          if (!res.ok) {
            const detail = await res.json().catch(() => ({}));
            throw new Error(String(detail.message || detail.error || `HTTP ${res.status}`));
          }
          completed++;
        } catch(err) {
          failed.push(`${file.name}: ${err instanceof Error ? err.message : $t('orderFiles.uploadError')}`);
        }
      }
    } finally {
      if (completed) {
        announceOrderFilesChanged(id);
        if (mounted && id === orderId) onChanged?.();
      }
      uploading = false;
      if (mounted && id === orderId) {
        if (completed) await loadFiles();
        if (mounted && id === orderId && failed.length) fileError = failed.join(' | ').slice(0,1200);
      }
    }
  }

  async function deleteFile(fileId: string, fileName?: string) {
    if (!canUpload || uploading || deletingId) return;
    const id = orderId;
    const name = fileName || files.find(f=>f.id===fileId)?.originalName || 'file';
    if (!confirm($t('orderFiles.deleteConfirm',{values:{name}}))) return;
    deletingId = fileId;
    fileError = '';
    let deletionError = '';
    try {
      const res = await fetch(`${base}/api/files/${encodeURIComponent(fileId)}`,{method:'DELETE'});
      if (!res.ok) {
        const detail = await res.json().catch(() => ({}));
        throw new Error(String(detail.message || detail.error || $t('orderFiles.deleteError')));
      }
      announceOrderFilesChanged(id);
      if (mounted && id === orderId) onChanged?.();
    } catch (err) {
      deletionError = err instanceof Error ? err.message : $t('orderFiles.deleteError');
    } finally {
      deletingId = '';
      if (mounted && id === orderId) {
        await loadFiles();
        if (mounted && id === orderId && deletionError) fileError = deletionError;
      }
    }
  }

  function handleDrop(event: DragEvent) {
    event.preventDefault();
    dragOver = false;
    const droppedFiles = event.dataTransfer?.files;
    if (droppedFiles && droppedFiles.length > 0) {
      void uploadQueue(Array.from(droppedFiles));
    }
  }

  function handleDragOver(event: DragEvent) {
    event.preventDefault();
    dragOver = true;
  }

  function handleDragLeave() {
    dragOver = false;
  }

  function handleFileSelect(event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      void uploadQueue(Array.from(input.files));
      input.value = '';
    }
  }

  onMount(() => {
    mounted = true;
    void loadFiles();
    const stop = watchOrderFilesChanged(id => {
      if (id === orderId && !uploading && !deletingId) void loadFiles();
    });
    return () => {
      mounted = false;
      requestVersion++;
      listRequest?.abort();
      stop();
    };
  });
  $effect(() => {
    if (orderId !== lastOrderId) {
      lastOrderId = orderId;
      requestVersion++;
      closePreview();
      files = [];
      totalCount = null;
      void loadFiles();
    }
  });
</script>

<div class="order-files">
  <header class="files-header">
    <div class="header-left">
      <FolderOpen size={18} />
      <h3>{$t('files.order_files', { default: 'Order Files' })}</h3>
      <span class="file-count">{$t('orderFiles.count',{values:{count:totalCount ?? files.length}})}</span>
    </div>
    <button class="btn-icon" onclick={() => loadFiles()} disabled={loading || uploading || !!deletingId} title={$t('orderFiles.refresh')}>
      <span class:spinning={loading}><RefreshCw size={16} /></span>
    </button>
  </header>

  {#if fileError}<p class="file-error" role="alert">{fileError}</p>{/if}
  {#if canUpload}
  <div 
    class="drop-zone" 
    class:drag-over={dragOver}
    class:uploading={uploading || !!deletingId}
    ondrop={handleDrop}
    ondragover={handleDragOver}
    ondragleave={handleDragLeave}
    role="button"
    tabindex="0"
    onclick={() => fileInput?.click()}
    onkeydown={(e) => {if(!uploading&&!deletingId&&(e.key==='Enter'||e.key===' ')){e.preventDefault();fileInput?.click();}}}
  >
    <input
      type="file"
      accept={ORDER_FILE_ACCEPT}
      multiple
      bind:this={fileInput}
      onchange={handleFileSelect}
      style="display: none"
    />
    {#if uploading}
      <div class="upload-status">
        <span class="spinning"><RefreshCw size={24} /></span>
        <span>{$t('orderFiles.uploading')}</span>
      </div>
    {:else}
      <Upload size={24} />
      <span>{$t('files.drop_or_click', { default: 'Drop files here or click to upload' })}</span>
    {/if}
  </div>

  {/if}
  <div class="files-list">
    {#if loading && files.length === 0}
      <div class="loading-state">
        <span class="spinning"><RefreshCw size={20} /></span>
        <span>{$t('orderFiles.loading')}</span>
      </div>
    {:else if files.length === 0}
      <div class="empty-state">
        <FileIcon size={32} />
        <p>{$t('files.no_files', { default: 'No files uploaded yet' })}</p>
      </div>
    {:else}
      {#each files as file (file.id)}
        {@const release = readCanvasDxfRelease(file.canvasDxfRelease)}
        {@const kind = filePreviewKind(file.originalName, file.mimeType)}
        {@const IconComponent = kind === 'image' ? ImageIcon : kind === 'pdf' ? FileText : FileIcon}
        <div class="file-item">
          <div class="file-icon">
            <IconComponent size={20} />
          </div>
          <div class="file-info">
            {#if kind !== 'other'}
              <button class="file-name preview-link" type="button" aria-haspopup="dialog" onclick={() => previewFile = file}
                title={$t('common.preview')} aria-label={`${$t('common.preview')} · ${file.originalName}`}>{file.originalName}</button>
            {:else}
              <span class="file-name" title={file.originalName}>{file.originalName}</span>
            {/if}
            <span class="file-meta">
              {formatSize(file.size)} • {file.uploadedBy || 'Unknown'} • {formatDate(file.uploadedAt)}
            </span>
            {#if release}
              <details class="file-review">
                <summary>{copy.reviewedDxf}</summary>
                <dl>
                  {#each canvasDxfReviewRows(release, $locale) as { label, value, title } (label)}
                    <dt>{label}</dt>
                    <dd>{#if title}<code {title}>{value}</code>{:else}{value}{/if}</dd>
                  {/each}
                </dl>
              </details>
            {/if}
          </div>
          <div class="file-actions">
            {#if onAnalyze && ['application/pdf','image/jpeg','image/png','image/webp'].includes(file.mimeType ?? '')}
              <button type="button" class="btn-icon"
                onclick={()=>onAnalyze?.(file.id)}
                title={$t('orderAssistant.openFileAnalysis')}
                aria-label={$t('orderAssistant.openFileAnalysis')}><Sparkles size={16} aria-hidden="true" /></button>
            {/if}
            <a class="btn-icon" href={downloadUrl(file.id)} download={file.originalName} title={$t('orderFiles.download')}
              aria-label={`${$t('orderFiles.download')} · ${file.originalName}`}>
              <Download size={16} />
            </a>
            {#if canUpload}<button class="btn-icon danger" disabled={uploading || !!deletingId} onclick={() => deleteFile(file.id, file.originalName)} title={$t("orderFiles.delete")}>
              <Trash2 size={16} />
            </button>{/if}
          </div>
        </div>
      {/each}
    {/if}
  </div>
  {#if totalCount !== null && files.length < totalCount}
    <button class="load-more" type="button" disabled={loading || uploading || !!deletingId}
      onclick={() => loadFiles(false)}>
      {loading ? $t('orderFiles.loading') : $t('orderFiles.loadMore')}
    </button>
  {/if}
</div>

{#if previewFile}
  <FilePreviewDialog src={`${downloadUrl(previewFile.id)}?inline=true`} name={previewFile.originalName}
    mime={previewFile.mimeType} downloadUrl={downloadUrl(previewFile.id)} onClose={closePreview}>
    {#snippet navigation()}
      {#if previewFile && previewIndex >= 0 && (totalCount ?? files.length) > 1}
        <AttachmentNavigation previous={!!previous} next={!!next || moreFiles} move={movePreview}
          position={previewIndex + 1} total={totalCount ?? files.length} name={previewFile.originalName}
          busy={reviewBusy || loading || uploading || !!deletingId} failed={reviewFailed} />
      {/if}
    {/snippet}
  </FilePreviewDialog>
{/if}

<style>
  .file-review { margin-top: 4px; font-size: 0.8rem; }
  .file-review summary { cursor: pointer; color: var(--accent-1); }
  .file-review dl { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 4px 8px; margin: 8px 0 0; overflow-wrap: anywhere; }
  .file-review dt { color: var(--muted); }
  .file-review dd { margin: 0; }
  .preview-link { align-self: flex-start; max-width: 100%; padding: 0; border: 0; background: none; color: var(--accent-1); font: inherit; text-align: start; cursor: pointer; }
  .preview-link:hover { text-decoration: underline; }
  .load-more {margin: 0 16px 12px;padding:9px;border:1px solid var(--border);border-radius:8px;background:var(--bg-2);color:var(--text);cursor:pointer}
  .load-more:disabled {opacity:.5;cursor:wait}
  .file-error{color:var(--error,#dc2626);padding:9px 16px;font-size:12px;overflow-wrap:anywhere}
  .order-files {
    display: flex;
    flex-direction: column;
    background: var(--bg-1);
    border-radius: var(--radius-md, 8px);
    border: 1px solid var(--border);
    overflow: hidden;
  }

  .files-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px;
    background: var(--bg-2);
    border-bottom: 1px solid var(--border);
  }

  .header-left {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .files-header h3 {
    margin: 0;
    font-size: 1rem;
  }

  .file-count {
    font-size: 0.8rem;
    color: var(--muted);
  }

  .drop-zone {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 24px;
    margin: 16px;
    border: 2px dashed var(--border);
    border-radius: var(--radius-md, 8px);
    background: var(--bg-2);
    color: var(--muted);
    cursor: pointer;
    transition: background var(--motion-sm) var(--ease-standard), color var(--motion-sm) var(--ease-standard);
  }

  .drop-zone:hover,
  .drop-zone.drag-over {
    border-color: var(--accent-1);
    background: color-mix(in oklab, var(--accent-1) 5%, var(--bg-2));
    color: var(--accent-1);
  }

  .drop-zone.uploading {
    pointer-events: none;
    opacity: 0.7;
  }

  .upload-status {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .files-list {
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-height: 400px;
    overflow-y: auto;
  }

  .loading-state,
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 32px;
    color: var(--muted);
    gap: 8px;
  }

  .file-item {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
    background: var(--bg-2);
    border-radius: var(--radius-sm, 6px);
    border: 1px solid var(--border);
  }

  .file-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    background: var(--bg-1);
    border-radius: var(--radius-sm, 6px);
    color: var(--muted);
  }

  .file-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .file-name {
    font-weight: 500;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .file-meta {
    font-size: 0.75rem;
    color: var(--muted);
  }

  .file-actions {
    display: flex;
    gap: 4px;
  }

  .btn-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    background: transparent;
    border: none;
    border-radius: var(--radius-sm, 4px);
    color: var(--muted);
    cursor: pointer;
    transition: background var(--motion-sm) var(--ease-standard), color var(--motion-sm) var(--ease-standard);
  }

  .btn-icon:hover {
    background: var(--bg-1);
    color: var(--text);
  }

  .btn-icon.danger:hover {
    background: color-mix(in oklab, var(--error, red) 15%, var(--bg-1));
    color: var(--error, red);
  }

  .spinning {
    display: inline-flex;
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }
</style>
