<script lang="ts">
  import { lang, t } from '../core/i18n.svelte';
  import { app } from '../core/app.svelte';
  import { timing } from '../core/practice';
  import Arrange from './Arrange.svelte';
  import Section from './Section.svelte';
  const past = $derived([...(app.settings.results[app.project.id] ?? [])].reverse());
  const best = $derived(Math.max(0, ...past.filter((r) => !r.part).map((r) => r.accuracy)));
  const s = $derived(app.score);
  const even = $derived(s && timing(s));
  const parts = $derived(s ? ([[t('Spot on'), s.perfect, 'g'], [t('Almost'), s.good, 'a'], [t('Too early'), s.early, 'r'], [t('Too late'), s.late, 'r'], ...(app.settings.wait ? [] : [[t('Missed'), s.missed, 'r']])] as [string, number, string][]) : []);
  const top = $derived(Math.max(1, ...parts.map((p) => p[1])));
  const when = (at: number) => new Date(at).toLocaleString(lang(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
</script>
<h2>{t('Learn to play')}</h2>
<p class="muted">{t('Press play and hit the green pads. Dimmed pads come next.')}</p>
<label class="row"><input type="checkbox" role="switch" checked={app.settings.wait} onchange={(e) => { app.settings.wait = e.currentTarget.checked; app.saveSettings(); }} /> {t('Wait for me')}</label>
<p class="muted">{app.settings.wait ? t('The song stops until you hit the right pad.') : t('The song keeps going, and late notes count as missed.')}</p>
<Section />
{#if app.level}<h3 class="divided">{t('Difficulty')}</h3><Arrange />{/if}
<h3 class="divided">{t('Timing')}{even !== null ? `: ${even}%` : ''}</h3>
{#if s && even !== null}
  <dl>{#each parts as [name, n, c]}<dt>{name}</dt><dd><i class={c} style:width="{(n / top) * 100}%"></i></dd><dd class="num">{n}</dd>{/each}</dl>
{:else}<p class="muted">{t('Shows how evenly you play once you hit a few pads.')}</p>{/if}
<h3 class="divided">{t('Your results')}{best ? ` · ${t('best {0}%', best)}` : ''}</h3>
{#if past.length}
  <table><thead><tr><th>{t('When')}</th><th>{t('Hits')}</th><th>{t('Timing')}</th><th>{t('Speed')}</th></tr></thead>
    <tbody>{#each past.slice(0, 8) as r}<tr class:best={!r.part && r.accuracy === best}><td>{when(r.at)}{r.part ? ` · ${t('section')}` : ''}</td><td>{r.accuracy}%</td><td>{r.timing === null ? '–' : r.timing + '%'}</td><td>{r.speed}×</td></tr>{/each}</tbody></table>
{:else}<p class="muted">{t('Finish a song or a section to save your first result.')}</p>{/if}
<style>
  dl { display: grid; grid-template-columns: auto 1fr 28px; gap: 6px 10px; margin: 0; align-items: center; } dd { margin: 0; } dd.num { text-align: right; }
  i { display: block; height: 8px; border-radius: 4px; min-width: 2px; } .g { background: var(--green); } .a { background: var(--amber); } .r { background: var(--red); }
  table { width: 100%; border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums; } th { font-weight: 500; color: var(--muted); } th, td { text-align: right; padding: 4px 0 4px 6px; } th:first-child, td:first-child { text-align: left; padding-left: 0; }
  .best td:nth-child(2) { color: var(--green); font-weight: 600; }
</style>
