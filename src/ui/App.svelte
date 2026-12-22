<script lang="ts">
  import { lang, t, tn } from '../core/i18n.svelte';
  import { app } from '../core/app.svelte';
  import { accuracy } from '../core/practice';
  import Grid from './Grid.svelte';
  import Library from './Library.svelte';
  import Panels from './Panels.svelte';
  import Live from './Live.svelte';
  import Settings from './Settings.svelte';
  let dialog = $state<HTMLDialogElement>();
  let side = $state<'view' | 'live'>('view');
  let meter = $state(0);
  $effect(() => { const id = setInterval(() => { meter = Math.min(1, app.engine.peak); app.engine.peak *= 0.6; }, 50); return () => clearInterval(id); });
  $effect(() => { document.documentElement.lang = lang(); });
  const time = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const ROWS = ['Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8', 'KeyQ KeyW KeyE KeyR KeyT KeyY KeyU KeyI', 'KeyA KeyS KeyD KeyF KeyG KeyH KeyJ KeyK', 'KeyZ KeyX KeyC KeyV KeyB KeyN KeyM Comma'].map((r) => r.split(' '));
  const cellFor = (code: string) => { for (let r = 0; r < 4; r++) { const c = ROWS[r].indexOf(code); if (c >= 0) return (r + 5) * 9 + c; } return -1; };
  const typing = (e: Event) => e.target instanceof HTMLElement && (e.target.matches('input:not([type=range]):not([type=checkbox]), select, textarea') || !!e.target.closest('dialog'));
  function keydown(e: KeyboardEvent): void {
    if (typing(e)) return;
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) app.redo(); else app.undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') { e.preventDefault(); app.redo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const onButton = e.target instanceof HTMLButtonElement;
    app.gesture();
    if (e.code === 'Space') { e.preventDefault(); app.toggleSong(); }
    else if (e.code === 'Escape') app.stopAll();
    else if (e.code === 'Enter' && !onButton) app.toggleRec();
    else { const i = cellFor(e.code); if (i >= 0) app.press(i); }
  }
  function keyup(e: KeyboardEvent): void { if (e.code === 'Space' && !typing(e)) e.preventDefault(); const i = cellFor(e.code); if (i >= 0) app.release(i); }
  function drop(e: DragEvent): void {
    e.preventDefault();
    const f = [...(e.dataTransfer?.files ?? [])].filter((x) => /\.(zip|uni|midi?|lpad)$/i.test(x.name));
    if (f.length) void app.importFiles(f);
  }
</script>

<svelte:window onkeydown={keydown} onkeyup={keyup} onpointerdown={() => app.gesture()} ondragover={(e) => e.preventDefault()} ondrop={drop} />
<div class="shell">
  <header>
    <input class="title" type="text" aria-label={t('Title')} value={tn(app.project.title)} onchange={(e) => { const v = e.currentTarget.value; app.edit((p) => { p.title = v; }); }} />
    <button class="quiet" disabled={!app.canUndo} onclick={() => app.undo()}>{t('Undo')}</button>
    <button class="quiet" disabled={!app.canRedo} onclick={() => app.redo()}>{t('Redo')}</button>
    <button class="quiet" onclick={() => app.exportProject()}>{t('Save to file')}</button>
    <span class="grow"></span>
    <span class="status" class:live={app.deviceName}>{t(app.midiStatus)}</span>
    <div class="meter" aria-hidden="true"><div style:width="{meter * 100}%" class:hot={meter > 0.95}></div></div>
    <input class="vol" type="range" min="0" max="1" step="0.01" aria-label={t('Master volume')} value={app.fx.volume} oninput={(e) => app.setFx({ volume: e.currentTarget.valueAsNumber })} />
    <button onclick={() => dialog?.showModal()}>{t('Settings')}</button>
  </header>

  <aside class="left"><Library /></aside>

  <main>
    <div class="row bar">
      <button class:go={!app.playing} class:on={app.playing} disabled={!app.length} onclick={() => app.toggleSong()}>{app.playing ? t('Pause') : t('Play song')}</button>
      <div class="seg" role="group" aria-label={t('Song mode')}><button class:on={app.mode === 'listen'} onclick={() => app.setMode('listen')}>{t('Listen')}</button><button class:on={app.mode === 'practice'} onclick={() => app.setMode('practice')}>{t('Learn to play')}</button></div>
      <span class="num muted">{time(app.position)}</span>
      <input class="grow" type="range" min="0" max={app.length || 1} step="0.1" value={app.position} disabled={!app.length} aria-label={t('Song position')} oninput={(e) => app.seek(e.currentTarget.valueAsNumber)} />
      <span class="num muted">{time(app.length)}</span>
      <select aria-label={t('Speed')} value={app.speed} onchange={(e) => app.setSpeed(+e.currentTarget.value)}>{#each [0.25, 0.5, 0.75, 1, 1.25, 1.5] as s}<option value={s}>{s}×</option>{/each}</select>
      {#if app.project.midi && app.project.midi.tracks.length > 1}
        <select aria-label={t('Track to play on the pads')} value={app.project.midi.play} onchange={(e) => app.setPlayTrack(+e.currentTarget.value)}>{#each app.project.midi.tracks as tr}<option value={tr.id}>{t('I play: {0}', tn(tr.name))}</option>{/each}</select>
      {/if}
    </div>
    <div class="stage">
      <Grid />
    </div>
    <div class="row bar foot">
      {#if app.score}
        <strong class="num">{accuracy(app.score)}% {t('accuracy')}</strong><span class="num">{app.score.hits}/{app.score.total}</span><span class="num">{t('Streak {0}', app.score.combo)}</span><span class="muted">{t('Green: play now. Dimmed: next.')}</span>
      {:else}
        <button class:go={app.running} onclick={() => app.toggleLoops()}>{app.running ? t('Stop loops') : t('Start loops')}</button>
        <button class:on={app.metronome} aria-pressed={app.metronome} onclick={() => app.toggleMetronome()}>{t('Metronome')}</button>
        <label class="row">BPM <input class="bpm num" type="number" min="30" max="300" value={app.project.bpm} onchange={(e) => app.setBpm(e.currentTarget.valueAsNumber)} /></label>
        <button onclick={() => app.tap()}>{t('Tap tempo')}</button>
        <button class="rec" class:on={app.take} onclick={() => app.toggleTake()}>{app.take ? t('Finish song') : t('Record song')}</button>
        <button class="rec" class:on={app.wavRec} onclick={() => app.toggleWav()}>{app.wavRec ? `${t('Save WAV')} (${time(app.wavTime)})` : t('Record to WAV')}</button>
        <label class="row"><input type="checkbox" bind:checked={app.editing} /> {t('Edit silently')}</label>
      {/if}
    </div>
  </main>

  <aside class="right">
    <div class="seg"><button class:on={side === 'view'} onclick={() => (side = 'view')}>{{ pads: t('Pad'), seq: t('Sequencer'), keys: t('Keys'), mixer: t('Mixer') }[app.view]}</button><button class:on={side === 'live'} onclick={() => (side = 'live')}>{t('Loops and effects')}</button></div>
    {#if side === 'view'}<Panels />{:else}<Live />{/if}
  </aside>
</div>
<div class="toasts" role="status">{#if app.busy}<div>{app.busy}</div>{/if}{#if app.toast}<div class:error={app.toast.error}>{app.toast.text}</div>{/if}</div>
<Settings bind:dialog />

<style>
  .shell { height: 100%; display: grid; grid-template: auto minmax(0, 1fr) / 250px minmax(0, 1fr) 310px; }
  header { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; padding: 8px 14px; background: var(--panel); border-bottom: 1px solid var(--line); }
  .title { font-size: 16px; font-weight: 600; background: none; width: 260px; min-width: 80px; }
  .title:hover { background: var(--raised); }
  .status { color: var(--muted); }
  .status.live { color: var(--green); }
  .vol { width: 90px; }
  .meter { width: 64px; height: 6px; background: var(--raised); border-radius: 3px; overflow: hidden; }
  .meter div { height: 100%; background: var(--green); }
  .meter .hot { background: var(--red); }
  aside { background: var(--panel); padding: 14px; display: flex; flex-direction: column; gap: 12px; min-height: 0; overflow-y: auto; }
  aside .seg { align-self: start; }
  .left { overflow: hidden; border-right: 1px solid var(--line); }
  .right { border-left: 1px solid var(--line); }
  .right :global(section + section) { margin-top: 14px; }
  main { display: flex; flex-direction: column; min-height: 0; gap: 10px; padding: 12px 16px; }
  .bar { min-height: 34px; }
  .foot { justify-content: center; }
  .stage { flex: 1; min-height: 0; container-type: size; display: grid; place-items: center; }
  .stage :global(.body) { width: min(100cqw, 100cqh); height: auto; }
  .bpm { width: 72px; }
  .toasts { position: fixed; bottom: 18px; left: 50%; translate: -50% 0; display: flex; flex-direction: column; gap: 8px; align-items: center; pointer-events: none; z-index: 5; }
  .toasts div { background: #eceef0; color: #15171a; padding: 9px 16px; border-radius: 8px; max-width: 70vw; }
  .toasts .error { background: #ffd3cf; color: #4a0700; }
  @media (max-width: 1080px) { .shell { grid-template-columns: 200px minmax(0, 1fr) 270px; } .status, .meter { display: none; } }
  @media (max-width: 760px) {
    :global(body) { overflow: auto; }
    .shell { height: auto; display: flex; flex-direction: column; } header { flex-wrap: wrap; } main { order: 1; } .right { order: 2; } .left { order: 3; }
    .stage { flex: none; height: 96vw; } aside { border: 0 !important; }
  }
</style>
