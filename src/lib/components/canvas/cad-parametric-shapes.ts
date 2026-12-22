import type { Editor } from '@tldraw/tldraw';
import { spiralContour, type SpiralOptions } from './cad-spiral';
import { regularPolygon, cornerContour } from './cad-corners';
import { NODE_FILLET_TOLERANCE_MM } from './cad-node-corners';
import { mapContours, nodeAt, type CadContour } from './cad-curves';
import { cadPointToCanvas, unitMm, validateCadSettings, type CadSettings } from './cad-settings';
import { CadOperationError } from './cad-plans';
import { makeNewCadShapePlan } from './drawing-outline-defaults';

export const ARROW_DIRECTIONS = ['right', 'left', 'up', 'down', 'horizontal', 'vertical'] as const;
export type ArrowDirection = typeof ARROW_DIRECTIONS[number];
export const verticalArrow = (direction: ArrowDirection) => ['up', 'down', 'vertical'].includes(direction);

interface ShapeFrame {
  width: number; height: number; centerX: number; centerY: number; rotation: number;
}
interface BlockArrow extends ShapeFrame {
  kind: 'block-arrow'; direction: ArrowDirection; shaftWidth: number; headLength: number; corner: 'sharp';
}
interface PolygonShape extends ShapeFrame {
  kind: 'polygon' | 'star' | 'complex-star'; points: number; step: number; innerRatio: number;
  corner: 'sharp' | 'fillet' | 'chamfer'; cornerSize: number;
}
type Spiral = ShapeFrame & SpiralOptions & { kind: 'spiral'; corner: 'sharp' };
export type ParametricShapeOptions = PolygonShape | BlockArrow | Spiral;
export type ParametricShapeKind = ParametricShapeOptions['kind'];

/** Build one clockwise cut path in CAD coordinates. Opposing heads share the
 * same shaft edges, with no overlapping segments at the shoulder or centre. */
function blockArrow({ width, height, direction, shaftWidth, headLength, corner }: BlockArrow): CadContour {
  const vertical = verticalArrow(direction), double = direction === 'horizontal' || direction === 'vertical';
  const length = vertical ? height : width, span = vertical ? width : height;
  if (!ARROW_DIRECTIONS.includes(direction) || corner !== 'sharp' ||
      !Number.isFinite(shaftWidth) || !Number.isFinite(headLength) ||
      shaftWidth <= 0 || shaftWidth >= span || headLength <= 0 || headLength * (double ? 2 : 1) >= length)
    throw new CadOperationError('shape-arrow');

  const tip = length / 2, shoulder = tip - headLength, wing = span / 2, stem = shaftWidth / 2;
  const edge = double ? -shoulder : -tip;
  const vertices = [
    [tip, 0], [shoulder, -wing], [shoulder, -stem], [edge, -stem],
    ...(double ? [[edge, -wing], [-tip, 0], [edge, wing]] : []),
    [edge, stem], [shoulder, stem], [shoulder, wing]
  ];
  const sign = direction === 'left' || direction === 'down' ? -1 : 1;
  return { closed: true, nodes: vertices.map(([x, y]) =>
    nodeAt(vertical ? { x: -sign * y, y: sign * x } : { x: sign * x, y: sign * y })) };
}

/** Width/height describe the outer ellipse before rotation/corner finishing.
 * Coordinates and corner size are in document units, angles are CAD Y-up.
 * Complex-star cycles visit every vertex once, including disconnected cycles
 * when point count and skip step have a common divisor (six/2 = two triangles). */
function polygonContours(options: PolygonShape, tolerance: number): CadContour[] {
  const { kind, points, step, innerRatio, width, height, corner, cornerSize } = options;
  if (!['polygon', 'star', 'complex-star'].includes(kind) || !Number.isInteger(points) || points < 3 || points > 64 ||
      !['sharp', 'fillet', 'chamfer'].includes(corner)) throw new CadOperationError('shape-input');
  if (kind === 'star' && (!Number.isFinite(innerRatio) || innerRatio < 0.1 || innerRatio >= 1)) throw new CadOperationError('shape-ratio');
  if (kind === 'complex-star' && (!Number.isInteger(step) || step < 2 || step > Math.floor((points - 1) / 2))) throw new CadOperationError('shape-step');
  if (corner !== 'sharp' && (kind !== 'polygon' || !Number.isFinite(cornerSize) || cornerSize <= 0)) throw new CadOperationError('shape-corner');
  // regularPolygon starts at the top in canvas space. Flip Y once so every
  // option here uses the shared CAD convention before cadPointToCanvas.
  const source = regularPolygon(points, 1, 0, kind === 'star' ? innerRatio : 1);
  const scaled = mapContours([source], p => ({ x: p.x * width, y: -p.y * height }))[0];
  let contours: CadContour[] = [scaled];
  if (kind === 'complex-star') {
    const visited = new Set<number>(); contours = [];
    for (let first = 0; first < points; first++) {
      if (visited.has(first)) continue;
      const nodes = []; let index = first;
      do { visited.add(index); nodes.push(nodeAt(scaled.nodes[index])); index = (index + step) % points; } while (index !== first);
      contours.push({ closed: true, nodes });
    }
  } else if (corner !== 'sharp') contours = [cornerContour(scaled, cornerSize, corner, cornerSize, tolerance)];
  return contours;
}

export function parametricShapeContours(options: ParametricShapeOptions, tolerance = NODE_FILLET_TOLERANCE_MM): CadContour[] {
  const { width, height, centerX, centerY, rotation } = options;
  if (![width, height, centerX, centerY, rotation].every(Number.isFinite) || width <= 0 || height <= 0 || Math.abs(rotation) > 360)
    throw new CadOperationError(options.kind === 'block-arrow' ? 'shape-arrow' : 'shape-input');
  const contours = options.kind === 'spiral' ? [spiralContour(options, tolerance)]
    : options.kind === 'block-arrow' ? [blockArrow(options)] : polygonContours(options, tolerance);
  const a = rotation * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return mapContours(contours, p => ({ x: centerX + p.x * c - p.y * s, y: centerY + p.x * s + p.y * c }));
}

export function prepareParametricShape(editor: Editor, settings: CadSettings, options: ParametricShapeOptions) {
  if (!validateCadSettings(settings) || Math.max(options.width, options.height) * unitMm(settings.unit) > 1_000_000)
    throw new CadOperationError('shape-input');
  const contours = mapContours(parametricShapeContours(options, NODE_FILLET_TOLERANCE_MM / unitMm(settings.unit)), p => cadPointToCanvas(p, settings));
  // Reject dimensions that collapse to coincident vertices at the requested
  // scale or position, before submitting the plan to the editor.
  if (options.kind === 'block-arrow' && contours[0].nodes.some((p, i, nodes) => {
    const next = nodes[(i + 1) % nodes.length];
    return Math.hypot(next.x - p.x, next.y - p.y) < 1e-8;
  })) throw new CadOperationError('shape-arrow');
  if (options.kind === 'spiral' && contours[0].nodes.some((p, i, nodes) =>
    i > 0 && Math.hypot(p.x - nodes[i - 1].x, p.y - nodes[i - 1].y) <= 1e-8))
    throw new CadOperationError('spiral-limit');
  const name = { spiral: 'Spiral', polygon: 'Polygon', star: 'Star', 'complex-star': 'Complex star', 'block-arrow': 'Block arrow' }[options.kind];
  return makeNewCadShapePlan(editor, settings, contours, name);
}
