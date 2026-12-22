-- ADR-063: a project can name the goal it serves, so its progress shows on that goal.
-- Optional link; deleting the goal just unlinks the project. The server also checks
-- that the goal belongs to the same user before saving the link.
-- The existing owner-only RLS on projects covers the new column.

alter table public.projects
  add column if not exists goal_id uuid references public.life_goals(id) on delete set null;

create index if not exists idx_projects_goal on public.projects (goal_id) where goal_id is not null;
