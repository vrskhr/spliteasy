// SplitEasy — Splitwise-style shared expenses on Supabase. Amounts are integer paise (amount_cents).
const $ = id => document.getElementById(id);
const RECEIPT_BUCKET = 'group-receipts';
const LEGACY_KEY = 'spliteasy-v1';
// US dollars only.
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
// The AI sometimes copies a misspelling ("Lekhane"). Snap near-miss words to the real member name.
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
function fixNames(text) {
  const names = [...new Set(Object.values(people).map(p => String(p.name || '').trim().split(/\s+/)[0]).filter(n => n.length >= 4))];
  if (!names.length) return text;
  const known = new Set(names.map(n => n.toLowerCase()));
  const dataWords = new Set((buildContext().toLowerCase().match(/[a-z]{4,}/g) || []));
  return text.replace(/[A-Za-z]{4,}/g, word => {
    const w = word.toLowerCase();
    if (known.has(w) || dataWords.has(w)) return word;
    let best = null, bestD = 99;
    for (const n of names) { const dist = editDistance(w, n.toLowerCase()); if (dist < bestD) { bestD = dist; best = n; } }
    return best && bestD <= (w.length >= 7 ? 2 : 1) ? best.charAt(0).toUpperCase() + best.slice(1) : word;
  });
}
// Never show internal ids (UUIDs) the model may echo from its data, e.g. "group ID: 615ace7b-…".
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const hideIds = text => String(text)
  .replace(new RegExp('\\s*[·,;(—-]*\\s*(?:group |member |expense )?id\\s*[:=]?\\s*' + UUID + '\\)?', 'gi'), '')
  .replace(new RegExp(UUID, 'gi'), '');
const symbolize = text => String(text).replace(/₹/g, '$');
const config = window.SPLITEASY_CONFIG || {};
const configured = Boolean(config.supabaseUrl && config.supabaseAnonKey && window.supabase?.createClient);
// Keep the user signed in: the session is stored in localStorage and refreshed automatically.
const client = configured ? window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'spliteasy-auth' }
}) : null;

let me = null;            // signed-in auth user
let groups = [];          // [{ id, name, members: [{ id, role }] }]
let people = {};          // user id -> { name, email }
let expenses = [];        // all expenses in all my groups
let page = 'overview';    // overview | friends | groups | activity | group
let groupId = null;       // open group when page === 'group'
let friendId = null;      // open friend when page === 'friend'
let invite = { groupId: null, url: '' };
let channel = null;
let authMode = 'signin';
let xMode = 'equal';
let toastTimeout, refreshTimer;

/* ---------------- small helpers ---------------- */
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = cents => currency.format(Math.abs(cents) / 100);
const today = () => new Date().toISOString().slice(0, 10);
const shortDate = d => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const initials = name => String(name).trim().split(/\s+/).slice(0, 2).map(p => p[0] || '').join('').toUpperCase() || '?';
const AVATAR_COLORS = [['#e8c2ad', '#603c2c'], ['#c9d8f2', '#344968'], ['#d6e0a0', '#46552c'], ['#f2bd74', '#4c3422'], ['#d9c8ee', '#4d3a69'], ['#bfe3d8', '#1f5a47']];
function avatar(id, size = '') {
  const [bg, fg] = AVATAR_COLORS[[...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_COLORS.length];
  return `<span class="avatar ${size}" style="background:${bg};color:${fg}">${esc(initials(nameOf(id, true)))}</span>`;
}
function nameOf(id, raw = false) {
  const p = people[id];
  const full = p?.name || p?.email || 'Someone';
  return !raw && me && id === me.id ? 'You' : full;
}
const groupById = id => groups.find(g => g.id === id);
const isSettlement = e => e.description === 'Settlement' && e.shares.length === 1;

// Voice input for the chat box (browser speech recognition; hidden where unsupported).
let recog = null;
function setupMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = $('chatMic');
  if (!SR) return;
  btn.hidden = false;
  btn.addEventListener('click', () => {
    if (recog) return recog.stop();
    const input = $('chatInput');
    const base = input.value ? input.value.trim() + ' ' : '';
    recog = new SR();
    recog.lang = navigator.language || 'en-US';
    recog.interimResults = true;
    recog.onresult = e => {
      input.value = (base + Array.from(e.results).map(r => r[0].transcript).join('')).slice(0, input.maxLength);
    };
    recog.onerror = e => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') showToast('Allow microphone access to use voice.');
      else if (e.error !== 'no-speech' && e.error !== 'aborted') showToast('Voice input failed. Try again.');
    };
    recog.onend = () => { recog = null; btn.classList.remove('listening'); input.focus(); };
    btn.classList.add('listening');
    try { recog.start(); } catch { recog = null; btn.classList.remove('listening'); }
  });
}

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
const closeModals = () => { returnToExpense = false; groupForFriend = false; document.querySelectorAll('.modal-backdrop').forEach(m => { m.hidden = true; }); };

/* ---------------- money maths ---------------- */
function equalShares(totalCents, userIds) {
  const base = Math.floor(totalCents / userIds.length);
  const extra = totalCents - base * userIds.length;
  return userIds.map((user_id, i) => ({ user_id, amount_cents: base + (i < extra ? 1 : 0) }));
}
// Net per member of one group: + is owed money, - owes money.
function groupNet(gid) {
  const net = Object.fromEntries((groupById(gid)?.members || []).map(m => [m.id, 0]));
  for (const e of expenses) {
    if (e.group_id !== gid) continue;
    if (net[e.paid_by] !== undefined) net[e.paid_by] += e.amount_cents;
    for (const s of e.shares) if (net[s.user_id] !== undefined) net[s.user_id] -= s.amount_cents;
  }
  return net;
}
// Net between me and each other person (optionally within one group): + they owe me.
function pairwise(gid = null) {
  const out = {};
  const add = (id, v) => { out[id] = (out[id] || 0) + v; };
  for (const g of groups) if (!gid || g.id === gid) for (const m of g.members) if (m.id !== me.id) out[m.id] = out[m.id] || 0;
  for (const e of expenses) {
    if (gid && e.group_id !== gid) continue;
    for (const s of e.shares) {
      if (e.paid_by === me.id && s.user_id !== me.id) add(s.user_id, s.amount_cents);
      else if (s.user_id === me.id && e.paid_by !== me.id) add(e.paid_by, -s.amount_cents);
    }
  }
  return out;
}
// Greedy debt simplification: fewest payments that clear everyone.
function suggestSettlements(net) {
  const cr = [], db = [];
  for (const [id, v] of Object.entries(net)) { if (v > 0) cr.push({ id, v }); else if (v < 0) db.push({ id, v: -v }); }
  cr.sort((a, b) => b.v - a.v); db.sort((a, b) => b.v - a.v);
  const out = []; let i = 0, j = 0;
  while (i < cr.length && j < db.length) {
    const amount = Math.min(cr[i].v, db[j].v);
    out.push({ from: db[j].id, to: cr[i].id, amount });
    cr[i].v -= amount; db[j].v -= amount;
    if (!cr[i].v) i++;
    if (!db[j].v) j++;
  }
  return out;
}
// What an expense means for me: + I lent, - I borrowed, null = not involved.
function myEffect(e) {
  const share = e.shares.find(s => s.user_id === me.id)?.amount_cents || 0;
  const paid = e.paid_by === me.id ? e.amount_cents : 0;
  if (!paid && !share) return null;
  return paid - share;
}

/* ---------------- auth ---------------- */
function showAuth() {
  $('authView').hidden = false;
  $('appView').hidden = true;
  $('mobileNav').hidden = true;
  $('chatFab').hidden = true; $('chatPanel').hidden = true; chat.open = false; chat.groupId = null; chat.unread = 0;
  closeModals();
  $('authForm').reset();
  setAuthError('');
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
  const up = authMode === 'signup';
  $('authTitle').textContent = up ? 'Create your account' : 'Welcome back';
  $('displayNameField').hidden = !up;
  $('firstName').required = up;
  $('password').autocomplete = up ? 'new-password' : 'current-password';
  $('authSubmit').textContent = up ? 'Create account' : 'Sign in';
  $('authSwitchText').textContent = up ? 'Already have an account?' : 'New to SplitEasy?';
  $('authModeButton').textContent = up ? 'Sign in' : 'Create an account';
  setAuthError('');
}
async function handleAuthSubmit(event) {
  event.preventDefault();
  if (!client) return setAuthError('Supabase is not configured. Follow the setup steps in README.md.');
  const email = $('email').value.trim();
  const password = $('password').value;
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

/* ---------------- data ---------------- */
async function openWorkspace(user) {
  if (me?.id === user.id && !$('appView').hidden) return;
  me = user;
  showApp(user);
  setAppNotice('Loading…');
  try {
    await acceptInviteFromUrl();
    await loadData();
    subscribe();
    setAppNotice('');
    if (page === 'group' && groupById(groupId)) go('group', groupId); else go('overview');
  } catch (error) {
    setAppNotice(error.message || 'Could not load your data. Refresh and try again.', 'error');
  }
}
async function acceptInviteFromUrl() {
  const params = new URLSearchParams(location.search);
  const code = params.get('join');
  if (!code) return;
  const { data, error } = await client.rpc('accept_group_invite', { p_invite_code: code });
  if (error) throw error;
  params.delete('join');
  const q = params.toString();
  history.replaceState({}, '', `${location.pathname}${q ? `?${q}` : ''}${location.hash}`);
  showToast('You joined the group.');
  page = 'group'; groupId = data;
}
async function loadData() {
  const memberQuery = cols => client.from('group_members')
    .select(`group_id, user_id, role, joined_at, group:groups(id, name), profile:profiles(${cols})`).order('joined_at');
  const [gmFirst, ex] = await Promise.all([
    memberQuery('id, display_name, email, is_placeholder'),
    client.from('expenses')
      .select('id, group_id, description, amount_cents, paid_by, expense_date, receipt_path, created_at, shares:expense_shares(user_id, amount_cents)')
      .order('expense_date', { ascending: false })
      .order('created_at', { ascending: false })
  ]);
  // Until supabase/002_invites_and_friends.sql has been run, the is_placeholder column does not exist.
  const gm = gmFirst.error && /is_placeholder/.test(gmFirst.error.message) ? await memberQuery('id, display_name, email') : gmFirst;
  if (gm.error) throw gm.error;
  if (ex.error) throw ex.error;

  const map = new Map();
  people = {};
  for (const row of gm.data || []) {
    if (!row.group) continue;
    if (!map.has(row.group.id)) map.set(row.group.id, { id: row.group.id, name: row.group.name, members: [] });
    map.get(row.group.id).members.push({ id: row.user_id, role: row.role });
    people[row.user_id] = { name: row.profile?.display_name || row.profile?.email || 'Member', email: row.profile?.email || '', placeholder: Boolean(row.profile?.is_placeholder) };
  }
  groups = [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  expenses = (ex.data || []).map(e => ({
    ...e,
    amount_cents: Number(e.amount_cents),
    shares: (e.shares || []).map(s => ({ user_id: s.user_id, amount_cents: Number(s.amount_cents) }))
  }));
  if (page === 'group' && !groupById(groupId)) { page = 'groups'; groupId = null; }
}
function subscribe() {
  if (channel) return;
  const refresh = () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(async () => {
      try { await loadData(); render(); } catch (error) { setAppNotice(error.message, 'error'); }
    }, 300);
  };
  channel = client.channel('spliteasy-live');
  for (const table of ['expenses', 'expense_shares', 'group_members']) {
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, refresh);
  }
  channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, payload => onNewMessage(payload.new));
  channel.subscribe();
}

/* ---------------- navigation + rendering ---------------- */
function go(next, gid = null) {
  page = next; groupId = gid;
  if (next === 'friend') { friendId = gid; groupId = null; }
  const navKey = next === 'group' ? 'groups' : next === 'friend' ? 'friends' : next;
  document.querySelectorAll('[data-nav]').forEach(b => b.classList.toggle('active', b.dataset.nav === navKey));
  render();
  window.scrollTo(0, 0);
}
function render() {
  if (!me) return;
  const title = { overview: 'Your money, in good company.', friends: 'Friends', groups: 'Your groups', activity: 'All expenses' }[page] || (page === 'friend' ? nameOf(friendId) : groupById(groupId)?.name) || 'Group';
  $('pageTitle').textContent = title;
  const view = { overview: renderOverview, friends: renderFriends, groups: renderGroups, activity: renderActivity, group: renderGroup, friend: renderFriend }[page];
  $('page').innerHTML = view();
}

function signed(value) {
  if (value > 0) return { cls: 'pos', label: 'owes you', text: money(value) };
  if (value < 0) return { cls: 'neg', label: 'you owe', text: money(value) };
  return { cls: 'zero', label: '', text: 'settled up' };
}

// Overview: the prototype dashboard (hero balance, owed/owe cards, groups, people to settle, recent activity).
function renderOverview() {
  if (!groups.length) {
    return `<div class="welcome"><div><h2>Welcome to SplitEasy</h2><p>Create a group, add your friends, and start splitting.</p></div></div>
      <div class="list"><div class="empty">No groups yet.<br><button class="button primary" data-act="new-group">Create your first group</button></div></div>`;
  }
  const pw = pairwise();
  const entries = Object.entries(pw);
  const owedList = entries.filter(([, v]) => v > 0), oweList = entries.filter(([, v]) => v < 0);
  const owed = owedList.reduce((t, [, v]) => t + v, 0);
  const owe = oweList.reduce((t, [, v]) => t - v, 0);
  const total = owed - owe;
  const noteText = total > 0 ? '↑ You are owed more than you owe' : total < 0 ? '↓ You owe more than you are owed' : 'You are all settled up';
  const open = entries.filter(([, v]) => v !== 0).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 5);
  const people5 = open.map(([id, v]) => `<div class="person">${avatar(id, 'sm')}<span class="grow">${v > 0 ? `${esc(nameOf(id))} owes you` : `You owe ${esc(nameOf(id))}`}</span><strong class="${v < 0 ? 'neg' : 'pos'}">${money(v)}</strong></div>`).join('')
    || '<div class="muted" style="padding:6px 0">Nobody to settle with. 🎉</div>';
  const recent = expenses.slice(0, 30).map(e => {
    const eff = myEffect(e);
    const sign = eff === null ? { t: money(e.amount_cents), c: 'none' } : eff >= 0 ? { t: `+${money(eff)}`, c: '' } : { t: `−${money(eff)}`, c: 'neg' };
    return `<button class="activity" data-act="open-expense" data-id="${e.id}"><span class="activity-icon ${eff !== null && eff < 0 ? 'out' : ''}">${isSettlement(e) ? '🤝' : eff !== null && eff < 0 ? '↗' : '↙'}</span>
      <span class="activity-copy"><strong>${esc(e.description)} · ${esc(groupById(e.group_id)?.name || '')}</strong><small>${esc(nameOf(e.paid_by))} paid · ${shortDate(e.expense_date)}</small></span>
      <span class="activity-amount ${sign.c}">${sign.t}</span></button>`;
  }).join('') || '<div class="muted">No expenses yet.</div>';
  return `<div class="welcome"><div><h2>Here's the shared picture</h2><p>Your balances across all your groups.</p></div>
      <button class="quiet-link" data-nav="friends">View all balances&nbsp; →</button></div>
    <section class="overview">
      <div class="summary"><div class="summary-label">Your overall balance</div><div class="summary-value">${total < 0 ? '−' : total > 0 ? '+' : ''}${money(total)}</div><div class="summary-note">${noteText}</div></div>
      <div class="stat"><div class="stat-head"><span>You're owed</span><span class="stat-symbol">↙</span></div><div class="stat-value">${money(owed)}</div><div class="stat-foot">Across <strong>${owedList.length} ${owedList.length === 1 ? 'friend' : 'friends'}</strong></div></div>
      <div class="stat owed"><div class="stat-head"><span>You owe</span><span class="stat-symbol">↗</span></div><div class="stat-value">${money(owe)}</div><div class="stat-foot">Across <strong>${oweList.length} ${oweList.length === 1 ? 'friend' : 'friends'}</strong></div></div>
    </section>
    <section class="columns">
      <div>
        <div class="section-head"><h3>Your groups</h3><button data-nav="groups">See all&nbsp; →</button></div>
        <div class="stack">${groups.slice(0, 4).map(groupCard).join('')}</div>
        <div class="balance-box"><div class="balance-title"><span>People to settle with</span><small>${open.length} open ${open.length === 1 ? 'balance' : 'balances'}</small></div>${people5}</div>
      </div>
      <aside>
        <div class="section-head"><h3>Recent activity</h3><button data-nav="activity">View all&nbsp; →</button></div>
        <div class="activity-list">${recent}</div>      </aside>
    </section>`;
}
function groupCard(g, i) {
  const net = groupNet(g.id)[me.id] || 0;
  const count = expenses.filter(e => e.group_id === g.id).length;
  const bal = net > 0 ? `<strong>you get ${money(net)}</strong>` : net < 0 ? `<strong class="neg">you owe ${money(net)}</strong>` : '<strong class="zero">settled up</strong>';
  return `<button class="group c${i % 3}" data-act="open-group" data-id="${g.id}"><span class="group-art c${i % 3}">${['⌂', '✳', '☕'][i % 3]}</span>
    <span class="group-main"><strong>${esc(g.name)}</strong><small>${g.members.length} ${g.members.length === 1 ? 'person' : 'people'}</small></span>
    <span class="group-balance ${net < 0 ? 'neg' : ''}">${bal}<small>${count} expense${count === 1 ? '' : 's'}</small></span></button>`;
}

function renderFriends() {
  if (!groups.length) {
    return `<div class="list"><div class="empty">Create a group, then add or invite your friends.<br><button class="button primary" data-act="new-group">Create a group</button></div></div>`;
  }
  const pw = pairwise();
  const entries = Object.entries(pw).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const owed = entries.reduce((t, [, v]) => t + (v > 0 ? v : 0), 0);
  const owe = entries.reduce((t, [, v]) => t + (v < 0 ? -v : 0), 0);
  const total = owed - owe;
  const headline = total > 0 ? `you are owed ${money(total)}` : total < 0 ? `you owe ${money(total)}` : 'all settled up';
  const rows = entries.map(([id, v]) => {
    const s = signed(v);
    return `<button class="row" data-act="open-friend" data-id="${id}">${avatar(id)}<div class="grow">${esc(nameOf(id))}${people[id]?.placeholder ? '<span class="pill">not on app yet</span>' : ''}</div><div class="amt ${s.cls === 'pos' ? '' : s.cls}">${s.label ? `<small>${s.label}</small>` : ''}${s.text}</div></button>`;
  }).join('');
  return `<div class="total-bar">${avatar(me.id, 'lg')}<div><div class="total-label">Total balance</div><div class="total-value">${headline}</div></div>
      <div class="total-split">You are owed <b>${money(owed)}</b><br>You owe <span class="o">${money(owe)}</span></div></div>
    <div class="section-head"><h3>Friends</h3><button class="button soft small" data-act="add-friend">+ Add a friend</button></div>
    <div class="list">${rows || '<div class="empty">Add a friend by name, or invite them with a link.<br><button class="button primary" data-act="add-friend">Add a friend</button></div>'}</div>`;
}

// What one expense means between me and this friend: + they owe me, - I owe them, 0 = not between us.
function friendEffect(e, fid) {
  const mine = e.shares.find(s => s.user_id === me.id)?.amount_cents || 0;
  const theirs = e.shares.find(s => s.user_id === fid)?.amount_cents || 0;
  if (e.paid_by === me.id && fid !== me.id) return theirs;
  if (e.paid_by === fid) return -mine;
  return 0;
}
function renderFriend() {
  const fid = friendId;
  if (!fid || !people[fid]) return '<button class="back" data-nav="friends">← Friends</button><div class="empty">Friend not found.</div>';
  const list = expenses.filter(e => friendEffect(e, fid) !== 0);
  const total = list.reduce((t, e) => t + friendEffect(e, fid), 0);
  const s = signed(total);
  const headline = total > 0 ? `${esc(nameOf(fid))} owes you ${money(total)}` : total < 0 ? `You owe ${esc(nameOf(fid))} ${money(total)}` : 'All settled up';
  const rows = list.map(e => {
    const v = friendEffect(e, fid), settle = isSettlement(e);
    const label = settle ? (e.paid_by === fid ? 'they paid you' : 'you paid them') : v > 0 ? 'you lent' : 'you borrowed';
    const g = groupById(e.group_id)?.name || '';
    return `<button class="row" data-act="open-expense" data-id="${e.id}"><span class="activity-icon ${settle ? 'settle' : v < 0 ? 'out' : ''}">${settle ? '🤝' : v < 0 ? '↗' : '↙'}</span>
      <div class="grow">${esc(settle ? `${nameOf(e.paid_by)} paid ${nameOf(e.shares[0].user_id)}` : e.description)}<small>${shortDate(e.expense_date)} · ${esc(nameOf(e.paid_by))} paid ${money(e.amount_cents)} · ${esc(g)}</small></div>
      <div class="amt ${v < 0 ? 'neg' : ''}"><small>${label}</small>${money(v)}</div></button>`;
  }).join('');
  return `<button class="back" data-nav="friends">← Friends</button>
    <div class="total-bar">${avatar(fid, 'lg')}<div><div class="total-label">${esc(nameOf(fid))}${people[fid]?.placeholder ? ' · not on app yet' : ''}</div><div class="total-value">${headline}</div></div></div>
    <div class="section-head"><h3>Transactions with ${esc(nameOf(fid))}</h3><button class="button primary small" data-act="add-expense">+ Add expense</button></div>
    <div class="list">${rows || '<div class="empty">No shared expenses yet.</div>'}</div>`;
}

function groupRow(g, i) {
  const net = groupNet(g.id)[me.id] || 0;
  const s = net > 0 ? { c: '', t: `you get ${money(net)}` } : net < 0 ? { c: 'neg', t: `you owe ${money(net)}` } : { c: 'zero', t: 'settled up' };
  const count = expenses.filter(e => e.group_id === g.id).length;
  return `<button class="row" data-act="open-group" data-id="${g.id}"><span class="group-art c${i % 3}">${['⌂', '✳', '☕'][i % 3]}</span>
    <div class="grow">${esc(g.name)}<small>${g.members.length} ${g.members.length === 1 ? 'person' : 'people'} · ${count} expense${count === 1 ? '' : 's'}</small></div>
    <div class="amt ${s.c}">${s.t}</div></button>`;
}
function renderGroups() {
  return `<div class="section-head"><h3>Your groups</h3><button class="button soft small" data-act="new-group">+ New group</button></div>
    <div class="list">${groups.length ? groups.map(groupRow).join('') : '<div class="empty">No groups yet.<br><button class="button primary" data-act="new-group">Create your first group</button></div>'}</div>`;
}

function expenseRow(e, showGroup) {
  const effect = myEffect(e);
  const settle = isSettlement(e);
  const icon = settle ? '<span class="activity-icon settle">🤝</span>' : `<span class="activity-icon ${effect !== null && effect < 0 ? 'out' : ''}">${effect !== null && effect < 0 ? '↗' : '↙'}</span>`;
  const amt = effect === null ? `<div class="amt zero"><small>not involved</small>${money(e.amount_cents)}</div>`
    : effect >= 0 ? `<div class="amt"><small>${settle ? 'you received' : 'you lent'}</small>${money(effect)}</div>`
    : `<div class="amt neg"><small>${settle ? 'you paid' : 'you borrowed'}</small>${money(effect)}</div>`;
  const g = showGroup ? ` · ${esc(groupById(e.group_id)?.name || '')}` : '';
  return `<button class="row" data-act="open-expense" data-id="${e.id}">${icon}
    <div class="grow">${esc(settle ? `${nameOf(e.paid_by)} paid ${nameOf(e.shares[0].user_id)}` : e.description)}${e.receipt_path ? '<span class="pill">photo</span>' : ''}
    <small>${shortDate(e.expense_date)} · ${esc(nameOf(e.paid_by))} paid ${money(e.amount_cents)}${g}</small></div>${amt}</button>`;
}
function renderActivity() {
  return `<div class="list">${expenses.length ? expenses.map(e => expenseRow(e, true)).join('') : '<div class="empty">No expenses yet.<br><button class="button primary" data-act="add-expense">Add the first expense</button></div>'}</div>`;
}

function renderGroup() {
  const g = groupById(groupId);
  if (!g) return '<div class="empty">Group not found.</div>';
  const net = groupNet(g.id);
  const idx = groups.indexOf(g);
  const balances = g.members.map(m => {
    const v = net[m.id] || 0;
    const t = v > 0 ? `gets back ${money(v)}` : v < 0 ? `owes ${money(v)}` : 'settled up';
    const ph = people[m.id]?.placeholder;
    const claim = ph ? `<button class="button soft small" data-act="claim" data-id="${m.id}">This is me</button>` : '';
    return `<div class="row">${avatar(m.id, 'sm')}<div class="grow">${esc(nameOf(m.id))}${m.role === 'admin' ? '<span class="pill">admin</span>' : ''}${ph ? '<span class="pill">not on app yet</span>' : ''}</div>${claim}<div class="amt ${v > 0 ? '' : v < 0 ? 'neg' : 'zero'}">${t}</div></div>`;
  }).join('');
  const payments = suggestSettlements(net);
  const settle = payments.length
    ? payments.map((p, i) => `<div class="settle-row"><div class="grow"><b>${esc(nameOf(p.from))}</b> pay${p.from === me.id ? '' : 's'} <b>${esc(nameOf(p.to))}</b> ${money(p.amount)}</div><button class="button soft small" data-act="settle" data-i="${i}">Mark paid</button></div>`).join('')
    : `<div class="empty">${expenses.some(e => e.group_id === g.id) ? 'Everyone is settled up 🎉' : 'Suggested payments will show here.'}</div>`;
  const list = expenses.filter(e => e.group_id === g.id);
  const inviteBox = invite.groupId === g.id && invite.url
    ? `<p class="invite-result">${esc(invite.url)}</p><div class="detail-head" style="margin-top:-4px"><button class="button primary small" data-act="copy-invite">Copy link</button>${navigator.share ? '<button class="button soft small" data-act="share-invite">Share…</button>' : ''}</div>` : '';
  return `<button class="back" data-nav="groups">← All groups</button>
    <div class="detail-head"><div class="grp"><span class="group-art c${idx % 3}">${['⌂', '✳', '☕'][idx % 3]}</span><div><h2>${esc(g.name)}</h2><span class="muted">${g.members.length} ${g.members.length === 1 ? 'person' : 'people'}</span></div></div>
      <div class="btn-group"><button class="button soft small" data-act="add-friend">+ Add a friend</button> <button class="button soft small" data-act="invite">Invite link</button> <button class="button primary small" data-act="add-expense">+ Add expense</button></div></div>
    ${inviteBox}
    <div class="detail-grid">
      <div><div class="section-head"><h3>Expenses</h3></div><div class="list">${list.length ? list.map(e => expenseRow(e, false)).join('') : '<div class="empty">No expenses yet.</div>'}</div></div>
      <div><div class="section-head"><h3>Balances</h3></div><div class="list">${balances}</div>
        <div class="section-head"><h3>Suggested payments</h3></div><div class="list">${settle}</div></div>
    </div>`;
}

/* ---------------- expense detail ---------------- */
async function openExpense(id) {
  const e = expenses.find(x => x.id === id);
  if (!e) return;
  const g = groupById(e.group_id);
  const rows = e.shares.map(s => `<div class="tree-row">${avatar(s.user_id, 'sm')}<div class="grow">${s.user_id === e.paid_by ? `${esc(nameOf(s.user_id))} ${s.user_id === me.id ? 'keep' : 'keeps'} their share` : `${esc(nameOf(s.user_id))} ${s.user_id === me.id ? 'owe' : 'owes'}`}</div><b>${money(s.amount_cents)}</b></div>`).join('');
  $('detailBody').innerHTML = `<div class="modal-head"><div></div><button class="close" type="button" data-close aria-label="Close">×</button></div>
    <div class="bill-top"><div><h2>${esc(e.description)}</h2><span class="pill" style="margin:0">${esc(g?.name || '')}</span></div><div class="bill-amount">${money(e.amount_cents)}</div></div>
    <div class="bill-meta">${new Date(`${e.expense_date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</div>
    ${e.receipt_path ? '<img id="billPhoto" class="bill-photo" alt="Bill photo" hidden><div id="billPhotoNote" class="no-photo">Loading photo…</div>' : '<div class="no-photo">📷 No bill photo</div>'}
    <div class="tree-row">${avatar(e.paid_by)}<div class="grow"><b>${esc(nameOf(e.paid_by))}</b> paid ${money(e.amount_cents)}</div></div>
    <div class="tree">${rows}</div>
    <button class="button danger full" data-act="delete-expense" data-id="${e.id}">Delete expense</button>`;
  openModal('detailModal');
  if (e.receipt_path) {
    const { data, error } = await client.storage.from(RECEIPT_BUCKET).createSignedUrl(e.receipt_path, 3600);
    const img = $('billPhoto');
    if (!img) return;
    if (error || !data?.signedUrl) { $('billPhotoNote').textContent = 'Could not load the photo.'; return; }
    img.src = data.signedUrl; img.hidden = false; $('billPhotoNote').hidden = true;
  }
}
async function deleteExpense(id) {
  const e = expenses.find(x => x.id === id);
  if (!e || !confirm('Delete this expense for everyone in the group?')) return;
  const { data, error } = await client.from('expenses').delete().eq('id', id).select('id');
  if (error) return showToast(error.message);
  if (!data?.length) return showToast('Only the person who added it, or a group admin, can delete this.');
  if (e.receipt_path) await client.storage.from(RECEIPT_BUCKET).remove([e.receipt_path]);
  closeModals();
  await loadData(); render();
  showToast('Expense deleted.');
}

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

/* ---------------- one-time database update ---------------- */
const needsSetup = error => /add_placeholder_member|claim_placeholder|schema cache|gen_random_bytes/i.test(error?.message || '');
let setupFile = '002_invites_and_friends.sql';
function openSetup(file = '002_invites_and_friends.sql') { setupFile = file; openModal('setupModal'); }
async function copySetupSql() {
  try {
    const sql = await (await fetch(`supabase/${setupFile}`, { cache: 'no-store' })).text();
    if (!navigator.clipboard) throw new Error('no clipboard');
    await navigator.clipboard.writeText(sql);
    showToast('SQL copied. Now open the SQL editor and paste it.');
  } catch {
    window.open(`supabase/${setupFile}`, '_blank');
    showToast('Select all in the page that opened (Ctrl+A), copy it, and paste it in the SQL editor.');
  }
}

/* ---------------- group chat ---------------- */
const chat = { groupId: null, msgs: [], open: false, unread: 0, ready: true, mode: 'group', ai: [], thinking: false };
const timeOf = iso => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
const dayOf = iso => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/* ---- AI assistant tab: ask about your balances and expenses ---- */
const AI_SUGGESTIONS = ['Who owes me the most?', 'Summarize my spending', 'Add dinner 1200 paid by me, split equally', 'How much have I paid in total?'];
function buildContext() {
  const lines = [`Today: ${today()}. The user is "You".`, '', 'GROUPS:'];
  for (const g of groups) {
    const net = groupNet(g.id)[me.id] || 0;
    lines.push(`- ${g.name}: members ${g.members.map(m => nameOf(m.id)).join(', ')}. Your net here: ${net > 0 ? `you are owed ${money(net)}` : net < 0 ? `you owe ${money(net)}` : 'settled up'}.`);
  }
  lines.push('', 'BALANCES WITH EACH PERSON (all groups):');
  const pw = Object.entries(pairwise());
  lines.push(...(pw.length ? pw.map(([id, v]) => `- ${nameOf(id)} ${v > 0 ? `owes You ${money(v)}` : v < 0 ? `is owed ${money(v)} by You` : 'is settled up with You'}`) : ['- none']));
  lines.push('', 'EXPENSES (newest first; "Settlement" = a repayment):');
  for (const e of expenses.slice(0, 60)) {
    lines.push(`- id ${e.id} | ${e.expense_date} | ${groupById(e.group_id)?.name || ''} | ${e.description} | ${money(e.amount_cents)} | paid by ${nameOf(e.paid_by)} | split: ${e.shares.map(s => `${nameOf(s.user_id)} ${money(s.amount_cents)}`).join(', ')}`);
  }
  return lines.join('\n');
}
// Tiny, safe Markdown renderer for AI answers: bold, bullet lists, simple tables, paragraphs (all text is escaped first).
function md(text) {
  const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  let html = '', list = false, table = null;
  const closeList = () => { if (list) { html += '</ul>'; list = false; } };
  const closeTable = () => { if (table) { html += `<table>${table.join('')}</table>`; table = null; } };
  for (const raw of String(text).replace(/\n/g, '\n').split('\n')) {
    const line = raw.trim();
    if (/^[-*•]\s+/.test(line)) {
      closeTable(); if (!list) { html += '<ul>'; list = true; }
      html += `<li>${inline(line.replace(/^[-*•]\s+/, ''))}</li>`; continue;
    }
    if (/^\|.*\|$/.test(line)) {
      closeList();
      if (/^\|[\s:|-]+\|$/.test(line)) continue;
      const tag = table ? 'td' : 'th';
      table = table || [];
      table.push(`<tr>${line.slice(1, -1).split('|').map(c => `<${tag}>${inline(c.trim())}</${tag}>`).join('')}</tr>`); continue;
    }
    closeList(); closeTable();
    if (line) html += `<p>${inline(line.replace(/^#{1,4}\s+/, ''))}</p>`;
  }
  closeList(); closeTable();
  return html;
}
function renderAi() {
  const list = $('chatList');
  if (!chat.ai.length) {
    list.innerHTML = `<div class="chat-empty">Ask me about your balances and expenses ✨<div class="chips-row">${AI_SUGGESTIONS.map(s => `<button type="button" class="chip" data-ask="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>`;
    return;
  }
  list.innerHTML = chat.ai.map((m, i) => m.role === 'user'
    ? `<div class="msg mine"><div class="bubble">${esc(m.content)}</div></div>`
    : m.edit ? `<div class="msg wide"><span class="msg-name">✨ SplitEasy AI</span>${aiEditHtml(m, i)}</div>`
    : m.card ? `<div class="msg wide"><span class="msg-name">✨ SplitEasy AI</span>${aiCardHtml(m, i)}</div>`
    : `<div class="msg"><span class="msg-name">✨ SplitEasy AI</span><div class="bubble md">${md(fixNames(symbolize(hideIds(m.content))))}</div></div>`).join('')
    + (chat.thinking ? '<div class="msg"><span class="msg-name">✨ SplitEasy AI</span><div class="bubble thinking">Thinking…</div></div>' : '');
  list.scrollTop = list.scrollHeight;
}
// The shares an AI-proposed expense would create, in paise.
function cardShares(card) {
  const total = Math.round(card.amount * 100);
  if (card.mode === 'exact') return Object.entries(card.exact).map(([user_id, v]) => ({ user_id, amount_cents: Math.round(v * 100) }));
  return equalShares(total, card.split_with);
}
function aiCardHtml(m, i) {
  const c = m.card;
  const rows = cardShares(c).map(s => `<div class="card-row"><span>${esc(nameOf(s.user_id))}</span><b>${money(s.amount_cents)}</b></div>`).join('');
  const actions = m.status === 'pending'
    ? `<div class="card-actions"><button type="button" class="button primary small" data-ai-confirm="${i}">Confirm &amp; add</button><button type="button" class="button soft small" data-ai-edit="${i}">Edit</button><button type="button" class="button ghost small" data-ai-cancel="${i}">Cancel</button></div>`
    : `<div class="card-status ${m.status}">${m.status === 'added' ? '✓ Added to the group' : m.status === 'adding' ? 'Adding…' : m.status === 'edited' ? 'Opened in the form' : 'Cancelled'}</div>`;
  return `<div class="ai-card"><div class="card-title">${esc(c.description)} <b>${money(Math.round(c.amount * 100))}</b></div>
    <div class="card-meta">${esc(groupById(c.group_id)?.name || '')} · ${shortDate(c.date)} · ${esc(nameOf(c.paid_by))} paid</div>${rows}${actions}</div>`;
}
async function confirmAiEdit(i) {
  const m = chat.ai[i];
  if (!m?.edit || m.status !== 'pending') return;
  m.status = 'adding'; renderAi();
  try {
    const { error } = await client.rpc('update_expense', { p_expense_id: m.edit.expense_id, p_description: m.edit.description, p_expense_date: m.edit.date || null });
    if (error) throw error;
    m.status = 'added';
    await loadData(); render();
    showToast('Expense updated.');
  } catch (error) {
    m.status = 'pending';
    showToast(/update_expense/.test(error.message || '') ? 'Editing needs the one-time database update (migration 004).' : (error.message || 'Could not update this expense.'));
  }
  renderAi();
}
function aiEditHtml(m, i) {
  const c = m.edit;
  const old = expenses.find(e => e.id === c.expense_id);
  const actions = m.status === 'pending'
    ? `<div class="card-actions"><button type="button" class="button primary small" data-ai-confirm="${i}">Confirm change</button><button type="button" class="button ghost small" data-ai-cancel="${i}">Cancel</button></div>`
    : `<div class="card-status ${m.status}">${m.status === 'added' ? '✓ Expense updated' : m.status === 'adding' ? 'Updating…' : 'Cancelled'}</div>`;
  return `<div class="ai-card"><div class="card-title">Rename expense</div>
    <div class="card-row"><span>${esc(c.old || old?.description || '?')}</span><b>→ ${esc(c.description)}</b></div>
    <div class="card-meta">${old ? `${esc(groupById(old.group_id)?.name || '')} · ${money(old.amount_cents)} · ${shortDate(old.expense_date)}` : ''}${c.date ? ` · new date ${shortDate(c.date)}` : ''}</div>${actions}</div>`;
}
async function confirmAiExpense(i) {
  const m = chat.ai[i];
  if (m?.edit) return confirmAiEdit(i);
  if (!m?.card || m.status !== 'pending') return;
  const c = m.card;
  const shares = cardShares(c);
  const total = Math.round(c.amount * 100);
  if (shares.reduce((t, s) => t + s.amount_cents, 0) !== total) return showToast('The split does not add up. Tap Edit to fix it.');
  m.status = 'adding'; renderAi();
  try {
    const { error } = await client.rpc('create_expense', {
      p_group_id: c.group_id, p_description: c.description, p_amount_cents: total, p_paid_by: c.paid_by,
      p_expense_date: c.date, p_receipt_path: null, p_shares: shares
    });
    if (error) throw error;
    m.status = 'added';
    await loadData(); render();
    showToast('Expense added.');
  } catch (error) { m.status = 'pending'; showToast(error.message || 'Could not add this expense.'); }
  renderAi();
}
function editAiExpense(i) {
  const m = chat.ai[i];
  if (!m?.card) return;
  m.status = 'edited'; renderAi();
  openExpenseForm();
  applyAi(m.card);
}
function cancelAiExpense(i) { if (chat.ai[i]?.card || chat.ai[i]?.edit) { chat.ai[i].status = 'cancelled'; renderAi(); } }

async function askAi(question) {
  if (chat.thinking || !question) return;
  const history = chat.ai.slice(-6).map(m => ({ role: m.role, content: m.card ? `Proposed expense: ${m.card.description} ${m.card.amount}` : m.edit ? `Proposed rename to: ${m.edit.description}` : m.content }));
  chat.ai.push({ role: 'user', content: question });
  chat.thinking = true; renderAi();
  try {
    const { data, error } = await client.functions.invoke('ai-ask', {
      body: {
        question, history, context: buildContext(), me: me.id, today: today(),
        groups: groups.map(g => ({ id: g.id, name: g.name, members: g.members.map(m => ({ id: m.id, name: nameOf(m.id, true) })) }))
      }
    });
    let message = error?.message || data?.error || '';
    if (error?.context?.json) { try { message = (await error.context.json()).error || message; } catch { /* keep */ } }
    if (message) throw new Error(/GROQ_API_KEY/.test(message) ? 'AI is not switched on yet: add the GROQ_API_KEY secret in Supabase (Edge Functions → Secrets).' : message);
    if (data.kind === 'expense') chat.ai.push({ role: 'assistant', content: '', card: data.expense, status: 'pending' });
    else if (data.kind === 'edit') chat.ai.push({ role: 'assistant', content: '', edit: { ...data.edit, old: expenses.find(e => e.id === data.edit.expense_id)?.description || '' }, status: 'pending' });
    else chat.ai.push({ role: 'assistant', content: data.answer });
  } catch (error) {
    chat.ai.push({ role: 'assistant', content: `Sorry — ${error.message || 'something went wrong.'}` });
  } finally { chat.thinking = false; renderAi(); }
}
async function clearChat() {
  if (chat.mode === 'ai') {
    if (!chat.ai.length || !confirm('Clear your conversation with the AI?')) return;
    chat.ai = []; renderAi();
    return;
  }
  const mine = chat.msgs.filter(m => m.user_id === me.id).length;
  if (!mine) return showToast('You have no messages here to clear. (You can only delete your own.)');
  if (!confirm(`Delete your ${mine} message${mine === 1 ? '' : 's'} in this group for everyone? Other people's messages stay.`)) return;
  const { error } = await client.from('messages').delete().eq('group_id', chat.groupId).eq('user_id', me.id);
  if (error) return showToast(error.message || 'Could not clear the chat.');
  await loadMessages(chat.groupId);
  showToast('Your messages were deleted.');
}
async function deleteMessage(id) {
  const { error } = await client.from('messages').delete().eq('id', id).eq('user_id', me.id);
  if (error) return showToast(error.message || 'Could not delete the message.');
  chat.msgs = chat.msgs.filter(m => m.id !== id);
  renderChat();
}
function setChatMode(mode) {
  chat.mode = mode;
  document.querySelectorAll('[data-ctab]').forEach(b => b.classList.toggle('on', b.dataset.ctab === mode));
  $('chatGroup').hidden = mode === 'ai';
  $('chatInput').placeholder = mode === 'ai' ? 'Ask about your balances…' : 'Message your group…';
  $('chatInput').maxLength = mode === 'ai' ? 500 : 1000;
  renderChat();
}

function renderChat() {
  if (chat.mode === 'ai') return renderAi();
  const list = $('chatList');
  if (!chat.ready) { list.innerHTML = '<div class="chat-empty">Chat needs a one-time database update.<br><button class="button primary small" id="chatSetup" type="button">Set up chat</button></div>'; return; }
  if (!chat.msgs.length) { list.innerHTML = '<div class="chat-empty">No messages yet. Say hi 👋</div>'; return; }
  let lastDay = '';
  list.innerHTML = chat.msgs.map(m => {
    const mine = m.user_id === me.id;
    const day = dayOf(m.created_at);
    const sep = day !== lastDay ? `<div class="chat-day">${day}</div>` : '';
    lastDay = day;
    return `${sep}<div class="msg ${mine ? 'mine' : ''}">${mine ? '' : `<span class="msg-name">${esc(nameOf(m.user_id))}</span>`}<div class="bubble">${esc(m.body)}</div><span class="msg-time">${timeOf(m.created_at)}${mine ? ` · <button type="button" class="msg-del" data-del="${m.id}">Delete</button>` : ''}</span></div>`;
  }).join('');
  list.scrollTop = list.scrollHeight;
}
function updateChatBadge() {
  $('chatBadge').hidden = chat.unread === 0;
  $('chatBadge').textContent = chat.unread > 9 ? '9+' : chat.unread;
}
async function loadMessages(gid) {
  chat.groupId = gid;
  const { data, error } = await client.from('messages').select('id, group_id, user_id, body, created_at')
    .eq('group_id', gid).order('created_at', { ascending: false }).limit(100);
  if (error) {
    chat.ready = !/messages|schema cache|does not exist/i.test(error.message || '');
    chat.msgs = [];
    if (chat.ready) showToast(error.message);
  } else { chat.ready = true; chat.msgs = data.reverse(); }
  renderChat();
}
async function openChat() {
  if (!groups.length) { showToast('Create a group first to start chatting.'); return openModal('groupModal'); }
  $('chatGroup').innerHTML = groups.map(g => `<option value="${g.id}">${esc(g.name)}</option>`).join('');
  $('chatGroup').value = groupById(chat.groupId) ? chat.groupId : (page === 'group' && groupById(groupId) ? groupId : groups[0].id);
  chat.open = true; chat.unread = 0; updateChatBadge();
  $('chatPanel').hidden = false;
  await loadMessages($('chatGroup').value);
  $('chatInput').focus();
}
function closeChat() { chat.open = false; $('chatPanel').hidden = true; }
async function sendMessage(event) {
  event.preventDefault();
  const body = $('chatInput').value.trim();
  if (chat.mode === 'ai') { $('chatInput').value = ''; return askAi(body); }
  if (!body || !chat.groupId) return;
  $('chatInput').value = '';
  const { data, error } = await client.from('messages').insert({ group_id: chat.groupId, user_id: me.id, body }).select('id, group_id, user_id, body, created_at').single();
  if (error) { $('chatInput').value = body; return showToast(error.message || 'Could not send.'); }
  if (!chat.msgs.some(m => m.id === data.id)) chat.msgs.push(data);
  renderChat();
}
function onNewMessage(m) {
  if (!m || m.user_id === me.id) return;
  if (!people[m.user_id]) loadData().then(() => { render(); if (chat.open) renderChat(); }).catch(() => {});
  if (chat.open && m.group_id === chat.groupId) {
    if (!chat.msgs.some(x => x.id === m.id)) chat.msgs.push(m);
    renderChat();
  } else {
    chat.unread += 1; updateChatBadge();
    showToast(`${nameOf(m.user_id)} (${groupById(m.group_id)?.name || 'group'}): ${m.body.slice(0, 60)}`);
  }
}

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

/* ---------------- AI: describe an expense in a sentence ---------------- */
async function aiFillExpense() {
  const text = $('aiText').value.trim();
  if (!text) return showToast('Type a sentence first, e.g. “Dinner 1200 split with Anurag”.');
  const button = $('aiFill');
  button.disabled = true; button.textContent = '…';
  try {
    const { data, error } = await client.functions.invoke('ai-expense', {
      body: {
        text, me: me.id, today: today(),
        groups: groups.map(g => ({ id: g.id, name: g.name, members: g.members.map(m => ({ id: m.id, name: nameOf(m.id, true) })) }))
      }
    });
    let message = error?.message || data?.error || '';
    if (error?.context?.json) { try { message = (await error.context.json()).error || message; } catch { /* keep message */ } }
    if (message) throw new Error(/GROQ_API_KEY/.test(message) ? 'AI is not switched on yet: add the GROQ_API_KEY secret in Supabase (Edge Functions → Secrets).' : message);
    applyAi(data);
  } catch (error) { showToast(error.message || 'The AI could not read that. Try rephrasing.'); }
  finally { button.disabled = false; button.textContent = 'Fill'; }
}
function applyAi(d) {
  if (!groupById(d.group_id)) return showToast('The AI could not pick a group.');
  $('xGroup').value = d.group_id; lastGroupChoice = d.group_id;
  lastPayerChoice = d.paid_by || me.id;
  fillPeople();
  $('xDesc').value = d.description || $('xDesc').value;
  if (d.amount > 0) $('xAmount').value = d.amount;
  if (d.date) $('xDate').value = d.date;
  setMode(d.mode === 'exact' ? 'exact' : 'equal');
  const box = $('xSplit');
  if (d.mode === 'exact') {
    box.querySelectorAll('input[type=number]').forEach(i => { i.value = d.exact?.[i.dataset.uid] ?? ''; });
  } else if (d.split_with?.length) {
    const chosen = new Set(d.split_with);
    box.querySelectorAll('input[type=checkbox]').forEach(i => { i.checked = chosen.has(i.dataset.uid); });
  }
  updateShares();
  const note = $('aiNote');
  note.textContent = 'Filled by AI. Please check the details, then Save expense.'; note.hidden = false;
  if (!d.amount) $('xAmount').focus();
}

/* ---------------- add expense ---------------- */
function openExpenseForm() {
  if (!groups.length) { showToast('Create a group first.'); returnToExpense = true; return openModal('groupModal'); }
  const select = $('xGroup');
  select.innerHTML = groupOptions();
  select.value = preferredGroup && groupById(preferredGroup) ? preferredGroup : page === 'group' && groupById(groupId) ? groupId : groups[0].id;
  preferredGroup = null;
  lastGroupChoice = select.value;
  lastPayerChoice = me.id;
  $('xDate').value = today();
  $('aiText').value = ''; $('aiNote').hidden = true;
  bill = { items: [], tax: '', tip: '' };
  setMode('equal');
  fillPeople();
  openModal('expenseModal');
}
let preferredGroup = null, lastGroupChoice = null, lastPayerChoice = null, returnToExpense = false;
const groupOptions = () => groups.map(g => `<option value="${g.id}">${esc(g.name)}</option>`).join('') + '<option value="__new">＋ Add group…</option>';

function fillPeople() {
  const picked = $('xGroup').value;
  if (picked === '__new') {            // "+ Add group…" chosen: go create one, then come back here
    $('xGroup').value = lastGroupChoice;
    returnToExpense = true;
    $('groupName').value = ''; openModal('groupModal'); $('groupName').focus();
    return;
  }
  lastGroupChoice = picked;
  const g = groupById(picked);
  if (!g) return;
  bill.items.forEach(it => { it.who = new Set([...it.who].filter(id => g.members.some(m => m.id === id))); if (!it.who.size) it.who = new Set(g.members.map(m => m.id)); });
  $('xGroupLabel').textContent = `${g.name} · ${g.members.length} ${g.members.length === 1 ? 'person' : 'people'}`;
  const keep = lastPayerChoice;
  $('xPaidBy').innerHTML = g.members.map(m => `<option value="${m.id}">${esc(nameOf(m.id))}</option>`).join('') + '<option value="__new">＋ Add person…</option>';
  $('xPaidBy').value = g.members.some(m => m.id === keep) ? keep : me.id;
  lastPayerChoice = $('xPaidBy').value;
  renderSplit();
}
function payerChanged() {
  if ($('xPaidBy').value !== '__new') { lastPayerChoice = $('xPaidBy').value; return; }
  $('xPaidBy').value = lastPayerChoice;   // "+ Add person…" chosen: ask for the name, then come back to this form
  openFriendForm($('xGroup').value);
}
function setMode(mode) {
  xMode = mode;
  $('xAmount').readOnly = mode === 'items';
  document.querySelectorAll('#xMode button').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
  renderSplit();
}
function renderSplit() {
  const g = groupById($('xGroup').value);
  if (!g) return;
  if (xMode === 'items') return renderItems();
  const prev = new Map();
  $('xSplit').querySelectorAll('[data-uid]').forEach(el => prev.set(el.dataset.uid, el.type === 'checkbox' ? el.checked : el.value));
  $('xSplit').innerHTML = g.members.map(m => xMode === 'equal'
    ? `<label class="split-row"><input type="checkbox" data-uid="${m.id}" ${prev.get(m.id) === false ? '' : 'checked'}><span>${esc(nameOf(m.id))}</span><b class="share-amt" data-share="${m.id}"></b></label>`
    : `<div class="split-row"><span>${esc(nameOf(m.id))}</span><input type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" data-uid="${m.id}" value="${esc(prev.get(m.id) && prev.get(m.id) !== true ? prev.get(m.id) : '')}"></div>`).join('');
  updateShares();
}
// Live preview of what each person owes for this bill.
function updateShares() {
  const summary = $('xSummary');
  if (xMode === 'items') return updateItemTotals(summary);
  const total = Math.round((Number($('xAmount').value) || 0) * 100);
  if (xMode === 'equal') {
    const ids = [...$('xSplit').querySelectorAll('input:checked')].map(i => i.dataset.uid);
    const shares = total > 0 && ids.length ? Object.fromEntries(equalShares(total, ids).map(s => [s.user_id, s.amount_cents])) : {};
    $('xSplit').querySelectorAll('[data-share]').forEach(el => { el.textContent = shares[el.dataset.share] !== undefined ? money(shares[el.dataset.share]) : '—'; });
    summary.textContent = !total ? 'Enter an amount to see each person’s share.' : !ids.length ? 'Choose at least one person.'
      : `${money(total)} split between ${ids.length} ${ids.length === 1 ? 'person' : 'people'}${total % ids.length === 0 ? ` — ${money(total / ids.length)} each` : ''}.`;
    summary.className = 'split-summary';
  } else {
    const sum = [...$('xSplit').querySelectorAll('input[type=number]')].reduce((t, i) => t + Math.round((Number(i.value) || 0) * 100), 0);
    const left = total - sum;
    summary.textContent = !total ? 'Enter an amount first.' : left === 0 ? `All ${money(total)} assigned ✓` : left > 0 ? `${money(left)} left to assign of ${money(total)}.` : `${money(left)} over the total of ${money(total)}.`;
    summary.className = `split-summary ${total && left === 0 ? 'ok' : left < 0 ? 'bad' : ''}`;
  }
}
function readShares(total) {
  if (xMode === 'items') {
    syncBill();
    const r = computeBill();
    if (!r.items) throw new Error('Add at least one item with a price.');
    if (r.unassigned) throw new Error(`${r.unassigned} item${r.unassigned === 1 ? ' has' : 's have'} nobody ticked. Tick who shared each item.`);
    if (r.shares.some(x => x.amount_cents < 0)) throw new Error('A person ended up with a negative share. Check the discounts.');
    const sum = r.shares.reduce((t, x) => t + x.amount_cents, 0);
    if (sum !== total) throw new Error('The item total changed. Please check the items and try again.');
    return r.shares;
  }
  if (xMode === 'equal') {
    const ids = [...$('xSplit').querySelectorAll('input:checked')].map(i => i.dataset.uid);
    if (!ids.length) throw new Error('Choose at least one person to split with.');
    return equalShares(total, ids);
  }
  const shares = [...$('xSplit').querySelectorAll('input[type=number]')]
    .map(i => ({ user_id: i.dataset.uid, amount_cents: Math.round((Number(i.value) || 0) * 100) }))
    .filter(s => s.amount_cents > 0);
  const sum = shares.reduce((t, s) => t + s.amount_cents, 0);
  if (sum !== total) throw new Error(`Amounts add up to ${money(sum)} but the total is ${money(total)}.`);
  return shares;
}

/* ---------------- itemised split + bill scan ---------------- */
let bill = { items: [], tax: '', tip: '' };   // price/tax/tip kept as typed (dollars)
const memberIds = () => (groupById($('xGroup').value)?.members || []).map(m => m.id);
const newItem = (name = '', price = '') => ({ name, price, who: new Set(memberIds()) });

function renderItems() {
  const g = groupById($('xGroup').value);
  if (!g) return;
  if (!bill.items.length) bill.items.push(newItem());
  $('xSplit').innerHTML = `<div class="items">${bill.items.map((it, i) => `<div class="item" data-i="${i}">
      <div class="item-top"><input class="item-name" data-f="name" maxlength="80" placeholder="Item" value="${esc(it.name)}"><input class="item-price" data-f="price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(it.price)}"><button type="button" class="item-del" data-item-del="${i}" aria-label="Remove item">×</button></div>
      <div class="chips">${g.members.map(m => `<button type="button" class="chip-btn ${it.who.has(m.id) ? 'on' : ''}" data-item-who="${i}" data-w="${m.id}">${esc(nameOf(m.id))}</button>`).join('')}<button type="button" class="chip-btn all" data-item-all="${i}">Everyone</button></div>
    </div>`).join('')}</div>
    <button type="button" class="button soft small" id="itemAdd">+ Add item</button>
    <div class="two extras"><label class="field">Tax / fees ($)<input data-f="tax" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(bill.tax)}"></label>
    <label class="field">Tip ($)<input data-f="tip" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(bill.tip)}"></label></div>
    <div id="itemTotals" class="item-totals"></div>`;
  updateShares();
}
// Copy what is typed in the item rows back into `bill`.
function syncBill() {
  $('xSplit').querySelectorAll('.item').forEach(el => {
    const it = bill.items[Number(el.dataset.i)];
    if (!it) return;
    it.name = el.querySelector('[data-f=name]').value;
    it.price = el.querySelector('[data-f=price]').value;
  });
  const tax = $('xSplit').querySelector('input[data-f=tax]'), tip = $('xSplit').querySelector('input[data-f=tip]');
  if (tax) bill.tax = tax.value;
  if (tip) bill.tip = tip.value;
}
// Each item is split equally between the people ticked on it; tax and tip are shared in proportion to what each person's items cost.
function computeBill(src = bill, ids = memberIds()) {
  const sub = Object.fromEntries(ids.map(id => [id, 0]));
  let unassigned = 0, items = 0, itemsCents = 0;
  for (const it of src.items) {
    const cents = Math.round((Number(it.price) || 0) * 100);
    if (!cents) continue;
    items++; itemsCents += cents;
    const who = ids.filter(id => it.who.has(id));
    if (!who.length) { unassigned++; continue; }
    const sign = cents < 0 ? -1 : 1;
    for (const s of equalShares(Math.abs(cents), who)) sub[s.user_id] += sign * s.amount_cents;
  }
  const extra = Math.round((Number(src.tax) || 0) * 100) + Math.round((Number(src.tip) || 0) * 100);
  const assigned = ids.reduce((t, id) => t + sub[id], 0);
  const add = Object.fromEntries(ids.map(id => [id, 0]));
  if (extra > 0 && assigned > 0) {
    const parts = ids.map(id => { const v = extra * sub[id] / assigned; return { id, f: Math.floor(v), r: v - Math.floor(v) }; });
    let left = extra - parts.reduce((t, p) => t + p.f, 0);
    for (const p of [...parts].sort((a, b) => b.r - a.r)) { if (left > 0 && sub[p.id] > 0) { p.f++; left--; } }
    for (const p of parts) add[p.id] = p.f;
  } else if (extra > 0) {
    for (const s of equalShares(extra, ids)) add[s.user_id] = s.amount_cents;
  }
  const shares = ids.map(id => ({ user_id: id, amount_cents: sub[id] + add[id] })).filter(s => s.amount_cents !== 0);
  return { items, unassigned, shares, sub, add, itemsCents, total: shares.reduce((t, s) => t + s.amount_cents, 0), extra };
}
function updateItemTotals(summary) {
  syncBill();
  const r = computeBill();
  $('xAmount').value = r.total > 0 ? (r.total / 100).toFixed(2) : '';
  const box = $('itemTotals');
  if (box) {
    box.innerHTML = r.shares.length
      ? `<div class="totals-title">Each person pays</div>${r.shares.map(s => `<div class="card-row"><span>${esc(nameOf(s.user_id))}</span><b>${money(s.amount_cents)}</b></div>`).join('')}`
      : '';
  }
  summary.textContent = r.unassigned ? `${r.unassigned} item${r.unassigned === 1 ? ' has' : 's have'} nobody ticked.`
    : !r.items ? 'Add items and tick who shared each one.'
    : `${money(r.total)} total${r.extra ? ` (tax and tip shared in proportion)` : ''} across ${r.shares.length} ${r.shares.length === 1 ? 'person' : 'people'} ✓`;
  summary.className = `split-summary ${r.items && !r.unassigned ? 'ok' : r.unassigned ? 'bad' : ''}`;
}
function itemsClick(e) {
  if (xMode !== 'items') return;
  const b = e.target.closest('button');
  if (!b) return;
  syncBill();
  const idx = v => Number(v);
  if (b.dataset.itemWho !== undefined) {
    const it = bill.items[idx(b.dataset.itemWho)], id = b.dataset.w;
    if (it.who.has(id)) it.who.delete(id); else it.who.add(id);
    b.classList.toggle('on', it.who.has(id));
    updateShares();
  } else if (b.dataset.itemAll !== undefined) {
    const it = bill.items[idx(b.dataset.itemAll)], all = memberIds();
    it.who = it.who.size === all.length ? new Set() : new Set(all);
    renderItems();
  } else if (b.dataset.itemDel !== undefined) {
    bill.items.splice(idx(b.dataset.itemDel), 1);
    renderItems();
  } else if (b.id === 'itemAdd') {
    bill.items.push(newItem());
    renderItems();
    const names = $('xSplit').querySelectorAll('.item-name');
    names[names.length - 1]?.focus();
  }
}
// Shrink a bill photo (phones take huge ones) so it uploads fast and fits the AI limit.
function shrinkImage(file) {
  return new Promise((resolve, reject) => {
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
  document.querySelectorAll('.modal-backdrop').forEach(m => { m.hidden = true; });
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

/* ---------------- legacy local data ---------------- */
function readLegacy() {
  try { const d = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null'); return Array.isArray(d?.members) && Array.isArray(d?.expenses) ? d : null; } catch { return null; }
}
function downloadLegacyBackup() {
  const d = readLegacy();
  if (!d) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }));
  a.download = 'spliteasy-local-backup.json';
  a.click();
}

/* ---------------- wiring ---------------- */
function init() {
  $('authModeButton').addEventListener('click', () => { authMode = authMode === 'signin' ? 'signup' : 'signin'; updateAuthMode(); });
  $('authForm').addEventListener('submit', handleAuthSubmit);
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
  document.querySelectorAll('[data-ctab]').forEach(b => b.addEventListener('click', () => setChatMode(b.dataset.ctab)));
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

  document.addEventListener('click', e => {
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

  client.auth.onAuthStateChange((_event, session) => {
    if (session?.user) queueMicrotask(() => openWorkspace(session.user));
    else { me = null; groups = []; expenses = []; showAuth(); }
  });
  client.auth.getSession().then(({ data, error }) => {
    if (error) return setAuthError(error.message);
    if (data.session?.user) openWorkspace(data.session.user); else showAuth();
  });
}

updateAuthMode();
init();
