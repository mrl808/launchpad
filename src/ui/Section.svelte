<script lang="ts">
  import { t } from '../core/i18n.svelte';
  import { app } from '../core/app.svelte';
  const bar = $derived(240 / app.project.bpm);
  const off = $derived(app.project.auto ? app.project.auto.offset % bar : 0);
  const count = $derived(Math.max(1, Math.ceil((app.length - off) / bar - 0.05)));
  const from = $derived(app.section ? Math.max(1, Math.round((app.section.a - off) / bar) + 1) : 1);
  const to = $derived(app.section ? Math.max(from, Math.round((app.section.b - off) / bar)) : Math.min(4, count));
  function set(a: number, b: number): void {
    a = Math.max(1, Math.min(count, Math.round(a) || 1)); b = Math.max(a, Math.min(count, Math.round(b) || a));
    app.setSection({ a: Math.max(0, (a - 1) * bar + off), b: b * bar + off });
  }
  function toggle(on: boolean): void {
    if (!on) { app.setSection(app.section, false); return; }
    if (app.section) { app.setSection(app.section); return; }
    // zaczynamy od czterech taktów w miejscu, w którym stoi utwór
    const now = app.position < app.length - 0.1 ? Math.floor((app.position - off) / bar) + 1 : 1;
    set(now, now + 3);
  }
</script>
<label class="row"><input type="checkbox" role="switch" checked={app.repeat} disabled={!app.length} onchange={(e) => toggle(e.currentTarget.checked)} /> {t('Repeat a section')}</label>
{#if app.repeat}
  <div class="row range">
    <span>{t('Bars')}</span>
    <input type="number" min="1" max={count} aria-label={t('From bar')} value={from} onchange={(e) => { const v = e.currentTarget.valueAsNumber; set(v, v > to ? v + to - from : to); }} />
    <span>–</span>
    <input type="number" min="1" max={count} aria-label={t('To bar')} value={to} onchange={(e) => set(from, e.currentTarget.valueAsNumber)} />
    <span class="muted">{t('of {0}', count)}</span>
  </div>
{/if}
<style>.range input { width: 68px; }</style>
