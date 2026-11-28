import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DrawingIcon } from './drawing-icons';
import { useDrawingCommandText } from './drawing-command-copy';
import { drawingCommands, formatDrawingKeys, type DrawingCommandSpec } from './drawing-command-map';
import type { DrawingCommandResolver } from './DrawingCommandUi';

const choices = ['snapObjects', 'snapGrid', 'snapGuides', 'snapPage', 'snap', 'snapOptions'] as const;

/** The standard toolbar scrolls on smaller displays. Mount the flyout in the
 * workspace so it stays inside fullscreen while escaping toolbar clipping. */
export function DrawingSnapMenu({ resolve, root }: { resolve: DrawingCommandResolver; root: React.RefObject<HTMLDivElement> }) {
  const words = useDrawingCommandText(), id = useId();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null), popup = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = root.current, button = trigger.current, menu = popup.current;
    if (!open || !host || !button || !menu) return;
    const owner = host.ownerDocument;
    function position() {
      const a = button!.getBoundingClientRect(), b = host!.getBoundingClientRect();
      const left = Math.max(0, Math.min(a.left - b.left, host!.clientWidth - menu!.offsetWidth));
      const top = Math.max(0, Math.min(a.bottom - b.top, host!.clientHeight - menu!.offsetHeight));
      menu!.style.left = left + 'px'; menu!.style.top = top + 'px';
    }
    position();
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
    const observer = new ResizeObserver(position);
    observer.observe(host); observer.observe(menu);
    owner.addEventListener('scroll', position, true);
    return () => { observer.disconnect(); owner.removeEventListener('scroll', position, true); };
  }, [open, root]);
  useEffect(() => {
    if (!open || !trigger.current) return;
    const owner = trigger.current.ownerDocument;
    function outside(event: Event) {
      const target = event.target as Node | null;
      if (!trigger.current?.contains(target) && !popup.current?.contains(target)) setOpen(false);
    }
    owner.addEventListener('pointerdown', outside, true); owner.addEventListener('focusin', outside);
    return () => { owner.removeEventListener('pointerdown', outside, true); owner.removeEventListener('focusin', outside); };
  }, [open]);
  function close() { setOpen(false); trigger.current?.focus({ preventScroll: true }); }
  return <>
    <button type="button" className="drawing-snap-trigger" ref={trigger} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      data-testid="drawing-standard-snap" onClick={() => setOpen(value => !value)}
      onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); } }}>
      <DrawingIcon name="snap" size={16}/><span>{words.submenus.snapTo}</span><span className="drawing-drop-arrow" aria-hidden="true"/>
    </button>
    {open && root.current && createPortal(<div ref={popup} className="drawing-snap-menu" id={id} role="menu" aria-label={words.submenus.snapTo}
      onKeyDown={event => {
        event.stopPropagation();
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        const index = items.indexOf(event.target as HTMLButtonElement);
        switch (event.key) {
          case 'Tab': close(); return;
          case 'Escape': event.preventDefault(); close(); return;
          case 'Home': case 'End': case 'ArrowUp': case 'ArrowDown': {
            event.preventDefault();
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
            items[next]?.focus(); return;
          }
        }
      }}>
      {choices.map(key => {
        const cmd = resolve(key), keys = (drawingCommands[key] as DrawingCommandSpec).keys;
        return <React.Fragment key={key}>
          {(key === 'snap' || key === 'snapOptions') && <hr role="separator"/>}
          <button type="button" role={key === 'snapOptions' ? 'menuitem' : 'menuitemcheckbox'} aria-checked={cmd.checked}
            disabled={!cmd.enabled} tabIndex={-1} data-command={key}
            onClick={() => { close(); cmd.run(); }}>
            <span aria-hidden="true">{cmd.checked && <DrawingIcon name="check" size={14}/>}</span>
            {words.commands[key]}{keys && <kbd>{formatDrawingKeys(keys)}</kbd>}
          </button>
        </React.Fragment>;
      })}
    </div>, root.current)}
  </>;
}
