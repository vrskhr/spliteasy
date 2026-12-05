// Upload the bill photo and save an expense.

async function uploadReceipt(file, gid) {
  if (!file) return null;
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file for the bill photo.');
  if (file.size > 6 * 1024 * 1024) throw new Error('The bill photo must be smaller than 6 MB.');
  const ext = (file.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '');
  const path = `${gid}/${crypto.randomUUID()}.${ext}`;
  const { error } = await client.storage.from(RECEIPT_BUCKET).upload(path, file, { cacheControl: '3600', contentType: file.type, upsert: false });
  if (error) throw error;
  return path;
}
async function saveExpense(event) {
  event.preventDefault();
  const gid = $('xGroup').value;
  const total = Math.round(Number($('xAmount').value) * 100);
  if (!Number.isSafeInteger(total) || total < 1) return showToast('Enter a valid amount.');
  let shares;
  try { shares = readShares(total); } catch (error) { return showToast(error.message); }
  const button = $('xSave');
  button.disabled = true;
  let path = null;
  try {
    path = await uploadReceipt($('xReceipt').files[0], gid);
    const { error } = await client.rpc('create_expense', {
      p_group_id: gid, p_description: $('xDesc').value.trim(), p_amount_cents: total, p_paid_by: $('xPaidBy').value,
      p_expense_date: $('xDate').value, p_receipt_path: path, p_shares: shares
    });
    if (error) throw error;
    $('expenseForm').reset();
    $('xPreview').hidden = true; $('xPreview').removeAttribute('src');
    closeModals();
    await loadData(); render();
    showToast('Expense added.');
  } catch (error) {
    if (path) await client.storage.from(RECEIPT_BUCKET).remove([path]);
    showToast(error.message || 'Could not save this expense.');
  } finally { button.disabled = false; }
}
