-- W01: 14+ age gate (Critical). Minimum signup age 14+, per docs/ACCOUNT_DELETION.md
-- ("Minimum signup age: 14+; child-access/safety work still required").
--
-- * profiles.age_confirmed_at is set ONLY by confirm_age() (security definer,
--   own row only, write-once: it never overwrites an existing timestamp).
--   No client UPDATE, no Auth user-metadata claim, and no other function writes it.
-- * can_participate() is the single server-side check: true only when the
--   caller's own profiles.age_confirmed_at is set.
-- * BEFORE INSERT triggers on creator_publications and shared_shows raise unless
--   can_participate() is true, so publishing/posting is blocked server-side even
--   for callers that never call requireAgeConfirmed() in JS (e.g. community
--   posting paths in js/cloud/hauntsync-community.js). The triggers do not touch
--   private tables: signing in, saving private cloud projects and local Studio
--   use are unaffected.
-- * Existing accounts are NOT backfilled: pre-gate accounts confirm once, on
--   next sign-in, via the account.html interstitial. Nothing is deleted.
-- Rollback: delete this file's objects in reverse order (drop triggers, drop
-- functions, drop column) — see supabase/rollback/ naming used by W005.
-- Tests: tests/w01-age-gate.test.cjs (static + service-level); run
-- tools/db-test-local.sh for the SQL tests after adding a case to supabase/tests/.
--
-- NOTE (needs live verification before applying): this migration is authored,
-- not applied. Apply only after a Supabase backup, on a Supabase branch first,
-- following the procedure already used for 20261017090100_w002_hardening.sql
-- in docs/WEBSITE_PRODUCTION_DEPLOYMENT_W002.md §3.3. Confirm the
-- creator_publications / shared_shows table names in the live schema before
-- applying; if a community-posts table other than shared_shows accepts member
-- posts, add the same trigger there at apply time.
begin;

alter table public.profiles
  add column if not exists age_confirmed_at timestamptz;

comment on column public.profiles.age_confirmed_at is
  'W01: timestamp of the 14+ age confirmation. Set only by confirm_age(); never written by clients. NULL means not confirmed.';

create or replace function public.confirm_age()
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in before confirming your age.';
  end if;
  update public.profiles
    set age_confirmed_at = coalesce(age_confirmed_at, now())
    where id = auth.uid();
  if not found then
    raise exception 'No Showduino profile exists for this account.';
  end if;
end;
$$;

create or replace function public.can_participate()
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and age_confirmed_at is not null
  );
$$;

revoke all on function public.confirm_age() from public, anon, authenticated;
revoke all on function public.can_participate() from public, anon, authenticated;
grant execute on function public.confirm_age(), public.can_participate() to authenticated;

-- Server-side publishing block. RLS policy names on creator_publications /
-- shared_shows were not relied on here (they vary by migration), so the
-- trigger is the enforcement point; a future migration may additionally add
-- can_participate() to the insert policies.
create or replace function public.enforce_age_on_publish()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_participate() then
    raise exception 'Age confirmation (14+) is required before publishing.';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_age_on_creator_publication on public.creator_publications;
create trigger enforce_age_on_creator_publication
  before insert on public.creator_publications
  for each row execute function public.enforce_age_on_publish();

drop trigger if exists enforce_age_on_shared_show on public.shared_shows;
create trigger enforce_age_on_shared_show
  before insert on public.shared_shows
  for each row execute function public.enforce_age_on_publish();

commit;
