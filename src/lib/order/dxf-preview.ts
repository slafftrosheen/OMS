import { filePreviewKind } from '../files/file-preview';
import { readPreviewBlob } from '../files/preview-source';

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
  const blob = await readPreviewBlob(source, DXF_PREVIEW_MAX_BYTES, signal, openedFile);
  const bytes = new Uint8Array(await blob.arrayBuffer());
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
