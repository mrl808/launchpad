<script lang="ts">
  import Icon from './Icon.svelte';
  import { message, t, tn } from '../core/i18n.svelte';
  import { app } from '../core/app.svelte';
  import type { Instrument } from '../engine/protocol';
  import { KIT, KIT_NAMES } from '../engine/drums';
  import { ACOUSTIC, spare } from '../engine/instruments';
  import { findHits } from '../core/analyze';
  import { analyze } from '../core/background';
  import { noteName } from '../core/midi';
  import { newPad, parseKey, type Pad, type PadMode, type PadSound } from '../core/types';
  import Slider from './Slider.svelte';
  import Wave from './Wave.svelte';
  let file = $state<HTMLInputElement>()!;
  let mic = $state<MediaRecorder | null>(null);
  let line = $state(false);
  let clip = $state.raw<Pad | null>(null);
  let lineKey = '';
  const key = $derived(app.selected);
  const pad = $derived(key ? app.project.pads[key] : undefined);
  const snd = $derived(pad?.sounds[0]);
  const wave = $derived.by(() => { void app.busy; return snd?.kind === 'sample' ? app.engine.get(snd.id) : undefined; });
  const where = $derived.by(() => { if (!key) return ''; const [p, r, c] = parseKey(key); return t('Page {0}, row {1}, column {2}', String.fromCharCode(65 + p), r + 1, c + 1); });
  const set = (p: Partial<Pad>, undo = true) => { if (key) app.editPad(key, p, undo); };
  function source(v: string): void {
    const k = v.slice(0, 3), id = v.slice(4);
    const old = snd?.kind === 'synth' ? snd.note : 60;
    const s: PadSound = k === 'kit' ? { kind: 'sample', id: v } : { kind: 'synth', inst: id as Instrument, note: old };
    set({ sounds: [s], start: 0, end: 1, mode: k === 'kit' ? 'oneshot' : 'hold', name: k === 'kit' ? KIT_NAMES[spare(v).slice(4) as (typeof KIT)[number]] : noteName(old) });
  }
  async function slice(n: number): Promise<void> {
    if (!wave || !pad || !key) return;
    const target = key, id = snd?.kind === 'sample' ? snd.id : '';
    const { start, end } = pad, long = wave.l.length / wave.rate;
    let at = Array.from({ length: n }, (_, i) => start + ((end - start) * i) / n);
    if (!n) {
      try { at = findHits((await analyze(wave)).env); } catch (e) { app.say(message(e), true); return; }
      if (key !== target || snd?.kind !== 'sample' || snd.id !== id) return; // w tym czasie wybrano inny pad
      at = at.map((s) => s / long).filter((x) => x > start + 0.03 / long && x < end - 0.03 / long);
      // pierwszy kawałek zaczyna się tam, gdzie zaznaczenie
      if (!at.length || at[0] - start > 0.08 / long) at.unshift(start);
    }
    app.slicePad(target, at, end);
  }
  /** Krótka pętla ma zwykle 2, 4, 8… uderzeń; dłuższe nagranie trzeba zmierzyć. */
  async function guess(): Promise<number> {
    const long = wave!.l.length / wave!.rate;
    if (long > 20) return (await analyze(wave!)).tempo.bpm;
    let bpm = 60 / long;
    while (bpm < 80) bpm *= 2;
    return Math.min(300, Math.round(bpm * 10) / 10);
  }
  async function match(box: HTMLInputElement): Promise<void> {
    const target = key, id = snd?.kind === 'sample' ? snd.id : '';
    let bpm: number | undefined;
    try { bpm = box.checked ? await guess() : undefined; } catch (e) { box.checked = !box.checked; app.say(message(e), true); return; }
    if (key !== target || !pad || snd?.kind !== 'sample' || snd.id !== id) return;
    set({ sounds: [{ ...snd, bpm }, ...pad.sounds.slice(1)] });
  }
  async function record(): Promise<void> {
    if (mic) { mic.stop(); return; }
    const target = key!, o = app.settings.output;
    if (o.api !== 'web' && o.input >= 0) {
      // wejście karty: ten sam sterownik ASIO, który odtwarza dźwięk
      if (line) { line = false; await app.finishInput(lineKey, t('Recording')); return; }
      try { await app.engine.startInput(); line = true; lineKey = target; } catch (e) { app.say(message(e), true); }
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const m = new MediaRecorder(stream), parts: Blob[] = [];
      m.ondataavailable = (e) => parts.push(e.data);
      m.onstop = async () => {
        mic = null; stream.getTracks().forEach((x) => x.stop());
        await app.dropFiles(target, [new File(parts, `${t('Recording')}.webm`, { type: 'audio/webm' })]);
      };
      m.start(); mic = m;
    } catch { app.say(t('No access to the microphone'), true); }
  }
</script>

{#if !key}
  <h2>{t('Pad')}</h2>
  <p class="muted">{t('Press a pad to see its settings. You can drop a sound file on an empty pad.')}</p>
{:else}
  <div class="row top"><h2 class="grow cut">{(pad && tn(pad.name)) || t('Pad')}</h2><span class="muted">{where}</span></div>
  <div class="row two">
    <button onclick={() => file.click()}><Icon name="load" />{t('Load file')}</button>
    <button class="rec" class:on={mic || line} onclick={record}><Icon name={mic || line ? 'stop' : 'mic'} />{mic || line ? t('Finish') : app.settings.output.api !== 'web' && app.settings.output.input >= 0 ? t('Record input') : t('Microphone')}</button>
    <input bind:this={file} type="file" hidden multiple accept="audio/*" onchange={(e) => { void app.dropFiles(key, [...(e.currentTarget.files ?? [])]); e.currentTarget.value = ''; }} />
  </div>
  <label class="field"><span>{t('Sound')}</span>
    <select value={snd?.kind === 'synth' ? 'syn:' + snd.inst : snd?.id.startsWith('kit:') ? snd.id : ''} onchange={(e) => source(e.currentTarget.value)}>
      <option value="" disabled>{snd?.kind === 'sample' ? app.project.samples[snd.id] ?? t('File') : t('Choose')}{(pad?.sounds.length ?? 0) > 1 ? ` (+${pad!.sounds.length - 1})` : ''}</option>
      <optgroup label={t('Electronic drums')}>{#each KIT as d}<option value="kit:{d}">{t(KIT_NAMES[d])}</option>{/each}</optgroup>
        <optgroup label={t('Acoustic drums')}>{#each KIT as d}<option value="{ACOUSTIC}{d}">{t(KIT_NAMES[d])}</option>{/each}</optgroup>
      <optgroup label={t('Instruments')}>{#each app.instruments as n}<option value="syn:{n}">{app.instName(n)}</option>{/each}</optgroup>
    </select>
  </label>
  {#if pad}
    {#if snd?.kind === 'synth'}
      <Slider label={t('Note')} value={snd.note} min={24} max={96} step={1} show={tn(noteName(snd.note))} oninput={(v, f) => set({ sounds: [{ ...snd, note: v }], name: noteName(v) }, f)} />
    {:else if wave}
      <Wave data={wave.l} start={pad.start} end={pad.end} onchange={(start, end, f) => set({ start, end }, f)} />
      {const smp = $derived(snd as PadSound & { kind: 'sample' })}
      <div class="row"><span>{t('Cut onto pads')}</span>{#each [4, 8, 16] as n}<button class="cutter" title={t('Cut into {0} equal parts', n)} aria-label={t('Cut into {0} equal parts', n)} onclick={() => slice(n)}>{n}</button>{/each}<button title={t('Cut where the sound hits')} onclick={() => slice(0)}>{t('By hits')}</button></div>
      <p class="muted small">{t('Fills this pad and the next ones in reading order.')}</p>
      {#if !smp.id.startsWith('kit:')}
        <label class="row"><input type="checkbox" role="switch" checked={!!smp.bpm} onchange={(e) => void match(e.currentTarget)} /> {t('Match the project tempo')}</label>
        {#if smp.bpm}<label class="field"><span>{t('Sample tempo')}</span><input type="number" min="30" max="300" step="0.1" value={smp.bpm} onchange={(e) => { const v = e.currentTarget.valueAsNumber; if (v >= 30 && v <= 300) set({ sounds: [{ ...smp, bpm: v }, ...pad.sounds.slice(1)] }); }} /></label>{/if}
      {/if}
    {/if}
    <label class="field"><span>{t('Name')}</span><input type="text" value={tn(pad.name)} onchange={(e) => set({ name: e.currentTarget.value })} /></label>
    <div class="field"><span>{t('Color')}</span><input type="color" aria-label={t('Pad color')} value={pad.color} onchange={(e) => set({ color: e.currentTarget.value })} /></div>
    <label class="field"><span>{t('Mode')}</span><select value={pad.mode} onchange={(e) => set({ mode: e.currentTarget.value as PadMode })}><option value="oneshot">{t('Once to the end')}</option><option value="hold">{t('While held')}</option><option value="loop">{t('Loop (on/off)')}</option></select></label>
    <label class="field"><span>{t('Start')}</span><select value={pad.quant} onchange={(e) => set({ quant: +e.currentTarget.value })}><option value={0}>{t('Immediately')}</option><option value={0.25}>{t('On the 1/16')}</option><option value={1}>{t('On the beat')}</option><option value={4}>{t('On the next bar')}</option></select></label>
    <hr />
    <Slider label={t('Volume')} value={pad.volume} max={1.5} oninput={(volume, f) => set({ volume }, f)} />
    <Slider label={t('Pitch')} value={pad.pitch} min={-24} max={24} step={1} center show={(pad.pitch > 0 ? '+' : '') + pad.pitch} oninput={(pitch, f) => set({ pitch }, f)} />
    <Slider label={t('Pan')} value={pad.pan} min={-1} max={1} step={0.05} center show={pad.pan === 0 ? t('center') : (pad.pan < 0 ? t('L') : t('R')) + Math.round(Math.abs(pad.pan) * 100)} oninput={(pan, f) => set({ pan }, f)} />
    {#if snd?.kind === 'sample'}
      <Slider label={t('Fade in')} value={pad.attack} max={2} show={pad.attack.toFixed(2) + ' s'} oninput={(attack, f) => set({ attack }, f)} />
      <Slider label={t('Fade out')} value={pad.release} min={0.005} max={3} show={pad.release.toFixed(2) + ' s'} oninput={(release, f) => set({ release }, f)} />
      <label class="row"><input type="checkbox" role="switch" checked={pad.reverse} onchange={(e) => set({ reverse: e.currentTarget.checked })} /> {t('Play backwards')}</label>
    {/if}
    <label class="field"><span>{t('Channel')}</span><select value={pad.channel} onchange={(e) => set({ channel: +e.currentTarget.value })}>{#each app.project.channels as c, i}<option value={i}>{i + 1}. {tn(c.name)}</option>{/each}</select></label>
    <label class="field" title={t('A pad silences other pads in the same group')}><span>{t('Choke group')}</span><select value={pad.choke} onchange={(e) => set({ choke: +e.currentTarget.value })}><option value={0}>{t('None')}</option>{#each Array(8) as _, i}<option value={i + 1}>{i + 1}</option>{/each}</select></label>
  {/if}
  <div class="row two divided">
    <button disabled={!pad} onclick={() => { clip = $state.snapshot(pad) as Pad; app.say(t('Pad copied')); }}>{t('Copy')}</button>
    <button disabled={!clip} onclick={() => set({ ...newPad(), ...structuredClone(clip!) })}>{t('Paste')}</button>
    <button disabled={!pad} onclick={() => app.clearPad(key)}>{t('Clear')}</button>
  </div>
{/if}

<style>
  hr { width: 100%; border: 0; border-top: 1px solid var(--line); margin: 2px 0; }
  .two > button { flex: 1 1 auto; }
  .cutter { min-width: 38px; padding: 0 8px; }
  .small { font-size: 12px; margin-top: -6px; }
  .top { flex-wrap: nowrap; align-items: baseline; }
  .top span { font-size: 12px; }
</style>
