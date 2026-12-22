<script lang="ts">
  import Icon from './Icon.svelte';
  import { t, tn } from '../core/i18n.svelte';
  import { app } from '../core/app.svelte';
  import { songLength, type Level, type Project } from '../core/types';
  let { onopen }: { onopen?: () => void } = $props();
  let tab = $state<'songs' | 'queue'>('songs');
  let query = $state('');
  let input = $state<HTMLInputElement>()!;
  let confirmId = $state('');
  let drag = $state(-1);
  const KIND = $derived({ own: t('project'), builtin: t('built-in'), unipack: 'UniPack', midi: 'MIDI' });
  const time = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const meta = (p: Project) => [t(p.author), KIND[p.source], songLength(p) ? time(songLength(p)) : ''].filter(Boolean).join(' · ');
  const shown = $derived(app.library.filter((p) => `${tn(p.title)} ${t(p.author)}`.toLowerCase().includes(query.toLowerCase())));
  const queue = $derived(app.settings.setlist.map((s) => ({ ...s, p: app.library.find((x) => x.id === s.project) })));
  function move(from: number, to: number): void {
    if (from < 0 || to < 0 || to >= queue.length || from === to) return;
    const l = $state.snapshot(app.settings.setlist);
    l.splice(to, 0, ...l.splice(from, 1));
    app.setSetlist(l);
    if (app.inSetlist === from) app.inSetlist = to;
    else if (from < app.inSetlist && to >= app.inSetlist) app.inSetlist--;
    else if (from > app.inSetlist && to <= app.inSetlist && app.inSetlist >= 0) app.inSetlist++;
  }
  function removeAt(i: number): void {
    app.setSetlist($state.snapshot(app.settings.setlist).filter((_, k) => k !== i));
    if (i < app.inSetlist) app.inSetlist--; else if (i === app.inSetlist) app.inSetlist = -1;
  }
  function shuffle(): void {
    const l = $state.snapshot(app.settings.setlist);
    for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
    app.setSetlist(l); app.inSetlist = -1;
  }
</script>

<div class="seg wide" role="group">
  <button class:on={tab === 'songs'} aria-pressed={tab === 'songs'} onclick={() => (tab = 'songs')}>{t('Songs')}</button>
  <button class:on={tab === 'queue'} aria-pressed={tab === 'queue'} onclick={() => (tab = 'queue')}>{t('Queue')}{queue.length ? ` (${queue.length})` : ''}</button>
</div>

{#if tab === 'songs'}
  <div class="row">
    <button class="grow" onclick={() => input.click()}><Icon name="load" /><span class="cut">{t('Import song')}</span></button>
    <button class="icon" aria-label={t('New project')} title={t('New project')} onclick={() => app.create()}><Icon name="plus" /></button>
  </div>
  <input bind:this={input} type="file" hidden multiple accept=".zip,.uni,.mid,.midi,.lpad,.mp3,.wav,.ogg,.flac,.m4a,.aac,.opus" onchange={(e) => { void app.importFiles([...(e.currentTarget.files ?? [])]); e.currentTarget.value = ''; }} />
  <label class="row level"><span class="muted grow">{t('Difficulty of MP3 and MIDI')}</span><select value={app.settings.level} onchange={(e) => { app.settings.level = e.currentTarget.value as Level; app.saveSettings(); }}><option value="easy">{t('Easy')}</option><option value="medium">{t('Medium')}</option><option value="hard">{t('Hard')}</option></select></label>
  <label class="search"><Icon name="search" /><input type="text" placeholder={t('Search songs')} aria-label={t('Search songs')} bind:value={query} /></label>
  <ul>
    {#each shown as p (p.id)}
      <li class:cur={p.id === app.project.id}>
        <button class="quiet item grow" aria-current={p.id === app.project.id ? 'true' : undefined} onclick={() => { void app.open(p.id); onopen?.(); }} ondblclick={() => app.play()}><strong class="cut">{tn(p.id === app.project.id ? app.project.title : p.title)}</strong><small class="cut">{meta(p)}</small></button>
        <button class="quiet icon" title={t('Add to queue')} aria-label={t('Add {0} to queue', tn(p.title))} onclick={() => { app.enqueue(p.id); app.say(t('Added to queue: {0}', tn(p.title))); }}><Icon name="plus" /></button>
        {#if p.source !== 'builtin'}
          <button class="quiet" class:icon={confirmId !== p.id} class:danger={confirmId === p.id} title={t('Delete')} aria-label={`${t('Delete')} ${tn(p.title)}`} onblur={() => (confirmId = '')} onclick={() => { if (confirmId === p.id) void app.remove(p.id); else confirmId = p.id; }}>{#if confirmId === p.id}{t('Delete?')}{:else}<Icon name="close" />{/if}</button>
        {/if}
      </li>
    {:else}<li class="muted">{t('Nothing matches “{0}”', query)}</li>{/each}
  </ul>
  <p class="muted hint">{t('MP3 and other recordings are cut onto the pads automatically. You can also import MIDI, UniPack (.zip) and .lpad, or drop files on the window.')}</p>
{:else}
  <div class="row">
    <button class="go grow" disabled={!queue.length} onclick={() => { app.gesture(); void app.playSetlist(0); }}><Icon name="play" />{t('Play in order')}</button>
    <button class="icon" aria-label={t('Shuffle')} title={t('Shuffle')} disabled={queue.length < 2} onclick={shuffle}><Icon name="shuffle" /></button>
  </div>
  <ul>
    {#each queue as q, i (q.id)}
      <li class:cur={i === app.inSetlist} draggable="true" ondragstart={() => (drag = i)} ondragover={(e) => e.preventDefault()} ondrop={(e) => { e.preventDefault(); e.stopPropagation(); move(drag, i); drag = -1; }}>
        <button class="quiet item grow" onclick={() => { app.gesture(); void app.playSetlist(i); }}><strong class="cut">{i + 1}. {q.p ? tn(q.p.title) : t('Deleted song')}</strong></button>
        <button class="quiet icon" disabled={i === 0} aria-label={t('Move up')} onclick={() => move(i, i - 1)}><Icon name="up" /></button>
        <button class="quiet icon" disabled={i === queue.length - 1} aria-label={t('Move down')} onclick={() => move(i, i + 1)}><Icon name="down" /></button>
        <button class="quiet icon" aria-label={t('Remove from queue')} onclick={() => removeAt(i)}><Icon name="close" /></button>
      </li>
    {:else}<li class="muted">{t('The queue is empty. Add songs with the + button in the list.')}</li>{/each}
  </ul>
{/if}

<style>
  ul { list-style: none; margin: 0 -4px; padding: 0; overflow-y: auto; flex: 1; min-height: 0; }
  li { display: flex; align-items: center; border-radius: var(--r); margin-bottom: 1px; }
  li:hover { background: var(--raised); }
  li.muted { padding: 8px; }
  li .icon { width: 30px; }
  .level { flex-wrap: nowrap; font-size: 13px; }
  .search { position: relative; display: flex; align-items: center; color: var(--muted); }
  .search :global(svg) { position: absolute; left: 10px; }
  .search input { width: 100%; padding-left: 36px; color: var(--text); }
  .item { text-align: left; display: flex; flex-direction: column; align-items: stretch; gap: 0; padding: 6px 8px; background: none !important; color: var(--text); }
  .item strong { font-weight: 500; }
  .item small { color: var(--muted); font-size: 12px; }
  .cur { background: var(--raised); }
  .cur strong { color: var(--amber); }
  .danger { color: var(--red) !important; }
  .hint { font-size: 12px; }
</style>
