// Load groups, people and expenses from Supabase; realtime subscription.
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
  // People who left a group still appear in its old expenses: fetch their names too.
  const gone = [...new Set(expenses.flatMap(e => [e.paid_by, ...e.shares.map(s => s.user_id)]))].filter(id => !people[id]);
  if (gone.length) {
    const { data } = await client.from('profiles').select('id, display_name, email').in('id', gone);
    for (const p of data || []) people[p.id] = { name: p.display_name || p.email || 'Member', email: p.email || '', placeholder: false };
  }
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
