<script lang="ts">
  import Icon from './Icon.svelte';
  import Range from './Range.svelte';
  import { letter, t, tn } from '../core/i18n.svelte';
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
      const tr = p.seq.tracks[i];
      if (v.startsWith('kit:')) { tr.sound = { kind: 'sample', id: v }; tr.name = KIT_NAMES[v.slice(4) as (typeof KIT)[number]]; }
      else { const pad = p.pads[v]; tr.sound = $state.snapshot(pad.sounds[0]) as PadSound; tr.name = pad.name || 'Pad'; }
    });
  }
  const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const setCh = (i: number, k: 'volume' | 'delay' | 'reverb', v: number, first: boolean) => app.edit((p) => { p.channels[i][k] = v; }, first);
  let ch = $state(0);
</script>

{#if app.view === 'pads'}
  <PadPanel />
{:else if app.view === 'seq'}
  <div class="row">
    <button class:go={app.seqOn} onclick={() => { app.gesture(); app.toggleSeq(); }}><Icon name={app.seqOn ? 'stop' : 'play'} />{app.seqOn ? t('Stop') : t('Run')}</button>
    <button onclick={() => app.edit((p) => p.seq.patterns[app.pattern].forEach((r) => r.fill(false)))}>{t('Clear pattern')}</button>
  </div>
  <div class="row"><span>{t('Pattern')}</span><div class="seg" role="group" aria-label={t('Pattern')}>{#each Array(4) as _, i}<button class:on={app.pattern === i} aria-pressed={app.pattern === i} onclick={() => (app.pattern = i)}>{i + 1}</button>{/each}</div>
    <button onclick={() => { const to = (app.pattern + 1) % 4; app.edit((p) => { p.seq.patterns[to] = $state.snapshot(p.seq.patterns[app.pattern]) as boolean[][]; }); app.pattern = to; }}>{t('Copy to next')}</button></div>
  <label class="field"><span>{t('Length')}</span><select value={app.project.seq.steps} onchange={(e) => { const v = +e.currentTarget.value; app.edit((p) => { p.seq.steps = v; }); app.seqPage = Math.min(app.seqPage, v / 8 - 1); }}>{#each [8, 16, 24, 32] as n}<option value={n}>{t('{0} steps', n)}</option>{/each}</select></label>
  <Slider label={t('Swing')} value={app.project.seq.swing} oninput={(v, f) => app.edit((p) => { p.seq.swing = v; }, f)} />
  <h3 class="divided">{t('Tracks')}</h3>
  {#each app.project.seq.tracks as tr, i}
    <div class="track"><span class="num muted">{i + 1}</span>
      <select aria-label={t('Sound of track {0}', i + 1)} value={tr.sound.kind === 'sample' && tr.sound.id.startsWith('kit:') ? tr.sound.id : pads.find(([, p]) => same(p.sounds[0], tr.sound))?.[0] ?? ''} onchange={(e) => track(i, e.currentTarget.value)}>
        <option value="" disabled>{tn(tr.name)}</option>
        <optgroup label={t('Drums')}>{#each KIT as d}<option value="kit:{d}">{t(KIT_NAMES[d])}</option>{/each}</optgroup>
        <optgroup label={t('Sounds from pads')}>{#each pads as [k, p]}<option value={k}>{String.fromCharCode(65 + parseKey(k)[0])}: {tn(p.name) || t('Pad')}</option>{/each}</optgroup>
      </select>
      <Range max={1.2} aria-label={t('Volume of track {0}', i + 1)} value={tr.volume} oninput={(e) => { const v = e.currentTarget.valueAsNumber; app.edit((p) => { p.seq.tracks[i].volume = v; }, false); }} /></div>
  {/each}
{:else if app.view === 'keys'}
  <p class="muted">{t('Each pad is a note of the chosen scale. Amber pads are the root note.')}</p>
  <label class="field"><span>{t('Timbre')}</span><select bind:value={app.inst}>{#each INSTRUMENTS as _, i}<option value={i}>{t(INST_NAMES[i])}</option>{/each}</select></label>
  <label class="field"><span>{t('Key')}</span><select bind:value={app.root}>{#each NOTES as n, i}<option value={i}>{letter(n)}</option>{/each}</select></label>
  <label class="field"><span>{t('Scale')}</span><select bind:value={app.scaleId}>{#each Object.entries(SCALES) as [id, s]}<option value={id}>{t(s.name)}</option>{/each}</select></label>
  <Slider label={t('Octave')} value={app.octave} min={1} max={6} step={1} show={String(app.octave)} oninput={(v) => (app.octave = v)} />
{:else}
  <div class="mix">
    {#each app.project.channels as c, i}
      <button class="quiet name" class:sel={ch === i} aria-pressed={ch === i} onclick={() => (ch = i)}><span class="cut">{i + 1}. {tn(c.name)}</span></button>
      <Range aria-label={t('Volume: {0}', tn(c.name))} value={c.volume} oninput={(e) => setCh(i, 'volume', e.currentTarget.valueAsNumber, false)} />
      <button class="icon" class:on={c.mute} aria-pressed={c.mute} title={t('Mute {0}', tn(c.name))} aria-label={t('Mute {0}', tn(c.name))} onclick={() => app.edit((p) => { p.channels[i].mute = !p.channels[i].mute; }, false)}>M</button>
    {/each}
  </div>
  <h3 class="divided">{tn(app.project.channels[ch].name)}</h3>
  <label class="field"><span>{t('Name')}</span><input type="text" value={tn(app.project.channels[ch].name)} onchange={(e) => { const v = e.currentTarget.value; app.edit((p) => { p.channels[ch].name = v; }); }} /></label>
  <Slider label={t('Echo')} value={app.project.channels[ch].delay} oninput={(v, f) => setCh(ch, 'delay', v, f)} />
  <Slider label={t('Reverb')} value={app.project.channels[ch].reverb} oninput={(v, f) => setCh(ch, 'reverb', v, f)} />
{/if}

<style>
  .track { display: grid; grid-template-columns: 14px 1fr 80px; gap: 8px; align-items: center; }
  .track select { min-width: 0; }
  .mix { display: grid; grid-template-columns: 110px 1fr auto; gap: 4px 8px; align-items: center; }
  .name { justify-content: start; padding: 5px 7px; min-width: 0; }
  .name.sel { color: var(--text); background: var(--raised); }
</style>
