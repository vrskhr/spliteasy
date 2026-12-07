// Edit an existing expense in the Add expense form.
/* ---------------- edit expense ---------------- */
let editingExpense: Expense | null = null;

// Turn the form into "Edit expense" (or back into "Add an expense").
function setFormMode(e: Expense | null) {
  editingExpense = e;
  $('expenseTitle').textContent = e ? 'Edit expense' : 'Add an expense';
  $('xSave').textContent = e ? 'Save changes' : 'Save expense';
  $('xAiBox').hidden = Boolean(e);
  $('xScanBox').hidden = Boolean(e);
  $('xGroup').disabled = Boolean(e);   // an expense stays in its group
  $('xReceiptHint').textContent = e?.receipt_path ? 'Leave empty to keep the current photo. Up to 6 MB.' : 'Take a photo or choose one. Up to 6 MB.';
}
// Empty everything the form keeps between openings.
function clearExpenseForm() {
  $('expenseForm').reset();
  $('xSplit').innerHTML = '';
  $('xPreview').hidden = true; $('xPreview').removeAttribute('src');
}
function openEditForm(id: string) {
  const e = expenses.find(x => x.id === id);
  const g = e && groupById(e.group_id);
  if (!g) return;
  if (!peopleStillThere(e)) return showToast('Someone on this expense has left the group, so it is locked.');
  closeModals();
  clearExpenseForm();
  setFormMode(e);
  $('xGroup').innerHTML = groupOptions();
  $('xGroup').value = lastGroupChoice = g.id;
  lastPayerChoice = e.paid_by;
  bill = { items: [], tax: '', tip: '' };
  // "Equally" only if it reproduces the saved shares to the cent; otherwise show the exact amounts.
  const saved = new Map(e.shares.map(s => [s.user_id, s.amount_cents]));
  const ids = g.members.map(m => m.id).filter(uid => saved.has(uid));
  const equal = ids.length === saved.size && equalShares(e.amount_cents, ids).every(s => saved.get(s.user_id) === s.amount_cents);
  setMode(equal ? 'equal' : 'exact');
  fillPeople();
  $('xDesc').value = e.description;
  $('xAmount').value = (e.amount_cents / 100).toFixed(2);
  $('xDate').value = e.expense_date;
  $('xSplit').querySelectorAll('[data-uid]').forEach(el => {
    if (equal) el.checked = saved.has(el.dataset.uid);
    else el.value = saved.has(el.dataset.uid) ? (saved.get(el.dataset.uid) / 100).toFixed(2) : '';
  });
  updateShares();
  openModal('expenseModal');
}
