import React,{useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {useEditor,useValue,type Editor,type TLShapeId,type TLTextShape} from '@tldraw/tldraw';
import {useWorkbenchText} from './workbench-copy';
import {useDrawingText} from './drawing-copy';
import {NextTextProperties, SelectedTextStyleFields} from './DrawingTextControls';
import {DrawingFontManager} from './DrawingFonts';
import {drawingFontValue} from './drawing-fonts';
import {editDrawingText,scaleCanvasForm} from './workbench-operations';
import {FORM_WIDTHS,canvasFormScalePercent} from './shapes/form-shapes/form-layout';
import {canvasLengthToUnit,readCadSettings,unitLengthToCanvas,type CadSettings} from './cad-settings';
import {captureToolkitControls} from './toolkit-controls';
import {CadDimensionControls} from './CadDimensionControls';
import {dimensionToolAxis,getDimensionEndpoints,type DimensionSource} from './cad-dimension-links';
import {cadConstruction, threePointHintKey} from './cad-construction';
import {SelectionMeasurementDetails} from './SelectionMeasurementDetails';
import {useCadText} from './cad-copy';
import {dimensionPrecision} from './cad-dimension-settings';
import type {CadDimensionShape} from './shapes/CadShapes';
import {applyArrangePlan,arrangementRoots,arrangeGapFromDisplay,MAX_ARRANGE_GAP,prepareArrangePlan,type ArrangeOptions,type ArrangePlan} from './drawing-arrange';
import {drawingObjectName,drawingObjectAlias} from './drawing-operations';
import {CadOperationError,cadRevision} from './cad-plans';
import {enArrange} from './arrange-copy';
import {DrawingIcon} from './drawing-icons';
import {drawingPageBounds} from './drawing-pages';
import {readDrawingGuides,selectedDrawingGuide} from './drawing-guides';

// Keep the last valid physical spacing while switching docker panels. This is
// editor-local UI state, never document metadata or exported drawing content.
const arrangeGapByEditor=new WeakMap<Editor,number>();
const displayArrangeGap=(distance:number,settings:CadSettings|null)=>String(settings?canvasLengthToUnit(distance,settings):distance);

export function TextPanel({onOutlines,onLettering,fontFocusRequest=0}:{onOutlines:()=>void;onLettering:()=>void;fontFocusRequest?:number}){
 const editor=useEditor(),t=useWorkbenchText();
 const readonly=useValue('lettering permission',()=>editor.getInstanceState().isReadonly,[editor]);
 const selection=useValue('editable text',()=>{
  const selected=editor.getSelectedShapes();
  return {selected:selected.length,texts:editor.getCurrentToolId()==='select'&&selected.every(shape=>shape.type==='text')?selected as TLTextShape[]:[]};
 },[editor]);
 const {texts}=selection,shape=texts.length===1?texts[0]:null;
 const disabled=useValue('text permission',()=>!texts.length||editor.getInstanceState().isReadonly||texts.some(shape=>editor.isShapeOrAncestorLocked(shape)),[editor,texts]);
 const lettering=<button type="button" className="drawing-lettering-button" disabled={readonly} onClick={onLettering}>{t('newLettering')}</button>;
 return <>
  {shape?<TextObjectEditor key={shape.id} shape={shape} disabled={disabled} onOutlines={onOutlines}/>:texts.length>1?<>
   <fieldset className="drawing-workbench-fields" disabled={disabled}>
    <SelectedTextStyleFields shapes={texts} disabled={disabled} compact={false} prefix="drawing-text-docker"/>
    <p className="drawing-help">{t('multipleTextHint')}</p>
   </fieldset>
  </>:selection.selected?<p className="drawing-help">{t('textHint')}</p>:<>
   <p className="drawing-help">{t('nextTextHint')}</p>
   <NextTextProperties compact={false} disabled={readonly}/>
   <button type="button" className="drawing-lettering-button" data-testid="drawing-create-text" disabled={readonly} onClick={()=>{editor.complete();editor.setCurrentTool('text');editor.focus();}}>{t('createText')}</button>
  </>}
  <DrawingFontManager focusRequest={fontFocusRequest}/>{lettering}
 </>;
}

function TextObjectEditor({shape,disabled,onOutlines}:{shape:TLTextShape;disabled:boolean;onOutlines:()=>void}){
 const editor=useEditor(),t=useWorkbenchText(),{label}=useDrawingText();
 const [text,setText]=useState(shape.props.text),[failed,setFailed]=useState(false);
 // Typography applies immediately. Refresh only changed content so an unfinished
 // text draft survives font/spacing changes in either the docker or property bar.
 useEffect(()=>{setText(shape.props.text);setFailed(false);},[shape.id,shape.props.text]);
 useEffect(()=>{if(disabled){setText(shape.props.text);setFailed(false);}},[disabled]);
 const apply=()=>{
  if(disabled)return false;
  const current=editor.getShape<TLTextShape>(shape.id);
  if(!current||current.type!=='text')return false;
  const success=editDrawingText(editor,shape.id,{text,font:drawingFontValue(current),textAlign:current.props.textAlign,autoSize:current.props.autoSize});
  setFailed(!success);return success;
 };
 return <fieldset className="drawing-workbench-fields" disabled={disabled}>
  <label><span>{t('content')}</span><textarea rows={4} value={text} maxLength={10000} data-testid="drawing-text-docker-content"
   onChange={e=>{setText(e.target.value);setFailed(false);}} onKeyDown={event=>{
    event.stopPropagation();
    if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();apply();}
    if(event.key==='Escape'){event.preventDefault();setText(shape.props.text);setFailed(false);event.currentTarget.blur();}
   }}/></label>
  <SelectedTextStyleFields shapes={[shape]} disabled={disabled} compact={false} prefix="drawing-text-docker"/>
  <p className="drawing-help">{t('textStyleHint')}</p>
  <div className="drawing-workbench-actions"><button type="button" onClick={()=>setText(text.toLocaleUpperCase())}>{t('upper')}</button><button type="button" onClick={()=>setText(text.toLocaleLowerCase())}>{t('lower')}</button></div>
  <button type="button" data-testid="drawing-text-docker-apply" onClick={apply}>{t('apply')}</button>
  <button type="button" data-testid="drawing-text-docker-outlines" onClick={()=>{if(apply())onOutlines();}}>{t('outlines')}</button>
  {failed&&<p className="drawing-help is-error" role="alert">{label('changedFailed')}</p>}
 </fieldset>;
}

type SpacingMode = Extract<ArrangeOptions, {kind:'distribute'}>['mode'] | 'exact' | 'page-gaps';

export function ArrangePanel({settings,children,onApplied}:{settings:CadSettings|null;children:ReactNode;onApplied?:(plan:ArrangePlan)=>void}){
 const editor=useEditor(),t=useWorkbenchText();
 const controls=useValue('arrange permissions',()=>captureToolkitControls(editor),[editor]);

 const state=useValue('arrange selected roots',()=>{
  const roots=arrangementRoots(editor);
  return {roots,hasPage:!!drawingPageBounds(editor),objects:roots.flatMap(id=>{const shape=editor.getShape(id);if(!shape)return [];const props=shape.props as Record<string,unknown>;return [{id,name:drawingObjectName(shape),kind:drawingObjectAlias(shape).trim()||props.title||props.name||props.text?null:shape.type}];})};
 },[editor]);
 const [reference,setReference]=useState<'selection'|'last'|'page'|TLShapeId>('last');
 const [together,setTogether]=useState(true);
 const [mode,setMode]=useState<SpacingMode>('gaps');
 const [angleText,setAngleText]=useState('45');
 const angle=angleText.trim() ? Number(angleText) : NaN;
 const angleValid=Number.isFinite(angle) && Math.abs(angle)<=36000;
 const angleHintId=useId();
 const guideAngle=useValue('arrange guideline direction',()=>{
  const id=selectedDrawingGuide(editor).get();
  const guide=id && readDrawingGuides(editor).guides.find(item=>item.id===id);
  return guide ? (guide.axis==='angle' ? guide.angle : guide.axis==='x' ? 270 : 0) : null;
 },[editor]);
 const [anchor,setAnchor]=useState<'start'|'end'|TLShapeId>('start');
 const [gapDraft,setGapDraft]=useState<{text:string;canvas:number|undefined}>(()=>{
  const current=readCadSettings(editor);
  const canvas=arrangeGapByEditor.get(editor)??(current?unitLengthToCanvas(10,current):10);
  return {text:displayArrangeGap(canvas,current),canvas:Number.isFinite(canvas)&&canvas>=0&&canvas<=MAX_ARRANGE_GAP?canvas:undefined};
 });
 const [message,setMessage]=useState<{key:keyof typeof enArrange;success:boolean;gap?:number;revision:string}>();
 const revision=useValue('arrange result revision',()=>message?cadRevision(editor):null,[editor,message]);
 const gapErrorId=useId(),gapLimitId=useId(),alignmentHintId=useId(),distributionHintId=useId();
 const rootsKey=state.roots.join('|');
 // Resolve a removed key immediately, before the selection-change effect runs.
 const currentReference=reference==='selection'||reference==='last'||reference==='page'||state.roots.includes(reference)?reference:'last';
 const currentAnchor=anchor==='start'||anchor==='end'||state.roots.includes(anchor)?anchor:'start';
 useEffect(()=>{
  setReference(current=>current==='selection'||current==='last'||current==='page'||state.roots.includes(current)?current:'last');
  setAnchor(current=>current==='start'||current==='end'||state.roots.includes(current)?current:'start');
  setMessage(undefined);
 },[rootsKey]);
 useEffect(()=>{
  if(gapDraft.canvas!==undefined)arrangeGapByEditor.set(editor,gapDraft.canvas);
 },[editor,gapDraft.canvas]);
 useEffect(()=>{
  // Convert from the canonical canvas distance, without rounding on each switch.
  const current=readCadSettings(editor);
  setGapDraft(draft=>draft.canvas===undefined?draft:{...draft,text:displayArrangeGap(draft.canvas,current)});
 },[editor,settings?.unit,settings?.scale]);
 const editGap=(text:string)=>{
  const current=readCadSettings(editor),value=text.trim()?Number(text):NaN;
  const canvas=arrangeGapFromDisplay(value,current);
  if(canvas!==undefined)arrangeGapByEditor.set(editor,canvas);
  setGapDraft({text,canvas});setMessage(undefined);
 };
 const validGap=gapDraft.canvas!==undefined;
 const protectedSelection=controls.readOnly||controls.selectionLocked;
 const canAlign=controls.canEditSelection&&state.roots.length>=(currentReference==='page'?1:2)&&(currentReference!=='page'||state.hasPage);
 const canDistribute=controls.canEditSelection && state.roots.length>=(mode==='exact'||mode==='page-gaps'?2:3)
  && (mode!=='exact'||validGap) && (mode!=='page-gaps'||state.hasPage);
 const distributionHelp:Record<SpacingMode,keyof typeof enArrange>={
  gaps:'arrangeEqualHelp', centers:'arrangeCentersHelp', exact:'arrangeExactHelp',
  start:'arrangeEdgeHelp', end:'arrangeEdgeHelp', 'page-gaps':state.hasPage?'arrangePageGapsHelp':'arrangePage'
 };
 const unit=settings?.unit??'px';
 const maxGap=settings?canvasLengthToUnit(MAX_ARRANGE_GAP,settings):MAX_ARRANGE_GAP;
 const objectKinds:Record<string,keyof typeof enArrange>={'cad-path':'arrangePath','cad-bezier':'arrangeCurve','cad-ellipse':'arrangeEllipse','cad-arc':'arrangeArc','cad-dimension':'arrangeDimension',group:'arrangeGroup',image:'arrangeImage'};
 const objectOptions=state.objects.map((object,index)=><option key={object.id} value={object.id}>{index+1}. {object.kind?t(objectKinds[object.kind]??'arrangeObject'):object.name}</option>);
 const apply=(options:ArrangeOptions)=>{
  setMessage(undefined);
  try{
   const plan=prepareArrangePlan(editor,options);
   if(!applyArrangePlan(editor,plan))throw new CadOperationError('arrangeFailed');
   if(plan.moved)onApplied?.(plan);
   setMessage({key:plan.moved?'arrangeDone':'arrangeUnchanged',success:true,gap:plan.gap,revision:cadRevision(editor)});
   editor.focus();
  }catch(error){
   const code=error instanceof CadOperationError?error.code:'';
   setMessage({key:Object.hasOwn(enArrange,code)?code as keyof typeof enArrange:'arrangeFailed',success:false,revision:cadRevision(editor)});
  }
 };
 const distributeAlong=(axis:'x'|'y'|{angle:number})=>{
  if(mode==='page-gaps'){
   if(typeof axis==='string')apply({kind:'page-gaps',axis});
  }else if(mode==='exact')apply({kind:'space',axis,gap:gapDraft.canvas??NaN,anchor:currentAnchor});
  else apply({kind:'distribute',axis,mode});
 };
 const alignments=[
  {axis:'x',alignment:'start',label:'arrangeLeft',title:'arrangeAlignLeft'},
  {axis:'x',alignment:'center',label:'arrangeHCenter',title:'arrangeAlignHCenter'},
  {axis:'x',alignment:'end',label:'arrangeRight',title:'arrangeAlignRight'},
  {axis:'y',alignment:'start',label:'arrangeTop',title:'arrangeAlignTop'},
  {axis:'y',alignment:'center',label:'arrangeVCenter',title:'arrangeAlignVCenter'},
  {axis:'y',alignment:'end',label:'arrangeBottom',title:'arrangeAlignBottom'}
 ] as const;
 return <div className="drawing-arrangement" data-testid="drawing-arrangement">
  {protectedSelection&&<p className="drawing-help">{t('arrangeProtected')}</p>}
  <fieldset className="drawing-workbench-fields drawing-arrange-section" disabled={protectedSelection} aria-describedby={alignmentHintId}>
   <legend>{t('arrangeAlignment')}</legend>
   <label><span>{t('arrangeReference')}</span><select value={currentReference} onChange={e=>{setReference(e.target.value as typeof reference);setMessage(undefined);}}>
    <option value="last">{t('arrangeLastSelected')}</option>
    <option value="selection">{t('arrangeSelectionBounds')}</option>
    <option value="page">{t('arrangePageBounds')}</option>
    {objectOptions.length>0&&<optgroup label={t('arrangeSelectedObjects')}>{objectOptions}</optgroup>}
   </select></label>
   {currentReference==='page'&&<label className="drawing-cad-check"><input type="checkbox" checked={together}
    onChange={event=>{setTogether(event.target.checked);setMessage(undefined);}}/><span>{t('arrangeKeepTogether')}</span></label>}
   <div className="drawing-align-grid drawing-arrange-align">
    {alignments.map(({axis,alignment,label,title})=><button type="button" key={`${axis}-${alignment}`} title={t(title)} aria-label={t(title)} disabled={!canAlign} onClick={()=>apply({kind:'align',axis,alignment,reference:currentReference,together})}>
     <ArrangeAlignmentIcon axis={axis} alignment={alignment}/><span>{t(label)}</span>
    </button>)}
   </div>
   {currentReference==='page'&&<button type="button" className="drawing-arrange-center" disabled={!canAlign}
    onClick={()=>apply({kind:'center-page',together})}>
    <DrawingIcon name="center-page"/>{t('arrangeCenterPage')}{together&&<kbd>P</kbd>}
   </button>}
   <p id={alignmentHintId} className="drawing-help">{t(currentReference==='page'?(state.hasPage?'arrangePageHelp':'arrangePage'):state.roots.length<2?'arrangeSelectionHelp':currentReference==='selection'?'arrangeBoundsHelp':currentReference==='last'?'arrangeLastHelp':'arrangeKeyHelp')}</p>
   <p className="drawing-help">{t('arrangeShortcutHelp')}</p>
  </fieldset>
  <fieldset className="drawing-workbench-fields drawing-arrange-section" disabled={protectedSelection} aria-describedby={distributionHintId}>
   <legend>{t('arrangeDistribution')}</legend>
   <label><span>{t('arrangeMode')}</span><select value={mode} onChange={e=>{setMode(e.target.value as typeof mode);setMessage(undefined);}}>
    <option value="gaps">{t('arrangeEqualGaps')}</option>
    <option value="start">{t('arrangeLeading')}</option>
    <option value="centers">{t('arrangeEqualCenters')}</option>
    <option value="end">{t('arrangeTrailing')}</option>
    <option value="exact">{t('arrangeExactGap')}</option>
    <option value="page-gaps">{t('arrangePageGaps')}</option>
   </select></label>
   {mode==='exact'&&<>
    <label><span>{t('arrangeGapValue')} ({unit})</span><input type="number" min={0} max={maxGap} step="any" required value={gapDraft.text} aria-invalid={!validGap} aria-describedby={!validGap?`${gapErrorId} ${gapLimitId}`:gapLimitId} onChange={e=>editGap(e.target.value)}/></label>
    <p id={gapLimitId} className="drawing-help">{t('arrangeGapLimit')}: {String(maxGap)} {unit}.</p>
    {!validGap&&<p id={gapErrorId} className="drawing-help" role="alert">{t('arrangeGap')}</p>}
    <label><span>{t('arrangeAnchor')}</span><select value={currentAnchor} onChange={e=>{setAnchor(e.target.value as typeof anchor);setMessage(undefined);}}>
     <option value="start">{t('arrangeStart')}</option><option value="end">{t('arrangeEnd')}</option>
     {objectOptions.length>0&&<optgroup label={t('arrangeSelectedObjects')}>{objectOptions}</optgroup>}
    </select></label>
   </>}
   <div className="drawing-align-grid drawing-distribute-grid">
    {(['x','y'] as const).map(axis=><button type="button" key={axis}
     title={t(axis==='x'?'arrangeDistributeHorizontal':'arrangeDistributeVertical')}
     aria-label={t(axis==='x'?'arrangeDistributeHorizontal':'arrangeDistributeVertical')}
     disabled={!canDistribute} onClick={()=>distributeAlong(axis)}>
     <DistributionIcon axis={axis} mode={mode}/><span>{t(axis==='x'?'arrangeHorizontal':'arrangeVertical')}</span>
    </button>)}
   </div>
   {mode!=='page-gaps'&&<details className="drawing-guide-construction">
    <summary>{t('arrangeAngled')}</summary>
    <label><span>{t('arrangeAngleField')} (°)</span><input type="number" min="-36000" max="36000" step="any" value={angleText}
      aria-invalid={!angleValid} aria-describedby={angleHintId} onChange={event=>{setAngleText(event.target.value);setMessage(undefined);}}/></label>
    <p id={angleHintId} className={angleValid?'drawing-help':'drawing-help is-error'}>{t(angleValid?'arrangeAngleHelp':'arrangeAngle')}</p>
    {guideAngle!==null&&<button type="button" onClick={()=>{setAngleText(String(guideAngle));setMessage(undefined);}}>{t('arrangeUseGuide')} ({Number(guideAngle.toFixed(2))}°)</button>}
    <button type="button" disabled={!canDistribute||!angleValid} data-testid="drawing-arrange-at-angle"
     onClick={()=>distributeAlong({angle})}>{t('arrangeDistributeAtAngle')}</button>
   </details>}
   <p id={distributionHintId} className="drawing-help">{t(distributionHelp[mode])}</p>
  </fieldset>
  {message&&message.revision===revision&&<p className="drawing-help" role={message.success?'status':'alert'}>{t(message.key)}{message.success&&message.gap!==undefined&&<> {t('arrangeResultGap')}: {(settings?canvasLengthToUnit(message.gap,settings):message.gap).toFixed(settings?.precision??2)} {unit}.</>}</p>}
  <div className="drawing-arrange">{children}</div>
 </div>;
}
function DistributionIcon({axis,mode}:{axis:'x'|'y';mode:SpacingMode}){
 const fraction=mode==='start' ? 0 : mode==='centers' ? .5 : mode==='end' ? 1 : null;
 return <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true" focusable="false" stroke="currentColor" fill="none" strokeWidth="1.5">
  <g transform={axis==='y'?'rotate(90 16 16)':undefined}>
   {mode==='page-gaps'&&<path d="M1 4v24M31 4v24"/>}
   {[4,7,3].map((w,i)=>{
    const guide=6+i*10;
    const x=fraction===null?[5,13,24][i]:guide-w*fraction;
    return <g key={i}>
     <rect x={x} y={i===1?6:10} width={w} height={i===1?20:12} fill="currentColor" fillOpacity=".15"/>
     {fraction!==null&&<path d={`M${guide} 2v28`} strokeDasharray="3 2"/>}
    </g>;
   })}
  </g>
 </svg>;
}
function ArrangeAlignmentIcon({axis,alignment}:{axis:'x'|'y';alignment:'start'|'center'|'end'}){
 const guide=alignment==='start'?3:alignment==='center'?12:21;
 const smallX=alignment==='start'?5:alignment==='center'?8:11;
 return <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.5">
  <g transform={axis==='y'?'rotate(90 12 12)':undefined}><path d={`M${guide} 2v20`}/><rect x="5" y="5" width="14" height="4"/><rect x={smallX} y="15" width="8" height="4"/></g>
 </svg>;
}
export function MeasurePanel({settings,onTool,onDocument,active=true}:{active?:boolean;settings:CadSettings|null;onTool:(tool:string)=>void;onDocument:()=>void}){
 const editor=useEditor(),t=useWorkbenchText(),{label}=useCadText();
 const construction=useValue('measure construction',()=>cadConstruction(editor).get(),[editor]);
 const activeTool=useValue('measure tool',()=>editor.getCurrentToolId(),[editor]);
 const hint=construction?construction.kind==='angle'?label(construction.points.length===0?'dimensionPickVertex':construction.points.length===1?'dimensionPickFirstRay':'dimensionPickSecondRay'):t(threePointHintKey(construction)):dimensionToolAxis(activeTool)?label('dimensionAxisHint'):t(activeTool==='cad-dimension'?'measureHint':'measureSelection');
 const state=useValue('measure selection',()=>{const shape=editor.getOnlySelectedShape();return {shape,readonly:editor.getInstanceState().isReadonly};},[editor]);
 const dimension=state.shape?.type==='cad-dimension'?state.shape as CadDimensionShape:null;
 const precision=dimension?dimensionPrecision(dimension,settings):settings?.precision??2;
 const length=(n:number)=>`${(settings?canvasLengthToUnit(n,settings):n).toFixed(precision)} ${settings?.unit??'px'}`;
 const points=useValue('measured dimension endpoints',()=>dimension?getDimensionEndpoints(editor,dimension as DimensionSource):null,[editor,dimension]);
 return <><p className="drawing-help">{hint}</p>
  {active&&!dimension&&<SelectionMeasurementDetails settings={settings}/>}
  <dl className="drawing-cad-values">
  {points&&points.status!=='broken'&&dimension&&<>
    {points.angleSweep ? <><dt>{t('angle')}</dt><dd>{(Math.abs(points.angleSweep)*180/Math.PI).toFixed(precision)}°</dd></>
      : <><dt>{t(points.radialKind ?? 'distance')}</dt><dd>{length(Math.hypot(points.end.x-points.start.x,points.end.y-points.start.y))}</dd></>}
    {!points.angleSweep&&!points.radialKind&&<><dt>{label('measurementBearing')}</dt><dd>{((-Math.atan2(points.end.y-points.start.y,points.end.x-points.start.x)*180/Math.PI-editor.getShapePageTransform(dimension).rotation()*180/Math.PI+720)%360).toFixed(precision)}°</dd></>}
  </>}
 </dl><CadDimensionControls settings={settings}/><p className="drawing-help">{t('lengthHint')}</p>{state.shape?.type==='cad-arc'&&<p className="drawing-help">{t('arcHandles')}</p>}<div className="drawing-workbench-fields"><button type="button" onClick={onDocument}>{t('document')}</button><button type="button" disabled={state.readonly} onClick={()=>onTool('cad-dimension')}>{t('drawDimension')}</button><button type="button" disabled={state.readonly} onClick={()=>onTool('cad-dimension-angular')}>{label('drawAngularDimension')}</button><button type="button" disabled={state.readonly} onClick={()=>onTool('cad-circle')}>{t('drawCircle')}</button><button type="button" disabled={state.readonly} onClick={()=>onTool('cad-arc-three')}>{t('arcThree')}</button><button type="button" disabled={state.readonly} onClick={()=>onTool('cad-circle-three')}>{t('circleThree')}</button></div></>;
}
export function FormScaleControl(){
 const editor=useEditor(),t=useWorkbenchText();
 const shape=useValue('form scale',()=>{const s=editor.getOnlySelectedShape();return s&&FORM_WIDTHS[s.type]?s:null;},[editor]);
 const settings=useValue('form scale document units',()=>readCadSettings(editor),[editor]);
 const disabled=useValue('form scale permission',()=>!shape||editor.getInstanceState().isReadonly||editor.isShapeOrAncestorLocked(shape),[editor,shape]);
 const value=shape?canvasFormScalePercent(shape.type,(shape.props as {w:number}).w,settings)??100:100;
 const [draft,setDraft]=useState(String(value)),dirty=useRef(false),skipBlur=useRef(false);
 useEffect(()=>{dirty.current=false;setDraft(String(Number(value.toFixed(2))));},[shape?.id,value,settings?.scale]);
 if(!shape)return null;
 return <section className="drawing-form-scale"><label>{t('scaleForm')}<input type="number" min={10} max={400} value={draft} disabled={disabled} onChange={e=>{dirty.current=true;skipBlur.current=false;setDraft(e.target.value);}} onBlur={()=>{
  if(skipBlur.current){skipBlur.current=false;return;}
  if(!dirty.current)return;
  dirty.current=false;
  if(!scaleCanvasForm(editor,shape.id,Number(draft)))setDraft(String(Number(value.toFixed(2))));
 }} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape'){e.preventDefault();skipBlur.current=true;dirty.current=false;setDraft(String(Number(value.toFixed(2))));e.currentTarget.blur();}}}/></label><p className="drawing-help">{t('formHint')}</p></section>;
}
