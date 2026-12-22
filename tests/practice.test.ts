import { expect, it } from 'vitest';
import { loopWindow, practiceSteps } from '../src/core/practice';
import { LedPlayer } from '../src/core/leds';

it('łączy akordy w kroki', () => {
  const on = (t: number, c: number) => ({ t, type: 'on' as const, page: 0, r: 0, c });
  expect(practiceSteps([on(0, 1), on(0.02, 2), on(0.5, 1)])).toEqual([{ t: 0, page: 0, keys: ['0-0-1', '0-0-2'] }, { t: 0.5, page: 0, keys: ['0-0-1'] }]);
});
it('pętla gra każde zdarzenie dokładnie raz na obieg', () => {
  const ev = [{ b: 0 }, { b: 3.99 }, { b: 1.5 }];
  const got: number[] = [];
  for (let t = 0; t < 12; t += 0.17) got.push(...loopWindow(ev, 4, t, Math.min(12, t + 0.17)).map((x) => x.at));
  expect(got.map((x) => +x.toFixed(2))).toEqual([0, 1.5, 3.99, 4, 5.5, 7.99, 8, 9.5, 11.99]);
});
it('animacja świateł kończy się i pętla bez końca czeka na puszczenie', () => {
  const p = new LedPlayer(), f = () => new Int32Array(81);
  const steps = [{ t: 0, cell: 9, color: '#ff0000' }, { t: 0.1, cell: 9, color: null }];
  p.play('a', { loop: 0, length: 0.2, steps }, 0);
  let x = f(); p.render(x, 0.41); expect(x[9]).toBe(0xff0000);
  p.release('a', 0.45); x = f(); p.render(x, 0.46); expect(x[9]).toBe(0);
});
