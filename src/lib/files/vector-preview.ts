import { readVectorDrawingFile } from '../components/canvas/cad-vector-import-client';
import { VECTOR_CONVERSION_LIMIT } from '../components/canvas/cad-vector-file';
import { readCdrThumbnail } from '../components/canvas/cad-cdr-file';
import { previewSlices, readPreviewBlob } from './preview-source';

export async function savedCdrPreview(source: File | string, signal: AbortSignal) {
  const slices = await previewSlices(source, VECTOR_CONVERSION_LIMIT, signal);
  return readCdrThumbnail(slices, signal);
}

/** Invoked only by the user's Render first page button. The canvas converter
 * verifies the file signature and returns the requested artwork as a PDF. */
export async function renderVectorPreview(source: File | string, kind: 'eps' | 'cdr', signal: AbortSignal) {
  const original = await readPreviewBlob(source, VECTOR_CONVERSION_LIMIT, signal);
  const checked = new File([original], 'preview.' + kind, { type: kind === 'eps' ? 'application/postscript' : 'application/vnd.corel-draw' });
  const { bytes } = await readVectorDrawingFile(checked, 1, false, signal);
  signal.throwIfAborted();
  return new Blob([bytes], { type: 'application/pdf' });
}

const copy = {
  en: { saved: 'Saved CorelDRAW thumbnail', page: 'Rendered first page', render: 'Render first page', rendering: 'Rendering first page…', server: 'Render on the OMS server to view the artwork.', original: 'Download original',
    access: 'Server rendering is available to R&D, Boss and Head of Production.', converter: 'The drawing converter is unavailable on this server.', busy: 'The converter is busy. Try again shortly.', limit: 'This drawing exceeds the preview size limit.', failed: 'The first page could not be rendered.' },
  lv: { saved: 'Saglabātais CorelDRAW sīktēls', page: 'Atveidotā pirmā lapa', render: 'Atveidot pirmo lapu', rendering: 'Atveido pirmo lapu…', server: 'Lai apskatītu zīmējumu, atveidojiet to OMS serverī.', original: 'Lejupielādēt oriģinālu',
    access: 'Atveide serverī ir pieejama R&D, vadītājam un ražošanas vadītājam.', converter: 'Šajā serverī zīmējumu pārveidotājs nav pieejams.', busy: 'Pārveidotājs ir aizņemts. Mēģiniet vēlreiz pēc brīža.', limit: 'Zīmējums pārsniedz priekšskatījuma izmēra ierobežojumu.', failed: 'Neizdevās atveidot pirmo lapu.' },
  ru: { saved: 'Сохранённая миниатюра CorelDRAW', page: 'Первая страница чертежа', render: 'Показать первую страницу', rendering: 'Подготовка первой страницы…', server: 'Для просмотра чертежа запустите обработку на сервере OMS.', original: 'Скачать оригинал',
    access: 'Обработка на сервере доступна R&D, руководителю и начальнику производства.', converter: 'На этом сервере конвертер чертежей недоступен.', busy: 'Конвертер занят. Повторите попытку чуть позже.', limit: 'Чертёж превышает допустимый размер для просмотра.', failed: 'Не удалось отобразить первую страницу.' }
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
