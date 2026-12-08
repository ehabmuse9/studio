-- 034: the studio's own media bucket.
--
-- Shot images cannot live in the voice bucket: storage rejects image/png there
-- (415 invalid_mime_type), and the assemble fetches every shot's bytes from
-- storage before it can render. assets.storage_path points at an object in
-- this bucket, which is what the worker reads.
--
-- Idempotent: safe to re-apply.

insert into storage.buckets (id, name, public)
values ('media', 'media', false)
on conflict (id) do nothing;

drop policy if exists "studio media read" on storage.objects;
create policy "studio media read" on storage.objects
  for select to authenticated
  using (bucket_id = 'media');

drop policy if exists "studio media write" on storage.objects;
create policy "studio media write" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'media');
