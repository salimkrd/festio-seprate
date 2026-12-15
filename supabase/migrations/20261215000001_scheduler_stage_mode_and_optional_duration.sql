alter table public.competitions
  add column if not exists configured_duration_minutes integer;

alter table public.stages
  add column if not exists stage_mode text not null default 'BOTH'
  check (stage_mode in ('STAGE', 'OFF_STAGE', 'BOTH'));
