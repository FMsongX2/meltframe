-- MELTFRAME core schema: assets, melts (with ltree lineage, pgvector discovery, pgcrypto hash),
-- melt_reactions, and quota_counters.
-- Written for AWS Amplify Gen 3 managed Aurora PostgreSQL 17 and local Docker stack.

create extension if not exists "pgcrypto" with schema extensions cascade;
create extension if not exists "ltree" with schema extensions cascade;
create extension if not exists "vector" with schema extensions cascade;
create extension if not exists "pg_trgm" with schema extensions cascade;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Assets: immutable prepared images stored in S3 (foreground cutout, soft mask, clean plate, thumbnail).
create table public.assets (
  id          uuid primary key default gen_random_uuid(),
  owner_id    text not null default auth.uid() references auth."user"(id) on delete cascade,
  kind        text not null check (kind in ('source', 'foreground', 'mask', 'plate', 'thumbnail')),
  object_key  text not null unique,
  sha256      bytea,
  byte_size   bigint check (byte_size > 0),
  mime_type   text not null,
  width       integer check (width > 0),
  height      integer check (height > 0),
  visibility  text not null default 'private' check (visibility in ('private', 'public')),
  status      text not null default 'pending' check (status in ('pending', 'ready', 'rejected')),
  created_at  timestamptz not null default now(),
  check (
    status <> 'ready'
    or (
      sha256 is not null
      and octet_length(sha256) = 32
      and byte_size is not null
      and width is not null
      and height is not null
    )
  )
);

create index assets_owner_idx on public.assets (owner_id, created_at desc);
create index assets_pending_idx on public.assets (created_at) where status = 'pending';

alter table public.assets enable row level security;

create policy "assets_select_public_ready" on public.assets for select
  to anon, authenticated
  using (visibility = 'public' and status = 'ready');

create policy "assets_select_own" on public.assets for select
  to authenticated
  using ((select auth.uid()) = owner_id);

-- Asset records are finalized and promoted to ready/public exclusively by server code (service_role).
grant select (id, kind, object_key, sha256, byte_size, mime_type, width, height, visibility, status, created_at)
  on public.assets to anon, authenticated;

-- Melts: deterministic physics recipes linked to immutable prepared assets.
create table public.melts (
  id                uuid primary key default gen_random_uuid(),
  owner_id          text not null default auth.uid() references auth."user"(id) on delete cascade,
  parent_id         uuid references public.melts(id) on delete restrict,
  lineage           extensions.ltree not null unique,
  title             text not null check (char_length(title) between 1 and 100),
  visibility        text not null default 'private' check (visibility in ('private', 'unlisted', 'public')),
  allow_remix       boolean not null default true,
  foreground_id     uuid not null references public.assets(id) on delete restrict,
  mask_id           uuid not null references public.assets(id) on delete restrict,
  plate_id          uuid not null references public.assets(id) on delete restrict,
  thumbnail_id      uuid references public.assets(id) on delete set null,
  engine_version    text not null,
  material          text not null check (material in ('water', 'honey', 'mercury', 'oil_paint', 'molten_glass')),
  recipe            bytea not null check (octet_length(recipe) between 1 and 65536),
  recipe_hash       bytea generated always as (extensions.digest(recipe, 'sha256')) stored,
  final_state_hash  bytea not null check (octet_length(final_state_hash) = 32),
  embedding         extensions.vector(1024),
  embedding_model   text,
  created_at        timestamptz not null default now(),
  published_at      timestamptz,
  check (parent_id is null or parent_id <> id)
);

create index melts_owner_idx on public.melts (owner_id, created_at desc);
create index melts_parent_idx on public.melts (parent_id);
create index melts_foreground_idx on public.melts (foreground_id);
create index melts_mask_idx on public.melts (mask_id);
create index melts_plate_idx on public.melts (plate_id);
create index melts_thumbnail_idx on public.melts (thumbnail_id);
create index melts_recipe_hash_idx on public.melts (recipe_hash);
create index melts_lineage_gist_idx on public.melts using gist (lineage);
create index melts_public_recent_idx on public.melts (published_at desc, id) where visibility = 'public';
create index melts_embedding_hnsw_idx on public.melts
  using hnsw (embedding extensions.vector_cosine_ops)
  where visibility = 'public' and embedding is not null;

alter table public.melts enable row level security;

create policy "melts_select_public" on public.melts for select
  to anon, authenticated
  using (visibility = 'public');

create policy "melts_select_own" on public.melts for select
  to authenticated
  using ((select auth.uid()) = owner_id);

create policy "melts_delete_own" on public.melts for delete
  to authenticated
  using ((select auth.uid()) = owner_id);

-- Publish/remix validation runs in trusted server code (service_role) so asset ownership,
-- recipe canonicalization, and ltree lineage integrity are guaranteed atomically.
grant select (
  id, parent_id, lineage, title, visibility, allow_remix,
  foreground_id, mask_id, plate_id, thumbnail_id,
  engine_version, material, recipe, recipe_hash, final_state_hash,
  created_at, published_at
) on public.melts to anon, authenticated;
grant delete on public.melts to authenticated;

-- Melt reactions: one reaction per authenticated user per public melt.
create table public.melt_reactions (
  melt_id     uuid not null references public.melts(id) on delete cascade,
  user_id     text not null default auth.uid() references auth."user"(id) on delete cascade,
  reaction    text not null check (reaction in ('love', 'wow', 'fire')),
  created_at  timestamptz not null default now(),
  primary key (melt_id, user_id)
);

create index melt_reactions_melt_idx on public.melt_reactions (melt_id);
create index melt_reactions_user_idx on public.melt_reactions (user_id, created_at desc);

alter table public.melt_reactions enable row level security;

create policy "melt_reactions_select_own" on public.melt_reactions for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "melt_reactions_insert_own_public" on public.melt_reactions for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.melts m
      where m.id = melt_id and m.visibility = 'public'
    )
  );

create policy "melt_reactions_delete_own" on public.melt_reactions for delete
  to authenticated
  using ((select auth.uid()) = user_id);

grant select (melt_id, reaction, created_at) on public.melt_reactions to authenticated;
grant insert (melt_id, reaction) on public.melt_reactions to authenticated;
grant delete on public.melt_reactions to authenticated;

-- Fixed-window rate-limit counters: accessible only through public.consume_quota as service_role.
create table public.quota_counters (
  principal     text not null,
  operation     text not null,
  window_start  timestamptz not null,
  used          integer not null default 0 check (used >= 0),
  primary key (principal, operation, window_start)
);

alter table public.quota_counters enable row level security;

-- Atomic quota consumption helper (service_role only).
create or replace function public.consume_quota(
  p_principal text,
  p_operation text,
  p_limit integer,
  p_window interval
)
returns table (allowed boolean, used integer)
language plpgsql
volatile
set search_path = public
as $$
declare
  v_window timestamptz := date_bin(p_window, now(), timestamptz '2000-01-01 00:00:00+00');
  v_used integer;
begin
  insert into public.quota_counters as q (principal, operation, window_start, used)
  values (p_principal, p_operation, v_window, 1)
  on conflict (principal, operation, window_start)
  do update set used = q.used + 1
  where q.used < p_limit
  returning q.used into v_used;

  if found then
    return query select true, v_used;
  else
    select q.used into v_used
    from public.quota_counters q
    where q.principal = p_principal
      and q.operation = p_operation
      and q.window_start = v_window;
    return query select false, coalesce(v_used, p_limit);
  end if;
end;
$$;

revoke execute on function public.consume_quota(text, text, integer, interval) from public, anon, authenticated;

-- Similarity search helper over public melts (called by server code as service_role).
create or replace function public.match_melts(
  query_embedding extensions.vector(1024),
  query_model text,
  match_count integer default 12
)
returns table (id uuid, title text, material text, similarity double precision)
language sql
stable
set search_path = public, extensions
as $$
  select
    m.id,
    m.title,
    m.material,
    1 - (m.embedding <=> query_embedding) as similarity
  from public.melts m
  where m.visibility = 'public'
    and m.embedding is not null
    and m.embedding_model = query_model
  order by m.embedding <=> query_embedding
  limit least(greatest(match_count, 1), 50);
$$;

revoke execute on function public.match_melts(extensions.vector, text, integer) from public, anon, authenticated;
