// SplitEasy bill scanner: reads a photo of a bill and returns its line items, tax, tip and total.
// It saves nothing: the app shows the items and the user ticks who shared each one.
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

const money = (v: unknown) => {
  const n = typeof v === 'string' ? Number(v.replace(/[^0-9.\-]/g, '')) : Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!(await signedIn(req))) return json({ error: 'Please sign in again.' }, 401);

  const key = Deno.env.get('GROQ_API_KEY');
  if (!key) return json({ error: 'GROQ_API_KEY secret is not set on the server.' }, 500);

  let p: any;
  try { p = await req.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
  const image = String(p?.image ?? '');
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) return json({ error: 'Send the bill as a JPEG, PNG or WebP image.' }, 400);
  if (image.length > 3_500_000) return json({ error: 'That photo is too large. Try a smaller one.' }, 413);

  const prompt = `You read photos of shop, restaurant and grocery bills. Extract every purchased line item.
Reply with ONLY a JSON object, nothing else, in exactly this shape:
{"merchant":"<shop name or empty>","date":"YYYY-MM-DD or empty","items":[{"name":"<item name as printed, tidy case>","price":<line total in dollars as a number>}],"tax":<total tax as a number, 0 if none>,"tip":<tip/service charge as a number, 0 if none>,"total":<grand total printed on the bill, 0 if unreadable>}
Rules: one entry per line item. If a line has a quantity (e.g. "Naan x3 7.50" or "2 x Lassi 9.00"), keep the quantity in the name and use the LINE TOTAL as the price, not the unit price. Do NOT include subtotal, tax, tip, total, change, cash or card lines as items. Discounts: subtract them from the item they apply to, or list them as an item with a negative price. Use plain numbers (no currency symbols, no thousands separators). If the image is not a bill, return {"merchant":"","date":"","items":[],"tax":0,"tip":0,"total":0}.`;

  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'qwen/qwen3.8-27b',
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: image } }] }],
      temperature: 0,
      max_completion_tokens: 2000,
      stream: false,
    }),
  });
  if (!r.ok) return json({ error: `The bill reader failed (${r.status}). Please try again.` }, 502);

  let out: any;
  try {
    const data = await r.json();
    let text = String(data.choices?.[0]?.message?.content ?? '');
    text = text.replace(/<think>[\s\S]*?<\/think>/g, '');
    const start = text.indexOf('{'), end = text.lastIndexOf('}');
    out = JSON.parse(text.slice(start, end + 1));
  } catch { return json({ error: 'I could not read that bill. Try a clearer, straight-on photo.' }, 422); }

  // Never trust the model: clean every field.
  const items = (Array.isArray(out?.items) ? out.items : []).slice(0, 80)
    .map((i: any) => ({ name: String(i?.name ?? '').trim().slice(0, 80), price: money(i?.price) }))
    .filter((i: any) => i.name && i.price !== 0);
  return json({
    merchant: String(out?.merchant ?? '').trim().slice(0, 80),
    date: /^\d{4}-\d{2}-\d{2}$/.test(String(out?.date)) ? String(out.date) : '',
    items,
    tax: Math.max(0, money(out?.tax)),
    tip: Math.max(0, money(out?.tip)),
    total: Math.max(0, money(out?.total)),
  });
});
