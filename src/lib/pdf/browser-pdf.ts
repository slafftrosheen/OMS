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
