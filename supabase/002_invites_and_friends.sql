-- SplitEasy migration 002. Run once in Supabase > SQL Editor > New query > Run.
-- 1) Fixes "Invite friends" (the old function called gen_random_bytes, which is not reachable
--    from a function with search_path = public, so every invite failed).
-- 2) Lets you add friends by name before they sign up ("placeholder" people), remove them,
--    and lets them claim their name later with "This is me".

create or replace function public.create_group_invite(p_group_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not public.is_group_member(p_group_id) then raise exception 'You are not in this group.'; end if;
  c := substr(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 1, 24);
  insert into public.group_invites (code, group_id, created_by) values (c, p_group_id, auth.uid());
  return c;
end $$;

-- Placeholder people have a profile but no login, so profiles.id must no longer require auth.users.
do $$
declare cn text;
begin
  for cn in select conname from pg_constraint where conrelid = 'public.profiles'::regclass and contype = 'f' loop
    execute format('alter table public.profiles drop constraint %I', cn);
  end loop;
end $$;
alter table public.profiles add column if not exists is_placeholder boolean not null default false;
alter table public.profiles add column if not exists created_by uuid references auth.users(id);
alter table public.profiles alter column id set default gen_random_uuid();

create or replace function public.add_placeholder_member(p_group_id uuid, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare pid uuid; n text := trim(p_name);
begin
  if not public.is_group_member(p_group_id) then raise exception 'You are not in this group.'; end if;
  if n is null or char_length(n) < 1 or char_length(n) > 60 then raise exception 'Enter a name (up to 60 characters).'; end if;
  if exists (select 1 from public.group_members gm join public.profiles p on p.id = gm.user_id
             where gm.group_id = p_group_id and lower(p.display_name) = lower(n)) then
    raise exception 'Someone with that name is already in this group.';
  end if;
  insert into public.profiles (id, display_name, is_placeholder, created_by)
    values (gen_random_uuid(), n, true, auth.uid()) returning id into pid;
  insert into public.group_members (group_id, user_id) values (p_group_id, pid);
  return pid;
end $$;

create or replace function public.remove_placeholder_member(p_group_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_group_member(p_group_id) then raise exception 'You are not in this group.'; end if;
  if not exists (select 1 from public.profiles where id = p_user_id and is_placeholder) then raise exception 'Only people who have not joined can be removed.'; end if;
  if exists (select 1 from public.expenses e where e.group_id = p_group_id and e.paid_by = p_user_id)
     or exists (select 1 from public.expense_shares s join public.expenses e on e.id = s.expense_id where e.group_id = p_group_id and s.user_id = p_user_id) then
    raise exception 'This person is part of expenses. Delete those first.';
  end if;
  delete from public.group_members where group_id = p_group_id and user_id = p_user_id;
  if not exists (select 1 from public.group_members where user_id = p_user_id) then
    delete from public.profiles where id = p_user_id and is_placeholder;
  end if;
end $$;

-- A signed-in member says "this placeholder is me": all their expenses move to the real account.
create or replace function public.claim_placeholder(p_group_id uuid, p_placeholder_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if not public.is_group_member(p_group_id) then raise exception 'You are not in this group.'; end if;
  if not exists (select 1 from public.profiles where id = p_placeholder_id and is_placeholder) then raise exception 'That person already has an account.'; end if;
  if not exists (select 1 from public.group_members where group_id = p_group_id and user_id = p_placeholder_id) then raise exception 'That person is not in this group.'; end if;
  if exists (select 1 from public.group_members where user_id = p_placeholder_id and group_id <> p_group_id) then
    raise exception 'This name is used in more than one group and cannot be claimed.'; end if;
  update public.expenses set paid_by = me where paid_by = p_placeholder_id;
  update public.expense_shares m set amount_cents = m.amount_cents + p.amount_cents
    from public.expense_shares p where p.user_id = p_placeholder_id and m.user_id = me and m.expense_id = p.expense_id;
  delete from public.expense_shares p where p.user_id = p_placeholder_id
    and exists (select 1 from public.expense_shares m where m.user_id = me and m.expense_id = p.expense_id);
  update public.expense_shares set user_id = me where user_id = p_placeholder_id;
  delete from public.group_members where group_id = p_group_id and user_id = p_placeholder_id;
  delete from public.profiles where id = p_placeholder_id and is_placeholder;
end $$;

revoke all on function public.add_placeholder_member(uuid,text), public.remove_placeholder_member(uuid,uuid), public.claim_placeholder(uuid,uuid) from public, anon;
grant execute on function public.add_placeholder_member(uuid,text), public.remove_placeholder_member(uuid,uuid), public.claim_placeholder(uuid,uuid) to authenticated;
