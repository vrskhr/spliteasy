// Clean up AI text: snap misspelt names to real members, hide internal ids, force dollar signs.
// The AI sometimes copies a misspelling ("Lekhane"). Snap near-miss words to the real member name.
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
function fixNames(text) {
  const names = [...new Set(Object.values(people).map(p => String(p.name || '').trim().split(/\s+/)[0]).filter(n => n.length >= 4))];
  if (!names.length) return text;
  const known = new Set(names.map(n => n.toLowerCase()));
  const dataWords = new Set((buildContext().toLowerCase().match(/[a-z]{4,}/g) || []));
  return text.replace(/[A-Za-z]{4,}/g, word => {
    const w = word.toLowerCase();
    if (known.has(w) || dataWords.has(w)) return word;
    let best = null, bestD = 99;
    for (const n of names) { const dist = editDistance(w, n.toLowerCase()); if (dist < bestD) { bestD = dist; best = n; } }
    return best && bestD <= (w.length >= 7 ? 2 : 1) ? best.charAt(0).toUpperCase() + best.slice(1) : word;
  });
}
// Never show internal ids (UUIDs) the model may echo from its data, e.g. "group ID: 615ace7b-…".
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const hideIds = text => String(text)
  .replace(new RegExp('\\s*[·,;(—-]*\\s*(?:group |member |expense )?id\\s*[:=]?\\s*' + UUID + '\\)?', 'gi'), '')
  .replace(new RegExp(UUID, 'gi'), '');
const symbolize = text => String(text).replace(/₹/g, '$');
