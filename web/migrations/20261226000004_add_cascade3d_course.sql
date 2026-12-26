-- Allow 'cascade3d' (true 3D volumetric Golden Cascade) in public.melts.course.

alter table public.melts
  drop constraint if exists melts_course_check;

alter table public.melts
  add constraint melts_course_check
  check (course in ('shelf', 'cascade', 'plinko', 'cascade3d'));
