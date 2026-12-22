import React, { useLayoutEffect, useRef, useState } from 'react';
import type { DrawingDocker } from './drawing-command-map';
import type { DrawingLabel } from './drawing-copy';
import { DrawingIcon } from './drawing-icons';
import './drawing-dockers.css';

const groups: readonly { label: DrawingLabel; modes: readonly DrawingDocker[] }[] = [
  { label: 'dockerObject', modes: ['properties', 'objects', 'text', 'arrange'] },
  { label: 'dockerPrecision', modes: ['measure', 'guides', 'snap', 'views', 'pen'] },
  { label: 'dockerProduction', modes: ['cad', 'clipart'] },
];

export const drawingDockerModes = groups.flatMap(group => group.modes);

interface DockerNavigation {
  label: (key: DrawingLabel) => string;
  panelLabel: (mode: DrawingDocker) => string;
  onSelect: (mode: DrawingDocker | null) => void;
}

export function DrawingDockerTitle({ activePanel, label, panelLabel, onSelect, onClose }: DockerNavigation & {
  activePanel: DrawingDocker; onClose: () => void;
}) {
  return <div className="drawing-docker-title">
    <DrawingIcon name={activePanel}/>
    <div className="drawing-docker-heading">
      <h2>{panelLabel(activePanel)}</h2>
      <DrawingIcon name="chevron" size={12}/>
      <select className="drawing-docker-switcher" data-testid="drawing-docker-switcher" aria-label={label('panels')}
        value={activePanel} onChange={event => onSelect(event.target.value as DrawingDocker)}>
        {groups.map(group => <optgroup key={group.label} label={label(group.label)}>
          {group.modes.map(mode => <option key={mode} value={mode}>{panelLabel(mode)}</option>)}
        </optgroup>)}
      </select>
    </div>
    <button type="button" className="drawing-button drawing-docker-collapse" aria-label={label('closePanel')} title={label('closePanel')}
      data-testid="drawing-docker-collapse" onClick={onClose}><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m3 4 4 4-4 4m5-8 4 4-4 4"/></svg></button>
  </div>;
}

export function DrawingDockerTabs({ panel, contentId, label, panelLabel, onSelect }: DockerNavigation & {
  panel: DrawingDocker | null; contentId: string;
}) {
  const [focusMode, setFocusMode] = useState<DrawingDocker>(panel ?? 'properties');
  const tabs = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!panel) return;
    setFocusMode(panel);
    const rail = tabs.current?.parentElement;
    const active = tabs.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (!rail || !active) return;
    // Opening a docker from a menu must expose its tab without scrolling the drawing.
    const bounds = rail.getBoundingClientRect(), tab = active.getBoundingClientRect();
    if (tab.top < bounds.top) rail.scrollTop += tab.top - bounds.top;
    else if (tab.bottom > bounds.bottom) rail.scrollTop += tab.bottom - bounds.bottom;
  }, [panel]);
  return <div ref={tabs} className="drawing-docker-tabs" role="toolbar" aria-label={label('panels')} aria-orientation="vertical"
    onKeyDown={event => {
      if (event.key === 'Escape' && panel) {
        event.preventDefault(); event.stopPropagation();
        event.currentTarget.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
        onSelect(null);
        return;
      }
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
      const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
      const index = buttons.indexOf(event.target as HTMLButtonElement);
      if (index < 0) return;
      event.preventDefault();
      event.stopPropagation();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
      buttons[next].focus();
    }}>
    {groups.map(group => <div key={group.label} role="group" className="drawing-docker-group" aria-label={label(group.label)}>
      {group.modes.map(mode => <button key={mode} type="button" className="drawing-docker-tab" data-testid={`drawing-${mode}-toggle`}
        data-primary={mode === 'properties' || mode === 'objects' ? true : undefined}
        title={panelLabel(mode)} aria-label={panelLabel(mode)} aria-controls={contentId} aria-expanded={panel === mode}
        aria-pressed={panel === mode} tabIndex={focusMode === mode ? 0 : -1} onFocus={() => setFocusMode(mode)}
        onClick={() => onSelect(panel === mode ? null : mode)}>
        <DrawingIcon name={mode}/><span className="drawing-docker-tab-name">{panelLabel(mode)}</span>
      </button>)}
    </div>)}
  </div>;
}
