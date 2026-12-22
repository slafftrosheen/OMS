import type { Editor } from '@tldraw/tldraw';
import { CadOperationError, cadRevision } from './cad-plans';
import { canWriteCadSnapSettings } from './cad-snap-settings';
import { arrangementRoots, arrangementSelection, arrangementPlacements, applyArrangementTranslations } from './drawing-arrange';
import { transformAnchorPoint, type TransformAnchor } from './drawing-transform';

export type SwapOptions = { axis: 'both' | 'x' | 'y'; anchor: TransformAnchor };

/** Translate the two independent roots by opposite page-space vectors. A
 * shared reference point makes a second swap restore differently sized art. */
export function prepareSwapPlan(editor: Editor, options: SwapOptions) {
  if (!options || !['both', 'x', 'y'].includes(options.axis)) throw new CadOperationError('invalid');
  if (arrangementRoots(editor).length !== 2) throw new CadOperationError('selection');
  if (!canWriteCadSnapSettings(editor) || editor.getEditingShapeId?.()) throw new CadOperationError('busy');
  const items = arrangementSelection(editor);
  const sources = items.map(({ id, bounds }) => ({
    id, bounds: { x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h },
    point: transformAnchorPoint(bounds, options.anchor)
  }));
  const [a, b] = sources;
  const dx = options.axis === 'y' ? 0 : b.point.x - a.point.x;
  const dy = options.axis === 'x' ? 0 : b.point.y - a.point.y;
  if (Math.hypot(dx, dy) <= 1e-7) throw new CadOperationError('coincident');
  const placements = arrangementPlacements(editor, items, new Map([
    [a.id, { x: dx, y: dy }], [b.id, { x: -dx, y: -dy }]
  ]));
  return { revision: cadRevision(editor), swap: { ...options }, placements, moved: 2, sources };
}

export type SwapPlan = ReturnType<typeof prepareSwapPlan>;

export function applySwapPlan(editor: Editor, plan: SwapPlan): boolean {
  if (!plan || !canWriteCadSnapSettings(editor) || editor.getEditingShapeId?.()) return false;
  return applyArrangementTranslations(editor, plan.revision, () => {
    const fresh = prepareSwapPlan(editor, plan.swap);
    if (JSON.stringify(fresh.placements) !== JSON.stringify(plan.placements)) throw new CadOperationError('stale');
    return fresh;
  });
}
