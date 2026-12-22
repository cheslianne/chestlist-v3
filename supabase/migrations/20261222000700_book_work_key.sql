-- ADR-065: which Open Library work a book is, so its description can be looked up.
-- Only adds a column; books typed in by hand leave it empty. The owner-only RLS already covers it.

alter table public.books
  add column if not exists work_key text
    constraint books_work_key_check check (work_key is null or work_key ~ '^/works/OL[0-9]{1,12}W$');
