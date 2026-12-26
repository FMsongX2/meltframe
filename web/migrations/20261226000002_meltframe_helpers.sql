-- MELTFRAME helper views and functions (additive migration; never edits migration 001).

-- Authenticated caller id verified from the backend bearer JWT.
create or replace function public.whoami()
returns text
language sql
stable
set search_path = public
as $$
  select auth.uid();
$$;

revoke execute on function public.whoami() from public, anon;
grant execute on function public.whoami() to authenticated;

-- Public aggregate reaction counts without exposing individual user_id rows.
create or replace view public.melt_reaction_counts
with (security_invoker = false)
as
  select
    r.melt_id,
    r.reaction,
    count(*)::integer as count
  from public.melt_reactions r
  join public.melts m on m.id = r.melt_id
  where m.visibility = 'public'
  group by r.melt_id, r.reaction;

grant select on public.melt_reaction_counts to anon, authenticated;

-- Lists public melts belonging to the same ltree remix subtree (bounded to 50 rows).
create or replace function public.list_remix_family(p_root_lineage text)
returns table (
  id uuid,
  parent_id uuid,
  lineage extensions.ltree,
  title text,
  material text,
  recipe_hash bytea,
  final_state_hash bytea,
  published_at timestamptz
)
language sql
stable
security invoker
set search_path = public, extensions
as $$
  select
    m.id,
    m.parent_id,
    m.lineage,
    m.title,
    m.material,
    m.recipe_hash,
    m.final_state_hash,
    m.published_at
  from public.melts m
  where m.visibility = 'public'
    and m.lineage <@ p_root_lineage::extensions.ltree
  order by nlevel(m.lineage) asc, m.published_at asc nulls last, m.id asc
  limit 50;
$$;

revoke execute on function public.list_remix_family(text) from public;
grant execute on function public.list_remix_family(text) to anon, authenticated;
