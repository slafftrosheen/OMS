import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ariaDrawingKeys, drawingToolbox, drawingToolKeys, type DrawingToolId } from './drawing-command-map';
import { DrawingIcon } from './drawing-icons';
import './drawing-toolbox.css';

type Section = (typeof drawingToolbox)[number];
type Group = Section['groups'][number];
interface Props {
  name: string;
  moreLabel: string;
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

export function DrawingToolbox(props: Props) {
  const popupId = useId();
  const popup = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const focusRequest = useRef<string | null>(null);
  const [tabGroup, setTabGroup] = useState('select');
  const opened = drawingToolbox.flatMap(section => section.groups).find(group => group.id === props.openId);
  function focusPopup() {
    const panel = popup.current;
    (panel?.querySelector<HTMLElement>('[aria-checked="true"]:not(:disabled)') ??
      panel?.querySelector<HTMLElement>('button:not(:disabled)') ?? panel)?.focus();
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
  function returnFocus() {
    const group = rail.current?.querySelector<HTMLElement>('[data-toolbox-expanded="true"]');
    const trigger = group?.querySelector<HTMLButtonElement>('[data-rail-focus]');
    trigger?.focus();
    props.close();
  }
  return <>
    <div role="toolbar" aria-label={props.name} aria-orientation="vertical" className="drawing-tools drawing-corel-tools" ref={rail}
      onKeyDown={event => {
        if (event.ctrlKey || event.metaKey || event.altKey && event.key !== 'ArrowDown') return;
        if (event.key === 'Tab' && props.openId) props.close();
        const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-rail-focus]:not(:disabled)'));
        const from = (event.target as Element).closest('.drawing-tool-group')?.querySelector('[data-rail-focus]') ?? null;
        if (!event.altKey && arrowFocus(event, focusable, from)) props.close();
      }}>
      {drawingToolbox.map(section => <div className="drawing-tool-section" key={section.id} role="group" aria-label={props.sectionLabel(section.id)}>
        {section.groups.map(group => {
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
              data-testid={tool === 'paint' ? 'drawing-paint' : `drawing-tool-${tool}`}><DrawingIcon name={tool} /></button>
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
    </div>
    {opened && props.root && createPortal(<div id={popupId} role="menu" tabIndex={-1} ref={popup}
      className="drawing-tool-flyout drawing-corel-flyout" aria-label={props.groupLabel(opened)} style={props.position}
      onKeyDown={event => {
        if (event.ctrlKey || event.altKey || event.metaKey) return;
        if (event.key === 'Tab') { returnFocus(); return; }
        if (event.key === 'Escape' || event.key === 'ArrowLeft') {
          event.preventDefault(); event.stopPropagation(); returnFocus(); return;
        }
        const choices = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        if (event.key === 'ArrowRight' && choices.length) {
          event.preventDefault(); event.stopPropagation();
          choices[(choices.indexOf(event.target as HTMLButtonElement) + 1) % choices.length].focus();
        } else arrowFocus(event, choices);
      }}>
      <h3>{props.groupLabel(opened)}</h3>
      <div className="drawing-flyout-tools">{opened.tools.map(tool => <button type="button" key={tool} role="menuitemradio" aria-checked={props.active(tool)}
        disabled={!props.enabled(tool)} title={props.buttonLabel(tool)} tabIndex={-1} onClick={() => props.choose(tool)}
        data-testid={`drawing-flyout-${tool}`}>
        <DrawingIcon name={tool} /><span>{props.toolLabel(tool)}</span>
        {props.shortcuts[tool] && <kbd>{props.shortcuts[tool]}</kbd>}
      </button>)}</div>
    </div>, props.root, 'tool-flyout')}
  </>;
}
