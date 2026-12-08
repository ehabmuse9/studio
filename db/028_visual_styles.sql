-- 028: visual identity styles, first class records the studio can select.
-- Additive only: new tables, no change to existing ones.
create table if not exists public.visual_styles (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name_ar text not null,
  name_en text not null,
  summary_ar text,
  spec jsonb not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.visual_styles enable row level security;
drop policy if exists visual_styles_all on public.visual_styles;
create policy visual_styles_all on public.visual_styles for all using (true) with check (true);
grant select, insert, update, delete on public.visual_styles to anon, authenticated;

-- one project can carry more than one style on the same video
create table if not exists public.project_styles (
  project_id uuid not null references public.projects(id) on delete cascade,
  style_id uuid not null references public.visual_styles(id) on delete cascade,
  position int not null default 0,
  created_at timestamptz not null default now(),
  primary key (project_id, style_id)
);
alter table public.project_styles enable row level security;
drop policy if exists project_styles_all on public.project_styles;
create policy project_styles_all on public.project_styles for all using (true) with check (true);
grant select, insert, update, delete on public.project_styles to anon, authenticated;

insert into public.visual_styles (slug, name_ar, name_en, summary_ar, spec) values (
 'egyptian-street-documentary',
 'المدرسة المصرية — شارع وثائقي',
 'Egyptian Street Documentary',
 'مصري في الشخصية، عالمي في التصوير: مصدر ضوء واحد دافي، أسود غامق، بيج ورقي، برتقالي محروق كلمسة جرافيك بس.',
 $vi${
 "id": "egyptian-street-documentary",
 "version": "1.0",
 "status": "approved_direction (relayed to me by main; his own message not in my record)",
 "accent_rule": {
  "rule": "burnt_orange_is_graphic_only",
  "allowed": [
   "subtitles",
   "highlighted_words",
   "labels",
   "ui"
  ],
  "forbidden": [
   "cinematic_grade",
   "image_tint",
   "hdr_glow"
  ],
  "source": "main's relay of his message (Telegram 78744912), 8 Dec 14:49"
 },
 "palette": {
  "charcoal_warm": "#12100E",
  "charcoal_lifted": "#1B1815",
  "umber": "#2A241F",
  "warm_beige": "#D9C3A5",
  "skin_beige": "#E8CDB0",
  "burnt_orange": "#B4531F",
  "burnt_orange_light": "#D2703A",
  "dust": "#A89478",
  "muted_olive": "#4A4A3C",
  "paper": "#EFE6D6"
 },
 "palette_rules": {
  "skin_lit_range": [
   "#E8CDB0",
   "#C79A78"
  ],
  "white": "#EFE6D6",
  "black": "#12100E",
  "forbidden": [
   "teal_and_orange_grade",
   "hdr",
   "neon",
   "saturation_above_110",
   "pure_white",
   "pure_black"
  ]
 },
 "typography": {
  "arabic": {
   "primary": "Alexandria",
   "secondary": "IBM Plex Sans Arabic",
   "fallback": [
    "Noto Kufi Arabic",
    "Cairo"
   ]
  },
  "latin": {
   "primary": "Inter",
   "secondary": "IBM Plex Sans"
  },
  "sizes_1080x1920": {
   "subtitle_px": [
    46,
    52
   ],
   "subtitle_weight": 600,
   "chapter_px": [
    30,
    34
   ],
   "lower_third_px": 40,
   "number_px": [
    64,
    80
   ],
   "line_height_arabic": 1.5,
   "line_height_latin": 1.35,
   "max_lines": 2,
   "max_chars_per_line": 32,
   "safe_margins": {
    "sides": 120,
    "bottom": 260,
    "top": 200
   }
  }
 },
 "lighting_rules": [
  "one source per frame; if you cannot name it the frame is wrong",
  "faces 30-45 degrees off axis; outdoors shoot into the sun",
  "let 40-60 percent of the frame fall to #12100E",
  "light must die somewhere; keep a visible falloff edge, no flat fill",
  "put the practical in frame when there is one",
  "dust and haze only where a beam exists",
  "shadow fill, if any, is warm #2A241F, never blue",
  "lit skin between #E8CDB0 and #C79A78",
  "protect skin highlights, let the sky blow",
  "contrast up, saturation down 10 percent, warmth in highlights only"
 ],
 "modes": {
  "street": {
   "lens": "35mm",
   "height": "eye level or 5cm low",
   "default_shot": "medium close-up",
   "light": "one motivated warm source 30-45 deg off axis",
   "grade": "+contrast, -10% saturation, warm highlights",
   "not": [
    "news desk",
    "classroom",
    "ring light",
    "bookshelf influencer setup"
   ]
  },
  "documentary": {
   "lens": "24mm establish / 50mm detail",
   "height": "eye level",
   "movement": "slow motivated push or drift",
   "light": "atmospheric directional, practicals in frame",
   "grade": "deeper, warm-neutral, never blue-teal",
   "not": [
    "stock montage",
    "decorative props"
   ]
  }
 },
 "camera_presets": [
  {
   "id": 1,
   "name": "street_hook",
   "lens": "35mm",
   "height": "eye level",
   "movement": "locked, subject enters",
   "use": "first 3s"
  },
  {
   "id": 2,
   "name": "confession_close",
   "lens": "50mm",
   "height": "5cm below eye",
   "movement": "locked",
   "use": "the turn"
  },
  {
   "id": 3,
   "name": "push_reveal",
   "lens": "24mm",
   "height": "eye level",
   "movement": "push in 5% over 5s",
   "use": "reveal"
  },
  {
   "id": 4,
   "name": "evidence_insert",
   "lens": "50-85mm",
   "height": "desk level",
   "movement": "locked",
   "use": "hands, paper, maps"
  },
  {
   "id": 5,
   "name": "corridor_walk",
   "lens": "24mm",
   "height": "chest",
   "movement": "drift with subject",
   "use": "street or alley"
  },
  {
   "id": 6,
   "name": "overhead_map",
   "lens": "35mm",
   "height": "90 deg top",
   "movement": "slow drift",
   "use": "geography"
  },
  {
   "id": 7,
   "name": "detail_breath",
   "lens": "85mm",
   "height": "subject",
   "movement": "locked",
   "use": "eyes, texture"
  },
  {
   "id": 8,
   "name": "exit_frame",
   "lens": "35mm",
   "height": "eye level",
   "movement": "subject exits, 1s hold",
   "use": "close"
  }
 ],
 "muse_master_prompt": "[SUBJECT] one person, Egyptian, natural skin texture, specific clothing\n[ACTION] one clear action, mid-motion or settled, no complex interaction\n[ENVIRONMENT] a real specific place with 2-3 physical details that prove it\n[LIGHT] single motivated source from the left, warm 3200-4000K, deep falloff into #12100E, dust in the beam\n[LENS] 35mm medium, vertical 1080x1920, eye level, subject on right third\n[TEXTURE] real fabric weave, skin pores, dust, paper grain; muted saturation; highlights #D9C3A5\n[NEGATIVE] no teal-and-orange grade, no HDR, no plastic skin, no text, no generic stock look, no extra people",
 "face_lock": "Use the attached face reference as the identity. Keep facial structure, age, beard line and skin tone identical. Do not beautify, do not change age, do not generate a different person.",
 "flow_master_prompt": "Animate this still. Camera: slow push in 5%, constant speed, no shake.\nSubject: breathing, one blink, slight head turn, fabric settling. Keep the face identical.\nEnvironment: dust drifting through the light beam, cloth moving slightly.\nLight: keep direction and colour; do not relight, do not brighten shadows.\nDuration 4-6s. No morphing, no extra limbs, no scene change, no text.",
 "flow_rules": [
  "one motion idea per clip",
  "if the camera moves the subject stays still",
  "never animate two people interacting",
  "reject waxy skin, drifting eyes or warped background"
 ],
 "subtitles": {
  "primary": "#EFE6D6",
  "accent": "#B4531F",
  "backing": "#12100E at 70% with 8px blur when busy",
  "animation": "one 120ms rise or fade per line, nothing per word",
  "position": "bottom 260px, centred, fixed"
 },
 "motion_graphics": {
  "allowed": [
   "animated map",
   "timeline",
   "diagram (max 3 elements)",
   "label pointing at a real object"
  ],
  "forbidden": [
   "glitch",
   "random animation",
   "spinning logo",
   "kinetic type storm",
   "particle bursts"
  ],
  "palette": "paper lines on charcoal, burnt orange for the active element"
 },
 "sound": {
  "voice_dominant": true,
  "music_under_speech_lufs": [
   -22,
   -18
  ],
  "ambience": "real per location",
  "foley": "meaningful actions only",
  "silence": "allowed, use on the reveal"
 },
 "checklist": [
  "one identifiable light source and shadows doing work",
  "palette inside charcoal/beige/orange/muted environment",
  "skin between #E8CDB0 and #C79A78 in lit areas",
  "no teal-orange grade, no HDR halo, no plastic skin",
  "real texture visible at 100%",
  "face identical to reference, same age, same beard line",
  "framing matches a preset, depth from geometry not bokeh",
  "graphics are map, timeline, diagram or label only",
  "subtitles 2 lines max, one accent word, fixed position",
  "could it be mistaken for generic AI? then it fails"
 ],
 "name_ar": "المدرسة المصرية — شارع وثائقي",
 "name_en": "Egyptian Street Documentary"
}$vi$::jsonb
) on conflict (slug) do nothing;
