import { EngineClient, type OutputDevice, type SoundApi, type UpdateInfo } from '../engine/client';
import { DEFAULT_FX } from '../engine/dsp';
import { ACOUSTIC, bufferOf, electronic, fileOf, kitIds, spare, zoneIds } from '../engine/instruments';
import { INSTRUMENTS, type BuiltIn, type EngineIn, type Fx, type Instrument, type PluginEvent, type PluginFile, type PluginSpec } from '../engine/protocol';
import { FLASH, identify, rankPort, type Device } from '../midi/launchpad';
import { Background, analyze } from './background';
import { autoSong } from './autosong';
import { exportLpad, importSong } from './files';
import { wav } from './wav';
import { drawShow, GAME_ORDER, newGame, type Game, type GameId, type Show } from './games';
import { message, t, tn } from './i18n.svelte';
import { LedPlayer, rgb, scale } from './leds';
import { LightEditor } from './lighteditor.svelte';
import { arrange, noteName } from './midi';
import { backingTrigger, loopsOf, orderSteps, padTrigger, songMessages, stepTriggers } from './play';
import { accuracy, grade, loopWindow, newScore, practiceSteps, timing, type PracticeStep, type Score } from './practice';
import type { Buf } from './render';
import { builtins } from './songs';
import { store, type Settings } from './storage';
import { stretch } from './stretch';
import { exportUnipack } from './unipack';
import { INST_NAMES } from '../ui/names';
import { cell, LEVELS, newPad, newProject, padCell, padKey, parseKey, songLength, uid, type BackingNote, type Level, type Loop, type LoopEvent, type Pad, type PadSound, type Plugin, type Project, type SongEvent } from './types';

export type View = 'pads' | 'song' | 'seq' | 'keys' | 'mixer' | 'games';
export type ExportKind = 'lpad' | 'unipack' | 'wav' | 'mp3';
const AUDIO = /\.(wav|mp3|ogg|flac|m4a|aac|opus|webm)$/i;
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
  /** Fragment utworu do powtarzania, w sekundach. */
  section = $state<{ a: number; b: number } | null>(null);
  repeat = $state(false);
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
  /** głośność, z jaką wstawia się nowe kroki */
  stepLevel = $state(1);
  take = $state(false);
  /** nagrywanie dokłada się do utworu, zamiast go zastąpić */
  overdub = false;
  fx = $state<Fx>({ ...DEFAULT_FX });
  wavRec = $state(false);
  wavTime = $state(0);

  // klawisze
  private picked = $state(0);
  get inst(): number { return Math.min(this.picked, this.instruments.length - 1); }
  set inst(i: number) { this.picked = i; void this.loadBuiltIn(zoneIds(this.instruments[this.inst])); }
  /** instrumenty z programu, a za nimi te z wtyczek */
  get instruments(): Instrument[] { return [...INSTRUMENTS, ...(this.project.plugins ?? []).filter((p) => p.kind === 'inst').map((p): Instrument => `vst:${p.id}`)]; }
  instName(i: Instrument): string { return i.startsWith('vst:') ? this.project.plugins?.find((p) => p.id === i.slice(4))?.name ?? '' : t(INST_NAMES[INSTRUMENTS.indexOf(i as BuiltIn)]); }
  root = $state(0);
  scaleId = $state('minor');
  octave = $state(3);

  midiStatus = $state('Looking for a Launchpad…');
  deviceName = $state('');
  deviceRgb = $state(false);
  outputs = $state<{ id: string; name: string }[]>([]);
  audioDevices = $state<OutputDevice[]>([]);
  private audio = $state<{ rate: number; ms: number } | null>(null);
  get audioInfo(): string { return this.audio ? t('{0} kHz, about {1} ms', this.audio.rate / 1000, this.audio.ms.toFixed(0)) : ''; }
  canUndo = $state(false);
  canRedo = $state(false);

  lights = new LightEditor(this);
  game = $state.raw<Game | null>(null);
  gameId = $state<GameId>('memory');
  gameView = $state({ score: 0, over: false, left: null as number | null });
  /** pokaz świateł włączony ręcznie albo po chwili bezczynności */
  show = $state<Show | null>(null);
  private lastTouch = performance.now();
  exporting = $state<{ kind: ExportKind; done: number } | null>(null);
  private cancelled = false;
  private job: Background | null = null;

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
  /** krok, od którego ruszyło granie; jego czasu nie oceniamy */
  private firstStep = 0;
  /** chwila, od której zegar czeka na zagranie kroku */
  private dueAt: number | null = null;
  private early = new Set<string>();
  private noteId = 0;

  private beat0 = 0;
  private scheduled = 0;
  private recStart = 0;
  private recEnd = 0;
  private recEvents: LoopEvent[] = [];
  private takeStart = 0;
  private takeEvents: SongEvent[] = [];
  private takeNotes: BackingNote[] = [];
  private takeHeld = new Map<string, BackingNote>();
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
    this.engine.onNativeError = (m) => void this.recover(m);
    this.engine.onPlugin = (m) => this.pluginEvent(m);
    this.engine.onCrash = (id) => this.pluginCrash(id);
    await this.refresh();
    const first = this.library.find((p) => p.id === this.settings.current) ?? this.library[0];
    this.use(first);
    const o = this.settings.output;
    if (o.api !== 'web' && this.engine.hasNative) await this.setOutput(o.api, o.name);
    else await this.setOutput('web', '');
    this.fx.volume = this.settings.volume;
    this.engine.post({ t: 'fx', fx: $state.snapshot(this.fx) });
    void this.initMidi();
    this.initUpdates();
    setInterval(() => this.tick(), 20);
    const draw = () => { this.render(); requestAnimationFrame(draw); };
    requestAnimationFrame(draw);
    // karta w tle nie dostaje klatek, a światła urządzenia mają działać dalej
    setInterval(() => { if (document.hidden) this.render(); }, 50);
    for (const e of ['pointerdown', 'keydown', 'wheel']) addEventListener(e, () => this.touch(), { capture: true, passive: true });
    addEventListener('beforeunload', () => { this.flushSave(); for (const m of this.device?.exit ?? []) this.out?.send(m); });
    await this.loadSamples(this.project);
    this.inst = this.picked;
  }

  say(text: string, error = false): void {
    const t = { text, error };
    this.toast = t;
    setTimeout(() => { if (this.toast?.text === text) this.toast = null; }, error ? 8000 : 4000);
  }
  gesture(): void { this.engine.resume(); this.started = true; }

  // ── dźwięk ───────────────────────────────────────────────
  /** Dlaczego wybrana karta nie gra i słychać wyjście systemowe. Puste, gdy wszystko działa. */
  audioIssue = $state('');
  private audioTurn: Promise<unknown> = Promise.resolve();
  /** Sterownik zniesie tylko jedno polecenie naraz, więc szybkie zmiany w ustawieniach czekają na siebie. */
  private inTurn<T>(fn: () => Promise<T>): Promise<T> {
    const x = this.audioTurn.then(fn);
    this.audioTurn = x.catch(() => {});
    return x;
  }
  /** Wybór karty zostaje w ustawieniach także wtedy, gdy teraz nie działa: przy następnym starcie próbujemy znowu. */
  setOutput(api: SoundApi, name: string): Promise<void> {
    clearTimeout(this.backTimer);
    this.settings.output = { ...this.settings.output, api, name };
    this.saveSettings();
    return this.inTurn(async () => {
      this.stopAll();
      let why: unknown;
      for (let i = 0; i < (api === 'web' || api === 'device' ? 1 : 2); i++) {
        // druga próba dostaje świeży proces, bo sterownik potrafi się zablokować
        try { if (i) await this.engine.restart(); await this.openOutput(api, name); this.audioIssue = ''; return; } catch (e) { why = e; }
      }
      this.say(t('Could not open “{0}”: {1}. Using the system output.', name, message(why)), true);
      if (api !== 'web') await this.useSystem(message(why));
    });
  }
  private async openOutput(api: SoundApi, name: string): Promise<void> {
    const o = this.settings.output;
    const i = await this.engine.open({ api, name, frames: o.frames, queue: o.queue, input: o.input, channels: o.inputs });
    this.audio = { rate: i.rate, ms: i.latencyMs };
    this.openedAt = performance.now();
  }
  private async useSystem(why: string): Promise<void> {
    this.audioIssue = why;
    try { await this.openOutput('web', ''); } catch (e) { this.say(message(e), true); }
    this.comeBack();
  }
  private backTimer: ReturnType<typeof setTimeout> | undefined;
  /** Karta mogła już dojść do siebie: próbujemy jej kilka razy po cichu, ale tylko gdy nic nie gra, bo zmiana wyjścia ucina dźwięk. */
  private comeBack(left = 4, wait = 5000): void {
    clearTimeout(this.backTimer);
    if (left) this.backTimer = setTimeout(() => void this.tryBack(left, wait), wait);
  }
  private async tryBack(left: number, wait: number): Promise<void> {
    if (!this.audioIssue) return;
    if (this.playing || this.running || this.take || this.playingKeys.size || performance.now() - this.lastTouch < 3000) return this.comeBack(left, wait);
    const { api, name } = this.settings.output;
    await this.inTurn(async () => {
      if (!this.audioIssue || this.settings.output.api !== api || this.settings.output.name !== name) return;
      try {
        await this.openOutput(api, name);
        this.audioIssue = '';
        this.say(t('The sound card restarted and is connected again.'));
      } catch {
        try { await this.openOutput('web', ''); } catch (e) { this.say(message(e), true); }
        this.comeBack(left - 1, wait * 2);
      }
    });
  }
  private openedAt = 0;
  private faults = 0;
  private recovering = false;
  /**
   * Zmiana karty albo bufora w panelu sterownika zamyka strumień, więc otwieramy go znowu, choćby i dziesiąty raz.
   * Awaria to dopiero karta, która po każdym otwarciu zaraz milknie; kolejne próby są coraz rzadsze.
   */
  private async recover(why: string): Promise<void> {
    if (this.recovering || this.audioIssue) return;
    this.recovering = true;
    this.faults = performance.now() - this.openedAt < 2000 ? this.faults + 1 : 0;
    try {
      if (this.faults > 4) {
        this.faults = 0;
        this.say(t('Audio: {0}. Switching back to the system output.', message(why)), true);
        await this.inTurn(() => this.useSystem(message(why)));
        return;
      }
      await new Promise((ok) => setTimeout(ok, Math.min(3000, 400 * 2 ** this.faults)));
      const { api, name } = this.settings.output;
      if (api === 'web') return;
      await this.setOutput(api, name);
      if (!this.audioIssue) this.say(t('The sound card restarted and is connected again.'));
    } finally { this.recovering = false; }
  }
  /** Wybór rodzaju wyjścia: szuka kart, jeśli trzeba, i od razu otwiera pierwszą pasującą. */
  async setSoundSystem(api: SoundApi): Promise<void> {
    if (api === 'web') return this.setOutput('web', '');
    if (!this.audioDevices.some((d) => d.api === api)) await this.scanAudio(true);
    const d = this.audioDevices.find((x) => x.api === api);
    if (d) await this.setOutput(api, d.name);
    else this.say(api === 'asio' ? t('No ASIO driver found. Install your sound card\'s driver or ASIO4ALL.') : t('No sound card found'), true);
  }
  /** Trzy dźwięki po kolei; na zmianę z lewej, z prawej i ze środka. */
  async testSound(): Promise<void> {
    this.gesture();
    await this.audioTurn; // karta może się jeszcze otwierać
    for (let i = 0; i < 40 && !this.engine.ready; i++) await new Promise((ok) => setTimeout(ok, 25));
    const now = this.engine.now() + 0.05;
    [[60, -1], [64, 1], [67, 0]].forEach(([note, pan], i) => this.trigger(`test${i}`, { kind: 'synth', inst: 'bell', note }, { ...newPad(), pan, channel: 7, volume: 0.9 }, 1, now + i * 0.45));
  }
  async scanAudio(quiet = false): Promise<void> {
    try {
      // Skanowanie zwalnia sterownik, więc potem otwieramy go ponownie.
      this.audioDevices = await this.inTurn(() => this.engine.devices());
      const o = this.settings.output;
      if (o.api !== 'web') await this.setOutput(o.api, o.name);
      if (quiet) return;
      if (this.engine.platform === 'win32' && !this.audioDevices.some((d) => d.api === 'asio')) this.say(t('No ASIO driver found. Install your sound card\'s driver or ASIO4ALL.'), true);
      else if (!this.audioDevices.length) this.say(t('No sound card found'), true);
    } catch (e) { this.say(message(e), true); }
  }
  saveSettings(): void { store.saveSettings($state.snapshot(this.settings)); }
  setFx(p: Partial<Fx>): void {
    if (p.volume !== undefined) { this.settings.volume = p.volume; this.saveSettings(); }
    Object.assign(this.fx, p); this.engine.post({ t: 'fx', fx: $state.snapshot(this.fx) });
  }
  pushChannels(): void {
    this.project.channels.forEach((c, i) => this.engine.post({ t: 'channel', i, gain: c.mute ? 0 : c.volume, delay: c.delay, reverb: c.reverb }));
  }

  async decode(b: Uint8Array): Promise<{ l: Float32Array; r: Float32Array | null; rate: number }> {
    const a = await this.decoder.decodeAudioData(b.slice().buffer as ArrayBuffer);
    return { l: a.getChannelData(0), r: a.numberOfChannels > 1 ? a.getChannelData(1) : null, rate: a.sampleRate };
  }
  private loading: Promise<void> = Promise.resolve();
  private loadSamples(p: Project): Promise<void> { return (this.loading = this.readSamples(p)); }
  /** Czeka, aż wszystkie dźwięki otwartego utworu będą w pamięci. */
  private async loaded(): Promise<void> {
    for (let w: Promise<void> | null = null; w !== this.loading;) { w = this.loading; await w; }
    await this.loadUsed(this.project);
    this.syncTempo();
  }
  /** Nagrania instrumentów z programu wczytują się dopiero, gdy są potrzebne, i zostają w pamięci. */
  private built = new Map<string, Promise<void>>();
  private loadBuiltIn(ids: Iterable<string>): Promise<unknown> {
    return Promise.all([...new Set(ids)].map((id) => {
      let x = this.built.get(id);
      if (!x) {
        x = fetch('./' + fileOf(id)).then(async (r) => {
          if (!r.ok) throw new Error(r.statusText);
          const s = await this.decode(new Uint8Array(await r.arrayBuffer()));
          this.engine.load(id, s.l, s.r, s.rate);
        }).catch(() => { this.built.delete(id); }); // zagra synteza, a następnym razem spróbujemy znowu
        this.built.set(id, x);
      }
      return x;
    }));
  }
  private loadUsed(p: Project): Promise<unknown> {
    const inst = new Set<Instrument>(), ids: string[] = [];
    for (const s of [...Object.values(p.pads).flatMap((x) => x.sounds), ...p.seq.tracks.map((x) => x.sound)]) if (s.kind === 'synth') inst.add(s.inst); else if (s.id.startsWith(ACOUSTIC)) ids.push(s.id);
    for (const n of p.backing) if (n.inst !== 'drum') inst.add(n.inst); else if (p.kit && !ids.includes(kitIds()[0])) ids.push(...kitIds());
    for (const l of p.loops) for (const e of l.events) if (e.inst) inst.add(e.inst);
    return this.loadBuiltIn([...ids, ...[...inst].flatMap(zoneIds)]);
  }
  private async readSamples(p: Project): Promise<void> {
    const mine = ++this.loadId;
    void this.loadUsed(p);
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
    this.syncTempo();
  }

  /** Nagranie z wejścia karty trafia na pad jako zwykły plik WAV. */
  async finishInput(key: string, name: string): Promise<void> {
    try {
      const { l, r, rate } = await this.engine.stopInput();
      if (!l.length) return this.say(t('The input sent no sound'), true);
      await this.dropFiles(key, [new File([wav([l], [r ?? l], rate)], `${name}.wav`, { type: 'audio/wav' })]);
    } catch (e) { this.say(message(e), true); }
  }

  // ── aktualizacje ─────────────────────────────────────────
  update = $state.raw<UpdateInfo | null>(null);
  /** Otwarte pytanie o aktualizację przy starcie. */
  askUpdate = $state(false);
  private initUpdates(): void {
    const u = window.desktop?.updates;
    if (!u) return;
    let starting = false;
    u.listen((x) => {
      if (x.state === 'available' && starting) this.askUpdate = true;
      if (x.state === 'ready' && this.update?.state !== 'ready' && !this.askUpdate) this.say(t('The update is ready. Install it in the settings.'));
      if (x.state !== 'checking' && x.state !== 'idle') starting = false;
      this.update = x;
    });
    // po ekranie startowym, żeby pytanie go nie zasłoniło
    if (this.settings.updates) setTimeout(() => { starting = true; u.check(); }, 2000);
  }
  /** „Nie pytaj ponownie”: wraca się do tego przełącznikiem w ustawieniach. */
  muteUpdates(): void { this.askUpdate = false; this.settings.updates = false; this.saveSettings(); this.say(t('You can turn this back on in the settings.')); }
  checkUpdate(): void { window.desktop?.updates?.check(); }
  installUpdate(): void { window.desktop?.updates?.install(); }

  // ── tempo sampli ─────────────────────────────────────────
  private stretched = new Set<string>();
  private stretchTimer: ReturnType<typeof setTimeout> | undefined;
  private stretchId = (s: PadSound & { kind: 'sample' }) => (s.bpm ? `${s.id}~${(this.project.bpm / s.bpm).toFixed(4)}` : s.id);
  /** Do czasu przeliczenia gra oryginał. */
  private soundId = (s: PadSound & { kind: 'sample' }) => { const id = this.stretchId(s); return this.engine.has(id) ? id : s.id; };
  private samplesOf(p: Project): (PadSound & { kind: 'sample' })[] {
    return [...Object.values(p.pads).flatMap((x) => x.sounds), ...p.seq.tracks.map((x) => x.sound)].filter((s) => s.kind === 'sample');
  }
  /** Przelicza sample z własnym tempem na tempo projektu i zwalnia nieużywane wersje. */
  private syncTempo(): void {
    const want = new Map(this.samplesOf(this.project).filter((s) => s.bpm).map((s) => [this.stretchId(s), s]));
    for (const id of this.stretched) if (!want.has(id)) { this.engine.unload(id); this.stretched.delete(id); }
    for (const [id, s] of want) {
      const src = this.engine.get(s.id);
      if (!src || this.engine.has(id)) continue;
      const x = stretch(src.l, src.r, src.rate, this.project.bpm / s.bpm!);
      this.engine.load(id, x.l, x.r, src.rate); this.stretched.add(id);
    }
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
    this.section = null; this.repeat = false; this.lights.reset(); this.lights.mode = 'pick';
    this.length = songLength(this.project);
    this.undoStack = []; this.redoStack = []; this.canUndo = this.canRedo = false;
    this.pushChannels();
    for (const x of this.project.plugins ?? []) if (x.state) this.pluginStates.set(`${p.id}/${x.id}`, x.state);
    this.syncPlugins();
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
        const bytes = new Uint8Array(await f.arrayBuffer());
        const { project, files: samples, warnings } = AUDIO.test(f.name) ? await this.fromAudio(f.name, bytes) : await importSong(f.name, bytes, this.settings.level);
        await store.saveAll(project, samples);
        last = project.id;
        this.say(`${t('Added “{0}”', project.title)}${warnings.length ? `. ${warnings.join('. ')}` : ''}`);
      } catch (e) { this.say(`${f.name}: ${message(e)}`, true); }
    }
    this.busy = '';
    await this.refresh();
    if (last) await this.open(last);
  }
  /** Nagranie → utwór na pady: tempo, cięcie, kolory i partia do grania. */
  private async fromAudio(name: string, bytes: Uint8Array) {
    const b = await this.decode(bytes);
    if (b.l.length < b.rate * 4) throw new Error('The recording is too short to turn into a song');
    if (b.l.length > b.rate * 900) throw new Error('The recording is longer than 15 minutes');
    const { env, tempo } = await analyze(b), id = `s/${uid()}`;
    const project = newProject({ title: name.replace(/\.\w+$/, ''), samples: { [id]: name } });
    autoSong(project, env, b.l.length / b.rate, { id, level: this.settings.level, ...tempo });
    return { project, files: new Map([[id, bytes]]), warnings: [t('Detected tempo: {0} BPM', project.auto!.bpm)] };
  }
  /** Zmiana trudności albo tempa układa partię od nowa. */
  async rearrange(o: { level?: Level; bpm?: number; offset?: number }): Promise<void> {
    if (o.level) { this.settings.level = o.level; this.saveSettings(); }
    const { auto, midi } = this.project;
    this.stopSong(); this.score = null; this.section = null; this.repeat = false;
    if (midi) this.edit((p) => arrange(p, midi.play, o.level));
    else if (auto) {
      const b = this.engine.get(auto.id);
      if (!b) return this.say(t('The recording is still loading'), true);
      const mine = this.project.id;
      try {
        const { env } = await analyze(b), now = this.project.auto;
        if (this.project.id !== mine || now?.id !== auto.id) return; // w tym czasie otwarto inny utwór
        this.edit((p) => autoSong(p, env, b.l.length / b.rate, { ...$state.snapshot(now), ...o }));
      } catch (e) { return this.say(message(e), true); }
    }
    this.page = 0; this.selected = null;
  }
  get level(): Level | null { return this.project.midi ? this.project.midi.level ?? 'hard' : this.project.auto?.level ?? null; }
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
  cancelExport(): void { this.cancelled = true; this.job?.stop(); }
  async exportAs(kind: ExportKind): Promise<void> {
    if (this.exporting) return;
    const progress = (done: number) => { if (this.cancelled) throw new Error('Cancelled'); this.exporting = { kind, done }; };
    this.cancelled = false; progress(0);
    const job = (this.job = new Background(this.hasPlugins && (kind === 'unipack' || kind === 'wav' || kind === 'mp3') ? $state.snapshot(this.pluginSpecs()) : []));
    try {
      // bez tego plik zapisany tuż po otwarciu utworu byłby niemy
      await this.loaded(); progress(0);
      const p = structuredClone($state.snapshot(this.project)) as Project, title = tn(p.title);
      if (kind === 'lpad') {
        const m = new Map<string, Uint8Array>();
        for (const id of Object.keys(p.samples)) { const b = await store.sample(id); if (b) m.set(id, b); }
        this.download(new Blob([(await exportLpad(p, m)) as Uint8Array<ArrayBuffer>]), `${title}.lpad`);
      } else if (kind === 'unipack') {
        const render = async (msgs: EngineIn[], tail: number, dry: boolean) => (await job.render(p, msgs, this.bufsFor(msgs), { as: 'wav', tail, dry }))[0];
        const { zip, warnings } = await exportUnipack(p, title, {
          original: async (s) => {
            const ext = s.kind === 'sample' && !s.bpm && /\.(wav|mp3|ogg)$/i.exec(p.samples[s.id] ?? '')?.[1];
            const bytes = ext && s.kind === 'sample' ? await store.sample(s.id) : undefined;
            return ext && bytes ? { ext: ext.toLowerCase(), bytes } : null;
          },
          render: (pad, s, hold) => {
            const msgs: EngineIn[] = [padTrigger('x', s, { ...pad, choke: 0 }, 1, 0, this.soundId)];
            if (hold) msgs.push({ t: 'off', key: 'x', at: hold });
            return render(msgs, 6, true);
          },
          backing: async () => { const m = songMessages(p, this.soundId, { pads: false, backing: true }); return m.length ? render(m, 4, false) : null; },
        }, progress);
        this.download(new Blob([zip as Uint8Array<ArrayBuffer>]), `${title}.zip`);
        if (warnings.length) { this.say(warnings.join('. ')); return; }
      } else {
        const msgs = songMessages(p, this.soundId, { pads: true, backing: true });
        if (!msgs.length) throw new Error('This project has no song to export');
        const data = await job.render(p, msgs, this.bufsFor(msgs), { as: kind }, progress);
        this.download(new Blob(data, { type: kind === 'wav' ? 'audio/wav' : 'audio/mpeg' }), `${title}.${kind}`);
      }
      this.say(t('File saved'));
    } catch (e) { if (!this.cancelled) this.say(t('Export failed: {0}', message(e)), true); } finally { job.stop(); this.job = null; this.exporting = null; }
  }
  private bufsFor(msgs: EngineIn[]): Map<string, Buf> {
    const out = new Map<string, Buf>();
    for (const m of msgs) {
      const id = m.t === 'trig' && bufferOf(m);
      if (!id || out.has(id)) continue;
      const b = this.engine.get(id) ?? (id.startsWith('kit:') ? electronic(spare(id)) : undefined);
      if (b) out.set(id, b);
    }
    return out;
  }
  download(b: Blob, name: string): void {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b);
    a.download = name.replace(/[\\/:*?"<>|]/g, '_');
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  // ── wtyczki VST3 ─────────────────────────────────────────
  readonly hasPlugins = !!window.desktop?.vst;
  pluginStatus = $state<Record<string, { state: 'loading' | 'ready' | 'failed' | 'missing' | 'blocked'; message?: string }>>({});
  scanning = $state(false);
  /** Ustawienia wtyczek z tej sesji. Nie ma ich w historii cofania: bywają duże, a wtyczka i tak gra na bieżących. */
  private pluginStates = new Map<string, string>();
  /** wtyczki, które zabiły proces dźwięku; do ponowienia ręcznie */
  private blocked = new Set<string>();
  private pluginKey = '';
  private crashed = -Infinity;
  private pluginSpecs(): PluginSpec[] {
    return (this.project.plugins ?? []).flatMap((p) => {
      const f = this.settings.vst.list.find((x) => x.cid === p.cid);
      if (!f || this.blocked.has(p.cid)) { this.pluginStatus[p.id] = { state: f ? 'blocked' : 'missing' }; return []; }
      return [{ id: p.id, kind: p.kind, target: p.target, owner: this.project.id, name: p.name, path: f.path, cid: p.cid, state: p.state }];
    });
  }
  private syncPlugins(): void {
    if (!this.hasPlugins) return;
    const list = this.pluginSpecs(), key = JSON.stringify([this.project.bpm, list.map((x) => ({ ...x, state: undefined }))]);
    if (key === this.pluginKey) return;
    this.pluginKey = key;
    this.engine.setPlugins(list, this.project.bpm);
  }
  private pluginEvent(m: PluginEvent): void {
    const p = this.project.id === m.owner && this.project.plugins?.find((x) => x.id === m.id);
    if (!p) return;
    if (m.type === 'note') this.say(`${p.name}: ${t(m.message!)}`);
    else if (m.type !== 'state') this.pluginStatus[m.id] = { state: m.type, message: m.message };
    if (!m.state) return;
    this.pluginStates.set(`${m.owner}/${m.id}`, m.state);
    this.edit(() => { p.state = m.state; }, false);
  }
  private pluginCrash(id: string | null): void {
    const mine = this.project.plugins ?? [], now = performance.now();
    // drugi raz w ciągu minuty bez wczytywania: nie wiadomo, która to, więc milkną wszystkie
    const bad = id ? mine.filter((p) => p.id === id) : now - this.crashed < 60000 ? mine : [];
    this.crashed = now;
    if (!bad.length) return;
    for (const p of bad) this.blocked.add(p.cid);
    this.say(t('Turned off, because the sound program stopped: {0}', bad.map((p) => p.name).join(', ')), true);
    this.syncPlugins();
  }
  async scanPlugins(): Promise<void> {
    if (this.scanning) return;
    this.scanning = true;
    try {
      const { list, bad } = await window.desktop!.vst!.scan($state.snapshot(this.settings.vst.folders));
      list.sort((a, b) => a.name.localeCompare(b.name));
      this.settings.vst = { ...this.settings.vst, list, scanned: true }; this.saveSettings();
      this.pluginKey = ''; this.syncPlugins();
      this.say(bad.length ? t('Plugins found: {0}. Could not read: {1}', list.length, bad.join(', ')) : t('Plugins found: {0}', list.length), !list.length);
    } catch (e) { this.say(message(String(e).replace(/^.*Error: /, '')), true); } finally { this.scanning = false; }
  }
  async addPluginFolder(): Promise<void> {
    const dir = await window.desktop!.vst!.folder();
    if (!dir) return;
    if (!this.settings.vst.folders.includes(dir)) this.settings.vst.folders.push(dir);
    await this.scanPlugins();
  }
  addPlugin(f: PluginFile, target: Plugin['target']): void {
    const id = uid();
    this.edit((p) => { p.plugins = [...(p.plugins ?? []), { id, cid: f.cid, name: f.name, kind: f.inst ? 'inst' : 'fx', target }]; });
    if (f.inst) this.inst = this.instruments.indexOf(`vst:${id}`);
  }
  /** Dźwięki usuniętego instrumentu przejmuje pianino. */
  removePlugin(id: string): void {
    const from: Instrument = `vst:${id}`;
    this.edit((p) => {
      p.plugins = p.plugins?.filter((x) => x.id !== id);
      for (const s of [...Object.values(p.pads).flatMap((x) => x.sounds), ...p.seq.tracks.map((x) => x.sound)]) if (s.kind === 'synth' && s.inst === from) s.inst = 'piano';
      for (const n of [...p.backing, ...p.loops.flatMap((l) => l.events)]) if (n.inst === from) n.inst = 'piano';
    });
    delete this.pluginStatus[id];
  }
  movePlugin(id: string, target: Plugin['target']): void { this.edit((p) => { const x = p.plugins?.find((y) => y.id === id); if (x) x.target = target; }); }
  retryPlugin(id: string): void {
    const cid = this.project.plugins?.find((x) => x.id === id)?.cid;
    if (!cid) return;
    this.crashed = -Infinity;
    this.blocked.add(cid); this.syncPlugins(); // gospodarz zapomina o nieudanej próbie
    this.blocked.delete(cid); this.syncPlugins();
  }

  // ── edycja ───────────────────────────────────────────────
  /** Zmiana projektu z możliwością cofnięcia; wbudowany utwór staje się kopią. */
  edit(fn: (p: Project) => void, undo = true): void {
    if (undo) {
      this.undoStack.push(this.shot());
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
  private shot(): string { const p = $state.snapshot(this.project) as Project; return JSON.stringify({ ...p, plugins: p.plugins?.map((x) => ({ ...x, state: undefined })) }); }
  private changed(): void {
    this.canUndo = this.undoStack.length > 0; this.canRedo = this.redoStack.length > 0;
    this.length = songLength(this.project);
    this.project.updated = Date.now();
    this.pushChannels();
    this.syncPlugins();
    void this.loadUsed(this.project);
    clearTimeout(this.stretchTimer);
    this.stretchTimer = setTimeout(() => this.syncTempo(), 250);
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
    to.push(this.shot());
    const old = JSON.parse(s) as Project;
    for (const x of old.plugins ?? []) x.state = this.pluginStates.get(`${id}/${x.id}`);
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
    const audio = files.filter((f) => f.type.startsWith('audio/') || AUDIO.test(f.name));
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
  /** Rozkłada kawałki sampla na kolejne pady od wskazanego. `at` to początki w zakresie 0–1. */
  slicePad(key: string, at: number[], end: number): void {
    const src = $state.snapshot(this.project.pads[key]) as Pad, [pg, r, c] = parseKey(key), from = r * 8 + c;
    const list = at.slice(0, 64 - from);
    this.edit((j) => {
      list.forEach((start, i) => {
        const k = padKey(pg, (from + i) >> 3, (from + i) & 7);
        j.pads[k] = { ...structuredClone(src), name: `${src.name} ${i + 1}`.trim(), start, end: at[i + 1] ?? end, mode: 'oneshot' };
      });
    });
    this.say(t('Pads filled with slices: {0}', list.length));
  }
  async addSample(b: Uint8Array): Promise<string> {
    const s = await this.decode(b);
    const id = `s/${uid()}`;
    await store.putSample(id, b);
    this.engine.load(id, s.l, s.r, s.rate);
    return id;
  }
  async setPlayTrack(id: number): Promise<void> { this.stopSong(); this.section = null; this.repeat = false; this.edit((p) => arrange(p, id)); this.page = 0; }

  // ── granie padów ─────────────────────────────────────────
  private trigger(voice: string, s: PadSound, p: Pick<Pad, 'volume' | 'pan' | 'pitch' | 'start' | 'end' | 'reverse' | 'attack' | 'release' | 'channel' | 'choke'>, loop: number, at?: number): void {
    this.engine.post(padTrigger(voice, s, p, loop, at, this.soundId));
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
    const loop = loopsOf(pad, s);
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
  playNote(note: number, id: Instrument, on: boolean, source: Source = 'user', at?: number, vel = 1): void {
    const voice = `key:${id}:${note}`;
    if (source === 'user') { this.capture({ note, inst: id, on, ...(vel !== 1 && { vel }) }); this.extOut?.send([on ? 0x90 : 0x80, note, on ? Math.max(1, Math.round(vel * 100)) : 0]); }
    if (on) {
      this.trigger(voice, { kind: 'synth', inst: id, note }, { ...newPad(), channel: 7, volume: 0.9 * vel }, 1, at);
      this.playingKeys.set(voice, at ?? this.engine.now());
    } else this.engine.post({ t: 'off', key: voice, at });
  }
  private voiceEnded(key: string): void { this.playingKeys.delete(key); }
  preview(id: string): void { this.trigger('preview', { kind: 'sample', id }, { ...newPad(), channel: 0 }, 1); }

  stopAll(): void {
    this.stopSong();
    this.lights.stop(); this.show = null; this.game = null;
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
  setPage(p: number): void { if (p >= 0 && p < this.project.pages) { clearTimeout(this.wormTimer); this.rewind(p); this.page = p; if (this.take && !this.overdub) this.takeEvents.push({ t: this.engine.now() - this.takeStart, type: 'page', page: p, r: 0, c: 0 }); } }

  // ── utwór ────────────────────────────────────────────────
  get practicing(): boolean { return this.playing && this.mode === 'practice'; }
  toggleSong(): void { if (this.playing) this.pause(); else this.play(); }
  play(): void {
    if (!this.length) return this.say(t('This project has no song yet. Record one with “Record song”.'));
    if (this.position >= this.length - 0.01 || this.finished) this.position = 0;
    this.finished = false;
    if (this.view !== 'pads' && this.view !== 'song') this.view = 'pads';
    this.lights.stop();
    const part = this.repeat ? this.section : null;
    if (part && (this.position < part.a || this.position >= part.b - 0.01)) this.position = part.a;
    this.steps = practiceSteps(this.project.song).filter((x) => !part || (x.t >= part.a - 0.02 && x.t < part.b - 0.02));
    if (this.mode === 'practice' && (!this.score || this.position === (part?.a ?? 0))) this.score = newScore(this.countSteps());
    if (this.mode === 'listen') this.score = null;
    this.seekTo(this.position);
    this.playing = true;
  }
  private countSteps(): number { return this.steps.reduce((s, x) => s + x.keys.length, 0); }
  /** Zmiana fragmentu w trakcie grania zaczyna go od początku. */
  setSection(s: { a: number; b: number } | null, repeat = !!s): void {
    const was = this.playing;
    if (was) this.pause();
    this.section = s && s.b - s.a > 0.05 ? { a: Math.max(0, s.a), b: Math.min(this.length, s.b) } : null;
    this.repeat = repeat && !!this.section; this.score = null;
    if (was) { if (this.repeat) this.position = this.section!.a; this.play(); }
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
    this.firstStep = this.stepI; this.dueAt = null;
    this.stepHit.clear(); this.early.clear(); this.cycle.clear(); this.ledPaged = false; this.orderAt = s;
    const pg = this.project.song.slice(0, this.songI + 1).findLast((e) => e.type === 'page');
    this.page = this.mode === 'practice' ? this.steps[this.stepI]?.page ?? 0 : pg?.page ?? 0;
  }
  private orderAt = 0;
  private tickSong(now: number): void {
    const p = this.project;
    let pos = (now - this.songT0) * this.speed;
    const step = this.steps[this.stepI];
    let horizon = pos + LOOK * this.speed;
    const part = this.repeat ? this.section : null;
    if (this.mode === 'practice' && step && this.settings.wait) {
      // zegar czeka, aż zagrasz właściwe pady
      if (pos > step.t) { this.dueAt ??= now - (pos - step.t) / this.speed; pos = step.t; this.songT0 = now - pos / this.speed; }
      horizon = Math.min(horizon, step.t - 1e-4);
    }
    if (part) {
      if (pos >= part.b && (this.mode === 'listen' || this.stepI >= this.steps.length || !this.settings.wait)) {
        if (this.score) { this.keepResult(true); this.score = newScore(this.countSteps()); }
        this.silenceSong(); this.seekTo(part.a);
        return;
      }
      horizon = Math.min(horizon, part.b - 1e-4);
    }
    this.songPos = pos;
    this.position = Math.max(0, pos);
    const at = (t: number) => this.songT0 + t / this.speed;
    for (; this.backI < p.backing.length && p.backing[this.backI].t <= horizon; this.backI++) {
      const n = p.backing[this.backI];
      this.engine.post(backingTrigger(n, `song:${this.noteId++ % 512}`, at(n.t), this.speed, p.kit));
    }
    if (horizon > this.orderAt) {
      for (const s of orderSteps(p, this.orderAt, horizon)) for (const m of stepTriggers(p, s.pattern, s.i, at(s.t), 15 / p.bpm / this.speed, this.soundId)) this.engine.post(m);
      this.orderAt = horizon;
    }
    if (this.mode === 'practice' && !this.settings.wait && this.score) {
      // bez czekania: spóźnione nuty przepadają, a utwór gra dalej
      for (let x = this.steps[this.stepI]; x && pos > x.t + 0.25 * this.speed; x = this.steps[this.stepI]) {
        const lost = x.keys.length - this.stepHit.size;
        if (lost > 0) { this.score.missed += lost; this.score.combo = 0; }
        this.nextStep();
      }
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
    if (this.take) this.stopTake();
    if (this.score) { this.keepResult(false); this.say(t('Finished! Accuracy: {0}%, longest streak: {1}', accuracy(this.score), this.score.best)); }
    if (this.inSetlist >= 0) {
      if (this.inSetlist + 1 < this.settings.setlist.length) void this.playSetlist(this.inSetlist + 1);
      else { this.inSetlist = -1; this.say(t('End of the queue')); }
    }
  }
  /** Wynik ukończonej próby zostaje w historii utworu. */
  private keepResult(part: boolean): void {
    const s = this.score;
    if (!s || !s.hits) return;
    const id = this.project.id, list = $state.snapshot(this.settings.results[id]) ?? [];
    this.settings.results[id] = [...list, { at: Date.now(), accuracy: accuracy(s), timing: timing(s), speed: this.speed, part }].slice(-30);
    this.saveSettings();
  }
  private rate(step: PracticeStep, i: number): void {
    if (i === this.firstStep || !this.score) return;
    // podkład słychać z opóźnieniem wyjścia, więc gracz jest „spóźniony” dokładnie o tyle
    const lag = this.project.backing.length || this.project.seq.order.length ? (this.audio?.ms ?? 0) / 1000 : 0;
    this.score[grade(this.engine.now() - (this.dueAt ?? this.songT0 + step.t / this.speed) - lag)]++;
  }
  private practiceHit(key: string, pg: number, r: number, c: number): void {
    if (!this.practicing || !this.score) return;
    const step = this.steps[this.stepI];
    if (!step) return;
    const s = this.score;
    const next = this.steps[this.stepI + 1];
    if (step.keys.includes(key) && !this.stepHit.has(key) && this.songPos >= step.t - EARLY * this.speed) {
      this.blank.set(key, this.engine.now() + 0.09);
      this.rate(step, this.stepI);
      this.stepHit.add(key); s.hits++; s.combo++; s.best = Math.max(s.best, s.combo);
      if (this.stepHit.size === step.keys.length) this.advance();
    } else if (next && pg === next.page && next.keys.includes(key) && this.stepHit.size > 0 && !this.early.has(key)) {
      // palce wyprzedziły akord: zalicz na poczet następnego kroku
      this.rate(next, this.stepI + 1);
      this.early.add(key); s.hits++; s.combo++; s.best = Math.max(s.best, s.combo);
    } else if (!step.keys.includes(key)) { s.wrong++; s.combo = 0; this.wrong.set(padCell(r, c), this.engine.now() + 0.2); }
  }
  private advance(): void {
    // zagrane trochę przed czasem: przeskakujemy zegarem, żeby podkład szedł za graczem
    const step = this.steps[this.stepI], now = this.engine.now();
    if (this.settings.wait && this.songPos < step.t && step.t - this.songPos < 0.12) this.songT0 = now - step.t / this.speed;
    this.nextStep();
  }
  private nextStep(): void {
    this.stepI++; this.dueAt = null;
    this.stepHit = this.early; this.early = new Set();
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
    this.edit((p) => {
      // utwór z ułożonych wzorów trzyma się taktów, więc nuty przesuwają się razem z tempem
      if (p.seq.order.length) { const k = p.bpm / bpm; for (const e of p.song) e.t *= k; for (const n of p.backing) { n.t *= k; n.dur *= k; } }
      p.bpm = bpm;
    }, false);
    this.section = null; this.repeat = false;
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
  private capture(e: { on: boolean; key?: string; note?: number; inst?: LoopEvent['inst']; vel?: number }): void {
    const now = this.engine.now(), at = this.overdub ? this.songPos : now - this.takeStart;
    if (this.take && e.note !== undefined) {
      const k = `${e.inst}${e.note}`, open = this.takeHeld.get(k);
      if (open) { open.dur = Math.max(0.05, at - open.t); this.takeHeld.delete(k); }
      if (e.on) { const n: BackingNote = { t: at, dur: 0.3, inst: e.inst!, note: e.note, vel: 0.9 * (e.vel ?? 1) }; this.takeNotes.push(n); this.takeHeld.set(k, n); }
    }
    if (this.take && e.key) { const [page, r, c] = parseKey(e.key); this.takeEvents.push({ t: at, type: e.on ? 'on' : 'off', page, r, c }); }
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
        else this.playNote(e.note!, e.inst!, e.on, 'loop', t, e.vel);
      }
    }
    if (this.seqOn) {
      for (let s = Math.ceil(from * 4 - 1e-6); s < to * 4 - 1e-6; s++) {
        const i = s % p.seq.steps;
        const t = this.timeOf(s / 4 + (s % 2 ? p.seq.swing * 0.125 : 0));
        for (const m of stepTriggers(p, this.pattern, i, t, 15 / p.bpm, this.soundId)) this.engine.post(m);
      }
    }
    if (this.metronome || this.recState !== 'off') {
      for (let b = Math.ceil(from - 1e-6); b < to - 1e-6; b++) this.trigger('metro', { kind: 'sample', id: 'kit:rim' }, { ...newPad(), volume: b % 4 ? 0.3 : 0.6, pitch: b % 4 ? 0 : 7, channel: 6 }, 1, this.timeOf(b));
    }
  }
  toggleStep(track: number, step: number): void { const pt = this.pattern; this.edit((p) => { const row = p.seq.patterns[pt][track]; row[step] = row[step] === this.stepLevel ? 0 : this.stepLevel; }); }

  // ── nagrania ─────────────────────────────────────────────
  toggleTake(over = false): void {
    if (this.take) return this.stopTake();
    this.stopSong();
    this.overdub = over && this.length > 0; this.takeNotes = []; this.takeHeld.clear();
    this.takeStart = this.engine.now(); this.takeEvents = [{ t: 0, type: 'page', page: this.page, r: 0, c: 0 }];
    this.take = true;
    if (this.overdub) { this.takeEvents = []; this.repeat = false; if (this.mode !== 'listen') this.mode = 'listen'; this.score = null; this.play(); }
  }
  private stopTake(): void {
    this.take = false;
    const on = this.takeEvents.filter((e) => e.type === 'on'), start = Math.min(on[0]?.t ?? Infinity, this.takeNotes[0]?.t ?? Infinity);
    // nuty trzymane do końca nagrania dostają puszczenie
    const end = this.overdub ? this.songPos : this.engine.now() - this.takeStart;
    for (const n of this.takeHeld.values()) n.dur = Math.max(0.05, end - n.t);
    const over = this.overdub;
    this.overdub = false;
    if (over && this.playing) this.stopSong();
    if (start === Infinity) return this.say(t('Nothing was played, song unchanged'));
    const byTime = (a: { t: number }, b: { t: number }) => a.t - b.t;
    if (over) this.edit((p) => {
      p.song = [...$state.snapshot(p.song), ...this.takeEvents.map((e) => ({ ...e, t: Math.max(0, e.t) }))].sort(byTime);
      p.backing = [...$state.snapshot(p.backing), ...this.takeNotes].sort(byTime);
    });
    else {
      const song = this.takeEvents.map((e) => ({ ...e, t: Math.max(0, e.t - start) })), backing = this.takeNotes.map((n) => ({ ...n, t: n.t - start }));
      this.edit((p) => { p.song = song; p.backing = backing; p.seq.order = []; delete p.midi; delete p.auto; });
    }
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
    this.download(new Blob([wav(this.wavL, this.wavR, this.engine.rate)], { type: 'audio/wav' }), `${tn(this.project.title)}.wav`);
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

  /** Klawisze komputera i Launchpad grają na padach także w widoku utworu. */
  get padView(): boolean { return this.view === 'pads' || this.view === 'song'; }
  get painting(): boolean { return this.view === 'pads' && this.lights.open && !this.playing; }
  touch(): void { this.lastTouch = performance.now(); if (this.show) this.show = null; }
  startGame(id = this.gameId): void {
    this.stopSong(); this.show = null; this.gameId = id; this.view = 'games';
    this.game = newGame(id, this.engine.now(), (n) => { this.trigger('game', { kind: 'synth', inst: n < 50 ? 'bass' : 'bell', note: n }, { ...newPad(), channel: 7, volume: 0.8 }, 1); this.engine.post({ t: 'off', key: 'game', at: this.engine.now() + 0.18 }); });
    this.gameView = { score: 0, over: false, left: this.game.left(this.engine.now()) };
  }
  private gameEnd = 0;
  private tickGame(now: number): void {
    const g = this.game!;
    g.tick(now);
    const left = g.left(now), v = { score: g.score, over: g.over, left: left === null ? null : Math.ceil(left) };
    if (v.over && !this.gameView.over) this.gameEnd = now;
    if (v.score !== this.gameView.score || v.over !== this.gameView.over || v.left !== this.gameView.left) this.gameView = v;
    if (g.score > (this.settings.best[this.gameId] ?? 0) && (g.over || this.gameId !== 'catch')) { this.settings.best[this.gameId] = g.score; this.saveSettings(); }
  }

  press(i: number): void {
    this.touch();
    if (this.down.has('c' + i)) return;
    if (this.painting && this.lights.mode === 'paint' && this.selected) { this.down.set('c' + i, 0); this.lights.paint(i); return; }
    const row = Math.floor(i / 9), col = i % 9;
    if (row === 0) { this.down.set('c' + i, 0); this.topButton(col); return; }
    const r = row - 1;
    if (col === 8) {
      this.down.set('c' + i, 0);
      if (this.padView) this.setPage(r);
      else if (this.view === 'games') { const id = GAME_ORDER[r]; if (id) this.startGame(id); }
      else if (this.view === 'keys') this.inst = r;
      else if (this.view === 'mixer') { this.edit((p) => { p.channels[r].mute = !p.channels[r].mute; }, false); }
      else if (r < 4) { if (r * 8 < this.project.seq.steps) this.seqPage = r; } else this.pattern = r - 4;
      return;
    }
    if (this.view === 'games') { this.down.set('c' + i, 0); const now = this.engine.now();
      if (this.game && !this.game.over) this.game.press(r, col, now);
      else if (!this.game || now - this.gameEnd > 0.8) this.startGame(); // naciśnięcie spóźnione o chwilę nie zaczyna nowej gry
      return;
    }
    if (this.painting) { this.selected = padKey(this.page, r, col); this.lights.reset(); this.lights.mode = 'paint'; this.down.set('c' + i, 0); return; }
    if (this.padView) { const key = padKey(this.page, r, col); this.heldPads.set(i, key); this.down.set('c' + i, 0); this.pressPad(key); }
    else if (this.view === 'keys') { const n = this.noteAt(r, col); const id = this.instruments[this.inst]; this.heldNotes.set(i, [n, id]); this.down.set('c' + i, 0); if (n < 128) this.playNote(n, id, true); }
    else {
      this.down.set('c' + i, 0);
      if (this.view === 'seq') { const s = this.seqPage * 8 + col; if (s < this.project.seq.steps) this.toggleStep(r, s); }
      else this.edit((p) => { const v = (8 - r) / 8; const ch = p.channels[col]; ch.volume = r === 7 && Math.abs(ch.volume - v) < 0.01 ? 0 : v; }, false);
    }
  }
  private heldPads = new Map<number, string>();
  private heldNotes = new Map<number, [number, Instrument]>();
  release(i: number): void {
    this.down.delete('c' + i);
    if (i >= 9 && i % 9 < 8) this.game?.release?.(Math.floor(i / 9) - 1, i % 9);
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
    if (this.game && this.view === 'games') this.tickGame(now);
  }
  private render(): void {
    const f = this.frame, now = this.engine.now();
    f.fill(0);
    if (this.padTest) { this.drawTest(f); this.sendFrame(); return; }
    // pokaz po minucie bezczynności, a naciśnięcie czegokolwiek go kończy
    const idle = this.settings.idle !== 'none' && !this.playing && !this.running && !this.take && !this.painting && performance.now() - this.lastTouch > 60000;
    const show = this.show ?? (idle ? this.settings.idle : 'none');
    if (show !== 'none') { drawShow(f, show, now); this.sendFrame(); return; }
    const G = 0x00ff00, R = 0xff0000, A = 0xffb000, dim = 0.3;
    const recBlink = this.recState === 'armed' || this.recState === 'waiting' ? FLASH : 0;
    f[0] = this.playing ? G : this.length ? scale(G, dim) : 0;
    f[1] = this.recState === 'off' ? scale(R, dim) : R | recBlink;
    f[2] = scale(A, dim);
    f[3] = this.playingKeys.size || this.playing || this.running ? R : scale(R, dim);
    (['pads', 'seq', 'keys', 'mixer'] as View[]).forEach((v, i) => { f[4 + i] = this.view === v || (i === 0 && this.view === 'song') ? A : scale(A, dim); });
    const p = this.project;
    if (this.painting) {
      if (this.lights.mode === 'paint' || this.lights.playing) f.fill(0);
      else for (let r = 0; r < 8; r++) f[cell(r + 1, 8)] = r === this.page ? G : 0;
      this.lights.draw(f, now);
    } else if (this.view === 'games') {
      GAME_ORDER.forEach((id, r) => { f[cell(r + 1, 8)] = id === this.gameId ? G : scale(A, dim); });
      if (this.game) this.game.draw(f, now); else for (let i = 0; i < 64; i++) f[padCell(i >> 3, i & 7)] = scale([G, A, R][Math.floor(now * 2 + (i >> 3) + (i & 7)) % 3], dim);
    } else if (this.padView) {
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
          // zielony dopiero wtedy, gdy natychmiastowe naciśnięcie jest równe; wcześniejsze i tak się zaliczy
          const ready = this.songPos >= st.t - 0.12 * this.speed;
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
        const v = s < p.seq.steps ? pt[r][s] : 0, on = v > 0;
        f[padCell(r, c)] = s === cur ? (on ? G : scale(G, dim)) : on ? scale(A, v >= LEVELS[0] ? 1 : v >= LEVELS[1] ? 0.6 : 0.33) : 0;
      }
      for (let r = 0; r < 4; r++) { f[cell(r + 1, 8)] = r === this.seqPage ? G : r * 8 < p.seq.steps ? scale(G, dim) : 0; f[cell(r + 5, 8)] = r === this.pattern ? R : scale(R, dim); }
    } else if (this.view === 'keys') {
      const held = new Set<number>();
      for (const k of this.playingKeys.keys()) if (k.startsWith('key:')) held.add(Number(k.split(':').at(-1)));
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
    this.keyboards(ins.filter((x) => x !== input && !identify(x.name ?? '')));
    if (input !== this.input) {
      if (this.input) this.input.onmidimessage = null;
      this.input = input;
      for (const i of [...this.heldPads.keys(), ...this.heldNotes.keys()]) this.release(i);
      if (input) input.onmidimessage = (e) => {
        const m = e.data && this.device?.input(e.data);
        if (m && this.padTest) { if (m.on) this.padTest = new Set(this.padTest).add(m.cell); return; }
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
    this.deviceRgb = !!this.deviceName && this.device!.rgb;
    this.midiStatus = this.deviceName || 'Launchpad not connected';
    if (this.deviceName) Promise.all([out!.open?.(), input!.open?.()]).catch(() => {
      if (this.out !== out || this.input !== input) return;
      this.deviceName = ''; this.midiStatus = 'Another program is using the Launchpad';
    });
  }
  /** Czy warto pokazać przycisk ponownego łączenia. */
  get lostDevice(): boolean { return !this.deviceName && !['Looking for a Launchpad…', 'This browser does not support MIDI. Use Chrome, Edge or the app.'].includes(this.midiStatus); }
  /** Zapomina urządzenie i szuka go od nowa, na wypadek gdyby system nie zgłosił podłączenia. */
  async reconnect(): Promise<void> {
    this.padTest = null;
    if (this.input) this.input.onmidimessage = null;
    if (this.midi) {
      this.midi.onstatechange = null;
      await Promise.all([this.input?.close?.(), this.out?.close?.()]).catch(() => {});
    }
    for (const i of [...this.heldPads.keys(), ...this.heldNotes.keys()]) this.release(i);
    this.midi = null; this.input = null; this.out = null; this.device = null; this.deviceName = ''; this.midiStatus = 'Looking for a Launchpad…';
    await this.initMidi();
    if (this.deviceName) this.say(t('Connected: {0}', this.deviceName));
    else this.say(t('Launchpad not found. Check the cable, try another USB port and close other programs that use it.'), true);
  }
  /** Test Launchpada: odebrane pola albo null, gdy test nie trwa. Naciśnięcia nie grają. */
  padTest = $state.raw<Set<number> | null>(null);
  private testFrom = 0;
  startTest(): void { this.stopAll(); this.testFrom = performance.now(); this.padTest = new Set(); }
  /** Najpierw wszystkie diody na czerwono, żółto i zielono, potem zielone są tylko naciśnięte pola. */
  private drawTest(f: Int32Array | Uint32Array | number[]): void {
    const step = Math.floor((performance.now() - this.testFrom) / 700);
    for (let i = 0; i < 81; i++) if (i !== 8) f[i] = step < 3 ? [0xff0000, 0xffb000, 0x00ff00][step] : this.padTest!.has(i) ? 0x00ff00 : scale(0xff0000, 0.3);
  }
  inputs = $state<{ id: string; name: string }[]>([]);
  private boards: MIDIInput[] = [];
  private pedal = false;
  private sustained = new Set<number>();
  /** Zwykłe klawiatury MIDI grają brzmieniem z widoku „Klawisze”. */
  private keyboards(all: MIDIInput[]): void {
    // port, na który sami wysyłamy, odesłałby nam nasze nuty w kółko
    const free = all.filter((x) => !this.extOut || x.name !== this.extOut.name);
    this.inputs = free.map((x) => ({ id: x.id, name: x.name ?? x.id }));
    const want = free.filter((x) => this.settings.midiIn === 'all' || this.settings.midiIn === x.id);
    for (const b of this.boards) if (!want.includes(b)) b.onmidimessage = null;
    this.boards = want;
    for (const b of want) b.onmidimessage = (e) => { if (e.data) this.keyboard(e.data); };
  }
  private boardNotes = new Map<number, Instrument>();
  private keyboard(m: Uint8Array): void {
    const k = m[0] & 0xf0, on = k === 0x90 && m[2] > 0;
    if (k === 0xb0 && m[1] === 64) {
      this.pedal = m[2] >= 64;
      if (!this.pedal) { for (const n of this.sustained) this.boardOff(n); this.sustained.clear(); }
    } else if (on) {
      this.gesture(); this.touch(); this.boardOff(m[1]); this.sustained.delete(m[1]);
      const id = this.instruments[this.inst];
      this.boardNotes.set(m[1], id);
      this.playNote(m[1], id, true, 'user', undefined, Math.max(0.15, m[2] / 100));
    } else if (k === 0x80 || k === 0x90) { if (this.pedal) this.sustained.add(m[1]); else this.boardOff(m[1]); }
  }
  private boardOff(n: number): void { const inst = this.boardNotes.get(n); if (inst === undefined) return; this.boardNotes.delete(n); this.playNote(n, inst, false); }
  setMidiIn(id: string): void { this.settings.midiIn = id; this.saveSettings(); if (this.midi) this.scanMidi(); }
  setMidiOut(id: string): void { this.settings.midiOut = id; this.saveSettings(); if (this.midi) this.scanMidi(); }
}
export const app = new App();
