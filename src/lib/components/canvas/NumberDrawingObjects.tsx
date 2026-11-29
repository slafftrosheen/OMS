import React, { useState } from 'react';
import { useEditor, type TLShape } from '@tldraw/tldraw';
import { drawingObjectName, numberedObjectName, numberDrawingObjects } from './drawing-operations';
import { useObjectTreeText } from './object-tree-copy';

export function NumberDrawingObjects({ shapes, disabled }: { shapes: TLShape[]; disabled: boolean }) {
  const editor = useEditor(), t = useObjectTreeText();
  const [prefix, setPrefix] = useState(''), [start, setStart] = useState('01');
  const [failed, setFailed] = useState(false);
  const first = numberedObjectName(prefix, start, 0), last = numberedObjectName(prefix, start, shapes.length - 1);
  return <details className="drawing-object-numbering" data-testid="drawing-object-numbering">
    <summary>{t('numberSelection')}</summary>
    <form onSubmit={event => {
      event.preventDefault();
      setFailed(!numberDrawingObjects(editor, shapes.map(shape => shape.id), prefix, start));
    }}>
      <label>{t('prefix')}<input value={prefix} disabled={disabled} maxLength={78} onChange={event => { setPrefix(event.target.value); setFailed(false); }}/></label>
      <label>{t('startNumber')}<input value={start} disabled={disabled} inputMode="numeric" maxLength={8} onChange={event => { setStart(event.target.value); setFailed(false); }}/></label>
      {first && last && <output>
        <span>{drawingObjectName(shapes[0])} → <strong>{first}</strong></span>
        <span>{drawingObjectName(shapes[shapes.length - 1])} → <strong>{last}</strong></span>
      </output>}
      <button disabled={disabled || !first || !last} type="submit">{t('applyNames')}</button>
      {failed && <p role="alert">{t('failed')}</p>}
    </form>
  </details>;
}
