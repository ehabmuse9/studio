-- 036: the owner must be able to read every object in the voice bucket.
--
-- 020 keys reads to storage.objects.owner = auth.uid(). The worker uploads the
-- rendered MP4 with the service role, so that object has no owner and the
-- studio could not read back its own finished video (signed URL 404, download
-- 400). The bucket is private and the studio is single-account, so the owner
-- reads the whole bucket; the take uploads keep their owner-scoped write policy.
drop policy if exists voice_obj_read on storage.objects;
create policy voice_obj_read on storage.objects for select to authenticated
  using (bucket_id = 'voice' and public.is_owner());
