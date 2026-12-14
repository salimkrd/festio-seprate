alter table public.participants add column if not exists erp_external_id text;
create index if not exists idx_participants_erp_external_id on public.participants (erp_external_id) where erp_external_id is not null;
