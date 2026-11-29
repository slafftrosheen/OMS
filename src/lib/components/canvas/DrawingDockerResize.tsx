import React, { useLayoutEffect, useRef, useState } from 'react';

const minimumWidth = 240;
const defaultWidth = 280;
const maximumWidth = 560;
const clamp = (width: number, maximum: number) => Math.min(maximum, Math.max(minimumWidth, Math.round(width)));

function savedWidth(key: string) {
  try {
    const value = Number(localStorage.getItem(key));
    if (Number.isFinite(value) && value >= minimumWidth && value <= maximumWidth) return Math.round(value);
  } catch { /* Browser storage can be disabled. */ }
  return defaultWidth;
}

/** Changes only the workspace grid. Document coordinates, selection, zoom and history belong to the editor. */
export function DrawingDockerResize({ accountId, controls, label, widthLimit }: {
  accountId?: string; controls: string; label: string; widthLimit: number;
}) {
  const storageKey = `oms-draw-docker-width:${accountId ? 'user:' + accountId : 'guest'}`;
  const [preferred, setPreferred] = useState(() => savedWidth(storageKey));
  const [preview, setPreview] = useState<number | null>(null);
  const separator = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; start: number } | null>(null);
  const limit = clamp(widthLimit, maximumWidth), width = clamp(preview ?? preferred, limit);
  useLayoutEffect(() => {
    const workspace = separator.current?.closest<HTMLElement>('.drawing-workspace');
    workspace?.style.setProperty('--drawing-docker-width', `${width}px`);
    return () => { workspace?.style.removeProperty('--drawing-docker-width'); };
  }, [width]);

  function commit(value: number) {
    const next = clamp(value, limit);
    setPreferred(next);
    try { localStorage.setItem(storageKey, String(next)); } catch { /* Keep the in-memory preference. */ }
  }
  function stop() { drag.current = null; setPreview(null); }
  return <div ref={separator} role="separator" tabIndex={0} aria-label={label} title={label} aria-controls={controls}
    aria-orientation="vertical" aria-valuemin={minimumWidth} aria-valuemax={limit} aria-valuenow={width}
    aria-valuetext={`${width} px`} className="drawing-docker-resize" data-testid="drawing-docker-resize"
    onPointerDown={event => {
      if (event.button !== 0 || !event.isPrimary || drag.current) return;
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { id: event.pointerId, x: event.clientX, start: width };
    }}
    onPointerMove={event => {
      const active = drag.current;
      if (active?.id === event.pointerId) setPreview(clamp(active.start + active.x - event.clientX, limit));
    }}
    onPointerUp={event => {
      const active = drag.current;
      if (active?.id !== event.pointerId) return;
      if (event.clientX !== active.x) commit(active.start + active.x - event.clientX);
      stop();
    }}
    onLostPointerCapture={stop} onPointerCancel={stop}
    onDoubleClick={() => commit(defaultWidth)}
    onKeyDown={event => {
      if (drag.current) {
        if (event.key === 'Escape') { event.preventDefault(); stop(); }
        return;
      }
      const step = event.shiftKey ? 32 : 8;
      const values: Record<string, number> = { ArrowLeft: width + step, ArrowRight: width - step, Home: minimumWidth, End: limit, Enter: defaultWidth };
      const next = values[event.key];
      if (next === undefined) return;
      event.preventDefault(); event.stopPropagation(); commit(next);
    }}
  />;
}
