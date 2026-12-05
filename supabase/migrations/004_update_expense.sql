-- SplitEasy migration 004: rename / re-date an existing expense (used by "Ask AI" after you confirm).
-- Same permission as delete: the person who added it, or a group admin.

create or replace function public.update_expense(p_expense_id uuid, p_description text, p_expense_date date default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group uuid;
  v_desc text := btrim(coalesce(p_description, ''));
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if char_length(v_desc) < 1 or char_length(v_desc) > 120 then raise exception 'Description must be 1-120 characters'; end if;
  select group_id into v_group from public.expenses e
   where e.id = p_expense_id
     and public.is_group_member(e.group_id)
     and (e.created_by = auth.uid()
          or exists (select 1 from public.group_members m where m.group_id = e.group_id and m.user_id = auth.uid() and m.role = 'admin'));
  if v_group is null then raise exception 'Only the person who added this expense, or a group admin, can change it'; end if;
  update public.expenses
     set description = v_desc, expense_date = coalesce(p_expense_date, expense_date)
   where id = p_expense_id;
end;
$$;

revoke all on function public.update_expense(uuid, text, date) from public, anon;
grant execute on function public.update_expense(uuid, text, date) to authenticated;
