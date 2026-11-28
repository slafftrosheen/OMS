import React, { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, PDFDocumentLoadingTask, RenderTask } from 'pdfjs-dist';
import { pdfRasterSize } from '$lib/pdf/raster-size';
import { useToolkitText } from '../use-toolkit-text';

interface Props { url: string; page: number; width: number; onPageChange?: (page: number) => void; }
export function PdfPreview({ url, page, width, onPageChange }: Props) {
  const tn = useToolkitText();
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendering = useRef<RenderTask | undefined>(undefined);
  const [visible, setVisible] = useState(false);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [readPage, setReadPage] = useState(page);
  const [status, setStatus] = useState('Opening PDF…');
  const pages = doc?.numPages ?? 0;
  const current = Math.max(1, Math.min(onPageChange ? page : readPage, pages || page || 1));
  const changePage = onPageChange ?? setReadPage;

  useEffect(() => {
    const node = hostRef.current;
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); setVisible(true); }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => { setReadPage(page); }, [page]);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    let task: PDFDocumentLoadingTask | undefined;
    setDoc(null); setStatus('Opening PDF…');
    void (async () => {
      try {
        const { loadBrowserPdf, pdfPreviewSource } = await import('$lib/pdf/browser-pdf');
        const pdfjs = await loadBrowserPdf();
        if (!active) return;
        task = pdfjs.getDocument(pdfPreviewSource(url));
        const pdf = await task.promise;
        if (active) setDoc(pdf);
      } catch { if (active) setStatus('Could not preview PDF. Use Open file instead.'); }
    })();
    return () => { active = false; if (task) void task.destroy().catch(() => {}); };
  }, [url, visible]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!doc || !canvas) return;
    let active = true, task: RenderTask | undefined;
    const previous = rendering.current;
    setStatus('Rendering page…');
    void (async () => {
      try {
        // PDF.js rejects reuse of a canvas while a previous paint is settling.
        await previous?.promise.catch(() => {});
        if (!active) return;
        const pdfPage = await doc.getPage(current);
        if (!active) return;
        const displayWidth = Math.max(1, width - 28);
        const base = pdfPage.getViewport({ scale: 1 });
        const viewport = pdfPage.getViewport({ scale: Math.min(2.5, displayWidth / base.width) });
        const raster = pdfRasterSize(viewport.width, viewport.height, window.devicePixelRatio);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas 2D unavailable');
        canvas.width = raster.width; canvas.height = raster.height;
        canvas.style.width = viewport.width + 'px'; canvas.style.height = viewport.height + 'px';
        task = pdfPage.render({ canvasContext: context, viewport, transform: [raster.scaleX, 0, 0, raster.scaleY, 0, 0] });
        rendering.current = task;
        await task.promise;
        if (active) setStatus('');
      } catch (err: any) {
        if (active && err?.name !== 'RenderingCancelledException') setStatus('PDF preview failed. Open the original file.');
      } finally { if (task && rendering.current === task) rendering.current = undefined; }
    })();
    return () => { active = false; task?.cancel(); };
  }, [doc, current, width]);

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return <div ref={hostRef} style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
    <div style={{ flex: 1, overflow: 'auto', background: '#e4e5e9', display: 'grid',
      justifyContent: 'center', alignContent: 'start', padding: 7 }}>
      <canvas ref={canvasRef} aria-label={tn('pdfPage', { page: current })} style={{ background: 'white', maxWidth: '100%',
        height: 'auto', boxShadow: '0 4px 12px #0002' }} />
      {status && <span role="status" style={{ fontSize: 11, padding: 8 }}>{tn(status === 'Opening PDF…' ? 'pdfOpening' : status === 'Rendering page…' ? 'pdfRendering' : status.startsWith('Could not') ? 'pdfOpenFailed' : 'pdfRenderFailed')}</span>}
    </div>
    <div onPointerDown={stop} onKeyDown={stop} style={{ display: 'flex', alignItems: 'center',
      justifyContent: 'space-between', padding: '5px 9px', borderTop: '1px solid #0002', gap: 7 }}>
      <button type="button" disabled={!pages || current <= 1} onClick={() => changePage(current - 1)}
        aria-label={tn('pdfPrevious')}>‹</button>
      <span style={{ fontSize: 11 }}>{tn('pdfPageCount', { page: current, count: pages || '…' })}</span>
      <button type="button" disabled={!pages || current >= pages} onClick={() => changePage(current + 1)}
        aria-label={tn('pdfNext')}>›</button>
      <a href={url} target="_blank" rel="noopener noreferrer" onClick={stop}
        style={{ color: 'var(--brand)', fontSize: 11 }}>{tn('pdfOpen')}</a>
    </div>
  </div>;
}
