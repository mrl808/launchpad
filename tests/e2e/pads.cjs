// Pady na ekranie: wygląd, rozmiar, pełny ekran z wielodotykiem i granie klawiaturą na całej siatce. Bez Launchpada.
const { chromium } = require('playwright'); const assert = require('assert');
const OUT = process.argv[2];
(async () => {
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const cx = await br.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2, hasTouch: true }), pg = await cx.newPage(); pg.setDefaultTimeout(6000);
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  await pg.addInitScript(() => localStorage.setItem('lang', 'pl'));
  const start = async () => { await pg.goto('http://localhost:4173/'); await pg.locator('#splash').waitFor({ state: 'detached' }); };
  await start();
  const btn = (name) => pg.getByRole('button', { name, exact: true }), body = pg.locator('.body'), dlg = pg.locator('dialog[open]');
  const pad = (r, c) => pg.getByRole('button', { name: new RegExp(`^Pad ${r}, ${c}(:|$)`) });
  /** Naciśnięty pad świeci pełnym kolorem, więc ma poświatę. */
  const lit = (r, c) => pad(r, c).evaluate((e) => !['', 'transparent'].includes(e.style.getPropertyValue('--glow')));
  const until = async (f, want, why) => { let v; for (let i = 0; i < 30; i++) { v = await f(); if (v === want) return; await pg.waitForTimeout(50); } assert.equal(v, want, why); };

  const wide = (await body.boundingBox()).width;
  await btn('Ustawienia').click();
  for (const [name, id] of [['Szkło', 'glass'], ['Płaskie', 'flat'], ['Mat', 'matte']]) { await dlg.getByRole('button', { name, exact: true }).click(); assert.match(await body.getAttribute('class'), new RegExp(id)); if (OUT) { await pg.keyboard.press('Escape'); await pg.mouse.move(5, 5); await body.screenshot({ path: `${OUT}/skin-${id}.png` }); await btn('Ustawienia').click(); } }
  await dlg.getByLabel('Rozmiar').fill('0.6'); await dlg.getByLabel('Pokazuj na padach klawisze komputera').check();
  if (OUT) await pg.screenshot({ path: `${OUT}/pads-settings.png` });
  await pg.keyboard.press('Escape'); assert.ok(Math.abs((await body.boundingBox()).width / wide - 0.6) < 0.01, 'rozmiar');
  await start(); assert.ok(Math.abs((await body.boundingBox()).width / wide - 0.6) < 0.01, 'rozmiar zapamiętany');
  await btn('Ustawienia').click(); await dlg.getByLabel('Rozmiar').fill('1'); await pg.keyboard.press('Escape');

  // klawiatura: dolna połowa, z Shiftem górna; puszczenie Shifta nie zawiesza dźwięku
  assert.equal(await pad(8, 1).locator('kbd').textContent(), 'Z'); assert.equal(await pad(4, 1).locator('kbd').count(), 0);
  await pg.keyboard.down('KeyZ'); await until(() => lit(8, 1), true, 'Z'); await pg.keyboard.up('KeyZ'); await until(() => lit(8, 1), false);
  await pg.keyboard.down('Shift'); assert.equal(await pad(1, 1).locator('kbd').textContent(), '1');
  await pg.keyboard.down('Digit1'); await until(() => lit(1, 1), true, 'Shift+1'); await pg.keyboard.up('Shift'); await pg.keyboard.up('Digit1'); await until(() => lit(1, 1), false, 'puszczenie po Shifcie');

  // pełny ekran i trzy palce naraz
  await btn('Pady na pełnym ekranie').click(); await until(() => pg.evaluate(() => !!document.fullscreenElement), true, 'pełny ekran');
  assert.equal(await btn('Ustawienia').isVisible(), false); assert.ok((await body.boundingBox()).width > wide * 1.1);
  const at = async (r, c) => { const b = await pad(r, c).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, id: (r * 9 + c) % 16 }; };
  const cdp = await cx.newCDPSession(pg), three = [await at(1, 1), await at(2, 3), await at(8, 8)];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: three });
  for (const [r, c] of [[1, 1], [2, 3], [8, 8]]) await until(() => lit(r, c), true, `palec ${r},${c}`);
  if (OUT) await pg.screenshot({ path: `${OUT}/full.png` });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: three.slice(1) }); await until(() => lit(1, 1), false, 'pierwszy palec w górę'); assert.equal(await lit(8, 8), true, 'reszta trzyma');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await until(() => lit(8, 8), false);
  await btn('Zamknij pełny ekran').click(); await btn('Ustawienia').waitFor(); await until(() => pg.evaluate(() => !!document.fullscreenElement), false);
  // telefon: pełny ekran zakrywa menu
  await pg.setViewportSize({ width: 390, height: 780 }); await btn('Pady na pełnym ekranie').click(); await pg.waitForTimeout(200); assert.equal(await pg.locator('nav').isVisible(), false);
  if (OUT) await pg.screenshot({ path: `${OUT}/full-m.png` });
  assert.deepEqual(errs, []); console.log('PADS OK'); await br.close();
})().catch((e) => { console.error(e); process.exit(1); });
