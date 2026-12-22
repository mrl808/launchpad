<script lang="ts" module>
  /** Ikony 24×24 rysowane linią; `fill` oznacza kształt wypełniony. */
  const LINE = {
    undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', redo: 'm15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
    save: 'M12 3v12m-5-5 5 5 5-5M4 20h16', load: 'M12 16V4m-5 5 5-5 5 5M4 20h16',
    settings: 'M4 7h9m5 0h2M4 17h2m5 0h9M13 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M6 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
    volume: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9a4 4 0 0 1 0 6m2.5-8.5a8 8 0 0 1 0 11',
    panel: 'M4 5h16v14H4zM10 5v14', loop: 'M17 3l3 3-3 3M20 6H8a4 4 0 0 0-4 4v1M7 21l-3-3 3-3M4 18h12a4 4 0 0 0 4-4v-1',
    metronome: 'M9 3h6l4 18H5zM6 16h12M12 16l6-10', plus: 'M12 5v14M5 12h14', close: 'm6 6 12 12M18 6 6 18',
    up: 'm6 15 6-6 6 6', down: 'm6 9 6 6 6-6', search: 'M4.5 11a6.5 6.5 0 1 0 13 0 6.5 6.5 0 1 0-13 0M16 16l4.5 4.5',
    left: 'm15 6-6 6 6 6', right: 'm9 6 6 6-6 6', erase: 'm4 15 9-9a2 2 0 0 1 3 0l3 3a2 2 0 0 1 0 3l-8 8H8zM9 10l6 6M4 20h16', minus: 'M5 12h14', game: 'M7 8h10a5 5 0 0 1 5 5 3.500 3.500 0 0 1-6.500 2h-7A3.500 3.500 0 0 1 2 13a5 5 0 0 1 5-5zM8 10v4M6 12h4M16 12h.01',
    expand: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
    refresh: 'M20 5v5h-5M4 19v-5h5M19.500 10A8 8 0 0 0 5.500 7M4.500 14a8 8 0 0 0 14 3',
    mic: 'M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3', wave: 'M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4',
    note: 'M9 18V5l11-2v13M3.500 18a2.750 2.750 0 1 0 5.500 0 2.750 2.750 0 1 0-5.500 0M14.500 16a2.750 2.750 0 1 0 5.500 0 2.750 2.750 0 1 0-5.500 0',
    grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', shuffle: 'M3 7h4l9 10h5m-3-3 3 3-3 3M3 17h4l2.500-2.800M13 9.800 16 7h5m-3-3 3 3-3 3',
  };
  const FILL = { play: 'M7 4.500v15l12.500-7.500z', pause: 'M6 5h4v14H6zM14 5h4v14h-4z', rec: 'M5 12a7 7 0 1 0 14 0 7 7 0 1 0-14 0', next: 'M5 5v14l9.500-7zM16 5h3v14h-3z', stop: 'M6 6h12v12H6z' };
  export type IconName = keyof typeof LINE | keyof typeof FILL;
</script>
<script lang="ts">
  let { name }: { name: IconName } = $props();
  const fill = $derived(name in FILL);
</script>
<svg viewBox="0 0 24 24" aria-hidden="true" fill={fill ? 'currentColor' : 'none'} stroke={fill ? 'none' : 'currentColor'} stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d={{ ...LINE, ...FILL }[name]} /></svg>
<style>svg { width: 1.3em; height: 1.3em; flex: none; display: block; }</style>
