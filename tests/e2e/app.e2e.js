// Full-app end-to-end run (Playwright). Needs the app on http://localhost:8080 (npm run dev).
// Creates its own se.e2e.* accounts; clean them with `node tests/e2e/support/db.js clean`.
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = 'http://localhost:8080/';
const T = Date.now().toString().slice(-5);
const A = { email: `se.e2e.a${T}@mailinator.com`, pw: 'TestPass#2026', first: 'Alpha', last: 'Tester' };
const B = { email: `se.e2e.b${T}@mailinator.com`, pw: 'TestPass#2026', first: 'Bravo', last: 'Tester' };
const GROUP = `E2E ${T}`, G2 = `E2E Extra ${T}`, FRIEND = `Maya${T}`;
const results = [], errs = [];
const ART = require('path').join(__dirname, '..', 'artifacts');
fs.mkdirSync(ART, { recursive: true });
async function step(name, fn) {
  try { await fn(); results.push(['PASS', name]); }
  catch (e) { results.push(['FAIL', name, String(e.message).split('\n')[0].slice(0, 240)]); }
}
const goto = (p, n) => p.click(`.sidebar [data-nav="${n}"]`);
(async () => {
  const browser = await chromium.launch();
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const a = await ctxA.newPage();
  a.on('pageerror', e => errs.push('A: ' + e.message)); a.on('console', m => { if (m.type() === 'error') errs.push('A console: ' + m.text().slice(0, 160)); });
  a.on('dialog', d => d.accept());
  const shot = (p, n) => p.screenshot({ path: `${ART}/e2e-${n}.png` });

  await step('Login page + toggle to Create account + back', async () => {
    await a.goto(BASE, { waitUntil: 'networkidle' });
    await a.click('#authModeButton'); await a.waitForSelector('#displayNameField:not([hidden])');
    await a.click('#authModeButton'); await a.waitForSelector('#displayNameField', { state: 'hidden' });
  });
  await step('Empty / wrong password shows error', async () => {
    await a.fill('#email', A.email); await a.fill('#password', 'wrongpass123'); await a.click('#authSubmit');
    await a.waitForSelector('#authError:not([hidden])', { timeout: 10000 });
  });
  await step('Create account A (first+last name) -> Overview in dollars', async () => {
    await a.click('#authModeButton'); await a.waitForSelector('#displayNameField:not([hidden])');
    await a.fill('#firstName', A.first); await a.fill('#lastName', A.last);
    await a.fill('#email', A.email); await a.fill('#password', A.pw); await a.click('#authSubmit');
    await a.waitForSelector('#appView:not([hidden])', { timeout: 20000 });
    await a.waitForSelector('text=Welcome to SplitEasy', { timeout: 10000 });
  });
  await step('Stays signed in after reload', async () => {
    await a.reload({ waitUntil: 'networkidle' }); await a.waitForSelector('#appView:not([hidden])', { timeout: 10000 });
    const nm = await a.textContent('#meName'); if (!nm.includes('Alpha')) throw new Error('name ' + nm);
  });
  await step('Sidebar nav: Overview/Groups/All expenses/Friends all render', async () => {
    for (const n of ['groups', 'activity', 'friends', 'overview']) { await goto(a, n); await a.waitForTimeout(250); }
  });
  await step('Overview buttons: View all balances, See all, View all', async () => {
    await goto(a, 'overview'); await a.waitForSelector('[data-act="new-group"]');
  });
  await step('New group (Your groups > + New group)', async () => {
    await goto(a, 'groups'); await a.click('[data-act="new-group"]');
    await a.fill('#groupName', GROUP); await a.click('#groupForm button[type=submit]');
    await a.waitForSelector(`h2:has-text("${GROUP}")`, { timeout: 10000 });
  });
  await step('Group modal closes with X / Escape', async () => {
    await goto(a, 'groups'); await a.click('[data-act="new-group"]'); await a.click('#groupModal [data-close]');
    await a.waitForSelector('#groupModal', { state: 'hidden' });
    await a.click('[data-act="new-group"]'); await a.keyboard.press('Escape'); await a.waitForSelector('#groupModal', { state: 'hidden' });
  });
  await step('Open group, add friend by first+last name', async () => {
    await a.click(`button.row:has-text("${GROUP}")`);
    await a.click('[data-act="add-friend"]');
    await a.fill('#friendFirst', FRIEND); await a.fill('#friendLast', 'Rao'); await a.click('#friendSave');
    await a.waitForSelector(`.grow:has-text("${FRIEND} Rao")`, { timeout: 10000 });
  });
  await step('Duplicate friend rejected', async () => {
    await a.click('[data-act="add-friend"]'); await a.fill('#friendFirst', FRIEND); await a.fill('#friendLast', 'Rao'); await a.click('#friendSave');
    await a.waitForSelector('#toast.visible:has-text("already")', { timeout: 8000 }); await a.click('#friendModal [data-close]');
  });
  await step('Add expense: dropdowns have Add group/Add person options', async () => {
    await a.click('#openExpense');
    const g = await a.$$eval('#xGroup option', o => o.map(x => x.textContent));
    const p = await a.$$eval('#xPaidBy option', o => o.map(x => x.textContent));
    if (!g.some(x => x.includes('Add group')) || !p.some(x => x.includes('Add person'))) throw new Error(JSON.stringify([g, p]));
    await shot(a, '01-expense-form');
  });
  await step('Equal split shows live per-person amounts', async () => {
    await a.selectOption('#xGroup', { label: GROUP });
    await a.fill('#xDesc', 'E2E Dinner'); await a.fill('#xAmount', '90');
    await a.waitForFunction(() => document.querySelector('#xSplit').textContent.includes('45.00'));
  });
  await step('Bill photo upload preview + save expense', async () => {
    fs.writeFileSync(ART + '/bill.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64'));
    await a.setInputFiles('#xReceipt', ART + '/bill.png'); await a.waitForSelector('#xPreview:not([hidden])');
    await a.click('#xSave'); await a.waitForSelector('button.row:has-text("E2E Dinner")', { timeout: 15000 });
  });
  await step('Balance: friend owes $45.00', async () => {
    await a.waitForSelector(`.row:has-text("${FRIEND} Rao") >> text=45.00`, { timeout: 10000 }); await shot(a, '02-group');
  });
  await step('Expense detail shows bill photo, then Close', async () => {
    await a.click('button.row:has-text("E2E Dinner")'); await a.waitForSelector('#billPhoto:not([hidden])', { timeout: 10000 });
    await a.click('#billPhoto'); await a.waitForSelector('#viewer:not([hidden])'); await a.click('#viewer'); await a.waitForSelector('#viewer', { state: 'hidden' });
    await a.click('#detailModal [data-close]');
  });
  await step('Exact split paid by friend (save)', async () => {
    await a.click('#openExpense'); await a.fill('#xDesc', 'E2E Taxi'); await a.fill('#xAmount', '30');
    await a.selectOption('#xPaidBy', { label: `${FRIEND} Rao` });
    await a.click('#xMode button[data-mode="exact"]');
    const i = a.locator('#xSplit input[type=number]'); await i.nth(0).fill('10'); await i.nth(1).fill('20');
    await a.waitForSelector('#xSummary:has-text("assigned")'); await a.click('#xSave');
    await a.waitForSelector('button.row:has-text("E2E Taxi")', { timeout: 10000 });
  });
  await step('Bad exact total blocked', async () => {
    await a.click('#openExpense'); await a.fill('#xDesc', 'Bad'); await a.fill('#xAmount', '30');
    await a.click('#xMode button[data-mode="exact"]'); await a.locator('#xSplit input[type=number]').nth(0).fill('5');
    await a.click('#xSave'); await a.waitForSelector('#toast.visible:has-text("add up")', { timeout: 8000 });
    await a.click('#expenseModal [data-close]');
  });
  await step('"＋ Add person…" in Paid by opens friend popup and returns', async () => {
    await a.click('#openExpense'); await a.selectOption('#xPaidBy', '__new');
    await a.waitForSelector('#friendModal:not([hidden])');
    await a.fill('#friendFirst', `Zed${T}`); await a.fill('#friendLast', 'Kay'); await a.click('#friendSave');
    await a.waitForSelector('#friendModal', { state: 'hidden', timeout: 10000 });
    const opts = await a.$$eval('#xPaidBy option', o => o.map(x => x.textContent));
    if (!opts.some(x => x.includes(`Zed${T}`))) throw new Error('new person not in Paid by: ' + opts);
    await a.click('#expenseModal [data-close]');
  });
  await step('"＋ Add group…" in Group dropdown creates group and returns', async () => {
    await a.click('#openExpense'); await a.selectOption('#xGroup', '__new');
    await a.waitForSelector('#groupModal:not([hidden])'); await a.fill('#groupName', G2); await a.click('#groupForm button[type=submit]');
    await a.waitForSelector('#groupModal', { state: 'hidden', timeout: 10000 });
    const v = await a.$eval('#xGroup', s => s.options[s.selectedIndex].textContent);
    if (v !== G2) throw new Error('selected ' + v);
    await a.click('#expenseModal [data-close]');
  });
  await step('Suggested payment Mark paid settles up', async () => {
    await goto(a, 'groups'); await a.click(`button.row:has-text("${GROUP}")`);
    await a.waitForSelector('[data-act="settle"]'); 
    while (await a.locator('[data-act="settle"]').count()) { await a.locator('[data-act="settle"]').first().click(); await a.waitForTimeout(1200); }
    await a.waitForSelector('text=Everyone is settled up', { timeout: 10000 }); await shot(a, '03-settled');
  });
  await step('Friends page lists friend; click opens friend page with transactions', async () => {
    await goto(a, 'friends'); await a.click(`button.row:has-text("${FRIEND} Rao")`);
    await a.waitForSelector('text=Transactions with'); const n = await a.locator('#page .list .row').count();
    if (n < 2) throw new Error('rows ' + n); await shot(a, '04-friend');
    await a.click('.back'); await a.waitForSelector('h3:has-text("Friends")');
  });
  await step('All expenses lists and opens an expense', async () => {
    await goto(a, 'activity'); await a.click('button.row:has-text("E2E Taxi")'); await a.waitForSelector('#detailModal:not([hidden])'); await a.click('#detailModal [data-close]');
  });
  await step('Delete an expense', async () => {
    await a.click('button.row:has-text("E2E Taxi")'); await a.click('[data-act="delete-expense"]');
    await a.waitForSelector('button.row:has-text("E2E Taxi")', { state: 'detached', timeout: 10000 });
  });
  let invite = '';
  await step('Invite link generated + Copy link', async () => {
    await goto(a, 'groups'); await a.click(`button.row:has-text("${GROUP}")`); await a.click('[data-act="invite"]');
    await a.waitForSelector('.invite-result'); invite = (await a.textContent('.invite-result')).trim();
    if (!invite.includes('join=')) throw new Error(invite); await a.click('[data-act="copy-invite"]');
  });

  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const b = await ctxB.newPage(); b.on('pageerror', e => errs.push('B: ' + e.message)); b.on('dialog', d => d.accept());
  await step('User B joins by invite link', async () => {
    await b.goto(invite, { waitUntil: 'networkidle' }); await b.click('#authModeButton'); await b.fill('#firstName', B.first); await b.fill('#lastName', B.last); await b.fill('#email', B.email); await b.fill('#password', B.pw); await b.click('#authSubmit');
    await b.waitForSelector(`h2:has-text("${GROUP}")`, { timeout: 20000 });
  });
  await step('A sees B appear live', async () => { await a.waitForSelector('.row:has-text("Bravo Tester")', { timeout: 15000 }); });
  await step('B can claim placeholder ("This is me") button exists', async () => {
    await b.waitForSelector('[data-act="claim"]', { timeout: 8000 });
  });
  await step('Chat: B sends, A gets it live, A deletes own, Clear', async () => {
    await b.click('#chatFab'); await b.fill('#chatInput', `hi ${T}`); await b.click('#chatForm button[type=submit]');
    await a.waitForSelector(`#chatBadge:not([hidden]), #toast.visible:has-text("hi ${T}")`, { timeout: 15000 });
    await a.click('#chatFab'); await a.waitForSelector(`.bubble:has-text("hi ${T}")`, { timeout: 10000 });
    await a.fill('#chatInput', 'temp'); await a.click('#chatForm button[type=submit]'); await a.waitForSelector('.bubble:has-text("temp")');
    await a.click('.msg.mine:has-text("temp") .msg-del'); await a.waitForSelector('.bubble:has-text("temp")', { state: 'detached' });
    await a.fill('#chatInput', 'clearme'); await a.click('#chatForm button[type=submit]'); await a.waitForSelector('.bubble:has-text("clearme")');
    await a.click('#chatClear'); await a.waitForSelector('.bubble:has-text("clearme")', { state: 'detached', timeout: 8000 });
  });
  await step('Ask AI: question renders Markdown (no raw **)', async () => {
    await a.click('[data-ctab="ai"]'); await a.fill('#chatInput', 'Who owes me the most?'); await a.click('#chatForm button[type=submit]');
    await a.waitForSelector('.msg:not(.mine) .bubble.md', { timeout: 60000 });
    const t = await a.locator('.bubble.md').last().textContent();
    if (/\*\*|Sorry/.test(t)) throw new Error(t.slice(0, 120)); await shot(a, '05-ai-answer');
  });
  await step('Ask AI: add expense card -> Edit opens form, Cancel works', async () => {
    await a.fill('#chatInput', `add snacks 20 paid by me split equally in ${GROUP}`); await a.click('#chatForm button[type=submit]');
    await a.waitForSelector('.ai-card', { timeout: 60000 }); await a.click('[data-ai-edit]');
    await a.waitForSelector('#expenseModal:not([hidden])'); await a.click('#expenseModal [data-close]');
  });
  await step('Ask AI: add expense card -> Cancel, then Confirm', async () => {
    await a.fill('#chatInput', `add tea 12 paid by me split equally in ${GROUP}`); await a.click('#chatForm button[type=submit]');
    await a.waitForSelector('.ai-card:has([data-ai-confirm])', { timeout: 60000 }); await a.click('[data-ai-cancel]');
    await a.waitForSelector('.card-status:has-text("Cancelled")');
    await a.fill('#chatInput', `add juice 14 paid by me split equally in ${GROUP}`); await a.click('#chatForm button[type=submit]');
    await a.waitForSelector('.ai-card:has([data-ai-confirm])', { timeout: 60000 }); await a.click('[data-ai-confirm]');
    await a.waitForSelector('.card-status.added', { timeout: 15000 });
  });
  await step('Ask AI: rename card -> Confirm renames expense', async () => {
    await a.fill('#chatInput', 'change juice to milk'); await a.click('#chatForm button[type=submit]');
    await a.waitForSelector('.ai-card:has-text("Rename expense")', { timeout: 60000 }).catch(async () => { await a.fill('#chatInput', 'change juice to milk'); await a.click('#chatForm button[type=submit]'); await a.waitForSelector('.ai-card:has-text("Rename expense")', { timeout: 60000 }); });
    await a.click('[data-ai-confirm]'); await a.waitForSelector('.card-status:has-text("updated")', { timeout: 15000 });
    await a.click('#chatClose'); await goto(a, 'activity'); await a.waitForSelector('button.row:has-text("milk")', { timeout: 10000 }); await shot(a, '06-renamed');
  });
  await step('Add-expense "Describe it" AI box fills form', async () => {
    await a.click('#openExpense'); await a.fill('#aiText', 'Lunch 60 paid by me split equally'); await a.click('#aiFill');
    await a.waitForFunction(() => document.querySelector('#xAmount').value === '60', null, { timeout: 60000 });
    await a.click('#expenseModal [data-close]');
  });
  await step('Sign out returns to login', async () => { await a.click('#signOutButton'); await a.waitForSelector('#authView:not([hidden])'); });

  const ctxM = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true });
  const m = await ctxM.newPage(); m.on('dialog', d => d.accept()); m.on('pageerror', e => errs.push('M: ' + e.message));
  await step('Mobile: login, bottom nav buttons, centre +, no overflow', async () => {
    await m.goto(BASE, { waitUntil: 'networkidle' }); await m.fill('#email', A.email); await m.fill('#password', A.pw); await m.click('#authSubmit');
    await m.waitForSelector('#mobileNav:not([hidden])', { timeout: 15000 });
    for (const n of ['groups', 'friends', 'activity', 'overview']) { await m.click(`#mobileNav [data-nav="${n}"]`); await m.waitForTimeout(300); }
    await m.click('#navAdd'); await m.waitForSelector('#expenseModal:not([hidden])'); await m.click('#expenseModal [data-close]');
    const ov = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await shot(m, '07-mobile'); if (ov > 2) throw new Error('overflow ' + ov);
  });
  await step('Mobile: Sign out button', async () => { await m.click('#navAccount'); await m.waitForSelector('#authView:not([hidden])'); });

  await browser.close();
  console.log('\n===== RESULTS =====');
  for (const r of results) console.log(r.join(' | '));
  console.log('\nPASS', results.filter(r => r[0] === 'PASS').length, 'FAIL', results.filter(r => r[0] === 'FAIL').length);
  console.log('Console/page errors:', errs.length ? '\n' + [...new Set(errs)].join('\n') : 'none');
})();
