import {useSyncExternalStore} from 'react';
import {locale} from 'svelte-i18n';
import {get} from 'svelte/store';

const en = {
  title:'Snap options',open:'Snap options…',enabled:'Enable snapping',gridShow:'Show document grid',targets:'Snap targets',objects:'Objects',objectPoints:'CAD object snap points',
  endpoints:'Endpoints and nodes',midpoints:'Segment midpoints',centers:'Centres',quadrants:'Quadrants',intersections:'Intersections',nearest:'Nearest point',grid:'Grid points',
  guidelines:'Document guidelines',page:'Page edges and points',pageSizeRequired:'Set a calibrated sheet size to use page snapping.',pageSetup:'Page setup',guidelinesHelp:'CAD tools snap to document guidelines after exact object targets and before nearest points or the grid. Locked and hidden guidelines remain snap targets while this option is on. Pick snaps selection bounds to guidelines too.',
  perpendicular:'Perpendicular to edges and curves',tangent:'Tangent to circles, arcs, ellipses and Bézier curves',
  constructionHelp:'Place a polyline vertex or the first dimension point, then move near the desired perpendicular or tangent. Circles, ellipses and Bézier curves use their original geometry. Arcs snap within their drawn sweep.',
  tolerance:'Snap distance (screen px)',gridSpacing:'Grid step',range:'Allowed range',
  toleranceInvalid:'Enter a snap distance from 2 to 30 screen pixels.',gridInvalid:'Enter a grid step within the allowed range.',failed:'The drawing changed or the setting could not be saved. Try again.',
  scope:'CAD targets apply to polylines, Bézier curves, circles, arcs and dimensions, including CAD node and dimension endpoint editing.',
  keys:'Hold Q to bypass snapping. Ctrl temporarily toggles snapping; Shift constrains movement. Grab an object node, midpoint or centre to snap that feature to another object.',off:'Snapping is off. You can still configure targets below.',
  gridHelp:'Grid points applies to CAD tools and Pick movement. The grid display has its own switch.',intersectionsHelp:'Snap to isolated crossings, tangent contacts and touching endpoints between straight segments, cubic Béziers, circles, ellipses and circular arcs. Arc targets stay within their drawn sweep.',readOnly:'Snap targets and distances are read-only in this drawing.'
};
type Key=keyof typeof en;
const ru:Record<Key,string> = {
  title:'Параметры привязки',open:'Параметры привязки…',enabled:'Включить привязку',gridShow:'Показать сетку документа',targets:'Цели привязки',objects:'Объекты',objectPoints:'Точки привязки к объектам CAD',
  endpoints:'Концы и узлы',midpoints:'Середины сегментов',centers:'Центры',quadrants:'Квадранты',intersections:'Пересечения',nearest:'Ближайшая точка',grid:'Точки сетки',
  guidelines:'Направляющие документа',page:'Края и точки страницы',pageSizeRequired:'Задайте размер листа и масштаб для привязки к странице.',pageSetup:'Параметры страницы',guidelinesHelp:'Инструменты CAD привязываются к направляющим после точных точек объектов и перед ближайшими точками или сеткой. Заблокированные и скрытые направляющие остаются целями привязки, пока эта опция включена. Инструмент выбора также привязывает границы выделения к направляющим.',
  perpendicular:'Перпендикуляр к рёбрам и кривым',tangent:'Касательная к окружностям, дугам, эллипсам и кривым Безье',
  constructionHelp:'Поставьте вершину полилинии или первую точку размера, затем подведите курсор к нужному перпендикуляру или касательной. Для окружностей, эллипсов и кривых Безье используется исходная геометрия. На дугах привязка действует в пределах видимого участка.',
  tolerance:'Радиус привязки (пикс. экрана)',gridSpacing:'Шаг сетки',range:'Допустимый диапазон',
  toleranceInvalid:'Введите радиус привязки от 2 до 30 экранных пикселей.',gridInvalid:'Введите шаг сетки в допустимом диапазоне.',failed:'Чертёж изменился или настройку не удалось сохранить. Повторите попытку.',
  scope:'Привязки CAD работают с полилиниями, кривыми Безье, окружностями, дугами и размерами, включая редактирование узлов CAD и концов размеров.',
  keys:'Удерживайте Q для движения без привязки. Ctrl временно переключает привязку; Shift ограничивает движение. Возьмите объект за узел, середину сегмента или центр, чтобы совместить эту точку с другим объектом.',off:'Привязка отключена. Цели привязки можно настроить ниже.',
  gridHelp:'Точки сетки используются инструментами CAD и при перемещении инструментом выбора. Отображение сетки включается отдельно.',intersectionsHelp:'Привязка к отдельным точкам пересечения и касания, включая общие концы, для прямых отрезков, кубических кривых Безье, окружностей, эллипсов и дуг окружностей. Точки на дугах лежат в пределах нарисованной части.',readOnly:'В этом чертеже параметры и расстояния привязки доступны только для чтения.'
};
const lv:Record<Key,string> = {
  title:'Piesaistes iestatījumi',open:'Piesaistes iestatījumi…',enabled:'Iespējot piesaisti',gridShow:'Rādīt dokumenta režģi',targets:'Piesaistes mērķi',objects:'Objekti',objectPoints:'CAD objektu piesaistes punkti',
  endpoints:'Galapunkti un mezgli',midpoints:'Segmentu viduspunkti',centers:'Centri',quadrants:'Kvadranti',intersections:'Krustpunkti',nearest:'Tuvākais punkts',grid:'Režģa punkti',
  guidelines:'Dokumenta vadlīnijas',page:'Lapas malas un punkti',pageSizeRequired:'Norādiet lapas izmēru un mērogu, lai izmantotu piesaisti lapai.',pageSetup:'Lapas iestatījumi',guidelinesHelp:'CAD rīki piesaistās dokumenta vadlīnijām pēc precīzajiem objektu punktiem un pirms tuvākajiem punktiem vai režģa. Bloķētas un paslēptas vadlīnijas paliek piesaistes mērķi, kamēr šī opcija ir ieslēgta. Atlases rīks piesaista arī atlases robežas pie vadlīnijām.',
  perpendicular:'Perpendikuls pret malām un līknēm',tangent:'Pieskare apļiem, lokiem, elipsēm un Bezjē līknēm',
  constructionHelp:'Novietojiet polilīnijas virsotni vai pirmo izmēra punktu un virziet kursoru pie vajadzīgā perpendikula vai pieskares. Riņķiem, elipsēm un Bezjē līknēm izmanto sākotnējo ģeometriju. Loka piesaiste darbojas tā uzzīmētajā daļā.',
  tolerance:'Piesaistes attālums (ekrāna px)',gridSpacing:'Režģa solis',range:'Atļautais diapazons',
  toleranceInvalid:'Ievadiet piesaistes attālumu no 2 līdz 30 ekrāna pikseļiem.',gridInvalid:'Ievadiet režģa soli atļautajā diapazonā.',failed:'Zīmējums mainījās vai iestatījumu neizdevās saglabāt. Mēģiniet vēlreiz.',
  scope:'CAD piesaistes darbojas polilīnijām, Bezjē līknēm, apļiem, lokiem un izmēriem, arī rediģējot CAD mezglus un izmēru galapunktus.',
  keys:'Turiet Q, lai īslaicīgi izslēgtu piesaisti. Ctrl pārslēdz piesaisti; Shift ierobežo kustību. Satveriet objekta mezglu, segmenta viduspunktu vai centru, lai piesaistītu šo punktu citam objektam.',off:'Piesaiste ir izslēgta. Piesaistes mērķus joprojām var iestatīt zemāk.',
  gridHelp:'Režģa punkti darbojas ar CAD rīkiem un pārvietojot objektus ar atlases rīku. Režģa rādīšanu ieslēdz atsevišķi.',intersectionsHelp:'Piesaiste atsevišķiem krustpunktiem, pieskares punktiem un kopīgiem galapunktiem starp taisniem nogriežņiem, kubiskām Bezjē līknēm, apļiem, elipsēm un apļu lokiem. Piesaiste pie loka darbojas tā uzzīmētās daļas robežās.',readOnly:'Šajā zīmējumā piesaistes punkti un attālumi ir tikai lasāmi.'
};
const subscribe=(notify:()=>void)=>locale.subscribe(()=>notify());
export function useSnapText(){
  const language=useSyncExternalStore(subscribe,()=>get(locale),()=>get(locale));
  const copy=language?.startsWith('ru')?ru:language?.startsWith('lv')?lv:en;
  return (key:Key)=>copy[key];
}
