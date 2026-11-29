import React, { useEffect, useRef, useState } from 'react';
import { useEditor, useValue, type TLPage, type TLPageId } from '@tldraw/tldraw';
import {
  addNumberedDrawingPage, drawingPageBounds, DRAWING_PAGE_NAME_LIMIT, DRAWING_PAGE_PRESETS, DRAWING_STOCK_PRESETS,
  fitDrawingPage, readDrawingPageSize, saveDrawingPage,
} from './drawing-pages';
import { useDrawingText } from './drawing-copy';

import { DrawingIcon } from './drawing-icons';
import { useDrawingCommandText } from './drawing-command-copy';

const pagePresets = { ...DRAWING_PAGE_PRESETS, ...DRAWING_STOCK_PRESETS };

export function DrawingPageSheet() {
  const editor = useEditor();
  const bounds = useValue('drawing page bounds', () => drawingPageBounds(editor), [editor]);
  if (!bounds) return null;
  return <svg className="drawing-page-sheet" width={bounds.w} height={bounds.h} aria-hidden="true" data-testid="drawing-page-sheet">
    <rect x={0} y={0} width={bounds.w} height={bounds.h} vectorEffect="non-scaling-stroke" />
  </svg>;
}

export function DrawingPageNavigator({ pages, active, multiple, onSelect, onAdd, onSetup, canAdd, renaming, onRename, closeRename }: {
  pages: TLPage[]; active: TLPageId; multiple: boolean; onSelect: (id: TLPageId) => boolean;
  onSetup: () => void; onAdd: () => void; canAdd: boolean;
  renaming: Pick<TLPage, 'id' | 'name'> | null; onRename: (name: string) => boolean; closeRename: () => void;
}) {
  const { label } = useDrawingText(), words = useDrawingCommandText();
  const visible = multiple ? pages : pages.filter(page => page.id === active);
  const index = visible.findIndex(page => page.id === active);
  const strip = useRef<HTMLDivElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (renaming) { nameField.current?.focus(); nameField.current?.select(); }
  }, [renaming]);
  useEffect(() => {
    const row = strip.current, tab = row?.querySelector<HTMLButtonElement>('[aria-current="page"]');
    if (!row || !tab) return;
    const tabBox = tab.getBoundingClientRect(), rowBox = row.getBoundingClientRect();
    if (tabBox.left < rowBox.left) row.scrollLeft += tabBox.left - rowBox.left;
    else if (tabBox.right > rowBox.right) row.scrollLeft += tabBox.right - rowBox.right;
  }, [active, index]);
  function go(next: number, focus = false) {
    const page = visible[next];
    if (page && onSelect(page.id) && focus) strip.current?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus({ preventScroll: true });
  }
  return <nav className="drawing-page-strip" aria-label={label('pageNavigator')}>
    {multiple && <>
      <button type="button" className="drawing-page-step previous" title={words.commands.previousPage} aria-label={words.commands.previousPage}
        disabled={index <= 0} onClick={() => go(index - 1)}><DrawingIcon name="chevron" size={14}/></button>
      <label className="drawing-page-count" title={label('pageNavigator')}>
        <span aria-hidden="true">{index + 1} / {pages.length}</span>
        <select aria-label={label('pageNavigator')} value={active} data-testid="drawing-page-navigator"
          onChange={event => onSelect(event.target.value as TLPageId)}>
          {pages.map((page, i) => <option key={page.id} value={page.id}>{i + 1}. {page.name}</option>)}
        </select>
      </label>
      <button type="button" className="drawing-page-step" title={words.commands.nextPage} aria-label={words.commands.nextPage}
        disabled={index < 0 || index === pages.length - 1} onClick={() => go(index + 1)}><DrawingIcon name="chevron" size={14}/></button>
    </>}
    <div ref={strip} className="drawing-page-tabs" onKeyDown={event => {
      if (event.target === nameField.current || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const move = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: visible.length - 1 };
      if (!(event.key in move)) return;
      event.preventDefault(); event.stopPropagation(); go(move[event.key as keyof typeof move], true);
    }}>
      {visible.map(page => renaming?.id === page.id && page.id === active && renaming.name === page.name ? <input
        key={page.id} ref={nameField} className="drawing-page-name-input" type="text" aria-label={words.commands.renamePage}
        data-testid="drawing-rename-page" maxLength={DRAWING_PAGE_NAME_LIMIT} defaultValue={page.name} onBlur={closeRename}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
          event.stopPropagation(); event.preventDefault();
          if (event.key === 'Enter' && !onRename(event.currentTarget.value)) return;
          closeRename();
          requestAnimationFrame(() => strip.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus({ preventScroll: true }));
        }}/> : <button key={page.id} type="button" className="drawing-page-tab" data-page={page.id} tabIndex={page.id === active ? 0 : -1}
        aria-current={page.id === active ? 'page' : undefined} title={page.name} onDoubleClick={onSetup} onClick={() => onSelect(page.id)}>
        <DrawingIcon name="page-setup" size={13}/><span>{page.name}</span>
      </button>)}
    </div>
    {multiple && <button type="button" className="drawing-page-step drawing-page-add" disabled={!canAdd} aria-label={label('pageAdd')}
      title={label('pageAdd')} onClick={onAdd}>+</button>}
  </nav>;
}

export function DrawingPageSetup({ multiple, focus }: { multiple: boolean; focus?: number }) {
  const editor = useEditor(), { label } = useDrawingText(), title = useRef<HTMLDetailsElement>(null);
  const page = useValue('drawing page setup', () => editor.getCurrentPage(), [editor]);
  const readonly = useValue('drawing page access', () => editor.getInstanceState().isReadonly, [editor]);
  const count = useValue('drawing page count', () => editor.getPages().length, [editor]);
  const canFit = useValue('can fit drawing page', () => !!drawingPageBounds(editor), [editor]);
  const size = readDrawingPageSize(editor);
  const [name, setName] = useState(page.name);
  const [width, setWidth] = useState(String((size ?? DRAWING_PAGE_PRESETS.A4).widthMm));
  const [height, setHeight] = useState(String((size ?? DRAWING_PAGE_PRESETS.A4).heightMm));
  const [message, setMessage] = useState<'changedFailed' | 'pageSaved'>();
  useEffect(() => {
    if (!focus || !title.current) return;
    title.current.open = true;
    title.current.querySelector('summary')?.focus();
    title.current.scrollIntoView?.({ block: 'nearest' });
  }, [focus]);
  useEffect(() => {
    const value = size ?? DRAWING_PAGE_PRESETS.A4;
    setName(page.name); setWidth(String(value.widthMm)); setHeight(String(value.heightMm));
  }, [page.id, page.name, size?.widthMm, size?.heightMm]);
  const widthMm = Number(width), heightMm = Number(height);
  const valid = !!name.trim() && name.trim().length <= DRAWING_PAGE_NAME_LIMIT &&
    [widthMm, heightMm].every(value => Number.isFinite(value) && value >= 1 && value <= 100000);
  const preset = Object.entries(pagePresets).find(([, p]) =>
    p.widthMm === widthMm && p.heightMm === heightMm || p.widthMm === heightMm && p.heightMm === widthMm)?.[0] ?? '';
  const report = (ok: boolean) => setMessage(ok ? 'pageSaved' : 'changedFailed');
  return <details className="drawing-cad-section" ref={title} data-testid="drawing-page-setup">
    <summary>{label('pageSetup')}</summary>
    <form onSubmit={event => {
      event.preventDefault();
      if (valid) report(saveDrawingPage(editor, name, { widthMm, heightMm }));
    }}>
      <fieldset disabled={readonly} className="drawing-cad-fields">
        <label className="drawing-cad-field"><span>{label('pageName')}</span>
          <input type="text" aria-label={label('pageName')} maxLength={DRAWING_PAGE_NAME_LIMIT} required value={name} onChange={e => setName(e.target.value)} />
        </label>
        <label className="drawing-cad-field"><span>{label('pagePreset')}</span>
          <select aria-label={label('pagePreset')} value={preset} onChange={event => {
            const next = pagePresets[event.target.value as keyof typeof pagePresets];
            if (!next) return;
            setWidth(String(widthMm > heightMm ? next.heightMm : next.widthMm));
            setHeight(String(widthMm > heightMm ? next.widthMm : next.heightMm));
          }}>
            <option value="" disabled>{label('pageCustom')}</option>
            <optgroup label={label('pagePaper')}>
              {Object.keys(DRAWING_PAGE_PRESETS).map(key => <option key={key} value={key}>{key}</option>)}
            </optgroup>
            <optgroup label={label('pageStock')}>
              {Object.keys(DRAWING_STOCK_PRESETS).map(key => <option key={key} value={key}>{key}</option>)}
            </optgroup>
          </select>
        </label>
        <label className="drawing-cad-field"><span>{label('pageWidth')} (mm)</span>
          <input type="number" aria-label={`${label('pageWidth')} (mm)`} min={1} max={100000} step="any" required value={width} onChange={e => setWidth(e.target.value)} />
        </label>
        <label className="drawing-cad-field"><span>{label('pageHeight')} (mm)</span>
          <input type="number" aria-label={`${label('pageHeight')} (mm)`} min={1} max={100000} step="any" required value={height} onChange={e => setHeight(e.target.value)} />
        </label>
        <div className="drawing-cad-actions">
          <button type="button" onClick={() => { setWidth(height); setHeight(width); }}>{label('pageSwap')}</button>
          <button type="submit" disabled={!valid}>{label('pageApply')}</button>
          {size && <button type="button" onClick={() => report(saveDrawingPage(editor, name, null))}>{label('pageClear')}</button>}
          {multiple && <button type="button" disabled={count >= editor.options.maxPages}
            onClick={() => { if (!addNumberedDrawingPage(editor, label('pageNew'))) report(false); }}>{label('pageAdd')}</button>}
        </div>
      </fieldset>
    </form>
    {size && <button type="button" disabled={!canFit} onClick={() => { if (!fitDrawingPage(editor)) report(false); }}>{label('pageFit')}</button>}
    <p className="drawing-help">{label('pageHelp')}</p>
    {message && <p className="drawing-help" role={message === 'changedFailed' ? 'alert' : 'status'}>{label(message)}</p>}
  </details>;
}
