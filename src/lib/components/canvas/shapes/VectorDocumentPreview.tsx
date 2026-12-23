import React, { useEffect, useRef } from 'react';
import { mount, unmount } from 'svelte';
import type { CanvasPreviewFile } from '../canvas-document-file';

/** Only inspect visible, trusted attachment cards. Never turn arbitrary URL cards
 * into automatic downloads or spin up renderers for an entire board at once. */
export function VectorDocumentPreview({ file, kind }: { file: CanvasPreviewFile; kind: 'eps' | 'cdr' }) {
  const host = useRef<HTMLDivElement>(null);
  const { file: local, src, name, downloadUrl } = file;
  useEffect(() => {
    const target = host.current;
    if (!target) return;
    let disposed = false, started = false, component: ReturnType<typeof mount> | undefined;
    const show = async () => {
      if (started || disposed) return;
      started = true;
      const {default: Preview} = await import('$lib/files/VectorFilePreview.svelte');
      if (!disposed) component = mount(Preview, {target, props: {
        source: local ?? src, kind, name, download: downloadUrl, compact: true
      }});
    };
    const start = () => void show().catch(() => {
      if (disposed) return;
      const link = document.createElement('a');
      link.href = downloadUrl; link.download = name; link.textContent = name;
      target.replaceChildren(link);
    });
    const observer = typeof IntersectionObserver === 'undefined' ? null :
      new IntersectionObserver(entries => { if (entries.some(item => item.isIntersecting)) {
        observer?.disconnect(); start();
      }});
    if (observer) observer.observe(target); else start();
    return () => { disposed = true; observer?.disconnect(); if (component) void unmount(component); };
  }, [local, src, name, downloadUrl, kind]);
  const stop = (event: React.SyntheticEvent) => event.stopPropagation();
  return <div ref={host} data-vector-card={kind} data-drawing-native-wheel
    onPointerDown={stop} onDoubleClick={stop} onKeyDown={stop} onWheel={stop}
    style={{flex:1,minHeight:0,overflow:'auto'}} />;
}
