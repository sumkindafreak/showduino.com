-- W77: a user may only set avatar_url to their own stored avatar (or NULL).
-- Client-side checks can be bypassed by a direct profiles update, so enforce
-- it in the database. The stored URL shape is the Supabase Storage public URL:
--   %/storage/v1/object/public/hauntsync-avatars/<uid>/avatar-<uuid>.(jpg|png|webp)
-- where <uid> is the profile row id. NULL (no avatar) is always allowed.
-- TEST LOCALLY FIRST: psql against the isolated DB in tools/db-test-local.sh
-- (add a check to supabase/tests/ — attempt to set another user's avatar URL
-- and an external URL, both must fail). Do NOT apply live untested.
create or replace function public.validate_avatar_url()
returns trigger
language plpgsql
as $$
begin
  if new.avatar_url is null then
    return new;
  end if;
  if new.avatar_url ~ ('^https?://[^/]+/storage/v1/object/public/hauntsync-avatars/'
    || new.id::text
    || '/avatar-[0-9a-f-]+\.(jpg|png|webp)$') then
    return new;
  end if;
  raise exception 'avatar_url must point at the user''s own stored avatar';
end;
$$;

drop trigger if exists profiles_avatar_url_guard on public.profiles;
create trigger profiles_avatar_url_guard
  before insert or update of avatar_url on public.profiles
  for each row execute function public.validate_avatar_url();
