-- Only the trusted operator can enqueue an approved action. The cron role
-- cannot enumerate accounts, pick a destination, enqueue or renew work.
create role ascend_task_runtime nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls connection limit 3;
alter role ascend_task_runtime set statement_timeout='5s';
alter role ascend_task_runtime set lock_timeout='2s';
alter role ascend_task_runtime set search_path to pg_catalog;
create table ascend_accounts.tasks (
 id uuid primary key default gen_random_uuid(),
 person uuid not null references auth.users(id),
 mode text not null check(mode in ('rehearse','register','login')),
 ref uuid references ascend_accounts.logins(ref),
 home text, terms text, sender text, subject text,
 approved timestamptz not null default now(),
 expires timestamptz not null default now()+interval '7 minutes',
 started timestamptz, handed timestamptz, finished timestamptz,
 state text not null default 'queued' check(state in ('queued','running','expired','blocked','verified',
   'setup','storage','registration','email','activation','home','form','challenge','login','identity','shutdown')),
 check(expires>approved and expires<=approved+interval '10 minutes'),
 check(case when mode='rehearse' then ref is null and home is null
   else ref is not null and home is not null end),
 check(mode<>'register' or (terms is not null and sender is not null and subject is not null))
);
alter table ascend_accounts.tasks enable row level security;
revoke all on ascend_accounts.tasks from public,anon,authenticated,ascend_task_runtime;
create unique index one_task_per_owner on ascend_accounts.tasks(person) where finished is null;

create function ascend_accounts.take_task(who uuid, mailbox text) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare t ascend_accounts.tasks; a ascend_accounts.logins;
begin
 update ascend_accounts.tasks set finished=now(),state='expired'
 where person=who and finished is null and expires<=now();
 select * into t from ascend_accounts.tasks where person=who and finished is null
   and approved<=now() and state='queued' for update skip locked;
 if not found then return null; end if;
 select * into a from ascend_accounts.logins where owner_id=who and ref=t.ref for update;
 if t.expires<=now()+interval '125 seconds' or not exists(
    select 1 from public.members m join auth.users u on u.id=m.id join public.pipeline p on p.id=1
    where u.id=who and u.deleted_at is null and (u.banned_until is null or u.banned_until<now())
      and u.email_confirmed_at is not null and lower(p.data->>'applicationEmail')=mailbox)
    or (t.mode<>'rehearse' and (a.ref is null or a.state<>(case when t.mode='login' then 'verified' else 'staged' end)
       or t.home<>a.portal||'/en-US/'||a.tenant)) then
    update ascend_accounts.tasks set finished=now(),state='blocked' where id=t.id;
    return null;
 end if;
 update ascend_accounts.tasks set started=now(),state='running' where id=t.id;
 return jsonb_build_object('id',t.id,'mode',t.mode,'home',t.home,'ref',t.ref,'portal',a.portal,
    'tenant',a.tenant,'terms',t.terms,'sender',t.sender,'subject',t.subject);
end $$;

create function ascend_accounts.task_entry(who uuid, mailbox text, task uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare t ascend_accounts.tasks; a ascend_accounts.logins; item jsonb;
begin
 update ascend_accounts.tasks set handed=now() where person=who and id=task and state='running'
   and mode<>'rehearse' and handed is null and expires>now() and started>now()-interval '100 seconds'
   and exists(select 1 from public.members m join auth.users u on u.id=m.id join public.pipeline p on p.id=1
    where u.id=who and u.deleted_at is null and (u.banned_until is null or u.banned_until<now())
    and u.email_confirmed_at is not null and lower(p.data->>'applicationEmail')=mailbox)
 returning * into t;
 if not found then return null; end if;
 select * into a from ascend_accounts.logins where ref=t.ref and owner_id=who for update;
 if a.ref is null or a.state<>(case when t.mode='login' then 'verified' else 'staged' end) or
    t.home<>a.portal||'/en-US/'||a.tenant then return null; end if;
 select decrypted_secret::jsonb into item from vault.decrypted_secrets where id=a.secret_id;
 if not coalesce(item @> jsonb_build_object('owner',who,'portal',a.portal,'tenant',a.tenant,
    'ref',a.ref,'email',mailbox),false) then return null; end if;
 if t.mode='register' then
    update ascend_accounts.logins set state='requested',changed=now() where ref=t.ref;
 end if;
 return item;
end $$;

create function ascend_accounts.end_task(who uuid,task uuid,outcome text) returns boolean
language plpgsql security definer set search_path=pg_catalog as $$
declare t ascend_accounts.tasks;
begin
 update ascend_accounts.tasks set state=outcome, finished=now() where person=who and id=task and state='running'
  and outcome not in ('running','queued') and expires>now()
  and (outcome<>'verified' or mode='rehearse' or handed is not null) returning * into t;
 if not found then return false; end if;
 if t.mode='register' and t.handed is not null then
   update ascend_accounts.logins set state=case when outcome='verified' then 'verified' else 'review' end,
    changed=now() where owner_id=who and ref=t.ref and state='requested';
   if not found then raise exception 'state'; end if;
 end if;
 return true;
end $$;
revoke all on function ascend_accounts.take_task(uuid,text),ascend_accounts.task_entry(uuid,text,uuid),
 ascend_accounts.end_task(uuid,uuid,text) from public,anon,authenticated;
grant usage on schema ascend_accounts to ascend_task_runtime;
grant execute on function ascend_accounts.take_task(uuid,text),ascend_accounts.task_entry(uuid,text,uuid),
 ascend_accounts.end_task(uuid,uuid,text) to ascend_task_runtime;
