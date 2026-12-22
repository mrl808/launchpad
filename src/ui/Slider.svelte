<script lang="ts">
  let { label, value, min = 0, max = 1, step = 0.01, show, oninput }: { label: string; value: number; min?: number; max?: number; step?: number; show?: string; oninput: (v: number, first: boolean) => void } = $props();
  // jedno przeciągnięcie suwaka to jeden krok cofania
  let fresh = true;
</script>
<label class="field">
  <span>{label}</span>
  <input type="range" {min} {max} {step} {value} oninput={(e) => { oninput(e.currentTarget.valueAsNumber, fresh); fresh = false; }} onchange={() => (fresh = true)} />
  <span>{show ?? Math.round(value * 100) + '%'}</span>
</label>
