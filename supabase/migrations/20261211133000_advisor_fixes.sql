-- Follow-up from the Supabase security advisor:
-- no SECURITY DEFINER function stays callable over the public API.

-- 1. is_admin() moves to a schema the API does not expose. Policies still
--    call it, so the client roles keep usage and execute on it.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated;

alter function public.is_admin() set schema private;
revoke execute on function private.is_admin() from public;
grant execute on function private.is_admin() to anon, authenticated;
-- Policies reference it by OID and follow it; the two trigger functions that
-- call it by name are redefined to use the new schema.
create or replace function public.comments_edit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() = old.user_id and not private.is_admin() then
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

create or replace function public.comments_trust() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'approved' and old.status <> 'approved'
     and (auth.uid() is null or private.is_admin()) then
    update public.profiles set is_trusted = true
     where id = new.user_id and not is_trusted;
  end if;
  return null;
end $$;

-- 2. get_post_stats() runs as the caller. Readers may "see" likes, but the
--    policy only ever returns their own (none for signed-out readers).
grant select on public.likes to anon;
drop policy likes_read_own on public.likes;
create policy likes_read_own on public.likes for select to anon, authenticated
  using (user_id = (select auth.uid()));

alter function public.get_post_stats(text) security invoker;
