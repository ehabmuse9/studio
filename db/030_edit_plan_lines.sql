-- 030: the edit plan as lines he can read and delete, one row per decision.
-- Each line carries its own time range in seconds, the element it wants, and the word
-- being spoken at that moment, so a line can be found by the words he remembers saying.

alter table public.edit_plans add column if not exists lines jsonb not null default '[]'::jsonb;

comment on column public.edit_plans.lines is 'one row per edit decision: n, start, end, kind, anchor word, text';
