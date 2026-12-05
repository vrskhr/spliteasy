// Old local-only data (v1) backup helpers.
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
