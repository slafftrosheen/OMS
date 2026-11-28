<script lang="ts">
  import { locale } from 'svelte-i18n';
  import ChevronLeft from 'lucide-svelte/icons/chevron-left';
  import ChevronRight from 'lucide-svelte/icons/chevron-right';
  import { stationGalleryCopy } from '$lib/stations/attachment-gallery-copy';
  import type { AttachmentDirection } from './attachment-navigation';

  let { previous, next, move, position, total, name, busy = false, failed = false }: {
    previous: boolean; next: boolean; move: (direction: AttachmentDirection) => void;
    position: number; total: number; name: string; busy?: boolean; failed?: boolean;
  } = $props();
  const copy = $derived(stationGalleryCopy($locale));

  function step(direction: AttachmentDirection) {
    if (busy || !(direction === -1 ? previous : next)) return false;
    move(direction);
    return true;
  }

  function keyboard(group: HTMLElement) {
    const dialog = group.closest('dialog');
    if (!dialog) return;
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      const target = event.target;
      if (!(target instanceof Element) || target.closest('dialog') !== dialog ||
        target.closest('.file-preview, input, select, textarea, [contenteditable], [role="slider"]')) return;
      if (step(event.key === 'ArrowRight' ? 1 : -1)) event.preventDefault();
    }
    dialog.addEventListener('keydown', keydown);
    return { destroy() { dialog?.removeEventListener('keydown', keydown); } };
  }
</script>

<div class="navigation" use:keyboard>
  <button type="button" aria-label={copy.previous} title={copy.previous} aria-disabled={busy || !previous}
    onclick={() => step(-1)}><ChevronLeft size={16} aria-hidden="true" /></button>
  <span class="position" aria-live="polite" aria-atomic="true">
    <span class="visually-hidden">{name} · </span>{position} / {total}
  </span>
  <button type="button" aria-label={failed ? copy.retry : copy.next} title={failed ? copy.retry : copy.next}
    aria-disabled={busy || !next} onclick={() => step(1)}>
    {#if failed}{copy.retry}{:else}<ChevronRight size={16} aria-hidden="true" />{/if}
  </button>
  {#if busy || failed}<span role="status">{busy ? copy.loading : copy.failed}</span>{/if}
</div>

<style>
  .navigation { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-xs); margin-inline-end: auto; }
  button { display: inline-grid; place-items: center; min-width: 32px; min-height: 32px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-2); color: inherit; cursor: pointer; }
  button[aria-disabled="true"] { opacity: .45; cursor: default; }
  button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .position { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
</style>
