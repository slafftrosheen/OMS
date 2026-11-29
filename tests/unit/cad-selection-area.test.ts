import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { nodeAt } from '../../src/lib/components/canvas/cad-curves';
import { measureCadSelectionArea } from '../../src/lib/components/canvas/cad-selection-area';
import { DEFAULT_CAD_SETTINGS } from '../../src/lib/components/canvas/cad-settings';
import { fixture } from '../helpers/cad-editor';

const ring = (xy: number[][]) => ({ closed: true, nodes: xy.map(([x,y]) => nodeAt({ x, y })) });
const box = (x: number, y: number, size: number) => ring([[x,y],[x+size,y],[x+size,y+size],[x,y+size]]);

describe('selected enclosed artwork area', () => {
  it('uses each compound fill rule, including nested islands, winding and coincident contours', () => {
    const { editor } = fixture();
    const outer = box(0,0,10), hole = box(1,1,8), island = box(2,2,2);
    editor.createShape({ id: 'shape:letter', type: 'cad-bezier', props: { contours: [outer,hole,island], fillRule:'evenodd' } });
    editor.setSelectedShapes(['shape:letter']);
    const area = () => measureCadSelectionArea(editor, null);
    assert.deepEqual(area(), { area: 40, measured: 1, omitted: 0, approximate: false });
    editor.updateShape({ id: 'shape:letter', props:{ fillRule:'nonzero' } });
    assert.equal(area().area, 100);
    editor.updateShape({ id: 'shape:letter', props:{ contours: [outer,{ ...hole, nodes: [...hole.nodes].reverse() },island] } });
    assert.equal(area().area, 40);
    editor.updateShape({ id: 'shape:letter', props:{ contours: [outer,outer], fillRule:'evenodd' } });
    assert.deepEqual(area(), { area: 0, measured: 1, omitted: 0, approximate: false });
  });

  it('deduplicates selected descendants and sums overlapping independent objects; open contours have no area', () => {
    const { editor } = fixture();
    editor.createShape({id:'shape:group',type:'group',rotation:.6,x:990000,y:-100000});
    editor.createShape({id:'shape:a',type:'cad-bezier',parentId:'shape:group',props:{contours:[box(0,0,5),{...box(0,0,10),closed:false}]}});
    editor.createShape({id:'shape:b',type:'cad-path',parentId:'shape:group',props:{points:[{x:0,y:0},{x:3,y:0},{x:0,y:4}],closed:true}});
    editor.createShape({id:'shape:c',type:'cad-arc',props:{radius:8,startAngle:20,endAngle:70}});
    editor.createShape({id:'shape:d',type:'text'});
    editor.setSelectedShapes(['shape:group','shape:b','shape:c','shape:d']);
    assert.deepEqual(measureCadSelectionArea(editor, DEFAULT_CAD_SETTINGS),{area:31,measured:2,omitted:1,approximate:false});
    editor.setSelectedShapes(['shape:c']);
    assert.deepEqual(measureCadSelectionArea(editor,null),{area:0,measured:0,omitted:0,approximate:false});
  });

  it('measures self-intersections by their enclosed regions and curved caps at the physical flattening tolerance', () => {
    const { editor } = fixture();
    editor.createShape({id:'shape:cross',type:'cad-bezier',props:{contours:[ring([[0,0],[8,8],[0,8],[8,0]])]}});
    editor.setSelectedShapes(['shape:cross']);
    assert.equal(measureCadSelectionArea(editor,null).area,32);
    // A cubic arch over a straight chord with control heights 10 and flat width 10 encloses 60.
    const cap = ring([[0,0],[10,0]]);
    cap.nodes[0].outY=10; cap.nodes[1].inY=10;
    editor.updateShape({id:'shape:cross',props:{contours:[cap]}});
    const m=measureCadSelectionArea(editor,{...DEFAULT_CAD_SETTINGS,scale:5});
    assert.equal(m.approximate,true);assert.ok(Math.abs(m.area-60)<.1, String(m.area));
  });

  it('uses analytic ellipse area and rejects clipped, raster, and invalid arc inputs', () => {
    const { editor } = fixture();
    editor.createShape({id:'shape:oval',type:'cad-ellipse',props:{w:40,h:10}});
    editor.setSelectedShapes(['shape:oval']);
    assert.equal(measureCadSelectionArea(editor,null).area,100*Math.PI);
    editor.updateShape({id:'shape:oval',props:{w:20}});
    assert.equal(measureCadSelectionArea(editor,null).area,50*Math.PI);
    editor.updateShape({id:'shape:oval',mask:[{x:0,y:0},{x:5,y:0},{x:5,y:5},{x:0,y:5}]});
    assert.equal(measureCadSelectionArea(editor,null).omitted,1);
    editor.createShape({id:'shape:badarc',type:'cad-arc',props:{radius:8,startAngle:0,endAngle:360}});
    editor.createShape({id:'shape:raster',type:'image'});
    editor.setSelectedShapes(['shape:badarc','shape:raster']);
    assert.equal(measureCadSelectionArea(editor,null).omitted,2);
  });

  it('uses native ellipse geometry limits after applying text growth and retains subpixel CAD dimensions', () => {
    const { editor } = fixture();
    editor.createShape({ id: 'shape:native', type: 'geo', props: { geo: 'ellipse', w: .2, h: .4, growY: .9 } });
    editor.setSelectedShapes(['shape:native']);
    assert.equal(measureCadSelectionArea(editor, null).area, Math.PI * 1.3 / 4);
    editor.createShape({ id: 'shape:cad', type: 'cad-ellipse', props: { w: .2, h: .4 } });
    editor.setSelectedShapes(['shape:cad']);
    assert.equal(measureCadSelectionArea(editor, null).area, Math.PI * .2 * .4 / 4);
  });

  it('skips over-budget crossing geometry without suppressing unrelated analytic areas', () => {
    const { editor } = fixture();
    const crossed = Array.from({length: 700}, (_,n) => [n%2?100:-100, (n*167)%700]);
    editor.createShape({id:'shape:dense',type:'cad-bezier',props:{contours:[ring(crossed)]}});
    editor.createShape({id:'shape:circle',type:'cad-ellipse',props:{w:2,h:2}});
    editor.setSelectedShapes(['shape:dense','shape:circle']);
    assert.deepEqual(measureCadSelectionArea(editor,null),{area:Math.PI,measured:1,omitted:1,approximate:false});
  });
});
