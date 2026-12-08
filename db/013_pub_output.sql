-- 013: attach a rendered production output to a publishing request
drop function if exists public.create_publishing_request(uuid, text, text);
create or replace function public.create_publishing_request(
    p_project uuid, p_caption text default '', p_mode text default 'upload', p_output uuid default null)
returns public.publishing_requests language plpgsql security definer set search_path = public as $fn$
declare r public.publishing_requests;
begin
  if p_project is null then raise exception 'project is required'; end if;
  if p_mode not in ('upload','direct') then raise exception 'unknown publish mode %', p_mode; end if;
  if not public.has_perm('request_publish', p_project) then
    raise exception 'not allowed to create a request for this project';
  end if;
  if p_output is not null and not exists (
           select 1 from public.production_outputs o where o.id = p_output and o.project_id = p_project) then
    raise exception 'that output does not belong to this project';
  end if;
  insert into public.publishing_requests (project_id, caption, publish_mode, status, production_output_id)
  values (p_project, coalesce(p_caption,''), p_mode, 'draft', p_output)
  returning * into r;
  perform public.log_audit('publish_draft_created','publishing_requests',r.id::text,'ok',
        jsonb_build_object('project',p_project,'mode',p_mode,'output',p_output));
  return r;
end $fn$;
revoke all on function public.create_publishing_request(uuid, text, text, uuid) from public;
grant execute on function public.create_publishing_request(uuid, text, text, uuid) to authenticated;
