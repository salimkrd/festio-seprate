-- Add OPEN_TO_SELECTED participant eligibility policy and target eligible_category_ids on categories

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
    and t.relname = 'categories'
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) ilike '%participant_eligibility%';

  if constraint_name is not null then
    execute format('alter table public.categories drop constraint %I', constraint_name);
  end if;
end $$;

alter table public.categories
  add constraint categories_participant_eligibility_check
  check (participant_eligibility in ('CATEGORY_ONLY', 'OPEN_TO_ALL', 'OPEN_TO_SELECTED'));

alter table public.categories
  add column if not exists eligible_category_ids jsonb not null default '[]'::jsonb;
