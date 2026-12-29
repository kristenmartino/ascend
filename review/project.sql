-- Install after review/install.sql. No workspace write privilege for the runtime.
-- Receipt is durable even when an unrelated edit conflicts with projection.
-- Pin only this job, so other workspace edits do not block a receipt.
-- Existing intents have no trusted baseline and require separate review.
alter table application_review.intent add column job_hash bytea;
create function application_review.pin_job() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
 select sha256(convert_to(x::text,'UTF8')) into strict new.job_hash
 from public.pipeline w cross join lateral jsonb_array_elements(w.data->'jobs') x
 where w.id=1 and x->>'id'=new.job_id;
 return new;
end $$;
revoke all on function application_review.pin_job() from public,anon,authenticated,ascend_delivery_runtime;
create trigger pin_job before insert on application_review.intent
 for each row execute function application_review.pin_job();

create table application_review.projected (
 intent_id uuid primary key references application_review.intent(id),
 tracked_at timestamptz not null default clock_timestamp()
);
revoke all on application_review.projected from public,anon,authenticated;
grant select on application_review.projected to ascend_delivery_runtime;

-- Only the receipt trigger or the database owner may reconcile. This function
-- never opens the browser, creates an intent or changes delivery authority.
create function application_review.project_verified(ref uuid) returns boolean
language plpgsql security definer set search_path=pg_catalog as $$
declare
 i application_review.intent; p jsonb; r jsonb; actor text; accepted timestamptz;
 d jsonb; j jsonb; idx bigint; pairs jsonb; v jsonb; fields jsonb; evidence jsonb;
begin
 select * into strict i from application_review.intent where id=ref for update;
 if exists(select from application_review.projected where intent_id=ref) then return true;end if;
 select confirmed.recorded_at into strict accepted from application_review.event confirmed
 join application_review.event sent on sent.intent_id=ref and sent.stage='final' and sent.seq<confirmed.seq
 join application_review.event uploaded on uploaded.intent_id=ref and uploaded.stage='upload' and uploaded.seq<sent.seq
 where confirmed.intent_id=ref and confirmed.stage='confirmed' and confirmed.detail='verified';
 select m.packet into strict p from application_review.material m
 join application_review.scope s using(owner_id,job_id)
 where m.owner_id=i.owner_id and m.job_id=i.job_id and m.revision=i.revision and m.digest=i.digest
 and s.contact=m.packet#>'{record,contact}' and s.posting=m.packet#>>'{record,url}'
 and s.form->'questions'=m.packet#>'{record,questions}' and s.form->'digest'=m.packet#>'{record,digest}';
 r:=p->'record';actor:=r#>>'{contact,email}';
 select data into strict d from public.pipeline where id=1 for update nowait;
 select x,n-1 into strict j,idx from jsonb_array_elements(d->'jobs') with ordinality el(x,n)
 where x->>'id'=i.job_id;
 if (sha256(convert_to(j::text,'UTF8'))=i.job_hash
   and r->>'id'=i.job_id and r->>'destination'=i.destination and j->>'url'=r->>'url'
   and j->>'company'=r->>'company' and j->>'title'=r->>'title'
   and coalesce(j->>'reqId','')=r->>'reqId' and d->>'applicationEmail'=actor
   and j->>'status' in ('Saved','Preparing','Approved') and j->>'submittedAt' is null
   and coalesce(j->>'appliedOn','')='' and j->>'externalSubmission' is null
   and j->>'dispatch' is null and coalesce(j->'attemptIds','[]')='[]'::jsonb
   and coalesce(j->>'priorFlag','')='' and coalesce(j->>'historyDuplicate','false')='false'
   and jsonb_typeof(j->'versions')='array' and not exists(
    select from jsonb_array_elements(j->'versions') old_v where (old_v->>'number')::int>=i.revision
    or old_v->>'submittedAt' is not null or old_v->>'dispatch' is not null or old_v->>'externalSubmission' is not null)
   and jsonb_array_length(r->'questions')=jsonb_array_length(p->'answers')) is not true then return false;end if;

 select jsonb_agg(jsonb_build_object('question',q->>'label','answer',p->'answers'->(n::int-1)) order by n)
 into pairs from jsonb_array_elements(r->'questions') with ordinality el(q,n);
 -- Share only the submitted answers, version and immutable reference. No
 -- base64, draft siblings, contact packet, bearer or private notes here.
 evidence:=jsonb_build_object('id',ref,'state','confirmed','reason','confirmed','url',r->>'url',
    'version',i.revision,'by',actor,'email',actor,'at',i.reviewed_at,'finishedAt',accepted,
    'answerCount',jsonb_array_length(p->'answers'),'letter',r->'letter');
 fields:=jsonb_build_object('submittedAt',accepted,'submittedBy',actor,'appliedOn',
   (accepted at time zone 'America/New_York')::date,'dispatch',evidence,
   'resume','','coverLetter','','answers','');
 v:=fields||jsonb_build_object('number',i.revision,'company',r->'company','title',r->'title',
   'url',r->'url','reqId',r->'reqId','at',i.reviewed_at,'by',actor,'approvedBy',actor,
   'approvedAt',i.reviewed_at,'responses',pairs,'reviewDigest',i.digest);
 j:=j||fields||jsonb_build_object('status','Applied','versions',(j->'versions')||jsonb_build_array(v),
    'attemptIds',jsonb_build_array(ref),'updatedAt',accepted,'updatedBy',actor);
 update public.pipeline set data=jsonb_set(d,array['jobs',idx::text],j,false),revision=revision+1 where id=1;
 insert into application_review.projected(intent_id) values(ref);
 return true;
end $$;
revoke all on function application_review.project_verified(uuid) from public,anon,authenticated,ascend_delivery_runtime;

create function application_review.track_receipt() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
 begin
   perform application_review.project_verified(new.intent_id);
 exception when others then
   -- Preserve the confirmation and let the absence of projected flag it
   -- for reconciliation. Never repeat the original send on a lock conflict.
   return new;
 end;
 return new;
end $$;
revoke all on function application_review.track_receipt() from public,anon,authenticated,ascend_delivery_runtime;
create trigger track_receipt after insert on application_review.event
 for each row when (new.stage='confirmed') execute function application_review.track_receipt();
