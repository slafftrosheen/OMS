<script lang="ts">
  import ChevronLeft from 'lucide-svelte/icons/chevron-left';
  import ChevronRight from 'lucide-svelte/icons/chevron-right';
  import Download from 'lucide-svelte/icons/download';
  import FileText from 'lucide-svelte/icons/file-text';
  import Trash2 from 'lucide-svelte/icons/trash-2';
  import X from 'lucide-svelte/icons/x';

import { tick } from 'svelte';
import { locale } from 'svelte-i18n';
import { base } from '$app/paths';
import FilePreview from '$lib/files/FilePreview.svelte';
import { filePreviewKind } from '$lib/files/file-preview';
import { modalDialog } from '$lib/ui/modal-dialog';
import { notifications } from '$lib/notify/store';
import { StationAttachmentPages, emptyGallery } from './attachment-pages';
import { stationGalleryCopy } from './attachment-gallery-copy';

interface Props {
  orderId: string;
  station?: string | null;
  canDelete?: boolean;
}

let { orderId, station = null, canDelete = false }: Props = $props();
const copy = $derived(stationGalleryCopy($locale));
const typeFilters = ['all', 'photo', 'damage_report', 'quality_check', 'progress', 'rework_doc'] as const;
let filterType = $state<(typeof typeFilters)[number]>('all');
let deleting = $state<string[]>([]);
let grid = $state<HTMLDivElement>();
let lightbox = $state<HTMLDialogElement>();
let gallery: StationAttachmentPages | undefined;
let view = $state.raw(emptyGallery());
const selectedIndex = $derived(view.attachments.findIndex(row => row.id === view.selectedId));
const selectedFile = $derived(view.attachments[selectedIndex]);
const hasPrevious = $derived(selectedIndex > 0 || view.page > 1);
const hasNext = $derived(selectedIndex < view.attachments.length - 1 || view.page < view.pages);

$effect(() => {
  const params = new URLSearchParams({ orderId });
  if (station) params.set('station', station);
  if (filterType !== 'all') params.set('type', filterType);
  const current = gallery = new StationAttachmentPages(async (page, signal) => {
    const query = new URLSearchParams(params);
    query.set('page', String(page));
    const response = await fetch(`${base}/api/station-attachments?${query}`, { cache: 'no-store', signal });
    if (!response.ok) throw new Error('Station files unavailable');
    const result = await response.json();
    const pages = result.pagination?.pages ?? 1;
    if (!Array.isArray(result.data) || !Number.isSafeInteger(pages) || pages < 0) {
      throw new Error('Invalid attachment page');
    }
    return { attachments: result.data, pages: Math.max(1, pages) };
  }, next => { view = next; });
  void current.refresh();
  return () => { current.dispose(); gallery = undefined; };
});

async function closeLightbox() {
  const owner = gallery, id = view.selectedId;
  owner?.close();
  if (!id) return;
  await tick();
  if (gallery === owner && !view.selectedId) {
    grid?.querySelector<HTMLButtonElement>(`[data-gallery-file="${CSS.escape(id)}"]`)?.focus();
  }
}

async function deleteAttachment(id: string) {
  if (!canDelete || deleting.includes(id) || !confirm(copy.confirmDelete)) return;
  const parent = orderId;
  deleting = [...deleting, id];
  try {
    const response = await fetch(`${base}/api/station-attachments/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!response.ok) throw new Error('Delete failed');
    if (parent === orderId) await gallery?.removed(id);
  } catch {
    if (gallery && parent === orderId) notifications.error(copy.deleteFailed);
  } finally { deleting = deleting.filter(value => value !== id); }
}

function handleKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
  const target = event.target;
  // Keep navigation and editing inside embedded document controls local.
  if (!(target instanceof Element) || target.closest('dialog') !== event.currentTarget ||
      target.closest('input, textarea, select, audio, video, [contenteditable="true"], .lightbox-file button, .lightbox-file [role="slider"]')) return;
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  void gallery?.move(event.key === 'ArrowRight' ? 1 : -1);
}

function retryPreview() {
  // The retry button disappears as soon as the request begins. Keep the
  // keyboard inside the open viewer throughout the retry.
  lightbox?.querySelector<HTMLButtonElement>('.lightbox-close')?.focus({ preventScroll: true });
  void gallery?.retry();
}
</script>


<div class="attachment-gallery">
  <div class="gallery-header">
    <h3>{copy.heading}</h3>
    <div class="filter-tabs" role="group" aria-label={copy.type}>
      {#each typeFilters as filter}
        <button
          class="filter-tab"
          class:active={filterType === filter}
          onclick={() => filterType = filter}
          aria-pressed={filterType === filter}
        >
          {copy[filter]}
        </button>
      {/each}
    </div>
  </div>

  {#if view.error && !selectedFile}
    <div class="error"><span role="alert">{copy.failed}</span> <button type="button" onclick={() => gallery?.retry()}>{copy.retry}</button></div>
  {/if}
  {#if view.loading && !selectedFile}
    <div class="loading" role="status">{copy.loading}</div>
  {/if}
  {#if !view.attachments.length && !view.loading && !view.error}
    <div class="empty">{copy.empty}</div>
  {:else if view.attachments.length}
    <div class="gallery-grid" role="list" aria-busy={view.loading} bind:this={grid}>
      {#each view.attachments as attachment (attachment.id)}
        <div class="gallery-item" role="listitem">
          <button
            class="thumbnail"
            data-gallery-file={attachment.id} onclick={() => gallery?.open(attachment.id)} disabled={!attachment.url}
            aria-label={`${copy.view} ${attachment.file_name}`}
          >
            {#if filePreviewKind(attachment.file_name, attachment.file_type) === 'image' && attachment.url}
              <img 
                src={attachment.thumbnailUrl || attachment.url} loading="lazy" decoding="async"
                onerror={(event) => {
                  const image = event.currentTarget as HTMLImageElement;
                  if (attachment.thumbnailUrl && image.getAttribute('src') === attachment.thumbnailUrl) image.src = attachment.url;
                }}
                alt={attachment.caption || attachment.file_name}
              />
            {:else}
              <div class="pdf-icon">
                <FileText size={32} />
              </div>
            {/if}
            
            {#if attachment.caption}
              <div class="caption-overlay">{attachment.caption}</div>
            {/if}
          </button>

          <div class="item-info">
            <span class="item-filename" title={attachment.file_name}>{attachment.file_name}</span>
            <span class="item-station">{attachment.station}</span>
            <span class="item-date">
              {new Date(attachment.uploaded_at).toLocaleDateString($locale ?? undefined)}
            </span>
          </div>

          {#if canDelete}
            <button
              class="delete-btn"
              onclick={() => deleteAttachment(attachment.id)}
              disabled={deleting.includes(attachment.id)}
              aria-label={`${copy.remove} · ${attachment.file_name}`}
            >
              <Trash2 size={16} />
            </button>
          {/if}
        </div>
      {/each}
    </div>
    {#if view.pages > 1}
      <nav class="gallery-pages" aria-label={copy.pages}>
        <button type="button" aria-label={copy.previousPage} disabled={view.page <= 1 || view.loading}
          onclick={() => gallery?.move(-1)}><ChevronLeft size={18} /></button>
        <span>{view.page} / {view.pages}</span>
        <button type="button" aria-label={copy.nextPage} disabled={view.page >= view.pages || view.loading}
          onclick={() => gallery?.move(1)}><ChevronRight size={18} /></button>
      </nav>
    {/if}
  {/if}
</div>

{#if selectedFile}
  <dialog class="lightbox" bind:this={lightbox} aria-label={selectedFile.file_name || copy.view}
    use:modalDialog={{ onClose: closeLightbox }} onkeydown={handleKeydown}>
    <div class="lightbox-content">
      <div class="lightbox-header">
        <strong class="lightbox-filename" aria-live="polite" aria-atomic="true">{selectedFile.file_name}</strong>
        <button class="lightbox-close" onclick={closeLightbox} aria-label={copy.close}>
          <X size={24} />
        </button>
      </div>

      <div class="lightbox-viewer">
        <button
          class="lightbox-nav"
          onclick={() => gallery?.move(-1)}
          aria-disabled={!hasPrevious || view.loading}
          aria-label={copy.previous}
        >
          <ChevronLeft size={32} />
        </button>

        <div class="lightbox-file">
          {#key selectedFile.id}
            <FilePreview src={selectedFile.url} name={selectedFile.file_name} mime={selectedFile.file_type}
              downloadUrl={selectedFile.url + '?download=1'} />
          {/key}
        </div>

        <button
          class="lightbox-nav"
          onclick={() => gallery?.move(1)}
          aria-disabled={!hasNext || view.loading}
          aria-label={copy.next}
        >
          <ChevronRight size={32} />
        </button>
      </div>

      {#if view.loading}<div role="status">{copy.loading}</div>{/if}
      {#if view.error}
        <div><span role="alert">{copy.failed}</span> <button type="button" onclick={retryPreview}>{copy.retry}</button></div>
      {/if}
      <div class="lightbox-info">
        {#if selectedFile.caption}
          <h4>{selectedFile.caption}</h4>
        {/if}
        {#if selectedFile.notes}
          <p>{selectedFile.notes}</p>
        {/if}
        <div class="lightbox-meta">
          <span>{selectedFile.station}</span>
          <span>•</span>
          {#if selectedFile.uploaded_by_user}
            <span>{selectedFile.uploaded_by_user.display_name || selectedFile.uploaded_by_user.username}</span>
            <span>•</span>
          {/if}
          <span>{new Date(selectedFile.uploaded_at).toLocaleString($locale ?? undefined)}</span>
        </div>
        <a 
          href={selectedFile.url + '?download=1'} 
          download={selectedFile.file_name}
          class="download-link"
        >
          <Download size={16} />
          {copy.download}
        </a>
      </div>
    </div>
  </dialog>
{/if}

<style>
  .attachment-gallery {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .gallery-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 1rem;
  }

  .gallery-header h3 {
    margin: 0;
    font-size: 1.125rem;
    color: var(--text);
  }

  .filter-tabs {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .filter-tab {
    padding: 0.375rem 0.75rem;
    background: var(--bg-1);
    border: 1px solid var(--border);
    border-radius: 4px;
    font-size: 0.875rem;
    color: var(--text);
    cursor: pointer;
    transition: all 0.2s;
  }

  .filter-tab:hover {
    background: var(--bg-2);
  }

  .filter-tab.active {
    background: var(--accent-1);
    color: var(--bg-0);
    border-color: var(--accent-1);
  }

  .gallery-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 1rem;
  }

  .gallery-item {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .thumbnail {
    position: relative;
    aspect-ratio: 1;
    border-radius: 6px;
    overflow: hidden;
    cursor: pointer;
    border: 1px solid var(--border);
    background: var(--bg-0);
    padding: 0;
    transition: transform 0.2s;
  }

  .thumbnail:hover {
    transform: scale(1.02);
  }

  .thumbnail img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .pdf-icon {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--muted);
  }

  .caption-overlay {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    padding: 0.5rem;
    background: linear-gradient(to top, oklch(0% 0 0 / 80%), transparent);
    color: var(--bg-0);
    font-size: 0.75rem;
    line-height: 1.2;
  }

  .item-info {
    display: flex;
    justify-content: space-between;
    font-size: 0.75rem;
    color: var(--muted);
  }

  .item-station {
    font-weight: 500;
    color: var(--accent-1);
  }

  .delete-btn {
    position: absolute;
    top: 0.5rem;
    right: 0.5rem;
    padding: 0.375rem;
    background: color-mix(in oklab, var(--bg-0) 9%, transparent);
    border: none;
    border-radius: 4px;
    color: var(--danger);
    cursor: pointer;
    opacity: 0;
    transition: opacity 0.2s;
  }

  .gallery-item:hover .delete-btn,
  .gallery-item:focus-within .delete-btn {
    opacity: 1;
  }

  .lightbox:not([open]) { display:none; }
  .lightbox::backdrop { background:transparent; }
  .lightbox {
    margin:0;width:100%;height:100%;max-width:none;max-height:none;border:0;color:white;
    position: fixed;
    inset: 0;
    z-index: var(--z-modal);
    background: oklch(0% 0 0 / 95%);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: clamp(0.5rem, 2vw, 2rem);
    overflow: auto;
  }

  .lightbox-content {
    width: min(1100px, 100%);
    max-width: 100%;
    max-height: 100%;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    overflow: auto;
  }

  .lightbox-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex: 0 0 auto;
  }

  .lightbox-filename {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .lightbox-close {
    flex: 0 0 auto;
    min-width: 44px;
    min-height: 44px;
    display: grid;
    place-items: center;
    padding: 0.5rem;
    background: transparent;
    border: none;
    color: white;
    cursor: pointer;
  }

  .lightbox-viewer {
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr) 44px;
    align-items: center;
    gap: clamp(0.25rem, 1.5vw, 1rem);
    min-height: 64px;
    min-width: 0;
    flex: 0 0 auto;
  }

  .lightbox-file { min-width: 0; min-height: 64px; }
  .gallery-pages { display: flex; align-items: center; gap: .75rem; justify-content: center; }
  .gallery-pages button { display: grid; place-items: center; min-width: 36px; min-height: 36px; }
  .item-filename { flex: 1 1 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .item-info { flex-wrap: wrap; }

  .lightbox-nav {
    min-width: 44px;
    min-height: 44px;
    display: grid;
    place-items: center;
    padding: 0.25rem;
    background: color-mix(in oklab, var(--bg-0) 1%, transparent);
    border: none;
    color: white;
    cursor: pointer;
    border-radius: 4px;
    transition: background 0.2s;
  }

  .lightbox-nav:hover:not([aria-disabled="true"]) {
    background: color-mix(in oklab, var(--bg-0) 2%, transparent);
  }

  .lightbox-nav[aria-disabled="true"] {
    opacity: 0.3;
    cursor: not-allowed;
  }

  .lightbox-info {
    flex: 0 0 auto;
    overflow-wrap: anywhere;
    background: color-mix(in oklab, var(--bg-0) 1%, transparent);
    padding: 1rem;
    border-radius: 6px;
    color: white;
  }

  .lightbox-info h4 {
    margin: 0 0 0.5rem 0;
    font-size: 1rem;
  }

  .lightbox-info p {
    margin: 0 0 0.75rem 0;
    font-size: 0.875rem;
    opacity: 0.9;
  }

  .lightbox-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    font-size: 0.75rem;
    opacity: 0.7;
    margin-bottom: 0.75rem;
  }

  .download-link {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 1rem;
    background: var(--accent-1);
    color: var(--bg-0);
    text-decoration: none;
    border-radius: 4px;
    font-size: 0.875rem;
    transition: opacity 0.2s;
  }

  .download-link:hover {
    opacity: 0.9;
  }

  .loading,
  .error,
  .empty {
    padding: 2rem;
    text-align: center;
    color: var(--muted);
  }

  .error {
    color: var(--danger);
  }
</style>
