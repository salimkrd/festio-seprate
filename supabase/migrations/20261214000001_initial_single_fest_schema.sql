-- Initial Single-Organization / Single-Fest Supabase Schema
-- Applied to project Festio (ntylnzmclcshxonsywxv)

create schema if not exists private;

create table if not exists public.festival_config (
  id text primary key default 'primary',
  name text not null default 'Festival',
  year text not null default to_char(now(), 'YYYY'),
  status text not null default 'ACTIVE' check (status in ('DRAFT', 'ACTIVE', 'ARCHIVED')),
  institution_name text not null default '',
  timezone text not null default 'Asia/Kolkata',
  default_locale text not null default 'en' check (default_locale in ('en', 'ml', 'ar')),
  enabled_locales jsonb not null default '["en","ml","ar"]'::jsonb,
  theme_builder_enabled boolean not null default true,
  registration_locked boolean not null default false,
  scoring_profile_id text not null default 'sahithyolsav-v1',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  is_public boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by text
);

create table if not exists public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text not null default '',
  role text not null check (role in ('SUPER_ADMIN', 'ADMIN', 'TEAM_MANAGER', 'JUDGE', 'GREEN_ROOM_STAFF', 'PUBLIC')),
  is_chief_admin boolean not null default false,
  team_id text,
  assignment_id text,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'DISABLED', 'PENDING')),
  disabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_users_role_status on public.users (role, status) where disabled = false;
create index if not exists idx_users_team_id on public.users (team_id) where team_id is not null;

create or replace function private.jwt_app_role()
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce((select auth.jwt()) -> 'app_metadata' ->> 'role', '');
$$;

create or replace function private.jwt_app_team_id()
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce((select auth.jwt()) -> 'app_metadata' ->> 'teamId', '');
$$;

create or replace function private.is_active_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (
    private.jwt_app_role() in ('SUPER_ADMIN', 'ADMIN')
    and exists (
      select 1
      from public.users u
      where u.id = (select auth.uid())
        and u.role in ('SUPER_ADMIN', 'ADMIN')
        and u.status = 'ACTIVE'
        and u.disabled = false
    )
  );
$$;

create or replace function private.is_active_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (
    private.jwt_app_role() in ('SUPER_ADMIN', 'ADMIN', 'GREEN_ROOM_STAFF')
    and exists (
      select 1
      from public.users u
      where u.id = (select auth.uid())
        and u.role in ('SUPER_ADMIN', 'ADMIN', 'GREEN_ROOM_STAFF')
        and u.status = 'ACTIVE'
        and u.disabled = false
    )
  );
$$;

create or replace function private.is_active_team_manager(target_team_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (
    private.jwt_app_role() = 'TEAM_MANAGER'
    and private.jwt_app_team_id() = target_team_id
    and exists (
      select 1
      from public.users u
      where u.id = (select auth.uid())
        and u.role = 'TEAM_MANAGER'
        and u.team_id = target_team_id
        and u.status = 'ACTIVE'
        and u.disabled = false
    )
  );
$$;

create table if not exists public.categories (
  id text primary key,
  name text not null,
  code text not null unique,
  eligibility text not null default '',
  age_range text not null default '',
  class_range text not null default '',
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE')),
  participant_eligibility text not null default 'CATEGORY_ONLY' check (participant_eligibility in ('CATEGORY_ONLY', 'OPEN_TO_ALL')),
  chest_number_start integer,
  chest_number_mode text check (chest_number_mode in ('AUTO', 'MANUAL')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.teams (
  id text primary key,
  name text not null,
  code text not null unique,
  color text not null default '#2563EB',
  zone text not null default '',
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'DISABLED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.team_private (
  team_id text primary key references public.teams(id) on delete cascade,
  manager_uid uuid references auth.users(id) on delete set null,
  manager_name text,
  manager_email text,
  manager_phone text,
  portal_access boolean not null default true,
  provisioning_status text not null default 'AWAITING_MANAGER',
  invitation_status text not null default 'PENDING',
  invitation_token_hash text,
  invitation_expires_at timestamptz,
  invitation_created_at timestamptz,
  invitation_sent_at timestamptz,
  invitation_redeemed_at timestamptz,
  invitation_revoked_at timestamptz,
  invitation_redeemed boolean not null default false,
  activation_in_progress boolean not null default false,
  activation_attempt_at timestamptz,
  failed_activation_attempts integer not null default 0,
  locked_until timestamptz,
  last_activation_error text,
  invitation_provider text,
  invitation_message_id text,
  last_delivery_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_team_private_manager_uid on public.team_private (manager_uid) where manager_uid is not null;

create table if not exists public.stages (
  id text primary key,
  code text not null unique,
  name text not null,
  venue text not null default '',
  capacity integer not null default 0,
  manager_name text not null default '',
  manager_phone text not null default '',
  audio_visual_status text not null default 'OPERATIONAL' check (audio_visual_status in ('OPERATIONAL', 'STANDBY', 'MAINTENANCE')),
  current_event text,
  next_event text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.competitions (
  id text primary key,
  code text not null unique,
  name text not null,
  category_id text not null references public.categories(id) on delete restrict,
  category_name text not null default '',
  type text not null check (type in ('SOLO', 'GROUP')),
  performance_mode text check (performance_mode in ('STAGE', 'OFF_STAGE')),
  group_size integer,
  stage_id text references public.stages(id) on delete set null,
  stage_name text not null default '',
  assigned_judges jsonb not null default '[]'::jsonb,
  status text not null default 'SCHEDULED' check (status in ('SCHEDULED', 'IN_PROGRESS', 'MARKS_ENTERED', 'PUBLISHED')),
  schedule_status text not null default 'SCHEDULED' check (schedule_status in ('SCHEDULED', 'LIVE', 'COMPLETED')),
  schedule_started_at timestamptz,
  schedule_completed_at timestamptz,
  schedule_completed_by text,
  date text not null default '',
  time_slot text not null default '',
  duration_minutes integer not null default 60,
  max_entries_per_team integer not null default 1,
  criteria jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_competitions_category_id on public.competitions (category_id);
create index if not exists idx_competitions_stage_id on public.competitions (stage_id);

create table if not exists public.schedules (
  id text primary key,
  competition_id text not null references public.competitions(id) on delete cascade,
  competition_name text not null default '',
  category_name text not null default '',
  type text not null check (type in ('SOLO', 'GROUP')),
  stage_id text references public.stages(id) on delete set null,
  stage_name text not null default '',
  date text not null default '',
  start_time text not null default '',
  end_time text not null default '',
  status text not null default 'SCHEDULED' check (status in ('SCHEDULED', 'LIVE', 'COMPLETED', 'DELAYED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_schedules_competition_id on public.schedules (competition_id);
create index if not exists idx_schedules_stage_id on public.schedules (stage_id);

create table if not exists public.participants (
  id text primary key,
  bib text not null unique,
  name text not null,
  place text,
  email text not null default '',
  phone text not null default '',
  team_id text not null references public.teams(id) on delete cascade,
  team_code text not null default '',
  team_name text not null default '',
  category_id text not null references public.categories(id) on delete restrict,
  category_name text not null default '',
  class_grade text not null default '',
  division text not null default '',
  dob text not null default '',
  photo_url text not null default '',
  registered_event_ids jsonb not null default '[]'::jsonb,
  id_status text not null default 'PENDING' check (id_status in ('GENERATED', 'PENDING')),
  remarks text,
  participant_remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_participants_team_id on public.participants (team_id);
create index if not exists idx_participants_category_id on public.participants (category_id);

create table if not exists public.registrations (
  id text primary key,
  code text not null unique,
  participant_id text references public.participants(id) on delete set null,
  participant_name text not null default '',
  team_id text not null references public.teams(id) on delete cascade,
  team_code text not null default '',
  team_name text not null default '',
  category_id text not null references public.categories(id) on delete restrict,
  category_name text not null default '',
  competition_id text not null references public.competitions(id) on delete cascade,
  competition_name text not null default '',
  type text not null check (type in ('SOLO', 'GROUP')),
  chest_number text not null default '',
  status text not null default 'APPROVED' check (status in ('APPROVED', 'PENDING', 'REJECTED', 'CANCELLED')),
  group_members jsonb not null default '[]'::jsonb,
  group_member_ids jsonb not null default '[]'::jsonb,
  group_member_snapshots jsonb not null default '[]'::jsonb,
  group_leader_id text,
  group_size integer,
  registered_at timestamptz not null default now()
);

create index if not exists idx_registrations_competition_id on public.registrations (competition_id);
create index if not exists idx_registrations_team_id on public.registrations (team_id);
create index if not exists idx_registrations_participant_id on public.registrations (participant_id);
create index if not exists idx_registrations_category_id on public.registrations (category_id);

create table if not exists public.judges (
  id text primary key,
  name text not null,
  phone text not null default '',
  email text,
  specialization text not null default '',
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE')),
  created_at timestamptz not null default now()
);

create table if not exists public.judge_assignments (
  id text primary key,
  judge_id text references public.judges(id) on delete set null,
  judge_name text not null,
  judge_phone text not null default '',
  competition_id text not null references public.competitions(id) on delete cascade,
  competition_code text not null default '',
  competition_name text not null default '',
  category_name text not null default '',
  type text not null default 'SOLO' check (type in ('SOLO', 'GROUP')),
  stage_id text,
  stage_name text not null default '',
  access_code text not null unique,
  secret_hash text not null,
  salt text not null,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  expires_at_ms bigint not null,
  revoked boolean not null default false,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'SUBMITTED', 'EXPIRED', 'REVOKED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_judge_assignments_competition_id on public.judge_assignments (competition_id);
create index if not exists idx_judge_assignments_judge_id on public.judge_assignments (judge_id);

create table if not exists public.mark_entries (
  id text primary key,
  assignment_id text not null references public.judge_assignments(id) on delete cascade,
  competition_id text not null references public.competitions(id) on delete cascade,
  competition_code text not null default '',
  competition_name text not null default '',
  category_name text not null default '',
  type text not null default 'SOLO' check (type in ('SOLO', 'GROUP')),
  judge_name text not null default '',
  judge_phone text not null default '',
  scores jsonb not null default '[]'::jsonb,
  status text not null default 'DRAFT' check (status in ('DRAFT', 'NOT_STARTED', 'IN_PROGRESS', 'SUBMITTED', 'EXPIRED', 'REVOKED')),
  is_final boolean not null default false,
  submitted_at timestamptz,
  verification_hash text,
  updated_at timestamptz not null default now()
);

create index if not exists idx_mark_entries_competition_id on public.mark_entries (competition_id);
create index if not exists idx_mark_entries_assignment_id on public.mark_entries (assignment_id);

create table if not exists public.green_room_assignments (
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
  code_letter text not null,
  code_index integer not null,
  status text not null default 'CHECKED_IN' check (status in ('CHECKED_IN', 'ON_STAGE', 'COMPLETED', 'ABSENT')),
  checked_in_at timestamptz not null default now(),
  checked_in_by text not null default '',
  checked_in_by_role text not null default 'ADMIN' check (checked_in_by_role in ('ADMIN', 'GREEN_ROOM_STAFF')),
  notes text,
  reassigned_from text,
  reassigned_at timestamptz,
  reassignment_reason text,
  check_in_method text check (check_in_method in ('QR_SCAN', 'MANUAL_LOOKUP')),
  qr_verified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (competition_id, registration_id),
  unique (competition_id, code_letter)
);

create index if not exists idx_green_room_registration_id on public.green_room_assignments (registration_id);
create index if not exists idx_green_room_team_id on public.green_room_assignments (team_id);

create table if not exists public.green_room_counters (
  competition_id text primary key references public.competitions(id) on delete cascade,
  next_index integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.competition_marking_locks (
  competition_id text primary key references public.competitions(id) on delete cascade,
  locked boolean not null default false,
  marking_started boolean not null default false,
  finalized boolean not null default false,
  reassignment_in_progress boolean not null default false,
  locked_by text,
  locked_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.results (
  id text primary key,
  competition_id text not null unique references public.competitions(id) on delete cascade,
  competition_code text not null default '',
  competition_name text not null default '',
  category_name text not null default '',
  type text not null default 'SOLO' check (type in ('SOLO', 'GROUP')),
  stage_name text not null default '',
  marks_status text not null default 'COMPLETE' check (marks_status in ('COMPLETE', 'PARTIAL')),
  result_status text not null default 'DRAFT' check (result_status in ('DRAFT', 'AWAITING_MARKS', 'READY_FOR_REVIEW', 'READY_TO_PUBLISH', 'PUBLISHED', 'REVISION_REQUIRED')),
  published_date timestamptz,
  published_by text,
  announced boolean not null default false,
  announced_at timestamptz,
  announced_by text,
  ranks jsonb not null default '[]'::jsonb,
  poster_released boolean not null default false,
  poster_config jsonb,
  scoring_profile_id text,
  scoring_profile_version integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_results_status on public.results (result_status);

create table if not exists public.points_ledger (
  id text primary key,
  result_id text not null references public.results(id) on delete cascade,
  competition_id text not null,
  competition_code text not null default '',
  competition_name text not null default '',
  competition_type text not null default 'SOLO' check (competition_type in ('SOLO', 'GROUP')),
  team_id text not null,
  team_code text not null default '',
  team_name text not null default '',
  registration_id text not null,
  candidate_name text not null default '',
  bib text not null default '',
  score numeric(10,2) not null default 0,
  rank integer,
  grade text not null default 'NO_GRADE',
  points numeric(10,2) not null default 0,
  status text not null default 'COMMITTED' check (status in ('COMMITTED', 'REVERSED')),
  published_at timestamptz not null default now(),
  reversal_reason text,
  scoring_profile_id text,
  scoring_profile_version integer
);

create index if not exists idx_points_ledger_result_id on public.points_ledger (result_id);
create index if not exists idx_points_ledger_team_status on public.points_ledger (team_id, status);

create table if not exists public.leaderboard (
  team_id text primary key references public.teams(id) on delete cascade,
  team_code text not null default '',
  team_name text not null default '',
  color text not null default '#2563EB',
  solo_points numeric(10,2) not null default 0,
  group_points numeric(10,2) not null default 0,
  total_points numeric(10,2) not null default 0,
  first_count integer not null default 0,
  second_count integer not null default 0,
  third_count integer not null default 0,
  rank integer not null default 0,
  last_updated timestamptz not null default now()
);

create table if not exists public.scoring_profiles (
  id text primary key,
  name text not null,
  version integer not null default 1,
  is_legacy_preset boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.gallery_images (
  id text primary key,
  album_id text not null,
  title text not null,
  caption text not null default '',
  alt_text text not null default '',
  image_url text not null,
  storage_path text not null,
  status text not null default 'DRAFT' check (status in ('DRAFT', 'PUBLISHED')),
  mime_type text not null default 'image/jpeg',
  file_size integer not null default 0,
  uploaded_by text not null default '',
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_gallery_images_status_album on public.gallery_images (status, album_id);

create table if not exists public.result_posters (
  result_id text primary key references public.results(id) on delete cascade,
  released boolean not null default false,
  config jsonb,
  released_at timestamptz,
  released_by text,
  updated_at timestamptz,
  updated_by text
);

create table if not exists public.result_poster_drafts (
  result_id text primary key references public.results(id) on delete cascade,
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text
);

create table if not exists public.poster_templates (
  id text primary key,
  name text not null,
  config jsonb not null default '{}'::jsonb,
  released boolean not null default false,
  released_config jsonb,
  released_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by text
);

create table if not exists public.audit_logs (
  id text primary key,
  action text not null,
  actor_id text not null default '',
  actor_email text not null default '',
  actor_role text not null default '',
  target_collection text not null default '',
  target_doc_id text not null default '',
  details jsonb not null default '{}'::jsonb,
  timestamp timestamptz not null default now()
);

create index if not exists idx_audit_logs_timestamp on public.audit_logs (timestamp desc);

create table if not exists public.system_counters (
  id text primary key,
  value bigint not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.participant_login_attempts (
  id text primary key,
  window_start bigint not null,
  count integer not null default 0,
  updated_at bigint not null
);

alter table public.festival_config enable row level security;
alter table public.settings enable row level security;
alter table public.users enable row level security;
alter table public.categories enable row level security;
alter table public.teams enable row level security;
alter table public.team_private enable row level security;
alter table public.stages enable row level security;
alter table public.competitions enable row level security;
alter table public.schedules enable row level security;
alter table public.participants enable row level security;
alter table public.registrations enable row level security;
alter table public.judges enable row level security;
alter table public.judge_assignments enable row level security;
alter table public.mark_entries enable row level security;
alter table public.green_room_assignments enable row level security;
alter table public.green_room_counters enable row level security;
alter table public.competition_marking_locks enable row level security;
alter table public.results enable row level security;
alter table public.points_ledger enable row level security;
alter table public.leaderboard enable row level security;
alter table public.scoring_profiles enable row level security;
alter table public.gallery_images enable row level security;
alter table public.result_posters enable row level security;
alter table public.result_poster_drafts enable row level security;
alter table public.poster_templates enable row level security;
alter table public.audit_logs enable row level security;
alter table public.system_counters enable row level security;
alter table public.participant_login_attempts enable row level security;

create policy "Public read festival_config" on public.festival_config for select to anon, authenticated using (true);
create policy "Admin write festival_config" on public.festival_config for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());

create policy "Public read public settings" on public.settings for select to anon, authenticated using (is_public = true or private.is_active_admin());
create policy "Admin write settings" on public.settings for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());

create policy "Users read own or admin" on public.users for select to authenticated using ((select auth.uid()) = id or private.is_active_admin());
create policy "Admin write users" on public.users for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());

create policy "Public read categories" on public.categories for select to anon, authenticated using (true);
create policy "Admin write categories" on public.categories for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());

create policy "Public read teams" on public.teams for select to anon, authenticated using (true);
create policy "Admin write teams" on public.teams for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());

create policy "Admin read write team_private" on public.team_private for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());

create policy "Public read stages" on public.stages for select to anon, authenticated using (true);
create policy "Admin write stages" on public.stages for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());

create policy "Public read competitions" on public.competitions for select to anon, authenticated using (true);
create policy "Admin write competitions" on public.competitions for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());

create policy "Public read schedules" on public.schedules for select to anon, authenticated using (true);
create policy "Admin write schedules" on public.schedules for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());

create policy "Public read leaderboard" on public.leaderboard for select to anon, authenticated using (true);
create policy "Admin write leaderboard" on public.leaderboard for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());

create policy "Staff or own team read participants" on public.participants for select to authenticated using (private.is_active_staff() or private.is_active_team_manager(team_id));
create policy "Admin or own team write participants" on public.participants for all to authenticated using (private.is_active_admin() or private.is_active_team_manager(team_id)) with check (private.is_active_admin() or private.is_active_team_manager(team_id));

create policy "Staff or own team read registrations" on public.registrations for select to authenticated using (private.is_active_staff() or private.is_active_team_manager(team_id));
create policy "Admin or own team write registrations" on public.registrations for all to authenticated using (private.is_active_admin() or private.is_active_team_manager(team_id)) with check (private.is_active_admin() or private.is_active_team_manager(team_id));

create policy "Staff read write green_room_assignments" on public.green_room_assignments for all to authenticated using (private.is_active_staff()) with check (private.is_active_staff());
create policy "Staff read write green_room_counters" on public.green_room_counters for all to authenticated using (private.is_active_staff()) with check (private.is_active_staff());
create policy "Staff read write competition_marking_locks" on public.competition_marking_locks for all to authenticated using (private.is_active_staff()) with check (private.is_active_staff());

create policy "Admin read write judges" on public.judges for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());
create policy "Admin read write judge_assignments" on public.judge_assignments for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());
create policy "Admin read write mark_entries" on public.mark_entries for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());

create policy "Public read published results" on public.results for select to anon, authenticated using (result_status = 'PUBLISHED' or private.is_active_staff());
create policy "Admin write results" on public.results for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());

create policy "Public read committed ledger" on public.points_ledger for select to anon, authenticated using (status = 'COMMITTED' or private.is_active_admin());
create policy "Admin write points_ledger" on public.points_ledger for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());

create policy "Public read scoring_profiles" on public.scoring_profiles for select to anon, authenticated using (true);
create policy "Admin write scoring_profiles" on public.scoring_profiles for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());

create policy "Public read published gallery_images" on public.gallery_images for select to anon, authenticated using (status = 'PUBLISHED' or private.is_active_admin());
create policy "Admin write gallery_images" on public.gallery_images for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());

create policy "Public read released result_posters" on public.result_posters for select to anon, authenticated using (released = true or private.is_active_admin());
create policy "Admin write result_posters" on public.result_posters for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());

create policy "Admin read write result_poster_drafts" on public.result_poster_drafts for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());

create policy "Public read released poster_templates" on public.poster_templates for select to anon, authenticated using (released = true or private.is_active_admin());
create policy "Admin write poster_templates" on public.poster_templates for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());

create policy "Admin read audit_logs" on public.audit_logs for select to authenticated using (private.is_active_admin());
create policy "Admin write audit_logs" on public.audit_logs for insert to authenticated with check (private.is_active_staff());
create policy "Admin read write system_counters" on public.system_counters for all to authenticated using (private.is_active_admin()) with check (private.is_active_admin());

create policy "Deny direct client access on participant_login_attempts" on public.participant_login_attempts for all to anon, authenticated using (false) with check (false);

insert into public.festival_config (id, name, year, status)
values ('primary', 'FESTIO Festival', to_char(now(), 'YYYY'), 'ACTIVE')
on conflict (id) do nothing;

alter publication supabase_realtime add table
  public.festival_config,
  public.settings,
  public.categories,
  public.teams,
  public.stages,
  public.competitions,
  public.schedules,
  public.participants,
  public.registrations,
  public.green_room_assignments,
  public.results,
  public.leaderboard;
