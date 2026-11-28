import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getDefaultColorTheme, useEditor, useIsDarkMode, useValue } from '@tldraw/tldraw';
import { useDrawingText } from './drawing-copy';
import { useDrawingCommandText } from './drawing-command-copy';
import { applyPaletteSwatch, getDrawingPaletteState, drawingSwatches, nativePaletteShades, paletteShades, type PaletteSwatch, type PaletteTarget } from './drawing-palette-actions';
import './drawing-colour-palette.css';

const noColour: PaletteSwatch = { hex: 'none' };
const wells = [noColour, ...drawingSwatches];
type Flyout = { button: HTMLButtonElement; swatch: PaletteSwatch; keyboard: boolean };

export function DrawingColourPalette({ onFailure }: { onFailure: () => void }) {
  const editor = useEditor();
  const nativeTheme = getDefaultColorTheme({ isDarkMode: useIsDarkMode() });
  const state = useValue('Colour palette state', () => getDrawingPaletteState(editor), [editor]);
  const { label } = useDrawingText(), { ui } = useDrawingCommandText();
  const [active, setActive] = useState(1);
  const [flyout, setFlyout] = useState<Flyout | null>(null);
  const [scroll, setScroll] = useState({ up: false, down: false });
  const list = useRef<HTMLDivElement>(null), popup = useRef<HTMLDivElement>(null);
  const timer = useRef<number>();
  const held = useRef(false);
  function stopHold() { window.clearTimeout(timer.current); }
  function updateScroll() {
    const node = list.current;
    if (!node) return;
    const up = node.scrollTop > 1, down = node.scrollHeight - node.clientHeight - node.scrollTop > 1;
    setScroll(old => old.up === up && old.down === down ? old : { up, down });
  }
  useEffect(() => {
    const node = list.current;
    if (!node) return;
    const observer = new ResizeObserver(updateScroll);
    observer.observe(node);
    return () => { observer.disconnect(); stopHold(); };
  }, []);
  useEffect(() => {
    if (!flyout) return;
    const { button, keyboard } = flyout, doc = button.ownerDocument;
    if (keyboard) popup.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !button.contains(event.target) && !popup.current?.contains(event.target)) setFlyout(null);
    };
    const close = () => setFlyout(null);
    doc.addEventListener('pointerdown', dismiss, true);
    doc.addEventListener('focusin', dismiss);
    window.addEventListener('resize', close);
    return () => { doc.removeEventListener('pointerdown', dismiss, true); doc.removeEventListener('focusin', dismiss); window.removeEventListener('resize', close); };
  }, [flyout?.button, flyout?.keyboard]);

  const namedInkMatches = (well: PaletteSwatch) => !!well.name &&
    (!well.exact || nativeTheme[well.name].solid.toLowerCase() === well.hex.toLowerCase());
  const blocked = (well: PaletteSwatch) => !state.enabled || (well === noColour
    ? !(state.clearFill || state.clearStroke) : !state.custom && !namedInkMatches(well));
  const enabledIndices = wells.flatMap((well, index) => blocked(well) ? [] : [index]);
  const displayInk = (well: PaletteSwatch) => well.name && !well.exact && !state.custom ? nativeTheme[well.name].solid : well.hex;
  function targetHint(well: PaletteSwatch) {
    if (!state.enabled) return label('paletteUnavailable');
    if (well === noColour) return blocked(well) ? label('paletteSelectClear')
      : !state.clearStroke ? label('paletteNativeClear') : ui.noColourHint;
    if (blocked(well)) return label('paletteCadInk');
    if (state.nextCadOutline || state.freehand) return label('paletteNextOutline');
    if (state.native.length) return state.cad.length ? `${ui.paletteHint} ${label('paletteNativeInk')}` : label('paletteNativeInk');
    return ui.paletteHint;
  }
  function paint(well: PaletteSwatch, target: PaletteTarget) {
    if (!applyPaletteSwatch(editor, well, target)) onFailure();
  }
  function move(index: number) {
    if (blocked(wells[index])) return;
    setActive(index);
    list.current?.querySelector<HTMLButtonElement>(`[data-index="${index}"]`)?.focus();
  }
  function key(event: React.KeyboardEvent<HTMLButtonElement>, i: number) {
    const well = wells[i], position = enabledIndices.indexOf(i), count = enabledIndices.length;
    if (position < 0) return;
    switch (event.key) {
      case 'ArrowUp': move(enabledIndices[(position + count - 1) % count]); break;
      case 'ArrowDown': move(enabledIndices[(position + 1) % count]); break;
      case 'Home': move(enabledIndices[0]); break;
      case 'End': move(enabledIndices[count - 1]); break;
      case 'ArrowLeft':
        if (well !== noColour) setFlyout({ button: event.currentTarget, swatch: well, keyboard: true });
        break;
      case 'Enter': case ' ':
        if (!event.repeat) paint(well, event.shiftKey ? 'stroke' : 'fill');
        break;
      case 'Escape': setFlyout(null); break;
      default: return;
    }
    event.preventDefault(); event.stopPropagation();
  }
  function startHold(event: React.PointerEvent<HTMLButtonElement>, swatch: PaletteSwatch) {
    stopHold(); held.current = false;
    if (event.button !== 0 || swatch === noColour) return;
    const button = event.currentTarget;
    timer.current = window.setTimeout(() => {
      held.current = true;
      setFlyout({ button, swatch, keyboard: false });
    }, 450);
  }
  const nameOf = (well: PaletteSwatch) => well.name ? label(well.name) : well.hex;
  const shades = flyout && (state.custom ? paletteShades(flyout.swatch.hex) : nativePaletteShades(flyout.swatch));
  const owner = flyout?.button.closest('.drawing-workspace') ?? flyout?.button.ownerDocument.body;
  const anchor = flyout?.button.getBoundingClientRect();
  const tabStop = blocked(wells[active]) ? enabledIndices[0] : active;
  const scrollControl = (down: boolean) => <button type="button" className="drawing-colour-scroll"
    aria-label={label(down ? 'paletteDown' : 'paletteUp')} disabled={down ? !scroll.down : !scroll.up}
    onClick={() => list.current?.scrollBy({ top: (down ? 1 : -1) * (list.current.clientHeight * .75) })}>
    <span aria-hidden="true">{down ? '▾' : '▴'}</span>
  </button>;
  return <div className="drawing-colour-dock" data-scrollable={scroll.up || scroll.down || undefined}>
    {scrollControl(false)}
    <div ref={list} className="drawing-colour-wells" role="toolbar" aria-orientation="vertical" aria-label={label('palette')}
      aria-description={label('paletteKeys')} onScroll={event => {
        updateScroll();
        const bounds = event.currentTarget.getBoundingClientRect();
        setFlyout(current => {
          if (!current) return current;
          const box = current.button.getBoundingClientRect();
          return box.bottom <= bounds.top || box.top >= bounds.bottom ? null : { ...current };
        });
      }}>
      {wells.map((well, i) => {
        const none = well === noColour, name = none ? ui.noColour : nameOf(well), hint = targetHint(well);
        return <button key={well.name ?? well.hex} type="button" className="drawing-colour-well" data-index={i}
          data-testid={`drawing-colour-${well.name ?? (none ? 'none' : well.hex.slice(1))}`} data-none={none || undefined}
          data-fill={state.fill === well.hex.toLowerCase() || undefined} data-outline={state.stroke === well.hex.toLowerCase() || undefined}
          data-rgb-sample={well.exact ? well.hex : undefined}
          style={none ? undefined : { backgroundColor: displayInk(well) }} disabled={blocked(well)}
          aria-label={none ? name : `${label('palette')}: ${name}`} aria-description={hint}
          title={`${name}${well.name ? ' ' + displayInk(well) : ''} — ${hint}`}
          aria-pressed={(state.nextCadOutline || state.freehand ? state.stroke : state.fill) === well.hex.toLowerCase()}
          tabIndex={i === tabStop ? 0 : -1} onFocus={() => setActive(i)} onKeyDown={event => key(event, i)}
          onPointerDown={event => startHold(event, well)} onPointerUp={stopHold} onPointerLeave={stopHold} onPointerCancel={stopHold}
          onClick={() => { if (held.current) { held.current = false; return; } setFlyout(null); paint(well, 'fill'); }}
          onContextMenu={event => { event.preventDefault(); stopHold(); if (held.current) return; setFlyout(null); paint(well, 'stroke'); }} />;
      })}
    </div>
    {scrollControl(true)}
    {flyout && anchor && owner && shades && createPortal(
      <div ref={popup} role="group" aria-label={label('paletteShades')} className="drawing-colour-variations"
        style={{ left: Math.max(2, anchor.left - 92), top: Math.max(2, Math.min(anchor.top, window.innerHeight - (Math.ceil(shades.length / 3) * 25 + 12))) }}
        onKeyDown={event => {
          const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
          const current = buttons.indexOf(event.target as HTMLButtonElement);
          if (event.key === 'Escape') { setFlyout(null); flyout.button.focus(); }
          else if (event.key === 'Tab') return;
          else if (event.key === 'Enter' || event.key === ' ') {
            if (!event.repeat && current >= 0) { paint(shades[current], event.shiftKey ? 'stroke' : 'fill'); setFlyout(null); flyout.button.focus(); }
          } else {
            const offsets: Record<string, number> = { ArrowUp: -3, ArrowDown: 3, ArrowLeft: -1, ArrowRight: 1 };
            const offset = offsets[event.key];
            if (offset === undefined) return;
            buttons[(current + offset + buttons.length) % buttons.length]?.focus();
          }
          event.preventDefault(); event.stopPropagation();
        }}>
        {shades.map(swatch => <button key={swatch.hex} type="button" title={nameOf(swatch)} aria-label={nameOf(swatch)}
          style={{ backgroundColor: displayInk(swatch) }} onClick={() => { paint(swatch, 'fill'); setFlyout(null); flyout.button.focus(); }}
          onContextMenu={event => { event.preventDefault(); paint(swatch, 'stroke'); setFlyout(null); flyout.button.focus(); }} />)}
      </div>, owner)}
  </div>;
}
