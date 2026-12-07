// What to send a friend: their statement (everything between the two of us) or one bill.
/* ---------------- statements + sharing ---------------- */
const longDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });

// Only what is between me and this friend, oldest first, with the running balance (+ they owe me).
function statementLines(fid: string) {
  let balance = 0;
  const between = expenses.filter(e => friendEffect(e, fid) !== 0)
    .sort((a, b) => a.expense_date.localeCompare(b.expense_date) || a.created_at.localeCompare(b.created_at));
  return between.map(e => {
    const change = friendEffect(e, fid);
    balance += change;
    return { e, change, balance };
  });
}
// Names are spelled out (never "You") because someone else reads this.
function balanceSentence(fid: string, balance: number) {
  const mine = nameOf(me.id, true), theirs = nameOf(fid, true);
  return balance > 0 ? `${theirs} owes ${mine} ${money(balance)}` : balance < 0 ? `${mine} owes ${theirs} ${money(balance)}` : 'All settled up';
}
function statementText(fid: string) {
  const lines = statementLines(fid);
  const rows = lines.map(({ e, change }) => {
    const group = groupById(e.group_id)?.name || '';
    if (isSettlement(e)) return `${longDate(e.expense_date)} - Payment: ${nameOf(e.paid_by, true)} paid ${nameOf(e.shares[0].user_id, true)} ${money(e.amount_cents)}`;
    const debtor = change > 0 ? fid : me.id;
    return `${longDate(e.expense_date)} - ${e.description} (${group}): total ${money(e.amount_cents)}, paid by ${nameOf(e.paid_by, true)}, ${nameOf(debtor, true)}'s share ${money(change)}`;
  });
  return [`SplitEasy statement: ${nameOf(me.id, true)} and ${nameOf(fid, true)}`, `As of ${longDate(today())}`, '', ...rows, '',
    `Balance: ${balanceSentence(fid, lines.length ? lines[lines.length - 1].balance : 0)}`].join('\n');
}
// The Excel version: + (green) adds to what the friend owes me, − (red) is what they paid.
function statementSheet(fid: string) {
  const mine = nameOf(me.id, true), theirs = nameOf(fid, true);
  const lines = statementLines(fid);
  const total = lines.length ? lines[lines.length - 1].balance : 0;
  const cell = (v: string | number, s: number): XlsxCell => ({ v, s });
  const colored = (cents: number) => cell(cents / 100, cents > 0 ? XS.plus : cents < 0 ? XS.minus : XS.zero);
  const head = ['Date', 'Group', 'Description', 'Paid by', 'Bill total', 'Amount', 'Balance'];
  const rows: XlsxCell[][] = [
    [cell(`SplitEasy statement: ${mine} and ${theirs}`, XS.title)],
    [cell(`As of ${longDate(today())}`, XS.note)],
    [cell(`+ green: added to what ${theirs} owes ${mine}.   − red: paid by ${theirs}.`, XS.note)],
    [],
    head.map(h => cell(h, XS.head)),
    ...lines.map(({ e, change, balance }) => [
      cell(excelDate(e.expense_date), XS.date), cell(groupById(e.group_id)?.name || '', XS.text),
      cell(isSettlement(e) ? `Payment to ${nameOf(e.shares[0].user_id, true)}` : e.description, XS.text),
      cell(nameOf(e.paid_by, true), XS.text), cell(e.amount_cents / 100, XS.money), colored(change), colored(balance)
    ]),
    [],
    [cell(`Balance: ${balanceSentence(fid, total)}`, XS.bold), null, null, null, null, null, colored(total)]
  ];
  return xlsxBlob('Statement', rows, [14, 16, 30, 26, 13, 13, 13], 5);
}
function billText(e: Expense) {
  const shares = e.shares.map(s => `- ${nameOf(s.user_id, true)}: ${money(s.amount_cents)}`);
  return [`${e.description} (${groupById(e.group_id)?.name || ''})`, longDate(e.expense_date),
    `Total ${money(e.amount_cents)}, paid by ${nameOf(e.paid_by, true)}`, '', isSettlement(e) ? 'Paid to:' : 'Shares:', ...shares].join('\n');
}
// Open the phone's share sheet (Messages, WhatsApp, email…); copy the text where there is none.
async function shareText(title: string, text: string) {
  if (navigator.share) {
    try { return await navigator.share({ title, text }); }
    catch (error) { if (error.name === 'AbortError') return; /* otherwise copy instead */ }
  }
  try {
    await navigator.clipboard.writeText(text);
    showToast('Copied. Paste it into a message or email.');
  } catch { showToast('Could not share from this browser. Use “Download Excel” instead.'); }
}
const shareStatement = () => shareText(`SplitEasy statement for ${nameOf(friendId, true)}`, statementText(friendId));
const downloadStatement = () => saveFile(statementSheet(friendId), `statement-${nameOf(friendId, true)}`, 'xlsx');
function shareBill(id: string) {
  const e = expenses.find(x => x.id === id);
  if (e) shareText(e.description, billText(e));
}
