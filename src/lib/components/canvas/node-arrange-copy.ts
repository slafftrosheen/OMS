import {useSyncExternalStore} from 'react';
import {get} from 'svelte/store';
import {locale} from 'svelte-i18n';
const en={
  selectNodes:'Select nodes', activeContour:'Active contour', endpoints:'Open endpoints', invert:'Invert selection',
  selectNodesHint:'Select nodes by type across the object, or select the contour of the last active node.',
  splineInspector:'Drag the polygon controls or enter their coordinates on the Shape property bar. Toggle B-spline controls there to return to Bézier nodes.', splineControls:'B-spline controls', recoverSpline:'Recover B-spline controls', controlNumber:'Control point number', splineX:'Control X', splineY:'Control Y', insertControl:'Insert control between neighbours', removeControl:'Remove selected controls',
  joinNodes:'Join two nodes', breakNodes:'Break at selected nodes',
  joinHint:'Join two open ends at their midpoint. To join separate objects, combine them first.',
  breakHint:'Split the curve at each selected interior node or open a closed contour at the selected node.',
  length:'Length', selectedSegmentLength:'Length of the selected segments', segmentLengthUnavailable:'The selected segment length could not be calculated.',
  parts:'Parts', partsPerSegment:'Number of equal parts per selected segment', divideSegments:'Divide each selected segment into equal lengths',
  segments:'Segments', subdivide:'Subdivide selected segments', makeStraight:'Convert selected segments to lines', makeCurved:'Convert selected lines to Bézier curves',
  segmentSelectionHint:'Select one node for its outgoing segment, or select both ends of each segment.',
  title:'Transform and align nodes',selection:'Selected nodes',all:'Select all nodes',clear:'Clear nodes',none:'Select one Bézier object to edit its nodes.',
  pick:'Shift-click anchor handles to add or remove nodes. Use Ctrl/⌘ and Shift in this list for multiple or range selection.',
  drag:'Drag a selected anchor to move the set together. Drag a control handle to adjust that curve segment.',
  staleSelection:'Node selection clears after outside curve edits to avoid targeting changed node indices. Select the nodes again.',
  rotate:'Rotate nodes',scale:'Scale nodes',mirrorX:'Mirror horizontally',mirrorY:'Mirror vertically',
  pivot:'Pivot',pivotCenter:'Centre of selected nodes',pivotActive:'Active node',angle:'Rotation',scaleX:'Horizontal scale',scaleY:'Vertical scale',proportional:'Keep proportions',
  transformHelp:'The cross marks the pivot. Handles follow the selected nodes. Scaling and mirroring use page axes. Positive angles turn counterclockwise.',
  action:'Operation',move:'Move nodes',left:'Align left',centerX:'Align horizontal centres',right:'Align right',top:'Align top',centerY:'Align vertical centres',bottom:'Align bottom',
  distributeX:'Distribute horizontally',distributeY:'Distribute vertically',x:'Move X',y:'Move Y',axes:'Align/distribute uses page axes. Positive X moves right; positive Y moves up in CAD units (down in pixels).',
  review:'Review node changes',apply:'Apply node changes',preview:'Node change preview',changed:'Changed nodes',stale:'Drawing, selection or options changed. Review again.',
  done:'Node changes applied.',failed:'Could not change these nodes. Check selection, permissions and coordinate limits.',count:'Select one node to move or transform, two to align or three to distribute.',
  protected:'These nodes are locked or read-only.',unchanged:'The selected nodes are already in this position.',before:'Original',after:'Result',node:'Contour : node'
};
type Key=keyof typeof en;
const ru:Record<Key,string>={
  selectNodes:'Выбор узлов', activeContour:'Активный контур', endpoints:'Концы открытых контуров', invert:'Обратить выделение',
  selectNodesHint:'Выберите узлы по типу во всём объекте или контур последнего выбранного узла.',
  splineInspector:'Перетащите управляющие точки или введите их координаты на панели свойств инструмента «Форма». Отключите там управляющие точки B-сплайна, чтобы вернуться к узлам Безье.', splineControls:'Управляющие точки B-сплайна', recoverSpline:'Восстановить точки B-сплайна', controlNumber:'Номер управляющей точки', splineX:'X управляющей точки', splineY:'Y управляющей точки', insertControl:'Вставить точку между соседними', removeControl:'Удалить выбранные точки',
  joinNodes:'Соединить два узла', breakNodes:'Разорвать кривую в выбранных узлах',
  joinHint:'Совместить два конца в их средней точке. Сначала объедините объекты, если концы принадлежат разным объектам.',
  breakHint:'Разделить кривую в выбранных внутренних узлах или разомкнуть замкнутый контур в выбранном узле.',
  length:'Длина', selectedSegmentLength:'Длина выбранных сегментов', segmentLengthUnavailable:'Не удалось рассчитать длину выбранных сегментов.',
  parts:'Части', partsPerSegment:'Число равных частей каждого выбранного сегмента', divideSegments:'Разделить каждый выбранный сегмент на части равной длины',
  segments:'Сегменты', subdivide:'Подразделить выбранные сегменты', makeStraight:'Преобразовать выбранные сегменты в прямые', makeCurved:'Преобразовать выбранные прямые в кривые Безье',
  segmentSelectionHint:'Выберите один узел для следующего сегмента или оба конца каждого нужного сегмента.',
  title:'Преобразование и выравнивание узлов',selection:'Выбранные узлы',all:'Выбрать все узлы',clear:'Снять выбор',none:'Выберите один объект Безье для редактирования узлов.',
  pick:'Shift+щелчок по узлу добавляет или снимает выбор. В списке используйте Ctrl/⌘ и Shift для выбора нескольких узлов или диапазона.',
  drag:'Перетащите выбранный узел, чтобы переместить весь набор. Маркер управляющей точки изменяет отдельный сегмент кривой.',
  staleSelection:'После других правок кривой выбор узлов сбрасывается, чтобы не затронуть изменившиеся индексы. Выберите узлы снова.',
  rotate:'Повернуть узлы',scale:'Масштабировать узлы',mirrorX:'Отразить по горизонтали',mirrorY:'Отразить по вертикали',
  pivot:'Опорная точка',pivotCenter:'Центр выбранных узлов',pivotActive:'Активный узел',angle:'Угол поворота',scaleX:'Масштаб по горизонтали',scaleY:'Масштаб по вертикали',proportional:'Сохранять пропорции',
  transformHelp:'Крестик отмечает опорную точку. Направляющие перемещаются вместе с узлами. Масштаб и отражение заданы в осях страницы. Положительные углы отсчитываются против часовой стрелки.',
  action:'Операция',move:'Переместить узлы',left:'По левому краю',centerX:'По центру горизонтали',right:'По правому краю',top:'По верхнему краю',centerY:'По центру вертикали',bottom:'По нижнему краю',
  distributeX:'Распределить по горизонтали',distributeY:'Распределить по вертикали',x:'Сдвиг X',y:'Сдвиг Y',axes:'Выравнивание и распределение выполняются по осям страницы. Положительный X — вправо; положительный Y — вверх в CAD (вниз в пикселях).',
  review:'Просмотреть изменения',apply:'Применить изменения',preview:'Предпросмотр узлов',changed:'Изменено узлов',stale:'Чертёж, выбор или параметры изменились. Обновите просмотр.',
  done:'Изменения узлов применены.',failed:'Не удалось изменить узлы. Проверьте выбор, права и пределы координат.',count:'Для перемещения или преобразования нужен один узел, для выравнивания — два, для распределения — три.',
  protected:'Узлы заблокированы или доступны только для чтения.',unchanged:'Узлы уже находятся в этом положении.',before:'Исходное',after:'Результат',node:'Контур : узел'
};
const lv:Record<Key,string>={
  selectNodes:'Atlasīt mezglus', activeContour:'Aktīvais kontūrs', endpoints:'Atvērto kontūru galapunkti', invert:'Apvērst atlasi',
  selectNodesHint:'Atlasiet noteikta tipa mezglus visā objektā vai pēdējā atlasītā mezgla kontūru.',
  splineInspector:'Velciet kontrolpunktus vai ievadiet to koordinātas formas rīka īpašību joslā. Lai atgrieztos pie Bezjē mezgliem, joslā izslēdziet B-splaina kontrolpunktus.', splineControls:'B-splaina kontrolpunkti', recoverSpline:'Atjaunot B-splaina kontrolpunktus', controlNumber:'Kontrolpunkta numurs', splineX:'Kontrolpunkta X', splineY:'Kontrolpunkta Y', insertControl:'Ievietot kontrolpunktu starp blakuspunktiem', removeControl:'Dzēst atlasītos kontrolpunktus',
  joinNodes:'Savienot divus mezglus', breakNodes:'Pārraut līkni atlasītajos mezglos',
  joinHint:'Savienot divus galamezglus to viduspunktā. Ja tie pieder dažādiem objektiem, vispirms apvienojiet objektus.',
  breakHint:'Sadalīt līkni atlasītajos iekšējos mezglos vai atvērt slēgtu kontūru atlasītajā mezglā.',
  length:'Garums', selectedSegmentLength:'Atlasīto posmu garums', segmentLengthUnavailable:'Neizdevās aprēķināt atlasīto posmu garumu.',
  parts:'Daļas', partsPerSegment:'Vienādu daļu skaits katram atlasītajam posmam', divideSegments:'Sadalīt katru atlasīto posmu vienāda garuma daļās',
  segments:'Posmi', subdivide:'Sadalīt atlasītos posmus', makeStraight:'Pārveidot atlasītos posmus par taisnēm', makeCurved:'Pārveidot atlasītos taisnos posmus par Bezjē līknēm',
  segmentSelectionHint:'Atlasiet vienu mezglu nākamajam posmam vai atlasiet abus katra vajadzīgā posma galus.',
  title:'Mezglu pārveide un līdzināšana',selection:'Atlasītie mezgli',all:'Atlasīt visus mezglus',clear:'Notīrīt atlasi',none:'Atlasiet vienu Bezjē objektu, lai rediģētu mezglus.',
  pick:'Shift un klikšķis uz mezgla pievieno vai noņem to. Sarakstā izmantojiet Ctrl/⌘ un Shift vairāku mezglu vai diapazona atlasei.',
  drag:'Velciet atlasītu mezglu, lai pārvietotu visu atlasi. Velkot vadības turi, mainās attiecīgais līknes posms.',
  staleSelection:'Pēc citām līknes izmaiņām mezglu atlase tiek notīrīta, lai nepārvietotu nepareizus indeksus. Atlasiet mezglus vēlreiz.',
  rotate:'Pagriezt mezglus',scale:'Mērogot mezglus',mirrorX:'Spoguļot horizontāli',mirrorY:'Spoguļot vertikāli',
  pivot:'Atskaites punkts',pivotCenter:'Atlasīto mezglu centrs',pivotActive:'Aktīvais mezgls',angle:'Pagrieziena leņķis',scaleX:'Horizontālais mērogs',scaleY:'Vertikālais mērogs',proportional:'Saglabāt proporcijas',
  transformHelp:'Krustiņš rāda atskaites punktu. Vadības turi pārvietojas kopā ar mezgliem. Mērogošana un spoguļošana notiek lapas asīs. Pozitīvs leņķis pagriež pretēji pulksteņrādītāja virzienam.',
  action:'Darbība',move:'Pārvietot mezglus',left:'Līdzināt pa kreisi',centerX:'Līdzināt horizontāli centrā',right:'Līdzināt pa labi',top:'Līdzināt augšā',centerY:'Līdzināt vertikāli centrā',bottom:'Līdzināt apakšā',
  distributeX:'Sadalīt horizontāli',distributeY:'Sadalīt vertikāli',x:'X nobīde',y:'Y nobīde',axes:'Līdzināšana un sadalīšana notiek lapas asīs. Pozitīvs X ir pa labi; pozitīvs Y ir augšup CAD vienībās (lejup pikseļos).',
  review:'Pārskatīt mezglu izmaiņas',apply:'Lietot izmaiņas',preview:'Mezglu priekšskatījums',changed:'Mainītie mezgli',stale:'Zīmējums, atlase vai iestatījumi mainījās. Pārskatiet vēlreiz.',
  done:'Mezglu izmaiņas lietotas.',failed:'Neizdevās mainīt mezglus. Pārbaudiet atlasi, tiesības un koordinātu robežas.',count:'Pārvietošanai vai pārveidei vajag vienu mezglu, līdzināšanai divus, sadalīšanai trīs.',
  protected:'Mezgli ir bloķēti vai tikai lasāmi.',unchanged:'Mezgli jau atrodas šajā pozīcijā.',before:'Sākotnējais',after:'Rezultāts',node:'Kontūra : mezgls'
};
const subscribe=(notify:()=>void)=>locale.subscribe(()=>notify());
export function useNodeArrangeText(){const lang=useSyncExternalStore(subscribe,()=>get(locale),()=>get(locale));const copy=lang?.startsWith('ru')?ru:lang?.startsWith('lv')?lv:en;return (key:Key)=>copy[key];}
