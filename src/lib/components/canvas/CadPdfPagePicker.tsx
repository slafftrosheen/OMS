import React, { useEffect, useState } from 'react';
import type { VectorPdfSession } from './cad-pdf-client';
import { readVectorDrawingFile } from './cad-vector-import-client';
import { useVectorText, vectorError } from './cad-vector-copy';

export function useImportPdf(file?: File) {
  const [opened, setOpened] = useState<{ file: File; session?: VectorPdfSession; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setOpened(undefined);
    if (!file) return;
    const controller = new AbortController();
    const signal = controller.signal;
    async function open(selected: File) {
      const [{ openVectorPdf }, source] = await Promise.all([
        import('./cad-pdf-client'), readVectorDrawingFile(selected, 1, false, signal),
      ]);
      if (source.kind !== 'pdf') throw new Error('format');
      const session = await openVectorPdf(source.bytes, signal);
      if (!signal.aborted) setOpened({ file: selected, session });
    }
    void open(file).catch(error => {
      if (!signal.aborted) setOpened({ file, error: vectorError(error) });
    });
    return () => controller.abort();
  }, [file, attempt]);
  const current = opened?.file === file ? opened : undefined;
  return { session: current?.session, error: current?.error, retry: () => setAttempt(n => n + 1) };
}

type PageProof = { session: VectorPdfSession; page: number; url?: string; error?: string };
export function CadPdfSourcePage({ pdf, page, valid, maxPage, onSelect }: {
  pdf: ReturnType<typeof useImportPdf>; page: number; valid: boolean; maxPage: number; onSelect: (page: number) => void;
}) {
  const t = useVectorText();
  const [proof, setProof] = useState<PageProof>();
  const { session } = pdf;
  useEffect(() => {
    setProof(undefined);
    if (!session || !valid) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void session.thumbnail(page, controller.signal).then(url => {
        if (!controller.signal.aborted) setProof({ session, page, url });
      }).catch(error => {
        if (!controller.signal.aborted) setProof({ session, page, error: vectorError(error) });
      });
    }, 100);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [session, page, valid]);
  if (pdf.error) return <div className="drawing-help" role="status">{t(pdf.error)} <button type="button" onClick={pdf.retry}>{t('retry')}</button></div>;
  if (!session) return <p className="drawing-help" role="status">{t('working')}</p>;
  const shown = proof?.session === session && proof.page === page ? proof : undefined;
  return <div className="drawing-cad-report" data-testid="pdf-source-page">
    <div className="drawing-cad-actions">
      {maxPage > 1 && <button type="button" aria-label={t('previousPage')} disabled={page <= 1 || !valid} onClick={() => onSelect(page - 1)}>‹</button>}
      <span>{t('sourcePage')} {valid ? page : '–'} / {session.pages}</span>
      {maxPage > 1 && <button type="button" aria-label={t('nextPage')} disabled={page >= maxPage || !valid} onClick={() => onSelect(page + 1)}>›</button>}
    </div>
    {valid && (shown?.url
      ? <img alt={t('sourcePage') + ' ' + page} src={shown.url} style={{ display: 'block', maxWidth: '100%', maxHeight: 160, margin: '4px auto 0' }} />
      : <p role="status" className="drawing-help">{t(shown?.error ?? 'working')}</p>)}
  </div>;
}
