<script lang="ts">
  import Icon, { type IconName } from './Icon.svelte';
  import Range from './Range.svelte';
  import { lang, t, tn } from '../core/i18n.svelte';
  import { app } from '../core/app.svelte';
  import { accuracy, timing } from '../core/practice';
  import Grid from './Grid.svelte';
  import Library from './Library.svelte';
  import Panels from './Panels.svelte';
  import Live from './Live.svelte';
  import Settings from './Settings.svelte';
  import UpdateDialog from './UpdateDialog.svelte';
  import ExportDialog from './ExportDialog.svelte';
  import LightsPanel from './LightsPanel.svelte';
  import Timeline from './Timeline.svelte';
  import { keyboard } from '../core/keyboard.svelte';
  import { editor } from '../core/songedit.svelte';
  let saver = $state<HTMLDialogElement>();
  let dialog = $state<HTMLDialogElement>();
  /** Na telefonie widać naraz tylko jedną część okna. */
  let pane = $state<'songs' | 'play' | 'panel'>('play');
  let library = $state(localStorage.getItem('library') !== 'hidden');
  let files = $state(false);
  const VIEWS = $derived({ pads: t('Pads'), song: t('Song'), seq: t('Sequencer'), keys: t('Keys'), mixer: t('Mixer'), games: t('Games') });
  function toggleLibrary(): void { library = !library; localStorage.setItem('library', library ? 'shown' : 'hidden'); }
  let side = $state<'view' | 'lights' | 'live'>('view');
  const tab = $derived(side === 'lights' && app.view !== 'pads' ? 'view' : side);
  $effect(() => { app.lights.open = app.view === 'pads' && tab === 'lights'; });
  $effect(() => { if (app.mode === 'practice') side = 'view'; });
  let toasts: HTMLElement;
  // otwarte okno dialogowe zasłania wszystko poza tym, co pokazano po nim
  $effect(() => { const news = app.toast || app.busy; if (!toasts.matches(':popover-open')) toasts.showPopover(); else if (news && document.querySelector('dialog[open]')) { toasts.hidePopover(); toasts.showPopover(); } });
  let meter = $state(0);
  $effect(() => { const id = setInterval(() => { meter = Math.min(1, app.engine.peak); app.engine.peak *= 0.6; }, 50); return () => clearInterval(id); });
  $effect(() => { document.documentElement.lang = lang(); });
  const time = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const typing = (e: Event) => e.target instanceof HTMLElement && (e.target.matches('input:not([type=range]):not([type=checkbox]), select, textarea') || !!e.target.closest('dialog'));
  /** Same pady na całym ekranie, do grania dotykiem. */
  let full = $state(false);
  async function enterFull(): Promise<void> {
    full = true; pane = 'play'; side = 'view'; app.editing = false;
    if (app.view === 'song') app.view = 'pads';
    try { await document.documentElement.requestFullscreen(); } catch { /* bez zgody przeglądarki pady i tak wypełniają okno */ }
  }
  function leaveFull(): void { full = false; if (document.fullscreenElement) void document.exitFullscreen(); }
  function keydown(e: KeyboardEvent): void {
    keyboard.modifiers(e);
    if (typing(e)) return;
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) app.redo(); else app.undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') { e.preventDefault(); app.redo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const onButton = e.target instanceof HTMLButtonElement;
    app.gesture();
    if (e.code === 'Space') { e.preventDefault(); app.toggleSong(); }
    else if (e.code === 'Escape') { if (full) leaveFull(); else app.stopAll(); }
    else if (e.code === 'Enter' && !onButton) app.toggleRec();
    else { const i = keyboard.press(e.code); if (i >= 0) app.press(i); }
  }
  function keyup(e: KeyboardEvent): void { keyboard.modifiers(e); if (e.code === 'Space' && !typing(e)) e.preventDefault(); const i = keyboard.release(e.code); if (i >= 0) app.release(i); }
  function drop(e: DragEvent): void {
    files = false;
    // plik upuszczony na pad obsłużyła już siatka
    if (e.defaultPrevented) return;
    e.preventDefault();
    const f = [...(e.dataTransfer?.files ?? [])].filter((x) => /\.(zip|uni|midi?|lpad|wav|mp3|ogg|flac|m4a|aac|opus)$/i.test(x.name));
    if (f.length) void app.importFiles(f);
  }
</script>

<svelte:document onfullscreenchange={() => { if (!document.fullscreenElement) full = false; }} />
<svelte:window onkeydown={keydown} onkeyup={keyup} onpointerdown={() => app.gesture()} ondragover={(e) => { e.preventDefault(); files = !!e.dataTransfer?.types.includes('Files'); }} ondragleave={(e) => { if (!e.relatedTarget) files = false; }} ondropcapture={() => (files = false)} ondrop={drop} />
{#snippet action(icon: IconName, text: string, run: () => void, disabled = false)}
  <button class="quiet icon" aria-label={text} title={text} {disabled} onclick={run}><Icon name={icon} /></button>
{/snippet}
<div class="shell" class:wide-stage={!library} class:full data-pane={pane}>
  <header>
    <button class="quiet icon lib" aria-label={t('Song list')} title={t('Song list')} aria-expanded={library} onclick={toggleLibrary}><Icon name="panel" /></button>
    <input class="title" type="text" aria-label={t('Title')} title={t('Title')} value={tn(app.project.title)} onchange={(e) => { const v = e.currentTarget.value; app.edit((p) => { p.title = v; }); }} />
    {@render action('undo', t('Undo'), () => app.undo(), !app.canUndo)}
    {@render action('redo', t('Redo'), () => app.redo(), !app.canRedo)}
    {@render action('save', t('Save to file'), () => saver?.showModal())}
    <span class="grow"></span>
    <span class="status" class:live={app.deviceName} title={t(app.midiStatus)}><i></i><span>{t(app.midiStatus)}</span></span>
    {#if app.lostDevice}{@render action('refresh', t('Reconnect the Launchpad'), () => void app.reconnect())}{/if}
    <div class="vol"><Icon name="volume" /><div><Range aria-label={t('Master volume')} title={t('Master volume')} value={app.fx.volume} oninput={(e) => app.setFx({ volume: e.currentTarget.valueAsNumber })} /><div class="meter" aria-hidden="true"><div style:width="{meter * 100}%" class:hot={meter > 0.95}></div></div></div></div>
    {@render action('settings', t('Settings'), () => dialog?.showModal())}
  </header>

  <aside class="left" class:files><Library onopen={() => (pane = 'play')} /></aside>

  <main>
    <div class="tools">
      <div class="seg views" role="group" aria-label={t('View')}>{#each Object.entries(VIEWS) as [id, name]}<button class:on={app.view === id} aria-pressed={app.view === id} onclick={() => { app.view = id as typeof app.view; side = 'view'; }}>{name}</button>{/each}</div>
      {#if app.view === 'song'}
        <div class="row"><label class="row"><span class="muted">{t('Grid')}</span><select bind:value={editor.snap}><option value={0}>{t('Free')}</option><option value={1}>1/4</option><option value={0.5}>1/8</option><option value={0.25}>1/16</option></select></label>
        {@render action('minus', t('Zoom out'), () => (editor.zoom = editor.zoom < 12 ? 0 : editor.zoom / 1.5))}{@render action('plus', t('Zoom in'), () => (editor.zoom = Math.min(1200, Math.max(30, editor.zoom) * 1.5)))}<button class="quiet" disabled={!editor.zoom} onclick={() => (editor.zoom = 0)}>{t('Whole song')}</button></div>
      {:else if app.view === 'pads' && !app.lights.open}<label class="row edit"><input type="checkbox" role="switch" bind:checked={app.editing} /> {t('Edit silently')}</label>{/if}
      {@render action('expand', t('Full screen pads'), () => void enterFull())}
    </div>
    {#if full}<button class="leave quiet icon" aria-label={t('Exit full screen')} title={t('Exit full screen')} onclick={leaveFull}><Icon name="close" /></button>{/if}
    <div class="stage" style:--size={app.settings.padSize}>{#if app.view === 'song'}<Timeline />{:else}<Grid />{/if}</div>
    <div class="tools foot">
      {#if app.view === 'games'}
        {#if app.game}<strong class="num">{t('Score: {0}', app.gameView.score)}</strong>{#if app.gameView.left !== null}<span class="num">{t('{0} s left', app.gameView.left)}</span>{/if}{#if app.gameView.over}<span>{t('Game over. Press any pad to play again.')}</span>{/if}
        {:else}<span class="muted">{t('Choose a game on the right, or press any pad to start.')}</span>{/if}
      {:else if app.score}
        {const even = $derived(timing(app.score))}
        <strong class="num">{accuracy(app.score)}% {t('accuracy')}</strong><span class="num">{app.score.hits}/{app.score.total}</span><span class="num">{t('Streak {0}', app.score.combo)}</span>{#if even !== null}<span class="num">{t('Timing')} {even}%</span>{/if}<span class="muted">{t('Green: play now. Dimmed: next.')}</span>
      {:else}
        {const loops = $derived(app.running ? t('Stop loops') : t('Start loops'))}
        {const take = $derived(app.take ? t('Finish song') : t('Record song'))}
        {const wav = $derived(app.wavRec ? `${t('Save WAV')} (${time(app.wavTime)})` : t('Record to WAV'))}
        <button class:go={app.running} aria-label={loops} title={loops} onclick={() => app.toggleLoops()}><Icon name="loop" /><span class="txt extra">{loops}</span></button>
        <button class:on={app.metronome} aria-pressed={app.metronome} aria-label={t('Metronome')} title={t('Metronome')} onclick={() => app.toggleMetronome()}><Icon name="metronome" /><span class="txt extra">{t('Metronome')}</span></button>
        <div class="tempo"><label><span class="unit">BPM</span> <input aria-label="BPM" class="bpm num" type="number" min="30" max="300" value={app.project.bpm} onchange={(e) => app.setBpm(e.currentTarget.valueAsNumber)} /></label><button onclick={() => app.tap()}>{t('Tap tempo')}</button></div>
        <button class="rec" class:on={app.take} aria-label={take} title={take} onclick={() => app.toggleTake()}><Icon name={app.take ? 'stop' : 'rec'} /><span class="txt">{take}</span></button>
        <button class="rec" class:on={app.wavRec} aria-label={wav} title={wav} onclick={() => app.toggleWav()}><Icon name={app.wavRec ? 'stop' : 'wave'} /><span class="txt" class:keep={app.wavRec}>{app.wavRec ? time(app.wavTime) : wav}</span></button>
      {/if}
    </div>
  </main>

  <aside class="right">
    <div class="seg wide" role="group"><button class:on={tab === 'view'} aria-pressed={tab === 'view'} onclick={() => (side = 'view')}>{app.view !== 'pads' ? VIEWS[app.view] : app.mode === 'practice' ? t('Learn') : t('Pad')}</button>{#if app.view === 'pads'}<button class:on={tab === 'lights'} aria-pressed={tab === 'lights'} onclick={() => (side = 'lights')}>{t('Lights')}</button>{/if}<button class:on={tab === 'live'} aria-pressed={tab === 'live'} onclick={() => (side = 'live')}>{t('Loops & FX')}</button></div>
    {#if tab === 'view'}<Panels />{:else if tab === 'lights'}<LightsPanel />{:else}<Live />{/if}
  </aside>

  <footer>
    {#if app.playing}{@render play(t('Pause'), 'pause')}{:else}{@render play(t('Play song'), 'play')}{/if}
    <span class="num muted">{time(app.position)}</span>
    <div class="seek"><Range max={app.length || 1} step={0.1} value={app.position} disabled={!app.length} aria-label={t('Song position')} aria-valuetext={time(app.position)} oninput={(e) => app.seek(e.currentTarget.valueAsNumber)} /></div>
    <span class="num muted">{time(app.length)}</span>
    <div class="seg" role="group" aria-label={t('Song mode')}><button class:on={app.mode === 'listen'} aria-pressed={app.mode === 'listen'} onclick={() => app.setMode('listen')}>{t('Listen')}</button><button class:on={app.mode === 'practice'} aria-pressed={app.mode === 'practice'} onclick={() => app.setMode('practice')}>{t('Learn to play')}</button></div>
    {#if app.project.midi && app.project.midi.tracks.length > 1}
      <select class="part" aria-label={t('Track to play on the pads')} value={app.project.midi.play} onchange={(e) => app.setPlayTrack(+e.currentTarget.value)}>{#each app.project.midi.tracks as tr}<option value={tr.id}>{t('I play: {0}', tn(tr.name))}</option>{/each}</select>
    {/if}
    <select aria-label={t('Speed')} title={t('Speed')} value={app.speed} onchange={(e) => app.setSpeed(+e.currentTarget.value)}>{#each [0.25, 0.5, 0.75, 1, 1.25, 1.5] as s}<option value={s}>{s}×</option>{/each}</select>
  </footer>
  <nav>
    {#each [['songs', 'note', t('Songs')], ['play', 'grid', t('Play')], ['panel', 'settings', t('Tools')]] as const as [id, icon, name]}<button class="quiet" class:here={pane === id} aria-current={pane === id ? 'page' : undefined} onclick={() => (pane = id)}><Icon name={icon} />{name}</button>{/each}
  </nav>
</div>
{#snippet play(text: string, icon: IconName)}<button class="play" aria-label={text} title={text} disabled={!app.length} onclick={() => app.toggleSong()}><Icon name={icon} /></button>{/snippet}
<div class="toasts" role="status" popover="manual" bind:this={toasts}>{#if app.busy}<div>{app.busy}</div>{/if}{#if app.toast}<div class:error={app.toast.error}>{app.toast.text}</div>{/if}</div>
<Settings bind:dialog />
<UpdateDialog />
<ExportDialog bind:dialog={saver} />

<style>
  .shell { height: 100%; display: grid; grid-template: auto minmax(0, 1fr) auto / 256px minmax(0, 1fr) 316px; }
  .wide-stage { grid-template-columns: 0 minmax(0, 1fr) 316px; }
  .wide-stage .left { visibility: hidden; padding: 0; border: 0; }
  header, footer { grid-column: 1 / -1; display: flex; align-items: center; gap: 6px; padding: 8px 12px; background: var(--panel); min-width: 0; }
  header { border-bottom: 1px solid var(--line); }
  footer { border-top: 1px solid var(--line); gap: 12px; padding: 9px 16px; }
  .title { font-size: 15px; font-weight: 600; background: none; width: 270px; min-width: 80px; text-overflow: ellipsis; }
  .title:hover { background: var(--raised); }
  .status { display: flex; align-items: center; gap: 8px; color: var(--muted); margin-right: 12px; white-space: nowrap; min-width: 0; }
  .status span { overflow: hidden; text-overflow: ellipsis; }
  .status i { flex: none; width: 8px; height: 8px; border-radius: 50%; border: 2px solid var(--muted); }
  .status.live { color: var(--text); }
  .status.live i { background: var(--green); border-color: var(--green); }
  .vol { display: flex; align-items: center; gap: 8px; color: var(--muted); margin-right: 6px; }
  .vol > div { width: 104px; position: relative; display: flex; }
  .meter { position: absolute; left: 0; right: 0; bottom: -1px; height: 3px; border-radius: 2px; overflow: hidden; pointer-events: none; }
  .meter div { height: 100%; background: var(--green); }
  .meter .hot { background: var(--red); }
  aside { background: var(--panel); padding: 12px; display: flex; flex-direction: column; gap: 12px; min-height: 0; min-width: 0; overflow-y: auto; }
  .left { overflow: hidden; border-right: 1px solid var(--line); }
  .left.files { box-shadow: inset 0 0 0 2px var(--amber); }
  .right { border-left: 1px solid var(--line); gap: 12px; }
  main { container-type: inline-size; display: flex; flex-direction: column; min-height: 0; min-width: 0; gap: 10px; padding: 10px 16px; }
  .tools { display: flex; align-items: center; justify-content: center; gap: 8px 16px; flex-wrap: wrap; min-height: 36px; }
  .foot { gap: 8px; }
  .edit { gap: 9px; cursor: pointer; }
  .tempo { display: flex; align-items: center; background: var(--raised); border-radius: var(--r); }
  .tempo label { color: var(--muted); padding-left: 11px; }
  .tempo button { border-radius: 0 var(--r) var(--r) 0; border-left: 1px solid var(--line); }
  .bpm { width: 58px; padding: 5px 6px; color: var(--text); appearance: textfield; }
  .bpm::-webkit-inner-spin-button { display: none; }
  .stage { flex: 1; min-height: 0; container-type: size; display: grid; place-items: center; }
  .stage :global(.body) { width: calc(min(100cqw, 100cqh) * var(--size)); height: auto; }
  .play { flex: none; width: 42px; height: 42px; padding: 0; border-radius: 50%; background: var(--text); color: #111316; font-size: 16px; }
  .play:hover:not(:disabled) { background: #fff !important; }
  .seek { flex: 1; min-width: 80px; display: flex; }
  .part { max-width: 210px; }
  nav { display: none; }
  .toasts { position: fixed; inset: 8px auto auto 50%; margin: 0; padding: 0; border: 0; background: none; overflow: visible; translate: -50% 0; display: flex; flex-direction: column; gap: 8px; align-items: center; pointer-events: none; z-index: 5; width: max-content; max-width: min(560px, 92vw); }
  .toasts div { background: var(--text); color: #15171a; padding: 10px 16px; border-radius: 10px; box-shadow: 0 6px 24px rgb(0 0 0 / 0.45); }
  .toasts .error { background: #ffd3cf; color: #4a0700; }
  .shell.full { display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); }
  .full header, .full footer, .full aside, .full nav, .full .tools { display: none; }
  .full main { padding: 8px; }
  .leave { position: fixed; top: 10px; right: 10px; z-index: 2; width: 48px; height: 48px; background: var(--raised); }
  @container (max-width: 600px) { .views { flex-wrap: wrap; justify-content: center; } .views button { flex: 1 1 30%; } }
  @container (max-width: 960px) { .extra { display: none; } }
  @container (max-width: 715px) { .txt:not(.keep) { display: none; } }
  @container (max-width: 440px) { .foot { gap: 6px; } .unit { display: none; } }
  @media (max-width: 1120px) { .shell { grid-template-columns: 216px minmax(0, 1fr) 280px; } .wide-stage { grid-template-columns: 0 minmax(0, 1fr) 280px; } .status span { max-width: 160px; } }
  @media (max-width: 760px) {
    .shell { display: flex; flex-direction: column; }
    .lib, .status span, main, .left, .right { display: none; }
    .title { flex: 1; width: 0; } header .grow { display: none; } .vol > div { width: 64px; }
    [data-pane='play'] main, [data-pane='songs'] .left, [data-pane='panel'] .right { display: flex; flex: 1; border: 0; visibility: visible; padding: 12px; }
    footer { flex-wrap: wrap; gap: 8px; padding: 8px 12px; } .seek { min-width: calc(100% - 160px); } footer .seg { flex: 1; } footer .seg button { flex: 1; } .part { flex: 1; min-width: 0; }
    .full[data-pane='play'] main { padding: 8px; } .shell:not(.full) nav { display: flex; } nav { background: var(--panel); border-top: 1px solid var(--line); padding: 4px 8px calc(4px + env(safe-area-inset-bottom)); }
    nav button { flex: 1; flex-direction: column; gap: 2px; font-size: 12px; min-height: 50px; }
    nav .here { color: var(--amber); }
  }
</style>
