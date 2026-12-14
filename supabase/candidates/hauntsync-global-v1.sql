-- Candidate only. Apply in isolated PostgreSQL/Supabase before generating a migration.
-- Browser roles cannot create paired systems, write telemetry or access credential hashes.
begin;
create table public.hs_systems (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  last_seen_at timestamptz,
  firmware text check (length(firmware) <= 32),
  p4_link boolean,
  director_link boolean
);
create index hs_systems_owner on public.hs_systems(owner_id);
create table public.hs_pair_tickets (
  code_hash text primary key check (code_hash ~ '^[a-f0-9]{64}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '5 minutes',
  system_id uuid references public.hs_systems(id) on delete cascade
);
create index hs_pair_tickets_owner on public.hs_pair_tickets(owner_id,created_at);
create table public.hs_system_credentials (
  system_id uuid primary key references public.hs_systems(id) on delete cascade,
  credential_hash text unique not null check (credential_hash ~ '^[a-f0-9]{64}$')
);
alter table public.hs_systems enable row level security;
alter table public.hs_pair_tickets enable row level security;
alter table public.hs_system_credentials enable row level security;
revoke all on public.hs_systems,public.hs_pair_tickets,public.hs_system_credentials from public,anon,authenticated;
grant select on public.hs_systems to authenticated;
grant select,insert,update,delete on public.hs_systems,public.hs_pair_tickets,public.hs_system_credentials to service_role;
create policy hs_system_owner_read on public.hs_systems for select to authenticated
using (owner_id = (select auth.uid()));

-- Edge verifies the human JWT and supplies the authenticated owner, never the browser body.
create function public.hs_issue_ticket(p_owner uuid,p_name text,p_code_hash text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  -- Serialize issuance by account. Limit pending tickets; delete expired tokens.
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text,0));
  delete from public.hs_pair_tickets where owner_id=p_owner and expires_at <= now();
  if (select count(*) from public.hs_pair_tickets where owner_id=p_owner and created_at > now()-interval '1 minute') >= 5 then return false; end if;
  if (select count(*) from public.hs_pair_tickets where owner_id=p_owner and system_id is null) >= 5 then return false; end if;
  insert into public.hs_pair_tickets(owner_id,name,code_hash) values(p_owner,p_name,p_code_hash);
  return true;
end $$;

-- Device supplies a locally generated credential hash (derived server-side from its secret).
-- A retry with the SAME ticket and SAME credential can recover a lost response before expiry.
create function public.hs_consume_ticket(p_code_hash text,p_credential_hash text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare t public.hs_pair_tickets%rowtype; sid uuid;
begin
  select * into t from public.hs_pair_tickets where code_hash=p_code_hash for update;
  if not found or t.expires_at <= now() then return null; end if;
  if t.system_id is not null then
    select s.id into sid from public.hs_systems s join public.hs_system_credentials c on c.system_id=s.id
    where s.id=t.system_id and s.revoked_at is null and c.credential_hash=p_credential_hash;
    return sid;
  end if;
  insert into public.hs_systems(owner_id,name) values(t.owner_id,t.name) returning id into sid;
  insert into public.hs_system_credentials(system_id,credential_hash) values(sid,p_credential_hash);
  update public.hs_pair_tickets set system_id=sid where code_hash=p_code_hash;
  return sid;
end $$;

-- No emergency control or raw state is accepted. Link flags are gateway observations only.
create function public.hs_heartbeat(p_id uuid,p_credential_hash text,p_firmware text,p_p4_link boolean,p_director_link boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
declare s public.hs_systems%rowtype;
begin
  select * into s from public.hs_systems where id=p_id for update;
  if not found or s.revoked_at is not null then return false; end if;
  if not exists(select 1 from public.hs_system_credentials where system_id=p_id and credential_hash=p_credential_hash) then return false; end if;
  if s.last_seen_at is null or s.last_seen_at <= now()-interval '5 seconds' then
    update public.hs_systems set last_seen_at=now(),firmware=p_firmware,p4_link=p_p4_link,director_link=p_director_link where id=p_id;
  end if;
  return true;
end $$;

create function public.hs_revoke_system(p_owner uuid,p_id uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  update public.hs_systems set revoked_at=now(),p4_link=null,director_link=null
  where id=p_id and owner_id=p_owner and revoked_at is null;
  if not found then return false; end if;
  delete from public.hs_system_credentials where system_id=p_id;
  return true;
end $$;

revoke all on function public.hs_issue_ticket(uuid,text,text), public.hs_consume_ticket(text,text),
 public.hs_heartbeat(uuid,text,text,boolean,boolean),public.hs_revoke_system(uuid,uuid) from public,anon,authenticated;
grant execute on function public.hs_issue_ticket(uuid,text,text),public.hs_consume_ticket(text,text),
 public.hs_heartbeat(uuid,text,text,boolean,boolean),public.hs_revoke_system(uuid,uuid) to service_role;
commit;
