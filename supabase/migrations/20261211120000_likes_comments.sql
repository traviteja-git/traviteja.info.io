-- Likes and comments for traviteja.com blog posts.
--
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste this
-- whole file -> Run, then do the same with 20261211133000_advisor_fixes.sql.
-- It is safe to keep in this public repo: it holds no keys.
--
-- Security model: the static site talks to Supabase directly with the
-- publishable key, so Row Level Security, column grants and triggers below are
-- the whole security model. The browser can only:
--   * read post counters, public profile names/avatars and approved comments
--   * like/unlike as itself (anonymous or Google user)
--   * post, edit (15 min) and delete its own comments (Google users only)
-- Anything the client must not control (status, user id, counters, created_at)
-- is set by triggers.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Tables
-- ─────────────────────────────────────────────────────────────────────────────

create table public.posts (
  slug          text primary key check (slug ~ '^[a-z0-9-]{1,120}$'),
  like_count    int not null default 0,
  comment_count int not null default 0,   -- approved comments only
  created_at    timestamptz not null default now()
);

create table public.profiles (            -- only for real (non-anonymous) users
  id           uuid primary key references auth.users on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60),
  avatar_url   text,
  is_trusted   boolean not null default false,  -- new comments skip moderation
  is_banned    boolean not null default false,  -- blocks new comments
  created_at   timestamptz not null default now()
);

create table public.admins (
  user_id uuid primary key references auth.users on delete cascade
);

create table public.likes (
  post_slug  text not null references public.posts(slug) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_slug, user_id)        -- one like per user per post
);
create index likes_user_created_idx on public.likes (user_id, created_at);

create type public.comment_status as enum ('pending', 'approved', 'rejected');

create table public.comments (
  id         bigint generated always as identity primary key,
  post_slug  text not null references public.posts(slug) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  parent_id  bigint references public.comments(id) on delete cascade,
  body       text not null check (char_length(btrim(body)) between 1 and 2000),
  status     public.comment_status not null default 'pending',
  created_at timestamptz not null default now(),
  edited_at  timestamptz
);
create index comments_post_status_idx on public.comments (post_slug, status, created_at);
create index comments_user_created_idx on public.comments (user_id, created_at);
create index comments_parent_idx on public.comments (parent_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Row Level Security, grants and helpers
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.posts    enable row level security;
alter table public.profiles enable row level security;
alter table public.admins   enable row level security;   -- no policies: invisible to clients
alter table public.likes    enable row level security;
alter table public.comments enable row level security;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- Anonymous sign-ins get the `authenticated` role too; this is what stops
-- them from commenting.
create function public.is_real_user() returns boolean
language sql stable set search_path = '' as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, true) = false;
$$;

-- posts: read-only for everyone (rows are added by the slug sync or by hand)
revoke all on public.posts from anon, authenticated;
grant select on public.posts to anon, authenticated;
create policy posts_read on public.posts for select using (true);

-- admins: nothing for clients
revoke all on public.admins from anon, authenticated;

-- profiles: public sees name + avatar only; never email, trust or ban flags
revoke all on public.profiles from anon, authenticated;
grant select (id, display_name, avatar_url) on public.profiles to anon, authenticated;
grant update (display_name) on public.profiles to authenticated;
create policy profiles_read on public.profiles for select using (true);
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- likes: see, add and remove only your own
revoke all on public.likes from anon, authenticated;
grant select, delete on public.likes to authenticated;
grant insert (post_slug) on public.likes to authenticated;
create policy likes_read_own   on public.likes for select to authenticated using (user_id = (select auth.uid()));
create policy likes_insert_own on public.likes for insert to authenticated with check (user_id = (select auth.uid()));
create policy likes_delete_own on public.likes for delete to authenticated using (user_id = (select auth.uid()));

-- comments: approved are public; authors see their own pending; admins see all
revoke all on public.comments from anon, authenticated;
grant select on public.comments to anon, authenticated;
grant insert (post_slug, parent_id, body) on public.comments to authenticated;
grant update (body) on public.comments to authenticated;
grant delete on public.comments to authenticated;
create policy comments_read on public.comments for select
  using (status = 'approved' or user_id = (select auth.uid()) or (select public.is_admin()));
create policy comments_insert on public.comments for insert to authenticated
  with check (user_id = (select auth.uid()) and (select public.is_real_user()));
create policy comments_update_own on public.comments for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy comments_delete on public.comments for delete to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Triggers: profiles, counters, moderation, rate limits
-- ─────────────────────────────────────────────────────────────────────────────

-- 3a. Profile on first real sign-in (also fires when an anonymous liker links Google)
create function public.handle_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  avatar text := coalesce(new.raw_user_meta_data->>'avatar_url',
                          new.raw_user_meta_data->>'picture');
begin
  if not coalesce(new.is_anonymous, false) then
    insert into public.profiles (id, display_name, avatar_url)
    values (new.id,
            left(coalesce(nullif(btrim(new.raw_user_meta_data->>'full_name'), ''),
                          nullif(btrim(new.raw_user_meta_data->>'name'), ''),
                          'Reader'), 60),
            case when avatar ~ '^https://' then avatar end)
    on conflict (id) do nothing;
  end if;
  return new;
end $$;
create trigger on_auth_user
  after insert or update of is_anonymous, raw_user_meta_data on auth.users
  for each row execute function public.handle_user();

-- 3b. Like rate limit + counter
create function public.likes_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.likes
      where user_id = new.user_id and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Too many likes, slow down' using errcode = 'P0001';
  end if;
  new.created_at := now();
  return new;
end $$;
create trigger likes_guard before insert on public.likes
  for each row execute function public.likes_guard();

create function public.likes_count() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.posts
     set like_count = greatest(like_count + case when tg_op = 'INSERT' then 1 else -1 end, 0)
   where slug = coalesce(new.post_slug, old.post_slug);
  return null;
end $$;
create trigger likes_count after insert or delete on public.likes
  for each row execute function public.likes_count();

-- 3c. Comment guard: ban check, rate limit, reply depth, link heuristic, status
create function public.comments_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.profiles;
  links int;
begin
  select * into p from public.profiles where id = new.user_id;
  if p.id is null or p.is_banned then
    raise exception 'Not allowed to comment' using errcode = '42501';
  end if;
  if (select count(*) from public.comments
      where user_id = new.user_id and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'Too many comments, try again in a few minutes' using errcode = 'P0001';
  end if;
  if new.parent_id is not null and not exists (
       select 1 from public.comments c
        where c.id = new.parent_id and c.post_slug = new.post_slug
          and c.parent_id is null and c.status = 'approved') then
    raise exception 'Invalid reply target' using errcode = '22023';
  end if;
  new.body := btrim(new.body);
  links := (select count(*) from regexp_matches(new.body, 'https?://|www\.', 'gi'));
  new.status := case when links > 2 then 'pending'
                     when p.is_trusted then 'approved'
                     else 'pending' end;
  new.created_at := now();
  new.edited_at := null;
  return new;
end $$;
create trigger comments_guard before insert on public.comments
  for each row execute function public.comments_guard();

-- 3d. Edits by the author: 15-minute window; an edit by an untrusted user
--     (or one that adds lots of links) goes back to review.
create function public.comments_edit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() = old.user_id and not public.is_admin() then
    if old.created_at < now() - interval '15 minutes' then
      raise exception 'Edit window closed' using errcode = '42501';
    end if;
    new.body := btrim(new.body);
    new.edited_at := now();
    if not coalesce((select is_trusted from public.profiles where id = old.user_id), false)
       or (select count(*) from regexp_matches(new.body, 'https?://|www\.', 'gi')) > 2 then
      new.status := 'pending';
    end if;
  end if;
  return new;
end $$;
create trigger comments_edit before update on public.comments
  for each row execute function public.comments_edit();

-- 3e. Approved-comment counter (approve, reject, edit back to pending, delete)
create function public.comments_count() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  delta int := (case when tg_op <> 'DELETE' and new.status = 'approved' then 1 else 0 end)
             - (case when tg_op <> 'INSERT' and old.status = 'approved' then 1 else 0 end);
begin
  if delta <> 0 then
    update public.posts set comment_count = greatest(comment_count + delta, 0)
     where slug = coalesce(new.post_slug, old.post_slug);
  end if;
  return null;
end $$;
create trigger comments_count after insert or update or delete on public.comments
  for each row execute function public.comments_count();

-- 3f. "Hold the first comment, then trust": when you approve someone's
--     comment (Table Editor, or as an admin), their later comments post instantly.
create function public.comments_trust() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'approved' and old.status <> 'approved'
     and (auth.uid() is null or public.is_admin()) then
    update public.profiles set is_trusted = true
     where id = new.user_id and not is_trusted;
  end if;
  return null;
end $$;
create trigger comments_trust after update of status on public.comments
  for each row execute function public.comments_trust();

-- Trigger functions are not meant to be called over the API.
revoke execute on function public.handle_user(), public.likes_guard(), public.likes_count(),
  public.comments_guard(), public.comments_edit(), public.comments_count(),
  public.comments_trust() from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Read path: one RPC for counts, one view for comments
-- ─────────────────────────────────────────────────────────────────────────────

create function public.get_post_stats(p_slug text)
returns table (like_count int, comment_count int, liked_by_me boolean)
language sql stable security definer set search_path = '' as $$
  select p.like_count, p.comment_count,
         exists (select 1 from public.likes l
                  where l.post_slug = p.slug and l.user_id = auth.uid())
  from public.posts p where p.slug = p_slug;
$$;
grant execute on function public.get_post_stats(text) to anon, authenticated;

-- security_invoker: the view obeys the comments RLS above, so readers see
-- approved comments plus their own pending ones.
create view public.comment_feed with (security_invoker = true) as
  select c.id, c.post_slug, c.parent_id, c.body, c.status, c.created_at, c.edited_at,
         c.user_id, pr.display_name, pr.avatar_url
  from public.comments c
  join public.profiles pr on pr.id = c.user_id;
revoke all on public.comment_feed from anon, authenticated;
grant select on public.comment_feed to anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Seed the current posts (new posts are added by the
--    "Supabase maintenance" GitHub Actions workflow once its secret is set)
-- ─────────────────────────────────────────────────────────────────────────────

insert into public.posts (slug) values
  ('7-skills-to-master-ai-2026'),
  ('ai-collaboration-tips'),
  ('airflow-architecture-simplified'),
  ('airflow-installation-docker-compose'),
  ('claude-101-how-to-get-good-answers'),
  ('claude-agent-skills'),
  ('claude-api-beginners-guide'),
  ('claude-certified-architect-exam-guide'),
  ('claude-code-subagents'),
  ('handbook-airflow-champion'),
  ('how-claude-works-architecture'),
  ('make-your-repo-ai-ready'),
  ('prompt-engineering-to-agent-orchestration'),
  ('solving-data-pipeline-challenges-with-airflow'),
  ('what-is-claude-ai')
on conflict (slug) do nothing;

-- ─────────────────────────────────────────────────────────────────────────────
-- After your first Google sign-in on the site, make yourself an admin
-- (lets you see pending comments and delete any comment from the site):
--
--   insert into public.admins (user_id)
--   select id from auth.users where email = 'YOUR_GOOGLE_EMAIL';
--
-- Moderating in v1: Table Editor -> comments -> filter status = pending ->
-- set status to approved (the author becomes trusted) or rejected.
-- Banning: Table Editor -> profiles -> set is_banned = true.
-- ─────────────────────────────────────────────────────────────────────────────
