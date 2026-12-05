// Group chat and the Ask AI tab (answers, add/rename proposal cards).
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
  if (card.mode === 'exact') return Object.entries<number>(card.exact).map(([user_id, v]) => ({ user_id, amount_cents: Math.round(v * 100) }));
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
  document.querySelectorAll<HTMLElement>('[data-ctab]').forEach(b => b.classList.toggle('on', b.dataset.ctab === mode));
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
