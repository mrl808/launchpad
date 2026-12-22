<script lang="ts">
  import { LANGS, lang, setLang, t, type Lang } from '../core/i18n.svelte';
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
    <div class="row"><h2 class="grow">{t('Settings')}</h2><button class="quiet" aria-label={t('Close')} onclick={() => dialog?.close()}>×</button></div>
    <label class="field"><span>{t('Language')}</span><select aria-label="Language" value={lang()} onchange={(e) => setLang(e.currentTarget.value as Lang)}>{#each Object.entries(LANGS) as [id, name]}<option value={id} lang={id}>{name}</option>{/each}</select></label>
    <h3>{t('Sound')}</h3>
    {#if app.engine.hasNative}
      <label class="field"><span>{t('Output')}</span><select value={o.api === 'web' ? 'web|' : `${o.api}|${o.name}`} onchange={(e) => pick(e.currentTarget.value)}>
        <option value="web|">{t('System default output')}</option>
        {#each known as d}<option value="{d.api}|{d.name}">{NAMES[d.api]}: {d.name}</option>{/each}
      </select></label>
      <button onclick={() => app.scanAudio()}>{t('Find ASIO drivers')}</button>
      {#if o.api !== 'web'}
        <label class="field"><span>{t('Buffer')}</span><select value={o.frames} onchange={(e) => tune({ frames: +e.currentTarget.value })}>{#each [32, 64, 128, 256, 512, 1024] as n}<option value={n}>{t('{0} samples', n)}</option>{/each}</select></label>
        <label class="field"><span>{t('Reserve')}</span><select value={o.queue} onchange={(e) => tune({ queue: +e.currentTarget.value })}>{#each [1, 2, 3, 4, 6] as n}<option value={n}>{t('{0} × buffer', n)}</option>{/each}</select></label>
        <p class="muted">{t('If you hear crackling, increase the buffer or reserve. Smaller values respond faster.')}</p>
      {/if}
    {:else}<p class="muted">{t('The browser uses the system output. ASIO works only in the Windows app.')}</p>{/if}
    <p class="muted">{app.audioInfo}</p>
    <h3>Launchpad</h3>
    <p>{t(app.midiStatus)}</p>
    <label class="field"><span>{t('Lights')}</span><select bind:value={app.settings.effect} onchange={() => app.saveSettings()}><option value="ripple">{t('Ripple on press')}</option><option value="cross">{t('Cross on press')}</option><option value="none">{t('No effects')}</option></select></label>
    <label class="field"><span>{t('Send MIDI to')}</span><select value={app.settings.midiOut} onchange={(e) => app.setMidiOut(e.currentTarget.value)}><option value="">{t('Nowhere')}</option>{#each app.outputs as p}<option value={p.id}>{p.name}</option>{/each}</select></label>
    <p class="muted">{t('Use this to control another program, for example through a loopMIDI virtual port.')}</p>
    <h3>{t('Keyboard')}</h3>
    <p class="muted">{t('Space: play or pause. Enter: record loop. Esc: stop everything. Ctrl+Z: undo. Bottom four pad rows: keys 1–8, Q–I, A–K and Z–comma.')}</p>
  </div>
</dialog>
<style>dialog { width: min(480px, 92vw); max-height: 88vh; overflow: auto; background: var(--panel); color: var(--text); border: 1px solid var(--line); border-radius: 12px; padding: 20px; } dialog::backdrop { background: rgb(0 0 0 / 0.6); }</style>
