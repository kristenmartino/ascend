-- Single shared workspace. Provision both users in Auth, then insert their UUIDs into members using the SQL editor.
create table public.members (id uuid primary key references auth.users on delete cascade);
alter table public.members enable row level security;
create policy self on public.members for select to authenticated using (id=auth.uid());
create table public.pipeline (id int primary key check(id=1), revision int not null default 0, data jsonb);
insert into public.pipeline(id) values(1);
alter table public.pipeline enable row level security;
revoke all on public.members,public.pipeline from anon,authenticated;
grant select on public.members,public.pipeline to authenticated;
grant update(data,revision) on public.pipeline to authenticated;
create policy team_read on public.pipeline for select to authenticated using (exists(select from public.members where id=auth.uid()));
create policy team_write on public.pipeline for update to authenticated using (exists(select from public.members where id=auth.uid()));
