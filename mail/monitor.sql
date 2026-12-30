-- Install in one transaction. The caller cannot choose an unrelated member.
-- Limit disclosure to identity and submitted-role matching fields.
create function ascend_mail.targets() returns jsonb
language sql stable security definer set search_path = pg_catalog as $$
select jsonb_build_object('owner',u.id,'email',u.email,'mailbox',lower(p.data->>'applicationEmail'),
  'jobs',coalesce((
    select jsonb_agg(jsonb_build_object('id',j->'id','source',j->'source','company',j->'company',
      'title',j->'title','appliedOn',j->'appliedOn','reqId',j->'reqId','status',j->'status',
      'submittedAt',j->'submittedAt','submittedBy',j->'submittedBy',
      'externalSubmission',case when jsonb_typeof(j->'externalSubmission')='object' then '{}'::jsonb end,
      'versions',coalesce((select jsonb_agg(jsonb_build_object('submittedAt',v->'submittedAt',
        'submittedBy',v->'submittedBy','company',v->'company','title',v->'title',
        'appliedOn',v->'appliedOn','reqId',v->'reqId',
        'dispatch',jsonb_build_object('state',v#>'{dispatch,state}','by',v#>'{dispatch,by}')) order by n)
        from jsonb_array_elements(coalesce(nullif(j->'versions','null'),'[]')) with ordinality vs(v,n)
        where coalesce(v->>'submittedAt','')<>''),'[]')))
    from jsonb_array_elements(p.data->'jobs') as js(j)
    where coalesce(j->>'appliedOn','')<>'' or coalesce(j->>'submittedAt','')<>'' or j->>'status' in ('Applied','Interview','Offer')
  ),'[]'),
  'history',coalesce((
    select jsonb_agg(jsonb_build_object('key',record_key,'data',jsonb_build_object(
      'company',d->'company','title',d->'title','recordId',d->'recordId','ref',d->'ref',
      'source',d->'source','applied',d->'applied','portal',d->'portal')))
    from public.career_records c cross join lateral (select c.payload::jsonb as d) raw
    where c.owner_id=u.id and c.record_key like 'h:%'
  ),'[]'))
from ascend_mail.store s join auth.users u on u.id=s.owner_id
join public.members m on m.id=u.id join public.pipeline p on p.id=1
where s.owner_id::text=current_setting('ascend.mail_owner',true)
  and u.deleted_at is null and (u.banned_until is null or u.banned_until<now())
  and u.email_confirmed_at is not null and jsonb_typeof(p.data->'jobs')='array'
$$;
revoke all on function ascend_mail.targets() from public;
grant execute on function ascend_mail.targets() to ascend_mail_runtime;
