// Add friends by name, claim a placeholder, share invite, settle up.
/* ---------------- friends by name ---------------- */
let friendFromExpense = false, groupForFriend = false, lastFriendGroup = null;
function openFriendForm(fromExpenseGroup = null) {
  if (!groups.length) { showToast('Create a group first.'); groupForFriend = true; return openModal('groupModal'); }
  friendFromExpense = Boolean(fromExpenseGroup);
  $('friendGroup').innerHTML = groupOptions();
  $('friendGroup').value = fromExpenseGroup || (page === 'group' && groupById(groupId) ? groupId : groups[0].id);
  lastFriendGroup = $('friendGroup').value;
  $('friendFirst').value = ''; $('friendLast').value = '';
  openModal('friendModal');
  $('friendFirst').focus();
}
// "＋ Add group…" in the Add a friend popup: create the group, then return here with it selected.
function friendGroupChanged() {
  if ($('friendGroup').value !== '__new') { lastFriendGroup = $('friendGroup').value; return; }
  $('friendGroup').value = lastFriendGroup;
  groupForFriend = true;
  $('groupName').value = '';
  openModal('groupModal');
  $('groupName').focus();
}
// Adds a person (by first + last name) to a group; returns their id.
async function addPerson(gid, first, last) {
  const name = `${first.trim()} ${last.trim()}`.trim();
  if (!first.trim()) throw new Error('Enter a first name.');
  const { data, error } = await client.rpc('add_placeholder_member', { p_group_id: gid, p_name: name });
  if (error) {
    if (needsSetup(error)) { closeModals(); openModal('setupModal'); throw new Error('One-time setup needed — follow the steps on screen.'); }
    throw new Error(error.message);
  }
  await loadData();
  return { id: data, name };
}
async function addFriend(event) {
  event.preventDefault();
  $('friendSave').disabled = true;
  try {
    const gid = $('friendGroup').value;
    const person = await addPerson(gid, $('friendFirst').value, $('friendLast').value);
    if (friendFromExpense && $('xGroup').value === gid) {   // opened from Add expense: keep that form, refresh its lists
      friendFromExpense = false;
      $('friendModal').hidden = true;
      fillPeople();
      render();
      showToast(`${person.name} added. They're now in Paid by and the split.`);
      return;
    }
    friendFromExpense = false;
    closeModals(); render();
    showToast(`${person.name} added to ${groupById(gid)?.name}. You can now split expenses with them.`);
  } catch (error) { showToast(error.message || 'Could not add this friend.'); }
  finally { $('friendSave').disabled = false; }
}
async function claimPlaceholder(id) {
  if (!confirm(`Are you ${nameOf(id)}? All their expenses will move to your account.`)) return;
  try {
    const { error } = await client.rpc('claim_placeholder', { p_group_id: groupId, p_placeholder_id: id });
    if (error) throw error;
    await loadData(); render();
    showToast('Done. Those expenses are now yours.');
  } catch (error) { showToast(error.message || 'Could not claim this name.'); }
}
async function shareInvite() {
  try { await navigator.share({ title: 'Join my SplitEasy group', text: `Join "${groupById(groupId)?.name}" on SplitEasy`, url: invite.url }); } catch { /* cancelled */ }
}
async function settleUp(index, button) {
  const p = suggestSettlements(groupNet(groupId))[index];
  if (!p) return;
  button.disabled = true;
  try {
    const { error } = await client.rpc('create_expense', {
      p_group_id: groupId, p_description: 'Settlement', p_amount_cents: p.amount, p_paid_by: p.from,
      p_expense_date: today(), p_receipt_path: null, p_shares: [{ user_id: p.to, amount_cents: p.amount }]
    });
    if (error) throw error;
    await loadData(); render();
    showToast('Payment recorded.');
  } catch (error) { button.disabled = false; showToast(error.message || 'Could not record the payment.'); }
}
