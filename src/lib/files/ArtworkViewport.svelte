<script lang="ts">
  import { tick, type Snippet } from 'svelte';
  import { locale, t } from 'svelte-i18n';
  import { artworkNavigation, artworkZoomAnchor } from './artwork-navigation';
  let { width, height, name, pixels = false, children }: {
    width: number; height: number; name: string; pixels?: boolean; children: Snippet;
  } = $props();
  const messages = {
    en: { fit: 'Fit', fitTitle: 'Fit artwork in view', actual: 'Actual pixels', region: 'Artwork preview' },
    lv: { fit: 'Ietilpināt', fitTitle: 'Ietilpināt darbu skatā', actual: 'Faktiskie pikseļi', region: 'Darba priekšskatījums' },
    ru: { fit: 'Вписать', fitTitle: 'Вписать в область просмотра', actual: 'Исходные пиксели', region: 'Предпросмотр изображения' }
  };
  const lang = $derived($locale?.split('-')[0]);
  const copy = $derived(messages[lang === 'ru' || lang === 'lv' ? lang : 'en']);
  let view = $state<HTMLDivElement>(), art = $state<HTMLDivElement>();
  let roomWidth = $state(0), roomHeight = $state(0), chosen = $state<number | null>(null);
  const ready = $derived(width > 0 && height > 0 && roomWidth > 0 && roomHeight > 0);
  const fit = $derived(ready ? Math.min(roomWidth / width, roomHeight / height, pixels ? 1 : Infinity) : 1);
  const min = $derived(fit / 4), max = $derived(pixels ? 8 : fit * 16);
  const scale = $derived(chosen === null ? fit : Math.min(max, Math.max(min, chosen)));
  const percent = $derived(100 * (pixels ? scale : scale / fit));
  let revision = 0;
  function change(value: number | null, point?: { x: number; y: number }) {
    if (!ready || !view || !art) return;
    const version = ++revision;
    const restore = artworkZoomAnchor(view, art, point);
    chosen = value === null ? null : Math.min(max, Math.max(min, value));
    void tick().then(() => { if (revision === version && view?.isConnected) restore(); });
  }
  const commands = {
    step: (direction: number, point?: { x: number; y: number }) => change(scale * 1.5 ** direction, point),
    fit: () => change(null),
    actual: () => change(pixels ? 1 : null)
  };
</script>

<div class="artwork-view">
  <div class="tools" role="group" aria-label={copy.region}>
    <button type="button" class="tag" aria-label={$t('common.zoom_out')} title={$t('common.zoom_out')}
      disabled={!ready || scale <= min} onclick={() => commands.step(-1)}>−</button>
    <span class="percent">{Intl.NumberFormat($locale || 'en', { maximumFractionDigits: percent < 10 ? 1 : 0 }).format(percent)}%</span>
    <button type="button" class="tag" aria-label={$t('common.zoom_in')} title={$t('common.zoom_in')}
      disabled={!ready || scale >= max} onclick={() => commands.step(1)}>+</button>
    <button type="button" class="tag" disabled={!ready} aria-pressed={chosen === null} title={copy.fitTitle} onclick={commands.fit}>{copy.fit}</button>
    {#if pixels}
      <button type="button" class="tag" disabled={!ready} aria-pressed={chosen !== null && scale === 1}
        title={copy.actual} aria-label={copy.actual} onclick={commands.actual}>1:1</button>
    {/if}
  </div>
  <div class="port" bind:clientWidth={roomWidth} bind:clientHeight={roomHeight}
    style:max-height={pixels && height > 0 ? `${Math.max(160, height)}px` : undefined}>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need focus here to scroll the preview.) -->
    <div class="scroller" bind:this={view} use:artworkNavigation={commands} role="region" aria-label={`${copy.region} · ${name}`} tabindex="0"
      class:pannable={ready && (width * scale > roomWidth + 1 || height * scale > roomHeight + 1)}>
      <div class="plane">
        <div class="art" bind:this={art} style:width={ready ? `${width * scale}px` : undefined}
          style:height={ready ? `${height * scale}px` : undefined}>
          {@render children()}
        </div>
      </div>
    </div>
  </div>
</div>

<style>
  .artwork-view{min-width:0;width:100%;text-align:start}
  .tools{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:.3rem;padding:.3rem}
  .tools button{min-width:2rem;min-height:2rem;line-height:1}
  .tools button[aria-pressed=true]{border-color:var(--accent,currentColor)}
  .percent{font-variant-numeric:tabular-nums;min-width:3.4em;text-align:center;font-size:.85rem}
  .port{position:relative;height:60dvh;min-height:1px;width:100%;background:var(--bg-2,var(--panel))}
  .scroller{position:absolute;inset:0;overflow:auto;overscroll-behavior:contain;user-select:none}
  .scroller:focus-visible{outline:2px solid var(--accent,currentColor);outline-offset:-2px}
  .pannable{cursor:grab}.pannable:active{cursor:grabbing}
  .plane{display:grid;place-items:center;width:max-content;min-width:100%;min-height:100%}
  .art{overflow:hidden}
</style>
