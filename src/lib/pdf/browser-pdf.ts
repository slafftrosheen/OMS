import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import { CanvasPdfCMaps, CanvasPdfFonts } from '../components/canvas/cad-pdf-resources';

let library: Promise<typeof import('pdfjs-dist/legacy/build/pdf.mjs')> | undefined;

/** Load PDF.js and its matching worker only when opening a document. */
export function loadBrowserPdf() {
  return library ??= Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
  ]).then(([pdf, { default: workerSrc }]) => {
    pdf.GlobalWorkerOptions.workerSrc = workerSrc;
    return pdf;
  }).catch(error => { library = undefined; throw error; });
}

/** Use the same bundled standard fonts and character maps as vector import. */
export function pdfPreviewSource(url: string) {
  return { url, StandardFontDataFactory: CanvasPdfFonts, CMapReaderFactory: CanvasPdfCMaps,
    useWorkerFetch: false, useSystemFonts: false, isEvalSupported: false,
    disableAutoFetch: true, disableStream: true };
}

const openDocuments = new Map<string, { task: PDFDocumentLoadingTask; readers: number }>();

/** Share the download and worker only while views of the same source are open.
 * Each view renders independently and aborts its own signal when it closes. */
export async function openPreviewPdf(url: string, signal: AbortSignal): Promise<PDFDocumentProxy> {
  signal.throwIfAborted();
  const pdf = await loadBrowserPdf();
  signal.throwIfAborted();
  const source = new URL(url, document.baseURI);
  source.hash = '';
  const key = source.href;
  let entry = openDocuments.get(key);
  if (!entry) {
    entry = { task: pdf.getDocument(pdfPreviewSource(key)), readers: 0 };
    openDocuments.set(key, entry);
  }
  const shared = entry;
  shared.readers++;
  return new Promise<PDFDocumentProxy>((resolve, reject) => {
    function release() {
      signal.removeEventListener('abort', abort);
      if (--shared.readers === 0) {
        openDocuments.delete(key);
        void shared.task.destroy().catch(() => {});
      }
    }
    function abort() {
      release();
      reject(signal.reason);
    }
    signal.addEventListener('abort', abort, { once: true });
    shared.task.promise.then(doc => {
      if (!signal.aborted) resolve(doc);
    }, error => {
      if (!signal.aborted) { release(); reject(error); }
    });
  });
}
