<script lang="ts">
  import Icon from './Icon.svelte';
  import { t } from '../core/i18n.svelte';
  import { app } from '../core/app.svelte';
  import { editor } from '../core/songedit.svelte';
  import Arrange from './Arrange.svelte';
  import Section from './Section.svelte';
  let picked = $state(-1);
  const order = $derived(app.project.seq.order);
  const n = $derived(editor.selected.length);
  function shift(d: number): void {
    const to = picked + d;
    if (to < 0 || to >= order.length) return;
    app.edit((p) => { const o = p.seq.order; [o[picked], o[to]] = [o[to], o[picked]]; });
    picked = to;
  }
</script>
<h2>{t('Record')}</h2>
{#if app.take}<button class="rec on" onclick={() => app.toggleTake()}><Icon name="stop" />{t('Finish song')}</button>
{:else}
  <div class="row two">
    <button class="rec" onclick={() => { app.gesture(); app.toggleTake(); }}><Icon name="rec" />{t('Record new song')}</button>
    <button class="rec" disabled={!app.length} onclick={() => { app.gesture(); app.toggleTake(true); }}><Icon name="plus" />{t('Add to the song')}</button>
  </div>
{/if}
<p class="muted">{t('“Add to the song” plays what you have and records the pads you press on top of it.')}</p>
{#if app.level}<h3 class="divided">{t('Difficulty')}</h3><Arrange />{/if}
{#if app.project.backing.some((x) => x.inst === 'drum')}<label class="field divided"><span>{t('Drums')}</span><select value={app.project.kit ?? ''} onchange={(e) => { const v = e.currentTarget.value; app.edit((p) => { if (v) p.kit = 'acoustic'; else delete p.kit; }); }}><option value="acoustic">{t('Acoustic drums')}</option><option value="">{t('Electronic drums')}</option></select></label>{/if}
<h3 class="divided">{n ? t('Selected notes: {0}', n) : t('Edit notes')}</h3>
{#if n || editor.canPaste}
  <div class="row two">
    <button disabled={!n} onclick={() => editor.duplicate()}>{t('Duplicate')}</button>
    <button disabled={!n} onclick={() => editor.copy()}>{t('Copy')}</button>
    <button disabled={!editor.canPaste} onclick={() => editor.paste()}>{t('Paste')}</button>
    <button disabled={!n} onclick={() => editor.align()}>{t('Align to grid')}</button>
    <button disabled={!n} onclick={() => editor.remove()}><Icon name="close" />{t('Delete')}</button>
  </div>
{:else}<p class="muted">{t('Click a note to select it, drag to move it, pull its right edge to change the length. Double-click adds a note.')}</p>{/if}
<div class="divided stack"><Section /><p class="muted">{t('You can also drag along the bar numbers above the timeline.')}</p></div>
<h3 class="divided">{t('Sequencer patterns in the song')}</h3>
{#if order.length}
  <div class="chips">{#each order as o, i}<button class:on={picked === i} aria-pressed={picked === i} aria-label={t('Position {0}: pattern {1}', i + 1, o + 1)} onclick={() => (picked = picked === i ? -1 : i)}>{o + 1}</button>{/each}</div>
  {#if picked >= 0 && picked < order.length}
    <div class="row"><button class="icon" aria-label={t('Move earlier')} title={t('Move earlier')} disabled={picked === 0} onclick={() => shift(-1)}><Icon name="left" /></button><button class="icon" aria-label={t('Move later')} title={t('Move later')} disabled={picked === order.length - 1} onclick={() => shift(1)}><Icon name="right" /></button><button onclick={() => { app.edit((p) => { p.seq.order.splice(picked, 1); }); picked = -1; }}><Icon name="close" />{t('Delete')}</button></div>
  {/if}
{:else}<p class="muted">{t('Arrange patterns one after another, for example 1, 1, 2, 3. They play together with the song.')}</p>{/if}
<div class="row"><span>{t('Add pattern')}</span>{#each Array(4) as _, i}<button class="icon" aria-label={t('Add pattern {0}', i + 1)} onclick={() => app.edit((p) => { p.seq.order.push(i); })}>{i + 1}</button>{/each}<button class="quiet" onclick={() => (app.view = 'seq')}>{t('Edit patterns')}</button></div>
<style>
  .two > button { flex: 1 1 auto; }
  .chips { display: flex; flex-wrap: wrap; gap: 4px; }
  .chips button { min-width: 34px; padding: 0 8px; }
</style>
