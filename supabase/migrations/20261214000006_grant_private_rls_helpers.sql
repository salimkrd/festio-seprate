-- Allow Postgres RLS policies to execute SECURITY DEFINER helper functions in schema private.
grant usage on schema private to anon, authenticated, service_role;
grant execute on all functions in schema private to anon, authenticated, service_role;
