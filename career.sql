-- Private accounts only. Shared applications and planner data remain independent.
begin;
create table if not exists public.career_records (
 owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 record_key text not null check (length(record_key) between 3 and 420 and record_key ~ '^[phtnv]:'),
 payload text not null check (octet_length(payload) <= 131072 and jsonb_typeof(payload::jsonb)='object'),
 revision integer not null default 1 check (revision>0),
 primary key (owner_id,record_key)
);
alter table public.career_records enable row level security;
revoke all on public.career_records from public, anon, authenticated;
grant select,insert(record_key,payload),update(payload,revision) on public.career_records to authenticated;
create policy career_private on public.career_records for all to authenticated
 using (owner_id = (select auth.uid()) and exists(select 1 from public.members where id=(select auth.uid())))
 with check (owner_id = (select auth.uid()) and exists(select 1 from public.members where id=(select auth.uid())));
commit;
