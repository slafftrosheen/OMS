import {useSyncExternalStore} from 'react';
import {get} from 'svelte/store';
import {locale} from 'svelte-i18n';
const en={
 contact:'Tangential cut contact',withinSegment:'Loop within segment',crossing:'Self-crossing cut',crossingsIncomplete:'Only part of the drawing was checked for self-crossings. Check smaller selections to finish.',
 betweenContours:'Check between contours',contourCrossing:'Separate contour crossing',contourContact:'Separate contour contact',meetsWith:'Meets',contourContactsIncomplete:'Some contour pairs could not be checked. Review smaller selections to finish.',
 openDxf:'Open DXF export',
 checkGaps:'Check endpoint gaps',maximumGap:'Maximum endpoint gap (mm)',invalidGap:'Enter a gap from 0.001 to 1 mm.',
 endpointGap:'Gap between open ends',endGapCount:'Endpoint gaps',gapLength:'Gap length',reviewJoin:'Review join',
 ambiguousGap:'An endpoint has multiple nearby matches.',gapScanIncomplete:'Endpoint gaps were checked partially. Check a smaller selection.',
 shared:'Shared straight cut',sharedEdges:'Shared sections',duplicatePasses:'Duplicate passes',overlapsWith:'Shares with',
 sharedLength:'Shared length',coveringContours:'Contours on this section',
 sharedHelp:'Locate selects every object on a shared section. Use Cut shared edges once in DXF export to merge these cuts. This check includes overlaps across colors. Color-layer export matches within each color.',
 title:'Production check',scope:'Artwork scope',selected:'Captured selection',all:'All page objects',threshold:'Short segment threshold',scan:'Check drawing',refresh:'Refresh check',
 setup:'Set document units and scale first.',help:'Review cutting paths before export. Open paths may be intentional for engraving or bending; these are review findings, not automatic errors.',
 limits:'Up to 1,000 objects and 12,000 segments. Duplicate checks compare recorded geometry at 0.000001 mm precision, ignoring direction and closed start nodes. Different segmentation or converted conics can remain unmatched. Each contour is checked for interior crossings of straight and Bézier segments, tangential contacts and loops within a cubic. Shared endpoints, overlapping curves, kerf and machine settings are outside the crossing check.',
 checked:'Exportable objects',omitted:'Omitted objects',openCount:'Open contours',closedCount:'Closed contours',issues:'Findings',filter:'Show',everything:'All findings',locate:'Locate',stale:'The drawing changed. Refresh before locating findings.',empty:'Select artwork or choose all page objects.',limit:'This drawing exceeds the check limits. Check a smaller selection.',failed:'The drawing could not be checked.',invalidSettings:'Enter a threshold greater than 0 and no more than 100 mm.',none:'No findings in the checks performed. This is not machine approval.',truncated:'Only the first 500 findings are listed. Check smaller selections to see the rest.',contour:'Contour',segment:'Segment',upper:'Length upper bound',duplicateOf:'Matches',
 open:'Open cutting path',zero:'Zero-length segment',short:'Short segment',duplicate:'Matching path',clipped:'Clipped geometry omitted',invalid:'Invalid geometry omitted',text:'Text/annotation omitted',unsupported:'Non-cutting or unsupported object',
};
type Key=keyof typeof en;
const ru:Record<Key,string>={
 contact:'Касание участков реза',withinSegment:'Петля внутри сегмента',crossing:'Самопересечение контура резки',crossingsIncomplete:'Самопересечения проверены только частично. Завершите проверку, выбирая меньше объектов за раз.',
 betweenContours:'Проверить между контурами',contourCrossing:'Пересечение разных контуров',contourContact:'Касание разных контуров',meetsWith:'Пересекается или касается',contourContactsIncomplete:'Некоторые пары контуров не удалось проверить. Выберите меньшие группы для проверки.',
 openDxf:'Открыть экспорт DXF',
 checkGaps:'Проверить зазоры между концами',maximumGap:'Максимальный зазор между концами (мм)',invalidGap:'Введите зазор от 0,001 до 1 мм.',
 endpointGap:'Зазор между открытыми концами',endGapCount:'Зазоры между концами',gapLength:'Длина зазора',reviewJoin:'Проверить соединение',
 ambiguousGap:'У одного из концов несколько возможных пар.',gapScanIncomplete:'Зазоры проверены частично. Выберите меньше объектов.',
 shared:'Общий прямой рез',sharedEdges:'Общие участки',duplicatePasses:'Повторные проходы',overlapsWith:'Общий участок с',
 sharedLength:'Длина общего участка',coveringContours:'Контуров на этом участке',
 sharedHelp:'Кнопка «Найти» выделяет все объекты на общем участке. Чтобы объединить резы, включите «Резать общие кромки один раз» при экспорте DXF. Проверка учитывает участки разных цветов. При экспорте по цвету объединяются резы одного цвета.',
 title:'Проверка для производства',scope:'Область проверки',selected:'Зафиксированное выделение',all:'Все объекты страницы',threshold:'Порог короткого сегмента',scan:'Проверить чертёж',refresh:'Обновить проверку',
 setup:'Сначала задайте единицы и масштаб документа.',help:'Проверьте траектории перед экспортом. Открытые пути могут быть нужны для гравировки или гибки; это замечания для проверки, а не автоматические ошибки.',
 limits:'До 1000 объектов и 12000 сегментов. Совпадения сравниваются по записанной геометрии с точностью 0,000001 мм без учёта направления и начального узла замкнутого пути. Иная разбивка и преобразованные дуги могут не совпасть. Внутри каждого контура проверяются пересечения прямых и кривых Безье, касания и петли внутри кубического сегмента. Общие конечные точки, совпадающие участки кривых, ширина реза и настройки станка в эту проверку не входят.',
 checked:'Экспортируемые объекты',omitted:'Пропущенные объекты',openCount:'Открытые контуры',closedCount:'Замкнутые контуры',issues:'Замечания',filter:'Показать',everything:'Все замечания',locate:'Найти',stale:'Чертёж изменился. Обновите проверку перед поиском объектов.',empty:'Выделите объекты или выберите всю страницу.',limit:'Превышен предел проверки. Выберите меньше объектов.',failed:'Не удалось проверить чертёж.',invalidSettings:'Введите порог больше 0 и не более 100 мм.',none:'Замечаний в выполненных проверках нет. Это не разрешение на запуск станка.',truncated:'Показаны первые 500 замечаний. Проверяйте меньшие выделения, чтобы увидеть остальные.',contour:'Контур',segment:'Сегмент',upper:'Верхняя граница длины',duplicateOf:'Совпадает с',
 open:'Открытый путь резки',zero:'Сегмент нулевой длины',short:'Короткий сегмент',duplicate:'Совпадающий путь',clipped:'Обрезанная геометрия пропущена',invalid:'Некорректная геометрия пропущена',text:'Текст/аннотация пропущены',unsupported:'Объект не для резки или не поддерживается',
};
const lv:Record<Key,string>={
 contact:'Griezuma posmu pieskāriens',withinSegment:'Cilpa segmentā',crossing:'Griešanas kontūras paškrustošanās',crossingsIncomplete:'Paškrustošanās pārbaude pabeigta tikai daļēji. Pārbaudiet mazākas objektu atlases.',
 betweenContours:'Pārbaudīt starp kontūrām',contourCrossing:'Atsevišķu kontūru krustojums',contourContact:'Atsevišķu kontūru pieskāriens',meetsWith:'Saskaras ar',contourContactsIncomplete:'Dažus kontūru pārus neizdevās pārbaudīt. Pārbaudiet mazākas atlases.',
 openDxf:'Atvērt DXF eksportu',
 checkGaps:'Pārbaudīt galapunktu atstarpes',maximumGap:'Maksimālā galapunktu atstarpe (mm)',invalidGap:'Ievadiet atstarpi no 0,001 līdz 1 mm.',
 endpointGap:'Atstarpe starp atvērtiem galiem',endGapCount:'Galapunktu atstarpes',gapLength:'Atstarpes garums',reviewJoin:'Pārskatīt savienojumu',
 ambiguousGap:'Vienam galapunktam ir vairākas atbilstības.',gapScanIncomplete:'Galapunktu atstarpes pārbaudītas daļēji. Atlasiet mazāk objektu.',
 shared:'Kopīgs taisns griezums',sharedEdges:'Kopīgie posmi',duplicatePasses:'Atkārtotie griezumi',overlapsWith:'Kopīgs ar',
 sharedLength:'Kopīgā posma garums',coveringContours:'Kontūras šajā posmā',
 sharedHelp:'Poga “Atrast” atlasa visus objektus kopīgajā posmā. DXF eksportā izvēlieties “Kopīgās malas griezt vienreiz”, lai apvienotu griezumus. Pārbaudē iekļauj arī dažādu krāsu pārklājumus. Eksportā pēc krāsas apvieno tikai vienas krāsas griezumus.',
 title:'Ražošanas pārbaude',scope:'Pārbaudes apgabals',selected:'Fiksētā atlase',all:'Visi lapas objekti',threshold:'Īsa segmenta slieksnis',scan:'Pārbaudīt zīmējumu',refresh:'Atjaunot pārbaudi',
 setup:'Vispirms iestatiet dokumenta mērvienības un mērogu.',help:'Pirms eksportēšanas pārbaudiet griešanas ceļus. Atvērti ceļi var būt paredzēti gravēšanai vai locīšanai; tie ir pārskatāmi atradumi, nevis automātiskas kļūdas.',
 limits:'Līdz 1000 objektiem un 12000 segmentiem. Sakritības salīdzina ierakstīto ģeometriju ar 0,000001 mm precizitāti, neņemot vērā virzienu un slēgtā ceļa sākuma mezglu. Cits segmentējums vai pārveidotas līknes var palikt neatpazītas. Katrā kontūrā pārbauda taisnu posmu un Bezjē līkņu iekšējos krustpunktus, pieskārienus un cilpas kubiskā segmentā. Kopīgi galapunkti, līkņu pārklāšanās, griezuma platums un darbgalda iestatījumi nav ietverti krustpunktu pārbaudē.',
 checked:'Eksportējami objekti',omitted:'Izlaisti objekti',openCount:'Atvērtas kontūras',closedCount:'Slēgtas kontūras',issues:'Atradumi',filter:'Rādīt',everything:'Visi atradumi',locate:'Atrast',stale:'Zīmējums mainījās. Pirms objektu atrašanas atjaunojiet pārbaudi.',empty:'Atlasiet objektus vai izvēlieties visu lapu.',limit:'Pārsniegts pārbaudes apjoms. Atlasiet mazāk objektu.',failed:'Neizdevās pārbaudīt zīmējumu.',invalidSettings:'Ievadiet slieksni, kas lielāks par 0 un nepārsniedz 100 mm.',none:'Veiktajās pārbaudēs atradumu nav. Tas nav apstiprinājums darbgalda palaišanai.',truncated:'Rādīti pirmie 500 atradumi. Pārbaudiet mazākas atlases, lai redzētu pārējos.',contour:'Kontūra',segment:'Segments',upper:'Garuma augšējā robeža',duplicateOf:'Sakrīt ar',
 open:'Atvērts griešanas ceļš',zero:'Nulles garuma segments',short:'Īss segments',duplicate:'Sakrītošs ceļš',clipped:'Apgriezta ģeometrija izlaista',invalid:'Nederīga ģeometrija izlaista',text:'Teksts/anotācija izlaista',unsupported:'Negriežams vai neatbalstīts objekts',
};
const subscribe=(notify:()=>void)=>locale.subscribe(()=>notify());
export function usePreflightText(){const lang=useSyncExternalStore(subscribe,()=>get(locale),()=>get(locale));const copy=lang?.startsWith('ru')?ru:lang?.startsWith('lv')?lv:en;return (key:Key)=>copy[key];}
