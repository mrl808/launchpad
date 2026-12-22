<script lang="ts">
  import Icon from './Icon.svelte';
  import { t } from '../core/i18n.svelte';
  import { app } from '../core/app.svelte';
  import { PRESETS } from '../core/lights';
  import { parseKey } from '../core/types';
  import Slider from './Slider.svelte';
  import Thumb from './Thumb.svelte';
  const L = app.lights;
  /** Mini MK2 ma tylko czerwone i zielone diody, więc więcej barw i tak by nie pokazał. */
  const RG = ['#ff0000', '#ff6000', '#ffb000', '#ffff00', '#00ff00'], MORE = ['#00ffc8', '#0060ff', '#8000ff', '#ff00a0', '#ffffff'];
  const NAMES = $derived<Record<string, string>>({ '#ff0000': t('Red'), '#ff6000': t('Orange'), '#ffb000': t('Amber'), '#ffff00': t('Yellow'), '#00ff00': t('Green'), '#00ffc8': t('Turquoise'), '#0060ff': t('Blue'), '#8000ff': t('Violet'), '#ff00a0': t('Pink'), '#ffffff': t('White') });
  const colors = $derived(app.deviceName && !app.deviceRgb ? RG : [...RG, ...MORE]);
  const PRESET_NAMES = $derived({ Ripple: t('Ripple'), Cross: t('Cross'), Rain: t('Rain'), Sweep: t('Sweep'), Spiral: t('Spiral'), Sparkle: t('Sparkle'), Frame: t('Frame'), Blink: t('Blink') });
  const where = $derived.by(() => { if (!app.selected) return ''; const [p, r, c] = parseKey(app.selected); return t('Page {0}, row {1}, column {2}', String.fromCharCode(65 + p), r + 1, c + 1); });
  const n = $derived(L.data.frames.length);
  /** Paczki mają nawet setki klatek; pokazujemy sąsiednie. */
  const from = $derived(Math.max(0, Math.min(L.at - 2, n - 5)));
  const ms = $derived(L.data.frames[L.at].ms);
  const variants = $derived(Math.max(L.list.length, L.variant + 1));
</script>
<div class="seg wide" role="group"><button class:on={L.mode === 'pick'} aria-pressed={L.mode === 'pick'} onclick={() => (L.mode = 'pick')}>1. {t('Choose pad')}</button><button class:on={L.mode === 'paint'} aria-pressed={L.mode === 'paint'} disabled={!app.selected} onclick={() => (L.mode = 'paint')}>2. {t('Paint lights')}</button></div>
{#if !app.selected || L.mode === 'pick'}
  <p>{t('Press the pad that should start the light show.')}</p>
  <p class="muted">{t('Green pads already have lights. Then paint the picture that appears when you press it. It works on the screen and on the Launchpad.')}</p>
{:else}
  <p class="muted">{where}. {t('Press a light to turn it on or off.')}</p>
  <div class="colors" role="group" aria-label={t('Color')}>
    {#each colors as c}<button class="swatch" class:sel={L.color === c} style:background={c} aria-label={NAMES[c]} title={NAMES[c]} aria-pressed={L.color === c} onclick={() => (L.color = c)}></button>{/each}
    <button class="swatch" class:sel={L.color === ''} aria-label={t('Eraser')} title={t('Eraser')} aria-pressed={L.color === ''} onclick={() => (L.color = '')}><Icon name="erase" /></button>
    {#if colors.length > 5}<input type="color" aria-label={t('Custom color')} title={t('Custom color')} value={L.color || '#ffffff'} oninput={(e) => (L.color = e.currentTarget.value)} />{/if}
  </div>
  <h3>{t('Ready-made')}</h3>
  <div class="presets">{#each PRESETS as p}<button onclick={() => L.usePreset(p)}>{PRESET_NAMES[p]}</button>{/each}</div>
  <div class="row divided"><h3 class="grow">{t('Frame {0} of {1}', L.at + 1, n)}</h3><button class:go={L.playing} disabled={!L.list[L.variant]} onclick={() => (L.playing ? L.stop() : L.play())}><Icon name={L.playing ? 'stop' : 'play'} />{L.playing ? t('Stop') : t('Preview')}</button></div>
  <div class="strip">
    <button class="quiet icon" aria-label={t('Previous frame')} disabled={L.at === 0} onclick={() => { L.stop(); L.frame = L.at - 1; }}><Icon name="left" /></button>
    {#each L.data.frames.slice(from, from + 5) as f, i (from + i)}<button class="thumb" class:sel={from + i === L.at} aria-label={t('Frame {0} of {1}', from + i + 1, n)} aria-pressed={from + i === L.at} onclick={() => { L.stop(); L.frame = from + i; }}><Thumb cells={f.cells} /></button>{/each}
    <button class="quiet icon" aria-label={t('Next frame')} disabled={L.at === n - 1} onclick={() => { L.stop(); L.frame = L.at + 1; }}><Icon name="right" /></button>
  </div>
  <div class="row two"><button onclick={() => L.addFrame()}><Icon name="plus" />{t('Add frame')}</button><button onclick={() => L.removeFrame()}><Icon name="close" />{t('Delete frame')}</button></div>
  <Slider label={t('Frame time')} value={ms} min={10} max={Math.max(1000, ms)} step={10} show={(ms / 1000).toFixed(2) + ' s'} oninput={(v, f) => L.change((l) => { l.frames[L.at].ms = v; }, f)} />
  <button class="quiet same" disabled={n < 2} onclick={() => L.change((l) => { for (const f of l.frames) f.ms = ms; })}>{t('Same time for all frames')}</button>
  <label class="field"><span>{t('Repeat')}</span><select value={L.data.loop} onchange={(e) => { const v = +e.currentTarget.value; L.change((l) => { l.loop = v; }); }}>
    <option value={1}>{t('Once')}</option><option value={2}>{t('{0} times', 2)}</option><option value={4}>{t('{0} times', 4)}</option><option value={0}>{t('While held')}</option>{#if ![0, 1, 2, 4].includes(L.data.loop)}<option value={L.data.loop}>{t('{0} times', L.data.loop)}</option>{/if}
  </select></label>
  <label class="row"><input type="checkbox" role="switch" checked={L.data.stay} onchange={(e) => { const v = e.currentTarget.checked; L.change((l) => { l.stay = v; }); }} /> {t('Leave the last frame on')}</label>
  <div class="row divided"><span>{t('Press')}</span><div class="seg" role="group" aria-label={t('Press')}>{#each Array(variants) as _, i}<button class:on={L.variant === i} aria-pressed={L.variant === i} onclick={() => { L.stop(); L.variant = i; L.frame = 0; }}>{i + 1}</button>{/each}</div><button class="icon" aria-label={t('Different lights for the next press')} title={t('Different lights for the next press')} disabled={!L.list.length || variants > 7} onclick={() => L.addVariant()}><Icon name="plus" /></button><span class="grow"></span><button disabled={!L.list.length} onclick={() => L.removeAll()}>{t('Remove lights')}</button></div>
{/if}
<style>
  .colors { display: grid; grid-template-columns: repeat(auto-fill, minmax(34px, 1fr)); gap: 6px; }
  .colors input { width: 100%; }
  .swatch { min-height: 34px; padding: 0; border-radius: 8px; }
  .swatch:hover { filter: brightness(1.15); }
  .sel { outline: 2px solid #fff; outline-offset: 2px; }
  .presets { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 6px; }
  .presets button { padding: 4px 6px; }
  .strip { display: grid; grid-template-columns: 24px repeat(5, minmax(0, 1fr)) 24px; gap: 5px; align-items: center; }
  .strip .icon { width: 24px; }
  .thumb { padding: 3px; min-height: 0; aspect-ratio: 1; background: #08090a; border-radius: 6px; }
  .two > button { flex: 1 1 auto; }
  .same { align-self: end; margin-top: -8px; }
</style>
