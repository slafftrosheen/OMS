import React from 'react';
import { getDefaultColorTheme, useEditor, useValue } from '@tldraw/tldraw';
import { useAppearanceText } from './appearance-copy';
import { appearanceBrush, changeAppearanceBrush } from './DrawingEyedropperTool';
import { applyDrawingAppearance, type DrawingAppearance } from './drawing-appearance';
import { DrawingIcon } from './drawing-icons';

function swatch(source: DrawingAppearance, key: 'fill' | 'outline') {
  const paint = source.paint;
  if (!paint) return getDefaultColorTheme({ isDarkMode: false })[source.native?.color ?? '']?.solid;
  const gradient = key === 'fill' && paint.gradient;
  if (gradient) return `linear-gradient(90deg, ${gradient.stops.map(s => s.color + ' ' + s.offset * 100 + '%').join(', ')})`;
  return key === 'fill' ? paint.fill : paint.stroke;
}

export function DrawingEyedropperBar() {
  const editor = useEditor(), t = useAppearanceText();
  const brush = appearanceBrush(editor);
  const { phase, source, fields } = useValue('Eyedropper properties', () => brush.get(), [brush]);
  const selection = useValue('Eyedropper selection', () => editor.getSelectedShapeIds(), [editor]);
  const disabled = useValue('Eyedropper readonly', () => editor.getInstanceState().isReadonly, [editor]);
  return <div className="drawing-property-actions drawing-eyedropper" role="group" aria-label={t('title')}
    data-testid="drawing-eyedropper-bar">
    {(['sample', 'apply'] as const).map(mode => <button key={mode} type="button" aria-pressed={phase === mode}
      className={`drawing-button${phase === mode ? ' is-active' : ''}`} data-testid={`eyedropper-${mode}`}
      title={t(mode === 'sample' ? 'sampleHint' : 'brushHint')} disabled={disabled || mode === 'apply' && !source}
      onClick={() => { changeAppearanceBrush(editor, mode); editor.focus(); }}>
      <DrawingIcon name={mode === 'sample' ? 'eyedropper' : 'paint'}/>{t(mode === 'sample' ? 'sample' : 'brush')}
    </button>)}
    {!source ? <span className="drawing-unit">{t('sampleHint')}</span> : <>
      <span className="drawing-unit drawing-eyedropper-source" title={source.name} data-testid="eyedropper-source">{source.name}</span>
      <span className="drawing-divider"/>
      {(['fill', 'outline', 'opacity'] as const).map(key => {
        const color = key !== 'opacity' && source.available[key] && swatch(source, key);
        return <label key={key} className="drawing-eyedropper-field" title={t('limits')}>
          <input type="checkbox" checked={fields[key]} disabled={disabled || !source.available[key]} data-testid={`eyedropper-${key}`}
            onChange={() => changeAppearanceBrush(editor, key)} />
          {color && <span aria-hidden="true" className="drawing-eyedropper-chip" style={{ background: color === 'none'
            ? 'linear-gradient(135deg, transparent 44%, #cc3030 45% 55%, transparent 56%)' : color }} />}
          {t(key)}{key === 'opacity' && ` ${Math.round(source.opacity * 100)}%`}
        </label>;
      })}
      <button type="button" className="drawing-button" disabled={disabled || !selection.length || !Object.values(fields).some(Boolean)}
        data-testid="eyedropper-selection" onClick={() => {
          const result = applyDrawingAppearance(editor, fields, selection);
          brush.set({ ...brush.get(), notice: result.ok === false ? result.error : result.count ? 'applied' : 'unchanged' });
          editor.focus();
        }}>{t('apply')} · {selection.length}</button>
    </>}
    <button type="button" className="drawing-button" aria-label={t('finish')} title={`${t('finish')} (Esc)`} data-testid="eyedropper-done"
      onClick={() => { editor.setCurrentTool('select'); editor.focus(); }}><DrawingIcon name="check"/></button>
  </div>;
}
