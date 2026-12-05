import type { CadPoint } from './cad-settings';

export interface DxfEllipseGeometry {
  center: CadPoint;
  major: CadPoint;
  ratio: number;
  /** Radians measured from the major-axis vector, increasing in CAD coordinates. */
  interval?: [start: number, end: number];
}

export const ellipseTurn = 2 * Math.PI;
export function wrapEllipseParameter(radians: number): number {
  const offset = radians % ellipseTurn;
  return offset < 0 ? ellipseTurn + offset : offset;
}

export function dxfEllipsePoint({ center, major, ratio }: DxfEllipseGeometry, parameter: number): CadPoint {
  const c = Math.cos(parameter), s = Math.sin(parameter) * ratio;
  return { x: center.x + major.x * c - major.y * s, y: center.y + major.y * c + major.x * s };
}

export function dxfEllipseBounds(ellipse: DxfEllipseGeometry) {
  const { major, ratio, center, interval } = ellipse;
  if (!interval) {
    const dx = Math.hypot(major.x, major.y * ratio), dy = Math.hypot(major.y, major.x * ratio);
    return { minX: center.x - dx, minY: center.y - dy, maxX: center.x + dx, maxY: center.y + dy };
  }
  const [start, end] = interval, sweep = wrapEllipseParameter(end - start);
  const x = Math.atan2(-major.y * ratio, major.x), y = Math.atan2(major.x * ratio, major.y);
  const points = [start, end, ...[x, x + Math.PI, y, y + Math.PI].filter(t => wrapEllipseParameter(t - start) <= sweep)]
    .map(t => dxfEllipsePoint(ellipse, t));
  return { minX: Math.min(...points.map(p => p.x)), minY: Math.min(...points.map(p => p.y)),
    maxX: Math.max(...points.map(p => p.x)), maxY: Math.max(...points.map(p => p.y)) };
}
