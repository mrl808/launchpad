<script lang="ts">
  import { onMount } from 'svelte';
  import { t, tn } from '../core/i18n.svelte';
  import { app } from '../core/app.svelte';
  import { editor, noteId } from '../core/songedit.svelte';
  import type { Note } from '../core/timeline';
  import { padKey, patternTime } from '../core/types';

  const GUTTER = 76, RULER = 26, LANE = 22;
  let canvas: HTMLCanvasElement, box: HTMLDivElement;
  let w = $state(600), h = $state(400), x0 = $state(0), y0 = $state(0);
  const key = (n: { page: number; r: number; c: number }) => padKey(n.page, n.r, n.c);
  /** Wiersz to pad. Gdy padów jest bardzo dużo (pocięte nagranie), wiersz to miejsce na siatce wspólne dla stron. */
  const many = $derived(new Set(editor.data.notes.map(key)).size > 48);
  const rowOf = (n: { page: number; r: number; c: number }) => (many ? `${n.r}-${n.c}` : key(n));
  const rows = $derived.by(() => {
    const m = new Map<string, { page: number; r: number; c: number }>();
    for (const n of editor.data.notes) if (!m.has(rowOf(n))) m.set(rowOf(n), n);
    // pady z dźwiękiem z bieżącej strony są zawsze pod ręką, także gdy utwór ich nie używa
    if (!many) for (const [k, p] of Object.entries(app.project.pads)) { const [page, r, c] = k.split('-').map(Number); if (p.sounds.length && (page === app.page || !app.project.song.length) && m.size < 48 && !m.has(k)) m.set(k, { page, r, c }); }
    return [...m.values()].sort((a, b) => a.page * +!many - b.page * +!many || a.r - b.r || a.c - b.c);
  });
  const rowIndex = $derived(new Map(rows.map((r, i) => [rowOf(r), i])));
  const total = $derived(Math.max(app.length, 4) + 1);
  const fit = $derived(Math.max(4, (w - GUTTER - 8) / total));
  const px = $derived(Math.max(fit, editor.zoom));
  const lanes = $derived((app.project.seq.order.length ? LANE : 0) + (app.project.backing.length ? LANE : 0));
  const top = $derived(RULER + lanes);
  const rh = $derived(Math.max(18, Math.min(34, (h - top) / Math.max(1, rows.length))));
  const maxX = $derived(Math.max(0, total * px - (w - GUTTER - 8))), maxY = $derived(Math.max(0, rows.length * rh - (h - top)));
  const X = (s: number) => GUTTER + s * px - Math.min(x0, maxX), T = (x: number) => (x - GUTTER + Math.min(x0, maxX)) / px;
  const Y = (i: number) => top + i * rh - Math.min(y0, maxY), R = (y: number) => Math.floor((y - top + Math.min(y0, maxY)) / rh);

  type Drag = { kind: 'seek' | 'range' | 'box' | 'move' | 'size'; x: number; y: number; dx: number; dy: number; t: number; keep: Set<string>; hit?: Note };
  let drag = $state.raw<Drag | null>(null);
  let cursor = $state('default');
  /** podgląd zaznaczonych nut w trakcie ciągnięcia; zapis następuje dopiero po puszczeniu */
  function shifted(n: Note): Note {
    if (!drag?.hit) return n;
    const dt = drag.dx / px;
    if (drag.kind === 'size') { const end = Math.max(drag.hit.t + 0.03, editor.at(drag.hit.end + dt)); return { ...n, end: Math.max(n.t + 0.03, n.end + end - drag.hit.end) }; }
    const first = Math.min(...editor.selected.map((x) => x.t)), d = Math.max(-first, Math.abs(drag.dx) < 4 ? 0 : editor.at(drag.hit.t + dt) - drag.hit.t);
    const dr = Math.round(drag.dy / rh), to = rows[Math.max(0, Math.min(rows.length - 1, (rowIndex.get(rowOf(n)) ?? 0) + dr))];
    return { ...n, t: n.t + d, end: n.end + d, ...(dr && to ? { page: many ? n.page : to.page, r: to.r, c: to.c } : {}) };
  }

  let shownPos = -1;
  function paint(): void {
    const dpr = devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    const g = canvas.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#0c0d0f'; g.fillRect(0, 0, w, h);
    g.font = '12px "Segoe UI", system-ui, sans-serif'; g.textBaseline = 'middle';
    const beat = 60 / app.project.bpm, bar = beat * 4, off = editor.origin, from = T(GUTTER), to = T(w);
    rows.forEach((_, i) => { const y = Y(i); if (y > top - rh && y < h && i % 2) { g.fillStyle = '#121417'; g.fillRect(GUTTER, y, w, rh); } });
    // siatka: takty zawsze, uderzenia i drobniejsze dopiero, gdy jest na nie miejsce
    const step = beat * px > 14 ? (editor.snap && editor.snap < 1 && editor.grid * px > 9 ? editor.grid : beat) : bar;
    for (let k = Math.floor((from - off) / step); k * step + off < to; k++) {
      const s = k * step + off, b = Math.abs(s - off - Math.round((s - off) / bar) * bar) < 1e-6;
      if (s < -1e-6) continue;
      g.fillStyle = b ? '#3a4048' : '#1e2227'; g.fillRect(Math.round(X(s)), b ? 14 : RULER, 1, h);
    }
    if (app.section && (app.repeat || drag?.kind === 'range')) { g.fillStyle = 'rgb(255 181 46 / 0.12)'; g.fillRect(X(app.section.a), 0, (app.section.b - app.section.a) * px, h); g.fillStyle = '#ffb52e'; g.fillRect(X(app.section.a), 0, 2, h); g.fillRect(X(app.section.b) - 2, 0, 2, h); }
    let y = RULER;
    if (app.project.seq.order.length) {
      const len = patternTime(app.project);
      app.project.seq.order.forEach((n, i) => { const x = X(i * len), ww = len * px; if (x > w || x + ww < GUTTER) return; g.fillStyle = '#2b4a66'; g.beginPath(); g.roundRect(x + 1, y + 3, ww - 2, LANE - 6, 4); g.fill(); if (ww > 14) { g.fillStyle = '#fff'; g.fillText(String(n + 1), Math.max(x + 6, GUTTER + 4), y + LANE / 2); } });
      y += LANE;
    }
    if (app.project.backing.length) { g.fillStyle = '#5d6670'; for (const n of app.project.backing) { const x = X(n.t); if (x < w && x + n.dur * px > GUTTER) g.fillRect(x, y + 4 + (1 - Math.min(1, Math.max(0, (n.note - 30) / 60))) * (LANE - 10), Math.max(1.5, n.dur * px - 1), 2); } }
    for (const orig of editor.data.notes) {
      const on = editor.sel.has(noteId(orig)), n = on && drag ? shifted(orig) : orig, i = rowIndex.get(rowOf(n));
      if (i === undefined) continue;
      const x = X(n.t), ww = Math.max(4, (n.end - n.t) * px - 1), yy = Y(i);
      if (x > w || x + ww < GUTTER || yy > h || yy + rh < top) continue;
      g.fillStyle = app.project.pads[key(n)]?.color ?? '#a9b1bb'; g.beginPath(); g.roundRect(x, yy + 2, ww, rh - 4, 4); g.fill();
      if (on) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
    }
    if (drag?.kind === 'box') { g.fillStyle = 'rgb(255 255 255 / 0.08)'; g.strokeStyle = '#fff'; g.lineWidth = 1; g.fillRect(drag.x, drag.y, drag.dx, drag.dy); g.strokeRect(drag.x, drag.y, drag.dx, drag.dy); }
    // kolumna z nazwami zakrywa to, co wyjechało w lewo
    g.fillStyle = '#191c20'; g.fillRect(0, 0, GUTTER, h);
    const label = (s: string, yy: number, color = '#a9b1bb') => { g.save(); g.beginPath(); g.rect(0, yy - 12, GUTTER - 6, 24); g.clip(); g.fillStyle = color; g.fillText(s, 20, yy); g.restore(); };
    g.save(); g.beginPath(); g.rect(0, top, GUTTER, h - top); g.clip();
    rows.forEach((n, i) => {
      const yy = Y(i) + rh / 2, p = app.project.pads[key(n)];
      if (yy < top - rh || yy > h + rh) return;
      g.fillStyle = p?.color ?? '#555'; g.beginPath(); g.roundRect(7, yy - 4, 8, 8, 2); g.fill();
      label(many ? `${n.r + 1}.${n.c + 1}` : tn(p?.name ?? '') || `${'ABCDEFGH'[n.page] ?? n.page + 1} ${n.r + 1}.${n.c + 1}`, yy, '#f1f3f5');
    });
    g.restore();
    g.fillStyle = '#191c20'; g.fillRect(0, 0, w, 14); g.fillRect(0, 0, GUTTER, top);
    y = RULER + LANE / 2;
    if (app.project.seq.order.length) { label(t('Patterns'), y); y += LANE; }
    if (app.project.backing.length) label(t('Backing'), y);
    const every = [1, 2, 4, 8, 16, 32, 64].find((n) => n * bar * px > 34) ?? 128;
    g.fillStyle = '#c9cfd6'; g.font = '11px "Segoe UI", system-ui, sans-serif';
    for (let k = 0; k * bar + off < to; k += every) { const x = X(k * bar + off); if (x >= GUTTER - 1) g.fillText(String(k + 1), x + 3, 8); }
    const p = X(app.position);
    if (p >= GUTTER) { g.fillStyle = '#46d977'; g.fillRect(p - 1, 0, 2, h); g.beginPath(); g.moveTo(p - 6, 0); g.lineTo(p + 6, 0); g.lineTo(p, 9); g.fill(); }
  }
  // odrysowujemy tylko po zmianie czegoś, co widać
  $effect(() => { void app.position; paint(); });
  $effect(() => {
    // podczas grania widok podąża za kursorem
    if (!app.playing || drag || app.position === shownPos) return;
    shownPos = app.position;
    const x = X(app.position);
    if (x > w - 40 || x < GUTTER) x0 = Math.min(maxX, Math.max(0, app.position * px - 60));
  });
  onMount(() => {
    const o = new ResizeObserver(() => { w = Math.max(200, box.clientWidth); h = Math.max(120, box.clientHeight); });
    o.observe(box);
    return () => o.disconnect();
  });

  const spot = (e: MouseEvent) => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  function hit(x: number, y: number): Note | undefined {
    if (x < GUTTER || y < top) return;
    const row = rows[R(y)], s = T(x);
    return row && editor.data.notes.findLast((n) => rowOf(n) === rowOf(row) && s >= n.t - 2 / px && s <= Math.max(n.end, n.t + 6 / px));
  }
  const atEdge = (n: Note, x: number) => X(n.end) - X(n.t) > 14 && X(n.end) - x < 7;
  function down(e: PointerEvent): void {
    if (e.button !== 0) return;
    const [x, y] = spot(e);
    box.focus({ preventScroll: true }); canvas.setPointerCapture(e.pointerId);
    const base = { x, y, dx: 0, dy: 0, t: T(Math.max(GUTTER, x)), keep: new Set<string>() };
    if (y < RULER && x >= GUTTER) { drag = { ...base, kind: 'seek' }; return; }
    if (x < GUTTER) { const row = y >= top && rows[R(y)]; if (row) { app.gesture(); app.pressPad(key(row)); app.releasePad(key(row)); } return; }
    const n = hit(x, y), more = e.shiftKey || e.ctrlKey || e.metaKey;
    if (!n) { drag = { ...base, kind: 'box', keep: more ? editor.sel : new Set() }; editor.sel = drag.keep; return; }
    const id = noteId(n);
    if (more) { const s = new Set(editor.sel); if (!s.delete(id)) s.add(id); editor.sel = s; return; }
    if (!editor.sel.has(id)) editor.sel = new Set([id]);
    drag = { ...base, kind: atEdge(n, x) ? 'size' : 'move', hit: n };
  }
  function move(e: PointerEvent): void {
    const [x, y] = spot(e);
    if (!drag) { const n = hit(x, y); cursor = y < RULER && x >= GUTTER ? 'pointer' : n ? (atEdge(n, x) ? 'ew-resize' : 'grab') : 'default'; return; }
    drag = { ...drag, dx: x - drag.x, dy: y - drag.y };
    if (drag.kind === 'seek' && Math.abs(drag.dx) > 6) drag = { ...drag, kind: 'range' };
    if (drag.kind === 'range') { const bar = 60 / app.project.bpm, o = editor.origin, q = (s: number) => Math.max(0, Math.round((s - o) / bar) * bar + o), a = q(drag.t), b = q(T(x)); app.section = Math.abs(a - b) > 0.05 ? { a: Math.min(a, b), b: Math.min(app.length || total, Math.max(a, b)) } : null; }
    if (drag.kind === 'box') {
      const [l, r] = [T(Math.min(drag.x, x)), T(Math.max(drag.x, x))], [a, b] = [R(Math.min(drag.y, y)), R(Math.max(drag.y, y))];
      editor.sel = new Set([...drag.keep, ...editor.data.notes.filter((n) => { const i = rowIndex.get(rowOf(n))!; return n.end >= l && n.t <= r && i >= a && i <= b; }).map(noteId)]);
    }
  }
  function up(): void {
    const d = drag;
    if (!d) return;
    if (d.kind === 'seek') app.seek(Math.max(0, Math.min(app.length, d.t)));
    else if (d.kind === 'range') app.setSection(app.section);
    else if (d.hit && (Math.abs(d.dx) > 3 || Math.abs(d.dy) > 3)) editor.update(shifted);
    drag = null;
  }
  function add(e: MouseEvent): void {
    const [x, y] = spot(e);
    if (x < GUTTER || y < top || hit(x, y)) return;
    const row = rows[R(y)];
    if (!row) return;
    const at = editor.at(editor.snap ? T(x) - editor.grid / 2 : T(x));
    editor.add({ page: many ? app.page : row.page, r: row.r, c: row.c, t: at, end: at + (editor.grid || 0.2) * 0.95 });
  }
  function wheel(e: WheelEvent): void {
    e.preventDefault();
    if (e.ctrlKey) { const [x] = spot(e), at = T(x); editor.zoom = Math.min(1200, Math.max(fit, px * Math.exp(-e.deltaY / 300))); x0 = Math.max(0, at * editor.zoom - (x - GUTTER)); return; }
    const side = e.shiftKey || !maxY ? e.deltaY + e.deltaX : e.deltaX;
    x0 = Math.min(maxX, Math.max(0, x0 + side)); if (side !== e.deltaY + e.deltaX) y0 = Math.min(maxY, Math.max(0, y0 + e.deltaY));
  }
  function keydown(e: KeyboardEvent): void {
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), step = editor.grid || 0.01;
    const rowMove = (d: number) => editor.update((n) => { const to = rows[(rowIndex.get(rowOf(n)) ?? 0) + d]; return to ? { ...n, page: many ? n.page : to.page, r: to.r, c: to.c } : n; });
    const nudge = (d: number) => { const min = Math.min(...editor.selected.map((n) => n.t)), s = Math.max(-min, d); editor.update((n) => ({ ...n, t: n.t + s, end: n.end + s })); };
    if (mod && k === 'a') editor.all();
    else if (mod && k === 'c') editor.copy();
    else if (mod && k === 'x') { editor.copy(); editor.remove(); }
    else if (mod && k === 'v') editor.paste();
    else if (mod && k === 'd') editor.duplicate();
    else if (mod) return;
    else if (k === 'delete' || k === 'backspace') editor.remove();
    else if (k === 'escape' && editor.sel.size) editor.sel = new Set();
    else if (k === 'arrowleft') { if (editor.sel.size) nudge(-step); else app.seek(Math.max(0, app.position - step)); }
    else if (k === 'arrowright') { if (editor.sel.size) nudge(step); else app.seek(Math.min(app.length, app.position + step)); }
    else if (k === 'arrowup' && editor.sel.size) rowMove(-1);
    else if (k === 'arrowdown' && editor.sel.size) rowMove(1);
    else return;
    e.preventDefault(); e.stopPropagation();
  }
</script>
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div class="line" bind:this={box} tabindex="0" role="application" aria-label={t('Song timeline')} onkeydown={keydown}>
  <canvas bind:this={canvas} style:cursor onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={() => (drag = null)} ondblclick={add} onwheel={wheel}></canvas>
  {#if !rows.length}<p class="muted">{t('This song is empty. Press “Record new song” and play, or put sounds on the pads first.')}</p>{/if}
</div>
<style>
  .line { position: relative; width: 100%; height: 100%; border-radius: 12px; overflow: hidden; background: #0c0d0f; }
  canvas { display: block; width: 100%; height: 100%; touch-action: none; }
  .line:focus-visible { outline-offset: -2px; }
  p { position: absolute; inset: 40% 12% auto; text-align: center; pointer-events: none; }
</style>
