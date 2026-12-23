<script lang="ts">
  import { locale } from 'svelte-i18n';
  import { MAX_CDR_PAGE } from '../components/canvas/cad-cdr-file';
  import ArtworkViewport from './ArtworkViewport.svelte';
  import { filePreviewLabels } from './file-preview';
  import { createVectorRenderer, openSavedCdrPages, vectorPreviewCopy, vectorPreviewError } from './vector-preview';

  let { source, kind, name, download, compact = false, autoRender = false }: { source: File | string; kind: 'eps' | 'cdr'; name: string; download: string; compact?: boolean; autoRender?: boolean } = $props();
  const copy = $derived(vectorPreviewCopy($locale)), labels = $derived(filePreviewLabels($locale));
  const pageList = $props.id();
  let native = $state(false);
  const detail = $derived($locale?.startsWith('lv')
    ? {savedNote: 'Saglabātais attēls var būt novecojis.', native: 'Vektoru priekšskatījums', action: 'Atveidot priekšskatījumu OMS serverī', retry: 'Mēģināt vēlreiz'}
    : $locale?.startsWith('ru')
      ? {savedNote: 'Сохранённое изображение может быть устаревшим.', native: 'Векторный просмотр', action: 'Создать предпросмотр на сервере OMS', retry: 'Повторить'}
      : {savedNote: 'Saved image may be outdated.', native: 'Vector preview', action: 'Render a preview on the OMS server', retry: 'Try again'});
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
    thumbnail = ''; native = false; width = 0; height = 0; reading = !!archive;
    if (archive) void archive.thumbnail(number, controller.signal).then(result => {
      if (!result || controller.signal.aborted) return;
      url = URL.createObjectURL(result.blob); cover = result.cover; native = result.blob.type === 'image/svg+xml'; thumbnail = url;
    }).catch(() => {}).finally(() => { if (!controller.signal.aborted) reading = false; });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  });

  $effect(() => {
    const job = active = { controller: new AbortController(), number: page, renderPage: renderer, url: '' };
    pdf = ''; busy = false; problem = null;
    // A user-selected EPS in an order has no saved page thumbnail.
    if (autoRender && kind === 'eps') queueMicrotask(() => { if (active === job) void render(); });
    return () => { job.controller.abort(); if (job.url) URL.revokeObjectURL(job.url); };
  });

  // A saved Corel thumbnail may predate the current artwork. Only the local
  // OMS curve proof can replace a fresh render on an explicitly opened file.
  $effect(() => {
    if (!autoRender || compact || kind !== 'cdr' || checking || reading || native || problem || pdf || busy) return;
    const job = active;
    const timer = setTimeout(() => {
      if (job === active && !native && !reading && !checking && !problem) void render();
    }, 180);
    return () => clearTimeout(timer);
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
      if (job.controller.signal.aborted) return;
      if (job.url) URL.revokeObjectURL(job.url);
      job.url = URL.createObjectURL(result);
      if (result.type === 'image/svg+xml') { native = true; thumbnail = job.url; }
      else pdf = job.url;
    } catch (error) {
      if (!job.controller.signal.aborted) problem = vectorPreviewError(error);
    } finally { if (!job.controller.signal.aborted) busy = false; }
  }
  function paintCard(canvas: HTMLCanvasElement, url: string) {
    const controller = new AbortController();
    const {signal} = controller;
    void (async () => {
      const { openPreviewPdf } = await import('$lib/pdf/browser-pdf');
      const doc = await openPreviewPdf(url, signal);
      const first = await doc.getPage(1);
      signal.throwIfAborted();
      const bounds = first.getViewport({ scale: 1 });
      const viewport = first.getViewport({ scale: 960 / Math.max(1, bounds.width, bounds.height) });
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const task = first.render({canvasContext: canvas.getContext('2d')!, viewport});
      signal.addEventListener('abort', () => task.cancel(), {once:true});
      await task.promise;
    })().catch(() => {
      if (!signal.aborted) { problem = 'failed'; pdf = ''; }
    });
    return { destroy: () => controller.abort() };
  }
</script>

<div class="vector-preview" class:compact data-vector-preview={kind} aria-busy={busy || checking || reading}>
  <div class="controls">
    <strong class="format">{kind.toUpperCase()}</strong>
    {#if kind === 'cdr' && !native && !checking && last > 1}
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
    {#if !pdf && !native && !checking}
      <button class="tag render" type="button" title={detail.action} disabled={busy} onclick={render}>
        {busy ? copy.rendering : problem ? detail.retry : copy.render}
      </button>
    {/if}
    {#if download}<a href={download} download={name} target="_blank" rel="noopener noreferrer">{copy.original}</a>{/if}
  </div>
  {#if problem}<p role="alert">{copy[problem]}</p>{/if}
  {#if pdf}
    {#if compact}
      {#key pdf}<canvas aria-label={name} use:paintCard={pdf}></canvas>{/key}
    {:else}
    <p>{copy.rendered} {page}</p>
    {#await import('$lib/pdf/PdfViewer.svelte') then viewer}
      <viewer.default src={pdf} proof />
    {:catch}
      <p role="alert">{copy.failed}</p>
    {/await}
    {/if}
  {:else if thumbnail && (native || !autoRender || problem)}
    <figure>
      {#if compact}
        <img src={thumbnail} alt={name} draggable="false" onerror={() => { thumbnail = ''; native = false; }} />
      {:else}
      <ArtworkViewport {width} {height} {name} pixels={!native}>
        <img src={thumbnail} alt={name} decoding="async" draggable="false"
          onload={event => { const image = event.currentTarget as HTMLImageElement; width = image.naturalWidth; height = image.naturalHeight; }}
          onerror={() => { thumbnail = ''; native = false; }} />
      </ArtworkViewport>
      {/if}
      <figcaption><span>{native ? detail.native : cover ? copy.cover : copy.saved + ' · ' + page}</span>
      {#if !native}<span class="saved-note">{detail.savedNote}</span>{/if}</figcaption>
    </figure>
  {:else if !problem}
    <p role="status" class="waiting">{busy || (autoRender && !checking && !reading) ? copy.rendering : checking || reading ? labels.loading : kind === 'cdr' ? copy.unavailable : detail.action}</p>
  {/if}
</div>

<style>
  .vector-preview{min-width:0;padding:.5rem;text-align:center;overflow-wrap:anywhere;box-sizing:border-box}
  .format{font-size:.72rem;letter-spacing:.07em;color:var(--ink-secondary,var(--muted))}
  .controls{padding:.35rem 0;border-bottom:1px solid var(--border);margin-bottom:.5rem}
  .controls button,.controls input{min-height:32px;min-width:32px;box-sizing:border-box}
  .controls a{text-decoration:underline;text-underline-offset:.2em}
  .controls button:not(:disabled){cursor:pointer}
  .controls .render{border:1px solid var(--accent);padding-inline:.65rem}
  .controls :focus-visible{outline:2px solid var(--focus,var(--accent));outline-offset:2px}
  .waiting{padding:1.5rem .5rem;color:var(--ink-secondary,var(--muted))}
  .compact{display:flex;flex-direction:column;height:100%;font-size:12px}
  .compact figure{flex:1;min-height:90px;display:flex;flex-direction:column}
  .compact img,.compact canvas{flex:1;min-height:0;width:100%;height:100%;object-fit:contain}
  .compact .controls{gap:.3rem}
  .compact .controls label,.compact input{font-size:12px}
  .compact .controls button{font-size:12px}
  .compact .waiting{margin:auto}
  .saved-note{display:block}
  figcaption{font-size:.8rem;color:var(--ink-secondary,var(--muted))}
  .controls{display:flex;align-items:center;justify-content:center;gap:.5rem;flex-wrap:wrap}
  .controls label{display:flex;align-items:center;gap:.4rem}
  .controls input{width:5em;color:inherit;background:var(--panel);border:1px solid var(--border);border-radius:.25rem;padding:.25rem}
  figure{margin:0}
  img{display:block;width:100%;height:100%;object-fit:contain}
  p,figcaption{margin:.5rem 0}
  a{color:var(--accent)}
</style>
