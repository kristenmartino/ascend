-- Apply once in the same transaction as schema.sql. Activation is separate.
create table application_review.policy (
 singleton boolean primary key default true check(singleton), enabled boolean not null default false
);
insert into application_review.policy default values;
-- Administrative scope only. Inclusion permits private drafting, never a send.
create table application_review.scope (
 owner_id text not null,job_id text not null,posting text not null,
 contact jsonb not null,form jsonb not null,primary key(owner_id,job_id),unique(owner_id,posting)
);
create function application_review.checked(member uuid,sid uuid,job_key text,expected bigint)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare d jsonb; t jsonb; cfg application_review.scope; enabled_now boolean; login text; recent boolean; generation uuid;
begin
 select u.email, s.created_at between statement_timestamp()-interval '30 minutes' and statement_timestamp()
 into strict login,recent from auth.users u join auth.sessions s on s.user_id=u.id
 join public.members m on m.id=u.id
 where u.id=member and s.id=sid and u.email_confirmed_at is not null and not u.is_anonymous
 and u.deleted_at is null and (u.banned_until is null or u.banned_until<statement_timestamp())
 and (s.not_after is null or s.not_after>statement_timestamp());
 select * into strict cfg from application_review.scope where owner_id=member::text and job_id=job_key for share;
 select epoch into strict generation from delivery_private.epochs where owner_id=member for share;
 select enabled into strict enabled_now from application_review.policy where singleton for share;
 select data into strict d from public.pipeline where id=1 and revision=expected for share;
 select j into strict t from jsonb_array_elements(d->'jobs') j where j->>'id'=job_key;
 if (cfg.contact->>'email'=login and d->>'applicationEmail'=login and t->>'url'=cfg.posting) is not true
 then raise exception 'Private review unavailable'; end if;
 return jsonb_build_object('generation',generation,
   'count',(select count(*) from public.career_records where owner_id=member and record_key like 'h:%'),
   'enabled',enabled_now,'recent',recent,'contact',cfg.contact,'form',cfg.form,
   'receipt',exists(select from public.delivery_events e where e.payload#>>'{outcome,reason}'='confirmed' and
     (e.payload->>'id'=job_key or e.destination=encode(sha256(convert_to(regexp_replace(cfg.posting,'/?[?#].*$|/$',''),'UTF8')),'hex'))),
   'prior',exists(select from public.delivery_events e where e.payload->>'id'=job_key or
     e.destination=encode(sha256(convert_to(regexp_replace(cfg.posting,'/?[?#].*$|/$',''),'UTF8')),'hex')),
   'running',exists(select from jsonb_array_elements(d->'jobs') x where x#>>'{dispatch,state}'='running'));
end $$;
revoke all on schema application_review from public,anon,authenticated;
revoke all on all tables in schema application_review from public,anon,authenticated;
revoke all on all functions in schema application_review from public,anon,authenticated;
grant usage on schema application_review to ascend_delivery_runtime;
grant select,insert on application_review.material,application_review.intent,application_review.event to ascend_delivery_runtime;
grant select(owner_id,job_id) on application_review.scope to ascend_delivery_runtime;
grant execute on function application_review.checked(uuid,uuid,text,bigint) to ascend_delivery_runtime;

-- Fence previously deployed clients before any new submission is enabled.
do $$
declare fn regprocedure;
begin
 for fn in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace
 and proname in ('eighth_window','eighth_start','eighth_result','project_eighth')
 loop
   execute format('revoke execute on function %s from ascend_delivery_runtime',fn);
   if has_function_privilege('ascend_delivery_runtime',fn,'execute') then raise exception 'Old route active';end if;
 end loop;
end $$;
