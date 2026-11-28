/** Keep the same point on the artwork under the pointer (or viewport center)
 * when its layout size changes, including transitions away from a centered fit. */
export function artworkZoomAnchor(view: HTMLElement, artwork: HTMLElement, point?: { x: number; y: number }) {
  const box = view.getBoundingClientRect(), old = artwork.getBoundingClientRect();
  if (!old.width || !old.height) return () => {};
  const x = point?.x ?? box.left + view.clientWidth / 2, y = point?.y ?? box.top + view.clientHeight / 2;
  const u = Math.min(1, Math.max(0, (x - old.left) / old.width)), v = Math.min(1, Math.max(0, (y - old.top) / old.height));
  return () => {
    const next = artwork.getBoundingClientRect();
    view.scrollLeft += next.left + u * next.width - x;
    view.scrollTop += next.top + v * next.height - y;
  };
}

interface ArtworkCommands {
  step(direction: number, point?: { x: number; y: number }): void;
  fit(): void;
  actual(): void;
}

export function artworkNavigation(view: HTMLElement, commands: ArtworkCommands) {
  let drag: { id: number; x: number; y: number; left: number; top: number } | undefined;
  const canPanX = () => view.scrollWidth > view.clientWidth + 1;
  const canPanY = () => view.scrollHeight > view.clientHeight + 1;
  function down(event: PointerEvent) {
    if (event.pointerType !== 'mouse' || event.button !== 0 || !canPanX() && !canPanY()) return;
    view.focus({ preventScroll: true });
    view.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: view.scrollLeft, top: view.scrollTop };
    event.preventDefault();
  }
  function move(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id) return;
    view.scrollLeft = drag.left + drag.x - event.clientX;
    view.scrollTop = drag.top + drag.y - event.clientY;
  }
  function finish(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return;
    drag = undefined;
    if (view.hasPointerCapture(event.pointerId)) view.releasePointerCapture(event.pointerId);
  }
  function wheel(event: WheelEvent) {
    if (!(event.ctrlKey || event.metaKey) || !event.deltaY) return;
    event.preventDefault();
    // Precision trackpads send many small pixel deltas, while wheel mice may
    // report whole lines or pages. Keep a single event within one button step.
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? view.clientHeight : 1);
    commands.step(Math.min(1, Math.max(-1, -pixels / 100)), { x: event.clientX, y: event.clientY });
  }
  function key(event: KeyboardEvent) {
    if (event.target !== view || event.altKey || event.ctrlKey || event.metaKey) return;
    const amount = event.shiftKey ? 160 : 40;
    if (event.key === '+' || event.key === '=') commands.step(1);
    else if (event.key === '-') commands.step(-1);
    else if (event.key === '0') commands.fit();
    else if (event.key === '1') commands.actual();
    else if (canPanX() && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) view.scrollLeft += event.key === 'ArrowRight' ? amount : -amount;
    else if (canPanY() && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) view.scrollTop += event.key === 'ArrowDown' ? amount : -amount;
    else return;
    event.preventDefault();
  }
  view.addEventListener('pointerdown', down);
  view.addEventListener('pointermove', move);
  view.addEventListener('pointerup', finish);
  view.addEventListener('pointercancel', finish);
  view.addEventListener('lostpointercapture', finish);
  view.addEventListener('wheel', wheel, { passive: false });
  view.addEventListener('keydown', key);
  return { destroy() {
    if (drag && view.hasPointerCapture(drag.id)) view.releasePointerCapture(drag.id);
    view.removeEventListener('pointerdown', down);
    view.removeEventListener('pointermove', move);
    view.removeEventListener('pointerup', finish);
    view.removeEventListener('pointercancel', finish);
    view.removeEventListener('lostpointercapture', finish);
    view.removeEventListener('wheel', wheel);
    view.removeEventListener('keydown', key);
  } };
}
