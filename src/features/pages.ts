// Navigation and every page: overview, friends, friend detail, groups, group detail, activity, expense detail.
/* ---------------- navigation + rendering ---------------- */
function go(next, gid = null) {
  page = next; groupId = gid;
  if (next === 'friend') { friendId = gid; groupId = null; }
  const navKey = next === 'group' ? 'groups' : next === 'friend' ? 'friends' : next;
  document.querySelectorAll<HTMLElement>('[data-nav]').forEach(b => b.classList.toggle('active', b.dataset.nav === navKey));
  render();
  window.scrollTo(0, 0);
}
function render() {
  if (!me) return;
  const title = { overview: 'Your money, in good company.', friends: 'Friends', groups: 'Your groups', activity: 'All expenses' }[page] || (page === 'friend' ? nameOf(friendId) : groupById(groupId)?.name) || 'Group';
  $('pageTitle').textContent = title;
  const view = { overview: renderOverview, friends: renderFriends, groups: renderGroups, activity: renderActivity, group: renderGroup, friend: renderFriend }[page];
  // A live update can redraw the page while someone is typing in the search box: keep their place.
  const typing = document.activeElement?.id === 'fText';
  $('page').innerHTML = view();
  if (typing) $('fText')?.focus();
}

function signed(value) {
  if (value > 0) return { cls: 'pos', label: 'owes you', text: signedMoney(value) };
  if (value < 0) return { cls: 'neg', label: 'you owe', text: signedMoney(value) };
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
  const people5 = open.map(([id, v]) => `<div class="person">${avatar(id, 'sm')}<span class="grow">${v > 0 ? `${esc(nameOf(id))} owes you` : `You owe ${esc(nameOf(id))}`}</span><strong class="${v < 0 ? 'neg' : 'pos'}">${signedMoney(v)}</strong></div>`).join('')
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
      <div class="amt ${v < 0 ? 'neg' : ''}"><small>${label}</small>${signedMoney(v)}</div></button>`;
  }).join('');
  return `<button class="back" data-nav="friends">← Friends</button>
    <div class="total-bar">${avatar(fid, 'lg')}<div><div class="total-label">${esc(nameOf(fid))}${people[fid]?.placeholder ? ' · not on app yet' : ''}</div><div class="total-value">${headline}</div></div></div>
    ${list.length ? '<div class="btn-group statement-actions"><button class="button soft small" data-act="share-statement">Send statement</button><button class="button soft small" data-act="download-statement">Download Excel</button></div>' : ''}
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
    : effect >= 0 ? `<div class="amt"><small>${settle ? 'you paid' : 'you lent'}</small>${signedMoney(effect)}</div>`
    : `<div class="amt neg"><small>${settle ? 'you received' : 'you borrowed'}</small>${signedMoney(effect)}</div>`;
  const g = showGroup ? ` · ${esc(groupById(e.group_id)?.name || '')}` : '';
  return `<button class="row" data-act="open-expense" data-id="${e.id}">${icon}
    <div class="grow">${esc(settle ? `${nameOf(e.paid_by)} paid ${nameOf(e.shares[0].user_id)}` : e.description)}${e.receipt_path ? '<span class="pill">photo</span>' : ''}
    <small>${shortDate(e.expense_date)} · ${esc(nameOf(e.paid_by))} paid ${money(e.amount_cents)}${g}</small></div>${amt}</button>`;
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
      <div class="btn-group"><button class="button soft small" data-act="add-friend">+ Add a friend</button> <button class="button soft small" data-act="invite">Invite link</button> <button class="button soft small" data-act="group-settings">Settings</button> <button class="button primary small" data-act="add-expense">+ Add expense</button></div></div>
    ${inviteBox}
    <div class="detail-grid">
      <div><div class="section-head"><h3>Expenses</h3>${list.length ? '<button data-act="export-group">Export CSV</button>' : ''}</div><div class="list">${list.length ? list.map(e => expenseRow(e, false)).join('') : '<div class="empty">No expenses yet.</div>'}</div></div>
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
    <div class="bill-meta">${new Date(`${e.expense_date}T00:00:00`).toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' })}</div>
    ${e.receipt_path ? '<img id="billPhoto" class="bill-photo" alt="Bill photo" hidden><div id="billPhotoNote" class="no-photo">Loading photo…</div>' : '<div class="no-photo">📷 No bill photo</div>'}
    <div class="tree-row">${avatar(e.paid_by)}<div class="grow"><b>${esc(nameOf(e.paid_by))}</b> paid ${money(e.amount_cents)}</div></div>
    <div class="tree">${rows}</div>
    <button class="button soft full" data-act="share-bill" data-id="${e.id}">Share this bill</button>
    ${isSettlement(e) ? '' : `<button class="button soft full" data-act="edit-expense" data-id="${e.id}">Edit expense</button>`}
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
  if (!e) return;
  if (!peopleStillThere(e)) return showToast('Someone on this expense has left the group, so it is locked.');
  if (!confirm('Delete this expense for everyone in the group?')) return;
  const { data, error } = await client.from('expenses').delete().eq('id', id).select('id');
  if (error) return showToast(error.message);
  if (!data?.length) return showToast('Only the person who added it, or a group admin, can delete this.');
  if (e.receipt_path) await client.storage.from(RECEIPT_BUCKET).remove([e.receipt_path]);
  closeModals();
  await loadData(); render();
  showToast('Expense deleted.');
}
