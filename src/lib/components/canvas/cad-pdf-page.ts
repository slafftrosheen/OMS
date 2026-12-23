import { nodeAt } from "./cad-curves";
import { VECTOR_DEFAULT_PAINT } from "./cad-paint";
import { encodePdfRaster } from "./cad-raster";
import { pdfOperatorsToVectors } from "./cad-pdf";

export type PdfImportOptions = {
  orderDrawing?: boolean;
  store?: (file: File) => Promise<{ id: string; url: string }>;
  mode?: "auto" | "editable" | "appearance";
  dpi?: number;
  name?: string;
};
async function renderPdfCanvas(page: any, canvas: HTMLCanvasElement, viewport: unknown, signal: AbortSignal, background?: string) {
  const check = () => { if (signal.aborted) throw new Error("cancelled"); };
  check();
  const task = page.render({ canvasContext: canvas.getContext("2d")!, viewport, background });
  const cancel = () => task.cancel?.();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    await task.promise;
    check();
  } catch (error) {
    check();
    throw error;
  } finally { signal.removeEventListener("abort", cancel); }
}

function physicalViewport(page: any) {
  const baseViewport = page.getViewport({ scale: 1 });
  // PDF.js 4.x reports UserUnit on the page but does not apply it to the viewport.
  // Newer viewports include it in their transform already.
  const baseScale = baseViewport.userUnit === undefined && Number.isFinite(page.userUnit) && page.userUnit > 0
    ? page.userUnit : 1;
  const viewport = baseScale === 1 ? baseViewport : page.getViewport({ scale: baseScale });
  if (![viewport.width, viewport.height].every(value => Number.isFinite(value) && value > 0))
    throw new Error("limit");
  return { viewport, baseScale };
}

async function renderPdfProof(page: any, signal: AbortSignal, width: number, height: number, baseScale: number, limit: number) {
  const viewport = page.getViewport({ scale: baseScale * Math.min(1, limit / Math.max(width, height)) });
  const canvas = window.document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  try {
    await renderPdfCanvas(page, canvas, viewport, signal);
    return canvas.toDataURL("image/png");
  } finally { canvas.width = 0; canvas.height = 0; }
}

export async function thumbnailVectorPdfPage(page: any, signal: AbortSignal) {
  const { viewport, baseScale } = physicalViewport(page);
  return renderPdfProof(page, signal, viewport.width, viewport.height, baseScale, 320);
}

/** Page processing is shared by the browser loader and native renderer regression tests. */
export async function readVectorPdfPage(
  page: any,
  OPS: any,
  pages: number,
  pageNumber: number,
  signal: AbortSignal,
  options: PdfImportOptions = {},
) {
  const check = () => { if (signal.aborted) throw new Error("cancelled"); };
  check();
  const pdfjs = { OPS };
  const { viewport, baseScale } = physicalViewport(page);
  const list = options.mode === "appearance" ? undefined : await page.getOperatorList();
  const preview = await renderPdfProof(page, signal, viewport.width, viewport.height, baseScale, 720);
  const get = (id: string) => {
    try {
      return (id.startsWith("g_") ? page.commonObjs : page.objs).get(id);
    } catch {
      return undefined;
    }
  };
  const result = (document: ReturnType<typeof pdfOperatorsToVectors>) => ({
    document, pages, preview, widthMm: (viewport.width * 25.4) / 72,
  });
  const renderAppearance = async () => {
    const dpi = options.dpi ?? 300;
    if (![72, 150, 300, 600].includes(dpi)) throw new Error("limit");
    const full = page.getViewport({ scale: baseScale * dpi / 72 }),
      w = Math.ceil(full.width),
      h = Math.ceil(full.height);
    if (w > 16384 || h > 16384 || w * h > 32 * 1024 * 1024)
      throw new Error("render-limit");
    const imageCanvas = window.document.createElement("canvas");
    imageCanvas.width = w;
    imageCanvas.height = h;
    let raster;
    try {
      await renderPdfCanvas(page, imageCanvas, full, signal, "rgba(0,0,0,0)");
      raster = await encodePdfRaster(
        { width: w, height: h, bitmap: imageCanvas },
        { store: options.store, name: `${options.name ?? "PDF"}-page-${pageNumber}.png` },
      );
    } finally { imageCanvas.width = 0; imageCanvas.height = 0; }
    check();
    return result({
      width: viewport.width,
      height: viewport.height,
      warnings: ["pdf-rendered-appearance"],
      paths: [
        {
          contours: [
            {
              closed: true,
              nodes: [
                { x: 0, y: 0 },
                { x: viewport.width, y: 0 },
                { x: viewport.width, y: viewport.height },
                { x: 0, y: viewport.height },
              ].map(nodeAt),
            },
          ],
          fillRule: "nonzero" as const,
          paint: {
            ...VECTOR_DEFAULT_PAINT,
            stroke: "none",
            raster: {
              ...raster,
              matrix: [viewport.width, 0, 0, viewport.height, 0, 0] as [
                number,
                number,
                number,
                number,
                number,
                number,
              ],
            },
          },
        },
      ],
    });
  };
  if (!list) return await renderAppearance();
  if (options.mode === "auto") {
    let scan;
    try {
      scan = pdfOperatorsToVectors(list, pdfjs.OPS, viewport, { get, orderDrawing: options.orderDrawing });
    } catch (error) {
      if (
        (error as Error).message === "limit" ||
        (error as any).code === "limit"
      )
        return await renderAppearance();
      throw error;
    }
    if (scan.warnings.some((w) => ["pdf-effects", "pdf-text"].includes(w)))
      return await renderAppearance();
    // The first pass flags every unresolved image. A vector-only page is already complete.
    if (!scan.warnings.includes("pdf-images")) return result(scan);
  }
  const images = new Map(),
    imageWarnings = new Set<string>();
  let budget = 0;
  for (let i = 0; i < list.fnArray.length; i++) {
    check();
    const op = list.fnArray[i],
      a = list.argsArray[i];
    if (
      ![
        pdfjs.OPS.paintImageXObject,
        pdfjs.OPS.paintInlineImageXObject,
        pdfjs.OPS.paintImageXObjectRepeat,
      ].includes(op) ||
      images.has(a[0])
    )
      continue;
    try {
      if (images.size >= 64) throw new Error("limit");
      const raw = op === pdfjs.OPS.paintInlineImageXObject ? a[0] : get(a[0]);
      const pixels = raw?.width * raw?.height;
      if (!Number.isFinite(pixels) || budget + pixels > 64 * 1024 * 1024)
        throw new Error("limit");
      const raster = await encodePdfRaster(raw, {
        store: options.store,
        name: `${options.name ?? "PDF"}-image-${images.size + 1}.png`,
      });
      check();
      budget += pixels;
      images.set(a[0], raster);
      if (raster.width !== raw.width || raster.height !== raw.height)
        imageWarnings.add("pdf-image-resolution");
    } catch (error) {
      if (
        signal.aborted ||
        ["asset-context", "asset-upload", "cancelled"].includes(
          (error as Error).message,
        )
      )
        throw error;
      imageWarnings.add("pdf-images");
    }
  }
  const document = pdfOperatorsToVectors(list, pdfjs.OPS, viewport, {
    get,
    orderDrawing: options.orderDrawing,
    images,
  });
  document.warnings = [...new Set([...document.warnings, ...imageWarnings])];
  if (
    options.mode === "auto" &&
    document.warnings.some((w) =>
      ["pdf-effects", "pdf-images", "pdf-text"].includes(w),
    )
  )
    return await renderAppearance();
  return result(document);
}
