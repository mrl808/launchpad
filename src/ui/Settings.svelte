<script lang="ts">
  import Icon from './Icon.svelte';
  import Range from './Range.svelte';
  import { LANGS, lang, setLang, t, type Lang } from '../core/i18n.svelte';
  import { keyboard } from '../core/keyboard.svelte';
  import type { Skin } from '../core/storage';
  import type { SoundApi } from '../engine/client';
  import { app } from '../core/app.svelte';
  let { dialog = $bindable() }: { dialog?: HTMLDialogElement } = $props();
  const o = $derived(app.settings.output);
  const known = $derived.by(() => { const l = app.audioDevices.filter((d) => d.api === o.api); return l.some((d) => d.name === o.name) ? l : [{ api: o.api, name: o.name }, ...l]; });
  let busy = $state(false);
  async function scan(): Promise<void> { busy = true; await app.scanAudio(); busy = false; }
  async function system(el: HTMLSelectElement): Promise<void> {
    busy = true; await app.setSoundSystem(el.value as typeof o.api); busy = false;
    el.value = app.settings.output.api; // gdy nic nie znaleziono, zostaje poprzednie wyjście
  }
  /** wejścia ma to samo urządzenie, przez które gra dźwięk */
  const inputs = $derived(app.audioDevices.find((d) => d.api === o.api && d.name === o.name)?.inputs ?? (o.input >= 0 ? o.input + o.inputs : 0));
  function tune(p: { frames?: number; queue?: number; input?: number; inputs?: number }): void { Object.assign(app.settings.output, p); app.saveSettings(); void app.setOutput(o.api, o.name); }
  const SYSTEMS = $derived<[SoundApi, string][]>(app.engine.platform === 'darwin' ? [['core', t('Chosen sound card ({0})', 'Core Audio')]]
    : app.engine.platform === 'linux' ? [['device', t('Chosen sound card')]]
    : [['wasapi', t('Chosen sound card ({0})', 'WASAPI')], ['asio', t('ASIO driver (shortest delay)')]]);
  const SKINS = $derived({ glass: t('Glass'), matte: t('Matte'), flat: t('Flat') });
  const keys = $derived<[string[], string][]>([
    [[t('Space')], t('Play or pause song')], [['Enter'], t('Record loop')], [['Esc'], t('Stop everything')],
    [['Ctrl', 'Z'], t('Undo')], [['Ctrl', 'Y'], t('Redo')], [keyboard.rows(), t('Bottom four pad rows')], [['Shift'], t('Hold for the top four rows (Caps Lock keeps it on)')], [['←', '↑', '↓', '→'], t('Move around the grid')],
  ]);
</script>
<dialog aria-labelledby="settings-title" bind:this={dialog} onclose={() => (app.padTest = null)} onclick={(e) => { if (e.target === dialog) dialog?.close(); }}>
  <div class="stack">
    <div class="row dialog-head"><h2 id="settings-title" class="grow">{t('Settings')}</h2><button class="quiet icon" aria-label={t('Close')} title={t('Close')} onclick={() => dialog?.close()}><Icon name="close" /></button></div>
    <label class="field"><span>{t('Language')}</span><select aria-label="Language" value={lang()} onchange={(e) => setLang(e.currentTarget.value as Lang)}>{#each Object.entries(LANGS) as [id, name]}<option value={id} lang={id}>{name}</option>{/each}</select></label>
    <h3 class="divided">{t('Pads on screen')}</h3>
    <div class="field"><span>{t('Look')}</span><div class="seg" role="group" aria-label={t('Look')}>{#each Object.entries(SKINS) as [id, name]}<button class:on={app.settings.skin === id} aria-pressed={app.settings.skin === id} onclick={() => { app.settings.skin = id as Skin; app.saveSettings(); }}>{name}</button>{/each}</div></div>
    <label class="field"><span>{t('Size')}</span><Range min={0.5} max={1} step={0.05} value={app.settings.padSize} aria-valuetext="{Math.round(app.settings.padSize * 100)}%" oninput={(e) => { app.settings.padSize = e.currentTarget.valueAsNumber; app.saveSettings(); }} /></label>
    <label class="row"><input type="checkbox" role="switch" bind:checked={app.settings.keyLabels} onchange={() => app.saveSettings()} /> {t('Show computer keys on the pads')}</label>
    <h3 class="divided">{t('Sound')}</h3>
    <label class="field"><span>{t('Volume')}</span><Range aria-label={t('Master volume')} value={app.fx.volume} oninput={(e) => app.setFx({ volume: e.currentTarget.valueAsNumber })} /></label>
    {#if app.engine.hasNative}
      <label class="field"><span>{t('Play through')}</span><select value={o.api} disabled={busy} onchange={(e) => void system(e.currentTarget)}>
        <option value="web">{t('System default sound card')}</option>
        {#each SYSTEMS as [id, name]}<option value={id}>{name}</option>{/each}
      </select></label>
      {#if o.api !== 'web'}<label class="field"><span>{t('Sound card')}</span><select value={o.name} disabled={busy} onchange={(e) => void app.setOutput(o.api, e.currentTarget.value)}>{#each known as d}<option value={d.name}>{d.name}</option>{/each}</select></label>{/if}
      {#if app.audioIssue}
        <div class="issue" role="alert"><p>{t('The sound now goes through the system output, because the chosen card stopped: {0}.', app.audioIssue)}</p>
        {#if o.api === 'asio'}<p>{t('The app will try this card again by itself. If that does not help, choose the right card in the driver\'s own program.')}</p>{/if}
        <button disabled={busy} onclick={async () => { busy = true; await app.setOutput(o.api, o.name); busy = false; }}>{t('Try again')}</button></div>
      {/if}
      {#if o.api !== 'web' && o.api !== 'device'}
        <label class="field"><span>{t('Buffer')}</span><select value={o.frames} onchange={(e) => tune({ frames: +e.currentTarget.value })}>{#each [32, 64, 128, 256, 512, 1024] as n}<option value={n}>{t('{0} samples', n)}</option>{/each}</select></label>
        <label class="field"><span>{t('Reserve')}</span><select value={o.queue} onchange={(e) => tune({ queue: +e.currentTarget.value })}>{#each [1, 2, 3, 4, 6] as n}<option value={n}>{t('{0} × buffer', n)}</option>{/each}</select></label>
        {#if inputs}<label class="field"><span>{t('Record from')}</span><select value="{o.input}|{o.inputs}" onchange={(e) => { const [input, n] = e.currentTarget.value.split('|').map(Number); tune({ input, inputs: n }); }}>
          <option value="-1|1">{t('System microphone')}</option>{#each Array(Math.min(32, inputs)) as _, i}<option value="{i}|1">{t('Input {0}', i + 1)}</option>{/each}{#each Array(Math.min(16, inputs >> 1)) as _, i}<option value="{i * 2}|2">{t('Inputs {0} (stereo)', `${i * 2 + 1}–${i * 2 + 2}`)}</option>{/each}
        </select></label>{/if}
        <p class="muted">{t('If you hear crackling, increase the buffer or reserve. Smaller values respond faster.')}</p>
        {#if o.api === 'asio'}<p class="muted">{t('The driver\'s own options are in its program, usually an icon next to the Windows clock.')}</p>{/if}
      {/if}
    {:else}<p class="muted">{t('The browser uses the system output. ASIO works only in the Windows app.')}</p>{/if}
    <div class="row"><button onclick={() => void app.testSound()}>{t('Test sound')}</button>{#if app.engine.hasNative}<button disabled={busy} onclick={() => void scan()}>{t('Find sound cards again')}</button>{/if}<span class="muted">{app.audioInfo}</span></div>
    <h3 class="divided">Launchpad</h3>
    <p role="status">{t(app.midiStatus)}</p>
    <div class="row">
      {#if app.padTest}<button class="go" onclick={() => (app.padTest = null)}>{t('Finish test')}</button>
      {:else}<button disabled={!app.deviceName} onclick={() => app.startTest()}>{t('Test the Launchpad')}</button>{/if}
      <button onclick={() => void app.reconnect()}>{t('Reconnect')}</button>
    </div>
    {#if app.padTest}
      <p>{t('All lights should turn red, amber and green, then stay dim red. Press every button: it should turn green here and on the Launchpad.')}</p>
      <div class="test" aria-hidden="true">{#each Array(81) as _, i}<i class:round={i < 9 || i % 9 === 8} class:none={i === 8} class:hit={app.padTest.has(i)}></i>{/each}</div>
      <p role="status">{app.padTest.size === 80 ? t('Everything works.') : t('Buttons received: {0} of 80', app.padTest.size)}</p>
    {/if}
    <label class="field"><span>{t('Lights')}</span><select bind:value={app.settings.effect} onchange={() => app.saveSettings()}><option value="ripple">{t('Ripple on press')}</option><option value="cross">{t('Cross on press')}</option><option value="none">{t('No effects')}</option></select></label>
    <h3 class="divided">{t('MIDI keyboard and other programs')}</h3>
    <label class="field"><span>{t('MIDI keyboard')}</span><select value={app.settings.midiIn} onchange={(e) => app.setMidiIn(e.currentTarget.value)}><option value="all">{app.inputs.length ? t('All connected') : t('Any, once connected')}</option><option value="">{t('None')}</option>{#each app.inputs as p}<option value={p.id}>{p.name}</option>{/each}</select></label>
    <p class="muted">{t('It plays the sound chosen in the Keys view.')}</p>
    <label class="field"><span>{t('Send MIDI to')}</span><select value={app.settings.midiOut} onchange={(e) => app.setMidiOut(e.currentTarget.value)}><option value="">{t('Nowhere')}</option>{#each app.outputs as p}<option value={p.id}>{p.name}</option>{/each}</select></label>
    <p class="muted">{t('Use this to control another program, for example through a loopMIDI virtual port.')}</p>
    <h3 class="divided">{t('Keyboard')}</h3>
    <dl>{#each keys as [k, what]}<dt>{#each k as x}<kbd>{x}</kbd>{/each}</dt><dd>{what}</dd>{/each}</dl>
    {#if app.update}
      <h3 class="divided">{t('Updates')}</h3>
      <p role="status">{({ idle: t('Version {0}', app.update.version), checking: t('Checking…'), none: t('You have the latest version.'), available: t('Version {0} is available.', app.update.next ?? ''), loading: t('Downloading… {0}%', app.update.done ?? 0), ready: t('Ready to install.'), error: t('Could not check for updates.') })[app.update.state]}</p>
      <div class="row">
        {#if app.update.state === 'available'}<button class="go" onclick={() => app.installUpdate()}>{app.update.portable ? t('Open the download page') : t('Download and install')}</button>
        {:else if app.update.state === 'ready'}<button class="go" onclick={() => app.installUpdate()}>{t('Restart and install')}</button>
        {:else}<button disabled={app.update.state === 'checking' || app.update.state === 'loading'} onclick={() => app.checkUpdate()}>{t('Check for updates')}</button>{/if}
      </div>
      <label class="row"><input type="checkbox" role="switch" bind:checked={app.settings.updates} onchange={() => app.saveSettings()} /> {t('Check when the program starts')}</label>
    {/if}
    <h3 class="divided">{t('About')}</h3>
    <div class="about"><img src="./icon.svg" alt="" /><div><b>Launchpad Studio</b><span class="muted">{t('Version {0}', __VERSION__)}</span></div></div>
    <div class="about"><img src="./binarydrift.webp" alt="" /><div><b>Binary Drift Interactive</b><a href="https://binarydrift.org/" target="_blank" rel="noopener">binarydrift.org</a></div></div>
    <p><a href="https://github.com/mrl808/launchpad-studio/releases" target="_blank" rel="noopener">{t('All versions and what changed')}</a></p>
  </div>
</dialog>
<style>
  .field { grid-template-columns: 150px minmax(0, 1fr) 0; column-gap: 10px; }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 8px 16px; margin: 0; align-items: center; }
  dt { display: flex; gap: 4px; } dd { margin: 0; color: var(--muted); }
  kbd { font: inherit; font-size: 12px; background: var(--raised); border: 1px solid var(--edge); border-radius: 5px; padding: 1px 7px; }
  .test { display: grid; grid-template-columns: repeat(9, 22px); gap: 4px; } .test i { height: 22px; border-radius: 4px; background: var(--raised); border: 1px solid var(--edge); } .test .round { border-radius: 50%; } .test .none { visibility: hidden; } .test .hit { background: var(--green); border-color: var(--green); }
  .about { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; } .about img { width: 44px; height: 44px; border-radius: 9px; } .about div { display: grid; gap: 2px; }
  a { color: inherit; }
  .issue { border-left: 3px solid var(--red); padding: 2px 0 2px 12px; display: grid; gap: 8px; justify-items: start; } .issue p { margin: 0; }
  dialog { width: min(520px, 94vw); }
</style>
