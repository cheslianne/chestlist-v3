-- ADR-064: Library (reading), Learning (courses) and Bucket list.
-- Every table is per user with owner-only RLS in this same migration. The API uses the
-- service role and always filters by user_id; RLS is the second wall.

-- ---------- Library ----------
create table if not exists public.books (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 140),
  author text check (author is null or char_length(author) <= 100),
  total_pages integer check (total_pages is null or total_pages between 1 and 5000),
  current_page integer not null default 0 check (current_page between 0 and 5000),
  status text not null default 'reading' check (status in ('want', 'reading', 'finished', 'dropped')),
  started_on date,
  finished_on date,
  rating smallint check (rating is null or rating between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists books_user_idx on public.books (user_id, status, created_at desc);

-- Pages read per book per day; one row per day, so reading days and streaks are easy to count.
create table if not exists public.reading_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  log_date date not null,
  pages integer not null default 0 check (pages between 0 and 5000),
  unique (book_id, log_date)
);
create index if not exists reading_logs_user_date_idx on public.reading_logs (user_id, log_date);

create table if not exists public.book_quotes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  quote text not null check (char_length(quote) between 1 and 600),
  page integer check (page is null or page between 1 and 5000),
  created_at timestamptz not null default now()
);
create index if not exists book_quotes_user_idx on public.book_quotes (user_id, created_at desc);

create table if not exists public.reading_goals (
  user_id uuid not null references auth.users(id) on delete cascade,
  year integer not null check (year between 2020 and 2100),
  target_books integer not null check (target_books between 1 and 365),
  primary key (user_id, year)
);

-- ---------- Learning ----------
create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 140),
  platform text check (platform is null or char_length(platform) <= 60),
  url text check (url is null or (char_length(url) <= 500 and url ~ '^https://')),
  status text not null default 'in_progress' check (status in ('planned', 'in_progress', 'paused', 'done')),
  target_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists courses_user_idx on public.courses (user_id, created_at desc);

create table if not exists public.course_modules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 140),
  done boolean not null default false,
  done_on date,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists course_modules_course_idx on public.course_modules (course_id, sort_order, created_at);

-- Minutes studied per course per day ("Log today").
create table if not exists public.learning_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  log_date date not null,
  minutes integer not null check (minutes between 0 and 1440),
  unique (course_id, log_date)
);
create index if not exists learning_logs_user_date_idx on public.learning_logs (user_id, log_date);

-- ---------- Bucket list ----------
create table if not exists public.bucket_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 140),
  category text not null default 'experience'
    check (category in ('travel', 'experience', 'learn', 'create', 'give', 'other')),
  target_year integer check (target_year is null or target_year between 2020 and 2100),
  cost_centavos bigint check (cost_centavos is null or cost_centavos between 0 and 100000000000),
  savings_goal_id uuid references public.savings_goals(id) on delete set null,
  done boolean not null default false,
  done_on date,
  note text check (note is null or char_length(note) <= 500),
  photo_key text check (photo_key is null or char_length(photo_key) between 10 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists bucket_items_user_idx on public.bucket_items (user_id, done, created_at desc);

-- ---------- RLS ----------
alter table public.books enable row level security;
alter table public.reading_logs enable row level security;
alter table public.book_quotes enable row level security;
alter table public.reading_goals enable row level security;
alter table public.courses enable row level security;
alter table public.course_modules enable row level security;
alter table public.learning_logs enable row level security;
alter table public.bucket_items enable row level security;

do $$
declare t text;
begin
  foreach t in array array['books','reading_logs','book_quotes','reading_goals','courses','course_modules','learning_logs','bucket_items']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_own', t);
    execute format(
      'create policy %I on public.%I for all using (auth.uid() = user_id) with check (auth.uid() = user_id)',
      t || '_own', t
    );
  end loop;
end $$;
