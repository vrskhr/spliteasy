// Toast, notices and modal helpers.
function showToast(message) {
  const toast = $('toast');
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toast.classList.remove('visible'), 3200);
}
function setAppNotice(message, kind = 'info') {
  const n = $('appNotice');
  n.textContent = message;
  n.className = `notice notice-${kind}`;
  n.hidden = !message;
}
function setAuthError(message, isError = true) {
  const el = $('authError');
  el.textContent = message;
  el.className = isError ? 'form-error' : 'form-success';
  el.hidden = !message;
}
const openModal = id => { $(id).hidden = false; };
const closeModals = () => { returnToExpense = false; groupForFriend = false; document.querySelectorAll<HTMLElement>('.modal-backdrop').forEach(m => { m.hidden = true; }); };
