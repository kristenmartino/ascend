-- Install after browser-epoch.sql. A partial field map cannot authorize delivery.
-- Only the operator supplies a validated inventory and last observed stage.
create table application_review.draft_progress (
 owner_id uuid not null, version_id text not null,
 portal text not null, tenant text not null, inventory jsonb not null
   check (inventory->>'version'='1' and not (inventory ? 'summary') and jsonb_array_length(inventory->'screens')>0),
 stage text not null check(stage in ('incomplete','instructions','assessment','review','stopped')),
 primary key(owner_id,version_id),
 foreign key(owner_id,version_id) references public.application_drafts(owner_id,version_id)
);
create table application_review.draft_visit (
 id uuid primary key, owner_id uuid not null, version_id text not null, sid uuid not null,
 account uuid not null, revision bigint not null, generation uuid not null, shape text not null,
 started timestamptz not null default clock_timestamp(), handed timestamptz, uploading timestamptz,
 finished timestamptz, result text, unique(owner_id,version_id),
 foreign key(owner_id,version_id) references application_review.draft_progress
);
revoke all on application_review.draft_progress,application_review.draft_visit from public,anon,authenticated,service_role,ascend_delivery_runtime;
alter table application_review.draft_progress enable row level security;
alter table application_review.draft_visit enable row level security;

create function application_review.continue_draft(person uuid,login_id uuid,digest_id text,rev bigint,
 attempt uuid,op text,stamp text) returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
 f application_review.draft_progress; r application_review.draft_visit; a ascend_accounts.logins;
 email text; m jsonb; url text; d jsonb; gen uuid; item jsonb; shape_id text;
 now_at timestamptz:=clock_timestamp();
begin
 perform pg_advisory_xact_lock(hashtextextended('browser:'||person::text,0));
 select * into r from application_review.draft_visit where owner_id=person and version_id=digest_id for update;
 if op='finish' and stamp in ('assessment','instructions','review','stopped') then
   if r.id is distinct from attempt or r.sid<>login_id or r.finished is not null or r.revision<>rev then return null;end if;
   update application_review.draft_visit set finished=clock_timestamp(),result=stamp where id=attempt;
   return jsonb_build_object('state',stamp);
 end if;
 if op is null or op not in ('check','claim','release','upload') then return null;end if;
 -- Reuse the live session check. A sendable version cannot opt into this route.
 if (application_review.browser_gate(person,login_id,digest_id,rev,attempt,'check','')->>'state')
    is distinct from 'unmapped' then return '{"state":"changed"}';end if;
 select * into f from application_review.draft_progress where owner_id=person and version_id=digest_id for share;
 if not found then return '{"state":"unmapped"}';end if;
 select lower(u.email) into strict email from auth.users u where u.id=person;
 select payload::jsonb->'materials' into strict m from public.application_drafts where owner_id=person and version_id=digest_id;
 url:=m->>'url';
 select * into a from ascend_accounts.logins where owner_id=person and portal=f.portal and tenant=f.tenant and state='verified' for share;
 select data into d from public.pipeline where id=1 and revision=rev for share;
 gen:=delivery_private.browser_epoch(person);
 if (a.ref is not null and gen is not null and d->>'applicationEmail'=email and d->'automatedSubmissionsPaused'='false'::jsonb
    and (select enabled from application_review.policy where singleton for share)
    and starts_with(url,f.portal||'/en-US/'||f.tenant||'/job/') and length(m->>'reqId')>0
    and exists(select from public.career_profiles c where c.owner_id=person and c.revision=(m->>'profileRevision')::bigint)
    and digest_id=(select version_id from public.application_drafts where owner_id=person and req_id=m->>'reqId'
       order by created_at desc,version_id desc limit 1)) is not true then return '{"state":"changed"}';end if;
 if exists(select from application_review.browser_run where owner_id=person and (posting=url or finished is null)) or
    exists(select from application_review.scope where posting=url) or
    exists(select from public.delivery_events e where e.destination=encode(sha256(convert_to(url,'UTF8')),'hex')) or
    exists(select from ascend_accounts.tasks t where t.person=continue_draft.person and finished is null and expires>now_at) or
    exists(select from jsonb_array_elements(d->'jobs') j where j->>'url'=url or j->>'reqId'=m->>'reqId'
     or j#>>'{dispatch,state}'='running' or (lower(j->>'company')=lower(m->>'company') and lower(j->>'title')=lower(m->>'title')))
 then return '{"state":"history"}';end if;
 shape_id:=encode(sha256(convert_to(f.inventory::text,'UTF8')),'hex');
 if op='check' then
   if r.id is not null then return jsonb_build_object('state','visited','stage',coalesce(r.result,'pending'));end if;
   return jsonb_build_object('state','continuable','stage',f.stage,'account',a.ref,'email',email,'generation',gen,
    'count',(select count(*) from public.career_records where owner_id=person and record_key like 'h:%'),'shape',shape_id);
 end if;
 if stamp is distinct from gen::text then return null;end if;
 if op='claim' then
   if r.id is not null or exists(select from application_review.draft_visit where owner_id=person and
     finished is null and started>now_at-interval '5 minutes') then return null;end if;
   insert into application_review.draft_visit(id,owner_id,version_id,sid,account,revision,generation,shape)
    values(attempt,person,digest_id,login_id,a.ref,rev,gen,shape_id);
   return '{"state":"claimed"}';
 end if;
 if r.id is distinct from attempt or r.sid<>login_id or r.revision<>rev or r.account<>a.ref or r.generation<>gen
    or r.shape<>shape_id or r.finished is not null or r.started<now_at-interval '5 minutes' then return null;end if;
 if op='release' and r.handed is null then
   select decrypted_secret::jsonb into strict item from vault.decrypted_secrets where id=a.secret_id;
   if (item->>'email'=email and item->>'ref'=a.ref::text and item->>'owner'=person::text and
     item->>'portal'=f.portal and item->>'tenant'=f.tenant) is not true then return null;end if;
   update application_review.draft_visit set handed=now_at where id=attempt;
   return jsonb_build_object('state','released','inventory',f.inventory,'entry',item);
 elsif op='upload' and r.handed is not null and r.uploading is null then
   update application_review.draft_visit set uploading=now_at where id=attempt;
   return '{"state":"allowed"}';
 end if;
 return null;
end $$;
revoke all on function application_review.continue_draft(uuid,uuid,text,bigint,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function application_review.continue_draft(uuid,uuid,text,bigint,uuid,text,text) to ascend_delivery_runtime;
