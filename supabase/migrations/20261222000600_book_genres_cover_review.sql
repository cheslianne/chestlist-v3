-- ADR-065: genres, a cover and a one-sentence review on each book.
-- Only adds columns; books already saved keep everything and start with no genres.
-- The owner-only RLS on books already covers new columns.

alter table public.books
  add column if not exists genres text[] not null default '{}'
    constraint books_genres_check check (
      cardinality(genres) <= 5
      and genres <@ array[
        'romance', 'fantasy', 'sci_fi', 'mystery', 'horror', 'historical', 'young_adult', 'classics',
        'poetry', 'comics', 'self_help', 'biography', 'business', 'faith', 'study',
        'other_fiction', 'other_nonfiction'
      ]::text[]
    ),
  add column if not exists cover_id integer
    constraint books_cover_id_check check (cover_id is null or cover_id > 0),
  add column if not exists review text
    constraint books_review_check check (review is null or char_length(review) between 1 and 300);
