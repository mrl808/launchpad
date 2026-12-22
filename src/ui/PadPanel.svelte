<script lang="ts">
  import { app } from '../core/app.svelte';
  import { INSTRUMENTS } from '../engine/protocol';
  import { KIT, KIT_NAMES } from '../engine/drums';
  import { noteName } from '../core/midi';
  import { newPad, parseKey, type Pad, type PadMode, type PadSound } from '../core/types';
  import Slider from './Slider.svelte';
  import Wave from './Wave.svelte';
  import { INST_NAMES } from './names';
  let file = $state<HTMLInputElement>()!;
  let mic = $state<MediaRecorder | null>(null);
  let clip = $state.raw<Pad | null>(null);
  const key = $derived(app.selected);
  const pad = $derived(key ? app.project.pads[key] : undefined);
  const snd = $derived(pad?.sounds[0]);
  const wave = $derived.by(() => { void app.busy; return snd?.kind === 'sample' ? app.engine.get(snd.id) : undefined; });
  const where = $derived.by(() => { if (!key) return ''; const [p, r, c] = parseKey(key); return `Strona ${String.fromCharCode(65 + p)}, rząd ${r + 1}, kolumna ${c + 1}`; });
  const set = (p: Partial<Pad>, undo = true) => { if (key) app.editPad(key, p, undo); };
  function source(v: string): void {
    const [k, id] = v.split(':');
    const old = snd?.kind === 'synth' ? snd.note : 60;
    const s: PadSound = k === 'kit' ? { kind: 'sample', id: v } : { kind: 'synth', inst: id as (typeof INSTRUMENTS)[number], note: old };
    set({ sounds: [s], start: 0, end: 1, mode: k === 'kit' ? 'oneshot' : 'hold', name: k === 'kit' ? KIT_NAMES[id as (typeof KIT)[number]] : noteName(old) });
  }
  async function record(): Promise<void> {
    if (mic) { mic.stop(); return; }
    const target = key!;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const m = new MediaRecorder(stream), parts: Blob[] = [];
      m.ondataavailable = (e) => parts.push(e.data);
      m.onstop = async () => {
        mic = null; stream.getTracks().forEach((t) => t.stop());
        await app.dropFiles(target, [new File(parts, 'Nagranie.webm', { type: 'audio/webm' })]);
      };
      m.start(); mic = m;
    } catch { app.say('Brak dostępu do mikrofonu', true); }
  }
</script>

{#if !key}
  <p class="muted">Naciśnij pad, żeby zobaczyć jego ustawienia. Na pusty pad możesz upuścić plik dźwiękowy.</p>
{:else}
  <p class="muted">{where}</p>
  <div class="row">
    <button onclick={() => file.click()}>Wgraj plik</button>
    <button class="rec" class:on={mic} onclick={record}>{mic ? 'Zakończ' : 'Nagraj mikrofon'}</button>
    <input bind:this={file} type="file" hidden multiple accept="audio/*" onchange={(e) => { void app.dropFiles(key, [...(e.currentTarget.files ?? [])]); e.currentTarget.value = ''; }} />
  </div>
  <label class="field"><span>Dźwięk</span>
    <select value={snd?.kind === 'synth' ? 'syn:' + snd.inst : snd?.id.startsWith('kit:') ? snd.id : ''} onchange={(e) => source(e.currentTarget.value)}>
      <option value="" disabled>{snd?.kind === 'sample' ? app.project.samples[snd.id] ?? 'Plik' : 'Wybierz'}{(pad?.sounds.length ?? 0) > 1 ? ` (+${pad!.sounds.length - 1})` : ''}</option>
      <optgroup label="Perkusja">{#each KIT as d}<option value="kit:{d}">{KIT_NAMES[d]}</option>{/each}</optgroup>
      <optgroup label="Instrumenty">{#each INSTRUMENTS as n, i}<option value="syn:{n}">{INST_NAMES[i]}</option>{/each}</optgroup>
    </select>
  </label>
  {#if pad}
    {#if snd?.kind === 'synth'}
      <Slider label="Nuta" value={snd.note} min={24} max={96} step={1} show={noteName(snd.note)} oninput={(v, f) => set({ sounds: [{ ...snd, note: v }], name: noteName(v) }, f)} />
    {:else if wave}
      <Wave data={wave.l} start={pad.start} end={pad.end} onchange={(start, end, f) => set({ start, end }, f)} />
    {/if}
    <label class="field"><span>Nazwa</span><input type="text" value={pad.name} onchange={(e) => set({ name: e.currentTarget.value })} /></label>
    <div class="field"><span>Kolor</span><input type="color" aria-label="Kolor pada" value={pad.color} onchange={(e) => set({ color: e.currentTarget.value })} style="width:40px" /></div>
    <label class="field"><span>Tryb</span><select value={pad.mode} onchange={(e) => set({ mode: e.currentTarget.value as PadMode })}><option value="oneshot">Raz do końca</option><option value="hold">Gdy trzymasz</option><option value="loop">Pętla (włącz/wyłącz)</option></select></label>
    <label class="field"><span>Start</span><select value={pad.quant} onchange={(e) => set({ quant: +e.currentTarget.value })}><option value={0}>Od razu</option><option value={0.25}>Równo do 1/16</option><option value={1}>Równo z uderzeniem</option><option value={4}>Od nowego taktu</option></select></label>
    <Slider label="Głośność" value={pad.volume} max={1.5} oninput={(volume, f) => set({ volume }, f)} />
    <Slider label="Wysokość" value={pad.pitch} min={-24} max={24} step={1} show={(pad.pitch > 0 ? '+' : '') + pad.pitch} oninput={(pitch, f) => set({ pitch }, f)} />
    <Slider label="Panorama" value={pad.pan} min={-1} max={1} step={0.05} show={pad.pan === 0 ? 'środek' : (pad.pan < 0 ? 'L' : 'P') + Math.round(Math.abs(pad.pan) * 100)} oninput={(pan, f) => set({ pan }, f)} />
    {#if snd?.kind === 'sample'}
      <Slider label="Narastanie" value={pad.attack} max={2} show={pad.attack.toFixed(2) + ' s'} oninput={(attack, f) => set({ attack }, f)} />
      <Slider label="Wygaszanie" value={pad.release} min={0.005} max={3} show={pad.release.toFixed(2) + ' s'} oninput={(release, f) => set({ release }, f)} />
      <label class="row"><input type="checkbox" checked={pad.reverse} onchange={(e) => set({ reverse: e.currentTarget.checked })} /> Odtwarzaj od tyłu</label>
    {/if}
    <label class="field"><span>Kanał</span><select value={pad.channel} onchange={(e) => set({ channel: +e.currentTarget.value })}>{#each app.project.channels as c, i}<option value={i}>{i + 1}. {c.name}</option>{/each}</select></label>
    <label class="field" title="Pad ucisza inne pady z tej samej grupy"><span>Grupa ciszy</span><select value={pad.choke} onchange={(e) => set({ choke: +e.currentTarget.value })}><option value={0}>Brak</option>{#each Array(8) as _, i}<option value={i + 1}>{i + 1}</option>{/each}</select></label>
  {/if}
  <div class="row">
    <button disabled={!pad} onclick={() => { clip = $state.snapshot(pad) as Pad; app.say('Pad skopiowany'); }}>Kopiuj</button>
    <button disabled={!clip} onclick={() => set({ ...newPad(), ...structuredClone(clip!) })}>Wklej</button>
    <button disabled={!pad} onclick={() => app.clearPad(key)}>Wyczyść</button>
  </div>
{/if}
