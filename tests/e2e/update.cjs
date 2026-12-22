// Pytanie o aktualizację przy starcie, z udawanym procesem głównym Electrona.
const { chromium } = require('playwright'); const assert = require('assert');
const OUT = process.argv[2];
(async () => {
  const br = await chromium.launch();
  const open = async (portable = false) => {
    const pg = await (await br.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 2 })).newPage(); pg.setDefaultTimeout(6000);
    await pg.addInitScript((portable) => {
      localStorage.setItem('lang', 'pl'); let fn; const s = { state: 'idle', version: '0.9.0', portable }; window.__calls = [];
      window.__tell = (x) => { Object.assign(s, x); fn({ ...s }); };
      window.desktop = { updates: { listen: (f) => { fn = f; f({ ...s }); }, check: () => { window.__calls.push('check'); window.__tell({ state: 'checking' }); window.__tell({ state: 'available', next: '0.9.1' }); }, install: () => window.__calls.push('install') } };
    }, portable);
    await pg.goto('http://localhost:4173/'); return pg;
  };
  const calls = (pg) => pg.evaluate(() => window.__calls.join()), tell = (pg, x) => pg.evaluate((x) => window.__tell(x), x);
  const btn = (pg, name) => pg.getByRole('button', { name, exact: true });

  const yes = async () => {
    const pg = await open(); await btn(pg, 'Tak').waitFor(); assert.equal(await pg.locator('#splash').count(), 0, 'pytanie dopiero po ekranie startowym');
    if (OUT) await pg.screenshot({ path: `${OUT}/update.png` });
    await btn(pg, 'Tak').click(); assert.equal(await calls(pg), 'check,install');
    await tell(pg, { state: 'loading', done: 40 }); await pg.locator('dialog[open]').getByText('Pobieram… 40%').waitFor();
    await tell(pg, { state: 'ready' }); await pg.waitForFunction(() => window.__calls.length === 3);
  };
  const hidden = async () => {
    const pg = await open(); await btn(pg, 'Tak').click(); await tell(pg, { state: 'loading', done: 5 }); await btn(pg, 'Kontynuuj w tle').click();
    await tell(pg, { state: 'ready' }); await pg.getByText('Aktualizacja jest gotowa', { exact: false }).waitFor(); assert.equal(await calls(pg), 'check,install', 'w tle nie zamyka programu');
  };
  const later = async () => {
    const pg = await open(); await btn(pg, 'Później').click(); await btn(pg, 'Później').waitFor({ state: 'hidden' }); assert.equal(await calls(pg), 'check');
    await pg.reload(); await btn(pg, 'Później').waitFor();
  };
  const never = async () => {
    const pg = await open(); await btn(pg, 'Nie pytaj ponownie').click(); await pg.waitForTimeout(600);
    await pg.reload(); await pg.waitForTimeout(3000); assert.equal(await calls(pg), '', 'bez sprawdzania'); assert.equal(await btn(pg, 'Tak').isVisible(), false);
  };
  const portable = async () => { const pg = await open(true); await pg.getByText('Otworzy się strona pobierania', { exact: false }).waitFor(); await btn(pg, 'Tak').click(); await btn(pg, 'Tak').waitFor({ state: 'hidden' }); assert.equal(await calls(pg), 'check,install'); };
  await Promise.all([yes(), hidden(), later(), never(), portable()]);
  console.log('UPDATE OK'); await br.close();
})().catch((e) => { console.error(e); process.exit(1); });
