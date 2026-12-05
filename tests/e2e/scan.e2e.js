// Scan-a-bill end-to-end run: Add expense > Scan a bill > tick people per item > totals > save.
// Needs the app on http://localhost:8080 (npm run dev) and the ai-bill Edge Function deployed.
const { chromium } = require('playwright');
const db = require('./support/db');
const ART = require('path').join(__dirname, '..', 'artifacts');
require('fs').mkdirSync(ART, { recursive: true });
const results = []; const errs = [];
const step = async (n, f) => { try { await f(); results.push(['PASS', n]); } catch (e) { results.push(['FAIL', n, String(e.message).split('\n')[0].slice(0, 280)]); } };
(async () => {
  await db.createTestUser();
  const b = await chromium.launch(); const a = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
  a.on('pageerror', e => errs.push(e.message)); a.on('dialog', d => d.accept());
  await a.goto('http://localhost:8080/', { waitUntil: 'networkidle' }); await a.fill('#email', db.TEST_USER.email); await a.fill('#password', db.TEST_USER.password); await a.click('#authSubmit'); await a.waitForSelector('#appView:not([hidden])');
  await step('Create group + 2 friends', async () => {
    await a.click('[data-act="new-group"]'); await a.fill('#groupName', 'Dinner V4'); await a.click('#groupForm button[type=submit]'); await a.waitForSelector('h2:has-text("Dinner V4")');
    for (const [f, l] of [['Ravi', 'Sharma'], ['Maya', 'Rao']]) { await a.click('[data-act="add-friend"]'); await a.fill('#friendFirst', f); await a.fill('#friendLast', l); await a.click('#friendSave'); await a.waitForSelector(`.grow:has-text("${f} ${l}")`); }
  });
  await step('Scan bill button opens the new screen (file picker + upload stage)', async () => {
    if (await a.locator('#openScan').count()) throw new Error('top-right Scan bill still exists');
    await a.click('#openExpense'); await a.waitForSelector('#expenseModal:not([hidden])'); await a.screenshot({ path: ART + '/v4-form.png' });
    const [fc] = await Promise.all([a.waitForEvent('filechooser', { timeout: 8000 }), a.click('#scanBtn')]);
    await a.waitForSelector('#billModal:not([hidden])'); await a.waitForSelector('#sPick'); await a.screenshot({ path: ART + '/v3-upload.png' });
    await fc.setFiles(require('path').join(__dirname, '..', 'fixtures', 'bill-test.jpg'));
  });
  await step('AI reads the bill into the items x people grid', async () => {
    await a.waitForSelector('table.matrix tbody tr', { timeout: 90000 });
    const n = await a.locator('tbody tr').count(); if (n !== 6) throw new Error('rows ' + n);
    const heads = await a.$$eval('thead .who-head span', e => e.map(x => x.textContent)); console.log('columns:', heads);
    if (heads.length !== 6) throw new Error('people columns ' + heads.length);
    console.log('desc:', await a.inputValue('#sDesc'), '| note:', await a.textContent('.scan-note'));
    await a.screenshot({ path: ART + '/v3-grid-default.png' });
  });
  // columns: You, Ravi, Maya
  const plan = [[1, 1, 1], [1, 1, 0], [0, 1, 0], [1, 0, 1], [0, 0, 1], [1, 1, 1]];
  await step('Customize people per item with the tick grid', async () => {
    for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) {
      const cb = a.locator(`tbody tr:nth-child(${i + 1}) td.c-who`).nth(j).locator('input');
      if ((await cb.isChecked()) !== !!plan[i][j]) await cb.locator('xpath=..').click();
    }
  });
  await step('Per-person totals match an independent calculation', async () => {
    const items = [12.50, 7.50, 16.00, 9.00, 6.25, 5.75];
    const sub = [0, 0, 0]; items.forEach((p, i) => { const c = Math.round(p * 100); const w = plan[i].map((x, k) => x ? k : -1).filter(k => k >= 0); const base = Math.floor(c / w.length); let ex = c - base * w.length; w.forEach(k => { sub[k] += base + (ex-- > 0 ? 1 : 0); }); });
    const extra = 456 + 900, tot = sub.reduce((x, y) => x + y, 0); const exp = sub.map(s => s + Math.floor(extra * s / tot));
    let rem = extra - (exp.reduce((x, y) => x + y, 0) - tot); [0, 1, 2].sort((p, q) => (extra * sub[q] / tot - Math.floor(extra * sub[q] / tot)) - (extra * sub[p] / tot - Math.floor(extra * sub[p] / tot))).forEach(k => { if (rem > 0) { exp[k]++; rem--; } });
    const got = await a.$$eval('tfoot .f-total td.c-who', e => e.map(x => Math.round(Number(x.textContent.replace(/[^0-9.]/g, '')) * 100)));
    console.log('grid totals:', got, 'expected:', exp, '| grand:', await a.textContent('td[data-t=grand]'));
    if (JSON.stringify(got) !== JSON.stringify(exp)) throw new Error('mismatch'); await a.screenshot({ path: ART + '/v3-grid-custom.png' });
  });
  await step('Column header toggles everything for one person', async () => {
    await a.click('thead .who-head >> nth=2'); // Maya: she has items 1,3,4,5 -> not all, so ticks all
    const n = await a.locator('tbody tr td.c-who:nth-child(5) input:checked').count(); if (n !== 6) throw new Error('ticked ' + n);
    await a.click('thead .who-head >> nth=2');
    const m = await a.locator('tbody tr td.c-who:nth-child(5) input:checked').count(); if (m !== 0) throw new Error('left ' + m);
    await a.click('thead .who-head >> nth=2');  // back: all ticked; restore plan for Maya
    for (let i = 0; i < 6; i++) { const cb = a.locator(`tbody tr:nth-child(${i + 1}) td.c-who`).nth(2).locator('input'); if ((await cb.isChecked()) !== !!plan[i][2]) await cb.locator('xpath=..').click(); }
  });
  await step('Item with nobody ticked disables Save with a warning', async () => {
    for (const j of [0, 1, 2]) { const cb = a.locator('tbody tr:nth-child(5) td.c-who').nth(j).locator('input'); if (await cb.isChecked()) await cb.locator('xpath=..').click(); }
    if (!(await a.isDisabled('#sSave'))) throw new Error('save enabled'); console.log('status:', await a.textContent('#sStatus'));
    await a.locator('tbody tr:nth-child(5) td.c-who').nth(2).locator('xpath=.//span').click();
  });
  await step('Add / remove item rows', async () => {
    await a.click('#sAdd'); if (await a.locator('tbody tr').count() !== 7) throw new Error('add failed');
    await a.click('tbody tr:nth-child(7) .item-del'); if (await a.locator('tbody tr').count() !== 6) throw new Error('remove failed');
  });
  await step('Tapping the bill photo opens the viewer', async () => { await a.click('#sThumb'); await a.waitForSelector('#viewer:not([hidden])'); await a.click('#viewer'); });
  await step('Save: expense + shares + photo stored', async () => {
    await a.click('#sSave'); await a.waitForSelector('#billModal', { state: 'hidden', timeout: 20000 });
    await a.waitForSelector('button.row:has-text("Spice Garden")', { timeout: 15000 });
    await a.screenshot({ path: ART + '/v3-saved.png' });
  });
  await b.close();
  console.log('\n===== V3 RESULTS ====='); for (const r of results) console.log(r.join(' | '));
  console.log('PASS', results.filter(r => r[0] === 'PASS').length, 'FAIL', results.filter(r => r[0] === 'FAIL').length, '| page errors:', errs.length ? errs : 'none');
})();
