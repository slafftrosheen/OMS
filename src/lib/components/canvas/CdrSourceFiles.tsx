import React, { useEffect, useRef, useState } from 'react';
import { useEditor, useValue } from '@tldraw/tldraw';
import { cdrArtworkFingerprint, readCdrImports, verifiedCdrOriginal } from './cad-cdr-source';
import { useVectorText } from './cad-vector-copy';

export function CdrSourceFiles() {
  const editor = useEditor(), t = useVectorText();
  const records = useValue('CDR originals for this page', () => readCdrImports(editor), [editor]);
  const [id, setId] = useState(''), [expanded, setExpanded] = useState(false);
  const source = records.find(entry => entry.ids[0] === id) ?? records.at(-1);
  const file = useRef<HTMLInputElement>(null), work = useRef<AbortController>();
  const [feedback, setFeedback] = useState(''), [busy, setBusy] = useState(false);
  const sourceKey = source?.ids[0];
  useEffect(() => {
    setFeedback(''); setBusy(false);
    return () => { work.current?.abort(); };
  }, [sourceKey]);
  const unchanged = useValue('CDR import comparison', () => expanded && source &&
    source.artwork === cdrArtworkFingerprint(editor, source.ids), [editor, expanded, source]);
  if (!source) return null;

  async function download(local?: File) {
    if (!source || busy) return;
    const controller = new AbortController(); work.current = controller;
    setBusy(true); setFeedback('');
    try {
      const original = await verifiedCdrOriginal(source, controller.signal, local);
      const link = document.createElement('a'), url = URL.createObjectURL(original);
      link.href = url; link.download = original.name; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      setFeedback('cdrVerified');
    } catch (error) {
      if (!controller.signal.aborted) setFeedback(error instanceof Error && error.message === 'cdr-original-mismatch' ? 'cdrMismatch' : 'cdrUnavailable');
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return <details className="drawing-cad-section" data-testid="cdr-originals"
    onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{t('cdrOriginals')}</summary>
    <div className="drawing-cad-fields">
      <select aria-label={t('cdrOriginals')} value={sourceKey} onChange={event => setId(event.target.value)}>
        {records.map((entry,index) => <option key={entry.ids[0]} value={entry.ids[0]}>
          {index + 1}. {entry.name} · {t('page')} {entry.page}
        </option>)}
      </select>
      <p>{t(unchanged ? 'cdrUnchanged' : 'cdrChanged')}</p>
      {source.url && <button type="button" disabled={busy} onClick={() => void download()}>{t('cdrDownload')}</button>}
      <button type="button" disabled={busy} onClick={() => file.current?.click()}>{t('cdrLocate')}</button>
      <input ref={file} type="file" hidden accept=".cdr" aria-label={t('cdrLocate')} onChange={event => {
        const selected = event.target.files?.[0]; event.target.value = ''; if (selected) void download(selected);
      }} />
      {feedback && <p role="status">{t(feedback)}</p>}
    </div>
  </details>;
}
