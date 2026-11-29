-- HisaabMitra schema. Each browser gets a random workspace UUID that it sends as the
-- x-workspace-id header; row-level security limits every query to that workspace.

create or replace function public.request_workspace_id() returns uuid
language sql stable set search_path = '' as $$
  select case
    when (current_setting('request.headers', true)::json ->> 'x-workspace-id')
         ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then (current_setting('request.headers', true)::json ->> 'x-workspace-id')::uuid
    else null end
$$;

create table public.workspaces (
  id uuid primary key,
  business jsonb not null,
  created_at timestamptz not null default now()
);

create table public.entries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index entries_workspace_idx on public.entries(workspace_id);

create table public.gstr2b (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  period text not null,
  records jsonb not null,
  uploaded_at timestamptz not null default now()
);

create table public.actions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  type text not null,
  title text not null,
  payload jsonb not null,
  payload_hash text not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'executed')),
  proposed_by text not null default 'agent',
  proposed_at timestamptz not null default now(),
  decided_at timestamptz,
  executed_at timestamptz,
  result jsonb
);
create index actions_workspace_idx on public.actions(workspace_id);

-- Guard rail in the database itself: an action can only run after a human decision,
-- new actions always start as pending, and what was approved can never be changed.
create or replace function public.guard_action_transition() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'pending' or new.decided_at is not null or new.executed_at is not null then
      raise exception 'new actions must start as pending';
    end if;
    return new;
  end if;
  if new.payload is distinct from old.payload or new.payload_hash is distinct from old.payload_hash
     or new.type is distinct from old.type or new.workspace_id is distinct from old.workspace_id then
    raise exception 'an action''s type and payload cannot change after it is proposed';
  end if;
  if new.status = old.status then
    return new;
  end if;
  if old.status = 'pending' and new.status in ('approved', 'rejected') then
    new.decided_at := now();
    return new;
  end if;
  if old.status = 'approved' and new.status = 'executed' then
    new.executed_at := now();
    return new;
  end if;
  raise exception 'action status cannot go from % to %', old.status, new.status;
end
$$;

create trigger actions_guard
before insert or update on public.actions
for each row execute function public.guard_action_transition();

alter table public.workspaces enable row level security;
alter table public.entries enable row level security;
alter table public.gstr2b enable row level security;
alter table public.actions enable row level security;

create policy workspace_own on public.workspaces for all to anon, authenticated
  using (id = public.request_workspace_id())
  with check (id = public.request_workspace_id());
create policy entries_own on public.entries for all to anon, authenticated
  using (workspace_id = public.request_workspace_id())
  with check (workspace_id = public.request_workspace_id());
create policy gstr2b_own on public.gstr2b for all to anon, authenticated
  using (workspace_id = public.request_workspace_id())
  with check (workspace_id = public.request_workspace_id());
create policy actions_own on public.actions for select to anon, authenticated
  using (workspace_id = public.request_workspace_id());
create policy actions_insert on public.actions for insert to anon, authenticated
  with check (workspace_id = public.request_workspace_id());
create policy actions_update on public.actions for update to anon, authenticated
  using (workspace_id = public.request_workspace_id())
  with check (workspace_id = public.request_workspace_id());

grant select, insert, update, delete on public.workspaces, public.entries, public.gstr2b to anon, authenticated;
grant select, insert, update on public.actions to anon, authenticated;
grant execute on function public.request_workspace_id() to anon, authenticated;
