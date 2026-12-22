<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';
  let { value, min = 0, max = 1, step = 0.01, center = false, ...rest }: HTMLInputAttributes & { value: number; min?: number; max?: number; center?: boolean } = $props();
  const at = $derived(((Math.min(max, Math.max(min, value)) - min) / (max - min || 1)) * 100);
</script>
<!-- Suwak dwukierunkowy (panorama, filtr) wypełnia się od środka. -->
<input type="range" {min} {max} {step} {value} style:--from="{center ? Math.min(50, at) : 0}%" style:--to="{center ? Math.max(50, at) : at}%" {...rest} />
