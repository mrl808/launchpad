<script lang="ts">
  let { data, start, end, onchange }: { data: Float32Array; start: number; end: number; onchange: (s: number, e: number, first: boolean) => void } = $props();
  let canvas: HTMLCanvasElement;
  let grab: 'start' | 'end' | null = null;
  $effect(() => {
    const g = canvas.getContext('2d')!, w = canvas.width, h = canvas.height;
    g.clearRect(0, 0, w, h);
    const n = data.length / w, hop = Math.max(1, Math.floor(n / 60));
    for (let x = 0; x < w; x++) {
      let m = 0;
      for (let i = Math.floor(x * n); i < (x + 1) * n; i += hop) m = Math.max(m, Math.abs(data[i] ?? 0));
      g.fillStyle = x / w >= start && x / w <= end ? '#ffb000' : '#4a5058';
      g.fillRect(x, h / 2 - (m * h) / 2, 1, Math.max(1, m * h));
    }
    g.fillStyle = '#fff';
    g.fillRect(Math.min(w - 3, start * w), 0, 3, h); g.fillRect(Math.max(0, end * w - 3), 0, 3, h);
  });
  function move(e: PointerEvent, first: boolean): void {
    const b = canvas.getBoundingClientRect(), x = Math.max(0, Math.min(1, (e.clientX - b.left) / b.width));
    if (first) grab = Math.abs(x - start) < Math.abs(x - end) ? 'start' : 'end';
    if (grab === 'start') onchange(Math.min(x, end - 0.005), end, first); else if (grab) onchange(start, Math.max(x, start + 0.005), first);
  }
</script>
<canvas bind:this={canvas} width="560" height="120" aria-hidden="true" onpointerdown={(e) => { canvas.setPointerCapture(e.pointerId); move(e, true); }} onpointermove={(e) => { if (grab) move(e, false); }} onpointerup={() => (grab = null)} onpointercancel={() => (grab = null)}></canvas>
<style>canvas { width: 100%; height: 60px; background: #0c0d0f; border-radius: 6px; cursor: ew-resize; touch-action: none; }</style>
