<script lang="ts">
  import { app } from '../core/app.svelte';
  let { dialog = $bindable() }: { dialog?: HTMLDialogElement } = $props();
  const o = $derived(app.settings.output);
  const known = $derived(o.api === 'web' || app.audioDevices.some((d) => d.api === o.api && d.name === o.name) ? app.audioDevices : [{ api: o.api, name: o.name }, ...app.audioDevices]);
  const NAMES = { asio: 'ASIO', wasapi: 'Windows (WASAPI)', web: '' };
  function pick(v: string): void { const [api, ...n] = v.split('|'); void app.setOutput(api as 'web' | 'asio' | 'wasapi', n.join('|')); }
  function tune(p: { frames?: number; queue?: number }): void { Object.assign(app.settings.output, p); app.saveSettings(); void app.setOutput(o.api, o.name); }
</script>
<dialog bind:this={dialog} onclick={(e) => { if (e.target === dialog) dialog?.close(); }}>
  <div class="stack">
    <div class="row"><h2 class="grow">Ustawienia</h2><button class="quiet" aria-label="Zamknij" onclick={() => dialog?.close()}>×</button></div>
    <h3>Dźwięk</h3>
    {#if app.engine.hasNative}
      <label class="field"><span>Wyjście</span><select value={o.api === 'web' ? 'web|' : `${o.api}|${o.name}`} onchange={(e) => pick(e.currentTarget.value)}>
        <option value="web|">Domyślne wyjście systemu</option>
        {#each known as d}<option value="{d.api}|{d.name}">{NAMES[d.api]}: {d.name}</option>{/each}
      </select></label>
      <button onclick={() => app.scanAudio()}>Wyszukaj sterowniki ASIO</button>
      {#if o.api !== 'web'}
        <label class="field"><span>Bufor</span><select value={o.frames} onchange={(e) => tune({ frames: +e.currentTarget.value })}>{#each [32, 64, 128, 256, 512, 1024] as n}<option value={n}>{n} próbek</option>{/each}</select></label>
        <label class="field"><span>Zapas</span><select value={o.queue} onchange={(e) => tune({ queue: +e.currentTarget.value })}>{#each [1, 2, 3, 4, 6] as n}<option value={n}>{n} × bufor</option>{/each}</select></label>
        <p class="muted">Jeśli słychać trzaski, zwiększ bufor lub zapas. Mniejsze wartości dają szybszą reakcję.</p>
      {/if}
    {:else}<p class="muted">Przeglądarka używa wyjścia systemowego. ASIO działa tylko w aplikacji na Windows.</p>{/if}
    <p class="muted">{app.audioInfo}</p>
    <h3>Launchpad</h3>
    <p>{app.midiStatus}</p>
    <label class="field"><span>Światła</span><select bind:value={app.settings.effect} onchange={() => app.saveSettings()}><option value="ripple">Fala po naciśnięciu</option><option value="cross">Krzyż po naciśnięciu</option><option value="none">Bez efektów</option></select></label>
    <label class="field"><span>Wyślij MIDI do</span><select value={app.settings.midiOut} onchange={(e) => app.setMidiOut(e.currentTarget.value)}><option value="">Nigdzie</option>{#each app.outputs as p}<option value={p.id}>{p.name}</option>{/each}</select></label>
    <p class="muted">Tak możesz sterować innym programem, na przykład przez wirtualny port loopMIDI.</p>
    <h3>Klawiatura</h3>
    <p class="muted">Spacja: graj lub wstrzymaj. Enter: nagraj pętlę. Esc: zatrzymaj wszystko. Ctrl+Z: cofnij. Dolne cztery rzędy padów: klawisze 1–8, Q–I, A–K oraz Z–przecinek.</p>
  </div>
</dialog>
<style>dialog { width: min(480px, 92vw); max-height: 88vh; overflow: auto; background: var(--panel); color: var(--text); border: 1px solid var(--line); border-radius: 12px; padding: 20px; } dialog::backdrop { background: rgb(0 0 0 / 0.6); }</style>
