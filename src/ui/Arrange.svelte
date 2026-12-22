<script lang="ts">
  import { t } from '../core/i18n.svelte';
  import { app } from '../core/app.svelte';
  import type { Level } from '../core/types';
  const LEVELS = $derived({ easy: t('Easy'), medium: t('Medium'), hard: t('Hard') });
</script>
<!-- Trudność utworu z MIDI albo z nagrania; przy nagraniu także poprawka tempa. -->
{#if app.level}
  <div class="seg wide" role="group" aria-label={t('Difficulty')}>{#each Object.entries(LEVELS) as [id, name]}<button class:on={app.level === id} aria-pressed={app.level === id} onclick={() => { if (app.level !== id) app.rearrange({ level: id as Level }); }}>{name}</button>{/each}</div>
  {#if app.project.auto}
    {const a = $derived(app.project.auto)}
    <label class="field"><span>{t('Song tempo')}</span><input type="number" min="40" max="240" step="0.01" value={a.bpm} onchange={(e) => { const v = e.currentTarget.valueAsNumber; if (v >= 40 && v <= 240) app.rearrange({ bpm: v }); }} /></label>
    <div class="row">
      <button disabled={a.bpm < 80} onclick={() => app.rearrange({ bpm: a.bpm / 2 })}>{t('Tempo ÷2')}</button>
      <button disabled={a.bpm > 120} onclick={() => app.rearrange({ bpm: a.bpm * 2 })}>{t('Tempo ×2')}</button>
    </div>
    <label class="field"><span>{t('First beat')}</span><input type="number" min="0" max="10" step="0.01" value={+a.offset.toFixed(3)} onchange={(e) => { const v = e.currentTarget.valueAsNumber; if (v >= 0 && v <= 10) app.rearrange({ offset: v }); }} /></label>
    <p class="muted">{t('If the cuts miss the beat, correct the tempo or the time of the first beat in seconds.')}</p>
  {/if}
{/if}
