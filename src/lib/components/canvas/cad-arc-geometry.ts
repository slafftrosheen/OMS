import type { CadPoint } from './cad-settings';

export interface CadArcGeometry {
  radius: number;
  radiusY?: number;
  startAngle: number;
  endAngle: number;
}

export const degreesToRadians = Math.PI / 180;
export const normalizeCadAngle = (degrees: number) => ((degrees % 360) + 360) % 360;

export function arcPoint(arc: CadArcGeometry, angle: number): CadPoint {
  return { x: arc.radius * Math.cos(angle * degreesToRadians),
    y: -(arc.radiusY ?? arc.radius) * Math.sin(angle * degreesToRadians) };
}

/** Endpoints and the actual projection extrema of the visible sweep. */
export function arcExtrema(arc: CadArcGeometry, rotation = 0): number[] {
  const { radius, startAngle, endAngle } = arc, ry = arc.radiusY ?? radius;
  const c = Math.cos(rotation), s = Math.sin(rotation);
  const x = Math.atan2(ry * s, radius * c) / degreesToRadians;
  const y = Math.atan2(-ry * c, radius * s) / degreesToRadians;
  const angles = [startAngle, endAngle];
  for (const candidate of [x, x + 180, y, y + 180]) {
    const delta = normalizeCadAngle(candidate - startAngle);
    if (delta <= endAngle - startAngle) angles.push(startAngle + delta);
  }
  return angles;
}

export function arcBearingSweep(arc: CadArcGeometry): number {
  const start = arcPoint(arc, arc.startAngle), end = arcPoint(arc, arc.endAngle);
  return normalizeCadAngle((Math.atan2(-end.y, end.x) - Math.atan2(-start.y, start.x)) / degreesToRadians);
}

/** Refine the closest point on the visible ellipse in its own coordinates. */
export function closestArcParameter(point: CadPoint, arc: CadArcGeometry): { angle: number; distance: number } {
  const steps = 48, step = (arc.endAngle - arc.startAngle) / steps;
  const distance = (angle: number) => {
    const candidate = arcPoint(arc, angle);
    return Math.hypot(candidate.x - point.x, candidate.y - point.y);
  };
  if ((arc.radiusY ?? arc.radius) === arc.radius) {
    const param = normalizeCadAngle(Math.atan2(-point.y, point.x) / degreesToRadians - arc.startAngle);
    if (param <= arc.endAngle - arc.startAngle) return { angle: arc.startAngle + param, distance: Math.abs(Math.hypot(point.x, point.y) - arc.radius) };
    const start = distance(arc.startAngle), end = distance(arc.endAngle);
    return start <= end ? { angle: arc.startAngle, distance: start } : { angle: arc.endAngle, distance: end };
  }
  let angle = arc.startAngle, best = distance(angle);
  for (let i = 1; i <= steps; i++) {
    const candidate = arc.startAngle + i * step, measured = distance(candidate);
    if (measured < best) { angle = candidate; best = measured; }
  }
  let lo = Math.max(arc.startAngle, angle - step), hi = Math.min(arc.endAngle, angle + step);
  for (let i = 0; i < 40; i++) {
    const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3;
    if (distance(a) < distance(b)) hi = b; else lo = a;
  }
  const refined = (lo + hi) / 2, delta = distance(refined);
  return delta < best ? { angle: refined, distance: delta } : { angle, distance: best };
}
