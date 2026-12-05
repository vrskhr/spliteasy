// Scan a bill: shrink the photo, call ai-bill, items x people grid, save.
// Shrink a bill photo (phones take huge ones) so it uploads fast and fits the AI limit.
function shrinkImage(file) {
  return new Promise<{ blob: Blob; dataUrl: string }>((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, 1400 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(blob => blob ? resolve({ blob, dataUrl: canvas.toDataURL('image/jpeg', 0.82) }) : reject(new Error('Could not read that image.')), 'image/jpeg', 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Choose a photo (JPEG, PNG or WebP).')); };
    img.src = url;
  });
}
/* ---------------- scan a bill: its own screen (items x people grid) ---------------- */
let scan = null;   // { gid, paidBy, desc, date, file, previewUrl, items, tax, tip, busy, stage }
const scanMembers = () => (groupById(scan?.gid)?.members || []).map(m => m.id);
const scanItem = (name = '', price = '') => ({ name, price, who: new Set(scanMembers()) });
const shortName = id => (nameOf(id) === 'You' ? 'You' : nameOf(id).split(/\s+/)[0]);

function openScanModal(pickNow) {
  if (!groups.length) { showToast('Create a group first.'); returnToExpense = false; return openModal('groupModal'); }
  const picked = $('xGroup').value;
  const gid = page === 'group' && groupById(groupId) ? groupId : groupById(picked) ? picked : groups[0].id;
  document.querySelectorAll<HTMLElement>('.modal-backdrop').forEach(m => { m.hidden = true; });
  scan = { gid, paidBy: me.id, desc: '', date: today(), file: null, previewUrl: '', items: [], tax: '', tip: '', busy: false, stage: 'upload', note: '' };
  renderScan();
  openModal('billModal');
  if (pickNow) $('billFile').click();
}
function scanGroupSelect() {
  return `<label class="field">Group<select id="sGroup">${groups.map(g => `<option value="${g.id}" ${g.id === scan.gid ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>`;
}
function renderScan() {
  if (!scan) return;
  const body = $('billBody');
  if (scan.stage === 'upload') {
    body.innerHTML = scanGroupSelect() + (scan.busy
      ? `<div class="scan-busy"><img class="scan-thumb big" src="${scan.previewUrl}" alt="Your bill"><p>⏳ Reading the bill…</p><small>This takes a few seconds.</small></div>`
      : `<button type="button" class="scan-drop" id="sPick"><span class="drop-icon">📷</span><strong>Choose a bill photo</strong><small>Take a photo or pick one from your library</small></button>
         <p class="center"><button type="button" class="text-button" id="sManual">Or type the items in by hand</button></p>`);
    return;
  }
  const ids = scanMembers();
  const rows = scan.items.map((it, i) => `<tr data-i="${i}">
      <td class="c-item"><input class="item-name" data-f="name" maxlength="80" placeholder="Item" value="${esc(it.name)}"><small class="per" data-per="${i}"></small></td>
      <td class="c-price"><input class="item-price" data-f="price" type="number" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(it.price)}"></td>
      ${ids.map(id => `<td class="c-who"><label class="tick"><input type="checkbox" data-s-who="${i}" data-uid="${id}" ${it.who.has(id) ? 'checked' : ''}><span></span></label></td>`).join('')}
      <td class="c-act"><button type="button" class="item-del" data-s-del="${i}" aria-label="Remove item">×</button></td></tr>`).join('');
  const blanks = n => '<td></td>'.repeat(n);
  body.innerHTML = `<div class="scan-top">
      ${scan.previewUrl ? `<img class="scan-thumb" id="sThumb" src="${scan.previewUrl}" alt="Bill photo" title="Tap to enlarge">` : ''}
      <div class="scan-meta">
        <label class="field">What was it for?<input id="sDesc" maxlength="120" placeholder="e.g. Dinner at Spice Garden" value="${esc(scan.desc)}"></label>
        <div class="two">${scanGroupSelect()}<label class="field">Date<input id="sDate" type="date" value="${esc(scan.date)}"></label></div>
        <label class="field">Paid by<select id="sPaid">${ids.map(id => `<option value="${id}" ${id === scan.paidBy ? 'selected' : ''}>${esc(nameOf(id))}</option>`).join('')}</select></label>
      </div>
    </div>
    ${scan.note ? `<p class="hint scan-note">${esc(scan.note)}</p>` : ''}
    <p class="grid-help">Tick the people who shared each item. Tap a person's name to tick or untick everything for them.</p>
    <div class="matrix-wrap"><table class="matrix">
      <thead><tr><th class="c-item">Item</th><th class="c-price">Price ($)</th>${ids.map(id => `<th class="c-who"><button type="button" class="who-head" data-s-col="${id}">${avatar(id, 'sm')}<span>${esc(shortName(id))}</span></button></th>`).join('')}<th class="c-act"></th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr class="f-row"><td class="c-item">Items subtotal</td><td class="c-price" data-t="items"></td>${ids.map(id => `<td class="c-who" data-t="sub-${id}"></td>`).join('')}<td></td></tr>
        <tr class="f-row"><td class="c-item">Tax / fees ($)</td><td class="c-price"><input data-f="tax" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(scan.tax)}"></td>${blanks(ids.length + 1)}</tr>
        <tr class="f-row"><td class="c-item">Tip ($)</td><td class="c-price"><input data-f="tip" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(scan.tip)}"></td>${blanks(ids.length + 1)}</tr>
        <tr class="f-row"><td class="c-item">Tax &amp; tip share</td><td></td>${ids.map(id => `<td class="c-who" data-t="add-${id}"></td>`).join('')}<td></td></tr>
        <tr class="f-total"><td class="c-item">Each person pays</td><td class="c-price" data-t="grand"></td>${ids.map(id => `<td class="c-who" data-t="tot-${id}"></td>`).join('')}<td></td></tr>
      </tfoot>
    </table></div>
    <div class="scan-actions"><button type="button" class="button soft small" id="sAdd">+ Add item</button><button type="button" class="button ghost small" id="sRescan">📷 Scan another photo</button></div>
    <p id="sStatus" class="split-summary" aria-live="polite"></p>
    <button id="sSave" class="button primary full" type="button">Save expense</button>`;
  updateScanTotals();
}
// Copy what is typed / ticked in the grid back into `scan`.
function syncScan() {
  if (!scan || scan.stage !== 'items') return;
  const ids = scanMembers();
  $('billBody').querySelectorAll('tbody tr').forEach(tr => {
    const it = scan.items[Number(tr.dataset.i)];
    if (!it) return;
    it.name = tr.querySelector('[data-f=name]').value;
    it.price = tr.querySelector('[data-f=price]').value;
    it.who = new Set(ids.filter(id => tr.querySelector(`input[type=checkbox][data-uid="${id}"]`)?.checked));
  });
  scan.tax = $('billBody').querySelector('input[data-f=tax]')?.value ?? scan.tax;
  scan.tip = $('billBody').querySelector('input[data-f=tip]')?.value ?? scan.tip;
  if ($('sDesc')) scan.desc = $('sDesc').value;
  if ($('sDate')) scan.date = $('sDate').value;
  if ($('sPaid')) scan.paidBy = $('sPaid').value;
}
function updateScanTotals() {
  const ids = scanMembers();
  const r = computeBill(scan, ids);
  const set = (key, text) => { const el = $('billBody').querySelector(`[data-t="${key}"]`); if (el) el.textContent = text; };
  set('items', money(r.itemsCents)); set('grand', money(r.total));
  for (const id of ids) {
    set(`sub-${id}`, money(r.sub[id])); set(`add-${id}`, r.extra ? money(r.add[id]) : '—'); set(`tot-${id}`, money(r.sub[id] + r.add[id]));
  }
  $('billBody').querySelectorAll('tbody tr').forEach(tr => {
    const it = scan.items[Number(tr.dataset.i)];
    const cents = Math.round((Number(it.price) || 0) * 100), n = it.who.size;
    tr.querySelector('.per').textContent = !cents ? '' : !n ? '⚠ nobody ticked' : `${n} ${n === 1 ? 'person' : 'people'} · ${money(cents / n)} each`;
    tr.classList.toggle('warn', Boolean(cents) && !n);
  });
  const status = $('sStatus'), save = $('sSave');
  const ok = r.items > 0 && !r.unassigned && r.total > 0;
  status.textContent = r.unassigned ? `${r.unassigned} item${r.unassigned === 1 ? ' has' : 's have'} nobody ticked.`
    : !r.items ? 'Add the items and their prices.'
    : `Total ${money(r.total)} — ${r.shares.length} ${r.shares.length === 1 ? 'person pays' : 'people pay'}${r.extra ? ' (tax and tip shared in proportion)' : ''} ✓`;
  status.className = `split-summary ${ok ? 'ok' : r.unassigned ? 'bad' : ''}`;
  save.disabled = !ok;
}
async function scanFileChosen(file) {
  if (!file || !scan) return;
  scan.busy = true; scan.stage = 'upload'; scan.previewUrl = URL.createObjectURL(file); renderScan();
  try {
    const { blob, dataUrl } = await shrinkImage(file);
    const { data, error } = await client.functions.invoke('ai-bill', { body: { image: dataUrl } });
    let message = error?.message || data?.error || '';
    if (error?.context?.json) { try { message = (await error.context.json()).error || message; } catch { /* keep message */ } }
    if (message) throw new Error(/GROQ_API_KEY/.test(message) ? 'AI is not switched on yet: add the GROQ_API_KEY secret in Supabase (Edge Functions → Secrets).' : message);
    if (!data.items?.length) throw new Error('I could not find any items on that bill. Try a clearer, straight-on photo.');
    scan.file = new File([blob], 'bill.jpg', { type: 'image/jpeg' });
    scan.previewUrl = URL.createObjectURL(scan.file);
    scan.items = data.items.map(i => scanItem(i.name, i.price));
    scan.tax = data.tax || ''; scan.tip = data.tip || '';
    if (data.merchant) scan.desc = data.merchant;
    if (data.date) scan.date = data.date;
    const sum = Math.round(scan.items.reduce((t, i) => t + (Number(i.price) || 0) * 100, 0)) + Math.round((Number(scan.tax) || 0) * 100) + Math.round((Number(scan.tip) || 0) * 100);
    const printed = Math.round((Number(data.total) || 0) * 100);
    scan.note = printed && Math.abs(sum - printed) > 1
      ? `Found ${data.items.length} items. They add up to ${money(sum)} but the bill says ${money(printed)}, so please check the prices.`
      : `Found ${data.items.length} items${printed ? ` — matches the bill total ${money(printed)}` : ''}.`;
    scan.stage = 'items';
  } catch (error) { scan.previewUrl = ''; showToast(error.message || 'Could not read that bill.'); }
  finally { scan.busy = false; renderScan(); $('billFile').value = ''; }
}
function scanClick(e) {
  if (!scan) return;
  const el = e.target.closest('button, img');
  if (!el) return;
  if (el.id === 'sPick') return $('billFile').click();
  if (el.id === 'sManual') { scan.stage = 'items'; scan.items = [scanItem()]; scan.note = ''; return renderScan(); }
  if (el.id === 'sRescan') return $('billFile').click();
  if (el.id === 'sThumb') { $('viewer').querySelector('img').src = el.src; $('viewer').hidden = false; return; }
  if (scan.stage !== 'items') return;
  syncScan();
  if (el.id === 'sAdd') { scan.items.push(scanItem()); renderScan(); const names = $('billBody').querySelectorAll('.item-name'); names[names.length - 1]?.focus(); }
  else if (el.dataset.sDel !== undefined) { scan.items.splice(Number(el.dataset.sDel), 1); if (!scan.items.length) scan.items.push(scanItem()); renderScan(); }
  else if (el.dataset.sCol !== undefined) {
    const id = el.dataset.sCol, all = scan.items.every(it => it.who.has(id));
    scan.items.forEach(it => { if (all) it.who.delete(id); else it.who.add(id); });
    renderScan();
  } else if (el.id === 'sSave') saveScan();
}
function scanChange(e) {
  if (!scan) return;
  if (e.target.id === 'sGroup') {
    if (scan.stage === 'items') syncScan();
    scan.gid = e.target.value; scan.paidBy = me.id;
    scan.items.forEach(it => { it.who = new Set(scanMembers()); });
    return renderScan();
  }
  if (scan.stage === 'items') { syncScan(); updateScanTotals(); }
}
async function saveScan() {
  syncScan();
  const r = computeBill(scan, scanMembers());
  if (!r.items) return showToast('Add at least one item with a price.');
  if (r.unassigned) return showToast(`${r.unassigned} item${r.unassigned === 1 ? ' has' : 's have'} nobody ticked. Tick who shared each item.`);
  if (r.total < 1 || r.shares.some(x => x.amount_cents < 0)) return showToast('Check the prices and discounts.');
  const button = $('sSave');
  button.disabled = true;
  let path = null;
  try {
    path = await uploadReceipt(scan.file, scan.gid);
    const { error } = await client.rpc('create_expense', {
      p_group_id: scan.gid, p_description: (scan.desc || '').trim() || 'Bill', p_amount_cents: r.total, p_paid_by: scan.paidBy,
      p_expense_date: scan.date || today(), p_receipt_path: path, p_shares: r.shares
    });
    if (error) throw error;
    const gid = scan.gid;
    $('billModal').hidden = true; scan = null;
    await loadData(); render();
    showToast('Bill added.');
    return gid;
  } catch (error) {
    if (path) await client.storage.from(RECEIPT_BUCKET).remove([path]);
    showToast(error.message || 'Could not save this bill.');
    button.disabled = false;
  }
}
