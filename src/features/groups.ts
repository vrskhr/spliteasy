// Create group, invite links.
/* ---------------- groups, invites, settle-up ---------------- */
async function createGroup(event) {
  event.preventDefault();
  const name = $('groupName').value.trim();
  if (!name) return;
  const backToExpense = returnToExpense;
  const backToFriend = groupForFriend && !backToExpense;
  try {
    const { data, error } = await client.rpc('create_group', { p_name: name });
    if (error) throw error;
    $('groupForm').reset();
    await loadData();
    if (backToExpense) {                // created from the Add expense form: keep that form as it is, select the new group
      returnToExpense = false;
      $('groupModal').hidden = true;
      $('xGroup').innerHTML = groupOptions();
      $('xGroup').value = data;
      lastPayerChoice = me.id;
      fillPeople();
      render();
      showToast(`Group “${name}” created.`);
      return;
    }
    if (backToFriend) {                 // created from the Add a friend popup: go back to it with the new group selected
      groupForFriend = false;
      $('groupModal').hidden = true;
      render();
      if ($('friendModal').hidden) openFriendForm();
      $('friendGroup').innerHTML = groupOptions();
      $('friendGroup').value = data;
      lastFriendGroup = data;
      showToast(`Group “${name}” created.`);
      return;
    }
    closeModals();
    go('group', data);
    showToast('Group created. Tap “Invite link” or “Add a friend” to add people.');
  } catch (error) { showToast(error.message || 'Could not create the group.'); }
}
async function makeInvite() {
  try {
    const { data, error } = await client.rpc('create_group_invite', { p_group_id: groupId });
    if (error) throw error;
    const url = new URL(location.href);
    url.search = ''; url.hash = '';
    url.searchParams.set('join', data);
    invite = { groupId, url: url.toString() };
    render();
    showToast('Invite link ready.');
  } catch (error) {
    if (needsSetup(error)) openModal('setupModal');
    else showToast(error.message || 'Could not make an invite link.');
  }
}
async function copyInvite() {
  try {
    if (!navigator.clipboard) throw new Error('no clipboard');
    await navigator.clipboard.writeText(invite.url);
  } catch {
    // Plain-http pages (like http://10.0.0.78) have no clipboard API: fall back to a temporary textarea.
    const t = document.createElement('textarea');
    t.value = invite.url; t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.append(t); t.focus(); t.select();
    const ok = document.execCommand && document.execCommand('copy');
    t.remove();
    if (!ok) return showToast('Could not copy. Press and hold the link to copy it.');
  }
  showToast('Invite link copied. Send it to your friend.');
}
