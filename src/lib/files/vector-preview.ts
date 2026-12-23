import { readVectorDrawingFile } from '../components/canvas/cad-vector-import-client';
import { VECTOR_CONVERSION_LIMIT } from '../components/canvas/cad-vector-file';
import { MAX_CDR_PAGE, openCdrPages } from '../components/canvas/cad-cdr-file';
import { previewSlices, readPreviewBlob } from './preview-source';

export async function openSavedCdrPages(source: File | string, signal: AbortSignal) {
  const slices = await previewSlices(source, VECTOR_CONVERSION_LIMIT, signal);
  if (slices.size >= 56 && slices.size <= VECTOR_CONVERSION_LIMIT &&
      await (await slices.read(0, 4)).text() === 'RIFF') {
    // Read the full drawing only for an OMS-produced CDR, never for a generic RIFF file.
    const header = await (await slices.read(0, Math.min(256, slices.size))).text();
    const { NATIVE_CDR_PRODUCER } = await import('../components/canvas/cad-native-cdr');
    if (!header.includes(NATIVE_CDR_PRODUCER)) return null;
    const { readNativeCdrFile } = await import('../components/canvas/cad-native-cdr-reader');
    const native = await readNativeCdrFile(await slices.read(0, slices.size));
    signal.throwIfAborted();
    if (!native) return null;
    const blob = await nativeProof(native.document);
    return { pages: [1], pageCount: 1, async thumbnail(page: number, owner: AbortSignal) {
      signal.throwIfAborted(); owner.throwIfAborted();
      return page === 1 ? {blob, cover: false} : null;
    }};
  }
  return openCdrPages(slices, signal);
}

// Build an image only from decoded numbers and native paint, never embedded source markup.
async function nativeProof(doc: import('../components/canvas/cad-paint').VectorDocument) {
  const { curvePathData } = await import('../components/canvas/cad-curves');
  const color = (value: string) => /^#[a-f0-9]{6}$/i.test(value) ? value : 'none';
  const paths = doc.paths.map(({contours, paint, fillRule}) =>
    `<path d="${curvePathData(contours)}" fill="${color(paint.fill)}" fill-rule="${fillRule}" ` +
    `stroke="${color(paint.stroke)}" stroke-linecap="${paint.lineCap}" stroke-linejoin="${paint.lineJoin}" ` +
    (paint.hairline ? 'stroke-width="1" vector-effect="non-scaling-stroke"/>' : `stroke-width="${paint.strokeWidth}"/>`));
  return new Blob([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${doc.width} ${doc.height}">`,
    '<rect width="100%" height="100%" fill="white"/>', ...paths, '</svg>'], {type: 'image/svg+xml'});
}

/** Each viewer retains its bounded original only after an explicit render.
 * Switching pages then needs one conversion request and no second source GET. */
export function createVectorRenderer(source: File | string, kind: 'eps' | 'cdr') {
  let original: File | undefined;
  return async (page: number, signal: AbortSignal) => {
    signal.throwIfAborted();
    if (!Number.isInteger(page) || page < 1 || page > (kind === 'cdr' ? MAX_CDR_PAGE : 1)) throw new Error('page');
    if (!original) {
      const blob = await readPreviewBlob(source, VECTOR_CONVERSION_LIMIT, signal);
      signal.throwIfAborted();
      original = new File([blob], 'preview.' + kind, { type: kind === 'eps' ? 'application/postscript' : 'application/vnd.corel-draw' });
    }
    const result = await readVectorDrawingFile(original, page, false, signal);
    signal.throwIfAborted();
    if ('nativeCdr' in result && result.nativeCdr) return nativeProof(result.document);
    if (!('bytes' in result) || !result.bytes?.length) throw new Error('vector-response');
    return new Blob([result.bytes], { type: 'application/pdf' });
  };
}

const copy = {
  en: { saved: 'Saved page preview', cover: 'Saved document thumbnail', page: 'Source page', of: 'of', previous: 'Previous page', next: 'Next page', render: 'Render page', rendering: 'Rendering…', rendered: 'Rendered page', unavailable: 'No saved preview for this page.', original: 'Download original',
    access: 'Server rendering is available to R&D, Boss and Head of Production.', converter: 'The drawing converter is unavailable on this server.', busy: 'The converter is busy. Try again shortly.', limit: 'This drawing exceeds the preview size limit.', failed: 'This page could not be rendered.' },
  lv: { saved: 'Saglabātais lapas priekšskatījums', cover: 'Saglabātais dokumenta sīktēls', page: 'Avota lapa', of: 'no', previous: 'Iepriekšējā lapa', next: 'Nākamā lapa', render: 'Atveidot lapu', rendering: 'Atveido…', rendered: 'Atveidotā lapa', unavailable: 'Šai lapai nav saglabāta priekšskatījuma.', original: 'Lejupielādēt oriģinālu',
    access: 'Atveide serverī ir pieejama R&D, vadītājam un ražošanas vadītājam.', converter: 'Šajā serverī zīmējumu pārveidotājs nav pieejams.', busy: 'Pārveidotājs ir aizņemts. Mēģiniet vēlreiz pēc brīža.', limit: 'Zīmējums pārsniedz priekšskatījuma izmēra ierobežojumu.', failed: 'Neizdevās atveidot šo lapu.' },
  ru: { saved: 'Сохранённый просмотр страницы', cover: 'Сохранённая миниатюра документа', page: 'Страница чертежа', of: 'из', previous: 'Предыдущая страница', next: 'Следующая страница', render: 'Отобразить страницу', rendering: 'Обработка…', rendered: 'Отображена страница', unavailable: 'Для этой страницы нет сохранённой миниатюры.', original: 'Скачать оригинал',
    access: 'Обработка на сервере доступна R&D, руководителю и начальнику производства.', converter: 'На этом сервере конвертер чертежей недоступен.', busy: 'Конвертер занят. Повторите попытку чуть позже.', limit: 'Чертёж превышает допустимый размер для просмотра.', failed: 'Не удалось отобразить эту страницу.' }
};
export function vectorPreviewCopy(locale?: string | null) {
  const language = locale?.split('-')[0];
  return language === 'ru' || language === 'lv' ? copy[language] : copy.en;
}
export function vectorPreviewError(error: unknown): 'access' | 'converter' | 'busy' | 'limit' | 'failed' {
  const code = error instanceof Error ? error.message : '';
  if (code === 'vector-access') return 'access';
  if (code.endsWith('converter-unavailable')) return 'converter';
  if (code === 'busy' || code === 'timeout') return 'busy';
  if (code === 'limit' || /^vector-(?:input|output|transport)-limit$/.test(code)) return 'limit';
  return 'failed';
}
