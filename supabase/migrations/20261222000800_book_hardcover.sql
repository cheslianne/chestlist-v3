-- ADR-066: which Hardcover book this is, and its cover, for books Open Library doesn't have.
-- Only adds columns. Covers may only point at Hardcover's own picture hosts.

alter table public.books
  add column if not exists hardcover_id integer
    constraint books_hardcover_id_check check (hardcover_id is null or hardcover_id > 0),
  add column if not exists cover_url text
    constraint books_cover_url_check check (
      cover_url is null
      or cover_url ~ '^https://(assets\.hardcover\.app|storage\.googleapis\.com/hardcover)/[A-Za-z0-9_./%-]{1,240}$'
    );
