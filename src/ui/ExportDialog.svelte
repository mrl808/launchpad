<script lang="ts">
  import Icon from './Icon.svelte';
  import { t } from '../core/i18n.svelte';
  import { app, type ExportKind } from '../core/app.svelte';
  let { dialog = $bindable() }: { dialog?: HTMLDialogElement } = $props();
  const kinds = $derived<[ExportKind, string, string][]>([
    ['lpad', t('Project (.lpad)'), t('Everything in one file. Open it later or on another computer.')],
    ['mp3', 'MP3', t('A small audio file to share or send.')],
    ['wav', 'WAV', t('Audio in full quality for further editing.')],
    ['unipack', 'UniPack (.zip)', t('Pads, lights and auto play for UniPad on a phone.')],
  ]);
  async function run(k: ExportKind): Promise<void> { await app.exportAs(k); if (!app.toast?.error) dialog?.close(); }
</script>
<dialog aria-labelledby="export-title" bind:this={dialog} onclick={(e) => { if (e.target === dialog) dialog?.close(); }}>
  <div class="stack">
    <div class="row dialog-head"><h2 id="export-title" class="grow">{t('Save to file')}</h2><button class="quiet icon" aria-label={t('Close')} title={t('Close')} onclick={() => dialog?.close()}><Icon name="close" /></button></div>
    {#each kinds as [id, name, what]}
      {const busy = $derived(app.exporting?.kind === id)}
      {const off = $derived((id === 'mp3' || id === 'wav') && !app.length)}
      <button class="kind" disabled={!!app.exporting || off} onclick={() => run(id)}><strong>{name}</strong><span>{off ? t('This project has no song to export') : what}</span>{#if busy}<i style:width="{Math.round(app.exporting!.done * 100)}%"></i>{/if}</button>
    {/each}
    {#if app.exporting}<div class="row"><span class="grow num" role="status">{t('Saving… {0}%', Math.round(app.exporting.done * 100))}</span><button onclick={() => app.cancelExport()}>{t('Cancel')}</button></div>{/if}
  </div>
</dialog>
<style>
  dialog { width: min(440px, 94vw); }
  .kind { position: relative; flex-direction: column; align-items: start; gap: 1px; padding: 10px 14px; white-space: normal; text-align: left; overflow: hidden; }
  .kind span { color: var(--muted); }
  .kind:disabled:has(i) { opacity: 1; }
  i { position: absolute; left: 0; bottom: 0; height: 3px; background: var(--amber); }
</style>
