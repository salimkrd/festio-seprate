-- Two-stage Green Room workflow:
-- 1. Stage 1 Reporting table (`public.green_room_reports`) so attendance is recorded
--    before any Code Letter is assigned, eliminating A/B/C gaps from absentees.
-- 2. Reporting phase tracking on `public.green_room_counters`.

create table if not exists public.green_room_reports (
  id text primary key,
  competition_id text not null references public.competitions(id) on delete cascade,
  competition_code text not null default '',
  competition_name text not null default '',
  category_id text not null default '',
  category_name text not null default '',
  stage_id text not null default '',
  stage_name text not null default '',
  registration_id text not null references public.registrations(id) on delete cascade,
  registration_code text not null default '',
  participant_id text,
  participant_name text not null default '',
  participant_name_snapshot text,
  team_id text not null,
  team_code text not null default '',
  team_name text not null default '',
  chest_number text not null default '',
  type text not null default 'SOLO' check (type in ('SOLO', 'GROUP')),
  group_members jsonb not null default '[]'::jsonb,
  group_member_ids jsonb not null default '[]'::jsonb,
  group_member_snapshots jsonb not null default '[]'::jsonb,
  group_leader_id text,
  group_size integer,
  report_status text not null default 'REPORTED' check (report_status in ('REPORTED', 'ABSENT')),
  check_in_method text check (check_in_method in ('QR_SCAN', 'MANUAL_LOOKUP')),
  qr_verified boolean not null default false,
  notes text,
  reported_at timestamptz not null default now(),
  reported_by text not null default '',
  reported_by_role text not null default 'ADMIN' check (reported_by_role in ('ADMIN', 'GREEN_ROOM_STAFF')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (competition_id, registration_id)
);

create index if not exists idx_green_room_reports_comp_id on public.green_room_reports (competition_id);
create index if not exists idx_green_room_reports_reg_id on public.green_room_reports (registration_id);
create index if not exists idx_green_room_reports_team_id on public.green_room_reports (team_id);

alter table public.green_room_reports enable row level security;

drop policy if exists "Staff read write green_room_reports" on public.green_room_reports;
create policy "Staff read write green_room_reports"
  on public.green_room_reports
  for all
  to authenticated
  using (private.is_active_staff())
  with check (private.is_active_staff());

grant all privileges on public.green_room_reports to service_role;
grant select, insert, update, delete on public.green_room_reports to authenticated;

alter table public.green_room_counters
  add column if not exists reporting_status text not null default 'OPEN';

do $$
declare
  constraint_name text;
begin
  select c.conname
    into constraint_name
  from pg_constraint c
  join pg_class t on t.oid = c.conrelid
  join pg_namespace n on n.oid = t.relnamespace
  where n.nspname = 'public'
    and t.relname = 'green_room_counters'
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) ilike '%reporting_status%';

  if constraint_name is not null then
    execute format('alter table public.green_room_counters drop constraint %I', constraint_name);
  end if;
end $$;

alter table public.green_room_counters
  add constraint green_room_counters_reporting_status_check
  check (reporting_status in ('OPEN', 'REPORTING_CLOSED', 'CODES_ALLOCATED'));

alter table public.green_room_counters
  add column if not exists reported_count integer not null default 0,
  add column if not exists reporting_closed_at timestamptz,
  add column if not exists reporting_closed_by text,
  add column if not exists codes_allocated_at timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'green_room_reports'
  ) then
    alter publication supabase_realtime add table public.green_room_reports;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'green_room_counters'
  ) then
    alter publication supabase_realtime add table public.green_room_counters;
  end if;
end $$;
