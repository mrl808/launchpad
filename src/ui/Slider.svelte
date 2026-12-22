<script lang="ts">
  import Range from './Range.svelte';
  let { label, value, min = 0, max = 1, step = 0.01, center = false, show, oninput }: { label: string; value: number; min?: number; max?: number; step?: number; center?: boolean; show?: string; oninput: (v: number, first: boolean) => void } = $props();
  // jedno przeciągnięcie suwaka to jeden krok cofania
  let fresh = true;
</script>
<label class="field">
  <span>{label}</span>
  <Range {min} {max} {step} {center} {value} oninput={(e) => { oninput(e.currentTarget.valueAsNumber, fresh); fresh = false; }} onchange={() => (fresh = true)} />
  <span>{show ?? Math.round(value * 100) + '%'}</span>
</label>
