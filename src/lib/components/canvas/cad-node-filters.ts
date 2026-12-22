import type { Editor } from '@tldraw/tldraw';
import { editingBSpline } from './cad-bspline-edit';
import type { CadContour } from './cad-curves';
import { cadNodeModes } from './cad-node-mode';
import { getSelectedCadNodes, isCadNodeEditing, setSelectedCadNodes, type CadNodeSelection } from './cad-node-selection';
import type { NodeIndex } from './cad-node-topology';
import { assertCadEditable } from './cad-plans';
import { canWriteCadSnapSettings } from './cad-snap-settings';
import type { CadBezierShape } from './shapes/CadBezierShape';

export const cadNodeFilters = ['all', 'contour', 'endpoints', ...cadNodeModes, 'invert', 'clear'] as const;
export type CadNodeFilter = typeof cadNodeFilters[number];

interface NodeFilterSelection {
  id: string;
  contours: CadContour[];
  nodes: CadNodeSelection[];
}

export function cadNodeFilterCounts(contours: CadContour[], selected: CadNodeSelection[]) {
  const active = selected.at(-1);
  const counts = {
    all: 0, contour: active ? contours[active.contourIndex]?.nodes.length ?? 0 : 0,
    endpoints: 0, corner: 0, smooth: 0, symmetric: 0, invert: 0, clear: 0
  };
  for (const contour of contours) {
    counts.all += contour.nodes.length;
    if (!contour.closed) counts.endpoints += 2;
    for (const node of contour.nodes) counts[node.mode]++;
  }
  counts.invert = counts.all - selected.length;
  return counts;
}

const key = (node: NodeIndex) => node.contourIndex + ':' + node.nodeIndex;

/** The last selected node drives the inspector and identifies the active contour.
 * Keep it active if the filter includes it, even on a compound curve. */
export function applyCadNodeFilter(editor: Editor, filter: CadNodeFilter, expected: NodeFilterSelection): boolean {
  const shape = editor.getOnlySelectedShape() as CadBezierShape | undefined;
  if (!cadNodeFilters.includes(filter) || shape?.type !== 'cad-bezier' || shape.id !== expected.id ||
      shape.props.contours !== expected.contours || !isCadNodeEditing(editor) || editingBSpline(editor) ||
      !canWriteCadSnapSettings(editor)) return false;
  try { assertCadEditable(editor, [shape.id]); } catch { return false; }
  const selected = getSelectedCadNodes(editor);
  if (selected.length !== expected.nodes.length ||
      selected.some((node, i) => key(node) !== key(expected.nodes[i]))) return false;
  if (filter === 'clear') return setSelectedCadNodes(editor, []);

  const active = selected.at(-1), excluded = filter === 'invert' ? new Set(selected.map(key)) : null;
  const result: NodeIndex[] = [];
  let keepActive = false;
  expected.contours.forEach((contour, contourIndex) => {
    if (filter === 'contour' && contourIndex !== active?.contourIndex) return;
    contour.nodes.forEach((node, nodeIndex) => {
      const index = { contourIndex, nodeIndex };
      if (excluded?.has(key(index))) return;
      if (filter === 'endpoints') {
        if (contour.closed || (nodeIndex !== 0 && nodeIndex !== contour.nodes.length - 1)) return;
      } else if (filter !== 'all' && filter !== 'contour' && filter !== 'invert' && node.mode !== filter) return;
      if (active?.contourIndex === contourIndex && active.nodeIndex === nodeIndex) keepActive = true;
      else result.push(index);
    });
  });
  if (active && keepActive) result.push(active);
  // A filter with no matches should never silently clear the current selection.
  return (result.length > 0 || filter === 'invert') && setSelectedCadNodes(editor, result);
}
