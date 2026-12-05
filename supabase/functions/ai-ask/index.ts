// SplitEasy AI assistant. Two jobs, decided by the model from what the user types:
//   1) answer questions about the signed-in user's groups, balances and expenses
//   2) turn "add dinner 1200 paid by me split with Anurag" into a PROPOSED expense (the app asks for confirmation; this function saves nothing)
// The Groq key stays in the GROQ_API_KEY Edge Function secret.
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

// Clean model text: real line breaks, no stray JSON ending, balanced bold markers.
function tidy(s: string): string {
  let t = s.replace(/\\n/g, '\n').replace(/\\"/g, '"').trim();
  t = t.replace(/["\s}]+$/, '').trim();
  t = t.split('\n').map((line) => ((line.match(/\*\*/g) ?? []).length % 2 ? line + '**' : line)).join('\n');
  return t;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!(await signedIn(req))) return json({ error: 'Please sign in again.' }, 401);

  const key = Deno.env.get('GROQ_API_KEY');
  if (!key) return json({ error: 'GROQ_API_KEY secret is not set on the server.' }, 500);

  let p: any;
  try { p = await req.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
  const question = String(p?.question ?? '').trim().slice(0, 500);
  const context = String(p?.context ?? '').slice(0, 14000);
  const meId = String(p?.me ?? '');
  const today = String(p?.today ?? new Date().toISOString().slice(0, 10)).slice(0, 10);
  const roster = (Array.isArray(p?.groups) ? p.groups : []).slice(0, 20).map((g: any) => ({
    id: String(g.id), name: String(g.name).slice(0, 80),
    members: (g.members ?? []).slice(0, 50).map((m: any) => ({ id: String(m.id), name: String(m.name).slice(0, 80) })),
  }));
  const history = (Array.isArray(p?.history) ? p.history : []).slice(-6)
    .filter((m: any) => m && (m.role === 'user' || m.role === 'assistant'))
    .map((m: any) => ({ role: m.role, content: String(m.content ?? '').slice(0, 600) }));
  if (!question) return json({ error: 'Ask a question first.' }, 400);

  const system = `You are the SplitEasy assistant inside a bill-splitting app. Money is in US dollars ($). "You" in the data is the user (member id ${meId}). Today is ${today}.
NAMES (strict): NEVER change, correct, translate, shorten or respell any person's name. Copy every name character-for-character from DATA/GROUPS, exactly as stored. If the user typed a name differently (misspelled or abbreviated), silently match it to the closest person in DATA but still write the stored spelling, never the user's. If two people are equally close, ask which one they mean.
Reply with ONLY a JSON object, no prose, in exactly one of these three forms:

1) The user asks a question or chats:
{"type":"answer","text":"<answer in clean Markdown, see FORMAT>"}
FORMAT for answers (very important, the app renders Markdown): (a) first line: ONE short bold summary sentence, e.g. "**You paid 3 bills that include Anurag.**" (b) then a blank line and a bulleted list, ONE item per line, each like "- **Dinner** — $1,200.00 · 4 Dec · Goa trip" and, only if useful, " · split: You $300.00, Anurag $300.00". (c) end with a blank line and "**Total: $X**" when summing money. Use a Markdown table only if the user asks for a table. Write amounts as $1,200.00 and dates like 4 Dec. No long paragraphs, no raw data dumps. Write line breaks inside the JSON string as the two characters \\n. Use ONLY the DATA below and do the arithmetic carefully; if the data lacks the answer, say so briefly.

2) The user asks to ADD / record / log an expense (e.g. "add dinner 1200 paid by me split with Anurag"):
{"type":"expense","expense":{"description":"2-5 words, title case","amount":<dollar amount number>,"group_id":"<id>","paid_by":"<member id>","mode":"equal"|"exact","split_with":["<member ids>"],"exact":{"<member id>":<dollars>},"date":"YYYY-MM-DD"}}
Expense rules: use ONLY ids from GROUPS. "I"/"me"/"my" = ${meId}. If no payer is named, paid_by is ${meId}. Match names case-insensitively, by first name, tolerating spelling mistakes (closest member wins). If no group is named pick the group containing every person mentioned, else the first group. Default mode is "equal" and an empty split_with means everyone in the group. For "exact", amounts must sum to amount. "yesterday" = the day before today. If the amount is missing or unclear, DO NOT return an expense: return an "answer" asking for the amount.
3) The user asks to RENAME / change the description or date of an EXISTING expense (e.g. "change misc to milk"):
{"type":"edit","edit":{"expense_id":"<id from the 'id ...' at the start of an EXPENSES line in DATA>","description":"<new description, 1-5 words>","date":"YYYY-MM-DD or empty"}}
Pick the expense whose current description best matches (newest if several match). Only description and date can be changed this way. If the user wants a different amount, payer or split, or wants to delete, return an "answer" telling them to delete it from the expense screen and add it again. Never claim a change was made: the app asks the user to confirm first.

GROUPS (with ids): ${JSON.stringify(roster)}

DATA:
${context}`;

  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      messages: [{ role: 'system', content: system }, ...history, { role: 'user', content: question }],
      temperature: 0.2,
      max_completion_tokens: 1200,
      reasoning_effort: 'low',
      response_format: { type: 'json_object' },
      stream: false,
    }),
  });
  if (!r.ok) return json({ error: `AI request failed (${r.status}).` }, 502);

  let out: any;
  let raw = '';
  try {
    const data = await r.json();
    raw = String(data.choices?.[0]?.message?.content ?? '{}');
    out = JSON.parse(raw);
  } catch {
    // The model sometimes returns slightly broken JSON: salvage the text field instead of failing.
    const m = raw.match(/"(?:text|answer)"\s*:\s*"([\s\S]*)$/);
    if (!m) return json({ kind: 'answer', answer: 'Sorry, I could not understand that. Try rephrasing.' });
    out = { type: 'answer', text: m[1] };
  }

  if (out?.type === 'edit' && out.edit) {
    const id = String(out.edit.expense_id ?? '');
    const description = String(out.edit.description ?? '').trim().slice(0, 120);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(out.edit.date)) ? String(out.edit.date) : '';
    // Only ids that really appear in the user's own data are allowed.
    if (!/^[0-9a-f-]{36}$/i.test(id) || !context.includes(`id ${id}`) || !description) {
      return json({ kind: 'answer', answer: 'I could not find that expense. Tell me its current name, e.g. "change Misc to Milk".' });
    }
    return json({ kind: 'edit', edit: { expense_id: id, description, date } });
  }

  if (out?.type !== 'expense' || !out.expense) {
    return json({ kind: 'answer', answer: tidy(String(out?.text ?? out?.answer ?? '')) || 'Sorry, I could not come up with an answer.' });
  }

  // Never trust the model: keep only ids and numbers that are valid, and make the split add up exactly.
  const e = out.expense;
  const group = roster.find((g: any) => g.id === e.group_id) ?? roster[0];
  if (!group) return json({ kind: 'answer', answer: 'Create a group first, then I can add expenses.' });
  const ids = new Set(group.members.map((m: any) => m.id));
  const amount = Math.round((Number(e.amount) || 0) * 100) / 100;
  if (amount <= 0) return json({ kind: 'answer', answer: 'How much was it? Tell me the amount and I will add it.' });
  const paid_by = ids.has(e.paid_by) ? e.paid_by : (ids.has(meId) ? meId : group.members[0]?.id);
  let split_with = (Array.isArray(e.split_with) ? e.split_with : []).filter((id: string) => ids.has(id));
  if (!split_with.length) split_with = group.members.map((m: any) => m.id);
  let mode = e.mode === 'exact' ? 'exact' : 'equal';
  const exact: Record<string, number> = {};
  if (mode === 'exact' && e.exact && typeof e.exact === 'object') {
    for (const [id, v] of Object.entries(e.exact)) if (ids.has(id) && Number(v) > 0) exact[id] = Math.round(Number(v) * 100) / 100;
    const sum = Math.round(Object.values(exact).reduce((t, v) => t + v * 100, 0));
    if (!Object.keys(exact).length || sum !== Math.round(amount * 100)) mode = 'equal';
  } else mode = 'equal';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(e.date)) ? String(e.date) : today;
  return json({
    kind: 'expense',
    expense: {
      description: String(e.description ?? '').trim().slice(0, 120) || 'Expense',
      amount, group_id: group.id, paid_by, mode, split_with, exact: mode === 'exact' ? exact : {}, date,
    },
  });
});
