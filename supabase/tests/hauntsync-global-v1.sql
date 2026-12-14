-- Isolated PostgreSQL only. Roll back synthetic records.
begin;
insert into auth.users(id,email) values
 ('10000000-0000-0000-0000-000000000001','hauntsync-test-a@example.invalid'),
 ('10000000-0000-0000-0000-000000000002','hauntsync-test-b@example.invalid');
set local role service_role;
do $$
declare a uuid:='10000000-0000-0000-0000-000000000001'; b uuid:='10000000-0000-0000-0000-000000000002'; sid uuid;
begin
 if not public.hs_issue_ticket(a,'Test system',repeat('a',64)) then raise exception 'issue failed'; end if;
 sid:=public.hs_consume_ticket(repeat('a',64),repeat('b',64));
 if sid is null then raise exception 'pair failed'; end if;
 if public.hs_consume_ticket(repeat('a',64),repeat('c',64)) is not null then raise exception 'ticket reused'; end if;
 if public.hs_consume_ticket(repeat('a',64),repeat('b',64)) is distinct from sid then raise exception 'retry failed'; end if;
 if public.hs_heartbeat(sid,repeat('c',64),'0.5.7',true,true) then raise exception 'bad credential accepted'; end if;
 if not public.hs_heartbeat(sid,repeat('b',64),'0.5.7',true,false) then raise exception 'heartbeat failed'; end if;
 if public.hs_revoke_system(b,sid) then raise exception 'cross owner revoke'; end if;
 if not public.hs_issue_ticket(a,'Expired',repeat('d',64)) then raise exception 'issue expired fixture failed'; end if;
 update public.hs_pair_tickets set expires_at=now()-interval '1 second' where code_hash=repeat('d',64);
 if public.hs_consume_ticket(repeat('d',64),repeat('e',64)) is not null then raise exception 'expired ticket accepted'; end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000002"}',true);
do $$ begin
 if (select count(*) from public.hs_systems) <> 0 then raise exception 'other owner leaked'; end if;
 if has_table_privilege(current_user,'public.hs_system_credentials','SELECT') or has_table_privilege(current_user,'public.hs_pair_tickets','SELECT') then raise exception 'secrets exposed'; end if;
 if has_table_privilege(current_user,'public.hs_systems','UPDATE') or has_table_privilege(current_user,'public.hs_systems','INSERT') then raise exception 'browser can spoof system'; end if;
 if has_function_privilege(current_user,'public.hs_heartbeat(uuid,text,text,boolean,boolean)','EXECUTE') then raise exception 'browser can forge heartbeat'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000001"}',true);
do $$ begin
 if (select count(*) from public.hs_systems where last_seen_at is not null and p4_link and not director_link) <> 1 then raise exception 'owner telemetry missing'; end if;
end $$;
reset role;
set local role anon;
do $$ begin
 if has_table_privilege(current_user,'public.hs_systems','SELECT') or has_function_privilege(current_user,'public.hs_consume_ticket(text,text)','EXECUTE') then raise exception 'anonymous database access'; end if;
end $$;
reset role;
set local role service_role;
do $$ declare sid uuid; begin
 select id into sid from public.hs_systems where owner_id='10000000-0000-0000-0000-000000000001';
 if not public.hs_revoke_system('10000000-0000-0000-0000-000000000001',sid) then raise exception 'revocation failed'; end if;
 if public.hs_heartbeat(sid,repeat('b',64),'0.5.7',true,true) then raise exception 'revoked credential accepted'; end if;
end $$;
reset role;
rollback;
select 'PASS: pairing, retry, credential rejection, expiry, owner isolation, revocation';
