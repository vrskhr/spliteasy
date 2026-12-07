// Sign in, sign up, sign out.
/* ---------------- auth ---------------- */
function showAuth() {
  $('authView').hidden = false;
  $('appView').hidden = true;
  $('mobileNav').hidden = true;
  $('chatFab').hidden = true; $('chatPanel').hidden = true; chat.open = false; chat.groupId = null; chat.unread = 0;
  closeModals();
  $('authForm').reset();
  setAuthError(linkError);
}
function showApp(user) {
  $('authView').hidden = true;
  $('appView').hidden = false;
  $('mobileNav').hidden = false;
  $('chatFab').hidden = false;
  const name = user.user_metadata?.display_name || user.email || '';
  $('meName').textContent = name;
  $('meEmail').textContent = user.email || '';
  $('meAvatar').textContent = initials(name);
  $('todayLabel').textContent = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
function updateAuthMode() {
  const up = authMode === 'signup', forgot = authMode === 'forgot';
  $('authTitle').textContent = up ? 'Create your account' : forgot ? 'Reset your password' : 'Welcome back';
  $('passwordField').hidden = forgot;
  $('forgotButton').hidden = up || forgot;
  $('displayNameField').hidden = !up;
  $('firstName').required = up;
  $('password').autocomplete = up ? 'new-password' : 'current-password';
  $('authSubmit').textContent = up ? 'Create account' : forgot ? 'Send reset link' : 'Sign in';
  $('authSwitchText').textContent = up ? 'Already have an account?' : forgot ? 'Remembered it?' : 'New to SplitEasy?';
  $('authModeButton').textContent = up || forgot ? 'Sign in' : 'Create an account';
  setAuthError('');
}
async function handleAuthSubmit(event) {
  event.preventDefault();
  if (!client) return setAuthError('Supabase is not configured. Follow the setup steps in README.md.');
  const email = $('email').value.trim();
  const password = $('password').value;
  linkError = '';
  if (authMode === 'forgot') return sendResetLink(email);
  $('authSubmit').disabled = true;
  setAuthError('');
  try {
    if (authMode === 'signup') {
      const { data, error } = await client.auth.signUp({
        email, password,
        options: {
          data: { display_name: `${$('firstName').value.trim()} ${$('lastName').value.trim()}`.trim(), first_name: $('firstName').value.trim(), last_name: $('lastName').value.trim() },
          emailRedirectTo: location.href
        }
      });
      if (error) throw error;
      if (!data.session) setAuthError('Check your email to confirm your account, then sign in.', false);
    } else {
      const { error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
  } catch (error) {
    setAuthError(error.message || 'Could not sign in. Please try again.');
  } finally {
    $('authSubmit').disabled = false;
  }
}
async function signOut() {
  if (channel) await client.removeChannel(channel);
  channel = null; me = null; groups = []; expenses = []; people = {};
  const { error } = await client.auth.signOut();
  if (error) showToast(error.message);
  showAuth();
}
