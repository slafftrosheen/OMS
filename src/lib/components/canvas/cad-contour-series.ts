import type { Editor, TLShape } from '@tldraw/tldraw';
import { CAD_PLAN_GEOMETRY_LIMITS, validContours, type CadContour } from './cad-curves';
import { CadOperationError, makeCadPlan, type CadPlannedShape } from './cad-plans';
import { unitMm, type CadSettings } from './cad-settings';
import { sourceCurveResult } from './cad-source-result';
import { paintMetadata } from './cad-vector';
import { newCadOutlinePaint } from './drawing-outline-defaults';

export const MAX_CONTOUR_STEPS = 64;
export interface ContourSeriesOptions {
  side: 'outside' | 'inside' | 'both' | 'center';
  steps: number;
  distance: 'step' | 'total';
  group: boolean;
}

export function contourSpacingMm(amount: number, settings: CadSettings, options: ContourSeriesOptions) {
  const { side, steps, distance } = options;
  if (!['outside', 'inside', 'both', 'center'].includes(side) || !['step', 'total'].includes(distance) ||
      !Number.isInteger(steps) || steps < 1 || steps > MAX_CONTOUR_STEPS || typeof options.group !== 'boolean' ||
      (side === 'center' && distance !== 'step')) throw new CadOperationError('geometry');
  const step = amount * unitMm(settings.unit) / (distance === 'total' ? steps : 1);
  // Stay above the clipping grid and reject duplicate distances before construction.
  if (!Number.isFinite(step) || step < .001 || step * (side === 'center' ? 1 : steps) > 100_000)
    throw new CadOperationError('series-spacing');
  return step;
}

type Step = { contours: CadContour[]; shape?: CadPlannedShape };

/** A null step means an empty inward offset. All distances refer to the
 * original source. Never feed an approximated contour into the next step. */
export function prepareContourSeries(
  editor: Editor, settings: CadSettings, sources: TLShape[], context: CadContour[],
  options: ContourSeriesOptions, stepMm: number, at: (signedMm: number) => Step | null,
  approximated = false
) {
  if (!validContours(context, CAD_PLAN_GEOMETRY_LIMITS)) throw new CadOperationError('limit');
  const reference = sources.at(-1)!;
  const { side, steps, group } = options, center = side === 'center';
  const signs = side === 'both' ? [1, -1] : [side === 'outside' ? 1 : -1];
  const shapes: CadPlannedShape[] = [], contours: CadContour[] = [];
  const outline = newCadOutlinePaint(editor, settings), paint = paintMetadata(outline);
  const warnings = new Set<string>(approximated ? ['curves-approximated'] : []);
  const layer = reference.meta.omsProductionLayer;
  let nodes = 0;
  // The extra probe distinguishes a finished inward series from silent truncation.
  stepsLoop: for (let i = 1; i <= (center ? MAX_CONTOUR_STEPS + 1 : steps); i++) {
    for (const sign of signs) {
      const distance = sign * stepMm * i;
      const result = at(distance);
      if (!result?.contours.length) {
        if (center && shapes.length) break stepsLoop;
        throw new CadOperationError('offset-collapse');
      }
      if (i > MAX_CONTOUR_STEPS || Math.abs(distance) > 100_000) throw new CadOperationError('series-limit');
      const rings = result.contours;
      nodes += rings.reduce((sum, ring) => sum + ring.nodes.length, 0);
      if (nodes > CAD_PLAN_GEOMETRY_LIMITS.maxNodes || contours.length + rings.length > CAD_PLAN_GEOMETRY_LIMITS.maxContours ||
          !validContours(rings)) throw new CadOperationError('limit');
      if (rings.length !== context.length) warnings.add('series-topology');
      const shape = result.shape ?? sourceCurveResult(editor, reference, rings, 'nonzero', outline);
      // Placement is shared by the series. Do not copy source-specific links,
      // names, material fills or parametric shape metadata into the cut paths.
      delete shape.aboveSourceId;
      shape.opacity = 1;
      shape.meta = { omsObjectName: `Contour ${sign > 0 ? '+' : '−'}${i}`, omsVectorPaint: paint,
        ...(typeof layer === 'string' ? { omsProductionLayer: layer } : {}) };
      shapes.push(shape);
      contours.push(...rings);
    }
  }
  return makeCadPlan(editor, settings, contours, {
    name: 'Contours', sourceIds: sources.map(s => s.id), shapes, reviewContext: context,
    placement: { parentId: reference.parentId, aboveId: reference.id },
    groupResult: group && shapes.length > 1, warnings: [...warnings]
  });
}
