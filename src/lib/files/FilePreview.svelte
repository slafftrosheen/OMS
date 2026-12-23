<script lang="ts">
  import ArtworkViewport from './ArtworkViewport.svelte';
  import { locale } from 'svelte-i18n';
  import { filePreviewKind, filePreviewLabels, filePreviewUrl } from './file-preview';

  let { src, name, mime, file, downloadUrl, autoRender = false }: {
    src: string; name: string; mime?: string | null; file?: File; downloadUrl?: string; autoRender?: boolean;
  } = $props();
  const source = $derived(filePreviewUrl(src, !!file));
  const download = $derived(filePreviewUrl(downloadUrl || src, !!file));
  const kind = $derived(filePreviewKind(name, mime || file?.type));
  let imageWidth = $state(0), imageHeight = $state(0);
  const labels = $derived(filePreviewLabels($locale));
  let failed = $state(false);
  $effect.pre(() => { source; kind; failed = false; imageWidth = 0; imageHeight = 0; });
</script>

<div class="file-preview" data-preview-kind={kind}>
  {#if !source || failed || kind === 'other'}
    <div class="fallback" role="status">
      <p>{failed ? labels.failed : labels.unavailable}</p>
      {#if download}<a href={download} download={name} target="_blank" rel="noopener noreferrer">{labels.download}</a>{/if}
    </div>
  {:else}
    {#key source}
      {#if kind === 'pdf'}
        {#await import('$lib/pdf/PdfViewer.svelte')}
          <p role="status">{labels.loading}</p>
        {:then viewer}
          <viewer.default src={source} />
        {:catch}
          <p role="alert">{labels.failed}</p>
        {/await}
      {:else if kind === 'dxf'}
        {#await import('$lib/order/DxfPreview.svelte')}
          <p role="status">{labels.loading}</p>
        {:then viewer}
          <viewer.default source={file || source} title={name} openedFile />
        {:catch}
          <p role="alert">{labels.failed}</p>
        {/await}
      {:else if kind === 'eps' || kind === 'cdr'}
        {#await import('./VectorFilePreview.svelte')}
          <p role="status">{labels.loading}</p>
        {:then viewer}
          <viewer.default source={file || source} {kind} {name} {download} {autoRender} />
        {:catch}
          <p role="alert">{labels.failed}</p>
          {#if download}<a href={download} download={name}>{labels.download}</a>{/if}
        {/await}
      {:else if kind === 'xlsx' || kind === 'docx'}
        {#await import('./OfficeFilePreview.svelte')}
          <p role="status">{labels.loading}</p>
        {:then viewer}
          <viewer.default source={file || source} {kind} {name} {download} />
        {:catch}
          <p role="alert">{labels.failed}</p>
          {#if download}<a href={download} download={name}>{labels.download}</a>{/if}
        {/await}
      {:else if kind === 'text'}
        {#await import('./TextFilePreview.svelte')}
          <p role="status">{labels.loading}</p>
        {:then viewer}
          <viewer.default src={source} {name} {mime} {file} />
        {:catch}
          <p role="alert">{labels.failed}</p>
          {#if download}<a href={download} download={name}>{labels.download}</a>{/if}
        {/await}
      {:else if kind === 'image'}
        <ArtworkViewport width={imageWidth} height={imageHeight} {name} pixels>
          <img src={source} alt={name} decoding="async" draggable="false"
            onload={event => { const image = event.currentTarget as HTMLImageElement; imageWidth = image.naturalWidth; imageHeight = image.naturalHeight; }}
            onerror={() => { failed = true; }} />
        </ArtworkViewport>
      {:else if kind === 'video'}
        <!-- svelte-ignore a11y_media_has_caption (user-supplied video) -->
        <video src={source} aria-label={name} controls playsinline preload="metadata" onerror={() => { failed = true; }}></video>
      {:else if kind === 'audio'}
        <audio src={source} aria-label={name} controls preload="metadata" onerror={() => { failed = true; }}></audio>
      {/if}
    {/key}
  {/if}
</div>

<style>
  .file-preview{min-width:0;width:100%;text-align:center}
  video{display:block;max-width:100%;max-height:70dvh;object-fit:contain;margin:0 auto}
  img{display:block;width:100%;height:100%;object-fit:contain}
  audio{display:block;margin:1rem auto;max-width:100%}
  .fallback{padding:1.5rem;color:var(--muted);overflow-wrap:anywhere}
  .fallback a{color:var(--accent)}
</style>
