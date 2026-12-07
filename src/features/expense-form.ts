// Add expense form: Describe-it AI box, split modes (equal / exact / by item), live totals.
/* ---------------- AI: describe an expense in a sentence ---------------- */
async function aiFillExpense() {
  const text = $('aiText').value.trim();
  if (!text) return showToast('Type a sentence first, e.g. “Dinner 1200 split with Anurag”.');
  const button = $('aiFill');
  button.disabled = true; button.textContent = '…';
  try {
    const { data, error } = await client.functions.invoke('ai-expense', {
      body: {
        text, me: me.id, today: today(),
        groups: groups.map(g => ({ id: g.id, name: g.name, members: g.members.map(m => ({ id: m.id, name: nameOf(m.id, true) })) }))
      }
    });
    let message = error?.message || data?.error || '';
    if (error?.context?.json) { try { message = (await error.context.json()).error || message; } catch { /* keep message */ } }
    if (message) throw new Error(/GROQ_API_KEY/.test(message) ? 'AI is not switched on yet: add the GROQ_API_KEY secret in Supabase (Edge Functions → Secrets).' : message);
    applyAi(data);
  } catch (error) { showToast(error.message || 'The AI could not read that. Try rephrasing.'); }
  finally { button.disabled = false; button.textContent = 'Fill'; }
}
function applyAi(d) {
  if (!groupById(d.group_id)) return showToast('The AI could not pick a group.');
  $('xGroup').value = d.group_id; lastGroupChoice = d.group_id;
  lastPayerChoice = d.paid_by || me.id;
  fillPeople();
  $('xDesc').value = d.description || $('xDesc').value;
  if (d.amount > 0) $('xAmount').value = d.amount;
  if (d.date) $('xDate').value = d.date;
  setMode(d.mode === 'exact' ? 'exact' : 'equal');
  const box = $('xSplit');
  if (d.mode === 'exact') {
    box.querySelectorAll('input[type=number]').forEach(i => { i.value = d.exact?.[i.dataset.uid] ?? ''; });
  } else if (d.split_with?.length) {
    const chosen = new Set(d.split_with);
    box.querySelectorAll('input[type=checkbox]').forEach(i => { i.checked = chosen.has(i.dataset.uid); });
  }
  updateShares();
  const note = $('aiNote');
  note.textContent = 'Filled by AI. Please check the details, then Save expense.'; note.hidden = false;
  if (!d.amount) $('xAmount').focus();
}

/* ---------------- add expense ---------------- */
function openExpenseForm() {
  if (!groups.length) { showToast('Create a group first.'); returnToExpense = true; return openModal('groupModal'); }
  if (editingExpense) clearExpenseForm();   // don't carry an edited expense into a new one
  setFormMode(null);
  const select = $('xGroup');
  select.innerHTML = groupOptions();
  select.value = preferredGroup && groupById(preferredGroup) ? preferredGroup : page === 'group' && groupById(groupId) ? groupId : groups[0].id;
  preferredGroup = null;
  lastGroupChoice = select.value;
  lastPayerChoice = me.id;
  $('xDate').value = today();
  $('aiText').value = ''; $('aiNote').hidden = true;
  bill = { items: [], tax: '', tip: '' };
  setMode('equal');
  fillPeople();
  openModal('expenseModal');
}
let preferredGroup = null, lastGroupChoice = null, lastPayerChoice = null, returnToExpense = false;
const groupOptions = () => groups.map(g => `<option value="${g.id}">${esc(g.name)}</option>`).join('') + '<option value="__new">＋ Add group…</option>';

function fillPeople() {
  const picked = $('xGroup').value;
  if (picked === '__new') {            // "+ Add group…" chosen: go create one, then come back here
    $('xGroup').value = lastGroupChoice;
    returnToExpense = true;
    $('groupName').value = ''; openModal('groupModal'); $('groupName').focus();
    return;
  }
  lastGroupChoice = picked;
  const g = groupById(picked);
  if (!g) return;
  bill.items.forEach(it => { it.who = new Set([...it.who].filter(id => g.members.some(m => m.id === id))); if (!it.who.size) it.who = new Set(g.members.map(m => m.id)); });
  $('xGroupLabel').textContent = `${g.name} · ${g.members.length} ${g.members.length === 1 ? 'person' : 'people'}`;
  const keep = lastPayerChoice;
  $('xPaidBy').innerHTML = g.members.map(m => `<option value="${m.id}">${esc(nameOf(m.id))}</option>`).join('') + '<option value="__new">＋ Add person…</option>';
  $('xPaidBy').value = g.members.some(m => m.id === keep) ? keep : me.id;
  lastPayerChoice = $('xPaidBy').value;
  renderSplit();
}
function payerChanged() {
  if ($('xPaidBy').value !== '__new') { lastPayerChoice = $('xPaidBy').value; return; }
  $('xPaidBy').value = lastPayerChoice;   // "+ Add person…" chosen: ask for the name, then come back to this form
  openFriendForm($('xGroup').value);
}
function setMode(mode) {
  xMode = mode;
  $('xAmount').readOnly = mode === 'items';
  document.querySelectorAll<HTMLElement>('#xMode button').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
  renderSplit();
}
function renderSplit() {
  const g = groupById($('xGroup').value);
  if (!g) return;
  if (xMode === 'items') return renderItems();
  const prev = new Map();
  $('xSplit').querySelectorAll('[data-uid]').forEach(el => prev.set(el.dataset.uid, el.type === 'checkbox' ? el.checked : el.value));
  $('xSplit').innerHTML = g.members.map(m => xMode === 'equal'
    ? `<label class="split-row"><input type="checkbox" data-uid="${m.id}" ${prev.get(m.id) === false ? '' : 'checked'}><span>${esc(nameOf(m.id))}</span><b class="share-amt" data-share="${m.id}"></b></label>`
    : `<div class="split-row"><span>${esc(nameOf(m.id))}</span><input type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" data-uid="${m.id}" value="${esc(prev.get(m.id) && prev.get(m.id) !== true ? prev.get(m.id) : '')}"></div>`).join('');
  updateShares();
}
// Live preview of what each person owes for this bill.
function updateShares() {
  const summary = $('xSummary');
  if (xMode === 'items') return updateItemTotals(summary);
  const total = Math.round((Number($('xAmount').value) || 0) * 100);
  if (xMode === 'equal') {
    const ids = [...$('xSplit').querySelectorAll('input:checked')].map(i => i.dataset.uid);
    const shares = total > 0 && ids.length ? Object.fromEntries(equalShares(total, ids).map(s => [s.user_id, s.amount_cents])) : {};
    $('xSplit').querySelectorAll('[data-share]').forEach(el => { el.textContent = shares[el.dataset.share] !== undefined ? money(shares[el.dataset.share]) : '—'; });
    summary.textContent = !total ? 'Enter an amount to see each person’s share.' : !ids.length ? 'Choose at least one person.'
      : `${money(total)} split between ${ids.length} ${ids.length === 1 ? 'person' : 'people'}${total % ids.length === 0 ? ` — ${money(total / ids.length)} each` : ''}.`;
    summary.className = 'split-summary';
  } else {
    const sum = [...$('xSplit').querySelectorAll('input[type=number]')].reduce((t, i) => t + Math.round((Number(i.value) || 0) * 100), 0);
    const left = total - sum;
    summary.textContent = !total ? 'Enter an amount first.' : left === 0 ? `All ${money(total)} assigned ✓` : left > 0 ? `${money(left)} left to assign of ${money(total)}.` : `${money(left)} over the total of ${money(total)}.`;
    summary.className = `split-summary ${total && left === 0 ? 'ok' : left < 0 ? 'bad' : ''}`;
  }
}
function readShares(total) {
  if (xMode === 'items') {
    syncBill();
    const r = computeBill();
    if (!r.items) throw new Error('Add at least one item with a price.');
    if (r.unassigned) throw new Error(`${r.unassigned} item${r.unassigned === 1 ? ' has' : 's have'} nobody ticked. Tick who shared each item.`);
    if (r.shares.some(x => x.amount_cents < 0)) throw new Error('A person ended up with a negative share. Check the discounts.');
    const sum = r.shares.reduce((t, x) => t + x.amount_cents, 0);
    if (sum !== total) throw new Error('The item total changed. Please check the items and try again.');
    return r.shares;
  }
  if (xMode === 'equal') {
    const ids = [...$('xSplit').querySelectorAll('input:checked')].map(i => i.dataset.uid);
    if (!ids.length) throw new Error('Choose at least one person to split with.');
    return equalShares(total, ids);
  }
  const shares = [...$('xSplit').querySelectorAll('input[type=number]')]
    .map(i => ({ user_id: i.dataset.uid, amount_cents: Math.round((Number(i.value) || 0) * 100) }))
    .filter(s => s.amount_cents > 0);
  const sum = shares.reduce((t, s) => t + s.amount_cents, 0);
  if (sum !== total) throw new Error(`Amounts add up to ${money(sum)} but the total is ${money(total)}.`);
  return shares;
}

/* ---------------- itemised split + bill scan ---------------- */
let bill = { items: [], tax: '', tip: '' };   // price/tax/tip kept as typed (dollars)
const memberIds = () => (groupById($('xGroup').value)?.members || []).map(m => m.id);
const newItem = (name = '', price = '') => ({ name, price, who: new Set(memberIds()) });

function renderItems() {
  const g = groupById($('xGroup').value);
  if (!g) return;
  if (!bill.items.length) bill.items.push(newItem());
  $('xSplit').innerHTML = `<div class="items">${bill.items.map((it, i) => `<div class="item" data-i="${i}">
      <div class="item-top"><input class="item-name" data-f="name" maxlength="80" placeholder="Item" value="${esc(it.name)}"><input class="item-price" data-f="price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(it.price)}"><button type="button" class="item-del" data-item-del="${i}" aria-label="Remove item">×</button></div>
      <div class="chips">${g.members.map(m => `<button type="button" class="chip-btn ${it.who.has(m.id) ? 'on' : ''}" data-item-who="${i}" data-w="${m.id}">${esc(nameOf(m.id))}</button>`).join('')}<button type="button" class="chip-btn all" data-item-all="${i}">Everyone</button></div>
    </div>`).join('')}</div>
    <button type="button" class="button soft small" id="itemAdd">+ Add item</button>
    <div class="two extras"><label class="field">Tax / fees ($)<input data-f="tax" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(bill.tax)}"></label>
    <label class="field">Tip ($)<input data-f="tip" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(bill.tip)}"></label></div>
    <div id="itemTotals" class="item-totals"></div>`;
  updateShares();
}
// Copy what is typed in the item rows back into `bill`.
function syncBill() {
  $('xSplit').querySelectorAll('.item').forEach(el => {
    const it = bill.items[Number(el.dataset.i)];
    if (!it) return;
    it.name = el.querySelector('[data-f=name]').value;
    it.price = el.querySelector('[data-f=price]').value;
  });
  const tax = $('xSplit').querySelector('input[data-f=tax]'), tip = $('xSplit').querySelector('input[data-f=tip]');
  if (tax) bill.tax = tax.value;
  if (tip) bill.tip = tip.value;
}
// Each item is split equally between the people ticked on it; tax and tip are shared in proportion to what each person's items cost.
function computeBill(src = bill, ids = memberIds()) {
  const sub = Object.fromEntries(ids.map(id => [id, 0]));
  let unassigned = 0, items = 0, itemsCents = 0;
  for (const it of src.items) {
    const cents = Math.round((Number(it.price) || 0) * 100);
    if (!cents) continue;
    items++; itemsCents += cents;
    const who = ids.filter(id => it.who.has(id));
    if (!who.length) { unassigned++; continue; }
    const sign = cents < 0 ? -1 : 1;
    for (const s of equalShares(Math.abs(cents), who)) sub[s.user_id] += sign * s.amount_cents;
  }
  const extra = Math.round((Number(src.tax) || 0) * 100) + Math.round((Number(src.tip) || 0) * 100);
  const assigned = ids.reduce((t, id) => t + sub[id], 0);
  const add = Object.fromEntries(ids.map(id => [id, 0]));
  if (extra > 0 && assigned > 0) {
    const parts = ids.map(id => { const v = extra * sub[id] / assigned; return { id, f: Math.floor(v), r: v - Math.floor(v) }; });
    let left = extra - parts.reduce((t, p) => t + p.f, 0);
    for (const p of [...parts].sort((a, b) => b.r - a.r)) { if (left > 0 && sub[p.id] > 0) { p.f++; left--; } }
    for (const p of parts) add[p.id] = p.f;
  } else if (extra > 0) {
    for (const s of equalShares(extra, ids)) add[s.user_id] = s.amount_cents;
  }
  const shares = ids.map(id => ({ user_id: id, amount_cents: sub[id] + add[id] })).filter(s => s.amount_cents !== 0);
  return { items, unassigned, shares, sub, add, itemsCents, total: shares.reduce((t, s) => t + s.amount_cents, 0), extra };
}
function updateItemTotals(summary) {
  syncBill();
  const r = computeBill();
  $('xAmount').value = r.total > 0 ? (r.total / 100).toFixed(2) : '';
  const box = $('itemTotals');
  if (box) {
    box.innerHTML = r.shares.length
      ? `<div class="totals-title">Each person pays</div>${r.shares.map(s => `<div class="card-row"><span>${esc(nameOf(s.user_id))}</span><b>${money(s.amount_cents)}</b></div>`).join('')}`
      : '';
  }
  summary.textContent = r.unassigned ? `${r.unassigned} item${r.unassigned === 1 ? ' has' : 's have'} nobody ticked.`
    : !r.items ? 'Add items and tick who shared each one.'
    : `${money(r.total)} total${r.extra ? ` (tax and tip shared in proportion)` : ''} across ${r.shares.length} ${r.shares.length === 1 ? 'person' : 'people'} ✓`;
  summary.className = `split-summary ${r.items && !r.unassigned ? 'ok' : r.unassigned ? 'bad' : ''}`;
}
function itemsClick(e) {
  if (xMode !== 'items') return;
  const b = e.target.closest('button');
  if (!b) return;
  syncBill();
  const idx = v => Number(v);
  if (b.dataset.itemWho !== undefined) {
    const it = bill.items[idx(b.dataset.itemWho)], id = b.dataset.w;
    if (it.who.has(id)) it.who.delete(id); else it.who.add(id);
    b.classList.toggle('on', it.who.has(id));
    updateShares();
  } else if (b.dataset.itemAll !== undefined) {
    const it = bill.items[idx(b.dataset.itemAll)], all = memberIds();
    it.who = it.who.size === all.length ? new Set() : new Set(all);
    renderItems();
  } else if (b.dataset.itemDel !== undefined) {
    bill.items.splice(idx(b.dataset.itemDel), 1);
    renderItems();
  } else if (b.id === 'itemAdd') {
    bill.items.push(newItem());
    renderItems();
    const names = $('xSplit').querySelectorAll('.item-name');
    names[names.length - 1]?.focus();
  }
}
