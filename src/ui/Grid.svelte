<script lang="ts">
  import { GAME_ORDER } from '../core/games';
  import Icon from './Icon.svelte';
  import { t, tn } from '../core/i18n.svelte';
  import { onMount } from 'svelte';
  import { app } from '../core/app.svelte';
  import { keyboard } from '../core/keyboard.svelte';
  import { FLASH } from '../midi/launchpad';
  import { padKey } from '../core/types';

  const TOP = $derived(['', '', '', '', t('Pads'), t('Seq.'), t('Keyb.'), t('Mix')]);
  const TOP_NAMES = $derived([t('Play or pause song'), t('Record loop'), t('Next song'), t('Stop everything'), t('Pad view'), t('Sequencer view'), t('Keys view'), t('Mixer view')]);
  const TOP_ICONS = ['play', 'rec', 'next', 'stop'] as const;
  let cells: HTMLElement[] = [];
  /** Tabulator zatrzymuje się na siatce raz, dalej prowadzą strzałki. */
  let focus = $state(72);
  function arrow(e: KeyboardEvent, i: number): void {
    const step = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const to = i + step;
    if (to < 0 || to > 80 || to === 8 || (Math.abs(step) === 1 && Math.floor(to / 9) !== Math.floor(i / 9))) return;
    cells[to].focus();
  }
  let over = $state('');
  const held = new Map<number, number>();

  /** Czarny czy biały napis: próg równego kontrastu według WCAG. */
  const linear = (x: number) => (x / 255 <= 0.04045 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4);
  const light = (r: number, g: number, b: number) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b) > 0.179;

  onMount(() => {
    const last = new Int32Array(81).fill(-1);
    let id = 0;
    const draw = (ms: number) => {
      for (let i = 0; i < 81; i++) {
        let v = app.frame[i];
        if (v & FLASH) v = ms % 400 < 200 ? v & 0xffffff : 0;
        if (v === last[i] || !cells[i]) continue;
        last[i] = v;
        const r = (v >> 16) & 255, g = (v >> 8) & 255, b = v & 255;
        const lum = Math.max(r, g, b) / 255;
        // Na ekranie ciemne diody rozjaśniamy, żeby kolor pada był czytelny.
        const k = v ? 0.45 + 0.55 * lum : 0;
        const n = lum || 1;
        cells[i].style.backgroundColor = v ? `rgb(${(r / n) * k} ${(g / n) * k} ${(b / n) * k})` : '';
        cells[i].style.setProperty('--glow', lum > 0.6 ? `rgb(${r} ${g} ${b} / 0.55)` : 'transparent');
        cells[i].style.color = v && light((r / n) * k, (g / n) * k, (b / n) * k) ? '#0b0c0d' : v ? '#fff' : '';
      }
      id = requestAnimationFrame(draw);
    };
    id = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(id);
  });

  function side(r: number): string {
    if (app.view === 'games') return GAME_ORDER[r] ? `${r + 1}` : '';
    if (app.view === 'pads') return 'ABCDEFGH'[r];
    if (app.view === 'keys') return [t('Pno'), 'E-P', t('Org'), t('Str'), t('Bass'), 'Lead', t('Pluck'), t('Bell')][r];
    if (app.view === 'mixer') return 'M' + (r + 1);
    return r < 4 ? `${r * 8 + 1}–${r * 8 + 8}` : 'P' + (r - 3);
  }
  const sideName = (r: number) => app.view === 'games' ? [t('Memory'), t('Catch the light'), t('Lights out'), t('Jumper'), t('Falling blocks'), t('Ping-pong'), t('Snake')][r] ?? '–' : app.view === 'pads' ? t('Page {0}', 'ABCDEFGH'[r]) : app.view === 'mixer' ? t('Mute channel {0}', r + 1) : app.view === 'keys' ? t('Sound {0}', r + 1) : r < 4 ? t('Steps {0}', side(r)) : t('Pattern {0}', r - 3);
  /** W trakcie malowania i gry napisy tylko by przeszkadzały. */
  const bare = $derived(app.view === 'games' || (app.painting && app.lights.mode === 'paint'));
  function text(i: number): string {
    if (bare && i >= 9 && (i % 9 < 8 || app.view !== 'games')) return '';
    const r = Math.floor(i / 9) - 1, c = i % 9;
    if (r < 0) return TOP[c];
    if (c === 8) return side(r);
    if (app.view === 'pads') return tn(app.project.pads[padKey(app.page, r, c)]?.name ?? '');
    if (app.view === 'keys') return tn(app.noteLabel(r, c));
    if (app.view === 'mixer') return r === 7 ? tn(app.project.channels[c].name) : '';
    return c === 0 ? tn(app.project.seq.tracks[r].name) : '';
  }
  const padOf = (i: number) => (app.view === 'pads' && i >= 9 && i % 9 < 8 ? padKey(app.page, Math.floor(i / 9) - 1, i % 9) : null);
  const label = (i: number) => (i < 9 ? TOP_NAMES[i] : i % 9 === 8 ? sideName(Math.floor(i / 9) - 1) : `Pad ${Math.floor(i / 9)}, ${(i % 9) + 1}${text(i) ? ': ' + text(i) : ''}`);

  function down(e: PointerEvent, i: number): void {
    if (e.button !== 0) return;
    app.gesture();
    const k = padOf(i);
    if (k && app.editing && !app.painting) { app.selected = k; return; }
    held.set(e.pointerId, i);
    // palec też ma móc przeciągać po padach
    if (app.painting) (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    app.press(i);
  }
  function drag(e: PointerEvent, i: number): void { if (held.has(e.pointerId) && held.get(e.pointerId) !== i && app.painting && app.lights.mode === 'paint') app.lights.paint(i, false); }
  function up(e: PointerEvent): void {
    const i = held.get(e.pointerId);
    if (i !== undefined) { held.delete(e.pointerId); app.release(i); }
  }
  function drop(e: DragEvent, i: number): void {
    e.preventDefault(); over = '';
    const k = padOf(i), dt = e.dataTransfer;
    if (!k || !dt) return;
    const from = dt.getData('text/x-pad');
    if (from) app.swapPads(from, k, e.ctrlKey || e.altKey);
    else if (dt.files.length) void app.dropFiles(k, [...dt.files]);
  }
</script>

<svelte:window onpointerup={up} onpointercancel={up} />
<!-- Długie przytrzymanie palcem otwierałoby menu zamiast grać. -->
<div class="body {app.settings.skin}" role="group" aria-label="Launchpad" oncontextmenu={(e) => e.preventDefault()}>
  {#each Array(81) as _, i}
    {#if i === 8}<div class="logo" class:live={app.deviceName}></div>
    {:else}
      {const k = $derived(padOf(i))}
      <button
        bind:this={cells[i]} class="cell" class:round={i < 9 || i % 9 === 8} class:sel={k && (app.editing || (app.painting && app.lights.mode === 'pick')) && app.selected === k} class:over={k && over === k}
        aria-label={label(i)} title={i < 9 || i % 9 === 8 ? label(i) : undefined}
        draggable={!!k && app.editing && !app.painting && !!app.project.pads[k]}
        onpointerdown={(e) => down(e, i)} onpointerenter={(e) => drag(e, i)}
        tabindex={focus === i ? 0 : -1} onfocus={() => (focus = i)}
        onkeydown={(e) => { arrow(e, i); if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); if (k && app.editing && !app.painting) app.selected = k; else { app.gesture(); app.press(i); } } }}
        onkeyup={(e) => { if (e.key === 'Enter') app.release(i); }}
        ondragstart={(e) => { if (k) e.dataTransfer?.setData('text/x-pad', k); }}
        ondragover={(e) => { if (k) { e.preventDefault(); over = k; } }} ondragleave={() => (over = '')} ondrop={(e) => drop(e, i)}
      >{#if i < 4 && !(app.painting && app.lights.mode === 'paint')}<Icon name={TOP_ICONS[i]} />{:else}<span>{text(i)}</span>{/if}{#if app.settings.keyLabels && keyboard.label(i)}<kbd aria-hidden="true">{keyboard.label(i)}</kbd>{/if}</button>
    {/if}
  {/each}
</div>

<style>
  .body { display: grid; grid-template: repeat(9, minmax(0, 1fr)) / repeat(9, minmax(0, 1fr)); gap: 1.3%; aspect-ratio: 1; height: 100%; max-width: 100%; margin: auto; padding: 2.4%; background: #08090a; border-radius: 16px; font-size: clamp(8px, 1.75cqmin, 13px); touch-action: none; user-select: none; }
  .cell { min-height: 0; min-width: 0; padding: 3px; border: 0; border-radius: 9%; background: #26292e; color: #c4cad1; overflow: hidden; font-size: inherit; font-weight: 500; transition: none; line-height: 1.15; display: grid; place-items: center; text-align: center; position: relative; }
  kbd { position: absolute; left: 6%; top: 5%; font: inherit; font-weight: 700; font-size: 0.85em; line-height: 1.25; min-width: 1.6em; padding: 0 3px; border-radius: 4px; background: rgb(0 0 0 / 0.65); color: #fff; pointer-events: none; }
  .cell span { max-width: 100%; max-height: 100%; overflow: hidden; overflow-wrap: break-word; white-space: normal; pointer-events: none; }
  .round { border-radius: 50%; width: 80%; aspect-ratio: 1; place-self: center; padding: 0; font-weight: 600; font-size: 0.93em; }
  .cell:active { transform: scale(0.96); }
  .matte .cell { background-image: linear-gradient(rgb(255 255 255 / 0.08), rgb(0 0 0 / 0.14)); box-shadow: 0 0 18px var(--glow, transparent), inset 0 1px 0 rgb(255 255 255 / 0.12), inset 0 -2px 3px rgb(0 0 0 / 0.25); }
  .glass .cell { background-image: linear-gradient(170deg, rgb(255 255 255 / 0.5), rgb(255 255 255 / 0.12) 34%, transparent 35%), radial-gradient(circle at 50% 110%, rgb(255 255 255 / 0.28), transparent 60%); box-shadow: 0 0 22px var(--glow, transparent), inset 0 0 0 1px rgb(255 255 255 / 0.3), inset 0 -6px 12px rgb(0 0 0 / 0.22); border-radius: 14%; }
  .glass .round { border-radius: 50%; }
  .flat .cell { border-radius: 4%; } .flat .round { border-radius: 50%; }
  .sel { outline: 3px solid #fff; outline-offset: 1px; }
  .over { outline: 3px dashed var(--amber); }
  .logo { width: 30%; aspect-ratio: 1; place-self: center; border-radius: 50%; background: #2a2d31; }
  .logo.live { background: var(--green); }
</style>
