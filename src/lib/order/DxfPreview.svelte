<script lang="ts">
  import {locale} from 'svelte-i18n';
  import {loadDxfPreview, type DxfPreviewData} from './dxf-preview';
  import {filePreviewCopy} from './file-preview-copy';
  let {source, title, zoom = 1, openedFile = false}: {source: File | string; title: string; zoom?: number; openedFile?: boolean} = $props();
  const copy = $derived(filePreviewCopy($locale));
  let data = $state.raw<DxfPreviewData | null>(null);
  let viewport = $state<DOMRectReadOnly>();
  const fit = $derived(data && viewport ? Math.min(viewport.width / data.viewBox[2], viewport.height / data.viewBox[3]) : 0);
  let problem = $state('');
  let visible = $state(false);
  function watchViewport(node: HTMLElement) {
    if (typeof IntersectionObserver === 'undefined') {
      visible = true;
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        visible = true;
        observer.disconnect();
      }
    }, { rootMargin: '200px' });
    observer.observe(node);
    return { destroy: () => observer.disconnect() };
  }
  $effect(() => {
    if (!openedFile && !visible) return;
    const controller = new AbortController(); let active = true;
    data = null; problem = '';
    void loadDxfPreview(source, controller.signal, openedFile).then(result => {
      if (active) data = result;
    }).catch(error => { if (active) problem = error.message === 'limit' ? 'limit' : 'failed'; });
    return () => { active = false; controller.abort(); };
  });
</script>
<div use:watchViewport class="dxf-preview" aria-label={copy.preview}>
  {#if problem}<p role="alert">{problem === 'limit' ? copy.limit : copy.failed}</p>
  {:else if data}
    <svg data-testid="dxf-preview-svg" role="img" aria-label={`${copy.preview}: ${title}`} viewBox={data.viewBox.join(' ')} bind:contentRect={viewport}
      style:transform={`scale(${zoom})`} preserveAspectRatio="xMidYMid meet">
      {#each data.paths as path}
        <path d={path.d} fill={path.fill} stroke={path.stroke} fill-rule={path.fillRule}
          stroke-width={Math.max(1.2, fit * path.strokeWidth)} vector-effect="non-scaling-stroke" />
      {/each}
    </svg>
    {#if data.substitutedFont}<p>{copy.substitutedFont}</p>{/if}
    {#if !data.unit}<p>{copy.units}</p>{/if}
    {#if data.omitted.length}<p role="status">{copy.partial} {Array.from(new Set(data.omitted.map(item => item.type))).join(', ')}</p>{/if}
  {:else}<p role="status">{copy.loading}</p>{/if}
</div>
<style>
  .dxf-preview{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;width:100%;height:100%;min-height:180px;color:var(--ink-primary,var(--text));background:var(--bg-1);overflow:auto}
  svg{background:#ededeb;display:block;width:100%;height:100%;min-height:200px;flex:1;transform-origin:center}
  p{padding:8px;margin:0;font-size:12px;overflow-wrap:anywhere}
</style>
