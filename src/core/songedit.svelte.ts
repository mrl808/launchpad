import { app } from './app.svelte';
import { fromNotes, snapTo, toNotes, type Note } from './timeline';

export const noteId = (n: Note) => `${n.t}|${n.page}|${n.r}|${n.c}`;
/** Zaznaczanie i zmienianie nut utworu. Nuty rozpoznajemy po miejscu, bo po zmianie kolejność jest inna. */
class SongEditor {
  sel = $state.raw<Set<string>>(new Set());
  /** siatka przyciągania w ćwierćnutach, 0 = dowolnie */
  snap = $state(0.25);
  /** piksele na sekundę; 0 = cały utwór na ekranie */
  zoom = $state(0);
  private clip = $state.raw<Note[]>([]);
  readonly data = $derived(toNotes(app.project.song));
  readonly selected = $derived(this.data.notes.filter((n) => this.sel.has(noteId(n))));
  get canPaste(): boolean { return this.clip.length > 0; }
  /** Siatka w sekundach; nagranie ma pierwszą miarę przesuniętą o `origin`. */
  get grid(): number { return (this.snap * 60) / app.project.bpm; }
  get origin(): number { const a = app.project.auto; return a ? a.offset % (60 / app.project.bpm) : 0; }
  at(t: number): number { return this.snap ? Math.max(0, snapTo(t - this.origin, this.grid) + this.origin) : Math.max(0, t); }

  save(notes: Note[], select: Note[]): void {
    const { turns } = this.data;
    app.edit((p) => { p.song = fromNotes(notes, turns); });
    this.sel = new Set(select.map(noteId));
  }
  /** Podmienia zaznaczone nuty na zmienione. */
  update(fn: (n: Note) => Note): void {
    if (!this.selected.length) return;
    const next = this.selected.map(fn);
    this.save([...this.data.notes.filter((n) => !this.sel.has(noteId(n))), ...next], next);
  }
  add(n: Omit<Note, 'i'>): void { const x = { ...n, i: app.project.song.length }; this.save([...this.data.notes, x], [x]); }
  remove(): void { if (this.selected.length) this.save(this.data.notes.filter((n) => !this.sel.has(noteId(n))), []); }
  align(): void { const g = this.grid || 15 / app.project.bpm; this.update((n) => { const t = Math.max(0, snapTo(n.t - this.origin, g) + this.origin); return { ...n, t, end: n.end - n.t + t }; }); }
  all(): void { this.sel = new Set(this.data.notes.map(noteId)); }
  copy(): void { if (this.selected.length) this.clip = this.selected; }
  /** Wkleja od podanej chwili, z zachowaniem odstępów. */
  paste(at = app.position): void {
    if (!this.clip.length) return;
    const from = Math.min(...this.clip.map((n) => n.t)), d = this.at(at) - from, i = app.project.song.length;
    const next = this.clip.map((n, k) => ({ ...n, t: n.t + d, end: n.end + d, i: i + k }));
    this.save([...this.data.notes, ...next], next);
  }
  /** Kopia zaraz za zaznaczeniem, równo co takt. */
  duplicate(): void {
    this.copy();
    if (!this.clip.length) return;
    const bar = 240 / app.project.bpm, from = Math.min(...this.clip.map((n) => n.t)), to = Math.max(...this.clip.map((n) => n.t));
    this.paste(from + Math.max(1, Math.ceil((to - from + 0.01) / bar)) * bar);
  }
}
export const editor = new SongEditor();
