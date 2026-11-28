<script lang="ts">
  import { locale } from 'svelte-i18n';
  import { renderVectorPreview, savedCdrPreview, vectorPreviewCopy, vectorPreviewError } from './vector-preview';

  let { source, kind, name, download }: { source: File | string; kind: 'eps' | 'cdr'; name: string; download: string } = $props();
  const copy = $derived(vectorPreviewCopy($locale));
  let thumbnail = $state(''), pdf = $state(''), busy = $state(false);
  let problem = $state<ReturnType<typeof vectorPreviewError> | null>(null);
  let active: { probe: AbortController; render: AbortController } | undefined;

  $effect(() => {
    const original = source, format = kind;
    const job = active = { probe: new AbortController(), render: new AbortController() };
    thumbnail = ''; pdf = ''; busy = false; problem = null;
    if (format === 'cdr') void savedCdrPreview(original, job.probe.signal).then(blob => {
      if (blob && !job.probe.signal.aborted) thumbnail = URL.createObjectURL(blob);
    }).catch(() => {}); // Some versions save no PNG. Rendering remains available.
    return () => {
      job.probe.abort(); job.render.abort();
      if (thumbnail) URL.revokeObjectURL(thumbnail);
      if (pdf) URL.revokeObjectURL(pdf);
      if (active === job) active = undefined;
    };
  });

  async function render() {
    const job = active;
    if (!job || busy) return;
    job.probe.abort();
    busy = true; problem = null;
    try {
      const result = await renderVectorPreview(source, kind, job.render.signal);
      if (job === active && !job.render.signal.aborted) pdf = URL.createObjectURL(result);
    } catch (err) {
      if (job === active && !job.render.signal.aborted) problem = vectorPreviewError(err);
    } finally { if (job === active) busy = false; }
  }
</script>

<div class="vector-preview">
  {#if pdf}
    <p>{copy.page}</p>
    {#await import('$lib/pdf/PdfViewer.svelte') then viewer}
      <viewer.default src={pdf} />
    {:catch}
      <p role="alert">{copy.failed}</p>
    {/await}
  {:else}
    {#if thumbnail}
      <figure>
        <img src={thumbnail} alt={name} decoding="async" onerror={() => {
          URL.revokeObjectURL(thumbnail); thumbnail = '';
        }} />
        <figcaption>{copy.saved}</figcaption>
      </figure>
    {/if}
    <p>{copy.server}</p>
    {#if problem}<p role="alert">{copy[problem]}</p>{/if}
    <button class="tag" type="button" disabled={busy} onclick={render}>
      {busy ? copy.rendering : copy.render}
    </button>
  {/if}
  {#if download}<a class="original" href={download} download={name} target="_blank" rel="noopener noreferrer">{copy.original}</a>{/if}
</div>

<style>
  .vector-preview{min-width:0;padding:.5rem}
  figure{margin:0}
  img{display:block;max-width:100%;max-height:52dvh;object-fit:contain;margin:0 auto}
  p,figcaption{margin:.5rem 0}
  .original{display:inline-block;margin:.5rem;color:var(--accent)}
</style>
