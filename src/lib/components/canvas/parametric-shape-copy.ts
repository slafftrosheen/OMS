import { useSyncExternalStore } from 'react';
import { get } from 'svelte/store';
import { locale } from 'svelte-i18n';
const en = {
  'block-arrow': 'Block arrow', direction: 'Direction', right: '→ Right', left: '← Left', up: '↑ Up', down: '↓ Down',
  horizontal: '↔ Left and right', vertical: '↕ Up and down', shaftWidth: 'Shaft width', headLength: 'Head length', fit: 'Fit shaft and heads',
  arrowHelp: 'Outer size is measured before rotation. Direction swaps width and height when you change axes. Head length applies to each end with a point.',
  invalidArrow: 'Check the size, center and rotation. The shaft must be narrower than the head. Leave room between the head and the opposite end.',
  spiral: 'Spiral', turns: 'Turns', spacing: 'Turn spacing', uniform: 'Uniform', growing: 'Growing',
  growth: 'Pitch growth per turn (%)', startRatio: 'Start radius (%)', startAngle: 'Start angle (°)',
  cw: 'Clockwise', ccw: 'Counterclockwise', openContours: 'Open contours',
  spiralHelp: 'Width and height define the outer ellipse before rotation. The start radius is a percentage of the outer radius. A 25% increase makes each full turn 1.25 times wider than the previous one.',
  invalidSpiral: 'Check the size, center and angle. Enter 0.25–64 turns, a 0–99% start radius and 1–100% pitch growth for growing spacing.',
  spiralLimit: 'The turns are too dense or need too many nodes for 0.005 mm accuracy. Reduce the turn count or growth.',
  title: 'Polygons, stars, arrows and spirals', kind: 'Shape', polygon: 'Polygon', star: 'Star', 'complex-star': 'Complex star',
  points: 'Sides / points', step: 'Connect every nth point', ratio: 'Inner radius (%)', width: 'Outer width', height: 'Outer height',
  centerX: 'Center X', centerY: 'Center Y', rotation: 'Rotation (°)', proportions: 'Keep proportions', viewCenter: 'Use view center',
  corner: 'Polygon corners', sharp: 'Sharp', fillet: 'Rounded', chamfer: 'Chamfered', cornerSize: 'Radius / cut distance',
  preview: 'Preview', apply: 'Create shape', created: 'Shape created. Use F10 to edit its nodes.', stale: 'Settings or drawing changed. Preview again.',
  failed: 'The shape could not be created. No drawing changes were applied.', input: 'Enter valid dimensions and center coordinates, 3–64 points, and rotation from −360° to 360°.',
  invalidRatio: 'Inner radius must be at least 10% and less than 100%.', invalidStep: 'The connection step must be an integer from 2 to less than half the point count.',
  invalidCorner: 'Corner size must be positive and leave space between adjacent corners. Corner finishing is available for polygons only.',
  size: 'Actual bounds', contours: 'Closed contours', nodeCount: 'Nodes', dimensionsHelp: 'Dimensions describe the outer ellipse before rotation and corner finishing. Actual shape bounds are shown in the preview.',
  crossingHelp: 'Complex-star paths cross by design; some point/step combinations form separate closed contours. Review cutting paths before production.',
  cornerHelp: 'Rounded corners use cubic curve approximations. Chamfer distance is measured along each adjoining edge.', setup: 'Set document units and scale first.'
};
type Key = keyof typeof en;
const ru: Record<Key, string> = {
  'block-arrow': 'Блочная стрелка', direction: 'Направление', right: '→ Вправо', left: '← Влево', up: '↑ Вверх', down: '↓ Вниз',
  horizontal: '↔ Влево и вправо', vertical: '↕ Вверх и вниз', shaftWidth: 'Ширина стержня', headLength: 'Длина наконечника', fit: 'Подогнать стержень и наконечники',
  arrowHelp: 'Габариты заданы до поворота. При смене оси ширина и высота меняются местами. Длина задаётся для каждого наконечника.',
  invalidArrow: 'Проверьте размеры, центр и угол поворота. Стержень должен быть уже наконечника. Оставьте место для стержня по длине стрелки.',
  spiral: 'Спираль', turns: 'Число витков', spacing: 'Шаг витков', uniform: 'Постоянный', growing: 'Растущий',
  growth: 'Рост шага за виток (%)', startRatio: 'Начальный радиус (%)', startAngle: 'Начальный угол (°)',
  cw: 'По часовой стрелке', ccw: 'Против часовой стрелки', openContours: 'Открытые контуры',
  spiralHelp: 'Ширина и высота задают внешний эллипс до поворота. Начальный радиус задан в процентах от внешнего. При росте на 25% шаг каждого полного витка в 1,25 раза больше предыдущего.',
  invalidSpiral: 'Проверьте размеры, центр и угол. Укажите 0,25–64 витка, начальный радиус 0–99% и для растущего шага рост 1–100%.',
  spiralLimit: 'Витки расположены слишком плотно или для точности 0,005 мм требуется слишком много узлов. Уменьшите число витков или рост шага.',
  title: 'Многоугольники, звёзды, стрелки и спирали', kind: 'Фигура', polygon: 'Многоугольник', star: 'Звезда', 'complex-star': 'Сложная звезда',
  points: 'Стороны / вершины', step: 'Соединять каждую n-ю вершину', ratio: 'Внутренний радиус (%)', width: 'Внешняя ширина', height: 'Внешняя высота',
  centerX: 'Центр X', centerY: 'Центр Y', rotation: 'Поворот (°)', proportions: 'Сохранять пропорции', viewCenter: 'Центр видимой области',
  corner: 'Углы многоугольника', sharp: 'Острые', fillet: 'Скруглённые', chamfer: 'Фаски', cornerSize: 'Радиус / длина среза',
  preview: 'Предпросмотр', apply: 'Создать фигуру', created: 'Фигура создана. F10 — редактирование узлов.', stale: 'Настройки или чертёж изменились. Повторите предпросмотр.',
  failed: 'Не удалось создать фигуру. Чертёж не изменён.', input: 'Введите размеры и координаты центра, 3–64 вершины и поворот от −360° до 360°.',
  invalidRatio: 'Внутренний радиус должен быть не меньше 10% и меньше 100%.', invalidStep: 'Шаг соединения — целое число от 2 до значения меньше половины числа вершин.',
  invalidCorner: 'Размер угла должен быть положительным; соседние углы не должны пересекаться. Обработка углов доступна только для многоугольников.',
  size: 'Фактические габариты', contours: 'Замкнутые контуры', nodeCount: 'Узлы', dimensionsHelp: 'Размеры задают внешний эллипс до поворота и обработки углов. Фактические габариты показаны в предпросмотре.',
  crossingHelp: 'Линии сложной звезды пересекаются; некоторые сочетания числа вершин и шага образуют отдельные замкнутые контуры. Проверьте траектории перед резкой.',
  cornerHelp: 'Скругления приближены кубическими кривыми. Длина фаски измеряется вдоль каждой смежной стороны.', setup: 'Сначала задайте единицы и масштаб документа.'
};
const lv: Record<Key, string> = {
  'block-arrow': 'Bloka bulta', direction: 'Virziens', right: '→ Pa labi', left: '← Pa kreisi', up: '↑ Uz augšu', down: '↓ Uz leju',
  horizontal: '↔ Pa kreisi un pa labi', vertical: '↕ Uz augšu un uz leju', shaftWidth: 'Kāta platums', headLength: 'Uzgaļa garums', fit: 'Pielāgot kātu un uzgaļus',
  arrowHelp: 'Ārējie izmēri norādīti pirms pagriešanas. Mainot asi, platums un augstums mainās vietām. Garums attiecas uz katru uzgali.',
  invalidArrow: 'Pārbaudiet izmērus, centru un pagrieziena leņķi. Kātam jābūt šaurākam par uzgali. Atvēliet vietu kātam bultas garumā.',
  spiral: 'Spirāle', turns: 'Vijumu skaits', spacing: 'Vijumu solis', uniform: 'Vienmērīgs', growing: 'Augošs',
  growth: 'Soļa pieaugums vijumā (%)', startRatio: 'Sākuma rādiuss (%)', startAngle: 'Sākuma leņķis (°)',
  cw: 'Pulksteņrādītāja virzienā', ccw: 'Pretēji pulksteņrādītāja virzienam', openContours: 'Atvērtas kontūras',
  spiralHelp: 'Platums un augstums nosaka ārējo elipsi pirms pagriešanas. Sākuma rādiuss norādīts procentos no ārējā rādiusa. Pieaugot par 25%, katra nākamā pilnā vijuma solis ir 1,25 reizes lielāks.',
  invalidSpiral: 'Pārbaudiet izmērus, centru un leņķi. Ievadiet 0,25–64 vijumus, sākuma rādiusu 0–99% un augošam solim pieaugumu 1–100%.',
  spiralLimit: 'Vijumi ir pārāk blīvi vai 0,005 mm precizitātei vajag pārāk daudz mezglu. Samaziniet vijumu skaitu vai soļa pieaugumu.',
  title: 'Daudzstūri, zvaigznes, bultas un spirāles', kind: 'Figūra', polygon: 'Daudzstūris', star: 'Zvaigzne', 'complex-star': 'Sarežģīta zvaigzne',
  points: 'Malas / virsotnes', step: 'Savienot katru n-to virsotni', ratio: 'Iekšējais rādiuss (%)', width: 'Ārējais platums', height: 'Ārējais augstums',
  centerX: 'Centrs X', centerY: 'Centrs Y', rotation: 'Pagrieziens (°)', proportions: 'Saglabāt proporcijas', viewCenter: 'Skata centrs',
  corner: 'Daudzstūra stūri', sharp: 'Asi', fillet: 'Noapaļoti', chamfer: 'Noslīpināti', cornerSize: 'Rādiuss / nogriezuma garums',
  preview: 'Priekšskatīt', apply: 'Izveidot figūru', created: 'Figūra izveidota. F10 — mezglu rediģēšana.', stale: 'Iestatījumi vai zīmējums mainījies. Atkārtojiet priekšskatījumu.',
  failed: 'Figūru neizdevās izveidot. Zīmējums nav mainīts.', input: 'Ievadiet derīgus izmērus, centra koordinātas, 3–64 virsotnes un pagriezienu no −360° līdz 360°.',
  invalidRatio: 'Iekšējam rādiusam jābūt vismaz 10% un mazāk par 100%.', invalidStep: 'Savienojuma solim jābūt veselam skaitlim no 2 līdz vērtībai, kas mazāka par pusi virsotņu skaita.',
  invalidCorner: 'Stūra izmēram jābūt pozitīvam, un blakus stūri nedrīkst pārklāties. Stūru apstrāde pieejama tikai daudzstūriem.',
  size: 'Faktiskie gabarīti', contours: 'Slēgtas kontūras', nodeCount: 'Mezgli', dimensionsHelp: 'Izmēri nosaka ārējo elipsi pirms pagriešanas un stūru apstrādes. Faktiskie gabarīti redzami priekšskatījumā.',
  crossingHelp: 'Sarežģītas zvaigznes līnijas krustojas; dažas virsotņu un soļa kombinācijas veido atsevišķas slēgtas kontūras. Pirms ražošanas pārbaudiet griešanas ceļus.',
  cornerHelp: 'Noapaļoti stūri ir kubisku līkņu tuvinājumi. Nogriezuma garumu mēra gar katru blakus malu.', setup: 'Vispirms iestatiet dokumenta mērvienības un mērogu.'
};
const subscribe = (notify: () => void) => locale.subscribe(() => notify());
export function useParametricShapeText() {
  const language = useSyncExternalStore(subscribe, () => get(locale), () => get(locale));
  const copy = language?.startsWith('ru') ? ru : language?.startsWith('lv') ? lv : en;
  return (key: Key) => copy[key];
}
export function parametricShapeError(error: unknown): Key {
  const code = error instanceof Error ? error.message : '';
  return code === 'shape-ratio' ? 'invalidRatio' : code === 'shape-step' ? 'invalidStep'
    : ['shape-corner', 'corners', 'corner-size'].includes(code) ? 'invalidCorner' : 'input';
}
