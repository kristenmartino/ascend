-- Apply once after continue.sql. No new grants or client-controlled retry.
-- A separate operator decision can retire an ended visit without changing its evidence.
alter table application_review.draft_visit
 add column control_until timestamptz,
 add column retired timestamptz check(retired is null or (finished is not null and finished<=retired and (control_until is null or control_until<=retired))),
 drop constraint draft_visit_owner_id_version_id_key;
create unique index draft_current_visit on application_review.draft_visit(owner_id,version_id) where retired is null;

create or replace function application_review.continue_draft(person uuid,login_id uuid,digest_id text,rev bigint,
 attempt uuid,op text,stamp text) returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
 f application_review.draft_progress; r application_review.draft_visit; a ascend_accounts.logins;
 email text; m jsonb; url text; d jsonb; gen uuid; item jsonb; shape_id text;
 now_at timestamptz:=clock_timestamp();
begin
 perform pg_advisory_xact_lock(hashtextextended('browser:'||person::text,0));
 select * into r from application_review.draft_visit where owner_id=person and version_id=digest_id and retired is null for update;
 if op='finish' and stamp in ('assessment','instructions','review','stopped') then
   if r.id is distinct from attempt or r.sid<>login_id or r.finished is not null or r.revision<>rev then return null;end if;
   update application_review.draft_visit set finished=clock_timestamp(),result=stamp where id=attempt;
   return jsonb_build_object('state',stamp);
 end if;
 if op is null or op not in ('check','claim','release','upload','view','end-view') then return null;end if;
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
 if op in ('view','end-view') then
   -- Bind every frame to the original applicant, version, login and current history.
   if r.sid=login_id and r.revision=rev and r.generation=gen and r.account=a.ref and r.shape=shape_id
      and r.handed is not null and r.finished is not null and r.result in ('assessment','instructions','review')
      and r.started>now_at-interval '30 minutes' and r.control_until>now_at then
     if op='end-view' and attempt=r.id then
       update application_review.draft_visit set control_until=now_at where id=r.id;
       return '{"state":"closed"}';
     end if;
     if op<>'view' then return null;end if;
     return jsonb_build_object('state','control','visit',r.id,'until',floor(extract(epoch from r.control_until)*1000)::bigint);
   end if;
   return null;
 end if;
 if op='check' then
   if r.id is not null then return jsonb_build_object('state','visited','stage',coalesce(r.result,'pending'),'available',coalesce(r.sid=login_id and r.control_until>now_at and r.result in ('assessment','instructions','review'),false));end if;
   return jsonb_build_object('state','continuable','stage',f.stage,'account',a.ref,'email',email,'generation',gen,
    'count',(select count(*) from public.career_records where owner_id=person and record_key like 'h:%'),'shape',shape_id);
 end if;
 if stamp is distinct from gen::text then return null;end if;
 if op='claim' then
   if r.id is not null or exists(select from application_review.draft_visit where owner_id=person and
     ((finished is null and started>now_at-interval '5 minutes') or control_until>now_at and retired is null and result in ('assessment','instructions','review'))) then return null;end if;
   insert into application_review.draft_visit(id,owner_id,version_id,sid,account,revision,generation,shape,control_until)
    values(attempt,person,digest_id,login_id,a.ref,rev,gen,shape_id,least(now_at+interval '30 minutes',(select created_at+interval '30 minutes' from auth.sessions where id=login_id and user_id=person)));
   return jsonb_build_object('state','claimed','until',(select floor(extract(epoch from control_until)*1000)::bigint from application_review.draft_visit where id=attempt));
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
