<script lang="ts">
  import { t, tn } from '../core/i18n.svelte';
  import { onMount } from 'svelte';
  import { app } from '../core/app.svelte';
  import { FLASH } from '../midi/launchpad';
  import { padKey } from '../core/types';

  const TOP = $derived(['▶', '●', '⏭', '■', t('Pads'), t('Seq.'), t('Keyb.'), t('Mix')]);
  const TOP_NAMES = $derived([t('Play or pause song'), t('Record loop'), t('Next song'), t('Stop everything'), t('Pad view'), t('Sequencer view'), t('Keys view'), t('Mixer view')]);
  let cells: HTMLElement[] = [];
  let over = $state('');
  const held = new Map<number, number>();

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
        cells[i].style.background = v ? `rgb(${(r / n) * k} ${(g / n) * k} ${(b / n) * k})` : '';
        cells[i].style.boxShadow = lum > 0.6 ? `0 0 18px rgb(${r} ${g} ${b} / 0.55)` : '';
        cells[i].style.color = v && (0.3 * r + 0.59 * g + 0.11 * b) / n * k > 95 ? '#0b0c0d' : '';
      }
      id = requestAnimationFrame(draw);
    };
    id = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(id);
  });

  function side(r: number): string {
    if (app.view === 'pads') return 'ABCDEFGH'[r];
    if (app.view === 'keys') return [t('Pno'), 'E-P', t('Org'), t('Str'), t('Bass'), 'Lead', t('Pluck'), t('Bell')][r];
    if (app.view === 'mixer') return 'M' + (r + 1);
    return r < 4 ? `${r * 8 + 1}–${r * 8 + 8}` : 'P' + (r - 3);
  }
  const sideName = (r: number) => app.view === 'pads' ? t('Page {0}', 'ABCDEFGH'[r]) : app.view === 'mixer' ? t('Mute channel {0}', r + 1) : app.view === 'keys' ? t('Sound {0}', r + 1) : r < 4 ? t('Steps {0}', side(r)) : t('Pattern {0}', r - 3);
  function text(i: number): string {
    const r = Math.floor(i / 9) - 1, c = i % 9;
    if (r < 0) return TOP[c];
    if (c === 8) return side(r);
    if (app.view === 'pads') return tn(app.project.pads[padKey(app.page, r, c)]?.name ?? '');
    if (app.view === 'keys') return tn(app.noteLabel(r, c));
    if (app.view === 'mixer') return r === 7 ? String(c + 1) : '';
    return '';
  }
  const padOf = (i: number) => (app.view === 'pads' && i >= 9 && i % 9 < 8 ? padKey(app.page, Math.floor(i / 9) - 1, i % 9) : null);
  const label = (i: number) => (i < 9 ? TOP_NAMES[i] : i % 9 === 8 ? sideName(Math.floor(i / 9) - 1) : `Pad ${Math.floor(i / 9)}, ${(i % 9) + 1}${text(i) ? ': ' + text(i) : ''}`);

  function down(e: PointerEvent, i: number): void {
    if (e.button !== 0) return;
    app.gesture();
    const k = padOf(i);
    if (k && app.editing) { app.selected = k; return; }
    held.set(e.pointerId, i);
    app.press(i);
  }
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
<div class="body" role="group" aria-label="Launchpad">
  {#each Array(81) as _, i}
    {#if i === 8}<div class="logo" class:live={app.deviceName}></div>
    {:else}
      {const k = $derived(padOf(i))}
      <button
        bind:this={cells[i]} class="cell" class:round={i < 9 || i % 9 === 8} class:sel={k && app.editing && app.selected === k} class:over={k && over === k}
        aria-label={label(i)} title={i < 9 || i % 9 === 8 ? label(i) : undefined}
        draggable={!!k && app.editing && !!app.project.pads[k]}
        onpointerdown={(e) => down(e, i)}
        onkeydown={(e) => { if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); if (k && app.editing) app.selected = k; else { app.gesture(); app.press(i); } } }}
        onkeyup={(e) => { if (e.key === 'Enter') app.release(i); }}
        ondragstart={(e) => { if (k) e.dataTransfer?.setData('text/x-pad', k); }}
        ondragover={(e) => { if (k) { e.preventDefault(); over = k; } }} ondragleave={() => (over = '')} ondrop={(e) => drop(e, i)}
      ><span>{text(i)}</span></button>
    {/if}
  {/each}
</div>

<style>
  .body { display: grid; grid-template: repeat(9, minmax(0, 1fr)) / repeat(9, minmax(0, 1fr)); gap: 1.3%; aspect-ratio: 1; height: 100%; max-width: 100%; margin: auto; padding: 2.4%; background: #0c0d0f; border-radius: 14px; touch-action: none; user-select: none; }
  .cell { min-height: 0; min-width: 0; padding: 3px; border: 0; border-radius: 5px; background: #2a2d31; color: #c4cad1; overflow: hidden; font-size: 11px; line-height: 1.15; display: grid; place-items: center; text-align: center; }
  .cell span { max-width: 100%; max-height: 100%; overflow: hidden; overflow-wrap: anywhere; white-space: normal; pointer-events: none; }
  .round { border-radius: 50%; width: 80%; aspect-ratio: 1; place-self: center; padding: 0; font-weight: 600; font-size: 10.5px; }
  .cell:active { transform: scale(0.96); }
  .sel { outline: 3px solid #fff; outline-offset: 1px; }
  .over { outline: 3px dashed var(--amber); }
  .logo { width: 30%; aspect-ratio: 1; place-self: center; border-radius: 50%; background: #2a2d31; }
  .logo.live { background: var(--green); }
</style>
