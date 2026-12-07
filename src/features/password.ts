// Forgot password: email a reset link, then choose a new password after opening it.
/* ---------------- password reset ---------------- */
async function sendResetLink(email: string) {
  if (!email) return setAuthError('Enter your email first.');
  $('authSubmit').disabled = true;
  setAuthError('');
  try {
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    if (error) throw error;
    setAuthError('If that email has an account, a reset link is on its way. Open it on this device.', false);
  } catch (error) {
    setAuthError(error.message || 'Could not send the reset link. Please try again.');
  } finally {
    $('authSubmit').disabled = false;
  }
}
function openPasswordModal() {
  $('passwordForm').reset();
  $('passwordError').hidden = true;
  openModal('passwordModal');
  $('newPassword').focus();
}
async function saveNewPassword(event) {
  event.preventDefault();
  const fail = message => { $('passwordError').textContent = message; $('passwordError').hidden = false; };
  const password = $('newPassword').value;
  if (password.length < 8) return fail('Use at least 8 characters.');
  if (password !== $('repeatPassword').value) return fail('The two passwords do not match.');
  $('passwordSave').disabled = true;
  try {
    const { error } = await client.auth.updateUser({ password });
    if (error) throw error;
    $('passwordForm').reset();
    $('passwordModal').hidden = true;
    showToast('Password changed.');
  } catch (error) { fail(error.message || 'Could not change the password.'); }
  finally { $('passwordSave').disabled = false; }
}
