// Test-account helpers. They talk to the real Supabase database using the (git-ignored) .env.
//   node tests/e2e/support/db.js create   -> creates the confirmed test user se.v2@mailinator.com
//   node tests/e2e/support/db.js clean    -> deletes ALL test users (se.v2@ and se.e2e.*@mailinator.com) and their data
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const TEST_USER = { email: 'se.v2@mailinator.com', name: 'V2 Tester', password: 'TestPass#2026' };

function loadEnv() {
  const file = path.join(__dirname, '..', '..', '..', '.env');
  return Object.fromEntries(fs.readFileSync(file, 'utf8').split(/\r?\n/)
    .filter(l => l.includes('=') && !l.trim().startsWith('#'))
    .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')]; }));
}

async function connect() {
  const env = loadEnv();
  const c = new Client({ host: env.SUPABASE_DB_HOST, port: Number(env.SUPABASE_DB_PORT) || 5432, database: env.SUPABASE_DB_NAME,
    user: env.SUPABASE_DB_USER, password: env.SUPABASE_DB_PASSWORD, ssl: { rejectUnauthorized: false } });
  await c.connect();
  return c;
}

async function createTestUser() {
  const c = await connect();
  try {
    await c.query('delete from auth.users where email = $1', [TEST_USER.email]);
    const r = await c.query(`insert into auth.users (instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change_token_new,email_change)
      values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(),'authenticated','authenticated',$1,crypt($3,gen_salt('bf')),now(),'{"provider":"email","providers":["email"]}'::jsonb,jsonb_build_object('display_name',$2::text),now(),now(),'','','','') returning id`,
      [TEST_USER.email, TEST_USER.name, TEST_USER.password]);
    const id = r.rows[0].id;
    await c.query(`insert into auth.identities (id,user_id,provider_id,identity_data,provider,last_sign_in_at,created_at,updated_at)
      values (gen_random_uuid(),$1::uuid,$1::text,jsonb_build_object('sub',$1::text,'email',$2::text,'email_verified',true),'email',now(),now(),now())`, [id, TEST_USER.email]);
    return id;
  } finally { await c.end(); }
}

async function cleanTestData() {
  const c = await connect();
  try {
    const ids = (await c.query("select id from auth.users where email = $1 or email like 'se.e2e.%@mailinator.com'", [TEST_USER.email])).rows.map(r => r.id);
    await c.query('begin');
    const g = await c.query('delete from public.groups where created_by = any($1::uuid[])', [ids]);
    const p = await c.query(`delete from public.profiles p where p.is_placeholder and p.created_by = any($1::uuid[])
      and not exists (select 1 from public.group_members m where m.user_id = p.id)
      and not exists (select 1 from public.expenses e where e.paid_by = p.id)
      and not exists (select 1 from public.expense_shares s where s.user_id = p.id)`, [ids]);
    const u = await c.query('delete from auth.users where id = any($1::uuid[])', [ids]);
    const q = await c.query('delete from public.profiles where id = any($1::uuid[])', [ids]);
    await c.query('commit');
    return { groups: g.rowCount, friends: p.rowCount, users: u.rowCount, profiles: q.rowCount };
  } catch (e) { await c.query('rollback'); throw e; } finally { await c.end(); }
}

module.exports = { TEST_USER, createTestUser, cleanTestData };

if (require.main === module) {
  const cmd = process.argv[2];
  (cmd === 'create' ? createTestUser() : cmd === 'clean' ? cleanTestData() : Promise.reject(new Error('Usage: db.js create|clean')))
    .then(r => console.log(cmd, 'ok', r || '')).catch(e => { console.error('ERR', e.message); process.exit(1); });
}
