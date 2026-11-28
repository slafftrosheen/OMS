import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { getDefaultColorTheme, useEditor, useIsDarkMode, useValue } from '@tldraw/tldraw';
import { get } from 'svelte/store';
import { locale } from 'svelte-i18n';
import { applyPaletteSwatch, getDrawingPaletteState, drawingSwatches, type PaletteSwatch, type PaletteTarget } from './drawing-palette-actions';
import { observeDocumentColours } from './drawing-document-colours';
import { useDrawingText } from './drawing-copy';
import { useDrawingCommandText } from './drawing-command-copy';
import './drawing-document-palette.css';

const nativeColours = new Map<string, string>(drawingSwatches.filter(swatch => swatch.name).map(swatch => [swatch.name!, swatch.hex.toLowerCase()]));
const namedByHex = new Map(drawingSwatches.filter(swatch => swatch.name).map(swatch => [swatch.hex.toLowerCase(), swatch]));
const subscribe = (change: () => void) => locale.subscribe(change);
const copy = {
  en: { name: 'Document colours', keys: 'Left and right arrows browse colours. Enter applies fill. Shift+Enter applies outline.' },
  lv: { name: 'Dokumenta krāsas', keys: 'Pārlūkojiet krāsas ar bultiņām. Enter maina aizpildījumu. Shift+Enter maina kontūru.' },
  ru: { name: 'Цвета документа', keys: 'Стрелки влево и вправо выбирают цвет. Enter меняет заливку. Shift+Enter меняет абрис.' },
};

export function DrawingDocumentPalette({ onFailure }: { onFailure: () => void }) {
  const editor = useEditor();
  const [colours, setColours] = useState<string[]>([]);
  useEffect(() => observeDocumentColours(editor, nativeColours, setColours), [editor]);
  return colours.length ? <DocumentWells colours={colours} onFailure={onFailure} /> : null;
}

function DocumentWells({ colours, onFailure }: { colours: string[]; onFailure: () => void }) {
  const editor = useEditor();
  const state = useValue('Document palette target', () => getDrawingPaletteState(editor), [editor]);
  const theme = getDefaultColorTheme({ isDarkMode: useIsDarkMode() });
  const { label } = useDrawingText();
  const { ui } = useDrawingCommandText();
  const language = useSyncExternalStore(subscribe, () => get(locale), () => 'en');
  const words = language?.startsWith('lv') ? copy.lv : language?.startsWith('ru') ? copy.ru : copy.en;
  const list = useRef<HTMLDivElement>(null);
  const requestFocus = useRef(false);
  const [capacity, setCapacity] = useState(1);
  const [active, setActive] = useState(0);
  const index = Math.min(active, colours.length - 1);
  const start = Math.floor(index / capacity) * capacity;

  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    const measure = () => {
      const step = parseFloat(getComputedStyle(node).getPropertyValue('--document-well')) || 19;
      setCapacity(Math.max(1, Math.min(32, Math.floor(node.clientWidth / step))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!requestFocus.current) return;
    requestFocus.current = false;
    list.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus({ preventScroll: true });
  }, [index, capacity]);

  const target = (hex: string): PaletteSwatch | undefined => {
    if (!state.enabled) return;
    if (state.custom) return { hex, exact: true };
    const swatch = namedByHex.get(hex);
    if (swatch?.name && theme[swatch.name].solid.toLowerCase() === hex) return swatch;
  };
  const apply = (hex: string, channel: PaletteTarget) => {
    const swatch = target(hex);
    if (swatch && !applyPaletteSwatch(editor, swatch, channel)) onFailure();
  };
  const move = (next: number, focus: boolean) => {
    const destination = Math.max(0, Math.min(next, colours.length - 1));
    if (destination === index) return;
    requestFocus.current = focus;
    setActive(destination);
  };

  return <div className="drawing-document-palette" data-testid="drawing-document-palette"
    style={{ '--document-count': Math.min(colours.length, 18) } as CSSProperties}>
    <span className="drawing-document-label" title={words.name}>{words.name}</span>
    <button type="button" className="drawing-document-step" aria-label={label('paletteUp')} title={label('paletteUp')}
      disabled={start === 0} onClick={() => move(start - capacity, false)}>‹</button>
    <div ref={list} className="drawing-document-wells" role="toolbar" aria-label={words.name}
      aria-description={words.keys} aria-orientation="horizontal">
      {colours.slice(start, start + capacity).map((hex, offset) => {
        const at = start + offset, enabled = !!target(hex);
        const hint = !state.enabled ? label('paletteUnavailable') : !enabled ? label('paletteCadInk') :
          state.nextCadOutline || state.freehand ? label('paletteNextOutline') : state.custom ? ui.paletteHint : label('paletteNativeInk');
        const description = `${hex.toUpperCase()} · ${hint}`;
        return <button key={hex} type="button" className="drawing-document-well" data-ink={hex}
          style={{ backgroundColor: hex }} title={description} aria-label={description} aria-disabled={!enabled}
          aria-pressed={state.fill === hex} data-outline={state.stroke === hex || undefined}
          tabIndex={at === index ? 0 : -1} onFocus={() => setActive(at)}
          onClick={() => apply(hex, 'fill')} onContextMenu={event => { event.preventDefault(); apply(hex, 'stroke'); }}
          onKeyDown={event => {
            if (event.ctrlKey || event.altKey || event.metaKey) return;
            switch (event.key) {
              case 'ArrowLeft': move(at - 1, true); break;
              case 'ArrowRight': move(at + 1, true); break;
              case 'Home': move(0, true); break;
              case 'End': move(colours.length - 1, true); break;
              case 'Enter': case ' ':
                if (!event.repeat) apply(hex, event.shiftKey ? 'stroke' : 'fill');
                break;
              default: return;
            }
            event.preventDefault(); event.stopPropagation();
          }} />;
      })}
    </div>
    <button type="button" className="drawing-document-step" aria-label={label('paletteDown')} title={label('paletteDown')}
      disabled={start + capacity >= colours.length} onClick={() => move(start + capacity, false)}>›</button>
  </div>;
}
