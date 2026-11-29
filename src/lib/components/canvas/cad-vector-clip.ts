import type { TLShape } from '@tldraw/tldraw';
import { rectangularClipContainsBounds } from './cad-appearance';
import { validVectorPaint } from './cad-paint';
import { curveBounds, validContours, type CadContour } from './cad-curves';

const clippingByProps = new WeakMap<TLShape['props'], { paint: unknown; clipped: boolean }>();

/** A page-sized rectangular clip often accompanies a PDF/EPS import.
 * Its centerline is intact only when every clip contains the artwork. */
export function cadShapeHasCuttingClip(shape: TLShape): boolean {
  const paint = shape.meta.omsVectorPaint;
  if (!(paint as { clips?: unknown[] })?.clips?.length) return false;
  if (shape.type !== 'cad-bezier') return true;
  // Paint clips and Bézier coordinates are in the same local space. Translation,
  // rotation and camera changes retain the immutable props and paint records.
  const cached = clippingByProps.get(shape.props);
  if (cached && cached.paint === paint) return cached.clipped;
  const contours = (shape.props as { contours?: CadContour[] }).contours;
  let clipped = true;
  if (contours && validVectorPaint(paint) && validContours(contours)) {
    const bounds = curveBounds(contours);
    clipped = !paint.clips!.every(clip => rectangularClipContainsBounds(clip, bounds));
  }
  clippingByProps.set(shape.props, { paint, clipped });
  return clipped;
}
