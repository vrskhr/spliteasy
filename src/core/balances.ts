// Money maths: equal shares, per-group net, pairwise balances, suggested settlements.
/* ---------------- money maths ---------------- */
function equalShares(totalCents, userIds) {
  const base = Math.floor(totalCents / userIds.length);
  const extra = totalCents - base * userIds.length;
  return userIds.map((user_id, i) => ({ user_id, amount_cents: base + (i < extra ? 1 : 0) }));
}
// Net per member of one group: + is owed money, - owes money.
function groupNet(gid: string): Record<string, number> {
  const net: Record<string, number> = Object.fromEntries((groupById(gid)?.members || []).map(m => [m.id, 0]));
  for (const e of expenses) {
    if (e.group_id !== gid) continue;
    if (net[e.paid_by] !== undefined) net[e.paid_by] += e.amount_cents;
    for (const s of e.shares) if (net[s.user_id] !== undefined) net[s.user_id] -= s.amount_cents;
  }
  return net;
}
// Net between me and each other person (optionally within one group): + they owe me.
function pairwise(gid: string | null = null): Record<string, number> {
  const out: Record<string, number> = {};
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
function suggestSettlements(net: Record<string, number>) {
  const cr: { id: string; v: number }[] = [], db: { id: string; v: number }[] = [];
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
