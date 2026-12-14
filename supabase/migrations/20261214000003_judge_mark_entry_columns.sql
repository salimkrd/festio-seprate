alter table public.mark_entries
  add column if not exists roster_version text,
  add column if not exists anonymous_roster jsonb,
  add column if not exists code_registration_snapshot jsonb,
  add column if not exists remarks text;

alter table public.judge_assignments
  add column if not exists revoked_at timestamptz,
  add column if not exists revoked_by text,
  add column if not exists revoke_reason text,
  add column if not exists submitted_at timestamptz,
  add column if not exists verification_hash text,
  add column if not exists last_draft_at timestamptz;
