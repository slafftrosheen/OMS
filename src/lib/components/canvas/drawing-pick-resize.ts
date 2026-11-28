import { Vec, type Editor } from '@tldraw/tldraw';

/** Reuse the native resize state, including its shape-specific resize callbacks,
 * snapping and Undo. Only the eight Pick squares send the omsPickResize flag.
 * Shape creation, cropping, text editing and other native handles keep their
 * own modifier conventions. Restore the physical keys after each callback. */
export function installDrawingPickResize(editor: Editor): () => void {
  const state = editor.getStateDescendant('select.resizing');
  if (!state) return () => {};
  const enter = state.onEnter, move = state.onPointerMove, down = state.onKeyDown, up = state.onKeyUp;
  let handle: string | undefined;
  let start: { width: number; height: number; rotation: number } | undefined;
  function resize(action: () => void) {
    if (!handle) { action(); return; }
    const input = editor.inputs, { shiftKey, altKey, currentPagePoint } = input;
    try {
      const corner = handle.includes('_');
      // Quantize in the original selection's axes, independent of zoom, the
      // padding around the square and the current (already resized) bounds.
      if (input.ctrlKey && corner && start && start.width > 0 && start.height > 0) {
        const dx = start.width * (handle.endsWith('left') ? -1 : 1) * (shiftKey ? .5 : 1);
        const dy = start.height * (handle.startsWith('top') ? -1 : 1) * (shiftKey ? .5 : 1);
        const delta = Vec.Sub(currentPagePoint, input.originPagePoint).rot(-start.rotation);
        const sx = 1 + delta.x / dx, sy = 1 + delta.y / dy;
        const multiple = Math.max(1, Math.round(Math.max(Math.abs(sx), Math.abs(sy))));
        input.currentPagePoint = new Vec(((sx < 0 ? -multiple : multiple) - 1) * dx,
          ((sy < 0 ? -multiple : multiple) - 1) * dy).rot(start.rotation).add(input.originPagePoint);
      }
      input.shiftKey = corner && !altKey;
      input.altKey = shiftKey;
      action();
    } finally {
      input.shiftKey = shiftKey;
      input.altKey = altKey;
      input.currentPagePoint = currentPagePoint;
    }
  }
  state.onEnter = (info, from) => {
    handle = info?.omsPickResize ? info.handle : undefined;
    const bounds = handle ? editor.getSelectionRotatedPageBounds() : null;
    start = bounds ? { width: bounds.w, height: bounds.h, rotation: editor.getSelectionRotation() } : undefined;
    resize(() => enter?.call(state, info, from));
  };
  state.onPointerMove = info => resize(() => move?.call(state, info));
  state.onKeyDown = info => resize(() => down?.call(state, info));
  state.onKeyUp = info => resize(() => up?.call(state, info));
  return () => {
    state.onEnter = enter;
    state.onPointerMove = move;
    state.onKeyDown = down;
    state.onKeyUp = up;
  };
}
