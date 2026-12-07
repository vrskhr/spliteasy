// Search and filter expenses, and export them as a CSV file.
/* ---------------- search + export ---------------- */
let filters = { text: '', group: '', from: '', to: '' };

function filteredExpenses(): Expense[] {
  const words = filters.text.toLowerCase().split(/\s+/).filter(Boolean);
  return expenses.filter(e => {
    if (filters.group && e.group_id !== filters.group) return false;
    if (filters.from && e.expense_date < filters.from) return false;
    if (filters.to && e.expense_date > filters.to) return false;
    const haystack = [e.description, groupById(e.group_id)?.name || '', (e.amount_cents / 100).toFixed(2),
      nameOf(e.paid_by, true), ...e.shares.map(s => nameOf(s.user_id, true))].join(' ').toLowerCase();
    return words.every(w => haystack.includes(w));
  });
}
function activityResults() {
  const list = filteredExpenses();
  const total = list.filter(e => !isSettlement(e)).reduce((t, e) => t + e.amount_cents, 0);
  return `<div class="filter-summary"><span>${list.length} of ${expenses.length} · ${money(total)} spent</span>
      <button class="button soft small" data-act="export-csv" ${list.length ? '' : 'disabled'}>Export CSV</button></div>
    <div class="list">${list.length ? list.map(e => expenseRow(e, true)).join('') : '<div class="empty">No expenses match.</div>'}</div>`;
}
function renderActivity() {
  if (!expenses.length) return '<div class="list"><div class="empty">No expenses yet.<br><button class="button primary" data-act="add-expense">Add the first expense</button></div></div>';
  if (filters.group && !groupById(filters.group)) filters.group = '';
  return `<div class="filters">
      <input id="fText" type="search" aria-label="Search expenses" placeholder="Search expenses" value="${esc(filters.text)}">
      <select id="fGroup" aria-label="Group"><option value="">All groups</option>${groups.map(g => `<option value="${g.id}" ${filters.group === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>
      <label>From<input id="fFrom" type="date" value="${esc(filters.from)}"></label>
      <label>To<input id="fTo" type="date" value="${esc(filters.to)}"></label>
      <button class="button ghost small" type="button" data-act="clear-filters">Clear</button>
    </div>
    <div id="activityResults">${activityResults()}</div>`;
}
// Typing only redraws the results, so the search box keeps its focus.
function filtersChanged(event) {
  const key = { fText: 'text', fGroup: 'group', fFrom: 'from', fTo: 'to' }[event.target.id as string];
  if (!key) return;
  filters[key] = event.target.value;
  $('activityResults').innerHTML = activityResults();
}
function clearFilters() {
  filters = { text: '', group: '', from: '', to: '' };
  render();
}

// Text cells starting with = + - @ would run as formulas in a spreadsheet, so they get a leading apostrophe.
function csvCell(value: string | number) {
  let text = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
function expensesCsv(list: Expense[]) {
  const dollars = cents => Number((cents / 100).toFixed(2));
  const rows: (string | number)[][] = [['Date', 'Group', 'Description', 'Type', 'Amount (USD)', 'Paid by', 'Your share (USD)', 'Your balance change (USD)', 'Split']];
  for (const e of list) {
    rows.push([e.expense_date, groupById(e.group_id)?.name || '', e.description, isSettlement(e) ? 'Settlement' : 'Expense',
      dollars(e.amount_cents), nameOf(e.paid_by, true), dollars(e.shares.find(s => s.user_id === me.id)?.amount_cents || 0), dollars(myEffect(e) || 0),
      e.shares.map(s => `${nameOf(s.user_id, true)}: ${(s.amount_cents / 100).toFixed(2)}`).join('; ')]);
  }
  return rows.map(r => r.map(csvCell).join(',')).join('\r\n');
}
function downloadCsv(list: Expense[], label = 'expenses') {
  if (!list.length) return showToast('There are no expenses to export.');
  // The byte-order mark makes Excel read names with accents correctly.
  saveFile(new Blob(['\ufeff' + expensesCsv(list)], { type: 'text/csv;charset=utf-8' }), label, 'csv');
}
function saveFile(file: Blob, label: string, extension: string) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = `spliteasy-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'expenses'}-${today()}.${extension}`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
