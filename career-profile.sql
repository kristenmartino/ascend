-- Run once after schema.sql. Keep this 1 MB document outside shared data and
-- career history imports. A null payload removes the document but keeps the
-- revision so an old tab cannot recreate or replace it unnoticed.
begin;
create table public.career_profiles (
  owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  payload text check (octet_length(payload) <= 1000000 and jsonb_typeof(payload::jsonb) = 'object'),
  revision integer not null default 1 check (revision > 0)
);
alter table public.career_profiles enable row level security;
revoke all on public.career_profiles from public, anon, authenticated;
grant select, insert(payload), update(payload,revision) on public.career_profiles to authenticated;
create policy own_profile on public.career_profiles for all to authenticated
  using (owner_id = (select auth.uid()) and exists (select 1 from public.members where id = (select auth.uid())))
  with check (owner_id = (select auth.uid()) and exists (select 1 from public.members where id = (select auth.uid())));
commit;
