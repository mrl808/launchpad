<script lang="ts">
  import { app } from '../core/app.svelte';
  import Slider from './Slider.svelte';
  const REC = { off: 'Nagraj pętlę', armed: 'Zagraj, by zacząć', waiting: 'Czekam na takt', on: 'Nagrywam…' };
  const stutters = [['1/4', 1], ['1/8', 0.5], ['1/16', 0.25], ['1/32', 0.125]] as const;
  const fil = (v: number) => (Math.abs(v) <= 0.02 ? 'wył.' : v < 0 ? 'dół' : 'góra');
</script>
<section class="stack">
  <h2>Pętle</h2>
  <div class="row">
    <button class="rec" class:on={app.recState !== 'off'} onclick={() => { app.gesture(); app.toggleRec(); }}>{REC[app.recState]}</button>
    <select aria-label="Długość pętli" bind:value={app.loopBars}>{#each [1, 2, 4, 8] as n}<option value={n}>{n === 1 ? '1 takt' : n < 5 ? `${n} takty` : `${n} taktów`}</option>{/each}</select>
    <select aria-label="Wyrównanie nagrania" bind:value={app.recQuant}><option value={0}>Bez wyrównania</option><option value={0.125}>Do 1/32</option><option value={0.25}>Do 1/16</option><option value={0.5}>Do 1/8</option></select>
  </div>
  {#each app.project.loops as l, i (l.id)}
    <div class="loop">
      <div class="bar" style:width="{app.running && !l.mute ? ((app.beat % l.beats) / l.beats) * 100 : 0}%"></div>
      <button class:on={!l.mute} aria-pressed={!l.mute} aria-label="{l.name}: {l.mute ? 'włącz' : 'wycisz'}" onclick={() => { app.gesture(); app.muteLoop(i); }}>{l.mute ? 'Wył.' : 'Gra'}</button>
      <input type="text" class="grow" aria-label="Nazwa pętli" value={l.name} onchange={(e) => { const v = e.currentTarget.value; app.edit((p) => { p.loops[i].name = v; }); }} />
      <span class="muted">{l.beats / 4} t.</span>
      <button class="quiet" aria-label="Usuń {l.name}" onclick={() => app.removeLoop(i)}>×</button>
    </div>
  {:else}<p class="muted">Naciśnij „Nagraj pętlę” i zacznij grać. Każde kolejne nagranie dokłada nową warstwę.</p>{/each}
</section>
<section class="stack">
  <h2>Efekty na żywo</h2>
  <Slider label="Filtr" value={app.fx.filter} min={-1} max={1} show={fil(app.fx.filter)} oninput={(filter) => app.setFx({ filter: Math.abs(filter) < 0.03 ? 0 : filter })} />
  <Slider label="Rezonans" value={app.fx.reso} oninput={(reso) => app.setFx({ reso })} />
  <Slider label="Zniekształcenie" value={app.fx.crush} oninput={(crush) => app.setFx({ crush })} />
  <Slider label="Echo: czas" value={app.fx.delayTime} min={0.05} max={1.5} show={app.fx.delayTime.toFixed(2) + ' s'} oninput={(delayTime) => app.setFx({ delayTime })} />
  <Slider label="Echo: powtórki" value={app.fx.delayFb} max={0.85} oninput={(delayFb) => app.setFx({ delayFb })} />
  <div class="row"><span>Zacięcie</span>
    {#each stutters as [n, b]}<button class:on={app.fx.stutter > 0 && Math.abs(app.fx.stutter - (b * 60) / app.project.bpm) < 0.001}
      onpointerdown={() => app.setFx({ stutter: Math.min(1.9, (b * 60) / app.project.bpm) })} onpointerup={() => app.setFx({ stutter: 0 })} onpointerleave={() => app.fx.stutter && app.setFx({ stutter: 0 })}>{n}</button>{/each}
    <button class="quiet" onclick={() => app.setFx({ filter: 0, crush: 0, reso: 0.2, stutter: 0 })}>Zeruj</button>
  </div>
</section>
<style>
  .loop { position: relative; display: flex; align-items: center; gap: 8px; padding-bottom: 5px; }
  .loop input { background: none; }
  .bar { position: absolute; left: 0; bottom: 0; height: 3px; background: var(--green); border-radius: 2px; }
</style>
