import { filePreviewKind } from '../files/file-preview';

export const DXF_PREVIEW_MAX_BYTES = 8 * 1024 * 1024;
export interface DxfPreviewData {
  paths: string[];
  viewBox: string;
  width: number;
  height: number;
  unit: string;
  omitted: { type: string; reason: string }[];
}
export function isDxfFile(name = '', mime = '') {
  return filePreviewKind(name, mime) === 'dxf';
}

/** Saved drawing cards use the order endpoint. An explicitly opened attachment
 * can also come from chat, a station, or a CORS-enabled file link. */
export async function loadDxfPreview(source: File | string, signal: AbortSignal, openedFile = false): Promise<DxfPreviewData> {
  signal.throwIfAborted();
  let bytes: Uint8Array;
  if (typeof source !== 'string') {
    if (source.size > DXF_PREVIEW_MAX_BYTES) throw new Error('limit');
    bytes = new Uint8Array(await source.arrayBuffer());
  } else {
    const url = new URL(source, location.href);
    const sameOrigin = url.origin === location.origin;
    const orderRoute = openedFile ? /\/api\/files\/[a-zA-Z0-9_-]+(?:\/download)?$/ : /^\/api\/files\/[a-zA-Z0-9_-]+(?:\/download)?$/;
    const orderFile = sameOrigin && orderRoute.test(url.pathname);
    const attachment = openedFile && sameOrigin && /\/api\/(?:chat\/attachments|station-attachments|toolkit\/assets\/[a-zA-Z0-9_-]+)\/[a-zA-Z0-9_-]+$/.test(url.pathname);
    const http = url.protocol === 'https:' || url.protocol === 'http:';
    if (url.username || url.password || !(sameOrigin && url.protocol === 'blob:' || http && (orderFile || openedFile))) throw new Error('source');
    const response = await fetch(url, { signal, cache: 'no-store', credentials: orderFile || attachment ? 'same-origin' : 'omit' });
    if (!response.ok) throw new Error('source');
    if (Number(response.headers.get('Content-Length')) > DXF_PREVIEW_MAX_BYTES) {
      await response.body?.cancel().catch(() => {});
      throw new Error('limit');
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error('source');
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > DXF_PREVIEW_MAX_BYTES) { await reader.cancel(); throw new Error('limit'); }
        chunks.push(chunk.value);
      }
    } finally { reader.releaseLock(); }
    bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  }
  signal.throwIfAborted();
  const [{ readCadDxf }, { DEFAULT_CAD_SETTINGS }, { curveBounds, curvePathData }, { decodeDxf }] = await Promise.all([
    import('$lib/components/canvas/cad-import'), import('$lib/components/canvas/cad-settings'),
    import('$lib/components/canvas/cad-curves'), import('$lib/components/canvas/cad-dxf-decode')
  ]);
  signal.throwIfAborted();
  const plan = readCadDxf(DEFAULT_CAD_SETTINGS, decodeDxf(bytes), { keepCoordinates: true });
  if (!plan.contours.length) throw new Error('unsupported');
  const bounds = curveBounds(plan.contours), padding = Math.max(bounds.w, bounds.h, 1) * 0.04;
  return {
    paths: plan.contours.map(contour => curvePathData([contour])),
    viewBox: `${bounds.x - padding} ${bounds.y - padding} ${Math.max(bounds.w, padding) + 2 * padding} ${Math.max(bounds.h, padding) + 2 * padding}`,
    width: plan.widthMm, height: plan.heightMm, unit: plan.sourceUnit,
    omitted: plan.omitted
  };
}
