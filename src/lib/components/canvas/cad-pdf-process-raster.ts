import type { PressTransform } from './cad-press-profile';
import type { VectorPath } from './cad-paint';
import { deflateRaster } from './cad-raster';
import { rgbBytesToProcessCMYK } from './cad-print-ink';
import { processPlates, type PdfColourOutput, type ProcessKey } from './cad-pdf-inks';

export interface ProcessRaster {
  pixels: number;
  composite?: string;
  gray?: Record<ProcessKey | 'blank', string>;
}

/** Check the decoded byte count against the declared image dimensions before
 * retaining a buffer. A malformed drawing cannot expand past that boundary. */
async function inflateRgb(base64: string, length: number, signal: AbortSignal) {
  const source = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  const reader = new Blob([source]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const rgb = new Uint8Array(length);
  let at = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      if (done) break;
      if (at + value!.length > length) throw new Error('asset-fetch');
      rgb.set(value!, at);
      at += value!.length;
    }
  } finally { await reader.cancel(); }
  if (at !== length) throw new Error('asset-fetch');
  return rgb;
}

export async function prepareProcessRasters(paths: VectorPath[], output: PdfColourOutput, signal: AbortSignal, press?: PressTransform) {
  const encoded = new Map<string, ProcessRaster>();
  if (output === 'document') return encoded;
  let pixels = 0;
  for (const { paint } of paths) {
    const raster = paint.raster;
    if (!raster?.rgb) continue;
    const count = raster.width * raster.height, previous = encoded.get(raster.rgb);
    if (previous) {
      if (previous.pixels !== count) throw new Error('asset-fetch');
      continue;
    }
    pixels += count;
    if (!Number.isSafeInteger(count) || count <= 0 || pixels > 32 * 1024 * 1024) throw new Error('limit');
    const rgb = await inflateRgb(raster.rgb, count * 3, signal);
    const composite = output === 'press' ? new Uint8Array(count * 4) : undefined;
    const plates = composite ? undefined : processPlates.map(() => new Uint8Array(count));
    for (let start = 0; start < count; start += 65536) {
      if (start) await new Promise(resolve => setTimeout(resolve, 0));
      signal.throwIfAborted();
      const end = Math.min(count, start + 65536);
      const transformed = press?.convertPixels(rgb.subarray(start * 3, end * 3));
      if (composite && transformed) { composite.set(transformed, start * 4); continue; }
      for (let i = start; i < end; i++) {
        const ink = transformed ? null : rgbBytesToProcessCMYK(rgb[3*i], rgb[3*i+1], rgb[3*i+2]);
        for (let j = 0; j < 4; j++) {
          const component = transformed ? transformed[4*(i-start)+j] : Math.round(ink![processPlates[j].key] * 255 / 100);
          if (composite) composite[4*i+j] = component;
          else plates![j][i] = 255 - component;
        }
      }
    }
    if (composite) encoded.set(raster.rgb, { pixels: count, composite: await deflateRaster(composite) });
    else {
      const gray = {} as Record<ProcessKey | 'blank', string>;
      for (let j = 0; j < 4; j++) gray[processPlates[j].key] = await deflateRaster(plates![j]);
      gray.blank = await deflateRaster(plates![0].fill(255));
      encoded.set(raster.rgb, { pixels: count, gray });
    }
  }
  return encoded;
}
