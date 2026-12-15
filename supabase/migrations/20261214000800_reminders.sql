-- =============================================================================
-- Reminders (ADR-039): push notifications for check-ins, water, bills and the
-- Sunday summary. All tables are server-only (service role); clients never read them.
-- =============================================================================

-- 1. Per-user reminder settings (times and on/off switches).
create table if not exists public.reminder_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 2. Phones and browsers that receive notifications. The endpoint and keys can send
--    notifications to the device, so they are stored AES-256-GCM encrypted; the hash
--    keeps one row per device.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint_hash text not null unique,
  subscription_ciphertext text not null,
  device_label text not null default '',
  created_at timestamptz not null default now(),
  last_sent_at timestamptz,
  failure_count integer not null default 0 check (failure_count >= 0)
);
create index if not exists idx_push_subscriptions_user on public.push_subscriptions (user_id);

-- 3. Reminders already sent, so each one goes out once (keys like "water:2026-12-15:11").
create table if not exists public.reminder_log (
  user_id uuid not null references auth.users(id) on delete cascade,
  reminder_key text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, reminder_key)
);
create index if not exists idx_reminder_log_sent_at on public.reminder_log (sent_at);

-- 4. Server-only app secrets: the notification (VAPID) keys, created by the server on
--    first use and stored encrypted, and the token the timer uses to call the server.
create table if not exists public.app_secrets (
  name text primary key,
  value text not null,
  created_at timestamptz not null default now()
);

insert into public.app_secrets (name, value)
values ('reminders_cron_token', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (name) do nothing;

alter table public.reminder_settings enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.reminder_log enable row level security;
alter table public.app_secrets enable row level security;
revoke all on public.reminder_settings from anon, authenticated;
revoke all on public.push_subscriptions from anon, authenticated;
revoke all on public.reminder_log from anon, authenticated;
revoke all on public.app_secrets from anon, authenticated;

-- 5. Every 5 minutes, ask the server to send whatever is due. The token is read from
--    app_secrets at run time, so it never appears in code, logs or settings.
select cron.unschedule(jobid) from cron.job where jobname = 'chestlist-reminders';

select cron.schedule(
  'chestlist-reminders',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://chestlist.onrender.com/api/v1/reminders/run',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Cron-Token', (select value from public.app_secrets where name = 'reminders_cron_token')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);
