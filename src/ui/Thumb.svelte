<script lang="ts">
  let { cells }: { cells: (string | null)[] } = $props();
  let canvas: HTMLCanvasElement;
  $effect(() => { const g = canvas.getContext('2d')!; g.clearRect(0, 0, 45, 45); cells.forEach((c, i) => { if (i === 8) return; g.fillStyle = c ?? '#23272c'; g.fillRect((i % 9) * 5, Math.floor(i / 9) * 5, 4, 4); }); });
</script>
<canvas bind:this={canvas} width="45" height="45"></canvas>
<style>canvas { width: 100%; height: 100%; image-rendering: pixelated; display: block; }</style>
