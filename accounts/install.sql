-- Private, operator and trusted-worker use only. Do not expose via PostgREST.
create schema ascend_accounts;
revoke all on schema ascend_accounts from public,anon,authenticated;
create table ascend_accounts.logins (
 owner_id uuid not null references auth.users(id),
 portal text not null check(portal ~ '^https://[a-z0-9.-]+$'),
 tenant text not null check(tenant ~ '^[A-Za-z0-9_-]{1,150}$'),
 ref uuid unique not null default gen_random_uuid(),
 secret_id uuid unique not null,
 state text not null default 'staged' check(state in ('staged','requested','pending','verified','review')),
 changed timestamptz not null default now(),
 primary key(owner_id,portal,tenant)
);
alter table ascend_accounts.logins enable row level security;
revoke all on ascend_accounts.logins from public,anon,authenticated;

-- Reserve once, including across workers. Create the secret inside the database,
-- with no password in the SQL statement. A stopped request cannot create a second.
create function ascend_accounts.reserve(person uuid, site text, realm text, mailbox text) returns uuid
language plpgsql security invoker set search_path=pg_catalog as $$
declare handle uuid; stored uuid;
begin
 if not exists(select 1 from public.members m join auth.users u on u.id=m.id
    join public.pipeline p on p.id=1 where m.id=person and u.deleted_at is null
     and (u.banned_until is null or u.banned_until<now()) and u.email_confirmed_at is not null
     and lower(p.data->>'applicationEmail')=mailbox) then raise exception 'account unavailable'; end if;
 perform pg_advisory_xact_lock(hashtextextended(person::text || site || realm,0));
 if exists(select 1 from ascend_accounts.logins where owner_id=person and portal=site and tenant=realm)
 then raise exception 'account already reserved'; end if;
 handle:=gen_random_uuid();
 stored:=vault.create_secret(jsonb_build_object('owner',person,'portal',site,'tenant',realm,'ref',handle,
   'email',mailbox,'password',substr(replace(gen_random_uuid()::text,'-',''),1,18)||'K9!r'||substr(gen_random_uuid()::text,1,6))::text);
 insert into ascend_accounts.logins(owner_id,portal,tenant,ref,secret_id) values(person,site,realm,handle,stored);
 return handle;
end $$;
revoke all on function ascend_accounts.reserve(uuid,text,text,text) from public,anon,authenticated;
