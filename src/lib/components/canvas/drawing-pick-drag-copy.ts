import { getPointerInfo, type Editor, type StateNode } from '@tldraw/tldraw';
import { dropDrawingHandleCopy, trackDrawingHandlePreview, type PickHandleTransform } from './drawing-pick-handle-copy';
import { canDuplicateMovingSelection } from './drawing-duplicate';

const transformCopyMenus = new WeakSet<Editor>();

/** A mouse reports its second button press as pointermove while the first
 * button is held. Its contextmenu can arrive after the handle is detached. */
export function takeDrawingTransformCopyPress(editor: Editor, event: PointerEvent): boolean {
  if (event.pointerType !== 'mouse' || event.button !== 2 || (event.buttons & 3) !== 3) return false;
  transformCopyMenus.add(editor);
  return true;
}

/** Right-click during a mouse move keeps the original and drops a single copy.
 * Use the native Alt-drag transaction so snapping, grouped children, dimension
 * links, Escape, Undo and the next Ctrl+D all follow the same copy. */
export function installDrawingPickDragCopy(editor: Editor): () => void {
  const container = editor.getContainer(), win = container.ownerDocument.defaultView;
  const translating = editor.getStateDescendant('select.translating') as (StateNode & { isCloning?: boolean }) | undefined;
  if (!win || !translating?.onKeyDown) return () => {};
  let pointerId: number | null = null;
  let handle: PickHandleTransform | null = null, handleCopy = false;
  let preview: ReturnType<typeof trackDrawingHandlePreview> | undefined;
  const clearHandle = () => {
    preview?.dispose();
    preview = undefined;
    handle = null;
    handleCopy = false;
    container.classList.remove('drawing-pick-copy-pending');
  };
  let copying = false, leftReleased = false, suppressMenu = false;
  const nativeKeyUp = translating.onKeyUp, nativeExit = translating.onExit;
  const withCopyModifier = (action: () => void) => {
    const physicalAlt = editor.inputs.altKey;
    editor.inputs.altKey = true;
    try { action(); } finally { editor.inputs.altKey = physicalAlt; }
  };
  const keyUp: NonNullable<typeof nativeKeyUp> = info => {
    if (copying) withCopyModifier(() => nativeKeyUp?.call(translating, info));
    else nativeKeyUp?.call(translating, info);
  };
  const exit: NonNullable<typeof nativeExit> = (info, to) => {
    copying = false;
    nativeExit?.call(translating, info, to);
  };
  translating.onKeyUp = keyUp;
  translating.onExit = exit;

  const down = (event: PointerEvent) => {
    if (!event.isPrimary || event.pointerType !== 'mouse') return;
    clearHandle();
    transformCopyMenus.delete(editor);
    suppressMenu = false;
    leftReleased = false;
    pointerId = event.button === 0 && event.target instanceof Element && container.contains(event.target) &&
      event.target.closest('.tl-canvas') ? event.pointerId : null;
    if (pointerId !== null && event.target instanceof Element) {
      if (event.target.closest('[data-drawing-pick-size]')) handle = 'resizing';
      else if (event.target.closest('[data-drawing-rotate-corner][data-custom-pivot="false"]')) handle = 'rotating';
      if (handle) preview = trackDrawingHandlePreview(editor, handle, () => handleCopy);
    }
  };
  const dropHandle = (event: PointerEvent) => {
    const kind = handle;
    if (kind && preview) dropDrawingHandleCopy(editor, kind, event, preview);
    clearHandle();
    event.stopPropagation();
  };
  const move = (event: PointerEvent) => {
    if (pointerId !== event.pointerId) return;
    // Chorded mouse buttons produce pointermove for the intermediate presses
    // and releases. Only the final button release produces pointerup.
    const rightPressedDuringMove = !copying && event.button === 2 && (event.buttons & 3) === 3;
    if (rightPressedDuringMove && editor.isInAny('select.pointing_shape', 'select.pointing_selection', 'select.pointing_pick_member',
        'select.pointing_resize_handle', 'select.pointing_rotate_handle')) {
      // The editor batches pointer motion until the next frame. Apply the last
      // move before deciding whether this fast button chord belongs to a drag.
      editor.dispatch({ type: 'misc', name: 'tick', elapsed: 0 });
    }
    if (handle && editor.isIn(`select.${handle}`) && !editor.getIsMenuOpen()) {
      if (!handleCopy && rightPressedDuringMove && takeDrawingTransformCopyPress(editor, event)) {
        handleCopy = true;
        container.classList.add('drawing-pick-copy-pending');
        event.stopPropagation(); return;
      }
      if (handleCopy && !(event.buttons & 1)) {
        leftReleased = true; dropHandle(event); return;
      }
      if (handleCopy && event.button === 2) { event.stopPropagation(); return; }
    }
    if (rightPressedDuringMove && editor.isIn('select.translating') &&
        editor.getCurrentToolId() === 'select' && !editor.getIsMenuOpen()) {
      suppressMenu = true;
      event.stopPropagation();
      // A physical Alt-drag may already own the copy. Latching it must also
      // work when that copy just filled the document's available capacity.
      if (translating.isCloning) {
        copying = true;
        return;
      }
      if (!canDuplicateMovingSelection(editor)) {
        editor.cancel();
        return;
      }
      copying = true;
      editor.run(() => withCopyModifier(() => translating.onKeyDown?.({
        type: 'keyboard', name: 'key_down', key: 'Alt', code: 'AltLeft',
        altKey: true, ctrlKey: event.ctrlKey || event.metaKey, shiftKey: event.shiftKey,
      })));
      return;
    }
    if (leftReleased || copying && event.button === 2) {
      event.stopPropagation();
    } else if (copying && !(event.buttons & 1)) {
      leftReleased = true;
      editor.dispatch({ ...getPointerInfo(event), type: 'pointer', name: 'pointer_up', target: 'canvas', button: 0 });
      event.stopPropagation();
    }
  };
  const up = (event: PointerEvent) => {
    if (pointerId === event.pointerId && handleCopy && handle && editor.isIn(`select.${handle}`)) {
      pointerId = null; dropHandle(event); return;
    }
    if (pointerId === event.pointerId && handle) clearHandle();
    if (transformCopyMenus.has(editor) && event.button === 2 && event.pointerType === 'mouse') {
      pointerId = null;
      event.stopPropagation();
      return;
    }
    if (pointerId !== event.pointerId) return;
    pointerId = null;
    if (leftReleased) event.stopPropagation();
    else if (copying && event.button !== 0) {
      editor.dispatch({ ...getPointerInfo(event), type: 'pointer', name: 'pointer_up', target: 'canvas', button: 0 });
      event.stopPropagation();
    }
    leftReleased = false;
  };
  const menu = (event: MouseEvent) => {
    if ((suppressMenu || transformCopyMenus.has(editor)) && event.button === 2 &&
        event.target instanceof Node && container.contains(event.target)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  const cancel = () => {
    transformCopyMenus.delete(editor);
    if (copying && editor.isIn('select.translating') || handleCopy && handle && editor.isIn(`select.${handle}`)) editor.cancel();
    clearHandle();
    pointerId = null;
    leftReleased = suppressMenu = false;
  };
  const pointerCancel = (event: PointerEvent) => { if (pointerId === event.pointerId) cancel(); };
  const keyboardMenu = (event: KeyboardEvent) => {
    if (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10') {
      suppressMenu = false;
      transformCopyMenus.delete(editor);
    }
  };
  const native = () => {
    if (handleCopy && handle && !editor.isIn(`select.${handle}`)) clearHandle();
  };
  editor.on('event', native);
  win.addEventListener('pointerdown', down, true);
  win.addEventListener('pointermove', move, true);
  win.addEventListener('pointerup', up, true);
  win.addEventListener('pointercancel', pointerCancel, true);
  win.addEventListener('blur', cancel);
  win.addEventListener('contextmenu', menu, true);
  win.addEventListener('keydown', keyboardMenu, true);
  return () => {
    cancel();
    editor.off('event', native);
    if (translating.onKeyUp === keyUp) translating.onKeyUp = nativeKeyUp;
    if (translating.onExit === exit) translating.onExit = nativeExit;
    win.removeEventListener('pointerdown', down, true);
    win.removeEventListener('pointermove', move, true);
    win.removeEventListener('pointerup', up, true);
    win.removeEventListener('pointercancel', pointerCancel, true);
    win.removeEventListener('blur', cancel);
    win.removeEventListener('contextmenu', menu, true);
    win.removeEventListener('keydown', keyboardMenu, true);
  };
}
