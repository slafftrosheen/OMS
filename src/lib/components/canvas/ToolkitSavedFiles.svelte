<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { base } from '$app/paths';
  import { t } from 'svelte-i18n';
  import FilePreviewDialog from '$lib/files/FilePreviewDialog.svelte';
  import Icon from '$lib/ui/Icon.svelte';
  import { canonicalToolkitAsset, type ToolkitStoredAsset } from './toolkit-media-import';

  let { boardId, revision, canAttach, onAttach }: {
    boardId: string; revision: number; canAttach: boolean; onAttach: (file: ToolkitStoredAsset) => void;
  } = $props();
  let expanded = $state(false), loading = $state(false), failed = $state(false);
  let files = $state.raw<ToolkitStoredAsset[]>([]);
  let nextCursor = $state<string | null>(null), selected = $state.raw<ToolkitStoredAsset | null>(null);
  let controller: AbortController | undefined;

  async function readPage(id: string, cursor: string | null) {
    controller?.abort();
    const current = controller = new AbortController();
    loading = true;
    failed = false;
    try {
      const query = cursor ? '?' + new URLSearchParams({ cursor }) : '';
      const response = await fetch(`${base}/api/toolkit/assets/${encodeURIComponent(id)}/library${query}`, {
        cache: 'no-store', signal: AbortSignal.any([current.signal, AbortSignal.timeout(20_000)])
      });
      if (!response.ok) throw new Error('Unavailable');
      const data = await response.json();
      if (current.signal.aborted) return;
      if (!Array.isArray(data.files) || (data.nextCursor != null && (typeof data.nextCursor !== 'string' ||
          !data.nextCursor || data.nextCursor === cursor))) throw new Error('Invalid file page');
      const rows: ToolkitStoredAsset[] = data.files.map((row: unknown) => canonicalToolkitAsset(id, row));
      if (cursor) {
        const previous = new Set(files.map(file => file.id));
        files = [...files, ...rows.filter(file => !previous.has(file.id))];
      } else files = rows;
      nextCursor = data.nextCursor ?? null;
    } catch {
      if (!current.signal.aborted) failed = true;
    } finally { if (!current.signal.aborted) loading = false; }
  }

  $effect(() => {
    const id = boardId;
    revision;
    if (expanded) {
      untrack(() => { void readPage(id, null); });
    } else {
      controller?.abort();
      loading = false;
      selected = null;
    }
  });
  onDestroy(() => controller?.abort());
</script>

<details class="library-files" bind:open={expanded}>
  <summary>{$t('toolkit.canvas.savedFiles')}</summary>
  {#if expanded}
    <div class="file-tools">
      <button type="button" disabled={loading} onclick={() => readPage(boardId, null)}>
        {$t('toolkit.canvas.refreshSavedFiles')}
      </button>
    </div>
    <div class="file-list" aria-busy={loading}>
      {#each files as asset (asset.id)}
        <div class="file-row">
          <button type="button" class="file-name" title={asset.fileName} aria-haspopup="dialog"
            aria-label={`${$t('common.preview')} · ${asset.fileName}`} onclick={() => selected = asset}>
            <span>{asset.fileName}</span>
          </button>
          <button type="button" class="attach" title={$t('order.attach')}
            aria-label={`${$t('order.attach')} · ${asset.fileName}`} disabled={!canAttach} onclick={() => onAttach(asset)}>
            <Icon name="plus" size="xs" />
          </button>
        </div>
      {/each}
    </div>
    {#if failed}<p role="alert">{$t('toolkit.canvas.savedFilesError')}</p>
    {:else if loading}<p role="status">{$t('orderFiles.loading')}</p>
    {:else if !files.length}<p>{$t('toolkit.canvas.noSavedFiles')}</p>{/if}
    {#if nextCursor}<button type="button" disabled={loading} onclick={() => readPage(boardId, nextCursor)}>{$t('orderFiles.loadMore')}</button>{/if}
  {/if}
</details>
{#if expanded && selected}
  <FilePreviewDialog src={base + selected.url} name={selected.fileName} mime={selected.mime}
    downloadUrl={base + selected.url + '?download=1'} onClose={() => selected = null} />
{/if}

<style>
  .library-files{border-top:1px solid var(--border);padding-top:10px;font-size:var(--text-xs,12px)}
  summary{cursor:pointer;font-weight:700}
  .file-tools{margin:8px 0}
  .file-list{max-height:240px;overflow-y:auto}
  .file-row{display:flex;align-items:stretch;gap:4px;margin-block:3px;min-width:0}
  .file-name{flex:1;min-width:0;text-align:start}
  .file-name span{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  button{cursor:pointer;border:1px solid var(--border);border-radius:var(--radius-sm,4px);background:var(--bg-1);color:inherit;padding:5px}
  button:disabled{opacity:.5;cursor:default}
  button:focus-visible,summary:focus-visible{outline:2px solid var(--focus);outline-offset:1px}
  .attach{width:28px;display:grid;place-items:center}
  p{margin:6px 0;color:var(--ink-secondary)}
</style>
