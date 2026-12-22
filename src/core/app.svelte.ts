import { EngineClient, type OutputDevice } from '../engine/client';
import { DEFAULT_FX } from '../engine/dsp';
import { INSTRUMENTS, type Fx, type Trigger } from '../engine/protocol';
import { FLASH, identify, rankPort, type Device } from '../midi/launchpad';
import { exportLpad, importSong, wav } from './files';
import { message, t, tn } from './i18n.svelte';
import { LedPlayer, rgb, scale } from './leds';
import { arrange, drumFor, noteName } from './midi';
import { accuracy, loopWindow, practiceSteps, type PracticeStep, type Score } from './practice';
import { builtins } from './songs';
import { store, type Settings } from './storage';
import { cell, newPad, newProject, padCell, padKey, parseKey, songLength, uid, type Loop, type LoopEvent, type Pad, type PadSound, type Project, type SongEvent } from './types';

export type View = 'pads' | 'seq' | 'keys' | 'mixer';
export type PlayMode = 'listen' | 'practice';
type Source = 'user' | 'song' | 'loop';
const EARLY = 0.45; // s przed czasem, gdy trafienie w trybie nauki już się liczy
const LOOK = 0.09; // s zapasu przy planowaniu dźwięków
export const SCALES: Record<string, { name: string; steps: number[] }> = {
  major: { name: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] }, minor: { name: 'Minor', steps: [0, 2, 3, 5, 7, 8, 10] },
  pentaMinor: { name: 'Minor pentatonic', steps: [0, 3, 5, 7, 10] }, pentaMajor: { name: 'Major pentatonic', steps: [0, 2, 4, 7, 9] },
  blues: { name: 'Blues', steps: [0, 3, 5, 6, 7, 10] }, dorian: { name: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
  harmonic: { name: 'Harmonic minor', steps: [0, 2, 3, 5, 7, 8, 11] }, chromatic: { name: 'Chromatic', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
};

class App {
  engine = new EngineClient();
  settings = $state<Settings>(store.settings());
  library = $state.raw<Project[]>([]);
  project = $state<Project>(newProject());
  view = $state<View>('pads');
  page = $state(0);
  selected = $state<string | null>(null);
  editing = $state(false);
  toast = $state<{ text: string; error: boolean } | null>(null);
  busy = $state('');
  started = $state(false);

  // odtwarzanie utworu
  mode = $state<PlayMode>('listen');
  playing = $state(false);
  position = $state(0);
  length = $state(0);
  speed = $state(1);
  score = $state<Score | null>(null);
  finished = $state(false);
  inSetlist = $state(-1);

  // transport, pętle, sekwencer
  beat = $state(0);
  running = $state(false);
  metronome = $state(false);
  loopBars = $state(2);
  recQuant = $state(0.25);
  recState = $state<'off' | 'armed' | 'waiting' | 'on'>('off');
  seqOn = $state(false);
  pattern = $state(0);
  seqPage = $state(0);
  take = $state(false);
  fx = $state<Fx>({ ...DEFAULT_FX });
  wavRec = $state(false);
  wavTime = $state(0);

  // klawisze
  inst = $state(0);
  root = $state(0);
  scaleId = $state('minor');
  octave = $state(3);

  midiStatus = $state('Looking for a Launchpad…');
  deviceName = $state('');
  outputs = $state<{ id: string; name: string }[]>([]);
  audioDevices = $state<OutputDevice[]>([]);
  private audio = $state<{ rate: number; ms: number } | null>(null);
  get audioInfo(): string { return this.audio ? t('{0} kHz, about {1} ms', this.audio.rate / 1000, this.audio.ms.toFixed(0)) : ''; }
  canUndo = $state(false);
  canRedo = $state(false);

  readonly frame = new Int32Array(81);
  readonly playingKeys = new Map<string, number>();
  private leds = new LedPlayer((p) => this.ledPage(p));
  /** pady, których ostatnie naciśnięcie uruchomiło dźwięk bez końca */
  private endless = new Set<string>();
  private ledPaged = false;
  private device: Device | null = null;
  private out: MIDIOutput | null = null;
  private input: MIDIInput | null = null;
  private extOut: MIDIOutput | null = null;
  private midi: MIDIAccess | null = null;
  private sent = new Int32Array(81).fill(-1);
  private lastSend = 0;
  private cycle = new Map<string, number>();
  private wrong = new Map<number, number>();
  /** pad świeci co najmniej chwilę, nawet gdy dźwięk trwa kilkadziesiąt ms */
  private glow = new Map<string, number>();
  /** krótkie zgaszenie po trafieniu, żeby było widać powtórzoną nutę */
  private blank = new Map<string, number>();
  private down = new Map<string, number>();
  private pendingLit: { t: number; fn: () => void }[] = [];
  private wormTimer: ReturnType<typeof setTimeout> | undefined;

  private songT0 = 0; // czas silnika odpowiadający pozycji 0
  private songPos = 0;
  private songI = 0;
  private backI = 0;
  private steps: PracticeStep[] = [];
  private stepI = 0;
  private stepHit = new Set<string>();
  private early = new Set<string>();
  private noteId = 0;

  private beat0 = 0;
  private scheduled = 0;
  private recStart = 0;
  private recEnd = 0;
  private recEvents: LoopEvent[] = [];
  private takeStart = 0;
  private takeEvents: SongEvent[] = [];
  private wavL: Float32Array[] = [];
  private wavR: Float32Array[] = [];
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private decoder = new OfflineAudioContext(2, 1, 48000);
  private loadId = 0;

  // ── start ────────────────────────────────────────────────
  async init(): Promise<void> {
    this.engine.onEnd = (key) => this.voiceEnded(key);
    this.engine.onRec = (l, r, done) => this.wavChunk(l, r, done);
    this.engine.onNativeError = (m) => { this.say(t('Audio: {0}. Switching back to the system output.', message(m)), true); void this.setOutput('web', ''); };
    await this.refresh();
    const first = this.library.find((p) => p.id === this.settings.current) ?? this.library[0];
    this.use(first);
    const o = this.settings.output;
    if (o.api !== 'web' && this.engine.hasNative) await this.setOutput(o.api, o.name);
    else await this.setOutput('web', '');
    this.engine.post({ t: 'fx', fx: $state.snapshot(this.fx) });
    void this.initMidi();
    setInterval(() => this.tick(), 20);
    const draw = () => { this.render(); requestAnimationFrame(draw); };
    requestAnimationFrame(draw);
    // karta w tle nie dostaje klatek, a światła urządzenia mają działać dalej
    setInterval(() => { if (document.hidden) this.render(); }, 50);
    addEventListener('beforeunload', () => { this.flushSave(); for (const m of this.device?.exit ?? []) this.out?.send(m); });
    await this.loadSamples(this.project);
  }

  say(text: string, error = false): void {
    const t = { text, error };
    this.toast = t;
    setTimeout(() => { if (this.toast?.text === text) this.toast = null; }, error ? 8000 : 4000);
  }
  gesture(): void { this.engine.resume(); this.started = true; }

  // ── dźwięk ───────────────────────────────────────────────
  async setOutput(api: 'web' | 'asio' | 'wasapi', name: string): Promise<void> {
    this.stopAll();
    const o = this.settings.output;
    try {
      const i = await this.engine.open({ api, name, frames: o.frames, queue: o.queue });
      this.settings.output = { ...o, api, name };
      this.audio = { rate: i.rate, ms: i.latencyMs };
      this.saveSettings();
    } catch (e) {
      this.say(t('Could not open “{0}”: {1}. Using the system output.', name, message(e)), true);
      if (api !== 'web') await this.setOutput('web', '');
    }
  }
  async scanAudio(): Promise<void> {
    try {
      // Skanowanie zwalnia sterownik, więc potem otwieramy go ponownie.
      this.audioDevices = await this.engine.devices();
      const o = this.settings.output;
      if (o.api !== 'web') await this.setOutput(o.api, o.name);
      if (!this.audioDevices.some((d) => d.api === 'asio')) this.say(t('No ASIO driver found. Install your sound card\'s driver or ASIO4ALL.'), true);
    } catch (e) { this.say(message(e), true); }
  }
  saveSettings(): void { store.saveSettings($state.snapshot(this.settings)); }
  setFx(p: Partial<Fx>): void { Object.assign(this.fx, p); this.engine.post({ t: 'fx', fx: $state.snapshot(this.fx) }); }
  pushChannels(): void {
    this.project.channels.forEach((c, i) => this.engine.post({ t: 'channel', i, gain: c.mute ? 0 : c.volume, delay: c.delay, reverb: c.reverb }));
  }

  async decode(b: Uint8Array): Promise<{ l: Float32Array; r: Float32Array | null; rate: number }> {
    const a = await this.decoder.decodeAudioData(b.slice().buffer as ArrayBuffer);
    return { l: a.getChannelData(0), r: a.numberOfChannels > 1 ? a.getChannelData(1) : null, rate: a.sampleRate };
  }
  private async loadSamples(p: Project): Promise<void> {
    const mine = ++this.loadId;
    const ids = new Set<string>(Object.keys(p.samples));
    for (const pad of Object.values(p.pads)) for (const s of pad.sounds) if (s.kind === 'sample') ids.add(s.id);
    for (const t of p.seq.tracks) if (t.sound.kind === 'sample') ids.add(t.sound.id);
    const need = [...ids].filter((id) => !id.startsWith('kit:') && !this.engine.has(id));
    let done = 0, failed = 0;
    if (need.length) this.busy = t('Loading sounds…');
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let id = need.pop(); id; id = need.pop()) {
        if (mine !== this.loadId) return;
        try {
          const b = id.startsWith('url:') ? new Uint8Array(await (await fetch('./' + id.slice(4))).arrayBuffer()) : await store.sample(id);
          if (!b) throw new Error('missing');
          const s = await this.decode(b);
          if (mine !== this.loadId) return;
          this.engine.load(id, s.l, s.r, s.rate);
        } catch { failed++; }
        if (++done % 8 === 0) this.busy = `${t('Loading sounds…')} ${done}`;
      }
    }));
    if (mine !== this.loadId) return;
    this.busy = '';
    if (failed) this.say(t('Sounds that failed to load: {0}', failed), true);
  }

  // ── biblioteka ───────────────────────────────────────────
  async refresh(): Promise<void> {
    let own: Project[] = [];
    try { own = await store.projects(); } catch (e) { this.say(t('Library unavailable: {0}', message(e)), true); }
    own.sort((a, b) => b.updated - a.updated);
    this.library = [...own, ...builtins()];
  }
  private use(p: Project): void {
    this.stopAll();
    const old = this.project;
    this.project = structuredClone($state.snapshot(p) as Project);
    const keep = new Set(Object.keys(this.project.samples));
    if (old.id !== p.id) for (const id of Object.keys(old.samples)) if (!keep.has(id)) this.engine.unload(id);
    this.page = 0; this.pattern = 0; this.selected = null; this.score = null; this.finished = false; this.position = 0;
    this.length = songLength(this.project);
    this.undoStack = []; this.redoStack = []; this.canUndo = this.canRedo = false;
    this.pushChannels();
    this.settings.current = p.id; this.saveSettings();
  }
  async open(id: string): Promise<void> {
    this.flushSave();
    const p = id === this.project.id ? this.project : this.library.find((x) => x.id === id);
    if (!p) return;
    this.use(p);
    await this.loadSamples(this.project);
  }
  async create(): Promise<void> {
    const p = newProject({ title: t('New project') });
    await store.save(p);
    await this.refresh();
    await this.open(p.id);
  }
  async importFiles(files: File[]): Promise<void> {
    let last = '';
    for (const f of files) {
      this.busy = t('Importing {0}…', f.name);
      try {
        const { project, files: samples, warnings } = await importSong(f.name, new Uint8Array(await f.arrayBuffer()));
        await store.saveAll(project, samples);
        last = project.id;
        this.say(`${t('Added “{0}”', project.title)}${warnings.length ? `. ${warnings.join('. ')}` : ''}`);
      } catch (e) { this.say(`${f.name}: ${message(e)}`, true); }
    }
    this.busy = '';
    await this.refresh();
    if (last) await this.open(last);
  }
  async remove(id: string): Promise<void> {
    const p = this.library.find((x) => x.id === id);
    if (!p || p.source === 'builtin') return;
    if (id === this.project.id) { clearTimeout(this.saveTimer); this.saveTimer = undefined; }
    const keep = new Set(this.library.filter((x) => x.id !== id).flatMap((x) => Object.keys(x.samples)));
    await store.remove(p, keep);
    this.settings.setlist = this.settings.setlist.filter((s) => s.project !== id);
    this.saveSettings();
    await this.refresh();
    if (id === this.project.id) await this.open(this.library[0].id);
  }
  async exportProject(): Promise<void> {
    const p = $state.snapshot(this.project) as Project;
    const m = new Map<string, Uint8Array>();
    for (const id of Object.keys(p.samples)) { const b = await store.sample(id); if (b) m.set(id, b); }
    const z = await exportLpad(p, m);
    this.download(new Blob([z as Uint8Array<ArrayBuffer>]), `${tn(p.title)}.lpad`);
  }
  download(b: Blob, name: string): void {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b);
    a.download = name.replace(/[\\/:*?"<>|]/g, '_');
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  // ── edycja ───────────────────────────────────────────────
  /** Zmiana projektu z możliwością cofnięcia; wbudowany utwór staje się kopią. */
  edit(fn: (p: Project) => void, undo = true): void {
    if (undo) {
      this.undoStack.push(JSON.stringify($state.snapshot(this.project)));
      if (this.undoStack.length > 40) this.undoStack.shift();
      this.redoStack = [];
    }
    if (this.project.source === 'builtin') {
      this.project.id = uid(); this.project.source = 'own'; this.project.title = `${tn(this.project.title)} ${t('(my version)')}`;
      this.settings.current = this.project.id; this.saveSettings();
    }
    fn(this.project);
    this.changed();
  }
  private changed(): void {
    this.canUndo = this.undoStack.length > 0; this.canRedo = this.redoStack.length > 0;
    this.length = songLength(this.project);
    this.project.updated = Date.now();
    this.pushChannels();
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flushSave(), 600);
  }
  private flushSave(): void {
    if (this.saveTimer === undefined) return;
    clearTimeout(this.saveTimer); this.saveTimer = undefined;
    const p = $state.snapshot(this.project) as Project;
    this.library = this.library.some((x) => x.id === p.id) ? this.library.map((x) => (x.id === p.id ? p : x)) : [p, ...this.library];
    store.save(p).catch((e) => this.say(t('Could not save: {0}', message(e)), true));
  }
  undo(): void { this.swap(this.undoStack, this.redoStack); }
  redo(): void { this.swap(this.redoStack, this.undoStack); }
  private swap(from: string[], to: string[]): void {
    const s = from.pop();
    if (!s) return;
    if (this.playing) this.pause();
    const { id, source } = this.project;
    to.push(JSON.stringify($state.snapshot(this.project)));
    const old = JSON.parse(s) as Project;
    // cofnięcie nie nadpisuje utworu wbudowanego, zostaje kopia
    this.project = { ...old, id, source: old.source === 'builtin' ? source : old.source };
    this.changed();
    void this.loadSamples(this.project);
  }
  editPad(key: string, p: Partial<Pad>, undo = true): void { this.edit((j) => { j.pads[key] = { ...(j.pads[key] ?? newPad()), ...p }; }, undo); }
  clearPad(key: string): void { this.edit((j) => { delete j.pads[key]; delete j.leds[key]; }); }
  swapPads(a: string, b: string, copy: boolean): void {
    if (a === b) return;
    this.edit((j) => {
      const pa = $state.snapshot(j.pads[a]), pb = $state.snapshot(j.pads[b]);
      if (pa) j.pads[b] = pa as Pad; else delete j.pads[b];
      if (!copy) { if (pb) j.pads[a] = pb as Pad; else delete j.pads[a]; }
    });
    this.selected = b;
  }
  /** Wgrywa pliki na kolejne pady, zaczynając od wskazanego. */
  async dropFiles(key: string, files: File[]): Promise<void> {
    const audio = files.filter((f) => f.type.startsWith('audio/') || /\.(wav|mp3|ogg|flac|m4a|aac|opus|webm)$/i.test(f.name));
    if (!audio.length) return this.say(t('These are not sound files'), true);
    const [pg, r, c] = parseKey(key);
    const added: { key: string; pad: Pad; id: string; name: string }[] = [];
    for (let i = 0; i < audio.length && r * 8 + c + i < 64; i++) {
      const f = audio[i], at = r * 8 + c + i;
      try {
        const id = await this.addSample(new Uint8Array(await f.arrayBuffer()));
        const k = padKey(pg, at >> 3, at & 7);
        added.push({ key: k, id, name: f.name, pad: { ...(this.project.pads[k] ?? newPad()), name: f.name.replace(/\.\w+$/, ''), sounds: [{ kind: 'sample', id }], start: 0, end: 1 } });
      } catch { this.say(t('Cannot read the file {0}', f.name), true); }
    }
    if (added.length) this.edit((j) => { for (const a of added) { j.pads[a.key] = a.pad; j.samples[a.id] = a.name; } });
    this.selected = key;
  }
  async addSample(b: Uint8Array): Promise<string> {
    const s = await this.decode(b);
    const id = `s/${uid()}`;
    await store.putSample(id, b);
    this.engine.load(id, s.l, s.r, s.rate);
    return id;
  }
  async setPlayTrack(id: number): Promise<void> { this.stopSong(); this.edit((p) => arrange(p, id)); this.page = 0; }

  // ── granie padów ─────────────────────────────────────────
  private trigger(voice: string, s: PadSound, p: Pick<Pad, 'volume' | 'pan' | 'pitch' | 'start' | 'end' | 'reverse' | 'attack' | 'release' | 'channel' | 'choke'>, loop: number, at?: number): void {
    const t: Trigger = {
      t: 'trig', key: voice, at, gain: p.volume, pan: p.pan, channel: p.channel, choke: p.choke, attack: p.attack, release: p.release, mono: true,
      src: s.kind === 'sample' ? { kind: 'sample', id: s.id, start: p.start, end: p.end, rate: 2 ** (p.pitch / 12), reverse: p.reverse, loop } : { kind: 'synth', inst: s.inst, note: s.note + p.pitch },
    };
    this.engine.post(t);
  }
  private later(at: number | undefined, fn: () => void): void { if (at === undefined || at <= this.engine.now()) fn(); else this.pendingLit.push({ t: at, fn }); }

  pressPad(key: string, source: Source = 'user', at?: number): void {
    const pad = this.project.pads[key];
    const [pg, r, c] = parseKey(key);
    const voice = 'pad:' + key;
    const stopping = !!pad?.sounds.length && pad.mode === 'loop' && this.playingKeys.has(voice);
    // przed zaliczeniem kroku nauki, bo ono może ustawić kolejkę od nowa
    const n = this.cycle.get(key) ?? 0;
    if (!stopping) this.cycle.set(key, n + 1);
    if (source === 'user') {
      if (this.selected !== key) this.selected = key;
      this.practiceHit(key, pg, r, c);
      this.capture({ key, on: true });
      this.extOut?.send([0x90, 16 * r + c, 100]);
    }
    if (!pad?.sounds.length) {
      if (source === 'user') this.leds.effect(padCell(r, c), 0x404040, this.engine.now(), 'ripple');
      this.playLeds(key, n, at);
      return;
    }
    if (at === undefined && pad.quant > 0) {
      this.ensureTransport();
      at = this.timeOf(Math.ceil(this.beatAt(this.engine.now() + 0.005) / pad.quant) * pad.quant);
    }
    if (stopping) { this.engine.post({ t: 'off', key: voice, at }); return; }
    const s = pad.sounds[n % pad.sounds.length];
    const loop = pad.mode === 'loop' ? 0 : s.kind === 'sample' ? s.loop ?? 1 : 1;
    if (loop === 0 && pad.mode === 'oneshot') this.endless.add(key); else this.endless.delete(key);
    this.trigger(voice, s, pad, loop, at);
    this.playingKeys.set(voice, at ?? this.engine.now());
    // syntezator w trybie jednorazowym musi się sam skończyć
    if (s.kind === 'synth' && pad.mode === 'oneshot') this.engine.post({ t: 'off', key: voice, at: (at ?? this.engine.now()) + 0.35 });
    this.playLeds(key, n, at);
    if (s.kind === 'sample' && s.wormhole !== undefined && source === 'user' && !this.practicing) {
      const w = s.wormhole;
      clearTimeout(this.wormTimer);
      this.wormTimer = setTimeout(() => this.setPage(w), 100);
    }
  }
  private playLeds(key: string, n: number, at?: number): void {
    const anims = this.project.leds[key];
    const [, r, c] = parseKey(key);
    this.later(at, () => {
      const now = this.engine.now();
      if (this.project.pads[key]) this.glow.set(key, now + 0.14);
      if (anims?.length) this.leds.play(key, $state.snapshot(anims[n % anims.length]), now);
      else if (this.settings.effect !== 'none' && this.project.pads[key] && !this.practicing) this.leds.effect(padCell(r, c), rgb(this.project.pads[key].color), now, this.settings.effect);
    });
  }
  releasePad(key: string, source: Source = 'user', at?: number): void {
    const pad = this.project.pads[key];
    if (source === 'user') { const [, r, c] = parseKey(key); this.capture({ key, on: false }); this.extOut?.send([0x80, 16 * r + c, 0]); }
    this.later(at, () => this.leds.release(key, this.engine.now()));
    if (!pad) return;
    const held = this.endless.delete(key);
    if (pad.mode !== 'hold' && !held) return;
    // Pad z wyrównaniem startuje później niż naciśnięcie, więc musi zagrać choć chwilę.
    const start = this.playingKeys.get('pad:' + key) ?? 0;
    const now = this.engine.now();
    this.engine.post({ t: 'off', key: 'pad:' + key, at: at ?? (start > now ? start + 0.12 : undefined) });
  }
  playNote(note: number, inst: number, on: boolean, source: Source = 'user', at?: number): void {
    const id = INSTRUMENTS[inst], voice = `key:${id}:${note}`;
    if (source === 'user') { this.capture({ note, inst: id, on }); this.extOut?.send([on ? 0x90 : 0x80, note, on ? 100 : 0]); }
    if (on) {
      this.trigger(voice, { kind: 'synth', inst: id, note }, { ...newPad(), channel: 7, volume: 0.9 }, 1, at);
      this.playingKeys.set(voice, at ?? this.engine.now());
    } else this.engine.post({ t: 'off', key: voice, at });
  }
  private voiceEnded(key: string): void { this.playingKeys.delete(key); }
  preview(id: string): void { this.trigger('preview', { kind: 'sample', id }, { ...newPad(), channel: 0 }, 1); }

  stopAll(): void {
    this.stopSong();
    this.seqOn = false; this.running = false; this.recState = 'off'; this.metronome = false;
    if (this.take) this.stopTake();
    this.engine.post({ t: 'panic' });
    this.playingKeys.clear(); this.leds.clear(); this.glow.clear(); this.pendingLit = []; this.cycle.clear(); this.down.clear();
    clearTimeout(this.wormTimer);
    if (this.fx.stutter) this.setFx({ stutter: 0 });
  }
  /** Wybranie strony, także tej samej, ustawia jej pady na pierwszy dźwięk i światło. */
  private rewind(page: number): void { for (const k of this.cycle.keys()) if (k.startsWith(page + '-')) this.cycle.delete(k); }
  /** Zmiana strony zapisana w animacji świateł. W nauce stronę wyznacza bieżący krok. */
  private ledPage(p: number): void { if (this.practicing) return; this.setPage(p); this.ledPaged = this.playing; }
  setPage(p: number): void { if (p >= 0 && p < this.project.pages) { clearTimeout(this.wormTimer); this.rewind(p); this.page = p; if (this.take) this.takeEvents.push({ t: this.engine.now() - this.takeStart, type: 'page', page: p, r: 0, c: 0 }); } }

  // ── utwór ────────────────────────────────────────────────
  get practicing(): boolean { return this.playing && this.mode === 'practice'; }
  toggleSong(): void { if (this.playing) this.pause(); else this.play(); }
  play(): void {
    if (!this.length) return this.say(t('This project has no song yet. Record one with “Record song”.'));
    if (this.position >= this.length - 0.01 || this.finished) this.position = 0;
    this.finished = false;
    if (this.view !== 'pads') this.view = 'pads';
    this.steps = practiceSteps(this.project.song);
    if (this.mode === 'practice' && (!this.score || this.position === 0)) this.score = { hits: 0, wrong: 0, combo: 0, best: 0, total: this.steps.reduce((s, x) => s + x.keys.length, 0) };
    if (this.mode === 'listen') this.score = null;
    this.seekTo(this.position);
    this.playing = true;
  }
  private silenceSong(): void {
    for (const k of this.playingKeys.keys()) if (k.startsWith('pad:')) this.engine.post({ t: 'off', key: k });
    // zaplanowany na zaraz podkład też trzeba uciszyć
    this.engine.post({ t: 'panic' });
    this.playingKeys.clear(); this.pendingLit = []; this.leds.clear();
    if (this.running) this.scheduled = this.beatAt(this.engine.now());
  }
  pause(): void { if (!this.playing) return; this.playing = false; this.position = Math.max(0, Math.min(this.length, this.songPos)); this.silenceSong(); }
  stopSong(): void { const was = this.playing; this.playing = false; this.inSetlist = -1; this.position = 0; if (was) this.silenceSong(); }
  seek(s: number): void { this.position = s; this.finished = false; if (this.playing) { this.silenceSong(); this.seekTo(s); } }
  setSpeed(v: number): void { this.speed = v; if (this.playing) { this.songT0 = this.engine.now() - this.songPos / v; } }
  setMode(m: PlayMode): void { if (this.mode === m) return; const was = this.playing; if (was) this.pause(); this.mode = m; this.score = null; if (was) this.play(); }
  private seekTo(s: number): void {
    this.songPos = s;
    this.songT0 = this.engine.now() + 0.08 - s / this.speed;
    this.songI = this.project.song.findIndex((e) => e.t >= s - 1e-6);
    if (this.songI < 0) this.songI = this.project.song.length;
    this.backI = this.project.backing.findIndex((e) => e.t >= s - 1e-6);
    if (this.backI < 0) this.backI = this.project.backing.length;
    this.stepI = this.steps.findIndex((e) => e.t >= s - 1e-6);
    if (this.stepI < 0) this.stepI = this.steps.length;
    this.stepHit.clear(); this.early.clear(); this.cycle.clear(); this.ledPaged = false;
    const pg = this.project.song.slice(0, this.songI + 1).findLast((e) => e.type === 'page');
    this.page = this.mode === 'practice' ? this.steps[this.stepI]?.page ?? 0 : pg?.page ?? 0;
  }
  private tickSong(now: number): void {
    const p = this.project;
    let pos = (now - this.songT0) * this.speed;
    const step = this.steps[this.stepI];
    let horizon = pos + LOOK * this.speed;
    if (this.mode === 'practice' && step) {
      // zegar czeka, aż zagrasz właściwe pady
      if (pos > step.t) { pos = step.t; this.songT0 = now - pos / this.speed; }
      horizon = Math.min(horizon, step.t - 1e-4);
    }
    this.songPos = pos;
    this.position = Math.max(0, pos);
    const at = (t: number) => this.songT0 + t / this.speed;
    for (; this.backI < p.backing.length && p.backing[this.backI].t <= horizon; this.backI++) {
      const n = p.backing[this.backI];
      this.engine.post({
        t: 'trig', key: `song:${this.noteId++ % 512}`, at: at(n.t), gain: n.vel, pan: 0, channel: 5, choke: 0, attack: 0, release: 0.05, mono: false,
        src: n.inst === 'drum' ? { kind: 'sample', id: 'kit:' + drumFor(n.note), start: 0, end: 1, rate: 1, reverse: false, loop: 1 } : { kind: 'synth', inst: n.inst, note: n.note, dur: n.dur / this.speed },
      });
    }
    if (this.mode === 'listen') {
      for (; this.songI < p.song.length && p.song[this.songI].t <= horizon; this.songI++) {
        const e = p.song[this.songI], key = padKey(e.page, e.r, e.c), t = at(e.t);
        if (e.type === 'page') { this.rewind(e.page); this.later(t, () => { this.page = e.page; this.ledPaged = false; }); }
        else if (e.type === 'on') {
          this.later(t, () => { if (this.ledPaged) { this.page = e.page; this.ledPaged = false; } });
          this.pressPad(key, 'song', t);
        }
        else this.releasePad(key, 'song', t);
      }
    }
    const done = this.mode === 'practice' ? this.stepI >= this.steps.length && pos > this.length + 0.4 : pos > this.length + 0.6;
    if (done) this.songDone();
  }
  private songDone(): void {
    this.playing = false; this.finished = true; this.position = this.length; this.leds.clear();
    if (this.score) this.say(t('Finished! Accuracy: {0}%, longest streak: {1}', accuracy(this.score), this.score.best));
    if (this.inSetlist >= 0) {
      if (this.inSetlist + 1 < this.settings.setlist.length) void this.playSetlist(this.inSetlist + 1);
      else { this.inSetlist = -1; this.say(t('End of the queue')); }
    }
  }
  private practiceHit(key: string, pg: number, r: number, c: number): void {
    if (!this.practicing || !this.score) return;
    const step = this.steps[this.stepI];
    if (!step) return;
    const s = this.score;
    const next = this.steps[this.stepI + 1];
    if (step.keys.includes(key) && !this.stepHit.has(key) && this.songPos >= step.t - EARLY * this.speed) {
      this.blank.set(key, this.engine.now() + 0.09);
      this.stepHit.add(key); s.hits++; s.combo++; s.best = Math.max(s.best, s.combo);
      if (this.stepHit.size === step.keys.length) this.advance();
    } else if (next && pg === next.page && next.keys.includes(key) && this.stepHit.size > 0 && !this.early.has(key)) {
      // palce wyprzedziły akord: zalicz na poczet następnego kroku
      this.early.add(key); s.hits++; s.combo++; s.best = Math.max(s.best, s.combo);
    } else if (!step.keys.includes(key)) { s.wrong++; s.combo = 0; this.wrong.set(padCell(r, c), this.engine.now() + 0.2); }
  }
  private advance(): void {
    // zagrane trochę przed czasem: przeskakujemy zegarem, żeby podkład szedł za graczem
    const step = this.steps[this.stepI++];
    this.stepHit = this.early; this.early = new Set();
    const now = this.engine.now();
    if (this.songPos < step.t && step.t - this.songPos < 0.12) this.songT0 = now - step.t / this.speed;
    const next = this.steps[this.stepI];
    if (next) { if (next.reset) this.cycle.clear(); if (next.page !== this.page) this.page = next.page; if (this.stepHit.size === next.keys.length) this.advance(); }
  }

  // ── kolejka ──────────────────────────────────────────────
  setSetlist(list: Settings['setlist']): void { this.settings.setlist = list; this.saveSettings(); }
  enqueue(id: string): void { this.setSetlist([...$state.snapshot(this.settings.setlist), { id: uid(), project: id }]); }
  async playSetlist(i: number): Promise<void> {
    const item = this.settings.setlist[i];
    if (!item) { this.inSetlist = -1; return; }
    await this.open(item.project);
    this.inSetlist = i;
    if (!this.length) { this.say(t('“{0}” has no song, skipping', tn(this.project.title))); return this.playSetlist(i + 1); }
    this.play();
  }
  /** Następny utwór: z kolejki, a bez niej z biblioteki. */
  async skip(d: number): Promise<void> {
    const wasPlaying = this.playing;
    if (this.inSetlist >= 0) return this.playSetlist(Math.max(0, this.inSetlist + d));
    const list = this.library, i = list.findIndex((p) => p.id === this.project.id);
    await this.open(list[(i + d + list.length) % list.length].id);
    if (wasPlaying && this.length) this.play();
  }

  // ── transport, pętle, sekwencer ──────────────────────────
  private beatAt(t: number): number { return ((t - this.beat0) * this.project.bpm) / 60; }
  private timeOf(b: number): number { return this.beat0 + (b * 60) / this.project.bpm; }
  ensureTransport(): void {
    if (this.running) return;
    this.running = true;
    this.beat0 = this.engine.now() + 0.01;
    this.scheduled = 0;
  }
  stopTransport(): void {
    this.running = false; this.seqOn = false; this.recState = 'off';
    for (const l of this.project.loops) this.silenceLoop(l);
  }
  setBpm(bpm: number): void {
    bpm = Math.min(300, Math.max(30, Math.round(bpm) || 120));
    const b = this.beatAt(this.engine.now());
    this.edit((p) => { p.bpm = bpm; }, false);
    this.beat0 = this.engine.now() - (b * 60) / bpm;
    this.setFx({ delayTime: Math.min(1.9, 45 / bpm) });
  }
  private taps: number[] = [];
  tap(): void {
    const now = performance.now();
    if (now - (this.taps.at(-1) ?? 0) > 2000) this.taps = [];
    this.taps.push(now);
    if (this.taps.length > 6) this.taps.shift();
    if (this.taps.length >= 3) this.setBpm(60000 / ((now - this.taps[0]) / (this.taps.length - 1)));
  }
  toggleSeq(): void { this.seqOn = !this.seqOn; if (this.seqOn) this.ensureTransport(); }
  toggleMetronome(): void { this.metronome = !this.metronome; if (this.metronome) this.ensureTransport(); }
  toggleLoops(): void { if (this.running) this.stopTransport(); else this.ensureTransport(); }

  toggleRec(): void {
    if (this.recState === 'on') {
      // skrócenie nagrania do pełnego taktu
      const bars = Math.max(1, Math.ceil((this.beatAt(this.engine.now()) - this.recStart) / 4 - 0.1));
      this.recEnd = this.recStart + bars * 4;
      return;
    }
    if (this.recState !== 'off') { this.recState = 'off'; return; }
    this.recEvents = [];
    if (!this.running) { this.recState = 'armed'; return; }
    this.recStart = Math.ceil(this.beatAt(this.engine.now()) / 4) * 4;
    this.recEnd = this.recStart + this.loopBars * 4;
    this.recState = 'waiting';
  }
  private capture(e: { on: boolean; key?: string; note?: number; inst?: LoopEvent['inst'] }): void {
    const now = this.engine.now();
    if (this.take && e.key) { const [page, r, c] = parseKey(e.key); this.takeEvents.push({ t: now - this.takeStart, type: e.on ? 'on' : 'off', page, r, c }); }
    if (this.recState === 'armed' && e.on) {
      this.ensureTransport(); this.beat0 = now; this.scheduled = 0;
      this.recStart = 0; this.recEnd = this.loopBars * 4; this.recState = 'on';
    }
    const b = this.beatAt(now) - this.recStart;
    // zagranie tuż przed startem taktu liczy się jako „na raz”
    if (this.recState === 'on' || (this.recState === 'waiting' && b > -0.3)) this.recEvents.push({ ...e, b });
  }
  private finishRec(): void {
    const beats = this.recEnd - this.recStart;
    this.recState = 'off';
    const events: LoopEvent[] = [];
    const open = new Map<string, number>(); // przesunięcie wyrównanego naciśnięcia
    const id = (e: LoopEvent) => e.key ?? `${e.inst}${e.note}`;
    for (const e of this.recEvents) {
      if (e.on) {
        const b = this.recQuant ? Math.round(e.b / this.recQuant) * this.recQuant : Math.max(0, e.b);
        open.set(id(e), b - e.b);
        events.push({ ...e, b: b % beats });
      } else if (open.has(id(e))) { events.push({ ...e, b: Math.max(0, e.b + open.get(id(e))!) % beats }); open.delete(id(e)); }
    }
    for (const k of open.keys()) { const on = events.findLast((e) => e.on && id(e) === k)!; events.push({ ...on, on: false, b: beats - 0.02 }); }
    if (!events.some((e) => e.on)) { this.say(t('Nothing was played, no loop created')); return; }
    // Faza względem początku transportu
    const phase = this.recStart % beats;
    for (const e of events) e.b = (e.b + phase) % beats;
    this.edit((p) => { p.loops.push({ id: uid(), name: `Loop ${p.loops.length + 1}`, beats, events, mute: false }); });
  }
  private silenceLoop(l: Loop): void {
    for (const e of l.events) if (e.on) this.engine.post({ t: 'off', key: e.key ? 'pad:' + e.key : `key:${e.inst}:${e.note}` });
  }
  muteLoop(i: number): void {
    const l = this.project.loops[i];
    if (!l) return;
    this.edit((p) => { p.loops[i].mute = !p.loops[i].mute; }, false);
    if (this.project.loops[i].mute) this.silenceLoop(l); else this.ensureTransport();
  }
  removeLoop(i: number): void { this.silenceLoop(this.project.loops[i]); this.edit((p) => { p.loops.splice(i, 1); }); }

  private tickTransport(now: number): void {
    this.beat = Math.max(0, this.beatAt(now));
    if (this.recState === 'waiting' && this.beat >= this.recStart) this.recState = 'on';
    if (this.recState === 'on' && this.beatAt(now) >= this.recEnd - (LOOK * this.project.bpm) / 60 / 2) this.finishRec();
    const to = this.beatAt(now + LOOK);
    // po uśpieniu karty nie nadrabiamy zaległości
    const from = Math.max(this.scheduled, this.beatAt(now) - 0.1);
    if (to <= from) return;
    this.scheduled = to;
    const p = this.project;
    for (const l of p.loops) {
      if (l.mute) continue;
      for (const { e, at } of loopWindow(l.events, l.beats, from, to)) {
        const t = this.timeOf(at);
        if (e.key) { if (e.on) this.pressPad(e.key, 'loop', t); else this.releasePad(e.key, 'loop', t); }
        else this.playNote(e.note!, INSTRUMENTS.indexOf(e.inst!), e.on, 'loop', t);
      }
    }
    if (this.seqOn) {
      for (let s = Math.ceil(from * 4 - 1e-6); s < to * 4 - 1e-6; s++) {
        const i = s % p.seq.steps;
        const t = this.timeOf(s / 4 + (s % 2 ? p.seq.swing * 0.125 : 0));
        p.seq.tracks.forEach((tr, k) => {
          if (!p.seq.patterns[this.pattern][k][i]) return;
          this.trigger(`seq:${k}`, tr.sound, { ...newPad(), volume: tr.volume, channel: tr.channel, choke: k === 3 || k === 4 ? 100 : 0 }, 1, t);
          if (tr.sound.kind === 'synth') this.engine.post({ t: 'off', key: `seq:${k}`, at: t + 15 / p.bpm });
        });
      }
    }
    if (this.metronome || this.recState !== 'off') {
      for (let b = Math.ceil(from - 1e-6); b < to - 1e-6; b++) this.trigger('metro', { kind: 'sample', id: 'kit:rim' }, { ...newPad(), volume: b % 4 ? 0.3 : 0.6, pitch: b % 4 ? 0 : 7, channel: 6 }, 1, this.timeOf(b));
    }
  }
  toggleStep(track: number, step: number): void { const pt = this.pattern; this.edit((p) => { const row = p.seq.patterns[pt][track]; row[step] = !row[step]; }); }

  // ── nagrania ─────────────────────────────────────────────
  toggleTake(): void {
    if (this.take) return this.stopTake();
    this.stopSong();
    this.takeStart = this.engine.now(); this.takeEvents = [{ t: 0, type: 'page', page: this.page, r: 0, c: 0 }];
    this.take = true;
  }
  private stopTake(): void {
    this.take = false;
    const first = this.takeEvents.find((e) => e.type === 'on');
    if (!first) return this.say(t('Nothing was played, song unchanged'));
    const song = this.takeEvents.map((e) => ({ ...e, t: Math.max(0, e.t - first.t) }));
    this.edit((p) => { p.song = song; p.backing = []; delete p.midi; });
    this.say(t('Song saved. Play it with ▶'));
  }
  toggleWav(): void {
    this.wavRec = !this.wavRec;
    if (this.wavRec) { this.wavL = []; this.wavR = []; this.wavTime = 0; }
    this.engine.post({ t: 'rec', on: this.wavRec });
  }
  private wavChunk(l: Float32Array, r: Float32Array, done: boolean): void {
    this.wavL.push(l); this.wavR.push(r); this.wavTime += l.length / this.engine.rate;
    if (!done) return;
    this.download(wav(this.wavL, this.wavR, this.engine.rate), `${tn(this.project.title)}.wav`);
    this.wavL = []; this.wavR = [];
  }

  // ── wejście z siatki ─────────────────────────────────────
  noteAt(r: number, c: number): number {
    const st = SCALES[this.scaleId].steps;
    const row = st.length > 7 ? 5 : st.length > 5 ? 3 : 2;
    const d = (7 - r) * row + c;
    return 12 * (this.octave + 1) + this.root + Math.floor(d / st.length) * 12 + st[d % st.length];
  }
  noteLabel(r: number, c: number): string { return noteName(this.noteAt(r, c)); }

  press(i: number): void {
    if (this.down.has('c' + i)) return;
    const row = Math.floor(i / 9), col = i % 9;
    if (row === 0) { this.down.set('c' + i, 0); this.topButton(col); return; }
    const r = row - 1;
    if (col === 8) {
      this.down.set('c' + i, 0);
      if (this.view === 'pads') this.setPage(r);
      else if (this.view === 'keys') this.inst = r;
      else if (this.view === 'mixer') { this.edit((p) => { p.channels[r].mute = !p.channels[r].mute; }, false); }
      else if (r < 4) { if (r * 8 < this.project.seq.steps) this.seqPage = r; } else this.pattern = r - 4;
      return;
    }
    if (this.view === 'pads') { const key = padKey(this.page, r, col); this.heldPads.set(i, key); this.down.set('c' + i, 0); this.pressPad(key); }
    else if (this.view === 'keys') { const n = this.noteAt(r, col); this.heldNotes.set(i, [n, this.inst]); this.down.set('c' + i, 0); if (n < 128) this.playNote(n, this.inst, true); }
    else {
      this.down.set('c' + i, 0);
      if (this.view === 'seq') { const s = this.seqPage * 8 + col; if (s < this.project.seq.steps) this.toggleStep(r, s); }
      else this.edit((p) => { const v = (8 - r) / 8; const ch = p.channels[col]; ch.volume = r === 7 && Math.abs(ch.volume - v) < 0.01 ? 0 : v; }, false);
    }
  }
  private heldPads = new Map<number, string>();
  private heldNotes = new Map<number, [number, number]>();
  release(i: number): void {
    this.down.delete('c' + i);
    const k = this.heldPads.get(i);
    if (k) { this.heldPads.delete(i); this.releasePad(k); }
    const n = this.heldNotes.get(i);
    if (n) { this.heldNotes.delete(i); this.playNote(n[0], n[1], false); }
  }
  topButton(c: number): void {
    switch (c) {
      case 0: this.toggleSong(); break;
      case 1: this.toggleRec(); break;
      case 2: void this.skip(1); break;
      case 3: this.stopAll(); break;
      case 4: this.view = 'pads'; break;
      case 5: this.view = 'seq'; break;
      case 6: this.view = 'keys'; break;
      case 7: this.view = 'mixer'; break;
    }
  }

  // ── zegar i światła ──────────────────────────────────────
  private tick(): void {
    if (!this.engine.ready) return;
    const now = this.engine.now();
    if (this.pendingLit.length) {
      const due = this.pendingLit.filter((x) => x.t <= now);
      if (due.length) { this.pendingLit = this.pendingLit.filter((x) => x.t > now); due.sort((a, b) => a.t - b.t).forEach((x) => x.fn()); }
    }
    this.leds.advance(now);
    if (this.playing) this.tickSong(now);
    if (this.running) this.tickTransport(now);
  }
  private render(): void {
    const f = this.frame, now = this.engine.now();
    f.fill(0);
    const G = 0x00ff00, R = 0xff0000, A = 0xffb000, dim = 0.3;
    const recBlink = this.recState === 'armed' || this.recState === 'waiting' ? FLASH : 0;
    f[0] = this.playing ? G : this.length ? scale(G, dim) : 0;
    f[1] = this.recState === 'off' ? scale(R, dim) : R | recBlink;
    f[2] = scale(A, dim);
    f[3] = this.playingKeys.size || this.playing || this.running ? R : scale(R, dim);
    (['pads', 'seq', 'keys', 'mixer'] as View[]).forEach((v, i) => { f[4 + i] = this.view === v ? A : scale(A, dim); });
    const p = this.project;
    if (this.view === 'pads') {
      const practice = this.practicing;
      const usedPages = new Set<number>();
      for (const k in p.pads) usedPages.add(parseKey(k)[0]);
      for (let r = 0; r < 8; r++) {
        f[cell(r + 1, 8)] = r === this.page ? G : usedPages.has(r) ? scale(A, dim) : 0;
        for (let c = 0; c < 8; c++) {
          const pad = p.pads[padKey(this.page, r, c)];
          if (pad?.sounds.length && !practice) f[padCell(r, c)] = scale(rgb(pad.color), dim);
        }
      }
      this.leds.render(f, now);
      if (practice) {
        const next = this.steps[this.stepI + 1];
        if (next?.page === this.page) for (const k of next.keys) { const [, r, c] = parseKey(k); f[padCell(r, c)] = scale(A, dim); }
        const st = this.steps[this.stepI];
        if (st?.page === this.page) for (const k of st.keys) {
          if (this.stepHit.has(k) || (this.blank.get(k) ?? 0) > now) { if (!next?.keys.includes(k)) continue; }
          const [, r, c] = parseKey(k);
          const ready = this.songPos >= st.t - EARLY * this.speed;
          f[padCell(r, c)] = this.stepHit.has(k) ? scale(A, dim) : (this.blank.get(k) ?? 0) > now ? 0 : ready ? G : scale(A, dim);
        }
        for (const [c, t] of this.wrong) if (t > now) f[c] = R; else this.wrong.delete(c);
      } else {
        for (const [k, t] of this.glow) {
          if (t <= now) { this.glow.delete(k); continue; }
          const [pg, r, c] = parseKey(k);
          if (pg === this.page && !p.leds[k]?.length) f[padCell(r, c)] = G;
        }
        for (const [k, t] of this.playingKeys) {
          if (!k.startsWith('pad:')) continue;
          const [pg, r, c] = parseKey(k.slice(4));
          if (pg !== this.page) continue;
          const own = p.leds[k.slice(4)]?.length;
          if (t > now + 0.12) f[padCell(r, c)] = G | FLASH; else if (!own && t <= now) f[padCell(r, c)] = G;
        }
      }
    } else if (this.view === 'seq') {
      const pt = p.seq.patterns[this.pattern];
      const cur = this.seqOn ? Math.floor(this.beatAt(now) * 4) % p.seq.steps : -1;
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        const s = this.seqPage * 8 + c;
        const on = s < p.seq.steps && pt[r][s];
        f[padCell(r, c)] = s === cur ? (on ? G : scale(G, dim)) : on ? A : 0;
      }
      for (let r = 0; r < 4; r++) { f[cell(r + 1, 8)] = r === this.seqPage ? G : r * 8 < p.seq.steps ? scale(G, dim) : 0; f[cell(r + 5, 8)] = r === this.pattern ? R : scale(R, dim); }
    } else if (this.view === 'keys') {
      const held = new Set<number>();
      for (const k of this.playingKeys.keys()) if (k.startsWith('key:')) held.add(Number(k.split(':')[2]));
      for (let r = 0; r < 8; r++) {
        f[cell(r + 1, 8)] = r === this.inst ? G : scale(A, dim);
        for (let c = 0; c < 8; c++) { const n = this.noteAt(r, c); f[padCell(r, c)] = held.has(n) ? G : (n - this.root) % 12 === 0 ? A : n < 128 ? scale(A, dim) : 0; }
      }
    } else {
      p.channels.forEach((ch, c) => {
        const h = Math.round(ch.volume * 8);
        for (let r = 0; r < 8; r++) if (8 - r <= h) f[padCell(r, c)] = scale(ch.mute ? R : r < 1 ? R : r < 3 ? A : G, 8 - r === h ? 1 : dim);
        f[cell(c + 1, 8)] = ch.mute ? R : scale(G, dim);
      });
    }
    this.sendFrame();
  }
  private sendFrame(): void {
    if (!this.out || !this.device) return;
    const t = performance.now();
    // starsze modele przyjmują około 400 komunikatów na sekundę
    if (t - this.lastSend < (this.device.rgb ? 16 : 33)) return;
    try {
      const msgs = this.device.draw(this.sent, this.frame, t % 500 < 250);
      for (const m of msgs) this.out.send(m);
      this.lastSend = t + (this.device.rgb ? 0 : msgs.length * 2.5 - 33 > 0 ? msgs.length * 2.5 - 33 : 0);
    } catch { this.out = null; }
  }

  // ── MIDI ─────────────────────────────────────────────────
  async initMidi(): Promise<void> {
    if (!navigator.requestMIDIAccess) { this.midiStatus = 'This browser does not support MIDI. Use Chrome, Edge or the app.'; return; }
    try { this.midi = await navigator.requestMIDIAccess({ sysex: true }); }
    catch {
      try { this.midi = await navigator.requestMIDIAccess(); } catch (e) { this.midiStatus = e instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(e.name) ? 'MIDI access was denied' : 'MIDI is not available on this system'; console.warn('MIDI', e); return; }
    }
    this.midi.onstatechange = () => this.scanMidi();
    this.scanMidi();
  }
  private scanMidi(): void {
    const ports = <T extends MIDIPort>(m: Iterable<[string, T]>) => [...m].map(([, p]) => p).filter((p) => p.state === 'connected');
    const find = <T extends MIDIPort>(l: T[]) => l.filter((p) => identify(p.name ?? '')).sort((a, b) => rankPort(a.name!) - rankPort(b.name!))[0] as T | undefined;
    const outs = ports(this.midi!.outputs), ins = ports(this.midi!.inputs);
    const out = find(outs) ?? null, input = find(ins) ?? null;
    this.outputs = outs.filter((o) => o !== out).map((o) => ({ id: o.id, name: o.name ?? o.id }));
    this.extOut = outs.find((o) => o.id === this.settings.midiOut && o !== out) ?? null;
    if (input !== this.input) {
      if (this.input) this.input.onmidimessage = null;
      this.input = input;
      for (const i of [...this.heldPads.keys(), ...this.heldNotes.keys()]) this.release(i);
      if (input) input.onmidimessage = (e) => {
        const m = e.data && this.device?.input(e.data);
        if (m) { this.gesture(); if (m.on) this.press(m.cell); else this.release(m.cell); }
      };
    }
    if (out !== this.out) {
      this.out = out;
      this.device = out ? identify(out.name!) : null;
      try {
        for (const m of this.device?.init ?? []) out!.send(m);
        this.sent.fill(this.device && !this.device.rgb ? 0 : -1);
      } catch (e) { this.out = null; this.say(t('Could not start the Launchpad: {0}', message(e)), true); }
    }
    this.device ??= input ? identify(input.name!) : null;
    this.deviceName = this.out && this.input ? this.device!.model : '';
    this.midiStatus = this.deviceName || 'Launchpad not connected';
  }
  setMidiOut(id: string): void { this.settings.midiOut = id; this.saveSettings(); if (this.midi) this.scanMidi(); }
}
export const app = new App();
