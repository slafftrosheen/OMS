import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { fixture } from '../helpers/cad-editor';
import { openDrawingBSpline, readBSpline, recoverBSpline, splineMetadata } from '../../src/lib/components/canvas/cad-bspline-controls';
import { changeBSplineCount, editingBSpline, enterBSplineControls, placeBSplineControls, selectBSplineControls } from '../../src/lib/components/canvas/cad-bspline-edit';
import { prepareMirrorCopy } from '../../src/lib/components/canvas/cad-mirror-copy';
import { DEFAULT_CAD_SETTINGS } from '../../src/lib/components/canvas/cad-settings';
import { CadBezierShapeUtil } from '../../src/lib/components/canvas/shapes/CadBezierShape';

const points = [{x:1,y:10},{x:20,y:-50},{x:35,y:54},{x:65,y:90},{x:77,y:95},{x:89,y:-11},{x:110,y:50}];
const near = (a: number, b: number) => assert.ok(Math.abs(a-b) < 1e-8, `${a} vs ${b}`);
function setup(legacy = false) {
  const f = fixture();
  f.editor.isIn = (key: string) => key === 'select.idle';
  f.editor.createShape({ id:'shape:parent', type:'group', x:90, y:-30, rotation:.6 });
  f.editor.createShape({ id:'shape:bspline', type:'cad-bezier', parentId:'shape:parent', x:12,y:78,rotation:-.23,
    props:{contours:[openDrawingBSpline(points)!],color:'blue',fillRule:'nonzero'},meta:{name:'sample',...(legacy ? {} : {omsBSpline:splineMetadata(points)})} });
  f.editor.setSelectedShapes(['shape:bspline']);
  return f;
}
describe('persistent B-spline controls', () => {
  it('inverts the clamped uniform basis for compatible unmarked curves without changing their spans', () => {
    for (let n = 2; n <= points.length; n++) {
      const contour = openDrawingBSpline(points.slice(0,n))!;
      const recovered = recoverBSpline([contour])!;
      assert.equal(recovered.length,n);
      for (let i=0;i<n;i++) { near(recovered[i].x,points[i].x); near(recovered[i].y,points[i].y); }
    }
    const curve = openDrawingBSpline(points)!; curve.nodes[2].outX += .0001;
    assert.equal(recoverBSpline([curve]),null);
    const f = setup(true), original = structuredClone(f.only().props);
    assert.equal(enterBSplineControls(f.editor),true);
    assert.deepEqual(f.only().props,original); assert.equal(readBSpline(f.only())!.length,points.length);
  });
  it('edits in document space under a rotated parent, keeps group placement and supports multi-control nudge and undo', () => {
    const f = setup(), editor = f.editor;
    assert.ok(enterBSplineControls(editor)); assert.ok(selectBSplineControls(editor,[1,6]));
    const before = structuredClone(f.only()), transform = editor.getShapePageTransform(before);
    assert.ok(placeBSplineControls(editor,{x:3,y:-54},true));
    const after = readBSpline(f.only())!;
    for (let i=0;i<points.length;i++) {
      const p=transform.applyToPoint(points[i]), q=transform.applyToPoint(after[i]), selected=i===1||i===6;
      near(q.x-p.x,selected?3:0); near(q.y-p.y,selected?-54:0);
    }
    assert.equal(f.only().parentId,before.parentId); assert.equal(f.only().meta.name,'sample');
    editor.bailToMark(f.marks[0].id); assert.deepEqual(readBSpline(f.only()),points);
    assert.ok(selectBSplineControls(editor,[1]));
    const beforeResize = f.only(), util = new CadBezierShapeUtil(editor);
    const resized = util.onResize!(beforeResize,{ scaleX:-.7,scaleY:3 } as any)!;
    editor.updateShape({ id:beforeResize.id,type:beforeResize.type,...resized });
    const scaled = readBSpline(f.only())!; near(scaled[1].x,-14); near(scaled[1].y,-150);
    assert.ok(changeBSplineCount(editor,'insert')); assert.equal(readBSpline(f.only())!.length,8);
    assert.equal(editingBSpline(editor)?.active,2);
    assert.ok(changeBSplineCount(editor,'remove')); assert.equal(readBSpline(f.only())!.length,7);
    editor.updateShape({id:beforeResize.id,type:beforeResize.type,isLocked:true});
    assert.equal(placeBSplineControls(editor,{x:0,y:0}),false); assert.equal(changeBSplineCount(editor,'insert'),false);
  });
  it('preserves the original polygon on a mirror copy about an angled line', () => {
    const f = setup();
    f.editor.updatePage({meta:{omsCad:DEFAULT_CAD_SETTINGS}});
    const start={x:-30,y:60},end={x:280,y:154};
    const plan = prepareMirrorCopy(f.editor, { start, end });
    const copy = plan.drawing.shapes![0], source = f.only();
    const controls = readBSpline({...source,...copy} as any)!;
    assert.equal(controls.length, points.length);
    const toSource = f.editor.getShapePageTransform(source);
    const toCopy = f.editor.getShapePageTransform({...source,...copy});
    const dx=end.x-start.x,dy=end.y-start.y;
    points.forEach((p,i) => {
      const a=toSource.applyToPoint(p), b=toCopy.applyToPoint(controls[i]);
      const t=((a.x-start.x)*dx+(a.y-start.y)*dy)/(dx*dx+dy*dy);
      near((a.x+b.x)/2,start.x+t*dx); near((a.y+b.y)/2,start.y+t*dy);
    });
  });
  it('invalidates stale or corrupted parameters and removes them on independent native node edits', () => {
    const f = setup(), original = f.only(), util = new CadBezierShapeUtil(f.editor);
    const modified = structuredClone(original); modified.props.contours[0].nodes[1].x += 10;
    assert.equal(readBSpline(modified),null);
    assert.equal(util.onBeforeUpdate!(original,modified)!.meta.omsBSpline,undefined);
    assert.equal(util.onBeforeCreate!(modified)!.meta.omsBSpline,undefined);
    assert.equal(readBSpline({...original,meta:{omsBSpline:{version:1,controls:[[0,0],[Infinity,12]]}}}),null);
    assert.equal(readBSpline({...original,meta:{omsBSpline:{version:9,controls:[]}}}),null);
  });
});
