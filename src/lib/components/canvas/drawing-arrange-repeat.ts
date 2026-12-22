import type { Editor, TLPageId } from '@tldraw/tldraw';
import type { enArrange } from './arrange-copy';
import { assertCadEditable } from './cad-plans';
import { canvasLengthToUnit, type CadSettings } from './cad-settings';
import { arrangementRoots, type ArrangeOptions, type ArrangePlan } from './drawing-arrange';
import { drawingPageBounds } from './drawing-pages';

export interface ArrangeRepeat {
  pageId: TLPageId;
  options: Exclude<ArrangeOptions, { kind: 'align-guide' }>;
}

/** Retain the completed docker operation only. Reusing placements or a revision
 * would replay the old selection and the old page geometry. */
export function rememberArrangement(editor: Editor, plan: ArrangePlan): ArrangeRepeat | null {
  const { options } = plan;
  if (!plan.moved || options.kind === 'align-guide' ||
      (options.kind === 'align' && typeof options.reference === 'object')) return null;
  return { pageId: editor.getCurrentPageId(), options: structuredClone(options) };
}

/** Keep menu checks cheap. prepareArrangePlan validates the current geometry
 * and bindings at execution time, including angled support and page overflow. */
export function canRepeatArrangement(editor: Editor, { pageId, options }: ArrangeRepeat): boolean {
  if (pageId !== editor.getCurrentPageId() || editor.getInstanceState().isReadonly) return false;
  const roots = arrangementRoots(editor);
  const pageAlign = options.kind === 'center-page' || (options.kind === 'align' && options.reference === 'page');
  const minimum = pageAlign ? 1 : options.kind === 'distribute' ? 3 : 2;
  if (roots.length < minimum || roots.length > 500 || roots.some(id => editor.getAncestorPageId(id) !== pageId)) return false;
  if ((pageAlign || options.kind === 'page-gaps') && !drawingPageBounds(editor)) return false;
  // A named key stays fixed. Never substitute a different object after selection changes.
  if (options.kind === 'align' && options.reference !== 'page' && options.reference !== 'last' &&
      options.reference !== 'selection' && (typeof options.reference !== 'string' || !roots.includes(options.reference))) return false;
  if (options.kind === 'space' && options.anchor !== 'start' && options.anchor !== 'end' && !roots.includes(options.anchor)) return false;
  try {
    assertCadEditable(editor, roots);
    return true;
  } catch {
    return false;
  }
}

const alignmentLabels = {
  x: { start: 'arrangeAlignLeft', center: 'arrangeAlignHCenter', end: 'arrangeAlignRight' },
  y: { start: 'arrangeAlignTop', center: 'arrangeAlignVCenter', end: 'arrangeAlignBottom' },
} as const;
const distributionLabels = {
  gaps: 'arrangeEqualGaps', centers: 'arrangeEqualCenters', start: 'arrangeLeading', end: 'arrangeTrailing',
} as const;

export function arrangementRepeatTitle({ options }: ArrangeRepeat, label: (key: keyof typeof enArrange) => string, settings: CadSettings | null): string {
  if (options.kind === 'center-page') return label('arrangeCenterPage');
  if (options.kind === 'align') {
    const reference = options.reference === 'page' ? 'arrangePageBounds' : options.reference === 'selection' ? 'arrangeSelectionBounds'
      : options.reference === 'last' ? 'arrangeLastSelected' : 'arrangeObject';
    return `${label(alignmentLabels[options.axis][options.alignment])} · ${label(reference)}`;
  }
  const axis = typeof options.axis === 'object' ? `${options.axis.angle}°` : label(options.axis === 'x' ? 'arrangeHorizontal' : 'arrangeVertical');
  if (options.kind === 'space') {
    const gap = settings ? Number(canvasLengthToUnit(options.gap, settings).toFixed(settings.precision)) : options.gap;
    return `${label('arrangeExactGap')} ${gap} ${settings?.unit ?? 'px'} · ${axis}`;
  }
  return `${label(options.kind === 'page-gaps' ? 'arrangePageGaps' : distributionLabels[options.mode])} · ${axis}`;
}
