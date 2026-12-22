<script lang="ts">
  import Icon from './Icon.svelte';
  import { t } from '../core/i18n.svelte';
  import { app } from '../core/app.svelte';
  import { SHOWS, type GameId, type Show } from '../core/games';
  const GAMES = $derived<[GameId, string, string][]>([
    ['memory', t('Memory'), t('Watch the order in which the four squares light up, then repeat it. Each round adds one more.')],
    ['catch', t('Catch the light'), t('Hit the green pad as fast as you can. You have 30 seconds. A miss costs a point.')],
    ['lights', t('Lights out'), t('A press switches the pad and its four neighbors. Turn all the lights off.')],
    ['jumper', t('Jumper'), t('Run right to the flag. Bottom two rows: left half goes left, right half goes right. Any pad above jumps, hold it to jump higher. Land on enemies, hit blocks from below.')],
    ['blocks', t('Falling blocks'), t('Fill whole rows. Bottom two rows: left half moves the piece left, right half moves it right. Above them: left half turns the piece, right half drops it.')],
    ['pong', t('Ping-pong'), t('You are green. Press the column where the paddle should go. The game ends when the red side has 5 points.')],
    ['snake', t('Snake'), t('Eat the red dots. The snake turns toward the pad you press and passes through the edges. Don\'t bite yourself.')],
  ]);
  const NAMES = $derived<Record<Show, string>>({ waves: t('Waves'), rain: t('Rain'), sparkle: t('Sparkle'), snake: t('Snake') });
</script>
<h2>{t('Games')}</h2>
{#each GAMES as [id, name, how]}
  {const now = $derived(app.gameId === id && !!app.game && !app.gameView.over)}
  <div class="game" class:now>
    <div class="row"><h3 class="grow">{name}</h3>{#if app.settings.best[id]}<span class="muted num">{t('Best: {0}', app.settings.best[id]!)}</span>{/if}</div>
    <p class="muted">{how}</p>
    <button class:go={!now} onclick={() => { app.gesture(); app.startGame(id); }}><Icon name="play" />{now ? t('Start over') : t('Play')}</button>
  </div>
{/each}
<h2 class="divided">{t('Light shows')}</h2>
<div class="shows">{#each Object.keys(SHOWS) as Show[] as id}<button onclick={() => (app.show = id)}>{NAMES[id]}</button>{/each}</div>
<p class="muted">{t('Any press ends the show.')}</p>
<label class="field"><span>{t('After a minute')}</span><select value={app.settings.idle} onchange={(e) => { app.settings.idle = e.currentTarget.value as Show | 'none'; app.saveSettings(); }}><option value="none">{t('Do nothing')}</option>{#each Object.keys(SHOWS) as Show[] as id}<option value={id}>{NAMES[id]}</option>{/each}</select></label>
<style>
  .game { display: flex; flex-direction: column; gap: 6px; padding: 12px; background: var(--bg); border-radius: 12px; }
  .game button { align-self: start; margin-top: 4px; }
  .now { box-shadow: inset 0 0 0 1px var(--green); }
  .shows { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
</style>
