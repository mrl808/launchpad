<script lang="ts">
  import Icon from './Icon.svelte';
  import { bars, t, tn } from '../core/i18n.svelte';
  import { app } from '../core/app.svelte';
  import Slider from './Slider.svelte';
  const REC = $derived({ off: t('Record loop'), armed: t('Play to start'), waiting: t('Waiting for the bar'), on: t('Recording…') });
  const stutters = [['1/4', 1], ['1/8', 0.5], ['1/16', 0.25], ['1/32', 0.125]] as const;
  const fil = (v: number) => (Math.abs(v) <= 0.02 ? t('off') : v < 0 ? t('low') : t('high'));
</script>
<section class="stack">
  <h2>{t('Loops')}</h2>
  <button class="rec" class:on={app.recState !== 'off'} onclick={() => { app.gesture(); app.toggleRec(); }}><Icon name="rec" />{REC[app.recState]}</button>
  <label class="field"><span>{t('Loop length')}</span><select bind:value={app.loopBars}>{#each [1, 2, 4, 8] as n}<option value={n}>{bars(n)}</option>{/each}</select></label>
  <label class="field"><span>{t('Recording quantize')}</span><select bind:value={app.recQuant}><option value={0}>{t('No quantize')}</option><option value={0.125}>{t('To 1/32')}</option><option value={0.25}>{t('To 1/16')}</option><option value={0.5}>{t('To 1/8')}</option></select></label>
  {#each app.project.loops as l, i (l.id)}
    <div class="loop">
      <div class="bar" style:width="{app.running && !l.mute ? ((app.beat % l.beats) / l.beats) * 100 : 0}%"></div>
      <button class:on={!l.mute} aria-pressed={!l.mute} aria-label={`${tn(l.name)}: ${l.mute ? t('turn on') : t('mute')}`} onclick={() => { app.gesture(); app.muteLoop(i); }}>{l.mute ? t('Off') : t('On')}</button>
      <input type="text" class="grow" aria-label={t('Loop name')} value={tn(l.name)} onchange={(e) => { const v = e.currentTarget.value; app.edit((p) => { p.loops[i].name = v; }); }} />
      <span class="muted">{t('{0} b.', l.beats / 4)}</span>
      <button class="quiet icon" aria-label={`${t('Delete')} ${tn(l.name)}`} onclick={() => app.removeLoop(i)}><Icon name="close" /></button>
    </div>
  {:else}<p class="muted">{t('Press “Record loop” and start playing. Each new recording adds another layer.')}</p>{/each}
</section>
<section class="stack divided">
  <div class="row"><h2 class="grow">{t('Live effects')}</h2><button class="quiet" onclick={() => app.setFx({ filter: 0, crush: 0, reso: 0.2, stutter: 0 })}>{t('Reset')}</button></div>
  <Slider label={t('Filter')} value={app.fx.filter} min={-1} max={1} center show={fil(app.fx.filter)} oninput={(filter) => app.setFx({ filter: Math.abs(filter) < 0.03 ? 0 : filter })} />
  <Slider label={t('Resonance')} value={app.fx.reso} oninput={(reso) => app.setFx({ reso })} />
  <Slider label={t('Distortion')} value={app.fx.crush} oninput={(crush) => app.setFx({ crush })} />
  <Slider label={t('Echo: time')} value={app.fx.delayTime} min={0.05} max={1.5} show={app.fx.delayTime.toFixed(2) + ' s'} oninput={(delayTime) => app.setFx({ delayTime })} />
  <Slider label={t('Echo: repeats')} value={app.fx.delayFb} max={0.85} oninput={(delayFb) => app.setFx({ delayFb })} />
  <span>{t('Stutter')}</span>
  <div class="stutter">
    {#each stutters as [n, b]}<button class:on={app.fx.stutter > 0 && Math.abs(app.fx.stutter - (b * 60) / app.project.bpm) < 0.001}
      onpointerdown={() => app.setFx({ stutter: Math.min(1.9, (b * 60) / app.project.bpm) })} onpointerup={() => app.setFx({ stutter: 0 })} onpointerleave={() => app.fx.stutter && app.setFx({ stutter: 0 })}>{n}</button>{/each}
  </div>
</section>
<style>
  .stutter { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: -6px; }
  .loop { position: relative; display: flex; align-items: center; gap: 8px; padding-bottom: 5px; }
  .loop input { background: none; }
  .bar { position: absolute; left: 0; bottom: 0; height: 3px; background: var(--green); border-radius: 2px; }
</style>
