import React, { useEffect, useState } from 'react';
import type { VectorPdfSession } from './cad-pdf-client';
import type { PrintPlate } from './cad-pdf-inks';
import { useVectorText } from './cad-vector-copy';

/** Render the actual plate from the same bytes that the operator will download. */
export function PdfPlatePreview({ text, plates }: { text: string; plates: PrintPlate[] }) {
  const t = useVectorText();
  const [page, setPage] = useState(1);
  const [session, setSession] = useState<VectorPdfSession>();
  const [failed, setFailed] = useState(false);
  const [preview, setPreview] = useState<{ page: number; source: VectorPdfSession; url: string }>();
  useEffect(() => {
    const controller = new AbortController();
    setPage(1); setSession(undefined); setFailed(false);
    void import('./cad-pdf-client').then(async ({ openVectorPdf }) => {
      const loaded = await openVectorPdf(new TextEncoder().encode(text), controller.signal);
      if (!controller.signal.aborted) setSession(loaded);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [text]);
  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    setFailed(false);
    void session.thumbnail(page, controller.signal).then(url => {
      if (!controller.signal.aborted) setPreview({ page, source: session, url });
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [session, page]);
  const name = (plate: PrintPlate) => plate.kind === 'spot' ? plate.name : t('plate-' + plate.key);
  return <div data-testid="pdf-plate-preview">
    <label className="drawing-cad-field"><span>{t('pdfPreviewPlate')}</span>
      <select value={page} onChange={event => setPage(Number(event.target.value))}>
        {plates.map((plate, i) => <option key={plate.name} value={i + 1}>{i + 1} · {name(plate)}</option>)}
      </select>
    </label>
    {preview && preview.source === session && preview.page === page
      ? <img alt={name(plates[page - 1])} src={preview.url} style={{ display: 'block', maxWidth: '100%', maxHeight: 200, margin: '4px auto' }}/>
      : <p className="drawing-help" role="status">{t(failed ? 'pdfPlatePreviewFailed' : 'working')}</p>}
  </div>;
}
