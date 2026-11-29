import React, { useEffect, useRef, useState } from 'react';
import { useEditor, useValue } from '@tldraw/tldraw';
import { getPrintInk, inkPreviewHex, processChannels, rgbToProcessCMYK, validPrintInk, validSpotName,
  type InkChannel, type PrintInk, type ProcessCMYK } from './cad-print-ink';
import { applyDrawingPrintInk, documentSpotInks } from './drawing-print-ink';
import { readPropertyPaintSelection, type DrawingPaintSource } from './drawing-solid-fill';
import { usePrintInkText } from './print-ink-copy';

function draftComponents(value: ProcessCMYK) {
  return { c: String(value.c), m: String(value.m), y: String(value.y), k: String(value.k) };
}
const number = (text: string) => text.trim() ? Number(text) : NaN;

function InkForm({ sources, channel, disabled }: { sources: DrawingPaintSource[]; channel: InkChannel; disabled: boolean }) {
  const editor = useEditor(), copy = usePrintInkText();
  const assigned = sources.map(({paint}) => getPrintInk(paint, channel));
  const inksMatch = assigned.every((ink, i) => JSON.stringify(ink) === JSON.stringify(assigned[0]) && sources[i].paint[channel] === sources[0].paint[channel]);
  const ink = inksMatch ? assigned[0] : undefined;
  const colour = sources[0].paint[channel];
  const fallback = () => {
    const value = rgbToProcessCMYK(colour === 'none' ? '#000000' : colour);
    for (const key of processChannels) value[key] = Number(value[key].toFixed(2));
    return value;
  };
  const [model, setModel] = useState<PrintInk['kind']>(ink?.kind ?? 'process');
  const [amounts, setAmounts] = useState(() => draftComponents(ink?.kind === 'spot' ? ink.alternate : ink ?? fallback()));
  const [name, setName] = useState(ink?.kind === 'spot' ? ink.name : '');
  const [tint, setTint] = useState(ink?.kind === 'spot' ? String(ink.tint) : '100');
  const [overprint, setOverprint] = useState(ink?.overprint ?? false);
  const [message, setMessage] = useState<'applied' | 'unavailable' | 'conflict'>();
  const spots = useValue('Document spot ink alternatives', () => model === 'spot' ? documentSpotInks(editor).definitions : null, [editor, model]);
  const components = { c: number(amounts.c), m: number(amounts.m), y: number(amounts.y), k: number(amounts.k) };
  const result: PrintInk = model === 'process' ? { kind: model, ...components }
    : { kind: model, name: name.trim(), tint: number(tint), alternate: components };
  if (overprint) result.overprint = true;
  const valid = validPrintInk(result);
  const edit = (next: PrintInk | null) => setMessage(applyDrawingPrintInk(editor, sources.map(source => source.shape), channel, next));
  return <fieldset className="drawing-cad-fields" disabled={disabled}>
    {!inksMatch && <p className="drawing-help">{copy.mixed}</p>}
    {inksMatch && !ink && <p className="drawing-help">{copy.rgb}</p>}
    <label className="drawing-cad-field"><span>{copy.model}</span><select value={model} onChange={event => {
      setModel(event.currentTarget.value as PrintInk['kind']); setMessage(undefined);
    }}><option value="process">{copy.process}</option><option value="spot">{copy.spot}</option></select></label>
    {model === 'spot' && <>
      {!!spots?.size && <label className="drawing-cad-field"><span>{copy.stock}</span><select value={spots.has(name) ? name : ''}
        onChange={event => {
          const selected = event.currentTarget.value, alternate = spots.get(selected);
          setName(selected); if (alternate) setAmounts(draftComponents(alternate)); setMessage(undefined);
        }}><option value="">{copy.custom}</option>{[...spots.keys()].sort().map(s => <option key={s} value={s}>{s}</option>)}</select></label>}
      <label className="drawing-cad-field"><span>{copy.name}</span><input value={name} maxLength={80} aria-invalid={!!name && !validSpotName(name.trim())}
        onChange={e => { setName(e.currentTarget.value); setMessage(undefined); }}/></label>
      {!!name && !validSpotName(name.trim()) && <p className="drawing-help" role="alert">{copy.invalidName}</p>}
      <label className="drawing-cad-field"><span>{copy.tint}</span><input type="number" min="0" max="100" step="any" value={tint}
        onChange={e => { setTint(e.currentTarget.value); setMessage(undefined); }}/></label>
      <p className="drawing-help">{copy.alternate}</p>
    </>}
    {processChannels.map(key => <label key={key} className="drawing-cad-field"><span>{copy[key]}</span>
      <input type="number" min="0" max="100" step="any" value={amounts[key]} aria-invalid={!(components[key] >= 0 && components[key] <= 100)}
        onChange={e => { setAmounts({ ...amounts, [key]: e.currentTarget.value }); setMessage(undefined); }}/></label>)}
    <label className="drawing-vector-check"><input type="checkbox" checked={overprint} onChange={e => {
      setOverprint(e.currentTarget.checked); setMessage(undefined);
    }}/>{copy.overprint}</label>
    <p className="drawing-help">{copy.overprintHelp}</p>
    {valid && <div className="drawing-vector-paint-row"><span aria-hidden="true" className="drawing-status-chip" style={{ backgroundColor: inkPreviewHex(result) }}/>{copy.preview} {inkPreviewHex(result).toUpperCase()}</div>}
    <button type="button" disabled={!valid} onClick={() => edit(result)}>{copy.apply}</button>
    <button type="button" disabled={!assigned.some(Boolean)} onClick={() => edit(null)}>{copy.clear}</button>
    {message && <p role={message === 'applied' ? 'status' : 'alert'} className="drawing-help">{copy[message]}</p>}
  </fieldset>;
}

export function DrawingPrintInkPanel({disabled, focusSequence}: { disabled: boolean; focusSequence?: number }) {
  const editor = useEditor(), copy = usePrintInkText(), section = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false), [target, setTarget] = useState<InkChannel>('fill');
  const sources = useValue('Selected print ink artwork', () => open ? readPropertyPaintSelection(editor) : null, [editor, open]);
  useEffect(() => {
    if (focusSequence === undefined || !section.current) return;
    section.current.open = true; setOpen(true);
    section.current.scrollIntoView({block:'nearest'});
    section.current.querySelector('summary')?.focus();
  }, [focusSequence]);
  const canFill = !!sources?.length && sources.every(({closed, paint}) => closed && (!paint.raster || paint.raster.usage === 'material'));
  const channel = canFill ? target : 'stroke';
  return <details className="drawing-cad-section" ref={section} onToggle={e => setOpen(e.currentTarget.open)} data-testid="drawing-print-inks">
    <summary>{copy.title}</summary>
    {sources?.length ? <>
      <label className="drawing-cad-field"><span>{copy.channel}</span><select value={channel} onChange={e => setTarget(e.currentTarget.value as InkChannel)}>
        <option value="fill" disabled={!canFill}>{copy.fill}</option><option value="stroke">{copy.stroke}</option></select></label>
      <InkForm key={JSON.stringify([channel, sources.map(({shape, paint}) => [shape.id, paint[channel], getPrintInk(paint, channel)])])}
        sources={sources} channel={channel} disabled={disabled}/>
    </> : <p className="drawing-help">{copy.unavailable}</p>}
  </details>;
}
