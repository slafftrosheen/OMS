import type { Editor } from '@tldraw/tldraw';
import { findCadSnap, type CadSnapResult } from './cad-snap';
import { validCadPoint, type CadPoint } from './cad-settings';
import { drawingGuideLine, projectToDrawingGuide, type DrawingGuideGeometry } from './drawing-guides';

/** The grabbed part of the line is the snap reference. An angled guide's pivot
 * may be far from the pointer; snapping that pivot would make the line jump. */
export function snapDrawingGuideToObjects(
  editor: Editor, geometry: DrawingGuideGeometry, pointer: CadPoint, enabled: boolean, rotate = false,
): { geometry: DrawingGuideGeometry; snap: CadSnapResult } | null {
  if (!enabled || !validCadPoint(pointer)) return null;
  const query = rotate ? pointer : projectToDrawingGuide(geometry, pointer);
  const anchor = rotate && geometry.axis === 'angle' ? geometry.pivot : null;
  const snap = findCadSnap(editor, query, null, anchor, {
    enabled, includeEdgeAngle: !rotate && geometry.axis === 'angle',
    guideNormal: rotate ? undefined : drawingGuideLine(geometry).normal,
    settings: { guidelines: false, page: false, grid: false },
  });
  if (!snap) return null;
  if (geometry.axis !== 'angle') {
    return { geometry: { axis: geometry.axis, position: snap.point[geometry.axis] }, snap };
  }
  if (rotate) {
    const dx = snap.point.x - geometry.pivot.x, dy = snap.point.y - geometry.pivot.y;
    if (Math.hypot(dx, dy) * editor.getZoomLevel() < 5) return null;
    return { geometry: { ...geometry, angle: Math.atan2(-dy, dx) * 180 / Math.PI }, snap };
  }
  // Capture an almost parallel straight edge in either drawing direction.
  // Rotate about the grabbed point so a distant pivot cannot pull the line away.
  if (snap.edgeAngle !== undefined) {
    const delta = ((snap.edgeAngle - geometry.angle) % 180 + 270) % 180 - 90;
    if (Math.abs(delta) <= 3) {
      const aligned = { ...geometry, pivot: snap.point, angle: geometry.angle + delta };
      const pivot = projectToDrawingGuide(aligned, geometry.pivot);
      return validCadPoint(pivot) ? { geometry: { ...aligned, pivot }, snap } : null;
    }
  }
  const { point, normal } = drawingGuideLine(geometry);
  const offset = (snap.point.x - point.x) * normal.x + (snap.point.y - point.y) * normal.y;
  const pivot = { x: point.x + offset * normal.x, y: point.y + offset * normal.y };
  return validCadPoint(pivot) ? { geometry: { ...geometry, pivot }, snap } : null;
}
