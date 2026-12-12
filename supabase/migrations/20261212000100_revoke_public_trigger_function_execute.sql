-- Trigger functions must not be callable through the public API (/rest/v1/rpc/...).
-- handle_new_user() runs from the on_auth_user_created trigger on auth.users and
-- rls_auto_enable() from the ensure_rls event trigger; triggers still fire after this,
-- because EXECUTE is only checked when a trigger is created, not when it runs.
-- Resolves Supabase security advisors 0028 / 0029.
do $$
begin
  if exists (select 1 from pg_proc where proname = 'handle_new_user' and pronamespace = 'public'::regnamespace) then
    revoke execute on function public.handle_new_user() from public, anon, authenticated;
  end if;
  if exists (select 1 from pg_proc where proname = 'rls_auto_enable' and pronamespace = 'public'::regnamespace) then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;
