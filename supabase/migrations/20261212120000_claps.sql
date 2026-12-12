-- Claps for blog posts (Medium style), replacing the thumbs-up like.
--
-- Run once in the Supabase dashboard (SQL Editor -> New query -> paste this
-- whole file -> Run) BEFORE the site change that uses it is deployed. Until
-- then the old thumbs-up keeps working, and after it the old thumbs-up still
-- works too, so the order only matters for the new button.
--
-- Additive only: no table, row, column, policy or function is dropped.
--   * Each existing like becomes 1 clap, so every post starts with
--     clap_count = its current like_count.
--   * A reader keeps one row per post in public.likes and can raise its
--     `claps` from 1 up to 50. Claps can only go up; "Undo" deletes the row.
--   * posts.like_count keeps counting readers who clapped (old trigger,
--     unchanged); posts.clap_count is the new total of claps.
--   * get_post_stats() stays as it is; the site now calls get_post_claps().

-- 1. Columns ------------------------------------------------------------------

alter table public.posts
  add column if not exists clap_count int not null default 0;

alter table public.likes
  add column if not exists claps smallint not null default 1;

alter table public.likes drop constraint if exists likes_claps_range;
alter table public.likes
  add constraint likes_claps_range check (claps between 1 and 50);

-- Every existing like counts as 1 clap.
update public.posts p
   set clap_count = coalesce((select sum(l.claps) from public.likes l where l.post_slug = p.slug), 0);

-- 2. Grants and policy: a reader may set claps on their own row only ----------

grant insert (post_slug, claps) on public.likes to authenticated;
grant update (claps) on public.likes to authenticated;

drop policy if exists likes_update_own on public.likes;
create policy likes_update_own on public.likes for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 3. Triggers -----------------------------------------------------------------

-- Claps only go up (undo is a delete), and nothing else on the row changes.
create or replace function public.likes_claps_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.claps < old.claps then
    raise exception 'Claps can only go up' using errcode = 'P0001';
  end if;
  new.post_slug  := old.post_slug;
  new.user_id    := old.user_id;
  new.created_at := old.created_at;
  return new;
end $$;
drop trigger if exists likes_claps_guard on public.likes;
create trigger likes_claps_guard before update on public.likes
  for each row execute function public.likes_claps_guard();

-- Keeps posts.clap_count in step on insert, update and delete.
create or replace function public.likes_claps_count() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  delta int := (case when tg_op <> 'DELETE' then new.claps else 0 end)
             - (case when tg_op <> 'INSERT' then old.claps else 0 end);
begin
  if delta <> 0 then
    update public.posts
       set clap_count = greatest(clap_count + delta, 0)
     where slug = coalesce(new.post_slug, old.post_slug);
  end if;
  return null;
end $$;
drop trigger if exists likes_claps_count on public.likes;
create trigger likes_claps_count after insert or delete or update of claps on public.likes
  for each row execute function public.likes_claps_count();

-- Trigger functions are not meant to be called over the API.
revoke execute on function public.likes_claps_guard(), public.likes_claps_count()
  from public, anon, authenticated;

-- 4. Read API -----------------------------------------------------------------

-- Runs as the caller: likes_read_own only ever returns the caller's own row,
-- so my_claps is 0 for signed-out readers.
create or replace function public.get_post_claps(p_slug text)
returns table (clap_count int, comment_count int, my_claps int)
language sql stable security invoker set search_path = '' as $$
  select p.clap_count,
         p.comment_count,
         coalesce((select l.claps::int from public.likes l
                    where l.post_slug = p.slug and l.user_id = (select auth.uid())), 0)
    from public.posts p
   where p.slug = p_slug;
$$;
grant execute on function public.get_post_claps(text) to anon, authenticated;
