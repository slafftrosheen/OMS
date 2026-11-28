import React, {createContext, useContext, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode} from 'react';
import {HTMLContainer, useEditor, useValue, type Editor, type TLFrameShape} from '@tldraw/tldraw';
import {locale} from 'svelte-i18n';
import {get} from 'svelte/store';
import {mount, unmount} from 'svelte';
import FilePreviewDialog from '$lib/files/FilePreviewDialog.svelte';
import {filePreviewKind} from '$lib/files/file-preview';
import {CanvasCardPreviewContext, canvasCardPreviewFile, type CanvasCardFile, type CanvasPreviewFile} from './canvas-document-file';
import {ORDER_FILE_ACCEPT} from '$lib/order/file-limits';
import {base} from '$app/paths';
import {fetchAllOrderFiles, watchOrderFilesChanged} from '$lib/order/order-files-client';
import {filePocket, frameFilePocket, PRODUCTION_FILE_POCKETS, type ProductionFilePocket, type CanvasOrderAttachment} from '$lib/order/file-pockets';
import {filePreviewCopy} from '$lib/order/file-preview-copy';
import {readCanvasDxfRelease, type CanvasDxfRelease} from '$lib/order/canvas-dxf-release';
import {uploadOrderCanvasFiles} from './asset-uploader';
import {getOrderBridge} from './state-bridge';
import {arrangeProductionPocket} from './production-layout';
import {documentFilePocket} from './order-file-documents';
import {readOrderCanvasScale} from '$lib/order/canvas-layout-scale';

type PocketFile = {id:string; originalName:string; mimeType?:string; file_type?:string; url?:string; file?:File; canvasDxfRelease?:CanvasDxfRelease};
const Context = createContext<{enabled:boolean;local:boolean;files:PocketFile[];loading:boolean;failed:boolean;refresh:()=>void;preview:(id:string)=>void}>({enabled:false,local:false,files:[],loading:false,failed:false,refresh:()=>{},preview:()=>{}});
const downloadUrl = (file:PocketFile, local:boolean) => local ? file.url : `${base}/api/files/${encodeURIComponent(file.id)}/download`;

function PocketPreview({ preview, close }: { preview: CanvasPreviewFile; close: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const { src, name, mime, file, downloadUrl } = preview;
  useEffect(() => {
    if (!host.current) return;
    const dialog = mount(FilePreviewDialog, { target: host.current, props: { src, name, mime, file, downloadUrl, onClose: close } });
    return () => { void unmount(dialog); };
  }, [src, name, mime, file, downloadUrl, close]);
  return <div ref={host}/>;
}

const noAttachments: CanvasOrderAttachment[] = [];
export function OrderFilePocketsProvider({orderId,local,attachments=noAttachments,children}:{orderId?:string;local:boolean;attachments?:CanvasOrderAttachment[];children:ReactNode}) {
  const [files,setFiles]=useState<PocketFile[]>([]),[loading,setLoading]=useState(false),[failed,setFailed]=useState(false),[retry,setRetry]=useState(0);
  const [requested, setRequested] = useState<string | CanvasCardFile | null>(null);
  const close = useCallback(() => setRequested(null), []);
  const liveDrafts = local ? attachments : noAttachments;
  const cardContext = useMemo(() => ({
    open: setRequested,
    drafts: new Map(liveDrafts.map(file => [file.id, file] as const))
  }), [liveDrafts]);
  const available = local ? attachments : files;
  const id = typeof requested === 'string' ? requested : requested?.fileId;
  const selected = id ? available.find(file => file.id === id) : undefined;
  const card = typeof requested === 'string' ? selected && {
    title: selected.originalName, mime: selected.mimeType, url: downloadUrl(selected, local)
  } : requested;
  const preview = card ? canvasCardPreviewFile(card, base, local ? selected : undefined) : null;
  useEffect(() => {
    if (typeof requested === 'string' && !loading && !selected) close();
  }, [requested, loading, selected, close]);
  useEffect(()=>{
    if(!orderId || local){setFiles([]);setLoading(false);setFailed(false);return;}
    const controller=new AbortController();let active=true;
    setLoading(true);setFailed(false);
    void fetchAllOrderFiles<PocketFile>(orderId,(input,init)=>fetch(base+String(input),{...init,signal:controller.signal})).then(result=>{
      if(active)setFiles(result);
    }).catch(()=>{if(active){setFailed(true);setFiles([]);}}).finally(()=>{if(active)setLoading(false);});
    const unwatch=watchOrderFilesChanged(id=>{if(id===orderId)setRetry(value=>value+1);});
    return ()=>{active=false;controller.abort();unwatch();};
  },[orderId,local,retry]);
  return <Context.Provider value={{enabled:!!orderId,local,files:available,loading,failed,refresh:()=>setRetry(value=>value+1),preview:setRequested}}>
    <CanvasCardPreviewContext.Provider value={cardContext}>{children}</CanvasCardPreviewContext.Provider>
    {preview && <PocketPreview preview={preview} close={close}/>}
  </Context.Provider>;
}
const subscribe=(notify:()=>void)=>locale.subscribe(()=>notify());
const snapshot=()=>get(locale);
function PocketList({editor,shape,pocket}:{editor:Editor;shape?:TLFrameShape;pocket:ProductionFilePocket}) {
  const context=useContext(Context),copy=filePreviewCopy(useSyncExternalStore(subscribe,snapshot,snapshot));
  const layoutScale=readOrderCanvasScale(shape);
  const input=useRef<HTMLInputElement>(null),list=useRef<HTMLElement>(null);
  const state=useValue('production pocket documents',()=>({
    readonly:!shape || editor.getInstanceState().isReadonly || editor.isShapeOrAncestorLocked(shape),
    documents:editor.getCurrentPageShapesSorted().filter(s=>s.type==='document' && (s.props as any).fileId)
  }),[editor,shape]);
  const assignment=new Map<string,string>();
  for(const doc of state.documents){
    const key=documentFilePocket(editor,doc);
    if(key)assignment.set((doc.props as any).fileId,String(key));
  }
  const files=context.files.filter(file=>(assignment.get(file.id) ?? filePocket(file.file_type))===pocket);
  const layoutKey=JSON.stringify(state.documents.map(s=>[s.id,s.parentId,s.x,s.y,s.rotation,s.isLocked,(s.props as any).w,(s.props as any).h,s.meta.omsAutoArrange]));
  useEffect(()=>{
    if(!shape||!list.current||state.readonly)return;
    const resize=()=>{
      const current=editor.getShape(shape.id);if(!current||editor.getInstanceState().isReadonly||editor.isShapeOrAncestorLocked(current))return;
      const height=(Math.ceil(list.current?.offsetHeight??152)+12)*layoutScale;
      arrangeProductionPocket(editor,shape.id,height,{history:'ignore'});
    };
    const observer=new ResizeObserver(resize);observer.observe(list.current);resize();return ()=>observer.disconnect();
  },[editor,shape?.id,shape?.props.w,layoutScale,state.readonly,files.length,layoutKey]);
  if(!context.enabled)return null;
  const stop=(event:React.SyntheticEvent)=>event.stopPropagation();
  return <HTMLContainer style={{...(shape?{left:12*layoutScale,top:12*layoutScale,width:Math.max(120,shape.props.w/layoutScale-24),transform:`scale(${layoutScale})`,transformOrigin:'top left'}:{position:'relative',width:'100%',marginBottom:8}),height:'auto',pointerEvents:'all',background:'var(--bg-1)',color:'var(--ink-primary,var(--text))',border:'1px solid var(--border)',borderRadius:6,overflow:'visible'}}>
    <section ref={list} data-testid={`production-pocket-${pocket}`} aria-label={`${copy.pocket}: ${copy[pocket]}`}
      data-drawing-native-wheel onPointerDown={stop} onKeyDown={stop} onWheel={stop} onDoubleClick={stop} style={{padding:10,fontSize:13}}>
      <div style={{display:'flex',justifyContent:'space-between',gap:8,alignItems:'center'}}>
        <strong>{copy[pocket]} · {files.length}</strong>
        <button type="button" disabled={state.readonly} onClick={()=>input.current?.click()}>{copy.add}</button>
        <input ref={input} hidden type="file" accept={ORDER_FILE_ACCEPT} multiple onChange={event=>{
          const selected=Array.from(event.target.files??[]);event.target.value='';
          const id=getOrderBridge(editor)?.orderId;
          if(shape && !state.readonly && typeof id==='string'){
            const point=editor.getShapePageTransform(shape).applyToPoint({x:24*layoutScale,y:180*layoutScale});
            void uploadOrderCanvasFiles(editor,selected,id,point,undefined,pocket);
          }
        }}/>
      </div>
      {context.loading?<p role="status">…</p>:context.failed?<p role="alert">{copy.unavailable} <button type="button" onClick={context.refresh}>{copy.retry}</button></p>:
        !files.length?<p>{copy.empty}</p>:<ul style={{margin:'8px 0 0',paddingLeft:18}}>{files.map(file=>{
          const release = readCanvasDxfRelease(file.canvasDxfRelease);
          const original=downloadUrl(file,context.local);
          const canPreview=original && filePreviewKind(file.originalName,file.mimeType)!=='other';
          return <li key={file.id} style={{overflowWrap:'anywhere',padding:'3px 0'}}>
            {canPreview?
              <><button type="button" aria-haspopup="dialog" onClick={()=>context.preview(file.id)}
                  style={{padding:0,border:0,background:'none',color:'var(--accent)',font:'inherit',textDecoration:'underline',cursor:'pointer',textAlign:'start'}}>{file.originalName}</button>
                {' · '}<a href={original} download={file.originalName} aria-label={`${copy.download} ${file.originalName}`}>{copy.download}</a></>:
              <a href={original} download={file.originalName} aria-label={`${copy.download} ${file.originalName}`}>{file.originalName}</a>}
            {release && <details>
              <summary>{copy.reviewedDxf}</summary>
              <dl className="drawing-cad-values">
                <dt>{copy.sourcePage}</dt><dd>{release.pageName}</dd>
                <dt>{copy.sourceRevision}</dt><dd><code title={release.revision}>{release.revision.slice(0, 12)}</code></dd>
                <dt>{copy.scope}</dt><dd>{copy[release.scope]}</dd>
                <dt>{copy.curveMode}</dt><dd>{release.curves === 'spline' ? 'SPLINE' : `LWPOLYLINE · ${release.toleranceMm} mm`}</dd>
                <dt>{copy.cuttingLayers}</dt><dd>{release.productionLayers
                  ? release.productionLayers.layerName ?? copy.enabledProductionLayers
                  : release.colorLayers ? copy.byColor : copy.standard}</dd>
                {release.productionLayers?.preserveColors && <><dt>{copy.objectColors}</dt><dd>RGB (R2004)</dd></>}
                {release.productionLayers && <><dt>{copy.filteredByLayer}</dt><dd>{release.productionLayers.filtered}</dd></>}
                <dt>{copy.sharedCuts}</dt><dd>{release.commonLines ? copy.enabled : copy.disabled}</dd>
                <dt>{copy.omissions}</dt><dd>{release.omitted}</dd>
              </dl>
            </details>}
          </li>;
        })}</ul>}
    </section>
  </HTMLContainer>;
}
/** Overlay the existing frames without replacing their native schema or tools. */
export function OrderFilePocketOverlays() {
  const editor=useEditor();
  const frames=useValue('production file frame positions',()=>editor.getCurrentPageShapesSorted()
    .filter(shape=>frameFilePocket(shape)).map(shape=>({shape:shape as TLFrameShape,transform:editor.getShapePageTransform(shape).toCssString()})),[editor]);
  return <>{frames.map(({shape,transform})=><div key={shape.id} style={{position:'absolute',transform,transformOrigin:'0 0',zIndex:1000000,pointerEvents:'none'}}>
    <PocketList editor={editor} shape={shape} pocket={frameFilePocket(shape)!}/>
  </div>)}</>;
}
/** Readers can access attachments even when no canvas was ever saved. */
export function OrderFilePocketFallback() {
  const editor=useEditor(),context=useContext(Context);
  const present=useValue('existing production pockets',()=>new Set(editor.getCurrentPageShapesSorted().map(frameFilePocket)),[editor]);
  const missing=PRODUCTION_FILE_POCKETS.filter(pocket=>!present.has(pocket));
  if(!context.enabled || !missing.length)return null;
  return <div style={{position:'absolute',right:12,top:12,width:340,maxWidth:'calc(100% - 24px)',maxHeight:'calc(100% - 24px)',overflow:'auto',pointerEvents:'all',zIndex:500}}>
    {missing.map(pocket=><PocketList key={pocket} editor={editor} pocket={pocket}/>)}
  </div>;
}
