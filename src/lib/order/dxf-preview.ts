import { filePreviewKind } from '../files/file-preview';
import { readPreviewBlob } from '../files/preview-source';
import { finishDxfWorkAsync } from '../components/canvas/cad-dxf-work';
import type { DxfDrawing } from '../components/canvas/cad-import';

export const DXF_PREVIEW_MAX_BYTES = 8 * 1024 * 1024;
export interface DxfPreviewData {
  paths: { d: string; fill: string; stroke: string; strokeWidth: number; fillRule: 'evenodd' | 'nonzero' }[];
  substitutedFont: boolean;
  viewBox: [number, number, number, number];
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
  const [{ readCadDxfAsync }, { DEFAULT_CAD_SETTINGS }, { curveBounds, curvePathData }, { decodeDxfAsync, dxfContainsText }] = await Promise.all([
    import('$lib/components/canvas/cad-import'), import('$lib/components/canvas/cad-settings'),
    import('$lib/components/canvas/cad-curves'), import('$lib/components/canvas/cad-dxf-decode')
  ]);
  signal.throwIfAborted();
  const text = await decodeDxfAsync(bytes, signal);
  // Only drawings with lettering need the same fallback font as editable imports.
  let font;
  if (dxfContainsText(text)) {
    const { getCadFont } = await import('$lib/components/canvas/cad-text');
    font = await getCadFont('sans').catch(() => undefined);
    signal.throwIfAborted();
  }
  const plan = await readCadDxfAsync(DEFAULT_CAD_SETTINGS, text, { keepCoordinates: true, font }, signal);
  return finishDxfWorkAsync(buildPreviewPaths(plan, curveBounds, curvePathData), signal);
}

function* buildPreviewPaths(
  plan: DxfDrawing,
  curveBounds: typeof import('../components/canvas/cad-curves').curveBounds,
  curvePathData: typeof import('../components/canvas/cad-curves').curvePathData
): Generator<void, DxfPreviewData> {
  if (!plan.contours.length) throw new Error('unsupported');
  const bounds = curveBounds(plan.contours);
  let maxWidth = 0;
  const paths: DxfPreviewData['paths'] = [];
  let firstContour = 0;
  for (const [index, shape] of plan.shapes.entries()) {
    if (index % 8 === 0) yield;
    // The reader emits contours in entity order. Béziers may have several
    // contours (hatch islands and glyph counters). Analytic arcs have one.
    const count = Array.isArray(shape.props.contours) ? shape.props.contours.length : 1;
    const d = curvePathData(plan.contours.slice(firstContour, firstContour + count));
    firstContour += count;
    const paint = shape.meta?.omsVectorPaint;
    const stroke = paint?.stroke ?? '#000000', fill = paint?.fill ?? 'none';
    // Zero keeps a device hairline visible at any fit or zoom.
    const strokeWidth = stroke === 'none' || paint?.hairline ? 0 : paint?.strokeWidth ?? 1;
    maxWidth = Math.max(maxWidth, strokeWidth);
    const previous = paths.at(-1);
    if (fill === 'none' && previous?.fill === 'none' && previous.stroke === stroke && previous.strokeWidth === strokeWidth) {
      previous.d += ' ' + d;
    } else {
      paths.push({ d, fill, stroke, strokeWidth, fillRule: shape.props.fillRule === 'nonzero' ? 'nonzero' : 'evenodd' });
    }
  }
  const padding = Math.max(bounds.w, bounds.h, 1) * 0.04 + maxWidth / 2;
  return {
    paths,
    substitutedFont: plan.warnings.includes('import-font-substitution'),
    viewBox: [bounds.x - padding, bounds.y - padding, Math.max(bounds.w, padding) + 2 * padding, Math.max(bounds.h, padding) + 2 * padding],
    width: plan.widthMm, height: plan.heightMm, unit: plan.sourceUnit,
    omitted: plan.omitted
  };
}
