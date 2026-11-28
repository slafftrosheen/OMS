import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'vitest';
import { readVectorSvg, SVG_IMPORT_LIMIT } from '../../src/lib/components/canvas/cad-svg-import';
import { svgTransform } from '../../src/lib/components/canvas/cad-svg-coordinates';
import { curveBounds } from '../../src/lib/components/canvas/cad-curves';
import { serializeVectorDocument } from '../../src/lib/components/canvas/cad-vector-export';
import { prepareVectorImport } from '../../src/lib/components/canvas/cad-vector';
import { DEFAULT_CAD_SETTINGS } from '../../src/lib/components/canvas/cad-settings';
import { fixture } from '../helpers/cad-editor';

const { JSDOM } = createRequire(`${process.cwd()}/package.json`)('jsdom');

function load(content: string, attributes = 'width="100mm" height="50mm" viewBox="0 0 100 50"', prolog = '') {
  const dom = new JSDOM();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'DOMParser');
  Object.defineProperty(globalThis, 'DOMParser', { value: dom.window.DOMParser, configurable: true });
  try { return readVectorSvg(`${prolog}<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${content}</svg>`); }
  finally {
    if (previous) Object.defineProperty(globalThis, 'DOMParser', previous);
    else Reflect.deleteProperty(globalThis, 'DOMParser');
    dom.window.close();
  }
}

const near = (value: number, expected: number) => assert.ok(Math.abs(value - expected) < 1e-7, `${value} ≠ ${expected}`);

describe('editable SVG exchange', () => {
  it('resolves the CSS page size and editable shape geometry in the current viewport', () => {
    const { document, widthMm } = load(`<style>#sheet{width:50.8mm;height:25.4mm}
      .plate{x:5px;y:2px;width:25%;height:4px} .bore{cx:60;cy:20;rx:5px}</style>
      <rect class="plate" x="0" height="40" style="y:3px"/>
      <ellipse class="bore"/><circle cx="1" cy="1" r="1" style="cx:20%;cy:50%;r:4px"/>
      <rect width="20" height="10" style="width:auto"/> `, 'id="sheet" viewBox="0 0 96 48"');
    near(widthMm, 50.8);
    assert.equal(document.paths.length, 3);
    const [plate, bore, circle] = document.paths.map(path => curveBounds(path.contours));
    assert.deepEqual(plate, { x: 10, y: 6, w: 48, h: 8 });
    near(bore.x, 110); near(bore.y, 30); near(bore.w, 20); near(bore.h, 20);
    near(circle.x, 30.4); near(circle.y, 40); near(circle.w, 16); near(circle.h, 16);
    near(load('<rect width="4" height="4"/>', 'width="2in" height="1in" style="width:12px;height:6px"').widthMm, 50.8);
  });

  it('uses the same styled geometry for symbol instances and object-bounds clipping', () => {
    const { document } = load(`<style>.tile{width:50%;height:100%}
      .half{x:.5;width:.5px;height:1px} .sheet{x:4;y:2;width:24px;height:8px}
      .placement{x:40;y:4;width:80px;height:30px}</style>
      <defs><symbol id="stamp" viewBox="0 0 8 4"><rect class="tile"/></symbol>
      <clipPath id="right" clipPathUnits="objectBoundingBox"><rect class="half"/></clipPath></defs>
      <g clip-path="url(#right)"><rect class="sheet" width="1" height="1"/></g>
      <use href="#stamp" class="placement" width="16" height="8"/>
      <rect x="60" width="6" height="4" style="width:12;height:-1px"/>`, 'width="80" height="40"');
    assert.deepEqual(document.warnings, []);
    assert.deepEqual(document.paths.map(path => curveBounds(path.contours)), [
      { x:4, y:2, w:24, h:8 }, { x:40, y:4, w:8, h:8 }, { x:60, y:0, w:6, h:4 },
    ]);
    assert.deepEqual(curveBounds(document.paths[0].paint.clips![0].contours), { x:16, y:2, w:12, h:8 });
  });

  it('keeps Corel class-based colors and open cutting paths in a standard SVG 1.1 file', () => {
    const { document } = load(`<defs><style type="text/css"><![CDATA[
      /* Corel export */ .fil0 { fill:none } .str0 { stroke:#2B2A29; stroke-width:0.3; stroke-miterlimit:22.9256 }
      .fil1 { fill:#FF6600 } .skip { display:none }
    ]]></style></defs><path class="str0 fil0" d="M10 10L20 10"/>
    <g class="fil1"><rect width="4" height="8"/></g><rect class="skip" width="15" height="5"/> `, undefined,
    '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">');
    assert.deepEqual(document.warnings, []);
    assert.equal(document.paths.length, 2);
    const [cut, face] = document.paths;
    assert.equal(cut.paint.stroke, '#2b2a29'); assert.equal(cut.paint.fill, 'none');
    assert.equal(cut.contours[0].closed, false); near(cut.paint.strokeWidth, .3 * 96 / 25.4);
    assert.equal(face.paint.fill, '#ff6600');
  });

  it('uses local CSS specificity, source order, inline priority and gradient stop classes', () => {
    const { document } = load(`<style>
      rect {fill:#111111} .face {fill:#222222} .face, polygon {fill:#333333}
      rect.face {fill:#444444} #face {fill:#555555}
      .ink {fill:#666666 !important} .first {stop-color:#aa2244} .last {stop-color:#005588}
    </style><defs><linearGradient id="g"><stop class="first"/><stop offset="1" class="last"/></linearGradient></defs>
    <rect width="4" height="4" class="face" fill="#777"/><polygon points="0 0 4 4 4 0" class="face"/>
    <rect id="face" width="4" height="4" class="face"/><rect class="ink" style="fill:#abc" width="4" height="4"/>
    <rect class="ink" style="fill:#abc !important" width="4" height="4"/>
    <rect style="fill:url(#g)" width="4" height="4"/>`);
    assert.deepEqual(document.warnings, []);
    assert.deepEqual(document.paths.slice(0, 5).map(path => path.paint.fill), ['#444444', '#333333', '#555555', '#666666', '#aabbcc']);
    assert.deepEqual(document.paths[5].paint.gradient!.stops.map(stop => stop.color), ['#aa2244', '#005588']);
  });

  it('keeps external sheets and conditional rules inert while retaining supported rules', () => {
    const { document } = load(`<style>@import url(https://example.test/paint.css);
      @media print { .cut { display:none } } g > .cut { fill:#fff } .cut { fill:#123456 }
    </style><rect class="cut" width="4" height="4"/>`);
    assert.deepEqual(document.warnings, ['svg-style']);
    assert.equal(document.paths[0].paint.fill, '#123456');
    assert.doesNotMatch(JSON.stringify(document), /example\.test/);
    assert.throws(() => load('', undefined, '<!DOCTYPE svg [<!ENTITY ink "BLACK">]>'), /svg-format/);
  });

  it('resolves layer-specific inks and hides only guides belonging to that layer', () => {
    const { document } = load(`<style>
      .plate {fill:#888} #job > g.layer .plate.cut {fill:#ed1472}
      #job > .layer .guide {display:none} .registration > .frame .cut {stroke:#176299}
      #job > .layer > .plate {fill:#129655} .plate:hover {fill:#ff0000}
    </style><g id="job"><g class="layer registration">
      <rect class="plate" width="3" height="3"/><rect class="guide" width="4" height="4"/>
      <g class="frame"><g class="frame"><rect class="plate cut" width="5" height="5"/></g></g>
    </g><g><g class="layer"><rect class="plate cut" width="7" height="7"/></g></g></g>
    <rect class="guide" width="8" height="8" fill="#777"/>`);
    assert.deepEqual(document.paths.map(p => p.paint.fill), ['#129655', '#ed1472', '#888888', '#777777']);
    assert.equal(document.paths[1].paint.stroke, '#176299');
    assert.deepEqual(document.warnings, ['svg-style']);
  });

  it('compares specificity by ID, class and type counts, with inline styles above all selectors', () => {
    const { document } = load(`<style>#art {fill:#efa600}
      ${'.ink'.repeat(12)} {fill:#12afff}
      #page #art#art#art#art#art#art#art#art#art#art {stroke:#333}
      .ink.ink {stroke-width:3} .ink.ink {stroke-width:2}
    </style><g id="page"><rect id="art" class="ink" style="stroke:#456" width="4" height="4"/></g>`);
    assert.deepEqual(document.warnings, []);
    assert.equal(document.paths[0].paint.fill, '#efa600');
    assert.equal(document.paths[0].paint.stroke, '#445566');
    near(document.paths[0].paint.strokeWidth, 2 * 96 / 25.4);
    assert.throws(() => load(`<style>${'.ink'.repeat(65)} {fill:#fff}</style>`), /limit/);
  });

  it('keeps selector ancestry within each use instance and resolves paint servers in their definition tree', () => {
    const { document } = load(`<style>
      #job .face {fill:#800000} #parts .face {stroke:#000088}
      #stamp > .mark {fill:#00aa00} #job stop.ink {stop-color:#c0a126}
    </style><g id="job"><g id="stamp">
      <rect class="face" width="5" height="5"/><rect class="mark" width="4" height="4"/>
      <defs><linearGradient id="g"><stop class="ink"/><stop offset="1" class="ink"/></linearGradient></defs>
      <rect width="3" height="3" fill="url(#g)"/>
    </g></g><g id="parts"><use href="#stamp" fill="#347890"/></g>`);
    assert.deepEqual(document.warnings, []);
    assert.equal(document.paths[0].paint.fill, '#800000');
    assert.equal(document.paths[3].paint.fill, '#347890');
    assert.equal(document.paths[3].paint.stroke, 'none');
    assert.equal(document.paths[4].paint.fill, '#00aa00');
    assert.deepEqual(document.paths[5].paint.gradient!.stops.map(s => s.color), ['#c0a126', '#c0a126']);
  });

  it('enforces the selector work limit inside referenced paint servers', () => {
    const css = '.other-layer stop {stop-color:#111}'.repeat(1100);
    const stops = '<stop offset="0.5"/>'.repeat(40);
    assert.throws(() => load(`<style>${css}</style><defs>${'<g>'.repeat(30)}
      <linearGradient id="ink">${stops}</linearGradient>${'</g>'.repeat(30)}</defs>
      <rect width="4" height="4" fill="url(#ink)"/>`), /limit/);
  });

  it('preserves physical size, inherited style, exact Bézier controls and even-odd holes at 1:1', () => {
    const result = load('<g transform="translate(10 5)" fill="#146258" fill-rule="evenodd"><path d="M0 0C2 0 8 0 10 0L10 10H0Z M2 2h6v6h-6z"/></g>');
    const [path] = result.document.paths;
    near(result.widthMm, 100);
    assert.equal(path.fillRule, 'evenodd');
    assert.equal(path.paint.fill, '#146258');
    assert.equal(path.contours.length, 2);
    assert.deepEqual(path.contours.map(c => c.closed), [true, true]);
    const plan = prepareVectorImport(fixture().editor, DEFAULT_CAD_SETTINGS, result.document, result.widthMm, {x:0,y:0}, 'SVG');
    near(plan.widthMm, 10); near(plan.heightMm, 10);
    near(plan.contours[0].nodes[0].outX * 25.4 / 96, 2);
    near(plan.contours[0].nodes[1].inX * 25.4 / 96, -2);
    const physical = result.document.paths.map(p => ({ ...p, contours: p.contours.map(c => ({ ...c, nodes: c.nodes.map(n => ({
      ...n, x: n.x * .75, y: n.y * .75, inX: n.inX * .75, inY: n.inY * .75, outX: n.outX * .75, outY: n.outY * .75,
    })) })) }));
    assert.match(serializeVectorDocument(physical, 'pdf'), /f\*/);
    assert.match(serializeVectorDocument(physical, 'eps'), /eofill/);
  });

  it('honors unit conversions, centered meet and transformed shapes', () => {
    const { document, widthMm } = load('<rect x="10" y="20" width="10" height="10"/>',
      'width="2in" height="72pt" viewBox="10 20 10 10"');
    near(widthMm, 50.8);
    const bounds = curveBounds(document.paths[0].contours);
    near(bounds.x, 48); near(bounds.y, 0); near(bounds.w, 96);
    assert.deepEqual(svgTransform('translate(10, 20) scale(2)'), [2, 0, 0, 2, 10, 20]);
    assert.throws(() => svgTransform('translate(10) unknown(20)'), /svg-format/);
  });

  it('converts quadratic, shorthand and elliptical segments while preserving open strokes', () => {
    const { document } = load('<path fill="none" stroke="#185bc0" stroke-width="2" stroke-dasharray="2 3" d="M10 10q4 -6 10 0t10 0a5 5 0 0 1 10 0"/>');
    const [path] = document.paths;
    assert.equal(path.contours[0].closed, false);
    assert.ok(path.contours[0].nodes.some(n => n.outY));
    assert.ok(document.warnings.includes('svg-arcs'));
    near(path.paint.strokeWidth, 2 * 96 / 25.4);
    near(path.paint.dash[0], 2 * 96 / 25.4);
    const joined = load('<rect x="2" y="4" width="40" height="20" rx="5"/><circle cx="80" cy="20" r="10"/>');
    assert.ok(joined.document.paths.every(p => p.contours[0].closed));
  });

  it('handles a page crop and nested SVG clips without exposing masked geometry', () => {
    const { document } = load(`<defs><clipPath id="cut"><rect x="0" y="0" width="10" height="10"/></clipPath>
      <clipPath id="complex" clipPathUnits="objectBoundingBox"><rect width="1" height="1"/></clipPath></defs>
      <g transform="translate(5 5)" clip-path="url(#cut)"><rect width="20" height="20"/></g>
      <rect y="10" width="5" height="5" clip-path="url(#complex)"/>
      <rect x="90" y="5" width="20" height="20"/>`);
    assert.equal(document.paths.length, 3);
    const clipBounds = curveBounds(document.paths[0].paint.clips![0].contours);
    near(clipBounds.x, 5 * 96 / 25.4); near(clipBounds.w, 10 * 96 / 25.4);
    assert.equal(document.paths[1].paint.clips, undefined);
    assert.equal(document.paths[2].paint.clips?.length, 1);
    assert.deepEqual(document.warnings, []);
  });

  it('scales object-bounding-box clips to the true local Bézier bounds before the owner transform', () => {
    const { document } = load(`<defs><clipPath id="crop" clipPathUnits="objectBoundingBox" transform="translate(3 0)">
      <rect x=".1%" y=".25" width=".5%" height=".5"/></clipPath></defs>
      <path d="M10 20C10 60 30 60 30 20L30 10H10Z" transform="translate(65 5) rotate(90)"
       fill="#990000" stroke="#000" stroke-width="3" clip-path="url(#crop)"/>`, 'width="100" height="70"');
    assert.deepEqual(document.warnings, []);
    const bounds = curveBounds(document.paths[0].paint.clips![0].contours);
    near(bounds.x, 25); near(bounds.y, 20); near(bounds.w, 20); near(bounds.h, 10);
    assert.equal(document.paths[0].contours[0].nodes[0].outX, -40);
  });

  it('shares one local clip across a transformed group, including unpainted members in its extent', () => {
    const { document } = load(`<defs><path id="panel" d="M0 0h10v10H0Z"/>
      <clipPath id="slots" clipPathUnits="objectBoundingBox"><rect width=".32" height="1"/>
      <rect x=".6" width=".15" height="1"/></clipPath></defs>
      <g transform="translate(20 5)" clip-path="url(#slots)">
        <use href="#panel" x="2" y="10"/><g transform="translate(14 10)"><rect width="18" height="10"/></g>
        <rect x="39" y="10" width="3" height="10" opacity="0"/><rect x="80" width="20" height="10" display="none"/>
      </g>`, 'width="100" height="60"');
    assert.deepEqual(document.warnings, []);
    assert.equal(document.paths.length, 2);
    for (const path of document.paths) {
      const crop = path.paint.clips![0];
      assert.equal(crop.contours.length, 2);
      const first = curveBounds([crop.contours[0]]), second = curveBounds([crop.contours[1]]);
      near(first.x, 22); near(first.y, 15); near(first.w, 12.8); near(first.h, 10);
      near(second.x, 46); near(second.w, 6);
    }
  });

  it('measures nested viewports and reused symbols for group-relative clips', () => {
    const { document } = load(`<defs><symbol id="badge" viewBox="0 0 10 10">
      <rect width="100%" height="100%"/></symbol>
      <clipPath id="band" clipPathUnits="objectBoundingBox"><rect x=".25" width=".5" height="1"/></clipPath></defs>
      <g transform="translate(4 2)" clip-path="url(#band)">
        <use href="#badge" x="10" y="5" width="40" height="20"/>
        <svg x="70" y="5" width="20" height="20" viewBox="0 0 10 10"><rect width="100%" height="100%"/></svg>
      </g><use href="#badge" x="10" y="35" width="40" height="20" clip-path="url(#band)"/>`, 'width="120" height="80"');
    assert.deepEqual(document.warnings, []);
    assert.equal(document.paths.length, 3);
    assert.deepEqual(document.paths.map(p => curveBounds(p.paint.clips![0].contours)), [
      { x:41.5, y:7, w:35, h:20 }, { x:41.5, y:7, w:35, h:20 }, { x:25, y:35, w:10, h:20 },
    ]);
  });

  it('includes zero-area instance geometry in the clip box without painting another object', () => {
    const { document } = load(`<defs><symbol id="label" viewBox="10 20 20 10">
      <rect x="5" y="4" width="50%" height="100%"/></symbol>
      <clipPath id="quarter" clipPathUnits="objectBoundingBox"><rect width=".25" height="1"/></clipPath></defs>
      <g clip-path="url(#quarter)"><rect width="40" height="20"/>
        <use href="#label" x="100" width="0" height="10"/></g>`, 'width="120" height="40"');
    assert.deepEqual(document.warnings, []);
    assert.equal(document.paths.length, 1);
    assert.deepEqual(curveBounds(document.paths[0].paint.clips![0].contours), { x:0, y:0, w:28.75, h:20 });
  });

  it('uses the unclipped instance geometry for the owner box and keeps cyclic branches isolated', () => {
    const { document } = load(`<defs>
      <symbol id="sign" viewBox="0 0 10 10"><rect width="20" height="10"/></symbol>
      <use id="twin" href="#sign" x="5" width="20" height="20"/>
      <clipPath id="band" clipPathUnits="objectBoundingBox"><rect width=".5" height="1"/></clipPath>
      <use id="loop" href="#loop"/></defs>
      <g clip-path="url(#band)"><use href="#twin" x="5"/><rect x="20" y="25" width="12" height="4"/></g>
      <g clip-path="url(#band)"><rect width="10" height="10"/><use href="#loop"/></g>
      <rect x="60" width="4" height="4"/>`, 'width="80" height="40"');
    assert.deepEqual(document.warnings, ['svg-effects']);
    assert.equal(document.paths.length, 3);
    const clips = document.paths[0].paint.clips!;
    assert.deepEqual(clips.map(c => curveBounds(c.contours)), [
      { x:10, y:0, w:20, h:29 }, { x:10, y:0, w:20, h:20 },
    ]);
    assert.deepEqual(curveBounds(document.paths[1].paint.clips![0].contours), { x:10, y:0, w:20, h:29 });
    assert.equal(document.paths[2].paint.clips, undefined);
  });

  it('skips an unrepresentable clip without exposing its artwork or disturbing adjacent objects', () => {
    const { document } = load(`<defs><clipPath id="overlap"><rect width="8" height="8"/>
      <path d="M1 1V9H9V1Z"/></clipPath><clipPath id="box" clipPathUnits="objectBoundingBox">
      <rect width=".5" height="1"/></clipPath></defs><g clip-path="url(#overlap)"><rect width="20" height="20"/></g>
      <g clip-path="url(#box)"><rect width="10" height="10"/><text x="30">unknown width</text></g>
      <rect x="35" width="10" height="10"/>`, 'width="100" height="60"');
    assert.deepEqual(document.warnings, ['svg-effects']);
    assert.equal(document.paths.length, 1);
    near(curveBounds(document.paths[0].contours).x, 35);
  });

  it('imports independent curve copies with the use transform and inherited paint', () => {
    const { document, widthMm } = load(`<defs fill="#123456"><g id="aprīlis" transform="translate(1 2)">
      <path fill="currentColor" d="M0 0C2 0 6 0 8 0V8H0Z"/>
      <rect x="10" width="4" height="5" fill="#664422"/></g><use id="copy" href="#apr%C4%ABlis" x="2"/></defs>
      <use xlink:href="#copy" x="10%" y="5" transform="translate(2 3)" color="#008899"/>
      <use href="#aprīlis" xlink:href="#missing" x="50" y="10" width="0" color="#aa2244"/>`,
      'xmlns:xlink="http://www.w3.org/1999/xlink" width="100mm" height="50mm" viewBox="0 0 100 50"');
    const px = 96 / 25.4;
    assert.deepEqual(document.warnings, []);
    assert.equal(document.paths.length, 4);
    near(widthMm, 100);
    const [first, second, third, fourth] = document.paths;
    assert.deepEqual([first.paint.fill, second.paint.fill, third.paint.fill, fourth.paint.fill], ['#008899', '#664422', '#aa2244', '#664422']);
    near(first.contours[0].nodes[0].x, 15 * px);
    near(first.contours[0].nodes[0].y, 10 * px);
    near(first.contours[0].nodes[0].outX, 2 * px);
    near(third.contours[0].nodes[0].x, 51 * px);
    near(third.contours[0].nodes[0].y, 12 * px);
  });

  it('uses nested viewport sizing and percentage lengths and crops oversized symbol artwork', () => {
    const { document } = load(`<defs><symbol id="badge" viewBox="10 20 20 10">
      <rect x="5" y="20" width="25" height="10" fill="#112233"/></symbol>
      <svg id="tile" x="2" y="1" width="18" height="15" viewBox="0 0 12 6" preserveAspectRatio="none">
        <rect fill="url(#paint)" x="50%" width="50%" height="100%"/>
      </svg><linearGradient id="paint" gradientUnits="userSpaceOnUse"><stop stop-color="black"/>
        <stop offset="1" stop-color="white"/></linearGradient></defs>
      <use href="#badge" x="20" y="10" width="40" height="40"/>
      <use href="#tile" x="72" y="40" width="20%" height="15%"/>
      <svg overflow="visible" x="8" y="60" width="20" height="10"><rect x="-3" width="23" height="10"/></svg>
      <use href="#tile" width="0" height="12"/>`, 'width="120" height="80"');
    assert.deepEqual(document.warnings, []);
    assert.equal(document.paths.length, 3);
    const [symbol, tile, overflow] = document.paths;
    assert.deepEqual(curveBounds(symbol.contours), { x:10, y:20, w:50, h:20 });
    assert.deepEqual(curveBounds(symbol.paint.clips![0].contours), { x:20, y:10, w:40, h:40 });
    assert.deepEqual(curveBounds(tile.contours), { x:86, y:41, w:12, h:12 });
    assert.deepEqual(tile.paint.gradient?.end, [12, 0]);
    assert.deepEqual(tile.paint.gradient?.matrix, [2,0,0,2,74,41]);
    assert.equal(tile.paint.clips, undefined);
    assert.deepEqual(curveBounds(overflow.contours), { x:5, y:60, w:23, h:10 });
    assert.equal(overflow.paint.clips, undefined);
  });

  it('keeps a compound clip referenced by use and applies host positioning to its local clip', () => {
    const { document } = load(`<defs><path id="hole" d="M0 0H12V12H0Z M3 3H9V9H3Z"/>
      <rect id="ink" width="30" height="30"/>
      <clipPath id="cut" transform="translate(1 0)"><use href="#hole" x="2%" transform="scale(2)" clip-rule="evenodd"/></clipPath></defs>
      <use href="#ink" x="40" y="12" clip-path="url(#cut)"/>`, 'width="100" height="60"');
    const [path] = document.paths;
    assert.deepEqual(document.warnings, []);
    const [clip] = path.paint.clips!;
    assert.equal(clip.fillRule, 'evenodd');
    assert.equal(clip.contours.length, 2);
    assert.deepEqual(curveBounds(clip.contours), { x:45, y:12, w:24, h:24 });
  });

  it('scales percentage stroke widths and dashes with the nested viewport diagonal', () => {
    const { document } = load(`<svg x="10" y="10" width="30" height="40" viewBox="0 0 60 80">
      <line x1="25%" x2="75%" y1="50%" y2="50%" stroke="#123456" stroke-width="4%"
        stroke-dasharray="8% 2" stroke-dashoffset="2%"/></svg>`, 'width="80" height="60"');
    const [path] = document.paths;
    assert.deepEqual(document.warnings, []);
    assert.deepEqual(curveBounds(path.contours), { x:17.5, y:30, w:15, h:0 });
    near(path.paint.strokeWidth, Math.SQRT2);
    near(path.paint.dash[0], 2 * Math.SQRT2);
    near(path.paint.dash[1], 1);
    near(path.paint.dashOffset, Math.SQRT1_2);
  });

  it('skips unresolved and circular branches without losing other artwork or expanding unreferenced symbols', () => {
    const { document } = load(`<defs><use id="loop" href="#loop"/>
      <g id="nested"><rect width="4" height="8"/><use href="#nested"/></g>
      <g id="duplicate"/><g id="duplicate"/><symbol id="anchor" refX="center"><rect width="4" height="4"/></symbol></defs>
      <symbol id="unused"><rect width="6" height="8"/><script>skip()</script></symbol>
      <use href="#nested" x="10"/><use href="#loop"/><use href="#missing"/><use href="#duplicate"/>
      <use href="#anchor"/><use href="https://example.test/other.svg#nested"/><rect x="40" width="4" height="8"/>
      <g id="self"><use href="#self"/><rect x="54" width="4" height="8"/></g>`, 'width="100" height="60"');
    assert.deepEqual(document.paths.map(path => curveBounds(path.contours).x), [10,40,54]);
    assert.deepEqual(document.warnings, ['svg-reference']);
    assert.doesNotMatch(JSON.stringify(document), /https:|skip\(\)/);
  });

  it('bounds expanded work even when repeated branches produce no visible geometry', () => {
    const groups = ['<g id="g0"><rect display="none" width="1" height="1"/></g>'];
    for (let i = 1; i <= 13; i++) groups.push(`<g id="g${i}"><use href="#g${i-1}"/><use href="#g${i-1}"/></g>`);
    assert.throws(() => load(`<defs>${groups.join('')}</defs><use href="#g13"/>`), /limit/);
  });

  it('uses the local Bézier bounds before the element and gradient transforms', () => {
    const { document } = load(`<defs><linearGradient id="paint" x2="75%" y2="50%" gradientTransform="translate(.1 .2)">
      <stop offset="25%" stop-color="#123456"/><stop offset="80%" stop-color="#abcdef"/>
      </linearGradient></defs><path transform="translate(60 0) rotate(90)" fill="url(#paint)"
      d="M10 20C10 60 30 60 30 20L30 10H10Z"/>`, 'width="100" height="100"');
    const [path] = document.paths;
    const gradient = path.paint.gradient!;
    assert.equal(gradient.type, 'linear');
    assert.deepEqual(gradient.start, [0, 0]);
    assert.deepEqual(gradient.end, [.75, .5]);
    gradient.matrix.forEach((value, i) => near(value, [0, 20, -40, 0, 42, 12][i]));
    assert.deepEqual(gradient.stops, [
      { offset: 0, color: '#123456' }, { offset: .25, color: '#123456' },
      { offset: .8, color: '#abcdef' }, { offset: 1, color: '#abcdef' },
    ]);
    assert.deepEqual(document.warnings, []);
  });

  it('inherits local gradient templates and resolves radial lengths in user space', () => {
    const { document } = load(`<defs color="#0483a4">
      <radialGradient id="base" color="#998877" gradientUnits="userSpaceOnUse" r="50%" fx="20%" fr="5%" cx="25%" cy="40%">
        <stop offset="0" style="stop-color:currentColor;stop-opacity:.5"/>
        <stop offset="1" stop-color="rgba(195, 32, 41, 0.5)"/>
      </radialGradient><radialGradient id="link" href="#base" gradientTransform="translate(3)"/>
      <radialGradient id="paint" xlink:href="#link" color="#058394"/>
      </defs><rect x="11" y="8" width="30" height="20" fill="url( '#paint' )" fill-opacity="40%"
        stroke="#000000" stroke-opacity="80%" color="#ffffff"/>
      <rect x="65" y="8" width="30" height="20" fill="url(#link)"/>`,
      'xmlns:xlink="http://www.w3.org/1999/xlink" width="200" height="100" viewBox="10 5 100 50"');
    const [path] = document.paths;
    const gradient = path.paint.gradient!;
    assert.equal(gradient.type, 'radial');
    assert.deepEqual(gradient.start, [20, 20]);
    assert.deepEqual(gradient.end, [25, 20]);
    assert.deepEqual(gradient.matrix, [2, 0, 0, 2, -14, -10]);
    near(gradient.r0, Math.sqrt(6250) * .05);
    near(gradient.r1, Math.sqrt(6250) * .5);
    assert.deepEqual(gradient.stops, [{ offset: 0, color: '#058394' }, { offset: 1, color: '#c32029' }]);
    assert.equal(document.paths[1].paint.gradient?.stops[0].color, '#0483a4');
    near(path.paint.fillOpacity, .2);
    near(path.paint.strokeOpacity, .8);
    assert.deepEqual(document.warnings, []);
  });

  it('keeps a solid fallback and reports unsupported or unresolved gradient paint', () => {
    const { document } = load(`<defs>
      <linearGradient id="cycle" href="#cycle"/>
      <linearGradient id="external" href="https://example.test/paint.svg#g"/>
      <linearGradient id="fade"><stop stop-color="black"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient>
      <linearGradient id="stripe" spreadMethod="repeat"><stop stop-color="black"/><stop offset="1" stop-color="white"/></linearGradient>
      <linearGradient id="rgb" color-interpolation="linearRGB"><stop stop-color="black"/><stop offset="1" stop-color="white"/></linearGradient>
      <linearGradient id="short" x2="0"><stop stop-color="black"/><stop offset="1" stop-color="white"/></linearGradient>
      </defs><rect width="5" height="5" fill="url(#cycle) #123"/>
      <rect x="10" width="5" height="5" fill="url(#fade) #234"/>
      <rect x="20" width="5" height="5" fill="url(#external) #345"/>
      <rect x="30" width="5" height="5" fill="url(#stripe) #456"/>
      <rect x="40" width="5" height="5" fill="url(#rgb) #567"/>
      <rect x="50" width="5" height="5" fill="url(#short) black" stroke="url(#short) #678"/>`);
    assert.deepEqual(document.paths.map(path => path.paint.fill),
      ['#112233', '#223344', '#334455', '#445566', '#556677', '#ffffff']);
    assert.ok(document.paths.every(path => !path.paint.gradient));
    assert.equal(document.paths[5].paint.stroke, '#667788');
    assert.deepEqual(document.warnings, ['svg-gradient', 'svg-paint']);
    assert.doesNotMatch(JSON.stringify(document), /https:/);
  });

  it('reports unsupported effects and resources and only returns numeric geometry and solid paint', () => {
    const { document } = load(`<style>.painted { fill: url(https://example.test/fill); }</style>
      <script>throw new Error('must remain inert')</script><image href="https://example.test/a.svg"/>
      <foreignObject><rect width="10" height="10"/></foreignObject><text>Outline me</text>
      <rect width="10" height="10" fill="url(#gradient)"/><rect width="10" height="10" mask="url(#mask)"/>
      <path d="M5 5L15 5L5 15" onload="bad()" style="fill:#123456;fill-opacity:50%"/>`);
    assert.equal(document.paths.length, 1);
    assert.equal(document.paths[0].paint.fill, '#123456');
    assert.equal(document.paths[0].contours[0].closed, true);
    near(document.paths[0].paint.fillOpacity, .5);
    assert.deepEqual(document.warnings, ['svg-style', 'svg-elements','svg-image','svg-text','svg-gradient','svg-effects']);
    assert.doesNotMatch(JSON.stringify(document), /https:|onload|throw new Error/);
  });

  it('skips invisible geometry and conservatively omits skewed strokes', () => {
    const { document } = load(`<g display="none"><rect width="20" height="20"/></g>
      <line x2="30" y2="10"/><rect transform="scale(2 1)" fill="#abc" stroke="black" width="10" height="10"/>
      <rect transform="scale(2 1)" fill="none" stroke="black" vector-effect="non-scaling-stroke" x="5" y="10" width="10" height="10"/>`);
    assert.deepEqual(document.warnings, ['svg-stroke']);
    assert.equal(document.paths.length, 2);
    assert.equal(document.paths[0].paint.stroke, 'none');
    assert.equal(document.paths[1].paint.stroke, '#000000');
    near(document.paths[1].paint.strokeWidth, 1);
  });

  it('reports guessed dimensions and rejects invalid XML, unbounded files and document types', () => {
    const { widthMm, document } = load('<rect width="96" height="24"/>', 'viewBox="0 0 96 24"');
    near(widthMm, 25.4);
    assert.deepEqual(document.warnings, ['svg-estimated-size']);
    assert.throws(() => load('<path></rect>'), /svg-format/);
    assert.throws(() => load('<rect width="10" height="10"/>', ''), /svg-size/);
    assert.throws(() => readVectorSvg('<!DOCTYPE svg SYSTEM "https://example.test/a"><svg/>'), /svg-format/);
    assert.throws(() => readVectorSvg(' '.repeat(SVG_IMPORT_LIMIT + 1)), /svg-input-limit/);
  });
});
