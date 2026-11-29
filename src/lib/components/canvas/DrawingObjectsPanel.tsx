import { fitDrawingSelection } from './drawing-camera';
import { isProductionLayerHidden, isProductionLayerProtected, productionLayerMembers, readProductionLayers } from './cad-production-layers';
import { useCadText } from './cad-copy';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useEditor, useValue, type Editor, type TLShapeId } from '@tldraw/tldraw';
import { drawingObjectAlias, drawingObjectName, renameDrawingObject } from './drawing-operations';
import { toggleDrawingObjectLock } from './drawing-commands';
import { applyDrawingObjectOrder, canReorderDrawingObjects, captureDrawingObjectStack, drawingObjectAncestors, drawingObjectTree, prepareDrawingObjectOrder, reorderDrawingObjects, selectDrawingObject, type DrawingObjectOrderOperation, type DrawingObjectRow, type ObjectSelectionOptions, type ObjectStackAction } from './drawing-object-tree';
import { objectFamilies, objectFamily, type ObjectFamily } from './drawing-object-tree';
import { NumberDrawingObjects } from './NumberDrawingObjects';
import { DrawingIcon } from './drawing-icons';
import { useDrawingCommandText } from './drawing-command-copy';
import { useObjectTreeText } from './object-tree-copy';
import { CadProductionLayers } from './CadProductionLayers';
import './drawing-objects.css';

const rowDragType = 'application/x-oms-object-order';
const sessions = new WeakMap<Editor, { page: string; search: string; filter?: string | null; family?: ObjectFamily; collapsed: Set<TLShapeId> }>();

export function DrawingObjectsPanel({ focusRequest = 0, layerFocusRequest = 0 }: { focusRequest?: number; layerFocusRequest?: number } = {}) {
  const editor = useEditor(), t = useObjectTreeText(), helpId = useId();
  const { label } = useCadText();
  const shortcuts = useDrawingCommandText().commands.shortcuts;
  const state = useValue('drawing object hierarchy', () => ({ page: editor.getCurrentPageId(), shapes: editor.getCurrentPageShapesSorted(),
    selected: editor.getSelectedShapeIds(), readonly: editor.getInstanceState().isReadonly, canReorder: canReorderDrawingObjects(editor), stack: captureDrawingObjectStack(editor),
    locked: new Set(editor.getCurrentPageShapesSorted().filter(shape => editor.isShapeOrAncestorLocked(shape)).map(shape => shape.id)) }), [editor]);
  const saved = sessions.get(editor);
  const [search, setSearch] = useState(saved?.page === state.page ? saved.search : '');
  const [filter, setFilter] = useState<string | null | undefined>(saved?.page === state.page ? saved.filter : undefined);
  const [family, setFamily] = useState<ObjectFamily | undefined>(saved?.page === state.page ? saved.family : undefined);
  const [collapsed, setCollapsed] = useState<Set<TLShapeId>>(() => saved?.page === state.page ? saved.collapsed : new Set());
  const [focused, setFocused] = useState<TLShapeId | null>(null), [failed, setFailed] = useState(false);
  const [renaming, setRenaming] = useState(false), [draft, setDraft] = useState('');
  const [orderTarget, setOrderTarget] = useState<{ id: TLShapeId; signature: string } | null>(null);
  const rowRefs = useRef(new Map<TLShapeId, HTMLDivElement>()), nameRef = useRef<HTMLInputElement>(null), anchor = useRef<TLShapeId | null>(null);
  const drag = useRef<{ signature: string; targets: Set<TLShapeId>; marked?: HTMLDivElement } | null>(null);
  const [relativeOpen, setRelativeOpen] = useState(false);
  const relativeOrderRef = useRef<HTMLDetailsElement>(null), referenceRef = useRef<HTMLSelectElement>(null);
  const lastPage = useRef(state.page);
  useEffect(() => {
    if (lastPage.current !== state.page) { lastPage.current = state.page; setSearch(''); setFilter(undefined); setFamily(undefined); setCollapsed(new Set()); setFocused(null); anchor.current = null; }
  }, [state.page]);
  useEffect(() => { sessions.set(editor, { page: state.page, search, filter, family, collapsed }); }, [editor, state.page, search, filter, family, collapsed]);
  const { layers, members } = useValue('object tree production layers', () => {
    const layers = readProductionLayers(editor);
    return { layers, members: productionLayerMembers(editor.getCurrentPageShapesSorted(), layers) };
  }, [editor]);
  const activeFilter = filter !== undefined && members.has(filter) ? filter : undefined;
  const layerMembers = activeFilter === undefined ? undefined : members.get(activeFilter);
  const filtered = !!search.trim() || !!layerMembers || !!family;
  const families = useMemo(() => new Set(state.shapes.map(objectFamily)), [state.shapes]);
  const rows = useMemo(() => drawingObjectTree(state.shapes, collapsed, search, layerMembers, family), [state.shapes, collapsed, search, layerMembers, family]);
  const ids = rows.map(row => row.shape.id);
  const visibleIds = new Set(ids), selectedIds = new Set(state.selected);
  const selectableIds = rows.filter(row => !isProductionLayerHidden(row.shape) && (!layerMembers || layerMembers.has(row.shape.id)) && (!family || objectFamily(row.shape) === family)).map(row => row.shape.id);
  const selectableSet = new Set(selectableIds);
  const matched = filtered ? rows.filter(row => row.matched && selectableSet.has(row.shape.id)).map(row => row.shape.id) : [];
  const orderedSelection = state.selected.length > 1 ? state.shapes.filter(shape => selectedIds.has(shape.id)).reverse() : [];
  const tabId = focused && visibleIds.has(focused) ? focused : state.selected.find(id => visibleIds.has(id)) ?? ids[0];
  const single = state.selected.length === 1 ? state.shapes.find(shape => shape.id === state.selected[0]) : undefined;
  const alias = single ? drawingObjectAlias(single) : '';
  const renameDisabled = !single || state.readonly || [...editor.getShapeAndDescendantIds([single.id])].some(id => state.locked.has(id));
  useEffect(() => { setDraft(alias); setFailed(false); setRenaming(false); }, [single?.id, alias]);
  useEffect(() => { if (renaming) { nameRef.current?.focus(); nameRef.current?.select(); } }, [renaming]);
  useEffect(() => {
    if (!focusRequest || !relativeOrderRef.current) return;
    relativeOrderRef.current.open = true;
    const request = requestAnimationFrame(() => {
      if (referenceRef.current && !referenceRef.current.disabled) referenceRef.current.focus();
      else relativeOrderRef.current?.querySelector('summary')?.focus();
    });
    return () => cancelAnimationFrame(request);
  }, [focusRequest]);
  useEffect(() => { setOrderTarget(null); }, [state.stack?.signature]);
  const hasTargets = !!state.stack && state.stack.siblings.length > state.stack.selected.length;
  // A closed reference picker does not need an option for every object in a large import.
  const orderTargets = relativeOpen && state.stack ? state.stack.siblings.flatMap((shape, index, siblings) =>
    selectedIds.has(shape.id) ? [] : [{ shape, rank: siblings.length - index }]).reverse() : [];
  const target = orderTarget?.signature === state.stack?.signature ? orderTarget?.id : undefined;
  const order = (operation: DrawingObjectOrderOperation) => {
    const plan = prepareDrawingObjectOrder(editor, operation);
    // Bind a click to the selection/stack represented by the current controls.
    const ok = !!plan && plan.signature === state.stack?.signature && applyDrawingObjectOrder(editor, plan);
    setFailed(!ok);
    if (ok) setOrderTarget(null);
  };
  const focusRow = (id: TLShapeId | undefined) => { if (!id) return; setFocused(id); rowRefs.current.get(id)?.focus(); };
  const toggle = (id: TLShapeId) => { setCollapsed(previous => { const next = new Set(previous); if (next.has(id)) next.delete(id); else next.add(id); return next; }); };
  const select = (id: TLShapeId, options: ObjectSelectionOptions = {}) => {
    if (!selectableIds.includes(id)) return;
    setFailed(!selectDrawingObject(editor, selectableIds, id, { ...options, anchor: anchor.current }));
    if (!options.range || !anchor.current) anchor.current = id;
    setFocused(id);
  };
  const clearDropLine = () => {
    if (drag.current?.marked) { delete drag.current.marked.dataset.dropSide; drag.current.marked = undefined; }
  };
  const endDrag = () => { clearDropLine(); drag.current = null; };
  useEffect(() => {
    if (drag.current && drag.current.signature !== state.stack?.signature) endDrag();
  }, [state.stack?.signature]);
  const startDrag = (event: React.DragEvent, id: TLShapeId) => {
    endDrag();
    if (!editor.getSelectedShapeIds().includes(id)) select(id);
    const stack = captureDrawingObjectStack(editor);
    if (!stack || !stack.selected.includes(id) || stack.siblings.length === stack.selected.length) {
      event.preventDefault(); return;
    }
    const targets = new Set(stack.siblings.map(shape => shape.id));
    for (const selected of stack.selected) targets.delete(selected);
    drag.current = { signature: stack.signature, targets };
    event.dataTransfer.setData(rowDragType, 'move');
    event.dataTransfer.effectAllowed = 'move';
    event.stopPropagation();
  };
  const overRow = (event: React.DragEvent<HTMLDivElement>, id: TLShapeId, hidden: boolean, drop = false) => {
    const active = drag.current;
    if (!active || !event.dataTransfer.types.includes(rowDragType)) return;
    event.stopPropagation();
    const row = event.currentTarget;
    if (hidden || !active.targets.has(id) || state.stack?.signature !== active.signature) {
      clearDropLine(); event.dataTransfer.dropEffect = 'none'; return;
    }
    const bounds = row.getBoundingClientRect();
    const side = event.clientY < bounds.top + bounds.height / 2 ? 'front' : 'behind';
    event.preventDefault(); event.dataTransfer.dropEffect = 'move';
    if (drop) {
      endDrag();
      setFailed(!applyDrawingObjectOrder(editor, { signature: active.signature, operation: { kind: 'relative', target: id, side } }));
    } else if (row !== active.marked || row.dataset.dropSide !== side) {
      clearDropLine(); active.marked = row; row.dataset.dropSide = side;
    }
  };
  const reveal = () => {
    setSearch(''); setFilter(undefined); setFamily(undefined); setCollapsed(previous => {
      const next = new Set(previous);
      for (const id of state.selected) for (const parent of drawingObjectAncestors(state.shapes, id)) next.delete(parent);
      return next;
    });
    const id = state.selected[0]; if (id) { setFocused(id); requestAnimationFrame(() => focusRow(id)); }
  };
  const onTreeKey = (event: React.KeyboardEvent<HTMLDivElement>, row: DrawingObjectRow) => {
    if (event.target !== event.currentTarget) return;
    const index = ids.indexOf(row.shape.id), additive = event.ctrlKey || event.metaKey;
    let next: TLShapeId | undefined;
    if (additive && !event.altKey && !event.shiftKey && (event.key === 'PageUp' || event.key === 'PageDown')) {
      if (!state.readonly && selectableIds.includes(row.shape.id) && !state.locked.has(row.shape.id)) {
        if (!selectedIds.has(row.shape.id)) select(row.shape.id);
        setFailed(!reorderDrawingObjects(editor, event.key === 'PageUp' ? 'forward' : 'backward'));
      }
    } else if (event.key === 'ArrowDown') next = ids[Math.min(ids.length - 1, index + 1)];
    else if (event.key === 'ArrowUp') next = ids[Math.max(0, index - 1)];
    else if (event.key === 'Home') next = ids[0];
    else if (event.key === 'End') next = ids.at(-1);
    else if (event.key === 'ArrowRight') {
      if (row.children && !row.expanded && !filtered) toggle(row.shape.id);
      else if (rows[index + 1]?.parent === row.shape.id) next = rows[index + 1].shape.id;
    } else if (event.key === 'ArrowLeft') {
      if (row.children && row.expanded && !filtered) toggle(row.shape.id);
      else if (row.parent) next = row.parent;
    } else if (event.key === ' ' || event.key === 'Enter') select(row.shape.id, { toggle: additive, range: event.shiftKey });
    else if (event.key === 'F2' && selectableIds.includes(row.shape.id) && !state.readonly && !state.locked.has(row.shape.id)) {
      select(row.shape.id); setRenaming(true);
      // Selecting a different row resets the form; focus after that render.
      requestAnimationFrame(() => { setRenaming(true); requestAnimationFrame(() => { nameRef.current?.focus(); nameRef.current?.select(); }); });
    } else return;
    event.preventDefault(); event.stopPropagation();
    if (next) { focusRow(next); if (event.shiftKey) { if (!anchor.current) anchor.current = row.shape.id; select(next, { range: true, toggle: additive }); } }
  };
  const hiddenSelected = state.selected.reduce((count, id) => count + (visibleIds.has(id) ? 0 : 1), 0);
  return <section className="drawing-objects-panel" data-testid="drawing-objects-panel" onKeyDown={event => event.stopPropagation()}>
    <CadProductionLayers focusRequest={layerFocusRequest} layers={layers} members={members} filter={activeFilter}
      onFilter={value => { setFilter(value); anchor.current = null; endDrag(); }} />
    <div className="drawing-tree-toolbar">
      <label className="drawing-object-search">
        <input type="search" value={search} aria-label={t('search')} placeholder={t('search')} maxLength={100} onChange={event => setSearch(event.target.value)} />
      </label>
      <button type="button" disabled={!rows.length || filtered} aria-label={t('expandAll')} title={t('expandAll')} onClick={() => setCollapsed(new Set())}><TreeIcon kind="expandAll"/></button>
      <button type="button" disabled={!rows.length || filtered} aria-label={t('collapseAll')} title={t('collapseAll')} onClick={() => setCollapsed(new Set(state.shapes.map(shape => shape.id)))}><TreeIcon kind="collapseAll"/></button>
      <button type="button" disabled={!state.selected.length} aria-label={t('reveal')} title={t('reveal')} onClick={reveal}><DrawingIcon name="fit-selection" size={16}/></button>
    </div>
    <div className="drawing-object-type-filter">
      <select aria-label={t('objectType')} value={family ?? ''} onChange={event => {
        setFamily(objectFamilies.find(option => option === event.target.value)); anchor.current = null; endDrag();
      }}>
        <option value="">{t('allTypes')}</option>
        {objectFamilies.filter(key => families.has(key) || key === family).map(key => <option key={key} value={key}>{t(key)}</option>)}
      </select>
      {filtered && <button type="button" disabled={!matched.length} onClick={() => {
        const last = matched[matched.length - 1];
        setFailed(!selectDrawingObject(editor, matched, last, { range: true, anchor: matched[0] }));
        anchor.current = matched[0];
      }}>{t('selectMatches')}</button>}
    </div>
    <div role="tree" aria-label={t('title')} aria-multiselectable="true" aria-describedby={helpId} className="drawing-object-tree" data-testid="drawing-object-tree">
      {rows.map(row => {
        const shape = row.shape, selected = selectedIds.has(shape.id), locked = state.locked.has(shape.id);
        const parentLocked = state.locked.has(shape.parentId as TLShapeId), name = drawingObjectName(shape);
        const hiddenByLayer = isProductionLayerHidden(shape), layerProtected = isProductionLayerProtected(shape);
        const unavailable = !selectableSet.has(shape.id);
        return <div key={shape.id} ref={node => { if (node) rowRefs.current.set(shape.id, node); else rowRefs.current.delete(shape.id); }}
          role="treeitem" aria-label={`${name}${hiddenByLayer ? `, ${label('productionHiddenObject')}` : locked ? `, ${t('locked')}` : ''}`} aria-level={row.depth + 1} aria-posinset={row.position} aria-setsize={row.siblings}
          aria-expanded={row.children ? row.expanded : undefined} aria-selected={selected} aria-disabled={unavailable || undefined} tabIndex={shape.id === tabId ? 0 : -1}
          className={`drawing-tree-row${selected ? ' is-selected' : ''}${filtered && !row.matched ? ' is-context' : ''}`}
          style={{ '--tree-indent': `${Math.min(row.depth, 8) * 12}px` } as React.CSSProperties} data-testid="drawing-object-row"
          onDragOver={event => overRow(event, shape.id, unavailable)} onDrop={event => overRow(event, shape.id, unavailable, true)}
          onDragLeave={event => {
            if (drag.current?.marked === event.currentTarget && !(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) clearDropLine();
          }}
          onFocus={() => setFocused(shape.id)} onKeyDown={event => onTreeKey(event, row)}
          onClick={event => { select(shape.id, { toggle: event.ctrlKey || event.metaKey, range: event.shiftKey }); focusRow(shape.id); }}
          onDoubleClick={() => { if (!unavailable) { select(shape.id); fitDrawingSelection(editor); } }}>
          {row.children ? <button type="button" tabIndex={-1} className="drawing-tree-expander" disabled={filtered} aria-label={t(row.expanded ? 'collapse' : 'expand')} onClick={event => { event.stopPropagation(); toggle(shape.id); }} onDoubleClick={event => event.stopPropagation()}><TreeIcon kind={row.expanded ? 'expanded' : 'collapsed'} /></button> : <span className="drawing-tree-expander" />}
          <span className="drawing-tree-label" draggable={!state.readonly && !locked && !unavailable && (!selected || state.canReorder)}
            onDragStart={event => startDrag(event, shape.id)} onDragEnd={endDrag}>
          <ObjectTypeIcon shape={shape} container={row.children > 0}/>
          <span className="drawing-tree-name" title={name}>{name}</span>{hiddenByLayer && <small>{label('productionHiddenObject')}</small>}{row.children > 0 && <span className="drawing-tree-count" aria-hidden="true">{row.children}</span>}
          </span>
          <button type="button" tabIndex={-1} className="drawing-tree-lock" data-locked={locked || undefined} title={layerProtected ? label('productionObjectProtected') : parentLocked ? t('lockedParent') : t(shape.isLocked ? 'unlock' : 'lock')} aria-label={t(shape.isLocked ? 'unlock' : 'lock')} disabled={state.readonly || parentLocked || layerProtected || unavailable}
            onClick={event => { event.stopPropagation(); setFailed(!toggleDrawingObjectLock(editor, shape.id)); }} onDoubleClick={event => event.stopPropagation()}><TreeIcon kind={locked ? 'lock' : 'unlock'} /></button>
        </div>;
      })}
    </div>
    {!rows.length && <p className="drawing-help">{t(search.trim() || family ? 'noMatches' : layerMembers ? 'emptyLayer' : 'empty')}</p>}
    <p className="drawing-help" aria-live="polite">{t('count').replace('{total}', String(state.shapes.length)).replace('{selected}', String(state.selected.length))}{hiddenSelected > 0 && <> · {t('hidden').replace('{count}', String(hiddenSelected))}</>}</p>
    <div className="drawing-tree-actions drawing-tree-stack" role="group" aria-label={t('stack')}>
      {(['front', 'forward', 'backward', 'back'] as const).map((action: ObjectStackAction) => <button type="button" key={action} aria-label={t(action)} title={t(action)} disabled={!state.canReorder} onClick={() => setFailed(!reorderDrawingObjects(editor, action))}><DrawingIcon name={action} size={16}/></button>)}
      <button type="button" disabled={!state.stack || state.stack.selected.length < 2} title={t('reverse')} aria-label={t('reverse')} onClick={() => order({ kind: 'reverse' })} data-testid="drawing-object-reverse-order"><TreeIcon kind="reverse"/></button>
    </div>

    <details ref={relativeOrderRef} onToggle={event => setRelativeOpen(event.currentTarget.open)} className="drawing-object-relative-order" data-testid="drawing-object-relative-order">
      <summary>{t('relativeOrder')}</summary>
      <label className="drawing-object-reference"><span>{t('referenceObject')}</span>
        <select ref={referenceRef} value={target ?? ''} disabled={!hasTargets} data-testid="drawing-object-order-reference"
          onChange={event => { setOrderTarget(event.target.value && state.stack ? { id: event.target.value as TLShapeId, signature: state.stack.signature } : null); setFailed(false); }}>
          <option value="">{t('chooseReference')}</option>
          {orderTargets.map(({ shape, rank }) => <option key={shape.id} value={shape.id}>{rank}. {drawingObjectName(shape)}</option>)}
        </select>
      </label>
      <div className="drawing-tree-actions">
        <button type="button" disabled={!target} onClick={() => target && order({ kind: 'relative', target, side: 'front' })} data-testid="drawing-object-in-front">{t('inFrontOf')}</button>
        <button type="button" disabled={!target} onClick={() => target && order({ kind: 'relative', target, side: 'behind' })} data-testid="drawing-object-behind">{t('behind')}</button>
      </div>
      <p className="drawing-help">{t('relativeHint')}</p>
      {!hasTargets && <p className="drawing-help">{t('noReference')}</p>}
    </details>
    {orderedSelection.length > 1 && <NumberDrawingObjects key={JSON.stringify(orderedSelection.map(shape => shape.id))} shapes={orderedSelection}
      disabled={state.readonly || [...editor.getShapeAndDescendantIds(state.selected)].some(id => state.locked.has(id))}/>}
    {single && <>
      <div className="drawing-tree-actions"><button type="button" disabled={renameDisabled} onClick={() => setRenaming(value => !value)}>{t('rename')}</button><button type="button" disabled={state.readonly || isProductionLayerProtected(single) || state.locked.has(single.parentId as TLShapeId)} onClick={() => setFailed(!toggleDrawingObjectLock(editor, single.id))}>{t(single.isLocked ? 'unlock' : 'lock')}</button><button type="button" onClick={() => fitDrawingSelection(editor)}>{t('locate')}</button></div>
      {renaming && <form className="drawing-object-name" onSubmit={event => { event.preventDefault(); const ok = renameDrawingObject(editor, single.id, draft); setFailed(!ok); if (ok) setRenaming(false); }}>
        <label><span>{t('name')}</span><input ref={nameRef} disabled={renameDisabled} maxLength={80} value={draft} placeholder={drawingObjectName(single)} onChange={event => { setDraft(event.target.value); setFailed(false); }} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setRenaming(false); focusRow(single.id); } }} /></label>
        <button type="submit" disabled={renameDisabled}>{t('applyName')}</button><p className="drawing-help">{t('renameHint')}</p>
      </form>}
    </>}
    <details className="drawing-tree-shortcuts">
      <summary>{shortcuts}</summary>
      <p id={helpId} className="drawing-help">{t('help')}</p>
      <p className="drawing-help">{t('stackHint')}</p>
    </details>
    {failed && <p role="alert" className="drawing-help">{t('failed')}</p>}
  </section>;
}

const objectTypeIcons: Record<string, string> = {
  'cad-path': 'cad-polyline', 'cad-ellipse': 'ellipse', 'cad-arc': 'cad-arc-three',
};

function ObjectTypeIcon({ shape, container }: { shape: DrawingObjectRow['shape']; container: boolean }) {
  const type: string = shape.type;
  if (container || type === 'group') return <DrawingIcon name="group" size={16}/>;
  if (type === 'image') return <TreeIcon kind="image"/>;
  const geo = (shape.props as { geo?: string }).geo;
  const name = type === 'geo' ? geo ?? 'rectangle' : objectTypeIcons[type] ?? type;
  return <DrawingIcon name={name} size={16}/>;
}

const treeIconPaths = {
  expandAll: 'M4 6 8 2l4 4M4 10l4 4 4-4',
  collapseAll: 'm4 2 4 4 4-4M4 14l4-4 4 4',
  reverse: 'M3 12V3M1 5l2-2 2 2m8-1v9m-2-2 2 2 2-2M6 8h4',
  image: 'M2 2h12v12H2z M3 11l3-4 3 3 2-2 2 3 M10 5h1',
  expanded: 'm4 6 4 4 4-4', collapsed: 'm6 4 4 4-4 4',
  lock: 'M4 7h8v7H4z M5 7V4a3 3 0 0 1 6 0v3',
  unlock: 'M4 7h8v7H4z M5 7V4a3 3 0 0 1 6 0',
};
function TreeIcon({ kind }: { kind: keyof typeof treeIconPaths }) {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true" focusable="false"><path d={treeIconPaths[kind]}/></svg>;
}
