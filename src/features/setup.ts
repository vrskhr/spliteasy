// One-time database update popup (shows the SQL migration to run).
/* ---------------- one-time database update ---------------- */
const needsSetup = error => /add_placeholder_member|claim_placeholder|schema cache|gen_random_bytes/i.test(error?.message || '');
let setupFile = '002_invites_and_friends.sql';
function openSetup(file = '002_invites_and_friends.sql') { setupFile = file; openModal('setupModal'); }
async function copySetupSql() {
  try {
    const sql = await (await fetch(`sql/${setupFile}`, { cache: 'no-store' })).text();
    if (!navigator.clipboard) throw new Error('no clipboard');
    await navigator.clipboard.writeText(sql);
    showToast('SQL copied. Now open the SQL editor and paste it.');
  } catch {
    window.open(`sql/${setupFile}`, '_blank');
    showToast('Select all in the page that opened (Ctrl+A), copy it, and paste it in the SQL editor.');
  }
}
