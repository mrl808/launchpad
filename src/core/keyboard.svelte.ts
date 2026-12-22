/** Granie na klawiaturze komputera: 4 rzędy po 8 klawiszy to dolna połowa siatki, z Shiftem albo Caps Lockiem górna. */
const ROWS = ['Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8', 'KeyQ KeyW KeyE KeyR KeyT KeyY KeyU KeyI', 'KeyA KeyS KeyD KeyF KeyG KeyH KeyJ KeyK', 'KeyZ KeyX KeyC KeyV KeyB KeyN KeyM Comma'].map((r) => r.split(' '));

export class Keyboard {
  /** Czy klawisze sterują teraz górną połową. */
  upper = $state(false);
  private names = $state.raw<Map<string, string>>(new Map());
  private down = new Map<string, number>();
  constructor() {
    // prawdziwe napisy z układu klawiatury (QWERTZ, AZERTY…), jeśli przeglądarka je podaje
    const k = (navigator as { keyboard?: { getLayoutMap?(): Promise<Map<string, string>> } }).keyboard;
    k?.getLayoutMap?.().then((m) => { this.names = new Map(m); }).catch(() => {});
  }
  modifiers(e: KeyboardEvent): void { this.upper = e.shiftKey !== e.getModifierState('CapsLock'); }
  /** Pole dla wciśniętego klawisza albo -1. */
  press(code: string): number {
    const r = ROWS.findIndex((x) => x.includes(code));
    if (r < 0) return -1;
    const i = (r + (this.upper ? 1 : 5)) * 9 + ROWS[r].indexOf(code);
    this.down.set(code, i);
    return i;
  }
  /** Pole, które ten klawisz wcisnął, nawet jeśli Shift puszczono wcześniej. */
  release(code: string): number { const i = this.down.get(code) ?? -1; this.down.delete(code); return i; }
  /** Napis na klawiszu dla pola siatki, pusty poza aktywną połową. */
  label(cell: number): string {
    const r = Math.floor(cell / 9) - (this.upper ? 1 : 5), code = cell % 9 < 8 ? ROWS[r]?.[cell % 9] : undefined;
    return code ? (this.names.get(code) ?? (code === 'Comma' ? ',' : code.at(-1)!)).toUpperCase() : '';
  }
  rows(): string[] { return ROWS.map((r) => [r[0], r[7]].map((c) => (this.names.get(c) ?? (c === 'Comma' ? ',' : c.at(-1)!)).toUpperCase()).join('–')); }
}
export const keyboard = new Keyboard();
