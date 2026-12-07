// SplitEasy: turns a sentence like "Dinner 1200 paid by Ravi, split with Anurag" into expense fields.
// Deployed to Supabase as the `ai-expense` Edge Function (verify_jwt = true, so only signed-in users can call it).
// The Groq key lives only in the GROQ_API_KEY Edge Function secret, never in the website.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// Only real signed-in users may call this (the publishable key alone is not enough).
async function signedIn(req: Request): Promise<boolean> {
  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return false;
  const apikey = Deno.env.get('SUPABASE_ANON_KEY') ?? req.headers.get('apikey') ?? '';
  const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/user`, { headers: { Authorization: auth, apikey } });
  return r.ok;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!(await signedIn(req))) return json({ error: 'Please sign in again.' }, 401);

  const key = Deno.env.get('GROQ_API_KEY');
  if (!key) return json({ error: 'GROQ_API_KEY secret is not set on the server.' }, 500);

  let payload: any;
  try { payload = await req.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
  const text = String(payload?.text ?? '').trim().slice(0, 300);
  const groups = Array.isArray(payload?.groups) ? payload.groups.slice(0, 20) : [];
  const today = String(payload?.today ?? new Date().toISOString().slice(0, 10)).slice(0, 10);
  const meId = String(payload?.me ?? '');
  if (!text) return json({ error: 'Describe the expense first.' }, 400);
  if (!groups.length) return json({ error: 'Create a group first.' }, 400);

  const roster = groups.map((g: any) => ({
    id: String(g.id), name: String(g.name).slice(0, 80),
    members: (g.members ?? []).slice(0, 50).map((m: any) => ({ id: String(m.id), name: String(m.name).slice(0, 80) })),
  }));

  const system = `You turn a short sentence into a shared-expense record. Reply with ONLY a JSON object, no prose.
Schema: {"description": string (2-5 words, title case), "amount": number in rupees (no symbols), "group_id": string|null, "paid_by": string|null (member id), "mode": "equal"|"exact", "split_with": string[] (member ids; empty = everyone in the group), "exact": {"<member id>": number} (only when mode is exact, amounts in rupees summing to amount), "date": "YYYY-MM-DD"}
Rules: Use ONLY ids from the groups below. "I"/"me"/"my" means the member with id ${meId}. If no payer is named, paid_by is ${meId}. Match names case-insensitively and by first name. If the text does not name a group, pick the group containing every person mentioned, otherwise the first group. Default mode is equal. Today is ${today}; "yesterday" is the day before. If no amount is given use 0.
Groups: ${JSON.stringify(roster)}`;

  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      messages: [{ role: 'system', content: system }, { role: 'user', content: text }],
      temperature: 0.2,
      max_completion_tokens: 1024,
      reasoning_effort: 'low',
      response_format: { type: 'json_object' },
      stream: false,
    }),
  });
  if (!r.ok) return json({ error: `AI request failed (${r.status}).` }, 502);

  let out: any;
  try {
    const data = await r.json();
    out = JSON.parse(data.choices?.[0]?.message?.content ?? '{}');
  } catch { return json({ error: 'The AI returned something unreadable. Try rephrasing.' }, 502); }

  // Never trust the model: keep only ids that really exist.
  const group = roster.find((g: any) => g.id === out.group_id) ?? roster[0];
  const ids = new Set(group.members.map((m: any) => m.id));
  const amount = Math.max(0, Math.round((Number(out.amount) || 0) * 100) / 100);
  const paid_by = ids.has(out.paid_by) ? out.paid_by : (ids.has(meId) ? meId : group.members[0]?.id ?? null);
  const split_with = (Array.isArray(out.split_with) ? out.split_with : []).filter((id: string) => ids.has(id));
  const exact: Record<string, number> = {};
  if (out.mode === 'exact' && out.exact && typeof out.exact === 'object') {
    for (const [id, v] of Object.entries(out.exact)) if (ids.has(id) && Number(v) > 0) exact[id] = Math.round(Number(v) * 100) / 100;
  }
  const mode = out.mode === 'exact' && Object.keys(exact).length ? 'exact' : 'equal';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(out.date)) ? String(out.date) : today;
  return json({
    description: String(out.description ?? '').trim().slice(0, 120),
    amount, group_id: group.id, paid_by, mode, split_with, exact, date,
  });
});
