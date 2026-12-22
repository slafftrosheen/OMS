import React,{useEffect,useRef,useState} from 'react';
import {useEditor,useValue} from '@tldraw/tldraw';
import type {CadBezierShape} from './shapes/CadBezierShape';
import {getSelectedCadNodes,setSelectedCadNodes,setCadNodeEditing} from './cad-node-selection';
import {prepareNodeArrange,applyNodeArrange,type NodeArrangeOptions,type NodeArrangePlan,type NodePivot} from './cad-node-arrange';
import {editingBSpline} from './cad-bspline-edit';
import {cadRevision} from './cad-plans';
import {curveBounds,curvePathData} from './cad-curves';
import {unitLengthToCanvas,canvasLengthToUnit,type CadSettings} from './cad-settings';
import {useNodeArrangeText} from './node-arrange-copy';

const actions=['move','rotate','scale','mirrorX','mirrorY','left','centerX','right','top','centerY','bottom','distributeX','distributeY','projectLine','spaceLine'] as const;
type Action=typeof actions[number];
const numeric=(s:string)=>s.trim()?Number(s):NaN;
function options(action:Action,x:string,y:string,settings:CadSettings|null,pivot:NodePivot,degrees:string,sx:string,sy:string):NodeArrangeOptions{
  if(action==='rotate')return {kind:'rotate',degrees:numeric(degrees),pivot};
  if(action==='scale')return {kind:'scale',percentX:numeric(sx),percentY:numeric(sy),pivot};
  if(action==='mirrorX'||action==='mirrorY')return {kind:'mirror',axis:action==='mirrorX'?'x':'y',pivot};
  if(action==='move')return {kind:'move',x:settings?unitLengthToCanvas(numeric(x),settings):numeric(x),y:settings?-unitLengthToCanvas(numeric(y),settings):numeric(y)};
  if(action==='projectLine'||action==='spaceLine')return {kind:'line',mode:action==='projectLine'?'project':'space'};
  if(action.startsWith('distribute'))return {kind:'distribute',axis:action==='distributeX'?'x':'y'};
  return {kind:'align',axis:['left','centerX','right'].includes(action)?'x':'y',reference:['left','top'].includes(action)?'min':['right','bottom'].includes(action)?'max':'center'};
}
export function CadNodeArrangePanel({settings,disabled,focusSequence}:{settings:CadSettings|null;disabled:boolean;focusSequence?:number}){
  const editor=useEditor(),t=useNodeArrangeText(),section=useRef<HTMLDetailsElement>(null);
  const state=useValue('CAD node arrangement',()=>({revision:cadRevision(editor),shape:editor.getOnlySelectedShape(),nodes:getSelectedCadNodes(editor),spline:!!editingBSpline(editor)}),[editor]);
  const shape=state.shape?.type==='cad-bezier'?state.shape as CadBezierShape:null;
  const [action,setAction]=useState<Action>('move'),[x,setX]=useState('0'),[y,setY]=useState('0'),[review,setReview]=useState<{plan:NodeArrangePlan;key:string}>(),[message,setMessage]=useState<'done'|'failed'|'lineConflict'|''>('');
  const [pivot,setPivot]=useState<NodePivot>('center'),[degrees,setDegrees]=useState('90');
  const [sx,setSx]=useState('100'),[sy,setSy]=useState('100'),[locked,setLocked]=useState(true);
  const transform=['rotate','scale','mirrorX','mirrorY'].includes(action);
  const line = action === 'projectLine' || action === 'spaceLine';
  const first = state.nodes[0], active = state.nodes.at(-1);
  const previous=useRef(settings);
  useEffect(()=>{
    const old=previous.current;previous.current=settings;
    const convert=(s:string,axis:'x'|'y')=>{
      if(!s.trim()||!Number.isFinite(Number(s)))return s;
      let canvas=old?unitLengthToCanvas(Number(s),old):Number(s);if(axis==='y'&&old)canvas=-canvas;
      if(axis==='y'&&settings)canvas=-canvas;
      return String(settings?canvasLengthToUnit(canvas,settings):canvas);
    };
    setX(s=>convert(s,'x'));setY(s=>convert(s,'y'));
  },[settings?.unit,settings?.scale]);
  useEffect(()=>{if(focusSequence&&section.current){section.current.open=true;section.current.querySelector('summary')?.focus();}},[focusSequence]);
  const selected=state.nodes.map(n=>n.contourIndex+':'+n.nodeIndex),key=JSON.stringify([action,x,y,settings,pivot,degrees,sx,sy,locked]);
  const stale=!!review&&(review.plan.revision!==state.revision||review.key!==key||JSON.stringify(review.plan.selected)!==JSON.stringify(state.nodes));
  const points=shape?shape.props.contours.flatMap((c,ci)=>c.nodes.map((_,ni)=>({contourIndex:ci,nodeIndex:ni}))):[];
  const enough=state.nodes.length>=(action==='move'||transform?1:line||action.startsWith('distribute')?3:2);
  const validScale=(value:string)=>numeric(value)>0&&numeric(value)<=100000;
  const valid=action==='rotate'?Math.abs(numeric(degrees))<=360:
    action==='scale'?validScale(sx)&&validScale(sy):
    action!=='move'||[x,y].every(s=>Number.isFinite(numeric(s)));
  function preview() {
    if (disabled || state.spline || !valid || !enough) return;
    try {
      setReview({plan:prepareNodeArrange(editor,options(action,x,y,settings,pivot,degrees,sx,sy)),key});
      setMessage('');
    } catch (error) {
      setReview(undefined);
      setMessage(error instanceof Error && error.message === 'lineConflict' ? 'lineConflict' : 'failed');
    }
  }
  const bounds=review?curveBounds([...review.plan.source,...review.plan.result]):null,pad=bounds?Math.max(bounds.w,bounds.h,1)*0.05:1;
  return <details ref={section} className="drawing-cad-section" data-testid="drawing-cad-node-arrange" onFocusCapture={()=>setCadNodeEditing(editor,true)}>
    <summary>{t('title')}</summary>
    {state.spline?<p className="drawing-help">{t('splineInspector')}</p>:!shape?<p className="drawing-help">{t('none')}</p>:<>
      <p className="drawing-help">{t('pick')}</p>
      <label className="drawing-cad-field"><span>{t('selection')} ({selected.length})</span><select multiple data-testid="node-arrange-selection" size={8} aria-label={t('selection')} value={selected} onChange={e=>{
        const next=Array.from(e.target.selectedOptions).map(o=>{const [ci,ni]=o.value.split(':').map(Number);return {contourIndex:ci,nodeIndex:ni};});
        // selectedOptions is in list order. Keep the newly picked node last for the active pivot.
        const picked=new Set(next.map(n=>n.contourIndex+':'+n.nodeIndex)),previously=new Set(selected);
        setSelectedCadNodes(editor,[
          ...state.nodes.filter(n=>picked.has(n.contourIndex+':'+n.nodeIndex)),
          ...next.filter(n=>!previously.has(n.contourIndex+':'+n.nodeIndex))
        ]);setMessage('');
      }}>{points.map(n=><option key={n.contourIndex+':'+n.nodeIndex} value={n.contourIndex+':'+n.nodeIndex}>{n.contourIndex+1} : {n.nodeIndex+1}</option>)}</select></label>
      <div className="drawing-cad-actions"><button type="button" onClick={()=>{setSelectedCadNodes(editor,points);setMessage('');}}>{t('all')}</button><button type="button" onClick={()=>{setSelectedCadNodes(editor,[]);setMessage('');}}>{t('clear')}</button></div>
      {!selected.length&&<p className="drawing-help">{t('staleSelection')}</p>}
      <p className="drawing-help">{t('drag')}</p>
      <fieldset className="drawing-cad-fields" disabled={disabled} onKeyDown={event=>{
        if(event.key==='Enter'&&(event.target as HTMLElement).tagName==='INPUT'){event.preventDefault();preview();}
      }}>
        <label className="drawing-cad-field"><span>{t('action')}</span><select data-testid="node-arrange-action" value={action} onChange={e=>{setAction(e.target.value as Action);setMessage('');}}>{actions.map(a=><option key={a} value={a}>{t(a)}</option>)}</select></label>
        {action==='move'&&<>{(['x','y'] as const).map(axis=><label key={axis} className="drawing-cad-field"><span>{t(axis)} ({settings?.unit??'px'})</span><input type="number" step="any" value={axis==='x'?x:y} aria-invalid={!((axis==='x'?x:y).trim())||!Number.isFinite(numeric(axis==='x'?x:y))} onChange={e=>{(axis==='x'?setX:setY)(e.target.value);setMessage('');}}/></label>)}</>}
        {transform&&<>
          <label className="drawing-cad-field"><span>{t('pivot')}</span>
            <select data-testid="node-transform-pivot" value={pivot} onChange={e=>{setPivot(e.target.value as NodePivot);setMessage('');}}>
              <option value="center">{t('pivotCenter')}</option>
              <option value="active">{t('pivotActive')}{active?` · ${active.contourIndex+1}:${active.nodeIndex+1}`:''}</option>
            </select>
          </label>
          {action==='rotate'&&<label className="drawing-cad-field"><span>{t('angle')} (°)</span>
            <input data-testid="node-transform-angle" type="number" step="any" min={-360} max={360} aria-invalid={!valid}
              value={degrees} onChange={e=>{setDegrees(e.target.value);setMessage('');}}/>
          </label>}
          {action==='scale'&&<>
            <label className="drawing-cad-check"><input data-testid="node-transform-lock" type="checkbox" checked={locked}
              onChange={e=>{setLocked(e.target.checked);if(e.target.checked)setSy(sx);setMessage('');}}/>{t('proportional')}</label>
            {(['x','y'] as const).map(axis=><label key={axis} className="drawing-cad-field"><span>{t(axis==='x'?'scaleX':'scaleY')} (%)</span>
              <input data-testid={`node-transform-scale-${axis}`} type="number" step="any" max={100000}
                value={axis==='x'?sx:sy} aria-invalid={!validScale(axis==='x'?sx:sy)}
                onChange={e=>{
                  if(locked||axis==='x')setSx(e.target.value);
                  if(locked||axis==='y')setSy(e.target.value);
                  setMessage('');
                }}/>
            </label>)}
          </>}
        </>}
        {line ? <>
          <p className="drawing-help">{t(action==='projectLine'?'projectHelp':'spaceHelp')}</p>
          {enough&&first&&active&&<p className="drawing-help" data-testid="node-arrange-endpoints">
            {t('fixedNodes')} · {first.contourIndex+1}:{first.nodeIndex+1} → {active.contourIndex+1}:{active.nodeIndex+1}
          </p>}
        </> : <>
          <p className="drawing-help">{t(transform?'transformHelp':'axes')}</p>
          {!enough&&<p className="drawing-help">{t('count')}</p>}
        </>}
        <button type="button" data-testid="node-arrange-preview" disabled={!enough||!valid} onClick={preview}>{t('review')}</button>
      </fieldset>
      {disabled&&<p className="drawing-help">{t('protected')}</p>}
      {review&&bounds&&<div className="drawing-cad-report">
        <svg className="drawing-cad-preview" role="img" aria-label={t('preview')} viewBox={[bounds.x-pad,bounds.y-pad,Math.max(bounds.w,0.001)+2*pad,Math.max(bounds.h,0.001)+2*pad].join(' ')}>
          <path d={curvePathData(review.plan.source)} fill="none" stroke="currentColor" opacity={0.35} strokeDasharray="4 3" vectorEffect="non-scaling-stroke"/>
          <path d={curvePathData(review.plan.result)} fill="none" stroke="var(--brand)" vectorEffect="non-scaling-stroke"/>
          {review.plan.line&&<g data-testid="node-arrange-line" stroke="currentColor">
            <line x1={review.plan.line.start.x} y1={review.plan.line.start.y}
              x2={review.plan.line.end.x} y2={review.plan.line.end.y}
              strokeDasharray="3 3" vectorEffect="non-scaling-stroke"/>
            {[review.plan.line.start, review.plan.line.end].map((p,i)=>
              <circle key={i} cx={p.x} cy={p.y} r={pad*.5} fill="none" vectorEffect="non-scaling-stroke"/>)}
            {review.plan.selected.length<=256&&review.plan.selected.slice(1,-1).map(n=>{
              const p=review.plan.result[n.contourIndex].nodes[n.nodeIndex];
              return <circle key={n.contourIndex+':'+n.nodeIndex} cx={p.x} cy={p.y} r={pad*.3}
                stroke="none" fill="var(--brand)"/>;
            })}
          </g>}
          {review.plan.pivot&&<g transform={`translate(${review.plan.pivot.x} ${review.plan.pivot.y})`} stroke="currentColor"
            fill="none" data-testid="node-transform-origin">
            <circle r={pad*0.45} vectorEffect="non-scaling-stroke"/>
            <path d={`M${-pad*0.8} 0H${pad*0.8} M0 ${-pad*0.8}V${pad*0.8}`} vectorEffect="non-scaling-stroke"/>
          </g>}
        </svg>
        <p className="drawing-help">{t('before')} · {t('after')} · {t('changed')}: {review.plan.moved}</p>
        {stale&&<p className="drawing-help" role="status">{t('stale')}</p>}
        {!review.plan.moved&&<p className="drawing-help">{t('unchanged')}</p>}
        <button type="button" data-testid="node-arrange-apply" disabled={disabled||stale||!review.plan.moved} onClick={()=>{const success=applyNodeArrange(editor,review.plan);setMessage(success?'done':'failed');if(success)setReview(undefined);}}>{t('apply')}</button>
      </div>}
      {message&&<p className="drawing-help" role={message==='done'?'status':'alert'}>{t(message)}</p>}
    </>}
  </details>;
}
