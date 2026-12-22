<script lang="ts">
  import { app, SCALES } from '../core/app.svelte';
  import { INST_NAMES } from './names';
  import { INSTRUMENTS } from '../engine/protocol';
  import { KIT, KIT_NAMES } from '../engine/drums';
  import { parseKey, type PadSound } from '../core/types';
  import Slider from './Slider.svelte';
  import PadPanel from './PadPanel.svelte';
  const pads = $derived(Object.entries(app.project.pads).filter(([, p]) => p.sounds.length));
  const same = (a: PadSound, b: PadSound) => JSON.stringify(a) === JSON.stringify(b);
  function track(i: number, v: string): void {
    app.edit((p) => {
      const t = p.seq.tracks[i];
      if (v.startsWith('kit:')) { t.sound = { kind: 'sample', id: v }; t.name = KIT_NAMES[v.slice(4) as (typeof KIT)[number]]; }
      else { const pad = p.pads[v]; t.sound = $state.snapshot(pad.sounds[0]) as PadSound; t.name = pad.name || 'Pad'; }
    });
  }
  const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'H'];
  const setCh = (i: number, k: 'volume' | 'delay' | 'reverb', v: number, first: boolean) => app.edit((p) => { p.channels[i][k] = v; }, first);
  let ch = $state(0);
</script>

{#if app.view === 'pads'}
  <h2>Pad</h2>
  <PadPanel />
{:else if app.view === 'seq'}
  <h2>Sekwencer</h2>
  <div class="row">
    <button class:go={app.seqOn} onclick={() => { app.gesture(); app.toggleSeq(); }}>{app.seqOn ? 'Zatrzymaj' : 'Uruchom'}</button>
    <button onclick={() => app.edit((p) => p.seq.patterns[app.pattern].forEach((r) => r.fill(false)))}>Wyczyść wzór</button>
  </div>
  <div class="row"><span>Wzór</span><div class="seg">{#each Array(4) as _, i}<button class:on={app.pattern === i} onclick={() => (app.pattern = i)}>{i + 1}</button>{/each}</div>
    <button onclick={() => { const to = (app.pattern + 1) % 4; app.edit((p) => { p.seq.patterns[to] = $state.snapshot(p.seq.patterns[app.pattern]) as boolean[][]; }); app.pattern = to; }}>Kopiuj do następnego</button></div>
  <label class="field"><span>Długość</span><select value={app.project.seq.steps} onchange={(e) => { const v = +e.currentTarget.value; app.edit((p) => { p.seq.steps = v; }); app.seqPage = Math.min(app.seqPage, v / 8 - 1); }}>{#each [8, 16, 24, 32] as n}<option value={n}>{n} kroków</option>{/each}</select></label>
  <Slider label="Swing" value={app.project.seq.swing} oninput={(v, f) => app.edit((p) => { p.seq.swing = v; }, f)} />
  <h3>Ścieżki</h3>
  {#each app.project.seq.tracks as t, i}
    <div class="track"><span class="num muted">{i + 1}</span>
      <select aria-label="Dźwięk ścieżki {i + 1}" value={t.sound.kind === 'sample' && t.sound.id.startsWith('kit:') ? t.sound.id : pads.find(([, p]) => same(p.sounds[0], t.sound))?.[0] ?? ''} onchange={(e) => track(i, e.currentTarget.value)}>
        <option value="" disabled>{t.name}</option>
        <optgroup label="Perkusja">{#each KIT as d}<option value="kit:{d}">{KIT_NAMES[d]}</option>{/each}</optgroup>
        <optgroup label="Dźwięki z padów">{#each pads as [k, p]}<option value={k}>{String.fromCharCode(65 + parseKey(k)[0])}: {p.name || 'Pad'}</option>{/each}</optgroup>
      </select>
      <input type="range" min="0" max="1.2" step="0.01" aria-label="Głośność ścieżki {i + 1}" value={t.volume} oninput={(e) => { const v = e.currentTarget.valueAsNumber; app.edit((p) => { p.seq.tracks[i].volume = v; }, false); }} /></div>
  {/each}
{:else if app.view === 'keys'}
  <h2>Klawisze</h2>
  <p class="muted">Każdy pad to nuta z wybranej skali. Bursztynowe pady to dźwięk podstawowy.</p>
  <label class="field"><span>Brzmienie</span><select bind:value={app.inst}>{#each INSTRUMENTS as _, i}<option value={i}>{INST_NAMES[i]}</option>{/each}</select></label>
  <label class="field"><span>Tonacja</span><select bind:value={app.root}>{#each NOTES as n, i}<option value={i}>{n}</option>{/each}</select></label>
  <label class="field"><span>Skala</span><select bind:value={app.scaleId}>{#each Object.entries(SCALES) as [id, s]}<option value={id}>{s.name}</option>{/each}</select></label>
  <Slider label="Oktawa" value={app.octave} min={1} max={6} step={1} show={String(app.octave)} oninput={(v) => (app.octave = v)} />
{:else}
  <h2>Mikser</h2>
  <div class="mix">
    {#each app.project.channels as c, i}
      <button class="quiet name cut" class:sel={ch === i} onclick={() => (ch = i)}>{i + 1}. {c.name}</button>
      <input type="range" min="0" max="1" step="0.01" aria-label="Głośność: {c.name}" value={c.volume} oninput={(e) => setCh(i, 'volume', e.currentTarget.valueAsNumber, false)} />
      <button class:on={c.mute} aria-pressed={c.mute} aria-label="Wycisz {c.name}" onclick={() => app.edit((p) => { p.channels[i].mute = !p.channels[i].mute; }, false)}>M</button>
    {/each}
  </div>
  <h3>{app.project.channels[ch].name}</h3>
  <label class="field"><span>Nazwa</span><input type="text" value={app.project.channels[ch].name} onchange={(e) => { const v = e.currentTarget.value; app.edit((p) => { p.channels[ch].name = v; }); }} /></label>
  <Slider label="Echo" value={app.project.channels[ch].delay} oninput={(v, f) => setCh(ch, 'delay', v, f)} />
  <Slider label="Pogłos" value={app.project.channels[ch].reverb} oninput={(v, f) => setCh(ch, 'reverb', v, f)} />
{/if}

<style>
  .track { display: grid; grid-template-columns: 14px 1fr 80px; gap: 8px; align-items: center; }
  .track select { min-width: 0; }
  .mix { display: grid; grid-template-columns: 110px 1fr auto; gap: 4px 8px; align-items: center; }
  .name { text-align: left; padding: 5px 6px; }
  .name.sel { color: var(--text); background: var(--raised); }
</style>
