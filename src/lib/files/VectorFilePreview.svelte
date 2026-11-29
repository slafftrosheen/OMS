<script lang="ts">
  import { locale } from 'svelte-i18n';
  import { MAX_CDR_PAGE } from '../components/canvas/cad-cdr-file';
  import ArtworkViewport from './ArtworkViewport.svelte';
  import { filePreviewLabels } from './file-preview';
  import { createVectorRenderer, openSavedCdrPages, vectorPreviewCopy, vectorPreviewError } from './vector-preview';

  let { source, kind, name, download }: { source: File | string; kind: 'eps' | 'cdr'; name: string; download: string } = $props();
  const copy = $derived(vectorPreviewCopy($locale)), labels = $derived(filePreviewLabels($locale));
  const pageList = $props.id();
  let page = $state(1), book = $state.raw<Awaited<ReturnType<typeof openSavedCdrPages>>>(null);
  const last = $derived(book?.pageCount ?? MAX_CDR_PAGE);
  // Sparse packages can offer saved page numbers without building a long option list.
  const pageHints = $derived(book && book.pages.length !== book.pageCount && book.pages.length <= 100 ? book.pages : []);
  const renderer = $derived(createVectorRenderer(source, kind));
  let thumbnail = $state(''), cover = $state(false), width = $state(0), height = $state(0);
  let checking = $state(false), reading = $state(false), busy = $state(false), pdf = $state('');
  let problem = $state<ReturnType<typeof vectorPreviewError> | null>(null);
  let active: { controller: AbortController; url: string; renderPage: ReturnType<typeof createVectorRenderer>; number: number } | undefined;

  $effect(() => {
    const original = source, format = kind, controller = new AbortController();
    page = 1; book = null; checking = format === 'cdr';
    if (format === 'cdr') void openSavedCdrPages(original, controller.signal).then(result => {
      if (!controller.signal.aborted) {
        book = result;
        if (result?.pageCount) page = Math.min(page, result.pageCount);
      }
    }).catch(() => {}).finally(() => { if (!controller.signal.aborted) checking = false; });
    return () => controller.abort();
  });

  $effect(() => {
    const archive = book, number = page, controller = new AbortController();
    let url = '';
    thumbnail = ''; width = 0; height = 0; reading = !!archive;
    if (archive) void archive.thumbnail(number, controller.signal).then(result => {
      if (!result || controller.signal.aborted) return;
      url = URL.createObjectURL(result.blob); cover = result.cover; thumbnail = url;
    }).catch(() => {}).finally(() => { if (!controller.signal.aborted) reading = false; });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  });

  $effect(() => {
    const job = active = { controller: new AbortController(), number: page, renderPage: renderer, url: '' };
    pdf = ''; busy = false; problem = null;
    return () => { job.controller.abort(); if (job.url) URL.revokeObjectURL(job.url); };
  });

  function choose(input: HTMLInputElement) {
    const value = input.valueAsNumber;
    if (Number.isInteger(value) && value >= 1 && value <= last) page = value;
    else input.value = String(page);
  }

  async function render() {
    const job = active;
    if (!job || job.number !== page || job.renderPage !== renderer || job.controller.signal.aborted || busy || pdf) return;
    busy = true; problem = null;
    try {
      const result = await job.renderPage(job.number, job.controller.signal);
      if (!job.controller.signal.aborted) pdf = job.url = URL.createObjectURL(result);
    } catch (error) {
      if (!job.controller.signal.aborted) problem = vectorPreviewError(error);
    } finally { if (!job.controller.signal.aborted) busy = false; }
  }
</script>

<div class="vector-preview">
  <div class="controls">
    {#if kind === 'cdr'}
      <button class="tag" type="button" aria-label={copy.previous} title={copy.previous} disabled={page <= 1} onclick={() => page--}>‹</button>
      <label>{copy.page} <input type="number" min="1" max={last} step="1" value={page} list={pageHints.length ? pageList : undefined}
        onchange={event => choose(event.currentTarget)} onkeydown={event => {
          if (event.key === 'Enter') { event.preventDefault(); choose(event.currentTarget); }
        }} /></label>
      {#if pageHints.length}
        <datalist id={pageList}>{#each pageHints as number}<option value={number}>{copy.saved} · {number}</option>{/each}</datalist>
      {/if}
      {#if book?.pageCount}<span>{copy.of} {book.pageCount}</span>{/if}
      <button class="tag" type="button" aria-label={copy.next} title={copy.next} disabled={page >= last} onclick={() => page++}>›</button>
    {/if}
    {#if !pdf}<button class="tag" type="button" disabled={busy} onclick={render}>{busy ? copy.rendering : copy.render}</button>{/if}
    {#if download}<a href={download} download={name} target="_blank" rel="noopener noreferrer">{copy.original}</a>{/if}
  </div>
  {#if problem}<p role="alert">{copy[problem]}</p>{/if}
  {#if pdf}
    <p>{copy.rendered} {page}</p>
    {#await import('$lib/pdf/PdfViewer.svelte') then viewer}
      <viewer.default src={pdf} />
    {:catch}
      <p role="alert">{copy.failed}</p>
    {/await}
  {:else if thumbnail}
    <figure>
      <ArtworkViewport {width} {height} {name} pixels>
        <img src={thumbnail} alt={name} decoding="async" draggable="false"
          onload={event => { const image = event.currentTarget as HTMLImageElement; width = image.naturalWidth; height = image.naturalHeight; }}
          onerror={() => thumbnail = ''} />
      </ArtworkViewport>
      <figcaption>{cover ? copy.cover : copy.saved + ' · ' + page}</figcaption>
    </figure>
  {:else if kind === 'cdr'}
    <p role="status">{checking || reading ? labels.loading : copy.unavailable}</p>
  {/if}
</div>

<style>
  .vector-preview{min-width:0;padding:.5rem}
  .controls{display:flex;align-items:center;justify-content:center;gap:.5rem;flex-wrap:wrap}
  .controls label{display:flex;align-items:center;gap:.4rem}
  input{width:5em;color:inherit;background:var(--panel);border:1px solid var(--border);border-radius:.25rem;padding:.25rem}
  figure{margin:0}
  img{display:block;width:100%;height:100%;object-fit:contain}
  p,figcaption{margin:.5rem 0}
  a{color:var(--accent)}
</style>
