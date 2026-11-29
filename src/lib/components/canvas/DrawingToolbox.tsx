import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ariaDrawingKeys, drawingToolbox, drawingToolKeys, type DrawingToolId } from './drawing-command-map';
import { useDrawingCommandText } from './drawing-command-copy';
import { DrawingIcon } from './drawing-icons';
import { FloatingToolPalette } from './FloatingToolPalette';
import './drawing-toolbox.css';

type Section = (typeof drawingToolbox)[number];
type Group = Section['groups'][number];
interface Props {
  name: string;
  namesLabel: string;
  moreLabel: string;
  floatLabel: string;
  moveLabel: string;
  closeLabel: string;
  sectionLabel: (id: Section['id']) => string;
  groupLabel: (group: Group) => string;
  toolLabel: (tool: DrawingToolId) => string;
  buttonLabel: (tool: DrawingToolId) => string;
  shortcuts: Record<string, string>;
  currentTool: string;
  remembered: Partial<Record<string, DrawingToolId>>;
  active: (tool: DrawingToolId) => boolean;
  enabled: (tool: DrawingToolId) => boolean;
  choose: (tool: DrawingToolId) => void;
  doubleClick: (tool: DrawingToolId) => void;
  openId: string | null;
  toggle: (group: Group, trigger: HTMLButtonElement) => void;
  close: () => void;
  root: HTMLElement | null;
  position: React.CSSProperties;
}

function arrowFocus(event: React.KeyboardEvent, buttons: HTMLButtonElement[], from: Element | null = event.target as Element) {
  const index = buttons.findIndex(button => button === from);
  if (index < 0 || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return false;
  event.preventDefault();
  event.stopPropagation();
  const last = buttons.length - 1;
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? last
    : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
  buttons[next].focus();
  return true;
}

const customizeKey = 'oms-draw-hidden-tool-groups';
const toolGroups = drawingToolbox.flatMap(section => section.groups);
function loadHiddenGroups(): Set<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(customizeKey) ?? '[]');
    if (Array.isArray(value)) return new Set(toolGroups.filter(group => group.id !== 'select' && value.includes(group.id)).map(group => group.id));
  } catch { /* Invalid or unavailable local preferences use the complete toolbox. */ }
  return new Set();
}

export function DrawingToolbox(props: Props) {
  const { ui } = useDrawingCommandText();
  const [hidden, setHidden] = useState(loadHiddenGroups);
  const [customizing, setCustomizing] = useState(false);
  const customizeId = useId(), customizeTrigger = useRef<HTMLButtonElement>(null), customPanel = useRef<HTMLDivElement>(null);
  function saveHidden(next: Set<string>) {
    setHidden(next);
    if (next.has(tabGroup)) setTabGroup('select');
    try { localStorage.setItem(customizeKey, JSON.stringify([...next])); } catch { /* In-memory when storage is disabled. */ }
    if (props.openId && next.has(props.openId)) props.close();
  }
  function finishCustomize() {
    setCustomizing(false);
    customizeTrigger.current?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    const panel = customPanel.current, root = props.root, trigger = customizeTrigger.current;
    if (!customizing || !panel || !root || !trigger) return;
    const place = () => {
      const bounds = root.getBoundingClientRect(), rail = trigger.getBoundingClientRect();
      panel.style.left = Math.max(4, Math.min(rail.right - bounds.left + 2, root.clientWidth - panel.offsetWidth - 4)) + 'px';
      panel.style.top = Math.max(4, Math.min(rail.bottom - bounds.top - panel.offsetHeight, root.clientHeight - panel.offsetHeight - 4)) + 'px';
    };
    place();
    panel.querySelector<HTMLInputElement>('input:enabled')?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !panel.contains(event.target) && !trigger.contains(event.target)) setCustomizing(false);
    };
    const observer = new ResizeObserver(place);
    observer.observe(root); observer.observe(panel);
    root.ownerDocument.addEventListener('pointerdown', outside, true);
    root.ownerDocument.addEventListener('scroll', place, true);
    return () => {
      observer.disconnect();
      root.ownerDocument.removeEventListener('pointerdown', outside, true);
      root.ownerDocument.removeEventListener('scroll', place, true);
    };
  }, [customizing, props.root]);

  const [showNames, setShowNames] = useState(() => {
    try { return localStorage.getItem('oms-draw-tool-names') === 'on'; } catch { return false; }
  });
  const [doubleColumn, setDoubleColumn] = useState(() => {
    try { return localStorage.getItem('oms-draw-tool-columns') === '2'; } catch { return false; }
  });
  function changeLayout(names: boolean, double: boolean) {
    props.close();
    setShowNames(names);
    setDoubleColumn(double);
    try {
      localStorage.setItem('oms-draw-tool-names', names ? 'on' : 'off');
      localStorage.setItem('oms-draw-tool-columns', double ? '2' : '1');
    } catch { /* Keep this workspace usable with private storage. */ }
  }
  const popupId = useId();
  const popup = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const tearOffStart = useRef<{ pointer: number; x: number; y: number } | null>(null);
  const focusRequest = useRef<string | null>(null);
  const [tabGroup, setTabGroup] = useState('select');
  const [palettes, setPalettes] = useState<Array<{ group: Group; x: number; y: number }>>([]);
  const opened = toolGroups.find(group => group.id === props.openId);
  function focusPopup() {
    const panel = popup.current;
    (panel?.querySelector<HTMLElement>('[aria-checked="true"]:not(:disabled)') ??
      panel?.querySelector<HTMLElement>('[role="menuitemradio"]:not(:disabled)') ?? panel)?.focus();
  }
  useLayoutEffect(() => {
    if (props.openId && focusRequest.current === props.openId) focusPopup();
    focusRequest.current = null;
  }, [props.openId]);
  useLayoutEffect(() => {
    // A change to read-only mode can disable the last focused tool.
    if (!rail.current?.querySelector('[data-rail-focus][tabindex="0"]:not(:disabled)')) setTabGroup('select');
  });
  function show(group: Group, trigger: HTMLButtonElement, focus: boolean) {
    if (props.openId === group.id) { if (focus) focusPopup(); return; }
    focusRequest.current = focus ? group.id : null;
    props.toggle(group, trigger);
  }
  function closePalette(id: string) {
    setPalettes(previous => previous.filter(item => item.group.id !== id));
    rail.current?.querySelector<HTMLElement>(`[data-drawing-tool-group="${id}"] [data-rail-focus]`)?.focus();
  }
  function floatGroup(group: Group, drop?: { x: number; y: number }) {
    const rootBounds = props.root?.getBoundingClientRect(), bounds = popup.current?.getBoundingClientRect();
    if (!rootBounds || !bounds) return;
    const x = (drop?.x ?? bounds.left + 12) - rootBounds.left;
    const y = (drop?.y ?? bounds.top) - rootBounds.top;
    setPalettes(previous => [...previous.filter(item => item.group.id !== group.id), { group, x, y }]);
    props.close();
  }
  function returnFocus() {
    const group = rail.current?.querySelector<HTMLElement>('[data-toolbox-expanded="true"]');
    const trigger = group?.querySelector<HTMLButtonElement>('[data-rail-focus]');
    trigger?.focus();
    props.close();
  }
  return <>
    <button type="button" className="drawing-toolbox-layout" aria-label={props.namesLabel} title={props.namesLabel}
      data-testid="drawing-tool-names" aria-pressed={showNames} onClick={() => changeLayout(!showNames, doubleColumn)}>
      <svg viewBox="0 0 18 16" width="16" height="16" fill="none" stroke="currentColor" aria-hidden="true">
        <path d="M1.5 2h15v12h-15zM6 2v12M8 6h6M8 10h6"/>
      </svg><span>{props.name}</span>
    </button>
    <div role="toolbar" aria-label={props.name} aria-orientation="vertical" className="drawing-tools drawing-corel-tools" data-columns={!showNames && doubleColumn ? 2 : 1} ref={rail}
      onKeyDown={event => {
        if (event.ctrlKey || event.metaKey || event.altKey && event.key !== 'ArrowDown') return;
        if (event.key === 'Tab' && props.openId) props.close();
        const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-rail-focus]:not(:disabled)'));
        const from = (event.target as Element).closest('.drawing-tool-group')?.querySelector('[data-rail-focus]') ?? null;
        if (!event.altKey && arrowFocus(event, focusable, from)) props.close();
      }}>
      {drawingToolbox.filter(section => section.groups.some(group => !hidden.has(group.id))).map(section => <div className="drawing-tool-section" key={section.id} role="group" aria-label={props.sectionLabel(section.id)}>
        {section.groups.filter(group => !hidden.has(group.id)).map(group => {
          const active = group.tools.find(tool => tool === props.currentTool && props.active(tool)) ?? group.tools.find(props.active);
          const tool = active ?? props.remembered[group.id] ?? group.tools[0];
          const keys = drawingToolKeys[tool];
          const disabled = !props.enabled(tool), multiple = group.tools.length > 1, expanded = props.openId === group.id;
          const more = `${props.moreLabel}: ${props.groupLabel(group)}`;
          const tabIndex = tabGroup === group.id ? 0 : -1;
          function openKeys(event: React.KeyboardEvent<HTMLButtonElement>) {
            if (!multiple || !(event.key === 'ArrowRight' || event.altKey && event.key === 'ArrowDown') || event.ctrlKey || event.metaKey) return;
            event.preventDefault(); event.stopPropagation(); show(group, event.currentTarget, true);
          }
          return <div key={group.id} className="drawing-tool-group" data-drawing-tool-group={multiple ? group.id : undefined}
            data-toolbox-expanded={expanded} onFocus={() => setTabGroup(group.id)}
            onPointerEnter={event => {
              if (event.pointerType !== 'mouse' || event.buttons || !props.openId || !multiple || expanded) return;
              const trigger = event.currentTarget.querySelector<HTMLButtonElement>('.drawing-tool-expand');
              if (trigger) show(group, trigger, false);
            }}>
            <button type="button" className={`drawing-button${active ? ' is-active' : ''}`} aria-label={props.buttonLabel(tool)}
              title={props.buttonLabel(tool)} aria-pressed={!!active} aria-keyshortcuts={keys && ariaDrawingKeys(keys)}
              disabled={disabled} data-rail-focus={disabled ? undefined : ''} tabIndex={tabIndex}
              aria-controls={expanded ? popupId : undefined} onKeyDown={openKeys}
              onClick={() => props.choose(tool)} onDoubleClick={() => props.doubleClick(tool)}
              data-testid={tool === 'paint' ? 'drawing-paint' : `drawing-tool-${tool}`}><DrawingIcon name={tool} />
              <span className="drawing-rail-tool-name">{props.toolLabel(tool)}</span>
              {props.shortcuts[tool] && <kbd className="drawing-rail-shortcut">{props.shortcuts[tool]}</kbd>}</button>
            {multiple && <button type="button" className="drawing-tool-expand" aria-label={more} title={more}
              data-rail-focus={disabled ? '' : undefined} tabIndex={disabled ? tabIndex : -1}
              aria-haspopup="menu" aria-expanded={expanded} aria-controls={expanded ? popupId : undefined} onKeyDown={openKeys}
              onClick={event => {
                if (expanded) props.close();
                else show(group, event.currentTarget, event.detail === 0);
              }} data-testid={`drawing-tools-${group.id}`}><span aria-hidden="true" /></button>}
          </div>;
        })}
      </div>)}
      <button type="button" ref={customizeTrigger} className="drawing-customize-trigger" aria-label={ui.customizeTools}
        title={ui.customizeTools} aria-expanded={customizing} aria-haspopup="dialog" aria-controls={customizing ? customizeId : undefined}
        onClick={() => { props.close(); setCustomizing(!customizing); }} data-testid="drawing-customize-tools">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" stroke="currentColor" fill="none"/></svg>
      </button>
    </div>
    {customizing && props.root && createPortal(<div id={customizeId} role="dialog" aria-label={ui.customizeTools}
      ref={customPanel} className="drawing-customize-panel" onBlur={event => {
        if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== customizeTrigger.current) setCustomizing(false);
      }} onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finishCustomize(); }
      }}>
      <header><strong>{ui.customizeTools}</strong><button type="button" aria-label={props.closeLabel} onClick={finishCustomize}><DrawingIcon name="close" size={14}/></button></header>
      <label className="drawing-customize-layout"><span>{ui.toolboxLayout}</span>
        <select value={showNames ? 'names' : doubleColumn ? 'two' : 'one'} onChange={event => {
          const mode = event.target.value;
          changeLayout(mode === 'names', mode === 'names' ? doubleColumn : mode === 'two');
        }}>
          <option value="one">{ui.oneColumn}</option><option value="two">{ui.twoColumns}</option><option value="names">{props.namesLabel}</option>
        </select>
      </label>
      <div className="drawing-customize-options">{drawingToolbox.map(section => <fieldset key={section.id}><legend>{props.sectionLabel(section.id)}</legend>
        {section.groups.map(group => <label key={group.id}><input type="checkbox" disabled={group.id === 'select'}
          checked={!hidden.has(group.id)} onChange={event => {
            const next = new Set(hidden);
            if (event.target.checked) next.delete(group.id); else next.add(group.id);
            saveHidden(next);
          }}/><DrawingIcon name={group.tools[0]} size={15}/>{props.groupLabel(group)}</label>)}
      </fieldset>)}</div>
      <button className="drawing-customize-reset" type="button" disabled={!hidden.size} onClick={() => saveHidden(new Set())}>{ui.restoreTools}</button>
    </div>, props.root)}
    {opened && props.root && createPortal(<div id={popupId} role="menu" tabIndex={-1} ref={popup}
      className="drawing-tool-flyout drawing-corel-flyout" aria-label={props.groupLabel(opened)} style={props.position}
      onKeyDown={event => {
        if (event.ctrlKey || event.altKey || event.metaKey) return;
        if (event.key === 'Tab') {
          const detach = event.currentTarget.querySelector<HTMLButtonElement>('.drawing-flyout-detach');
          if (!event.shiftKey && detach && event.target !== detach) {
            event.preventDefault(); event.stopPropagation(); detach.focus();
          } else returnFocus();
          return;
        }
        if (event.key === 'Escape' || event.key === 'ArrowLeft') {
          event.preventDefault(); event.stopPropagation(); returnFocus(); return;
        }
        const choices = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]:not(:disabled)'));
        if (event.key === 'ArrowRight' && choices.length) {
          event.preventDefault(); event.stopPropagation();
          choices[(choices.indexOf(event.target as HTMLButtonElement) + 1) % choices.length].focus();
        } else arrowFocus(event, choices);
      }}>
      <h3 className="drawing-flyout-grip" title={props.floatLabel}
        onPointerDown={event => {
          if (event.button !== 0 || !event.isPrimary) return;
          tearOffStart.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerUp={event => {
          const start = tearOffStart.current;
          if (start?.pointer === event.pointerId && Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 5)
            floatGroup(opened, { x: event.clientX - 12, y: event.clientY - 10 });
        }}
        onLostPointerCapture={() => { tearOffStart.current = null; }}
      >{props.groupLabel(opened)}</h3>
      <div className="drawing-flyout-tools">{opened.tools.map(tool => <button type="button" key={tool} role="menuitemradio" aria-checked={props.active(tool)}
        disabled={!props.enabled(tool)} title={props.buttonLabel(tool)} tabIndex={-1} onClick={() => props.choose(tool)}
        data-testid={`drawing-flyout-${tool}`}>
        <DrawingIcon name={tool} /><span>{props.toolLabel(tool)}</span>
        {props.shortcuts[tool] && <kbd>{props.shortcuts[tool]}</kbd>}
      </button>)}</div>
      <button type="button" className="drawing-flyout-detach" title={props.floatLabel} aria-label={props.floatLabel}
        data-testid="drawing-float-tool-group" role="menuitem" onClick={() => floatGroup(opened)}>
        <DrawingIcon name="float-tools" size={14}/>
      </button>
    </div>, props.root, 'tool-flyout')}
    {props.root && palettes.map(({ group, x, y }) => createPortal(
      <FloatingToolPalette root={props.root!} initial={{ x, y }} name={props.groupLabel(group)}
        moveLabel={props.moveLabel} closeLabel={props.closeLabel} close={() => closePalette(group.id)}>
        {group.tools.map(tool => <button type="button" key={tool} aria-label={props.buttonLabel(tool)}
          title={props.buttonLabel(tool)} aria-pressed={props.active(tool)} disabled={!props.enabled(tool)}
          onClick={() => props.choose(tool)} data-testid={`drawing-palette-${tool}`}><DrawingIcon name={tool}/></button>)}
      </FloatingToolPalette>, props.root!, `palette-${group.id}-${x}-${y}`))}
  </>;
}
