-- SplitEasy migration 003: group chat.
-- One chat per group. Only members of a group can read or post; you can delete your own messages.

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id),
  body text not null check (char_length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists messages_group_idx on public.messages(group_id, created_at desc);

alter table public.messages enable row level security;

drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages for select using (public.is_group_member(group_id));
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert
  with check (public.is_group_member(group_id) and user_id = auth.uid());
drop policy if exists messages_delete on public.messages;
create policy messages_delete on public.messages for delete using (user_id = auth.uid());

grant select, insert, delete on public.messages to authenticated;

do $$ begin
  begin alter publication supabase_realtime add table public.messages; exception when duplicate_object then null; end;
end $$;
