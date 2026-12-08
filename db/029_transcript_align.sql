-- 029: where a transcript came from, and what the recogniser actually heard.
-- The script-aligned transcript is the one the site shows; transcript_raw keeps the
-- recogniser's own words so any line can be checked against the audio. Additive only.

alter table public.voice_takes add column if not exists transcript_raw text;
alter table public.voice_takes add column if not exists transcript_source text not null default 'asr';
alter table public.voice_takes add column if not exists align_stats jsonb not null default '{}'::jsonb;
alter table public.voice_takes add column if not exists words_raw jsonb not null default '[]'::jsonb;

do $do$
begin
  if not exists (select 1 from pg_constraint where conname = 'voice_takes_transcript_source_check') then
    alter table public.voice_takes
      add constraint voice_takes_transcript_source_check
      check (transcript_source in ('asr','script'));
  end if;
end
$do$;

comment on column public.voice_takes.transcript is 'shown text: script spelling when transcript_source = script';
comment on column public.voice_takes.transcript_raw is 'what faster-whisper heard, untouched';
comment on column public.voice_takes.align_stats is 'matched / fixed / coverage of the script alignment';
