-- 036: الحذف محتاج صلاحية حقيقية.
-- الجداول دي عليها RLS ومفيهاش أي سياسة delete، فكل حذف كان بيتم رفضه بصمت
-- (PostgREST بيرجع 200 وفاضي، والصف بيفضل مكانه). المالك بس، زي projects_delete في 009.
begin;

drop policy if exists ideas_delete on public.ideas;
create policy ideas_delete on public.ideas for delete to authenticated using (public.is_owner());

drop policy if exists script_versions_delete on public.script_versions;
create policy script_versions_delete on public.script_versions for delete to authenticated using (public.is_owner());

drop policy if exists scenes_delete on public.scenes;
create policy scenes_delete on public.scenes for delete to authenticated using (public.is_owner());

drop policy if exists outputs_delete on public.production_outputs;
create policy outputs_delete on public.production_outputs for delete to authenticated using (public.is_owner());

drop policy if exists assets_delete on public.assets;
create policy assets_delete on public.assets for delete to authenticated using (public.is_owner());

commit;
