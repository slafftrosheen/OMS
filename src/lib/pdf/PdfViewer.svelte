<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { locale, t } from 'svelte-i18n';
  import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
  import PdfAnnotationsLayer from './PdfAnnotationsLayer.svelte';
  import { pdfRasterSize } from './raster-size';
  import { expandPdfViewer } from './expand-viewer';

  let { src = '', maxScale = 3, defaultScale = 1, po = '', revision = 'current', proof = false } = $props<{
    src?: string; maxScale?: number; defaultScale?: number; po?: string; revision?: string; proof?: boolean;
  }>();
  let canvasEl = $state<HTMLCanvasElement>();
  let hostEl = $state<HTMLDivElement>();
  let container = $state<HTMLDivElement>();
  let pageNum = $state(1), pageCount = $state(1);
  // A default is a mount-time seed; page/zoom buttons own the live viewport.
  let manualScale = $state(untrack(() => defaultScale)), fittedScale = $state(1);
  const minZoom = .001;
  let fitMode = $state(true);
  const scale = $derived(fitMode ? fittedScale : manualScale);
  let fitWidth = $state(0), fitHeight = $state(0);
  let mounted = $state(false), visible = $state(false), full = $state(false);
  let restoreViewer: ((restore?: boolean) => void) | undefined;
  const viewLabels = $derived($locale?.startsWith('ru') ? { fit: 'По ширине', full: 'Во весь экран' } :
    $locale?.startsWith('lv') ? { fit: 'Ietilpināt platumā', full: 'Pilnekrāns' } : { fit: 'Fit to width', full: 'Full screen' });
  let pdfDoc = $state.raw<PDFDocumentProxy | null>(null);
  let documentLoading = $state(false), painting = $state(false), error = $state('');
  const loading = $derived(documentLoading || painting);
  let paintedView = $state.raw<{ doc: PDFDocumentProxy; page: number; zoom: number } | null>(null);
  let paintSucceeded = $state(false);
  const annotationsReady = $derived(paintSucceeded && !loading &&
    paintedView?.doc === pdfDoc && paintedView?.page === pageNum && paintedView?.zoom === boundedZoom(scale));
  const annotationPage = $derived(paintedView?.page ?? 1);
  let renderTask: RenderTask | undefined;
  let paintGeneration = 0;

  const maxZoom = $derived(Number.isFinite(maxScale) ? Math.max(.5, maxScale) : 3);
  function boundedZoom(value: number, maximum = maxZoom) {
    return Math.min(maximum, Math.max(minZoom, Number.isFinite(value) ? value : 1));
  }
  function setZoom(value: number) {
    manualScale = boundedZoom(Math.round(value * 10000) / 10000);
    fitMode = false;
    if (proof) return;
    try {
      localStorage.setItem('rf_pdf_zoom', String(manualScale));
      localStorage.setItem('rf_pdf_zoom_mode', 'manual');
    } catch { /* Preference storage is optional. */ }
  }
  function selectFit() {
    fitMode = true;
    if (proof) return;
    try { localStorage.setItem('rf_pdf_zoom_mode', 'fit'); } catch { /* Preference storage is optional. */ }
  }
  function closeViewer() {
    restoreViewer?.(); restoreViewer = undefined; full = false;
  }
  function toggleExpanded() {
    if (full) closeViewer();
    else if (hostEl) { restoreViewer = expandPdfViewer(hostEl, closeViewer); full = true; }
  }
  const prev = () => { if (pageNum > 1) pageNum--; };
  const next = () => { if (pageNum < pageCount) pageNum++; };

  onMount(() => {
    try {
      const saved = localStorage.getItem('rf_pdf_zoom');
      if (!proof && saved && localStorage.getItem('rf_pdf_zoom_mode') === 'manual') { manualScale = boundedZoom(Number(saved)); fitMode = false; }
    }
    catch { /* Use the supplied default when storage is unavailable. */ }
    manualScale = boundedZoom(manualScale);
    mounted = true;
    // Proofs are already opened explicitly. A long form may start below the fold.
    if (proof) visible = true;
    const measure = () => {
      fitWidth = Math.max(0, (container?.clientWidth ?? 0) - 24);
      fitHeight = Math.max(1, (hostEl?.clientHeight ?? 0) - (container?.offsetHeight ?? 0) - 20);
    };
    const resize = new ResizeObserver(measure);
    if (container) { measure(); resize.observe(container); }
    if (proof && hostEl) resize.observe(hostEl);
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { visible = true; observer.disconnect(); }
    }, { threshold: .1 });
    if (hostEl) observer.observe(hostEl);
    return () => { mounted = false; observer.disconnect(); resize.disconnect(); restoreViewer?.(false); restoreViewer = undefined; };
  });

  $effect(() => {
    const source = src;
    if (!mounted || !visible) return;
    const controller = new AbortController();
    pdfDoc = null;
    pageNum = 1; pageCount = 1; error = '';
    documentLoading = !!source;
    if (source) void (async () => {
      try {
        const { openPreviewPdf } = await import('./browser-pdf');
        const doc = await openPreviewPdf(source, controller.signal);
        if (controller.signal.aborted) return;
        pageCount = doc.numPages;
        pdfDoc = doc;
      } catch (err) {
        if (!controller.signal.aborted) { console.error('Unable to load PDF', err); error = $t('pdf.error'); }
      } finally { if (!controller.signal.aborted) documentLoading = false; }
    })();
    return () => controller.abort();
  });

  $effect(() => {
    const doc = pdfDoc, canvas = canvasEl, currentPage = pageNum;
    const width = fitMode ? fitWidth : null, maximum = maxZoom;
    const height = proof && fitMode ? fitHeight : Infinity;
    const requestedZoom = width === null ? boundedZoom(manualScale, maximum) : 1;
    const token = ++paintGeneration;
    const previous = renderTask;
    previous?.cancel();
    painting = false; paintSucceeded = false;
    if (!mounted || !doc || !canvas || width === 0) {
      if (canvas && !doc) { canvas.width = 0; canvas.height = 0; }
      return;
    }
    let active = true;
    let ownRender: RenderTask | undefined;
    painting = true;
    void (async () => {
      try {
        // PDF.js does not allow concurrent renders on the same canvas.
        await previous?.promise.catch(() => {});
        const page = await doc.getPage(currentPage);
        if (!active || token !== paintGeneration) return;
        // Fit the page before allocating the backing canvas. A poster or a
        // mixed-size page never paints once at the previous page's zoom.
        const natural = page.getViewport({ scale: 1 });
        const zoom = width === null ? requestedZoom : boundedZoom(Math.min(width / natural.width, height / natural.height), maximum);
        if (width !== null) fittedScale = zoom;
        const viewport = page.getViewport({ scale: zoom });
        const raster = pdfRasterSize(viewport.width, viewport.height, window.devicePixelRatio);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('PDF canvas unavailable');
        canvas.width = raster.width;
        canvas.height = raster.height;
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        const task = page.render({ canvasContext: context, viewport,
          transform: [raster.scaleX, 0, 0, raster.scaleY, 0, 0] });
        renderTask = ownRender = task;
        await task.promise;
        if (active && token === paintGeneration) {
          paintedView = { doc, page: currentPage, zoom };
          paintSucceeded = true; error = '';
        }
      } catch (err: any) {
        if (active && token === paintGeneration && err?.name !== 'RenderingCancelledException') error = $t('pdf.error');
      } finally {
        if (ownRender && renderTask === ownRender) renderTask = undefined;
        if (active && token === paintGeneration) painting = false;
      }
    })();
    return () => { active = false; if (token === paintGeneration) renderTask?.cancel(); };
  });
</script>

<div class="pdf-host" class:proof bind:this={hostEl}>
  <div class="pdf-controls" bind:this={container}>
    <div class="row" style="justify-content:space-between;margin-bottom:8px">
      {#if !proof}<strong>PDF</strong>{/if}
      <div class="row">
        {#if !proof || pageCount > 1}
        <div class="row">
          <button class="tag" onclick={prev} disabled={pageNum <= 1}>{$t('pdf.prev')}</button>
          <div class="tag">{$t('pdf.page', { current: pageNum, total: pageCount })}</div>
          <button class="tag" onclick={next} disabled={pageNum >= pageCount}>{$t('pdf.next')}</button>
        </div>
        {/if}
        <div class="row">
          <button
            class="tag"
            onclick={() => setZoom(scale - Math.min(.2, scale / 4))}
            aria-label={$t('common.zoom_out')} disabled={scale <= minZoom}>−
          </button>
          <div class="tag">{scale < .1 ? Number((scale * 100).toFixed(1)) : Math.round(scale * 100)}%</div>
          <button
            class="tag"
            onclick={() => setZoom(scale + Math.min(.2, scale / 4))}
            aria-label={$t('common.zoom_in')} disabled={scale >= maxZoom}>+
          </button>
          <button class="tag" onclick={selectFit} aria-pressed={fitMode}>{proof ? ($locale?.startsWith('lv') ? 'Ietilpināt lapu' : $locale?.startsWith('ru') ? 'Вся страница' : 'Fit page') : viewLabels.fit}</button>
        </div>
        <button class="tag" data-pdf-expand aria-expanded={full} onclick={toggleExpanded}>{full ? $t('common.close') : viewLabels.full}</button>
      </div>
    </div>
  </div>
  {#if loading}
    <div class="pdf-loading" role="status">{$t('pdf.loading') || 'Loading...'}</div>
  {/if}
  {#if error}
    <div class="tag tag-error" role="alert" style="margin-bottom:8px">{error}</div>
  {/if}
  <div class="pdf-stage">
    <canvas
      class="viewer"
      bind:this={canvasEl}
      aria-busy={loading}
    ></canvas>
    {#if po}
      <!-- Keep drafts mounted during loading/zoom, including when storage is
           unavailable. Only the successfully painted view is interactive. -->
      <div class="pdf-annotations" hidden={!annotationsReady} inert={!annotationsReady}>
        <PdfAnnotationsLayer {po} {revision} page={annotationPage} />
      </div>
    {/if}
  </div>
</div>

<style>
.pdf-host{ 
  height: 60vh; 
  min-height: 400px;
  max-width: 100%;
  overflow: auto;
}

:global(.pdf-expanded-dialog) {
  position:fixed;
  inset:0;
  margin:0;
  width:100%;
  height:100%;
  max-width:none;
  max-height:none;
  box-sizing:border-box;
  padding:0;
  border:0;
  background:var(--bg-0);
  color:inherit;
}
:global(.pdf-expanded-dialog) .pdf-host {
  width:100%;
  height:100%;
  min-height:0;
  padding:8px;
  box-sizing:border-box;
}

.pdf-controls {
  position: sticky;
  top: 0;
  background: var(--bg-0);
  z-index: var(--z-sticky);
  padding: 8px 0;
}

.pdf-loading {
  text-align: center;
  padding: 20px;
  color: var(--muted);
  font-style: italic;
}

.tag:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.tag-error{
  background: color-mix(in oklab, var(--danger) 18%, transparent);
  color: var(--danger);
  border-color: color-mix(in oklab, var(--danger) 40%, transparent);
}
.proof .pdf-controls .row {justify-content:center !important;flex-wrap:wrap}
.proof .pdf-stage {margin-inline:auto}
.proof .viewer {border-radius:0}
.pdf-stage { position:relative;width:max-content; }
.pdf-annotations { position:absolute;inset:0; }
.viewer{
  max-width:none;
  height:auto;
  border-radius:12px;
  border:0;
  outline:1px solid color-mix(in oklab,var(--border) 85%, transparent);
  background:var(--bg-0);
  display: block;
}
</style>
