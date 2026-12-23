import { drawingSaveBudget } from './drawing-budget';
import { createShapeId, type Editor } from '@tldraw/tldraw';
import { dimensionCreationInsideLimits, dimensionCreationMatches, type DimensionCreationRequest } from './cad-dimension-creation';
import { dimensionCreationStyle } from './cad-dimension-defaults';
import { CAD_DIMENSION_SOURCE_LIMIT, dimensionSources, makeDimensionLink, resolveDimensionLink, type CadDimensionLink } from './cad-dimension-links';
import { CAD_MAX_COORDINATE, readCadSettings, unitLengthToCanvas, validateCadSettings, type CadSettings } from './cad-settings';
import { canWriteCadSnapSettings } from './cad-snap-settings';
import { drawingTransaction } from './drawing-commands';
import { captureToolkitControls } from './toolkit-controls';

const placements = {
  bottomLeft: ['bottom', 'left'], bottomRight: ['bottom', 'right'],
  topLeft: ['top', 'left'], topRight: ['top', 'right'],
  allSides: ['bottom', 'left', 'top', 'right'],
} as const;
export type DimensionPlacement = keyof typeof placements;
export const DIMENSION_PLACEMENTS = Object.keys(placements) as DimensionPlacement[];

export function validDimensionGap(value: number, settings: CadSettings) {
  const gap = unitLengthToCanvas(value, settings);
  return Number.isFinite(gap) && gap >= 0 && gap <= CAD_MAX_COORDINATE;
}

/** Measure the complete selection in page space. A gap overrides only this
 * set, in drawing units. The side determines the sign of the normal offset. */
export function createCadDimensionSet(editor: Editor, settings: CadSettings, placement: DimensionPlacement,
  linked = true, gap?: number): boolean {
  const pageId = editor.getCurrentPageId(), ids = [...editor.getSelectedShapeIds()];
  if (!DIMENSION_PLACEMENTS.includes(placement) || !validateCadSettings(settings) ||
      gap !== undefined && !validDimensionGap(gap, settings)) return false;
  const sides = placements[placement];
  const permitted = () => editor.getCurrentPageId() === pageId && canWriteCadSnapSettings(editor) &&
    captureToolkitControls(editor).canEditSelection && JSON.stringify(ids) === JSON.stringify(editor.getSelectedShapeIds()) &&
    editor.getCurrentPageShapeIds().size + sides.length <= editor.options.maxShapesPerPage;
  const current = readCadSettings(editor);
  if (!current || current.unit !== settings.unit || current.scale !== settings.scale || !permitted() ||
      editor.getSelectedShapes().some(shape => shape.type === 'cad-dimension')) return false;
  const sources = dimensionSources(editor, ids);
  if (!sources.length || linked && sources.length > CAD_DIMENSION_SOURCE_LIMIT ||
      sources.some(shape => ['order-details', 'order-address', 'profile-7st'].includes(shape.type))) return false;
  const style = dimensionCreationStyle(editor);
  if (!style) return false;
  const distance = gap === undefined ? Math.abs(style.offset) : unitLengthToCanvas(gap, current);
  const plan: Array<{ shape: DimensionCreationRequest; link: CadDimensionLink; points: NonNullable<ReturnType<typeof resolveDimensionLink>> }> = [];
  for (const side of sides) {
    const horizontal = side === 'bottom' || side === 'top';
    const link = makeDimensionLink(sources, horizontal ? 'horizontal' : 'vertical');
    if (side === 'top' || side === 'right') link.oppositeEdge = true;
    const points = resolveDimensionLink(editor, link, pageId);
    if (!points) return false;
    const { start, end } = points;
    const offset = side === 'top' || side === 'left' ? -distance : distance;
    const shape = { id: createShapeId(), parentId: pageId, type: 'cad-dimension' as const, x: start.x, y: start.y,
      props: { ...style, offset, endX: end.x - start.x, endY: end.y - start.y, color: 'blue' as const,
        ...(linked ? { link } : {}) } };
    if (!dimensionCreationInsideLimits(editor, shape)) return false;
    plan.push({ shape, link, points });
  }
  return drawingTransaction(editor, () => {
    if (!permitted()) throw new Error('Dimension set is no longer available');
    for (const { shape } of plan) editor.createShape(shape);
    for (const { shape, link, points } of plan) {
      if (!dimensionCreationMatches(editor, shape) ||
          JSON.stringify(resolveDimensionLink(editor, link, pageId)) !== JSON.stringify(points))
        throw new Error('Dimension set was refused or changed');
    }
    if (editor.store && JSON.stringify(editor.store.getStoreSnapshot()).length > drawingSaveBudget(editor))
      throw new Error('Drawing payload limit');
    editor.setSelectedShapes(plan.map(({ shape }) => shape.id));
  });
}
