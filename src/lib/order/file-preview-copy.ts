const en = {
  fileSizeLimit: 'Choose a nonempty file up to 25 MiB.', unsupportedFile: 'This file format is not supported.',
  loading: 'Loading DXF preview…', failed: 'This DXF cannot be previewed. The original file is still available to download.',
  limit: 'DXF previews support files up to 8 MiB. Download the original to open it in CAD.',
  substitutedFont: 'Lettering uses the preview font.',
  partial: 'Some entities are not shown in this preview:', units: 'Drawing units are not declared; this preview does not establish physical size.',
  preview: 'DXF drawing preview', pocket: 'Production file pocket', general: 'General attachments', laser: 'Laser', cnc: 'CNC', bender: 'Bender', visuals: 'Visuals',
  empty: 'No files in this pocket.', unavailable: 'Files could not be loaded. Check access or retry.', retry: 'Retry', add: 'Add files', download: 'Download',
  placementFailed: 'The file remains in attachments, but its canvas card could not be placed. Check canvas limits and locked objects.',
  reviewedDxf: 'Reviewed DXF', sourcePage: 'Source page', sourceRevision: 'Drawing revision', scope: 'Review scope', selected: 'Selection', all: 'Whole page', preflight: 'Production check', curveMode: 'Curve export', cuttingLayers: 'Cutting layers', byColor: 'By colour', standard: 'Standard', sharedCuts: 'Shared cuts', enabled: 'On', disabled: 'Off', omissions: 'Omitted objects', enabledProductionLayers: 'All enabled production layers', filteredByLayer: 'Objects excluded by layer', objectColors: 'Object colors'
};
const ru: typeof en = {
  fileSizeLimit: 'Выберите непустой файл размером до 25 МиБ.', unsupportedFile: 'Этот формат файла не поддерживается.',
  loading: 'Загрузка DXF…', failed: 'Не удалось показать DXF. Исходный файл доступен для скачивания.',
  limit: 'Предпросмотр DXF поддерживает файлы до 8 МиБ. Скачайте исходник для открытия в CAD.',
  substitutedFont: 'Для надписей использован шрифт предпросмотра.',
  partial: 'В предпросмотре не показаны объекты:', units: 'Единицы чертежа не указаны; предпросмотр не определяет физические размеры.',
  preview: 'Предпросмотр чертежа DXF', pocket: 'Карман производственных файлов', general: 'Общие вложения', laser: 'Лазер', cnc: 'ЧПУ', bender: 'Бендер', visuals: 'Визуализации',
  empty: 'В этом кармане пока нет файлов.', unavailable: 'Не удалось загрузить файлы. Проверьте доступ или повторите попытку.', retry: 'Повторить', add: 'Добавить файлы', download: 'Скачать',
  placementFailed: 'Файл остался во вложениях, но его карточку не удалось разместить на холсте. Проверьте границы холста и блокировки объектов.',
  reviewedDxf: 'Проверенный DXF', sourcePage: 'Исходная страница', sourceRevision: 'Версия чертежа', scope: 'Область проверки', selected: 'Выбранные объекты', all: 'Вся страница', preflight: 'Производственная проверка', curveMode: 'Экспорт кривых', cuttingLayers: 'Слои реза', byColor: 'По цвету', standard: 'Стандартные', sharedCuts: 'Общие резы', enabled: 'Вкл.', disabled: 'Выкл.', omissions: 'Пропущенные объекты', enabledProductionLayers: 'Все включённые производственные слои', filteredByLayer: 'Объекты вне слоёв экспорта', objectColors: 'Цвета объектов'
};
const lv: typeof en = {
  fileSizeLimit: 'Izvēlieties failu, kas nav tukšs un nepārsniedz 25 MiB.', unsupportedFile: 'Šis faila formāts netiek atbalstīts.',
  loading: 'Ielādē DXF priekšskatījumu…', failed: 'Šo DXF nevar priekšskatīt. Oriģinālais fails joprojām ir lejupielādējams.',
  limit: 'DXF priekšskatījums atbalsta failus līdz 8 MiB. Lejupielādējiet oriģinālu atvēršanai CAD.',
  substitutedFont: 'Uzrakstiem izmantots priekšskatījuma fonts.',
  partial: 'Priekšskatījumā nav attēloti daži objekti:', units: 'Rasējuma mērvienības nav norādītas; priekšskatījums nenosaka fiziskos izmērus.',
  preview: 'DXF rasējuma priekšskatījums', pocket: 'Ražošanas failu kabata', general: 'Vispārīgi pielikumi', laser: 'Lāzers', cnc: 'CNC', bender: 'Liekšana', visuals: 'Vizualizācijas',
  empty: 'Šajā kabatā nav failu.', unavailable: 'Neizdevās ielādēt failus. Pārbaudiet piekļuvi vai mēģiniet vēlreiz.', retry: 'Mēģināt vēlreiz', add: 'Pievienot failus', download: 'Lejupielādēt',
  placementFailed: 'Fails paliek pielikumos, bet tā kartīti neizdevās novietot uz audekla. Pārbaudiet audekla robežas un objektu bloķēšanu.',
  reviewedDxf: 'Pārbaudīts DXF', sourcePage: 'Avota lapa', sourceRevision: 'Rasējuma versija', scope: 'Pārbaudes tvērums', selected: 'Atlase', all: 'Visa lapa', preflight: 'Ražošanas pārbaude', curveMode: 'Līkņu eksports', cuttingLayers: 'Griešanas slāņi', byColor: 'Pēc krāsas', standard: 'Standarta', sharedCuts: 'Kopīgie griezumi', enabled: 'Ieslēgti', disabled: 'Izslēgti', omissions: 'Izlaistie objekti', enabledProductionLayers: 'Visi ieslēgtie ražošanas slāņi', filteredByLayer: 'Pēc slāņa izlaistie objekti', objectColors: 'Objektu krāsas'
};
export function filePreviewCopy(locale: unknown) { return locale === 'ru' ? ru : locale === 'lv' ? lv : en; }
