import React, { useEffect } from 'react';
import { useEditor, useValue } from '@tldraw/tldraw';
import { getSelectedCadNode, getSelectedCadNodes, installCadNodeSelection, isCadNodeEditing, selectedCadSegments } from './cad-node-selection';
import { installCadNodeMarquee } from './cad-node-marquee';
import { drawingMarquee } from './drawing-marquee';
import { editingBSpline } from './cad-bspline-edit';
import { nodeInsertState } from './CadNodeInsertTool';
import { readCadSettings, canvasPointToCad } from './cad-settings';
import { curvePathData } from './cad-curves';
import type { CadBezierShape } from './shapes/CadBezierShape';

/** Page-space UI never enters artwork or exports. */
export function CadNodeSelectionOverlay() {
  const editor=useEditor();
  useEffect(() => {
    const stopSelection = installCadNodeSelection(editor), stopMarquee = installCadNodeMarquee(editor);
    return () => { stopMarquee(); stopSelection(); };
  }, [editor]);
  const marquee = useValue('Drawing selection rectangle', () => drawingMarquee(editor).get(), [editor]);
  const zoom = useValue('Drawing selection zoom', () => marquee ? editor.getZoomLevel() : 1, [editor, !!marquee]);
  const spline = useValue('B-spline control polygon', () => {
    const state = isCadNodeEditing(editor) && editingBSpline(editor);
    if (!state) return null;
    const matrix = editor.getShapePageTransform(state.shape);
    const points = state.controls.map(p => matrix.applyToPoint(p));
    return { line: points.map(p => p.x + ',' + p.y).join(' '), selected: state.indices.map(i => points[i]), zoom: editor.getZoomLevel() };
  }, [editor]);
  const state=useValue('CAD active node guides',()=>{
    const active=getSelectedCadNode(editor);
    const inserting = editor.getCurrentToolId() === 'cad-node-insert';
    if (!active || (!inserting && !isCadNodeEditing(editor)) || editingBSpline(editor)) return null;
    const shape=editor.getShape(active.shapeId as CadBezierShape['id']) as CadBezierShape;
    const contour=shape.props.contours[active.contourIndex],node=contour.nodes[active.nodeIndex];
    const matrix=editor.getShapePageTransform(shape),selected=getSelectedCadNodes(editor);
    // Native handles disappear outside Select. Keep the last inserted anchor
    // visible between taps without rendering the entire node set.
    if (inserting) {
      if (selected.length !== 1) return null;
      const point = matrix.applyToPoint(node);
      return { ...active, point, zoom: editor.getZoomLevel(), selectedCount: 1,
        nodes: [{ ...active, point }], path: '', transform: matrix.toCssString() };
    }
    const edges = selectedCadSegments(shape.props.contours, selected);
    const path = curvePathData(edges.map(({ contourIndex, nodeIndex }) => {
      const nodes = shape.props.contours[contourIndex].nodes;
      return { closed: false, nodes: [nodes[nodeIndex], nodes[(nodeIndex + 1) % nodes.length]] };
    }));
    const handles = new Set(editor.getShapeHandles(shape)?.map(handle => handle.id));
    return {...active,point:matrix.applyToPoint(node),zoom:editor.getZoomLevel(), selectedCount: selected.length,
      nodes:selected.filter(n => handles.has(`${n.contourIndex}:${n.nodeIndex}:node`))
        .map(n=>({...n,point:matrix.applyToPoint(shape.props.contours[n.contourIndex].nodes[n.nodeIndex])})),
      path, transform:matrix.toCssString()};
  },[editor]);
  const insert = useValue('Insert node on curve', () => {
    const hit = nodeInsertState(editor).hover.get();
    if (!hit || editor.getOnlySelectedShape() !== hit.shape || editor.getInstanceState().isReadonly ||
        editor.getShapePageTransform(hit.shape).toCssString() !== hit.transform) return null;
    const nodes = hit.shape.props.contours[hit.contourIndex].nodes;
    const path = curvePathData([{ closed: false, nodes: [nodes[hit.nodeIndex], nodes[(hit.nodeIndex + 1) % nodes.length]] }]);
    const settings = readCadSettings(editor), point = settings ? canvasPointToCad(hit.page, settings) : hit.page;
    const label = 'X ' + Number(point.x.toFixed(3)) + '  Y ' + Number(point.y.toFixed(3)) + ' ' + (settings?.unit ?? 'px');
    return { ...hit, path, label, zoom: editor.getZoomLevel() };
  }, [editor]);
  if (!state && !marquee && !spline && !insert) return null;
  const scale = 1 / (insert?.zoom ?? spline?.zoom ?? state?.zoom ?? zoom);
  const marqueeColor = marquee?.mode === 'crossing' ? 'var(--rf-cv-crossing, #23855c)' : 'var(--color-selected, #4169e1)';
  return <svg aria-hidden="true" data-testid={state ? 'cad-selected-node' : undefined} data-contour={state && state.contourIndex + 1} data-node={state && state.nodeIndex + 1} data-selected-count={state?.selectedCount}
    width={1} height={1} style={{position:'absolute',overflow:'visible',pointerEvents:'none',zIndex:1000001}}>
    {insert && <g data-testid="drawing-insert-preview" stroke="var(--color-selected, #4169e1)" fill="none">
      <path d={insert.path} transform={insert.transform} opacity={.6} strokeWidth={3*scale}/>
      <g transform={`translate(${insert.page.x} ${insert.page.y}) scale(${scale})`} strokeWidth={1.5}>
        <rect x={-5} y={-5} width={10} height={10} fill="var(--rf-cv-halo, white)"/>
        <path d="M-3 0H3 M0 -3V3" />
        <text x={10} y={-11} fontSize={12} fill="var(--color-selected, #4169e1)" stroke="var(--rf-cv-halo, white)"
          strokeWidth={3} paintOrder="stroke" className="rf-cv-label">{insert.label}</text>
      </g>
    </g>}
    {spline && <g data-testid="drawing-bspline-controls" stroke="var(--color-selected, #4169e1)" fill="none">
      <polyline points={spline.line} strokeDasharray={`${4*scale} ${3*scale}`} strokeWidth={scale}/>
      {spline.selected.slice(-160).map((p,i) => <circle key={i} cx={p.x} cy={p.y} r={7*scale} strokeWidth={2*scale}/>)}
    </g>}
    {marquee && <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h}
      data-testid="cad-node-marquee" data-mode={marquee.mode} fill={marqueeColor} fillOpacity={.12} stroke={marqueeColor} strokeWidth={scale}
      strokeDasharray={marquee.mode === 'crossing' ? `${5 * scale} ${3 * scale}` : undefined} />}
    {state && <>
      <path d={state.path} transform={state.transform} fill="none" stroke="var(--color-selected, #4169e1)" opacity={0.45} strokeWidth={3*scale}/>
      {state.nodes.map(n=><circle key={n.contourIndex+':'+n.nodeIndex} cx={n.point.x} cy={n.point.y} r={7*scale} fill="none" stroke="var(--color-selected, #4169e1)" strokeWidth={2*scale}/>)}
      {state.selectedCount > 0 && <text x={state.point.x+11*scale} y={state.point.y-11*scale} fontSize={12*scale} fill="var(--color-selected, #4169e1)" stroke="var(--rf-cv-halo, white)" strokeWidth={3*scale} paintOrder="stroke" className="rf-cv-label">{state.contourIndex+1}:{state.nodeIndex+1}</text>}
    </>}
  </svg>;
}
