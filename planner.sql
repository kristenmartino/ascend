-- Apply once after schema.sql. Membership removal hides the plan. Auth account deletion erases it.
begin;
create table public.planner_days (
 owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 plan_date date not null,
 revision integer not null default 1 check (revision > 0),
 data jsonb not null check (jsonb_typeof(data)='object' and data ?& array['items','notes','gym'] and jsonb_typeof(data->'items')='array' and jsonb_typeof(data->'notes')='string' and jsonb_typeof(data->'gym')='boolean' and octet_length(data::text) <= 262144),
 primary key (owner_id,plan_date)
);
alter table public.planner_days enable row level security;
revoke all on public.planner_days from public,anon,authenticated;
grant select,insert(plan_date,data),update(revision,data) on public.planner_days to authenticated;
create policy planner_owner on public.planner_days for all to authenticated
 using (owner_id = (select auth.uid()) and exists(select 1 from public.members where id = (select auth.uid())))
 with check (owner_id = (select auth.uid()) and exists(select 1 from public.members where id = (select auth.uid())));
commit;
