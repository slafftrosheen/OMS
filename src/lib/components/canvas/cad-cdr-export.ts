import type { Editor } from '@tldraw/tldraw';
import { curveBounds, mapContours } from './cad-curves';
import { rectangularClipContainsBounds } from './cad-appearance';
import { getPrintInk } from './cad-print-ink';
import { compatibleEvenOddFill } from './cad-selection-area';
import { cadPaintHasFill, cadPaintHasStroke } from './cad-shape-appearance';
import type { CadSettings } from './cad-settings';
import { prepareVectorExport } from './cad-vector-export';
import { VECTOR_DEFAULT_PAINT, type VectorPath } from './cad-paint';
import { buildNativeCdr, type NativeCdrPath } from './cad-native-cdr';
import { drawingObjectName } from './drawing-operations';
import { readDrawingPageSize } from './drawing-pages';

const mmPerPoint = 25.4 / 72;
export type CdrOmission = 'object' | 'clipped' | 'appearance' | 'winding' | 'spot';
type Box = { x: number; y: number; w: number; h: number };
type PathResult = { path: NativeCdrPath; bounds: Box } | { reason: CdrOmission };

function cdrPath(vector: VectorPath, windingBudget: { remaining: number }): PathResult {
  const { paint } = vector, fill = cadPaintHasFill(paint), stroke = cadPaintHasStroke(paint);
  const fillInk = fill && getPrintInk(paint, 'fill'), strokeInk = stroke && getPrintInk(paint, 'stroke');
  if ((fillInk && fillInk.kind === 'spot') || (strokeInk && strokeInk.kind === 'spot')) return { reason: 'spot' };
  const hasJoins = vector.contours.some(c => c.closed || c.nodes.length > 2);
  if ((fillInk && fillInk.overprint) || (strokeInk && strokeInk.overprint) ||
      paint.raster || paint.gradient || (fill && paint.fillOpacity !== 1) ||
      (stroke && (paint.strokeOpacity !== 1 || paint.dash.length ||
        hasJoins && paint.lineJoin === 'miter' && paint.miterLimit !== VECTOR_DEFAULT_PAINT.miterLimit)) ||
      (fill && vector.contours.some(contour => !contour.closed))) return { reason: 'appearance' };

  const geometry = curveBounds(vector.contours);
  const reach = stroke ? paint.strokeWidth / 2 * Math.max(paint.lineCap === 'square' ? Math.SQRT2 : 1,
    hasJoins && paint.lineJoin === 'miter' ? paint.miterLimit : 1) : 0;
  if (paint.clips?.some(clip => !rectangularClipContainsBounds(clip, geometry, reach))) return { reason: 'clipped' };
  const contours = mapContours(vector.contours, p => ({ x: p.x * mmPerPoint, y: p.y * mmPerPoint }));
  if (fill && vector.fillRule === 'nonzero' && !compatibleEvenOddFill(contours, windingBudget)) return { reason: 'winding' };
  const bounds = { x: (geometry.x - reach) * mmPerPoint, y: (geometry.y - reach) * mmPerPoint,
    w: (geometry.w + 2 * reach) * mmPerPoint, h: (geometry.h + 2 * reach) * mmPerPoint };
  return {
    bounds, path: { contours, fill: fill ? paint.fill : 'none', stroke: stroke ? paint.stroke : 'none',
      strokeWidthMm: stroke && !paint.hairline ? paint.strokeWidth * mmPerPoint : 0,
      lineCap: paint.lineCap, lineJoin: paint.lineJoin,
      ...(fillInk && fillInk.kind === 'process' ? { fillCmyk: fillInk } : {}),
      ...(strokeInk && strokeInk.kind === 'process' ? { strokeCmyk: strokeInk } : {}) },
  };
}

export function prepareNativeCdrExport(editor: Editor, settings: CadSettings, scope: 'selected' | 'all') {
  // Use the same physical geometry, stacking order, shape masks and inherited
  // opacity as the PDF publisher. Raster assets never need to be fetched here.
  const vector = prepareVectorExport(editor, settings, scope, 'pdf', true);
  const omitted: { name: string; reason: CdrOmission }[] = vector.omitted.map(name => ({ name, reason: 'object' }));
  const paths: NativeCdrPath[] = [];
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  const windingBudget = { remaining: 80000 };
  for (const [i, path] of vector.paths.entries()) {
    const converted = cdrPath(path, windingBudget);
    if ('reason' in converted) {
      const shape = editor.getShape(vector.sourceIds[i]);
      omitted.push({ name: shape ? drawingObjectName(shape) : String(i + 1), reason: converted.reason });
      continue;
    }
    const { bounds } = converted;
    left = Math.min(left, bounds.x); top = Math.min(top, bounds.y);
    right = Math.max(right, bounds.x + bounds.w); bottom = Math.max(bottom, bounds.y + bounds.h);
    paths.push(converted.path);
  }
  const stock = scope === 'all' && readDrawingPageSize(editor);
  const sheet = stock || { widthMm: paths.length ? Math.max(1, right - left) : 0, heightMm: paths.length ? Math.max(1, bottom - top) : 0 };
  if (!stock) for (const path of paths) {
    path.contours = mapContours(path.contours, p => ({ x: p.x - left, y: p.y - top }));
  }
  const bytes = paths.length ? buildNativeCdr({ ...sheet, paths }) : undefined;
  return { ...sheet, count: paths.length, omitted, bytes, revision: vector.revision };
}
