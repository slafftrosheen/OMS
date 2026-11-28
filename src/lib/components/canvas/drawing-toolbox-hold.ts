/** A normal click and double-click stay on the existing tool button. Once a hold
 * opens its flyout, releasing over an option chooses it in the same gesture. */
export function installDrawingToolboxHold(
  host: HTMLElement, open: (groupId: string, trigger: HTMLButtonElement) => void, close: () => void,
) {
  const owner = host.ownerDocument;
  const win = owner.defaultView!;
  let cancelPress: (() => void) | undefined;
  let heldButton: HTMLButtonElement | null = null;

  const swallowHeldClick = (event: MouseEvent) => {
    if (!event.detail || !(event.target instanceof Element) || !heldButton?.contains(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const down = (event: PointerEvent) => {
    cancelPress?.();
    heldButton = null;
    if (event.pointerType !== 'mouse' || event.button !== 0 || !(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>('button.drawing-button:not(:disabled)');
    const group = button?.parentElement?.dataset.drawingToolGroup;
    if (!button || !group) return;

    const listeners = new AbortController();
    const options = { signal: listeners.signal, capture: true };
    const timer = win.setTimeout(() => {
      heldButton = button;
      open(group, button);
    }, 400);
    const finish = () => {
      win.clearTimeout(timer);
      listeners.abort();
      cancelPress = undefined;
    };
    const cancel = () => {
      if (heldButton === button) close();
      heldButton = button;
      finish();
    };
    cancelPress = cancel;
    owner.addEventListener('pointermove', move => {
      if (move.pointerId !== event.pointerId || heldButton === button) return;
      if (Math.hypot(move.clientX - event.clientX, move.clientY - event.clientY) > 5) finish();
    }, options);
    owner.addEventListener('pointerup', up => {
      if (up.pointerId !== event.pointerId) return;
      const held = heldButton === button;
      finish();
      if (!held) return;
      const over = owner.elementFromPoint(up.clientX, up.clientY);
      const choice = over?.closest<HTMLButtonElement>('.drawing-tool-flyout button:not(:disabled)');
      if (choice && host.closest('.drawing-workspace')?.contains(choice)) choice.click();
      else if (!button.contains(over)) close();
    }, options);
    owner.addEventListener('pointercancel', canceled => { if (canceled.pointerId === event.pointerId) cancel(); }, options);
    owner.addEventListener('keydown', key => {
      if (key.key !== 'Escape') return;
      key.preventDefault();
      key.stopPropagation();
      cancel();
      button.focus();
    }, options);
    host.addEventListener('scroll', cancel, options);
    // Moving focus from the canvas to this button blurs a descendant.
    // Only leaving the browser window cancels the hold.
    win.addEventListener('blur', cancel, { signal: listeners.signal });
    win.addEventListener('resize', cancel, options);
  };
  host.addEventListener('pointerdown', down);
  host.addEventListener('click', swallowHeldClick, true);
  host.addEventListener('dblclick', swallowHeldClick, true);
  return () => {
    cancelPress?.();
    host.removeEventListener('pointerdown', down);
    host.removeEventListener('click', swallowHeldClick, true);
    host.removeEventListener('dblclick', swallowHeldClick, true);
  };
}
