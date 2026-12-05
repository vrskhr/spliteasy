-- SplitEasy schema (matches app.js). Run once in Supabase > SQL Editor.

create extension if not exists pgcrypto;

-- ---------- tables ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  email text,
  created_at timestamptz not null default now()
);

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('admin','member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table if not exists public.group_invites (
  code text primary key,
  group_id uuid not null references public.groups(id) on delete cascade,
  created_by uuid not null references auth.users(id),
  expires_at timestamptz not null default now() + interval '30 days',
  max_uses int not null default 25,
  uses int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  description text not null check (char_length(trim(description)) between 1 and 200),
  amount_cents bigint not null check (amount_cents > 0),
  paid_by uuid not null references public.profiles(id),
  expense_date date not null default current_date,
  receipt_path text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.expense_shares (
  expense_id uuid not null references public.expenses(id) on delete cascade,
  user_id uuid not null references public.profiles(id),
  amount_cents bigint not null check (amount_cents > 0),
  primary key (expense_id, user_id)
);

create index if not exists group_members_user_idx on public.group_members(user_id);
create index if not exists expenses_group_idx on public.expenses(group_id, expense_date desc);

-- ---------- profile auto-creation ----------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, email)
  values (new.id,
          coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), split_part(new.email, '@', 1)),
          new.email)
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- backfill users created before this ran
insert into public.profiles (id, display_name, email)
select id, coalesce(nullif(trim(raw_user_meta_data->>'display_name'), ''), split_part(email,'@',1)), email
from auth.users on conflict (id) do nothing;

-- ---------- helpers (security definer avoids RLS recursion) ----------
create or replace function public.is_group_member(gid uuid) returns boolean
language sql security definer set search_path = public stable as $$
  select exists (select 1 from public.group_members where group_id = gid and user_id = auth.uid());
$$;

create or replace function public.shares_group_with(uid uuid) returns boolean
language sql security definer set search_path = public stable as $$
  select exists (
    select 1 from public.group_members a join public.group_members b on a.group_id = b.group_id
    where a.user_id = auth.uid() and b.user_id = uid);
$$;

-- lock down helpers: trigger fn is never called via the API; RLS helpers only for signed-in users
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.is_group_member(uuid), public.shares_group_with(uuid) from public, anon;
grant execute on function public.is_group_member(uuid), public.shares_group_with(uuid) to authenticated;

-- ---------- row level security ----------
alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_invites enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_shares enable row level security;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select
  using (id = auth.uid() or public.shares_group_with(id));
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists groups_select on public.groups;
create policy groups_select on public.groups for select using (public.is_group_member(id));

drop policy if exists members_select on public.group_members;
create policy members_select on public.group_members for select using (public.is_group_member(group_id));

-- invites are only touched through the RPCs below (no direct policies)

drop policy if exists expenses_select on public.expenses;
create policy expenses_select on public.expenses for select using (public.is_group_member(group_id));
drop policy if exists expenses_delete on public.expenses;
create policy expenses_delete on public.expenses for delete
  using (public.is_group_member(group_id) and (created_by = auth.uid()
         or exists (select 1 from public.group_members m where m.group_id = expenses.group_id and m.user_id = auth.uid() and m.role = 'admin')));

drop policy if exists shares_select on public.expense_shares;
create policy shares_select on public.expense_shares for select
  using (exists (select 1 from public.expenses e where e.id = expense_id and public.is_group_member(e.group_id)));

grant select on public.profiles, public.groups, public.group_members, public.expenses, public.expense_shares to authenticated;

-- ---------- RPCs ----------
create or replace function public.create_group(p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare gid uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  insert into public.groups (name, created_by) values (trim(p_name), auth.uid()) returning id into gid;
  insert into public.group_members (group_id, user_id, role) values (gid, auth.uid(), 'admin');
  return gid;
end $$;

create or replace function public.create_group_invite(p_group_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not public.is_group_member(p_group_id) then raise exception 'You are not in this group.'; end if;
  c := replace(replace(encode(gen_random_bytes(12), 'base64'), '+', 'x'), '/', 'y');
  insert into public.group_invites (code, group_id, created_by) values (c, p_group_id, auth.uid());
  return c;
end $$;

create or replace function public.accept_group_invite(p_invite_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare inv public.group_invites%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into inv from public.group_invites where code = p_invite_code for update;
  if not found or inv.expires_at < now() or inv.uses >= inv.max_uses then
    raise exception 'This invite link is invalid or has expired.';
  end if;
  if not exists (select 1 from public.group_members where group_id = inv.group_id and user_id = auth.uid()) then
    insert into public.group_members (group_id, user_id) values (inv.group_id, auth.uid());
    update public.group_invites set uses = uses + 1 where code = inv.code;
  end if;
  return inv.group_id;
end $$;

create or replace function public.create_expense(
  p_group_id uuid, p_description text, p_amount_cents bigint, p_paid_by uuid,
  p_expense_date date, p_receipt_path text, p_shares jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare eid uuid; s jsonb; total bigint := 0;
begin
  if not public.is_group_member(p_group_id) then raise exception 'You are not in this group.'; end if;
  if not exists (select 1 from public.group_members where group_id = p_group_id and user_id = p_paid_by) then
    raise exception 'The payer must be in the group.'; end if;
  if p_receipt_path is not null and split_part(p_receipt_path, '/', 1) <> p_group_id::text then
    raise exception 'Invalid receipt path.'; end if;
  if jsonb_typeof(p_shares) <> 'array' or jsonb_array_length(p_shares) = 0 then
    raise exception 'Choose at least one person to split with.'; end if;

  for s in select * from jsonb_array_elements(p_shares) loop
    if not exists (select 1 from public.group_members where group_id = p_group_id and user_id = (s->>'user_id')::uuid) then
      raise exception 'Everyone in the split must be in the group.'; end if;
    total := total + (s->>'amount_cents')::bigint;
  end loop;
  if total <> p_amount_cents then raise exception 'Split amounts must add up to the total.'; end if;

  insert into public.expenses (group_id, description, amount_cents, paid_by, expense_date, receipt_path, created_by)
  values (p_group_id, trim(p_description), p_amount_cents, p_paid_by, p_expense_date, p_receipt_path, auth.uid())
  returning id into eid;

  insert into public.expense_shares (expense_id, user_id, amount_cents)
  select eid, (x->>'user_id')::uuid, (x->>'amount_cents')::bigint from jsonb_array_elements(p_shares) x;
  return eid;
end $$;

revoke all on function public.create_group(text), public.create_group_invite(uuid),
  public.accept_group_invite(text), public.create_expense(uuid,text,bigint,uuid,date,text,jsonb) from public, anon;
grant execute on function public.create_group(text), public.create_group_invite(uuid),
  public.accept_group_invite(text), public.create_expense(uuid,text,bigint,uuid,date,text,jsonb) to authenticated;

-- ---------- private bill-photo storage ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('group-receipts', 'group-receipts', false, 6291456, array['image/jpeg','image/png','image/webp','image/heic','image/heif','image/gif'])
on conflict (id) do update set public = false, file_size_limit = 6291456;

drop policy if exists receipts_select on storage.objects;
create policy receipts_select on storage.objects for select to authenticated
  using (bucket_id = 'group-receipts' and public.is_group_member(((storage.foldername(name))[1])::uuid));
drop policy if exists receipts_insert on storage.objects;
create policy receipts_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'group-receipts' and public.is_group_member(((storage.foldername(name))[1])::uuid));
drop policy if exists receipts_delete on storage.objects;
create policy receipts_delete on storage.objects for delete to authenticated
  using (bucket_id = 'group-receipts' and public.is_group_member(((storage.foldername(name))[1])::uuid));

-- ---------- realtime ----------
do $$ begin
  begin alter publication supabase_realtime add table public.expenses; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.expense_shares; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.group_members; exception when duplicate_object then null; end;
end $$;
