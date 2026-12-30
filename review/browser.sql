-- Private observations describe the actual controls of one immutable draft.
-- They are NOT grants. Only the operator can install a verified observation.
create table application_review.browser_form (
 owner_id uuid not null, version_id text not null,
 portal text not null, tenant text not null,
 inventory jsonb not null check(inventory->>'version'='1'),
 primary key(owner_id,version_id),
 foreign key(owner_id,version_id) references public.application_drafts(owner_id,version_id)
);
create table application_review.browser_run (
 id uuid primary key, owner_id uuid not null, version_id text not null, sid uuid not null,
 posting text not null, account uuid not null, revision bigint not null, generation uuid not null,
 started timestamptz not null default clock_timestamp(), handed timestamptz, uploading timestamptz,
 pressing timestamptz, finished timestamptz, proof text, tracked boolean not null default false,
 foreign key(owner_id,version_id) references application_review.browser_form,
 unique(owner_id,version_id), unique(owner_id,posting)
);
revoke all on application_review.browser_form,application_review.browser_run from public,anon,authenticated,ascend_delivery_runtime;
alter table application_review.browser_form enable row level security;
alter table application_review.browser_run enable row level security;

create function application_review.browser_gate(person uuid,login_id uuid,digest_id text,rev bigint,
 attempt uuid,op text,stamp text) returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
 f application_review.browser_form; r application_review.browser_run; a ascend_accounts.logins;
 email text; m jsonb; url text; d jsonb; gen uuid; item jsonb;
 now_at timestamptz:=clock_timestamp(); evidence jsonb; fields jsonb; job jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('browser:'||person::text,0));
 select * into r from application_review.browser_run where id=attempt and owner_id=person
   and version_id=digest_id and sid=login_id and revision=rev for update;
 -- Even a revoked session must not discard an already received receipt.
 if op in ('confirmed','stop') then
   if r.id is null or r.finished is not null then return null;end if;
   if op='stop' then
    update application_review.browser_run set finished=now_at where id=r.id;
    return jsonb_build_object('state',case when r.pressing is null then 'stopped' else 'unknown' end);
   end if;
   if r.pressing is null or stamp is null or stamp !~ '^[a-f0-9]{64}$' then return null;end if;
   update application_review.browser_run set proof=stamp,finished=now_at where id=r.id;
   begin
    select data into strict d from public.pipeline where id=1 for update;
    select payload::jsonb->'materials' into strict m from public.application_drafts where owner_id=person and version_id=digest_id;
    select lower(u.email) into strict email from auth.users u where u.id=person;
    if (d->>'applicationEmail'=email) is not true or exists(select from jsonb_array_elements(d->'jobs') j
      where j->>'url'=r.posting or j->>'reqId'=m->>'reqId' or
       (lower(j->>'company')=lower(m->>'company') and lower(j->>'title')=lower(m->>'title'))) then
      return jsonb_build_object('state','receipt');
    end if;
    evidence:=jsonb_build_object('id',r.id,'state','confirmed','reason','confirmed','url',r.posting,
      'version',1,'by',email,'email',email,'at',r.started,'finishedAt',now_at,'letter',false);
    fields:=jsonb_build_object('submittedAt',now_at,'submittedBy',email,'appliedOn',
      (now_at at time zone 'America/New_York')::date,'dispatch',evidence,'resume','','coverLetter','','answers','',
      'company',m->'company','title',m->'title','reqId',m->'reqId','url',r.posting,'privateDraft',digest_id);
    job:=fields||jsonb_build_object('id',r.id,'status','Applied','unrated',true,'ratings','{}'::jsonb,
      'attemptIds',jsonb_build_array(r.id),'updatedAt',now_at,'updatedBy',email,'createdAt',r.started,
      'versions',jsonb_build_array(fields||jsonb_build_object('number',1,'at',r.started,'by',email,
       'approvedAt',r.started,'approvedBy',email)));
    update public.pipeline set data=jsonb_set(d,'{jobs}',(d->'jobs')||jsonb_build_array(job)),revision=revision+1 where id=1;
    update application_review.browser_run set tracked=true where id=r.id;
   exception when others then return jsonb_build_object('state','receipt');
   end;
   return jsonb_build_object('state','confirmed');
 end if;
 select lower(u.email) into email from auth.users u join auth.sessions s on s.user_id=u.id
  join public.members b on b.id=u.id where u.id=person and s.id=login_id and not u.is_anonymous
  and u.deleted_at is null and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<now_at)
  and (s.not_after is null or s.not_after>now_at) and s.created_at between now_at-interval '30 minutes' and now_at;
 if email is null then return '{"state":"session"}';end if;
 select * into f from application_review.browser_form where owner_id=person and version_id=digest_id for share;
 if not found then return '{"state":"unmapped"}';end if;
 select payload::jsonb->'materials' into strict m from public.application_drafts where owner_id=person and version_id=digest_id;
 url:=m->>'url';
 if op='check' and exists(select from application_review.browser_run where owner_id=person and posting=url) then
   return (select jsonb_build_object('state',case when proof is not null then case when tracked then 'confirmed' else 'receipt' end
     when finished is not null and pressing is null then 'stopped' else 'unknown' end)
    from application_review.browser_run where owner_id=person and posting=url);
 end if;
 select * into a from ascend_accounts.logins where owner_id=person and portal=f.portal and tenant=f.tenant and state='verified' for share;
 select data into d from public.pipeline where id=1 and revision=rev for share;
 select epoch into gen from delivery_private.epochs where owner_id=person for share;
 if (a.ref is not null and gen is not null and d->>'applicationEmail'=email and d->'automatedSubmissionsPaused'='false'::jsonb
    and (select enabled from application_review.policy where singleton for share)
    and starts_with(url,f.portal||'/en-US/'||f.tenant||'/job/') and length(m->>'reqId')>0
    and exists(select from public.career_profiles c where c.owner_id=person and c.revision=(m->>'profileRevision')::bigint)
    and digest_id=(select version_id from public.application_drafts where owner_id=person and req_id=m->>'reqId'
       order by created_at desc,version_id desc limit 1)) is not true then return '{"state":"changed"}';end if;
 if exists(select from application_review.scope where posting=url) or
    exists(select from public.delivery_events e where e.destination=encode(sha256(convert_to(url,'UTF8')),'hex')) or
    exists(select from ascend_accounts.tasks t where t.person=browser_gate.person and finished is null and expires>now_at) or
    exists(select from jsonb_array_elements(d->'jobs') j where j->>'url'=url or j->>'reqId'=m->>'reqId'
     or j#>>'{dispatch,state}'='running' or (lower(j->>'company')=lower(m->>'company') and lower(j->>'title')=lower(m->>'title')))
 then return '{"state":"history"}';end if;
 if op='check' then
   return jsonb_build_object('state','ready','account',a.ref,'email',email,'generation',gen,
    'count',(select count(*) from public.career_records where owner_id=person and record_key like 'h:%'),
    'shape',encode(sha256(convert_to(f.inventory::text,'UTF8')),'hex'));
 end if;
 if stamp is distinct from gen::text then return null;end if;
 if op='claim' then
   if exists(select from application_review.browser_run where owner_id=person and posting=url) or exists(select from application_review.browser_run where owner_id=person and finished is null and started>now_at-interval '5 minutes')
    then return null;end if;
   insert into application_review.browser_run(id,owner_id,version_id,sid,posting,account,revision,generation)
    values(attempt,person,digest_id,login_id,url,a.ref,rev,gen);
   return '{"state":"claimed"}';
 end if;
 if r.id is null or r.account<>a.ref or r.generation<>gen or r.finished is not null or
   r.started<now_at-interval '5 minutes' or r.posting<>url then return null;end if;
 if op='release' and r.handed is null then
   select decrypted_secret::jsonb into strict item from vault.decrypted_secrets where id=a.secret_id;
   if (item->>'email'=email and item->>'ref'=a.ref::text and item->>'owner'=person::text and
     item->>'portal'=f.portal and item->>'tenant'=f.tenant) is not true then return null;end if;
   update application_review.browser_run set handed=now_at where id=r.id;
   return jsonb_build_object('state','released','inventory',f.inventory,'entry',item);
 elsif op='upload' and r.handed is not null and r.uploading is null then
   update application_review.browser_run set uploading=now_at where id=r.id;
 elsif op='final' and r.uploading is not null and r.pressing is null then
   update application_review.browser_run set pressing=now_at where id=r.id;
 else return null;
 end if;
 return '{"state":"allowed"}';
end $$;
revoke all on function application_review.browser_gate(uuid,uuid,text,bigint,uuid,text,text) from public,anon,authenticated;
grant execute on function application_review.browser_gate(uuid,uuid,text,bigint,uuid,text,text) to ascend_delivery_runtime;
