-- Keep the free Render web service awake, from inside Supabase.
-- Render's free services sleep after 15 minutes without inbound traffic and take ~1 minute
-- to wake. GitHub's scheduled workflows proved unreliable for this (never ran), so pg_cron +
-- pg_net call the health check every 10 minutes instead. The job also counts as database
-- activity, which stops the Free-plan Supabase project from pausing for inactivity.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Re-runnable: replace any previous version of the job.
select cron.unschedule(jobid) from cron.job where jobname = 'keep-render-awake';

select cron.schedule(
  'keep-render-awake',
  '*/10 * * * *',
  $$ select net.http_get(url := 'https://chestlist.onrender.com/api/health', timeout_milliseconds := 60000); $$
);
