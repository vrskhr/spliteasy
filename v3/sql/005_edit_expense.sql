-- SplitEasy migration 005: edit a whole expense (description, amount, payer, date, photo, split).
-- Same permission as delete: the person who added it, or a group admin. The group cannot change.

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

revoke all on function public.edit_expense(uuid, text, bigint, uuid, date, text, jsonb) from public, anon;
grant execute on function public.edit_expense(uuid, text, bigint, uuid, date, text, jsonb) to authenticated;
