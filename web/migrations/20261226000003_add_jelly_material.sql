-- Expand melts material check to include 'jelly' and add deterministic course selection.
-- Constant defaults ensure safe deployment on populated cloud tables (Amplify Gen 3 rule 7).

alter table public.melts
  drop constraint if exists melts_material_check;

alter table public.melts
  add constraint melts_material_check
  check (material in ('water', 'honey', 'mercury', 'oil_paint', 'molten_glass', 'jelly'));

alter table public.melts
  add column if not exists course text not null default 'shelf'
  check (course in ('shelf', 'cascade', 'plinko'));
