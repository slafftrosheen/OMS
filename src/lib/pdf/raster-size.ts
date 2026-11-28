// Keep a single canvas under 48 MiB of RGBA pixels, including high-DPI displays.
// Its CSS size and annotation coordinates continue to use the PDF viewport.
export const MAX_PDF_CANVAS_PIXELS = 12 * 1024 * 1024;
export const MAX_PDF_CANVAS_SIDE = 8192;

export function pdfRasterSize(width: number, height: number, deviceRatio: number) {
  if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) {
    throw new RangeError('Invalid PDF page dimensions');
  }
  const desired = Number.isFinite(deviceRatio) && deviceRatio > 0 ? deviceRatio : 1;
  const ratio = Math.min(desired, MAX_PDF_CANVAS_SIDE / width, MAX_PDF_CANVAS_SIDE / height,
    Math.sqrt(MAX_PDF_CANVAS_PIXELS / width / height));
  const pixelsWide = Math.max(1, Math.floor(width * ratio));
  const pixelsHigh = Math.max(1, Math.floor(height * ratio));
  return { width: pixelsWide, height: pixelsHigh, scaleX: pixelsWide / width, scaleY: pixelsHigh / height };
}
