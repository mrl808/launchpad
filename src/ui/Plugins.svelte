<script lang="ts">
  import Icon from './Icon.svelte';
  import { t, tn } from '../core/i18n.svelte';
  import { app } from '../core/app.svelte';
  /** Instrumenty stoją przy klawiszach, efekty w mikserze; `ch`: kanał, na który trafia nowy efekt. */
  let { inst = false, ch = 0 }: { inst?: boolean; ch?: number } = $props();
  const mine = $derived((app.project.plugins ?? []).filter((p) => (p.kind === 'inst') === inst));
  const all = $derived(app.settings.vst.list.filter((f) => f.inst === inst));
  const web = $derived(app.settings.output.api === 'web');
  const status = (id: string) => (web ? undefined : app.pluginStatus[id]?.state);
  const text = () => ({ loading: t('Loading…'), failed: t('The plugin did not load'), missing: t('Not installed on this computer'), blocked: t('Turned off after a failure'), ready: '' });
</script>
{#if app.hasPlugins}
  <h3 class="divided">{inst ? t('Instruments from plugins (VST3)') : t('Effects from plugins (VST3)')}</h3>
  {#if mine.length && web}<p class="muted">{t('Plugins play only through a chosen sound card (Windows or ASIO). Choose it in the settings.')}</p>{/if}
  {#each mine as p (p.id)}
    <div class="plugin">
      <span class="cut" title={p.name}>{p.name}</span>
      <button disabled={status(p.id) !== 'ready'} onclick={() => app.engine.openEditor(p.id)}>{t('Open')}</button>
      <button class="icon quiet" title={t('Remove {0}', p.name)} aria-label={t('Remove {0}', p.name)} onclick={() => app.removePlugin(p.id)}><Icon name="close" /></button>
      {#if !inst}<select aria-label={t('Where {0} works', p.name)} value={String(p.target)} onchange={(e) => { const v = e.currentTarget.value; app.movePlugin(p.id, v === 'master' ? v : +v); }}>
        <option value="master">{t('Everything')}</option>{#each app.project.channels as c, i}<option value={String(i)}>{i + 1}. {tn(c.name)}</option>{/each}</select>{/if}
      {#if status(p.id) && status(p.id) !== 'ready'}<span class="muted state">{text()[status(p.id)!]}</span>{/if}
      {#if status(p.id) === 'failed' || status(p.id) === 'blocked'}<button class="quiet" onclick={() => app.retryPlugin(p.id)}>{t('Try again')}</button>{/if}
    </div>
  {/each}
  {#if all.length}
    <select class="add" aria-label={t('Add a plugin')} value="" onchange={(e) => { const f = all[+e.currentTarget.value]; e.currentTarget.value = ''; if (f) app.addPlugin(f, ch); }}>
      <option value="" disabled>{t('Add a plugin')}</option>{#each all as f, i}<option value={String(i)}>{f.name}{f.vendor ? ` (${f.vendor})` : ''}</option>{/each}
    </select>
  {:else if app.settings.vst.scanned}<p class="muted">{t('Nothing of this kind was found on this computer.')}</p>{/if}
  <div class="row">
    <button disabled={app.scanning} onclick={() => app.scanPlugins()}><Icon name="search" />{app.scanning ? t('Searching…') : t('Find plugins')}</button>
    <button class="quiet" disabled={app.scanning} onclick={() => app.addPluginFolder()}>{t('Another folder…')}</button>
  </div>
{/if}
<style>
  .plugin { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 4px 8px; align-items: center; }
  .plugin select { grid-column: 1 / 4; }
  .state { grid-column: 1; }
  .add { width: 100%; }
</style>
