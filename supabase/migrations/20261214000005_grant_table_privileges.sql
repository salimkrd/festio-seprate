-- Grant schema and table privileges to Supabase API roles.
-- Row-Level Security (RLS) policies on every table enforce tenant/role boundaries.

grant usage on schema public to anon, authenticated, service_role;

grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant all privileges on all routines in schema public to service_role;

alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant all on routines to service_role;

grant select on
  public.festival_config,
  public.settings,
  public.categories,
  public.teams,
  public.stages,
  public.competitions,
  public.schedules,
  public.leaderboard,
  public.results,
  public.points_ledger,
  public.scoring_profiles,
  public.gallery_images,
  public.result_posters,
  public.poster_templates
to anon;

grant select, insert, update, delete on
  public.festival_config,
  public.settings,
  public.users,
  public.categories,
  public.teams,
  public.team_private,
  public.stages,
  public.competitions,
  public.schedules,
  public.leaderboard,
  public.participants,
  public.registrations,
  public.green_room_assignments,
  public.green_room_counters,
  public.competition_marking_locks,
  public.judges,
  public.judge_assignments,
  public.mark_entries,
  public.results,
  public.points_ledger,
  public.scoring_profiles,
  public.gallery_images,
  public.result_posters,
  public.result_poster_drafts,
  public.poster_templates,
  public.audit_logs,
  public.system_counters
to authenticated;
