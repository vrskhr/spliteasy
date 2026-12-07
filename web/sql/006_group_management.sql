-- SplitEasy migration 006: rename, leave and delete a group.
-- Rename and delete: group admins. Leave: any member whose balance in the group is zero.
-- Expenses that involve someone who has left are locked, so balances stay correct.

create or replace function public.rename_group(p_group_id uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare n text := btrim(coalesce(p_name, ''));
begin
  if not exists (select 1 from public.group_members where group_id = p_group_id and user_id = auth.uid() and role = 'admin') then
    raise exception 'Only a group admin can rename this group.'; end if;
  if char_length(n) < 1 or char_length(n) > 80 then raise exception 'Group name must be 1-80 characters.'; end if;
  update public.groups set name = n where id = p_group_id;
end $$;

create or replace function public.leave_group(p_group_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); net bigint; heir uuid;
begin
  perform 1 from public.groups where id = p_group_id for update;
  if not exists (select 1 from public.group_members where group_id = p_group_id and user_id = me) then
    raise exception 'You are not in this group.'; end if;

  select coalesce((select sum(amount_cents) from public.expenses where group_id = p_group_id and paid_by = me), 0)
       - coalesce((select sum(s.amount_cents) from public.expense_shares s join public.expenses e on e.id = s.expense_id
                    where e.group_id = p_group_id and s.user_id = me), 0)
    into net;
  if net <> 0 then raise exception 'Settle up first: your balance in this group is not zero.'; end if;

  -- Someone with an account must remain, and the group must keep an admin.
  select m.user_id into heir from public.group_members m join public.profiles p on p.id = m.user_id
   where m.group_id = p_group_id and m.user_id <> me and not p.is_placeholder
   order by (m.role = 'admin') desc, m.joined_at limit 1;
  if heir is null then raise exception 'You are the only person with an account here. Delete the group instead.'; end if;
  update public.group_members set role = 'admin' where group_id = p_group_id and user_id = heir
     and not exists (select 1 from public.group_members a where a.group_id = p_group_id and a.role = 'admin' and a.user_id <> me);

  delete from public.group_members where group_id = p_group_id and user_id = me;
end $$;

create or replace function public.delete_group(p_group_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare friends uuid[];
begin
  if not exists (select 1 from public.group_members where group_id = p_group_id and user_id = auth.uid() and role = 'admin') then
    raise exception 'Only a group admin can delete this group.'; end if;
  select array_agg(p.id) into friends from public.group_members m join public.profiles p on p.id = m.user_id
   where m.group_id = p_group_id and p.is_placeholder;
  delete from public.groups where id = p_group_id;   -- expenses, shares, chat and invites go with it
  delete from public.profiles p where p.id = any(friends)
     and not exists (select 1 from public.group_members m where m.user_id = p.id)
     and not exists (select 1 from public.expenses e where e.paid_by = p.id)
     and not exists (select 1 from public.expense_shares s where s.user_id = p.id)
     and not exists (select 1 from public.messages g where g.user_id = p.id);
end $$;

-- True when everyone on an expense (payer and shares) is still in its group.
create or replace function public.expense_people_present(p_expense_id uuid) returns boolean
language sql security definer set search_path = public stable as $$
  select not exists (
    select 1 from public.expenses e
    cross join lateral (select e.paid_by as user_id union select s.user_id from public.expense_shares s where s.expense_id = e.id) who
    where e.id = p_expense_id
      and not exists (select 1 from public.group_members m where m.group_id = e.group_id and m.user_id = who.user_id));
$$;

-- Let members still read the name of someone who appears in their group's expenses but has left.
create or replace function public.in_my_expenses(uid uuid) returns boolean
language sql security definer set search_path = public stable as $$
  select exists (
    select 1 from public.expenses e
    join public.group_members mine on mine.group_id = e.group_id and mine.user_id = auth.uid()
    where e.paid_by = uid or exists (select 1 from public.expense_shares s where s.expense_id = e.id and s.user_id = uid));
$$;

drop policy if exists profiles_select_history on public.profiles;
create policy profiles_select_history on public.profiles for select to authenticated
  using (public.in_my_expenses(id));

drop policy if exists expenses_delete on public.expenses;
create policy expenses_delete on public.expenses for delete
  using (public.is_group_member(group_id) and public.expense_people_present(id) and (created_by = auth.uid()
         or exists (select 1 from public.group_members m where m.group_id = expenses.group_id and m.user_id = auth.uid() and m.role = 'admin')));

-- edit_expense from 005, now refusing expenses that involve someone who has left.
create or replace function public.edit_expense(
  p_expense_id uuid, p_description text, p_amount_cents bigint, p_paid_by uuid,
  p_expense_date date, p_receipt_path text, p_shares jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group uuid;
  s jsonb;
  total bigint := 0;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select e.group_id into v_group from public.expenses e
   where e.id = p_expense_id
     and public.is_group_member(e.group_id)
     and (e.created_by = auth.uid()
          or exists (select 1 from public.group_members m where m.group_id = e.group_id and m.user_id = auth.uid() and m.role = 'admin'))
   for update;
  if v_group is null then raise exception 'Only the person who added this expense, or a group admin, can change it'; end if;
  if not public.expense_people_present(p_expense_id) then
    raise exception 'Someone on this expense has left the group, so it is locked.'; end if;
  if not exists (select 1 from public.group_members where group_id = v_group and user_id = p_paid_by) then
    raise exception 'The payer must be in the group.'; end if;
  if p_receipt_path is not null and split_part(p_receipt_path, '/', 1) <> v_group::text then
    raise exception 'Invalid receipt path.'; end if;
  if p_shares is null or jsonb_typeof(p_shares) <> 'array' or jsonb_array_length(p_shares) = 0 then
    raise exception 'Choose at least one person to split with.'; end if;

  for s in select * from jsonb_array_elements(p_shares) loop
    if not exists (select 1 from public.group_members where group_id = v_group and user_id = (s->>'user_id')::uuid) then
      raise exception 'Everyone in the split must be in the group.'; end if;
    total := total + (s->>'amount_cents')::bigint;
  end loop;
  if total is distinct from p_amount_cents then raise exception 'Split amounts must add up to the total.'; end if;

  update public.expenses
     set description = trim(p_description), amount_cents = p_amount_cents, paid_by = p_paid_by,
         expense_date = p_expense_date, receipt_path = p_receipt_path
   where id = p_expense_id;
  delete from public.expense_shares where expense_id = p_expense_id;
  insert into public.expense_shares (expense_id, user_id, amount_cents)
  select p_expense_id, (x->>'user_id')::uuid, (x->>'amount_cents')::bigint from jsonb_array_elements(p_shares) x;
end;
$$;


revoke all on function public.rename_group(uuid, text), public.leave_group(uuid), public.delete_group(uuid),
  public.expense_people_present(uuid), public.in_my_expenses(uuid), public.edit_expense(uuid, text, bigint, uuid, date, text, jsonb) from public, anon;
grant execute on function public.rename_group(uuid, text), public.leave_group(uuid), public.delete_group(uuid),
  public.expense_people_present(uuid), public.in_my_expenses(uuid), public.edit_expense(uuid, text, bigint, uuid, date, text, jsonb) to authenticated;
