// Usage: node scripts/run-sql.js supabase/migrations/002_invites_and_friends.sql
// Needs `npm install` (pg is a devDependency) and SUPABASE_DB_PASSWORD in .env.
const fs = require('fs');
const path = require('path');
const env = Object.fromEntries(fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8')
  .split(/\r?\n/).filter(l => l && !l.startsWith('#') && l.includes('='))
  .map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
if (!env.SUPABASE_DB_PASSWORD) { console.error('Set SUPABASE_DB_PASSWORD in .env first.'); process.exit(1); }
const { Client } = require('pg');
(async () => {
  const c = new Client({ host: env.SUPABASE_DB_HOST, port: +env.SUPABASE_DB_PORT || 5432, database: env.SUPABASE_DB_NAME,
    user: env.SUPABASE_DB_USER, password: env.SUPABASE_DB_PASSWORD, ssl: { rejectUnauthorized: false } });
  await c.connect();
  await c.query(fs.readFileSync(process.argv[2], 'utf8'));
  console.log('Applied', process.argv[2]);
  await c.end();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
