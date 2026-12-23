import type { Editor } from '@tldraw/tldraw';
import { ORDER_DRAWING_BUDGET } from '../../order/canvas-limits';
import { getOrderBridge } from './state-bridge';

export function isOrderDrawing(editor: Editor) {
  const bridge = getOrderBridge(editor);
  return !!bridge?.orderId && !bridge.toolkitBoardId;
}

export function drawingSaveBudget(editor: Editor) {
  return isOrderDrawing(editor) ? ORDER_DRAWING_BUDGET : 1_900_000;
}
