// Wire every button and start the app.
/* ---------------- wiring ---------------- */
function init() {
  $('authModeButton').addEventListener('click', () => { authMode = authMode === 'signin' ? 'signup' : 'signin'; linkError = ''; updateAuthMode(); });
  $('authForm').addEventListener('submit', handleAuthSubmit);
  $('forgotButton').addEventListener('click', () => { authMode = 'forgot'; linkError = ''; updateAuthMode(); });
  $('passwordForm').addEventListener('submit', saveNewPassword);
  $('groupSettingsForm').addEventListener('submit', renameGroup);
  $('gsLeave').addEventListener('click', leaveGroup);
  $('gsDelete').addEventListener('click', deleteGroup);
  $('page').addEventListener('input', filtersChanged);
  $('signOutButton').addEventListener('click', signOut);
  $('navAccount').addEventListener('click', () => { if (confirm(`Sign out of ${me?.email || 'SplitEasy'}?`)) signOut(); });
  $('openExpense').addEventListener('click', openExpenseForm);
  // "Scan bill" under "Add expense": open the form and go straight to choosing the bill photo.
  $('navAdd').addEventListener('click', openExpenseForm);
  $('groupForm').addEventListener('submit', createGroup);
  $('friendForm').addEventListener('submit', addFriend);
  $('friendGroup').addEventListener('change', friendGroupChanged);
  $('aiFill').addEventListener('click', aiFillExpense);
  $('aiText').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); aiFillExpense(); } });
  $('chatFab').addEventListener('click', () => (chat.open ? closeChat() : openChat()));
  $('chatClose').addEventListener('click', closeChat);
  $('chatForm').addEventListener('submit', e => { if (recog) recog.stop(); sendMessage(e); });
  setupMic();
  $('chatGroup').addEventListener('change', () => loadMessages($('chatGroup').value));
  $('chatList').addEventListener('click', e => {
    if (e.target.id === 'chatSetup') openSetup('003_chat.sql');
    if (e.target.dataset.ask) askAi(e.target.dataset.ask);
    if (e.target.dataset.del) deleteMessage(e.target.dataset.del);
    if (e.target.dataset.aiConfirm) confirmAiExpense(Number(e.target.dataset.aiConfirm));
    if (e.target.dataset.aiEdit) editAiExpense(Number(e.target.dataset.aiEdit));
    if (e.target.dataset.aiCancel) cancelAiExpense(Number(e.target.dataset.aiCancel));
  });
  $('chatClear').addEventListener('click', clearChat);
  document.querySelectorAll<HTMLElement>('[data-ctab]').forEach(b => b.addEventListener('click', () => setChatMode(b.dataset.ctab)));
  $('copySql').addEventListener('click', copySetupSql);
  $('setupDone').addEventListener('click', () => location.reload());
  $('expenseForm').addEventListener('submit', saveExpense);
  $('xGroup').addEventListener('change', fillPeople);
  $('xPaidBy').addEventListener('change', payerChanged);
  $('xAmount').addEventListener('input', updateShares);
  $('xSplit').addEventListener('input', updateShares);
  $('xSplit').addEventListener('change', updateShares);
  $('xSplit').addEventListener('click', itemsClick);
  $('scanBtn').addEventListener('click', () => openScanModal(true));
  $('billFile').addEventListener('change', () => scanFileChosen($('billFile').files[0]));
  $('billBody').addEventListener('click', scanClick);
  $('billBody').addEventListener('input', scanChange);
  $('billBody').addEventListener('change', scanChange);
  $('xMode').addEventListener('click', e => { if (e.target.dataset.mode) setMode(e.target.dataset.mode); });
  $('xReceipt').addEventListener('change', () => {
    const f = $('xReceipt').files[0];
    $('xPreview').hidden = !f;
    if (f) $('xPreview').src = URL.createObjectURL(f); else $('xPreview').removeAttribute('src');
  });
  $('downloadLegacyBackup').addEventListener('click', downloadLegacyBackup);
  $('legacyBackup').hidden = !readLegacy();

  document.addEventListener('click', (e: TargetEvent) => {
    const nav = e.target.closest('[data-nav]');
    if (nav) { go(nav.dataset.nav); return; }
    if (e.target.closest('[data-close]') || e.target.classList.contains('modal-backdrop')) {
      // close only the popup on top, so cancelling "Add group/person" keeps the expense form open
      const top = e.target.closest('.modal-backdrop');
      if (top) top.hidden = true;
      if (top?.id === 'groupModal') { returnToExpense = false; groupForFriend = false; }
      if (top?.id === 'friendModal') friendFromExpense = false;
      return;
    }
    if (e.target.closest('#viewer')) { $('viewer').hidden = true; return; }
    if (e.target.id === 'billPhoto') { $('viewer').querySelector('img').src = e.target.src; $('viewer').hidden = false; return; }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const { act, id, i } = el.dataset;
    if (act === 'open-group') go('group', id);
    else if (act === 'open-friend') go('friend', id);
    else if (act === 'new-group') openModal('groupModal');
    else if (act === 'add-friend') openFriendForm();
    else if (act === 'claim') claimPlaceholder(id);
    else if (act === 'add-expense') openExpenseForm();
    else if (act === 'open-expense') openExpense(id);
    else if (act === 'delete-expense') deleteExpense(id);
    else if (act === 'edit-expense') openEditForm(id);
    else if (act === 'export-csv') downloadCsv(filteredExpenses());
    else if (act === 'export-group') downloadCsv(expenses.filter(x => x.group_id === groupId), groupById(groupId)?.name);
    else if (act === 'clear-filters') clearFilters();
    else if (act === 'share-statement') shareStatement();
    else if (act === 'download-statement') downloadStatement();
    else if (act === 'share-bill') shareBill(id);
    else if (act === 'group-settings') openGroupSettings();
    else if (act === 'invite') makeInvite();
    else if (act === 'copy-invite') copyInvite();
    else if (act === 'share-invite') shareInvite();
    else if (act === 'settle') settleUp(Number(i), el);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeModals(); $('viewer').hidden = true; } });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }
  if (!configured) { $('configNotice').hidden = false; $('authSubmit').disabled = true; return; }

  client.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') openPasswordModal();
    if (session?.user) queueMicrotask(() => openWorkspace(session.user));
    else { me = null; groups = []; expenses = []; showAuth(); }
  });
  client.auth.getSession().then(({ data, error }) => {
    if (error) return setAuthError(error.message);
    if (data.session?.user) openWorkspace(data.session.user); else showAuth();
    if (data.session?.user && openedFromResetLink && $('passwordModal').hidden) openPasswordModal();
  });
}

updateAuthMode();
init();
