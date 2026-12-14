create or replace function public.allocate_system_counter(
  p_counter_id text,
  p_default_start bigint default 1
)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_next bigint;
begin
  insert into public.system_counters (id, value, updated_at)
  values (p_counter_id, p_default_start, now())
  on conflict (id) do update
    set value = public.system_counters.value + 1,
        updated_at = now()
  returning value into v_next;

  return v_next;
end;
$$;

create or replace function public.reserve_participant_login_attempt(
  p_bib_key text,
  p_ip_key text,
  p_now_ms bigint,
  p_window_ms bigint,
  p_bib_limit integer,
  p_ip_limit integer
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_bib_window bigint;
  v_bib_count integer;
  v_ip_window bigint;
  v_ip_count integer;
  v_bib_same boolean;
  v_ip_same boolean;
begin
  insert into public.participant_login_attempts (id, window_start, count, updated_at)
  values
    (p_bib_key, p_now_ms, 0, p_now_ms),
    (p_ip_key, p_now_ms, 0, p_now_ms)
  on conflict (id) do nothing;

  select window_start, count into v_bib_window, v_bib_count
  from public.participant_login_attempts
  where id = p_bib_key
  for update;

  select window_start, count into v_ip_window, v_ip_count
  from public.participant_login_attempts
  where id = p_ip_key
  for update;

  v_bib_same := (v_bib_window + p_window_ms > p_now_ms);
  v_ip_same := (v_ip_window + p_window_ms > p_now_ms);

  if (v_bib_same and v_bib_count >= p_bib_limit) or (v_ip_same and v_ip_count >= p_ip_limit) then
    return false;
  end if;

  update public.participant_login_attempts
  set
    window_start = case when v_bib_same then v_bib_window else p_now_ms end,
    count = case when v_bib_same then v_bib_count + 1 else 1 end,
    updated_at = p_now_ms
  where id = p_bib_key;

  update public.participant_login_attempts
  set
    window_start = case when v_ip_same then v_ip_window else p_now_ms end,
    count = case when v_ip_same then v_ip_count + 1 else 1 end,
    updated_at = p_now_ms
  where id = p_ip_key;

  return true;
end;
$$;

create or replace function public.release_participant_login_attempt(
  p_bib_key text,
  p_ip_key text,
  p_now_ms bigint,
  p_window_ms bigint
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.participant_login_attempts
  set count = 0, updated_at = p_now_ms
  where id = p_bib_key;

  update public.participant_login_attempts
  set count = greatest(0, count - 1), updated_at = p_now_ms
  where id = p_ip_key
    and (window_start + p_window_ms > p_now_ms)
    and count > 0;
end;
$$;

revoke all on function public.allocate_system_counter(text, bigint) from public, anon, authenticated;
grant execute on function public.allocate_system_counter(text, bigint) to service_role;

revoke all on function public.reserve_participant_login_attempt(text, text, bigint, bigint, integer, integer) from public, anon, authenticated;
grant execute on function public.reserve_participant_login_attempt(text, text, bigint, bigint, integer, integer) to service_role;

revoke all on function public.release_participant_login_attempt(text, text, bigint, bigint) from public, anon, authenticated;
grant execute on function public.release_participant_login_attempt(text, text, bigint, bigint) to service_role;
