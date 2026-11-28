import type { PDFPageProxy } from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { CanvasPdfFonts, CanvasPdfCMaps } from "./cad-pdf-resources";
import { readVectorPdfPage, thumbnailVectorPdfPage, type PdfImportOptions } from "./cad-pdf-page";

export async function openVectorPdf(data: Uint8Array, owner: AbortSignal) {
  owner.throwIfAborted();
  const pdfjs = await import("pdfjs-dist");
  owner.throwIfAborted();
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  const task = pdfjs.getDocument({
    data, StandardFontDataFactory: CanvasPdfFonts, CMapReaderFactory: CanvasPdfCMaps,
    useWorkerFetch: false, isEvalSupported: false, useSystemFonts: false, stopAtErrors: true,
  });
  let destroyed: Promise<void> | undefined;
  function close() {
    owner.removeEventListener("abort", abort);
    return destroyed ??= task.destroy();
  }
  const abort = () => { void close().catch(() => {}); };
  owner.addEventListener("abort", abort, { once: true });
  try {
    const doc = await task.promise;
    owner.throwIfAborted();
    // Keep the selected page's render cache for the full review. Release older
    // pages as soon as overlapping thumbnail/review jobs have finished.
    let selected: PDFPageProxy | undefined;
    const users = new Map<PDFPageProxy, number>();
    async function withPage<T>(n: number, signal: AbortSignal, read: (page: PDFPageProxy, active: AbortSignal) => Promise<T>) {
      const active = AbortSignal.any([owner, signal]);
      active.throwIfAborted();
      if (!Number.isInteger(n) || n < 1 || n > doc.numPages) throw new Error("page");
      const page = await doc.getPage(n);
      users.set(page, (users.get(page) ?? 0) + 1);
      try {
        active.throwIfAborted();
        if (selected !== page) {
          if (selected && !users.has(selected)) selected.cleanup();
          selected = page;
        }
        return await read(page, active);
      } finally {
        const left = users.get(page)! - 1;
        if (left) users.set(page, left);
        else {
          users.delete(page);
          if (selected !== page && !destroyed) page.cleanup();
        }
      }
    }
    return {
      pages: doc.numPages, close,
      thumbnail: (n: number, signal: AbortSignal) => withPage(n, signal, thumbnailVectorPdfPage),
      review: (n: number, signal: AbortSignal, options: PdfImportOptions) => withPage(n, signal,
        (page, active) => readVectorPdfPage(page, pdfjs.OPS, doc.numPages, n, active, options)),
    };
  } catch (error) {
    await close().catch(() => {});
    throw error;
  }
}

export type VectorPdfSession = Awaited<ReturnType<typeof openVectorPdf>>;

export async function readVectorPdf(data: Uint8Array, pageNumber: number, signal: AbortSignal, options: PdfImportOptions = {}) {
  let session: VectorPdfSession | undefined;
  try {
    session = await openVectorPdf(data, signal);
    return await session.review(pageNumber, signal, options);
  } catch (error) {
    if (signal.aborted) throw new Error('cancelled');
    throw error;
  } finally { await session?.close().catch(error => { if (!signal.aborted) throw error; }); }
}
