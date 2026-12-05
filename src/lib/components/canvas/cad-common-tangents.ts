import { DefaultColorStyle, type Editor, type TLShape } from '@tldraw/tldraw';
import { degreesToRadians, normalizeCadAngle } from './cad-arc-geometry';
import { arcContour, nodeAt } from './cad-curves';
import { CadOperationError, makeCadPlan } from './cad-plans';
import { validCadPoint, type CadPoint, type CadSettings } from './cad-settings';
import { isSnapEllipse, snapEllipseFrame } from './cad-snap-targets';
import { cadShapeHasCuttingClip } from './cad-vector-clip';
import { newCadOutlineMeta } from './drawing-outline-defaults';

export type CommonTangentFamily = 'all' | 'outer' | 'crossed';
export interface CircularTangentSource {
  center: CadPoint;
  radius: number;
  rotation: number;
  start: number;
  end: number;
}

function validSource({ center, radius, rotation, start, end }: CircularTangentSource) {
  return validCadPoint(center) && [radius, rotation, start, end].every(Number.isFinite) &&
    radius > 0 && end > start && end - start <= 360;
}

function onSweep(source: CircularTangentSource, normal: CadPoint) {
  const angle = (Math.atan2(-normal.y, normal.x) + source.rotation) / degreesToRadians;
  const delta = normalizeCadAngle(angle - source.start);
  return delta <= source.end - source.start + 1e-8 || 360 - delta <= 1e-8;
}

/** The two endpoints share a line normal. Reversing the second radius
 * gives the crossed family, with contact on opposite sides of the centres. */
export function commonCircularTangents(a: CircularTangentSource, b: CircularTangentSource, family: CommonTangentFamily = 'all') {
  if (!validSource(a) || !validSource(b) || !['all', 'outer', 'crossed'].includes(family)) return [];
  const dx = b.center.x - a.center.x, dy = b.center.y - a.center.y;
  const distance = Math.hypot(dx, dy), results: Array<[CadPoint, CadPoint]> = [];
  for (const sign of [1, -1]) {
    if (family === 'outer' && sign < 0 || family === 'crossed' && sign > 0) continue;
    const gap = a.radius - sign * b.radius;
    // At touching circles a common tangent may have just one contact point.
    // There is no finite segment to create from that branch.
    if (distance <= Math.abs(gap)) continue;
    const along = gap / distance;
    const across = Math.sqrt((distance - Math.abs(gap)) / distance * (1 + Math.abs(along)));
    const ux = dx / distance, uy = dy / distance;
    for (const side of [-1, 1]) {
      const normal = { x: along * ux - side * across * uy, y: along * uy + side * across * ux };
      const opposite = { x: sign * normal.x, y: sign * normal.y };
      if (!onSweep(a, normal) || !onSweep(b, opposite)) continue;
      const from = { x: a.center.x + a.radius * normal.x, y: a.center.y + a.radius * normal.y };
      const to = { x: b.center.x + b.radius * opposite.x, y: b.center.y + b.radius * opposite.y };
      if (validCadPoint(from) && validCadPoint(to) && Math.hypot(to.x - from.x, to.y - from.y) > 1e-6) results.push([from, to]);
    }
  }
  return results;
}

function readCircularSource(editor: Editor, shape: TLShape): CircularTangentSource {
  if (!isSnapEllipse(shape) || shape.opacity === 0 || cadShapeHasCuttingClip(shape) || editor.getShapeMask(shape.id))
    throw new CadOperationError('tangent-sources');
  const { center, rx, ry, rotation } = snapEllipseFrame(shape, editor.getShapePageTransform(shape));
  const props = shape.props as { startAngle?: number; endAngle?: number };
  const source = { center, radius: rx, rotation,
    start: shape.type === 'cad-arc' ? props.startAngle ?? NaN : 0,
    end: shape.type === 'cad-arc' ? props.endAngle ?? NaN : 360 };
  if (rx !== ry || !validSource(source)) throw new CadOperationError('tangent-sources');
  return source;
}

export function prepareCommonTangentPlan(editor: Editor, settings: CadSettings, shapes: TLShape[], family: CommonTangentFamily) {
  if (shapes.length !== 2) throw new CadOperationError('tangent-sources');
  const [a, b] = shapes.map(shape => readCircularSource(editor, shape));
  const segments = commonCircularTangents(a, b, family);
  if (!segments.length) throw new CadOperationError('tangent-empty');
  const contours = segments.map(points => ({ closed: false, nodes: points.map(nodeAt) }));
  const context = [a, b].map(({ center, radius, rotation, start, end }) =>
    arcContour(center.x, center.y, radius, radius, rotation - start * degreesToRadians,
      (start - end) * degreesToRadians, Math.PI / 4, end - start === 360));
  const color = editor.getStyleForNextShape?.(DefaultColorStyle) ?? 'black';
  return makeCadPlan(editor, settings, contours, {
    sourceIds: shapes.map(shape => shape.id), name: 'Common tangent', reviewContext: context,
    shapes: segments.map(([from, to]) => {
      const x = (from.x + to.x) / 2, y = (from.y + to.y) / 2;
      return { type: 'cad-path', x, y, props: { closed: false, color,
        points: [{ x: from.x - x, y: from.y - y }, { x: to.x - x, y: to.y - y }] },
        meta: newCadOutlineMeta(editor, settings) };
    }),
  });
}
