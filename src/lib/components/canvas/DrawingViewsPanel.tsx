import React, { useRef, useState } from 'react';
import { useEditor, useValue } from '@tldraw/tldraw';
import { drawingCommands } from './drawing-command-map';
import { useDrawingCommandText } from './drawing-command-copy';
import type { DrawingCommandResolver } from './DrawingCommandUi';
import { DrawingIcon } from './drawing-icons';
import { currentDrawingPose } from './drawing-camera';
import {
  changeDrawingViews, readDrawingViews, recallDrawingView, validViewName,
  VIEW_LIMIT, VIEW_NAME_LIMIT, type DrawingViews
} from './drawing-views';
import './drawing-views.css';

const viewTools = ['previousView', 'nextView', 'fitPage', 'fitPageWidth', 'fitPageHeight', 'fit-selection', 'fitArtwork', 'zoom-reset'] as const;

export function DrawingViewTools({ resolve }: { resolve: DrawingCommandResolver }) {
  const { commands } = useDrawingCommandText();
  return <div className="drawing-view-tools">
    {viewTools.map(id => {
      const item = resolve(id);
      return <button key={id} type="button" className="drawing-button" disabled={!item.enabled}
        title={commands[id]} aria-label={commands[id]} data-view-command={id} onClick={item.run}>
        <DrawingIcon name={drawingCommands[id].icon}/>
      </button>;
    })}
  </div>;
}

export function DrawingViewsPanel({ resolve }: { resolve: DrawingCommandResolver }) {
  const editor = useEditor();
  const { ui } = useDrawingCommandText();
  const snapshot = useValue('Views saved on the active page', () => readDrawingViews(editor), [editor]);
  const locked = useValue('Read-only drawing views', () => editor.getInstanceState().isReadonly, [editor]);
  const selected = useValue('Current named view', () => {
    const pose = currentDrawingPose(editor);
    return snapshot?.views.findIndex(v => Math.abs(v.zoom - pose.zoom) < pose.zoom * 1e-8 &&
      Math.hypot(v.x - pose.x, v.y - pose.y) * pose.zoom < .25);
  }, [editor, snapshot]);
  const [name, setName] = useState('');
  const [rename, setRename] = useState<{ snapshot: DrawingViews; index: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const views = snapshot?.views ?? [];
  const full = !rename && views.length >= VIEW_LIMIT;
  const valid = validViewName(views, name, rename?.index);

  function reset() {
    setRename(null);
    setName('');
    setFailed(false);
  }
  function change(change: Parameters<typeof changeDrawingViews>[2]) {
    const target = change.kind === 'rename' ? rename?.snapshot : snapshot;
    if (!target || !changeDrawingViews(editor, target, change)) { setFailed(true); return; }
    reset();
  }
  return <section className="drawing-views" data-testid="drawing-views-panel">
    <DrawingViewTools resolve={resolve}/>
    {snapshot && !locked && <form onSubmit={event => {
      event.preventDefault();
      if (valid && !full) change(rename ? { kind: 'rename', index: rename.index, name } : { kind: 'add', name });
    }}>
      <input ref={input} type="text" value={name} data-testid="drawing-view-name" maxLength={VIEW_NAME_LIMIT}
        aria-label={ui.viewName} placeholder={ui.viewName} autoComplete="off" disabled={full}
        aria-invalid={!!name && !valid}
        onChange={event => { setName(event.currentTarget.value); setFailed(false); }}
        onKeyDown={event => {
          event.stopPropagation();
          if (event.key === 'Escape') { event.preventDefault(); reset(); editor.focus(); }
        }} />
      <button type="submit" className="drawing-button" disabled={!valid || full}
        aria-label={rename ? ui.viewSaveName : ui.viewSave} title={rename ? ui.viewSaveName : ui.viewSave}
        data-testid="drawing-view-save"><DrawingIcon name={rename ? 'check' : 'save'}/></button>
      {rename && <button type="button" className="drawing-button" aria-label={ui.close} title={ui.close}
        onClick={reset}><DrawingIcon name="close"/></button>}
    </form>}
    {!snapshot || failed || !locked && (full || name && !valid) ?
      <p className="drawing-help" role="status">{!snapshot ? ui.viewInvalid : failed ? ui.viewFailed : full ? ui.viewLimit : ui.viewDuplicate}</p>
      : !views.length && <p className="drawing-help">{ui.viewEmpty}</p>}
    {snapshot && views.map((view, index) => <div key={view.name} className="drawing-view-row" data-testid="drawing-view-row">
      <button type="button" className="drawing-view-go" aria-current={index === selected ? 'location' : undefined}
        aria-label={view.name} title={view.name} onClick={() => {
          const ok = recallDrawingView(editor, snapshot, index);
          setFailed(!ok);
          if (ok) editor.focus();
        }}>
        <span>{view.name}</span><small>{Number((view.zoom * 100).toPrecision(4))}%</small>
      </button>
      {!locked && <>
        <button type="button" className="drawing-button" title={ui.viewUpdate} aria-label={ui.viewUpdate + ' · ' + view.name}
          disabled={!!rename} data-testid="drawing-view-update" onClick={() => change({ kind: 'update', index })}>
          <DrawingIcon name="save" size={15}/>
        </button>
        <button type="button" className="drawing-button" title={ui.viewRename} aria-label={ui.viewRename + ' · ' + view.name}
          data-testid="drawing-view-rename" onClick={() => {
            setRename({ snapshot, index }); setName(view.name); setFailed(false);
            requestAnimationFrame(() => { input.current?.focus(); input.current?.select(); });
          }}><DrawingIcon name="view-rename" size={15}/></button>
        <button type="button" className="drawing-button" title={ui.viewDelete} aria-label={ui.viewDelete + ' · ' + view.name}
          disabled={!!rename} data-testid="drawing-view-delete" onClick={() => change({ kind: 'delete', index })}>
          <DrawingIcon name="delete" size={15}/>
        </button>
      </>}
    </div>)}
  </section>;
}
