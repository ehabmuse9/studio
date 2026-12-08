-- 033: the plan stores its own shot list, so the worker and the site read one source
-- a shot groups consecutive lines into a 2-4s on-screen unit; the line keeps the anchor word
alter table public.edit_plans add column if not exists shots jsonb;
