-- 032: record which planner produced an edit plan
-- 'rules' = the deterministic fallback (pause split + cycling elements)
-- 'agent' = the planning pass that reads the transcript and decides element + intent per line
alter table public.edit_plans add column if not exists planner text not null default 'rules';
alter table public.edit_plans drop constraint if exists edit_plans_planner_check;
alter table public.edit_plans add constraint edit_plans_planner_check
  check (planner in ('rules','agent'));
