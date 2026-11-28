import type { VectorRaster } from "./cad-appearance";
const base64 = (data: Uint8Array) => {
  let s = "";
  for (let i = 0; i < data.length; i += 8192)
    s += String.fromCharCode(...data.subarray(i, i + 8192));
  return btoa(s);
};
export async function deflateRaster(data: Uint8Array) {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream("deflate"));
  return base64(new Uint8Array(await new Response(stream).arrayBuffer()));
}
/** Preserve original pixels. Persist large PNGs through authenticated asset storage;
 * materialize lossless RGB/alpha channels only for portable PDF/EPS export. */
export async function encodePdfRaster(
  image: any,
  options: {
    store?: (file: File) => Promise<{ id: string; url: string }>;
    name?: string;
    exportOnly?: boolean;
  } = {},
): Promise<Omit<VectorRaster, "matrix">> {
  const { width, height } = image;
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 16384 ||
    height > 16384 ||
    width * height > 32 * 1024 * 1024
  )
    throw new Error("limit");
  // A fully rendered PDF page is already a correctly sized 2D canvas.
  const pageCanvas = typeof HTMLCanvasElement !== "undefined" && image.bitmap instanceof HTMLCanvasElement &&
    image.bitmap.width === width && image.bitmap.height === height ? image.bitmap as HTMLCanvasElement : undefined;
  const canvas = pageCanvas ?? document.createElement("canvas");
  if (!pageCanvas) { canvas.width = width; canvas.height = height; }
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  if (image.bitmap && !pageCanvas) ctx.drawImage(image.bitmap, 0, 0);
  else if (!image.bitmap) {
    const out = ctx.createImageData(width, height),
      d = image.data;
    const length =
      image.kind === 1
        ? Math.ceil(width / 8) * height
        : image.kind === 2
          ? width * height * 3
          : image.kind === 3
            ? width * height * 4
            : Infinity;
    if (!d || d.length < length) throw new Error("format");
    for (let i = 0; i < width * height; i++) {
      if (image.kind === 3) out.data.set(d.subarray(i * 4, i * 4 + 4), i * 4);
      else if (image.kind === 2)
        out.data.set([d[i * 3], d[i * 3 + 1], d[i * 3 + 2], 255], i * 4);
      else if (image.kind === 1) {
        const x = i % width,
          y = Math.floor(i / width),
          v = d[y * Math.ceil(width / 8) + (x >> 3)] & (128 >> x % 8) ? 255 : 0;
        out.data.set([v, v, v, 255], i * 4);
      } else throw new Error("format");
    }
    ctx.putImageData(out, 0, 0);
  }
  const maxBytes = 25 * 1024 * 1024;
  const hasAlpha = (rgba: Uint8ClampedArray) => {
    for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) return true;
    return false;
  };
  if (options.store) {
    let transparent = false;
    if (image.bitmap || image.kind === 3) {
      // A staged file needs only the alpha flag. Limit each readback to 4 MiB.
      const rows = Math.max(1, Math.floor(1024 * 1024 / width));
      for (let y = 0; y < height && !transparent; y += rows) {
        transparent = hasAlpha(ctx.getImageData(0, y, width, Math.min(rows, height - y)).data);
      }
    }
    const blob = typeof canvas.toBlob === "function"
      ? await new Promise<Blob>((resolve, reject) => canvas.toBlob(
        value => value ? resolve(value) : reject(new Error("image")), "image/png",
      ))
      : await (await fetch(canvas.toDataURL("image/png"))).blob();
    if (blob.size > maxBytes) throw new Error("limit");
    const stored = await options
      .store(
        new File([blob], options.name ?? "PDF-image.png", {
          type: "image/png",
        }),
      )
      .catch((error) => {
        if (["asset-context", "cancelled"].includes(error?.message))
          throw error;
        throw new Error("asset-upload");
      });
    return {
      width: canvas.width,
      height: canvas.height,
      png: stored.url,
      external: true,
      fileId: stored.id,
      hasAlpha: transparent,
    };
  }
  const png = canvas.toDataURL("image/png");
  if (png.length > Math.ceil((maxBytes * 4) / 3) + 32) throw new Error("limit");
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const transparent = hasAlpha(rgba);
  const rgb = new Uint8Array(width * height * 3),
    alpha = transparent ? new Uint8Array(width * height) : undefined;
  for (let i = 0; i < width * height; i++) {
    rgb.set(rgba.subarray(i * 4, i * 4 + 3), i * 3);
    if (alpha) alpha[i] = rgba[i * 4 + 3];
  }
  const result = {
    width: canvas.width,
    height: canvas.height,
    png,
    rgb: await deflateRaster(rgb),
    ...(transparent ? { alpha: await deflateRaster(alpha!) } : {}),
  };
  if (!options.exportOnly && JSON.stringify(result).length > 1_500_000)
    throw new Error("asset-context");
  return result;
}
