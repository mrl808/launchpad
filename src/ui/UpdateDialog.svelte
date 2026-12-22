<script lang="ts">
  import { t } from '../core/i18n.svelte';
  import { app } from '../core/app.svelte';
  let dialog = $state<HTMLDialogElement>();
  let agreed = $state(false);
  const u = $derived(app.update);
  $effect(() => { if (app.askUpdate) dialog?.showModal(); else dialog?.close(); });
  // Po zgodzie instalacja rusza sama, chyba że okno zostało ukryte: wtedy program nie zamyka się w trakcie grania.
  $effect(() => { if (agreed && app.askUpdate && u?.state === 'ready') app.installUpdate(); });
  function yes(): void { app.installUpdate(); if (u?.portable) app.askUpdate = false; else agreed = true; }
</script>

<dialog aria-labelledby="update-title" bind:this={dialog} onclose={() => (app.askUpdate = false)}>
  {#if !agreed}
    <h2 id="update-title">{t('Install version {0}?', u?.next ?? '')}</h2>
    <p>{t('You have version {0}.', u?.version ?? '')} {u?.portable ? t('The download page will open.') : t('The program will restart. Your songs stay as they are.')}</p>
    <div class="row">
      <!-- svelte-ignore a11y_autofocus -->
      <button class="go" autofocus onclick={yes}>{t('Yes')}</button>
      <button onclick={() => (app.askUpdate = false)}>{t('Later')}</button>
      <button onclick={() => app.muteUpdates()}>{t('Don\'t ask again')}</button>
    </div>
  {:else}
    <h2 id="update-title">{t('Updating to version {0}', u?.next ?? '')}</h2>
    {#if u?.state === 'error'}<p role="alert">{t('Could not download the update. You can try again in the settings.')}</p>
    {:else if u?.state === 'ready'}<p role="status">{t('Installing…')}</p>
    {:else}<p>{t('Downloading… {0}%', u?.done ?? 0)}</p><progress max="100" value={u?.done ?? 0} aria-label={t('Download progress')}></progress>{/if}
    <div class="row"><button onclick={() => (app.askUpdate = false)}>{u?.state === 'error' ? t('Close') : t('Continue in the background')}</button></div>
  {/if}
</dialog>

<style>
  dialog { width: min(460px, 94vw); }
  h2 { margin: 0 0 8px; font-size: 18px; } p { margin: 0 0 16px; color: var(--muted); }
  progress { width: 100%; margin-bottom: 16px; accent-color: var(--green); }
</style>
