// Group settings: rename, leave or delete a group.
/* ---------------- group settings ---------------- */
let settingsGroupId: string | null = null;

const isAdmin = (g: Group) => g.members.some(m => m.id === me.id && m.role === 'admin');
// Everyone on the expense (payer and shares) is still in its group.
function peopleStillThere(e: Expense) {
  const ids = new Set((groupById(e.group_id)?.members || []).map(m => m.id));
  return ids.has(e.paid_by) && e.shares.every(s => ids.has(s.user_id));
}
function openGroupSettings() {
  const g = groupById(groupId);
  if (!g) return;
  settingsGroupId = g.id;
  const admin = isAdmin(g), balance = groupNet(g.id)[me.id] || 0;
  const others = g.members.some(m => m.id !== me.id && !people[m.id]?.placeholder);
  $('gsName').value = g.name;
  $('gsRename').hidden = !admin;
  $('gsDelete').hidden = !admin;
  $('gsLeave').disabled = balance !== 0 || !others;
  $('gsLeaveHint').textContent = balance !== 0 ? `Settle up first: ${balance > 0 ? 'you are owed' : 'you owe'} ${money(balance)}.`
    : !others ? 'You are the only person with an account here, so you can only delete the group.'
    : 'Past expenses stay. Your share of them is already settled.';
  $('gsDeleteHint').textContent = admin ? 'Removes its expenses and chat for everyone. This cannot be undone.' : 'Only a group admin can rename or delete this group.';
  openModal('groupSettingsModal');
}
// Run one of the group functions; shows the one-time setup steps if the database is not updated yet.
async function groupAction(name: string, args: object, done: string, leaving: boolean) {
  const { error } = await client.rpc(name, args);
  if (error) {
    if (/schema cache/i.test(error.message)) { closeModals(); openSetup('006_group_management.sql'); return false; }
    showToast(error.message);
    return false;
  }
  closeModals();
  if (leaving) {
    if (chat.groupId === settingsGroupId) { closeChat(); chat.groupId = null; }
    go('groups');
  }
  await loadData(); render();
  showToast(done);
  return true;
}
function renameGroup(event) {
  event.preventDefault();
  const name = $('gsName').value.trim();
  if (name) groupAction('rename_group', { p_group_id: settingsGroupId, p_name: name }, 'Group renamed.', false);
}
function leaveGroup() {
  const g = groupById(settingsGroupId);
  if (!g || !confirm(`Leave “${g.name}”? You will need a new invite link to come back.`)) return;
  groupAction('leave_group', { p_group_id: g.id }, `You left “${g.name}”.`, true);
}
async function deleteGroup() {
  const g = groupById(settingsGroupId);
  if (!g) return;
  const open = Object.values(groupNet(g.id)).some(v => v !== 0);
  const typed = prompt(`${open ? 'Some balances are NOT settled. ' : ''}This deletes “${g.name}”, its expenses and its chat for everyone.\n\nType the group name to confirm:`);
  if (typed === null) return;
  if (typed.trim() !== g.name) return showToast('The name did not match, so nothing was deleted.');
  const photos = expenses.filter(e => e.group_id === g.id && e.receipt_path).map(e => e.receipt_path);
  // Photos can only be removed while the group exists, so first check that migration 006 is installed.
  const check = await client.rpc('expense_people_present', { p_expense_id: g.id });
  if (check.error && /schema cache/i.test(check.error.message)) { closeModals(); return openSetup('006_group_management.sql'); }
  if (photos.length) await client.storage.from(RECEIPT_BUCKET).remove(photos);
  await groupAction('delete_group', { p_group_id: g.id }, `“${g.name}” was deleted.`, true);
}
