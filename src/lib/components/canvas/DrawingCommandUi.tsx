import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DrawingIcon } from './drawing-icons';
import {
  ariaDrawingKeys, drawingCommandPath, drawingCommands, drawingMenuBar, drawingToolKeys, formatDrawingKeys,
  type DrawingCommandId, type DrawingCommandSpec, type DrawingMenuEntry, type DrawingMenuId, type DrawingToolId, type DrawingToolSection,
} from './drawing-command-map';
import { drawingCommandDictionaries, useDrawingCommandText } from './drawing-command-copy';

export interface DrawingCommandState { enabled: boolean; checked?: boolean; run: () => boolean; title?: string }
export type DrawingCommandResolver = (id: DrawingCommandId) => DrawingCommandState;

/** One menu row: icon · label · keys. Check items use aria-pressed and a tick. */
function MenuCommand({ id, state, testId }: { id: DrawingCommandId; state: DrawingCommandState; testId?: string }) {
  const words = useDrawingCommandText();
  const spec: DrawingCommandSpec = drawingCommands[id];
  const label = words.commands[id];
  return <button type="button" className={`drawing-menu-item${spec.check ? ' is-check' : ''}`} disabled={!state.enabled}
    aria-label={label} aria-pressed={spec.check ? !!state.checked : undefined} aria-keyshortcuts={spec.keys ? ariaDrawingKeys(spec.keys) : undefined}
    title={state.title ?? (state.enabled ? undefined : words.ui.disabledHint)} data-testid={testId} data-command={id}
    onClick={state.run}>
    <span className="drawing-menu-item-icon">{spec.check ? state.checked ? <DrawingIcon name="check" size={16} /> : <DrawingIcon name={spec.icon} size={16} /> : <DrawingIcon name={spec.icon} size={16} />}</span>
    <span className="drawing-menu-item-label">{label}</span>
    {spec.keys && <kbd aria-hidden="true">{formatDrawingKeys(spec.keys)}</kbd>}
  </button>;
}

/** One open flyout per level, like a desktop menu. */
function openSubmenu(details: HTMLDetailsElement) {
  details.parentElement?.querySelectorAll<HTMLDetailsElement>(':scope > details.drawing-submenu[open]').forEach(other => { if (other !== details) other.open = false; });
  details.open = true;
}

function placeMenu(menu: HTMLDetailsElement) {
  const workspace = menu.closest('.drawing-workspace')?.getBoundingClientRect();
  const summary = menu.querySelector('summary');
  const popup = menu.querySelector<HTMLElement>(':scope > .drawing-menu-popover');
  if (!workspace || !summary || !popup) return;
  const header = summary.getBoundingClientRect();
  const parent = (popup.offsetParent as HTMLElement | null)?.getBoundingClientRect();
  if (!parent) return;
  const left = Math.max(0, workspace.left) + 4, right = Math.min(window.innerWidth, workspace.right) - 4;
  const bottom = Math.min(window.innerHeight, workspace.bottom) - 4;
  const width = Math.max(0, Math.min(290, right - left));
  const top = Math.max(header.bottom, 0);
  const height = Math.max(0, bottom - top);
  const x = Math.max(left, Math.min(header.left, right - width));
  popup.style.left = `${x - parent.left}px`;
  popup.style.top = `${top - parent.top}px`;
  popup.style.right = 'auto';
  popup.style.width = `${width}px`;
  popup.style.maxHeight = `${height}px`;
  const roomLeft = x - left, roomRight = right - (x + width);
  // Scrollable menus use inline disclosures; pop-outs would be clipped by their scroll container.
  const inline = Math.max(roomLeft, roomRight) < 280 || popup.scrollHeight > height + 1;
  popup.dataset.inline = String(inline);
  popup.dataset.side = roomRight >= 280 || roomRight >= roomLeft ? 'right' : 'left';
  for (const sub of popup.querySelectorAll<HTMLDetailsElement>('details[open]')) {
    const panel = sub.querySelector<HTMLElement>(':scope > .drawing-submenu-popover');
    if (!panel || inline) continue;
    const row = sub.getBoundingClientRect();
    panel.style.maxHeight = `${height}px`;
    panel.style.overflowY = 'auto';
    panel.style.top = `${Math.max(top - row.top, Math.min(-2, bottom - row.top - panel.offsetHeight))}px`;
  }
}

function MenuBranch({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const pointerType = useRef('');
  return <details className="drawing-submenu" data-drawing-submenu={id}
    onToggle={event => {
      const menu = event.currentTarget.closest<HTMLDetailsElement>('[data-drawing-menu]');
      if (menu?.open) placeMenu(menu);
    }}
    onPointerEnter={event => {
      if (event.pointerType === 'mouse' && !event.currentTarget.closest('[data-inline="true"]')) openSubmenu(event.currentTarget);
    }}
    onPointerLeave={event => {
      if (event.pointerType === 'mouse' && !event.currentTarget.closest('[data-inline="true"]') &&
        !event.currentTarget.contains(document.activeElement)) event.currentTarget.open = false;
    }}>
    <summary className="drawing-menu-item" onPointerDown={event => { pointerType.current = event.pointerType; }}
      onClick={event => {
        event.preventDefault();
        const branch = event.currentTarget.parentElement as HTMLDetailsElement;
        if (branch.open && (!event.detail || pointerType.current !== 'mouse' || branch.closest('[data-inline="true"]'))) branch.open = false;
        else openSubmenu(branch);
      }}
      onKeyDown={event => {
        if (event.key !== 'ArrowRight') return;
        event.preventDefault(); event.stopPropagation();
        const branch = event.currentTarget.parentElement as HTMLDetailsElement;
        openSubmenu(branch);
        branch.querySelector<HTMLElement>('.drawing-submenu-popover button:not(:disabled)')?.focus();
      }}>
      <span className="drawing-menu-item-icon" />
      <span className="drawing-menu-item-label">{title}</span>
      <span className="drawing-menu-chevron" aria-hidden="true"><DrawingIcon name="chevron" size={14} /></span>
    </summary>
    <div className="drawing-submenu-popover" role="group" aria-label={title} onKeyDown={event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'Escape') return;
      event.preventDefault(); event.stopPropagation();
      const branch = event.currentTarget.parentElement as HTMLDetailsElement;
      branch.open = false; branch.querySelector<HTMLElement>('summary')?.focus();
    }}>{children}</div>
  </details>;
}

export function DrawingMenuBar({ resolve, toolSections, toolRow, openMenu, summary, onKeyDown, label }: {
  resolve: DrawingCommandResolver;
  toolSections: ReadonlyArray<{ id: string; label: string; tools: readonly DrawingToolId[] }>;
  toolRow: (tool: DrawingToolId) => ReactNode;
  openMenu: string | null;
  summary: (id: DrawingMenuId, text: string) => ReactNode;
  onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
  label: string;
}) {
  const words = useDrawingCommandText();
  const nav = useRef<HTMLElement>(null);
  const typed = useRef<{ level: Element; prefix: string; at: number } | null>(null);
  function navigate(event: React.KeyboardEvent<HTMLElement>) {
    const target = event.target;
    const level = target instanceof HTMLElement ? target.closest('.drawing-submenu-popover, .drawing-menu-popover') : null;
    if (!level || !target || event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey ||
        event.key.length !== 1 || !event.key.trim()) {
      typed.current = null;
      onKeyDown(event);
      return;
    }
    const key = fold(event.key), now = performance.now(), previous = typed.current;
    const continued = previous && previous.level === level && now - previous.at < 700;
    const prefix = continued && previous.prefix !== key ? previous.prefix + key : key;
    typed.current = { level, prefix, at: now };
    const choices = Array.from(level.querySelectorAll<HTMLElement>('button:not(:disabled), summary'))
      .filter(row => row.closest('.drawing-submenu-popover, .drawing-menu-popover') === level && row.getClientRects().length);
    // Repeated initials cycle; additional letters refine the item under focus first.
    const start = Math.max(0, choices.indexOf(target as HTMLElement) + (prefix.length === 1 ? 1 : 0));
    const ordered = [...choices.slice(start), ...choices.slice(0, start)];
    const match = ordered.find(row => {
      const name = row.getAttribute('aria-label') ?? row.querySelector('.drawing-menu-item-label')?.textContent ?? row.textContent ?? '';
      return fold(name.trim()).startsWith(prefix);
    });
    event.preventDefault();
    event.stopPropagation();
    match?.focus();
  }
  useLayoutEffect(() => {
    typed.current = null;
    const menu = nav.current?.querySelector<HTMLDetailsElement>('[data-drawing-menu][open]');
    if (!openMenu || !menu) return;
    const update = () => placeMenu(menu);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(menu.closest('.drawing-workspace')!);
    window.addEventListener('scroll', update, true); window.addEventListener('resize', update);
    return () => {
      observer.disconnect(); window.removeEventListener('scroll', update, true); window.removeEventListener('resize', update);
      for (const branch of menu.querySelectorAll<HTMLDetailsElement>('details[open]')) branch.open = false;
    };
  }, [openMenu, words]);
  const usedIds = new Set<string>();
  const entries = (items: readonly DrawingMenuEntry[]): ReactNode[] => items.map((entry, index) => {
    if (entry === '-') return <hr key={index} />;
    if (typeof entry === 'object' && 'embed' in entry) {
      return toolSections.map(section => <MenuBranch key={section.id} id={section.id} title={section.label}>{section.tools.map(toolRow)}</MenuBranch>);
    }
    if (typeof entry === 'object') return <MenuBranch key={'submenu-' + entry.sub} id={entry.sub} title={words.submenus[entry.sub]}>{entries(entry.items)}</MenuBranch>;
    const spec: DrawingCommandSpec = drawingCommands[entry];
    const testId = spec.testId && !usedIds.has(spec.testId) ? spec.testId : undefined;
    if (testId) usedIds.add(testId);
    return <MenuCommand key={entry} id={entry} state={resolve(entry)} testId={testId} />;
  });
  return <nav className="drawing-menus" aria-label={label} onKeyDown={navigate} ref={nav}>
    {drawingMenuBar.map(menu => <details key={menu.id} className="drawing-menu" data-drawing-menu={menu.id} open={openMenu === menu.id}>
      {summary(menu.id, words.menus[menu.id])}
      <div className="drawing-menu-popover drawing-menu-popover--list">{entries(menu.items)}</div>
    </details>)}
  </nav>;
}

export function DrawingExportDialog({ open, title, closeLabel, onClose, children }: {
  open: boolean; title: string; closeLabel: string; onClose: () => void; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      el.showModal();
      el.querySelector<HTMLSelectElement>('select:not(:disabled)')?.focus();
    } else if (!open && el.open) {
      el.close();
      if (opener.current?.isConnected && opener.current !== document.body && opener.current.getClientRects().length) opener.current.focus();
      else el.closest('.drawing-workspace')?.querySelector<HTMLElement>('[data-drawing-menu="file"] > summary')?.focus();
    }
  }, [open]);
  return <dialog ref={dialog} className="drawing-export-dialog" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <header><h2 id={titleId}>{title}</h2><button type="button" onClick={onClose} aria-label={closeLabel}><DrawingIcon name="close" /></button></header>
    {children}
  </dialog>;
}

export interface QuickAccessItem { key: string; kind: 'command' | 'tool'; label: string; alias: string; path: string; keys?: string; icon: string; enabled: boolean; checked?: boolean; run: () => void }

const fold = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Every word of the query must appear in the label, path, English alias or keys. */
export function matchQuickAccess(items: readonly QuickAccessItem[], query: string): QuickAccessItem[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [...items];
  const scored = items.map(item => {
    const label = fold(item.label), haystack = fold(`${item.label} ${item.alias} ${item.path} ${item.keys ?? ''}`);
    if (!words.every(word => haystack.includes(word))) return null;
    const score = (label.startsWith(words[0]) ? 0 : label.includes(words[0]) ? 1 : 2) + (item.enabled ? 0 : 3);
    return { item, score };
  }).filter((entry): entry is { item: QuickAccessItem; score: number } => !!entry);
  return scored.sort((a, b) => a.score - b.score || a.item.label.localeCompare(b.item.label)).map(entry => entry.item);
}

export function buildQuickAccessItems(resolve: DrawingCommandResolver, tools: ReadonlyArray<{ id: DrawingToolId; label: string; icon: string; enabled: boolean; active: boolean; section: DrawingToolSection; family: string; run: () => void }>,
  words: ReturnType<typeof useDrawingCommandText>): QuickAccessItem[] {
  const english = drawingCommandDictionaries.en;
  const commands = (Object.keys(drawingCommands) as DrawingCommandId[]).filter(id => id !== 'quickAccess').map(id => {
    const spec: DrawingCommandSpec = drawingCommands[id]; const state = resolve(id);
    const path = (drawingCommandPath(id) ?? []).map(part => part in words.menus ? words.menus[part as DrawingMenuId] : words.submenus[part as keyof typeof words.submenus]).join(' › ');
    return { key: `command:${id}`, kind: 'command' as const, label: words.commands[id].replace(/…$/, ''), alias: english.commands[id], path, keys: spec.keys, icon: spec.icon, enabled: state.enabled, checked: spec.check ? !!state.checked : undefined, run: state.run };
  });
  const toolItems = tools.map(tool => ({ key: `tool:${tool.id}`, kind: 'tool' as const, label: tool.label,
    alias: [english.tools[tool.id] ?? tool.id, english.sections[tool.section], english.groups[tool.family]].join(' '),
    path: [words.menus.tools, words.sections[tool.section], words.groups[tool.family]].join(' › '),
    keys: drawingToolKeys[tool.id], icon: tool.icon, enabled: tool.enabled, checked: tool.active || undefined, run: tool.run }));
  return [...toolItems, ...commands];
}

/** Quick access (Ctrl+/) and the keyboard sheet (F1) share one dialog. */
export function DrawingQuickAccess({ mode, items, onClose, onMode }: {
  mode: 'search' | 'shortcuts'; items: QuickAccessItem[]; onClose: () => void; onMode: (mode: 'search' | 'shortcuts') => void;
}) {
  const words = useDrawingCommandText();
  const titleId = useId(), listId = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(typeof document === 'undefined' ? null : document.activeElement);
  const results = useMemo(() => matchQuickAccess(items, query), [items, query]);
  useEffect(() => { setActive(0); }, [query]);
  useEffect(() => {
    (mode === 'search' ? input.current : dialog.current?.querySelector<HTMLElement>('button'))?.focus();
  }, [mode]);
  useEffect(() => () => { if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus(); }, []);
  useEffect(() => { dialog.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView?.({ block: 'nearest' }); }, [active]);
  function run(item: QuickAccessItem | undefined) {
    if (!item?.enabled) return;
    opener.current = null; onClose(); requestAnimationFrame(item.run);
  }
  function keys(event: React.KeyboardEvent) {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); onClose(); return; }
    if (event.key === 'Tab') {
      const focusable = Array.from(dialog.current?.querySelectorAll<HTMLElement>('input,button:not(:disabled)') ?? []);
      if (!focusable.length) return;
      const index = focusable.indexOf(document.activeElement as HTMLElement);
      if (event.shiftKey && index <= 0) { event.preventDefault(); focusable[focusable.length - 1].focus(); }
      else if (!event.shiftKey && index === focusable.length - 1) { event.preventDefault(); focusable[0].focus(); }
      return;
    }
    if (mode !== 'search' || event.target !== input.current) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(index => results.length ? (index + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length : 0);
    } else if (event.key === 'Enter') { event.preventDefault(); run(results[active]); }
  }
  const commandRows = items.filter(item => item.kind === 'command' && item.keys);
  const toolRows = items.filter(item => item.kind === 'tool' && item.keys);
  return <div className="drawing-quick-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={dialog} className={`drawing-quick drawing-quick--${mode}`} role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={keys} data-testid="drawing-quick-access">
      <header className="drawing-quick-head">
        <div className="drawing-quick-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'search'} onClick={() => onMode('search')} id={mode === 'search' ? titleId : undefined}>
            <DrawingIcon name="command-search" size={16} />{words.ui.quickAccessTitle}<kbd>{formatDrawingKeys('Ctrl+/')}</kbd></button>
          <button type="button" role="tab" aria-selected={mode === 'shortcuts'} onClick={() => onMode('shortcuts')} id={mode === 'shortcuts' ? titleId : undefined}>
            <DrawingIcon name="shortcuts" size={16} />{words.ui.shortcutsTitle}<kbd>F1</kbd></button>
        </div>
        <button type="button" className="drawing-quick-close" aria-label={words.ui.close} onClick={onClose}><DrawingIcon name="close" size={16} /></button>
      </header>
      {mode === 'search' ? <>
        <input ref={input} className="drawing-quick-input" type="search" role="combobox" aria-expanded="true" aria-controls={listId}
          aria-activedescendant={results[active] ? `${listId}-${active}` : undefined} placeholder={words.ui.quickAccessPlaceholder}
          aria-label={words.ui.quickAccessPlaceholder} value={query} onChange={event => setQuery(event.target.value)} data-testid="drawing-quick-input" />
        <ul className="drawing-quick-list" role="listbox" id={listId} aria-label={words.ui.quickAccessTitle}>
          {results.map((item, index) => <li key={item.key} id={`${listId}-${index}`} role="option" aria-selected={index === active} aria-disabled={!item.enabled || undefined}
            data-index={index} className={index === active ? 'is-active' : undefined} onPointerMove={() => setActive(index)} onClick={() => run(item)}>
            <span className="drawing-quick-icon"><DrawingIcon name={item.checked ? 'check' : item.icon} size={16} /></span>
            <span className="drawing-quick-label">{item.label}<small>{item.path}</small></span>
            {item.keys && <kbd>{formatDrawingKeys(item.keys)}</kbd>}
          </li>)}
          {!results.length && <li className="drawing-quick-empty" role="presentation">{words.ui.quickAccessEmpty}</li>}
        </ul>
        <footer className="drawing-quick-foot" aria-hidden="true">{words.ui.quickAccessHint}</footer>
      </> : <div className="drawing-quick-sheet" data-testid="drawing-shortcut-sheet">
        <section><h3>{words.ui.shortcutsTools}</h3><dl>{toolRows.map(item => <div key={item.key}><dt><DrawingIcon name={item.icon} size={14} />{item.label}</dt><dd><kbd>{formatDrawingKeys(item.keys!)}</kbd></dd></div>)}</dl></section>
        <section><h3>{words.ui.shortcutsCommands}</h3><dl>{commandRows.map(item => <div key={item.key}><dt><DrawingIcon name={item.icon} size={14} />{item.label}<small>{item.path}</small></dt><dd><kbd>{formatDrawingKeys(item.keys!)}</kbd></dd></div>)}</dl>
          <p className="drawing-help">{words.ui.shortcutsContext}: {words.ui.alignKeysNote}</p></section>
      </div>}
    </div>
  </div>;
}
