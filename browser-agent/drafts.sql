-- Private immutable versions. Never append to the shared pipeline or the delivery journal.
begin;
create table public.application_drafts (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  version_id text not null check (version_id ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default clock_timestamp(),
  payload text not null check (octet_length(payload) between 2 and 20000000 and
    version_id=encode(sha256(convert_to(payload,'UTF8')),'hex')),
  company text generated always as (payload::jsonb#>>'{materials,company}') stored not null,
  title text generated always as (payload::jsonb#>>'{materials,title}') stored not null,
  req_id text generated always as (payload::jsonb#>>'{materials,reqId}') stored,
  primary key(owner_id,version_id),
  check (length(company) between 1 and 250 and length(title) between 1 and 500 and
    (payload::jsonb#>>'{materials,status}') is not distinct from 'draft' and
    jsonb_typeof(payload::jsonb->'answers') is not distinct from 'array' and
    jsonb_typeof(payload::jsonb->'files') is not distinct from 'object')
);
alter table public.application_drafts enable row level security;
revoke all on public.application_drafts from public,anon,authenticated;
grant select,insert(version_id,payload) on public.application_drafts to authenticated;
create policy draft_owner on public.application_drafts for all to authenticated
 using(owner_id=(select auth.uid()) and exists(select 1 from public.members where id=(select auth.uid())))
 with check(owner_id=(select auth.uid()) and exists(select 1 from public.members where id=(select auth.uid())));
notify pgrst, 'reload schema';
commit;
