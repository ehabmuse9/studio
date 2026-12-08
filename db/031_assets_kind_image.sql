-- 031: allow image assets so AI stills can be registered in the library
-- additive only: widens an existing check constraint, no data touched
alter table public.assets drop constraint if exists assets_kind_check;
alter table public.assets add constraint assets_kind_check
  check (kind in ('sfx','vfx','video','music','font','template','image','other'));
