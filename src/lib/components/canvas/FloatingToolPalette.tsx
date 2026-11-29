import React, { useLayoutEffect, useRef, useState } from 'react';
import { DrawingIcon } from './drawing-icons';

type Point = { x: number; y: number };

export function FloatingToolPalette({ root, name, moveLabel, closeLabel, initial, close, children }: {
  root: HTMLElement; name: string; moveLabel: string; closeLabel: string; initial: Point;
  close: () => void; children: React.ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const grip = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ pointer: number; dx: number; dy: number } | null>(null);
  const [position, setPosition] = useState(initial);
  function clamp(point: Point) {
    const el = panel.current;
    if (!el) return point;
    return { x: Math.max(0, Math.min(root.clientWidth - el.offsetWidth, point.x)),
      y: Math.max(0, Math.min(root.clientHeight - el.offsetHeight, point.y)) };
  }
  useLayoutEffect(() => {
    const fit = () => setPosition(current => {
      const next = clamp(current);
      return next.x === current.x && next.y === current.y ? current : next;
    });
    fit();
    grip.current?.focus({ preventScroll: true });
    const resize = new ResizeObserver(fit);
    resize.observe(root);
    if (panel.current) resize.observe(panel.current);
    return () => resize.disconnect();
  }, [root]);
  return <div className="drawing-floating-palette" role="toolbar" aria-label={name} ref={panel}
    style={{ left: position.x, top: position.y }} onKeyDown={event => {
      if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); close(); }
    }}>
    <div className="drawing-floating-header">
      <button type="button" className="drawing-palette-grip" ref={grip} title={moveLabel} aria-label={moveLabel}
        onPointerDown={event => {
          if (event.button !== 0 || drag.current) return;
          const bounds = panel.current!.getBoundingClientRect();
          drag.current = { pointer: event.pointerId, dx: event.clientX - bounds.left, dy: event.clientY - bounds.top };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          const held = drag.current;
          if (held?.pointer !== event.pointerId) return;
          const bounds = root.getBoundingClientRect();
          setPosition(clamp({ x: event.clientX - bounds.left - held.dx, y: event.clientY - bounds.top - held.dy }));
        }}
        onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={event => {
          const directions: Record<string, Point> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
            ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };
          const delta = directions[event.key];
          if (!delta) return;
          event.preventDefault(); event.stopPropagation();
          const step = event.shiftKey ? 32 : 8;
          setPosition(current => clamp({ x: current.x + step * delta.x, y: current.y + step * delta.y }));
        }}>{name}</button>
      <button type="button" className="drawing-palette-close" onClick={close} aria-label={closeLabel} title={closeLabel}><DrawingIcon name="close" size={14}/></button>
    </div>
    <div className="drawing-floating-tools">{children}</div>
  </div>;
}
