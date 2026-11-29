import {useSyncExternalStore} from 'react';
import {get} from 'svelte/store';
import {locale} from 'svelte-i18n';

const en = {
  pattern:'Grid pattern', straight:'Straight grid', staggerRows:'Stagger alternate rows', staggerColumns:'Stagger alternate columns', shiftPercent:'Shift (% of pitch)', invalidShift:'Enter a shift greater than 0% and less than 100%.', staggerCapacity:'The preview fills the sheet row by row up to the remaining drawing capacity.',
  protected:'Select editable artwork. Order forms, frames, clipped objects and locked objects cannot be repeated.',
  limit:'This layout exceeds 500 new objects, the page limit or the drawing capacity. Reduce rows or columns.',
  title:'Step and Repeat', spacing:'Spacing', edgeGap:'Gap between edges', offset:'Distance between copies',
  horizontal:'Horizontal', vertical:'Vertical', right:'Right', left:'Left', down:'Down', up:'Up',
  preview:'Preview layout', apply:'Create copies', stale:'The drawing or settings changed. Preview the layout again.',
  layout:'Copy layout', original:'Original selection', copies:'Copies', generated:'New objects',
  extent:'Overall size', gapHelp:'Rows and columns include the original. A negative gap overlaps the selection bounds.',
  offsetHelp:'Distances are measured from the same point on each copy. Rows and columns include the original.',
  previewHelp:'The preview shows selection bounds. All copies remain editable.',
  invalid:'Enter valid rows, columns and distances. Repeated rows or columns need a nonzero step.',
  mode:'Layout mode', manual:'Manual grid', sheet:'Fit to sheet', margin:'Edge margin', sheetSize:'Sheet size',
  sheetPreview:'Sheet layout with the edge margin, original selection and copies',
  sheetHelp:'Place the original inside the margin. Copies fill the sheet in the chosen directions from the original.',
  sheetNeedsPage:'Set a physical page size to fit copies on a sheet.',
  sheetCap:'This preview is limited to {limit} rows and {limit} columns.',
  sheetCapacity:'The preview uses the largest complete grid that fits the remaining drawing capacity.',
  showOverlay:'Show layout on canvas',
  repeatOutsideSheet:'Move the selection inside the sheet margin or reduce the margin.',
  repeatNoRoom:'There is no room for another copy. Try a different direction or smaller gaps.',
  invalidSheet:'Enter a nonnegative margin and gaps.',
  duplicateOffsetTitle:'Duplicate offsets · Ctrl+D', duplicateX:'X offset', duplicateY:'Y offset',
  saveDuplicateOffsets:'Use these duplicate offsets',
  duplicateOffsetHelp:'Positive X moves right; positive Y moves up. Zero places a copy on top. These page defaults replace the last Alt-drag displacement.',
  duplicateInvalid:'Enter finite X and Y offsets within the drawing coordinate limit. Zero is allowed.',
  duplicateSaved:'Duplicate offsets saved for this page.',
  duplicateBusy:'Finish or cancel the current drawing or drag before saving duplicate offsets.',
  duplicateFailed:'Duplicate offsets could not be saved. The drawing may be read-only or at its capacity.'
};
type Key=keyof typeof en;
const ru:Record<Key,string>={
  pattern:'Расположение сетки', straight:'Прямая сетка', staggerRows:'Сдвиг каждого второго ряда', staggerColumns:'Сдвиг каждого второго столбца', shiftPercent:'Сдвиг (% от шага)', invalidShift:'Укажите сдвиг больше 0% и меньше 100%.', staggerCapacity:'Лист заполняется по рядам до максимально допустимого количества объектов.',
  protected:'Выберите редактируемый рисунок. Формы заказа, рамки, обрезанные и заблокированные объекты нельзя повторять.',
  limit:'Расположение превышает 500 новых объектов, предел страницы или объём чертежа. Уменьшите число строк или столбцов.',
  title:'Шаг и повтор',spacing:'Интервалы',edgeGap:'Зазор между краями',offset:'Расстояние между копиями',
  horizontal:'По горизонтали',vertical:'По вертикали',right:'Вправо',left:'Влево',down:'Вниз',up:'Вверх',
  preview:'Просмотр расположения',apply:'Создать копии',stale:'Чертёж или параметры изменились. Обновите просмотр.',
  layout:'Расположение копий',original:'Исходное выделение',copies:'Копии',generated:'Новых объектов',
  extent:'Общий размер',gapHelp:'Строки и столбцы включают оригинал. Отрицательный зазор создаёт перекрытие границ выделения.',
  offsetHelp:'Расстояние измеряется от одинаковой точки каждой копии. Строки и столбцы включают оригинал.',
  previewHelp:'Просмотр показывает границы выделения. Все копии остаются редактируемыми.',
  invalid:'Укажите допустимые строки, столбцы и расстояния. Для повторения нужен ненулевой шаг.',
  mode:'Режим раскладки',manual:'Сетка вручную',sheet:'Заполнить лист',margin:'Отступ от края',sheetSize:'Размер листа',
  sheetPreview:'Раскладка на листе с отступом, оригиналом и копиями',
  sheetHelp:'Разместите оригинал внутри границ отступа. Копии заполнят лист от оригинала в выбранных направлениях.',
  sheetNeedsPage:'Задайте физический размер страницы для раскладки на листе.',
  sheetCap:'В предпросмотре не более {limit} строк и {limit} столбцов.',
  sheetCapacity:'В предпросмотре показана самая большая полная сетка, которая помещается в пределах ёмкости чертежа.',
  showOverlay:'Показать раскладку на чертеже',
  repeatOutsideSheet:'Переместите выделение внутрь области листа или уменьшите отступ.',
  repeatNoRoom:'Для ещё одной копии нет места. Измените направление или уменьшите зазоры.',
  invalidSheet:'Укажите неотрицательные значения отступа и зазоров.',
  duplicateOffsetTitle:'Смещение копии · Ctrl+D', duplicateX:'Смещение X', duplicateY:'Смещение Y',
  saveDuplicateOffsets:'Применить смещение копий',
  duplicateOffsetHelp:'Положительный X — вправо, положительный Y — вверх. Ноль размещает копию поверх оригинала. Настройки этой страницы заменяют смещение последнего копирования с Alt.',
  duplicateInvalid:'Введите конечные значения X и Y в пределах координат чертежа. Нулевое смещение допустимо.',
  duplicateSaved:'Смещение копий сохранено для этой страницы.',
  duplicateBusy:'Завершите или отмените текущее рисование или перетаскивание перед сохранением смещения копий.',
  duplicateFailed:'Не удалось сохранить смещение. Чертёж может быть доступен только для чтения или достиг предела объёма.'
};
const lv:Record<Key,string>={
  pattern:'Režģa izkārtojums', straight:'Taisns režģis', staggerRows:'Nobīdīt katru otro rindu', staggerColumns:'Nobīdīt katru otro kolonnu', shiftPercent:'Nobīde (% no soļa)', invalidShift:'Ievadiet nobīdi, kas lielāka par 0% un mazāka par 100%.', staggerCapacity:'Priekšskatījums aizpilda loksni pa rindām līdz atlikušajam zīmējuma ietilpības ierobežojumam.',
  protected:'Atlasiet rediģējamus zīmējuma objektus. Pasūtījuma formas, rāmjus, apgrieztus un bloķētus objektus nevar atkārtot.',
  limit:'Izkārtojums pārsniedz 500 jaunu objektu, lapas vai zīmējuma ietilpības ierobežojumu. Samaziniet rindu vai kolonnu skaitu.',
  title:'Solis un atkārtošana',spacing:'Atstarpes',edgeGap:'Atstarpe starp malām',offset:'Attālums starp kopijām',
  horizontal:'Horizontāli',vertical:'Vertikāli',right:'Pa labi',left:'Pa kreisi',down:'Uz leju',up:'Uz augšu',
  preview:'Priekšskatīt izkārtojumu',apply:'Izveidot kopijas',stale:'Zīmējums vai iestatījumi mainījās. Atjaunojiet priekšskatījumu.',
  layout:'Kopiju izkārtojums',original:'Sākotnējā atlase',copies:'Kopijas',generated:'Jauni objekti',
  extent:'Kopējais izmērs',gapHelp:'Rindas un kolonnas ietver oriģinālu. Negatīva atstarpe rada atlases robežu pārklāšanos.',
  offsetHelp:'Attālumu mēra no viena un tā paša punkta katrā kopijā. Rindas un kolonnas ietver oriģinālu.',
  previewHelp:'Priekšskatījumā redzamas atlases robežas. Visas kopijas var rediģēt.',
  invalid:'Ievadiet derīgu rindu, kolonnu un attālumu vērtību. Atkārtošanai nepieciešams solis, kas nav nulle.',
  mode:'Izkārtojuma režīms',manual:'Manuāls režģis',sheet:'Aizpildīt loksni',margin:'Atkāpe no malas',sheetSize:'Loksnes izmērs',
  sheetPreview:'Loksnes izkārtojums ar malas atkāpi, oriģinālu un kopijām',
  sheetHelp:'Novietojiet oriģinālu atkāpes iekšpusē. Kopijas aizpildīs loksni izvēlētajos virzienos no oriģināla.',
  sheetNeedsPage:'Iestatiet fizisku lapas izmēru, lai izvietotu kopijas uz loksnes.',
  sheetCap:'Priekšskatījumā var būt ne vairāk kā {limit} rindas un {limit} kolonnas.',
  sheetCapacity:'Priekšskatījumā redzams lielākais pilnais režģis, ko pieļauj atlikusī zīmējuma ietilpība.',
  showOverlay:'Rādīt izkārtojumu zīmējumā',
  repeatOutsideSheet:'Pārvietojiet atlasi atkāpes iekšpusē vai samaziniet atkāpi.',
  repeatNoRoom:'Vēl vienai kopijai nepietiek vietas. Mainiet virzienu vai samaziniet atstarpes.',
  invalidSheet:'Ievadiet nenegatīvas atkāpes un atstarpju vērtības.',
  duplicateOffsetTitle:'Kopijas nobīde · Ctrl+D', duplicateX:'X nobīde', duplicateY:'Y nobīde',
  saveDuplicateOffsets:'Lietot šīs kopiju nobīdes',
  duplicateOffsetHelp:'Pozitīvs X pārvieto pa labi, pozitīvs Y — uz augšu. Nulle novieto kopiju uz oriģināla. Šīs lapas iestatījumi aizstāj pēdējo nobīdi, kas iegūta, kopējot ar Alt.',
  duplicateInvalid:'Ievadiet galīgas X un Y vērtības zīmējuma koordinātu robežās. Ir atļauta arī nulle.',
  duplicateSaved:'Kopiju nobīdes ir saglabātas šai lapai.',
  duplicateBusy:'Pirms kopiju nobīžu saglabāšanas pabeidziet vai atceliet pašreizējo zīmēšanu vai vilkšanu.',
  duplicateFailed:'Neizdevās saglabāt nobīdes. Zīmējums var būt tikai lasāms vai sasniedzis ietilpības ierobežojumu.'
};
const subscribe=(notify:()=>void)=>locale.subscribe(()=>notify());
export function useRepeatText(){
  const language=useSyncExternalStore(subscribe,()=>get(locale),()=>get(locale));
  const copy=language?.startsWith('ru')?ru:language?.startsWith('lv')?lv:en;
  return (key:Key)=>copy[key];
}
