// Small helpers: escaping, money/date formatting, avatars, name and group lookups.
/* ---------------- small helpers ---------------- */
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = cents => currency.format(Math.abs(cents) / 100);
// "+$50.00" / "−$25.00": the sign shows which way a balance moved.
const signedMoney = cents => `${cents > 0 ? '+' : cents < 0 ? '−' : ''}${money(cents)}`;
const today = () => new Date().toISOString().slice(0, 10);
const shortDate = d => new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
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
