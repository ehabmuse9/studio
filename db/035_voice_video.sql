-- 035: the voice bucket must accept the assembled video.
--
-- 020 pinned the bucket's allowed_mime_types to audio only, so the worker's
-- final upload of the rendered MP4 was rejected with invalid_mime_type and
-- every assemble ended in "HTTPError: HTTP Error 400: Bad Request". The final
-- video is stored next to its take (voice/<dir>/<take>-final.mp4), so the
-- bucket needs the video types as well as the audio ones.
--
-- Idempotent: it sets the whole list, so re-running 020 then 035 lands the same.
update storage.buckets
   set allowed_mime_types = array[
         'audio/wav','audio/x-wav','audio/mpeg','audio/mp3',
         'audio/mp4','audio/x-m4a','audio/m4a','audio/ogg',
         'audio/webm','audio/aac',
         'video/mp4','video/quicktime'
       ]
 where id = 'voice';
