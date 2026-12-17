-- Draft for Core. Apply once after schema.sql and career.sql in an empty test project.
-- Single workspace as in schema.sql. No sender or automatic authorization.
begin;
create schema networking_private;
revoke all on schema networking_private from public, anon, authenticated, service_role;

-- Serialize writes with membership removal. A write that takes the membership
-- lock first finishes BEFORE revocation commits. Revocation first denies the write.
create function networking_private.guard_record() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is distinct from new.owner_id then
    raise exception 'Private record unavailable' using errcode='42501';
  end if;
  perform 1 from public.members where id = new.owner_id for key share;
  if not found then
    raise exception 'Private record unavailable' using errcode='42501';
  end if;
  if tg_op = 'INSERT' then
    if new.revision <> 1 then raise exception 'Invalid initial revision'; end if;
  elsif new.revision::bigint <> old.revision::bigint + 1
     or new.owner_id <> old.owner_id or new.record_key <> old.record_key then
    raise exception 'Private record revision conflict' using errcode='40001';
  end if;
  return new;
end $$;
revoke all on function networking_private.guard_record() from public, anon, authenticated, service_role;
create trigger networking_record_guard before insert or update on public.career_records
for each row execute function networking_private.guard_record();

-- Trusted backend only. A fresh, random permit binds one verified private
-- draft to a canonical person shared across members. Never take contact_id
-- or eligibility from the requesting client. Missing permit means denied.
create table networking_private.permits (
  permit_id uuid primary key default gen_random_uuid(),
  member_id uuid not null,
  item_key text not null check (item_key like 'v:item:_%'),
  expected_revision integer not null check (expected_revision > 0),
  contact_id uuid not null,
  expires_at timestamptz not null,
  status text not null default 'eligible'
    check (status in ('eligible','reserved','cancelled','uncertain','sent','resolved')),
  unique(member_id,item_key,expected_revision)
);
-- Shared eligibility gate: the backend serializes changes to consent and
-- identity via this row. New grants require a new epoch and fresh permits.
create table networking_private.contacts (
  contact_id uuid primary key,
  epoch bigint not null check (epoch > 0),
  allowed boolean not null default false
);
alter table networking_private.permits
  add column epoch bigint not null check (epoch > 0),
  add foreign key(contact_id) references networking_private.contacts;
create unique index one_active_ask on networking_private.permits(contact_id)
  where status in ('reserved','uncertain','sent');
alter table networking_private.contacts enable row level security;
alter table networking_private.permits enable row level security;
revoke all on all tables in schema networking_private from public, anon, authenticated, service_role;

-- A removed member cannot reuse an outstanding permit after being re-added.
-- Never release an uncertain or completed handoff as a side effect.
create function networking_private.retire_permits() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update networking_private.permits set status='cancelled'
    where member_id=old.id and status in ('eligible','reserved');
  return old;
end $$;
revoke all on function networking_private.retire_permits() from public, anon, authenticated, service_role;
create trigger networking_member_removed after delete on public.members
for each row execute function networking_private.retire_permits();

-- Only opaque permits and coarse results cross this interface. No read/list
-- access. A lost response to begin_handoff must never allow a second attempt.
create function public.networking_claim(p_permit uuid,p_action text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  ticket networking_private.permits%rowtype;
  current_contact uuid;
begin
  if actor is null or p_action is null or p_action not in ('reserve','cancel','begin_handoff') then
    return 'unavailable';
  end if;
  perform 1 from public.members where id=actor for key share;
  if not found then return 'unavailable'; end if;

  select contact_id into current_contact from networking_private.permits
    where permit_id=p_permit and member_id=actor;
  if not found then return 'unavailable'; end if;
  perform 1 from networking_private.contacts where contact_id=current_contact for update;
  if not found then return 'unavailable'; end if;
  select * into ticket from networking_private.permits
    where permit_id=p_permit and member_id=actor and contact_id=current_contact for update;
  if not found then return 'unavailable'; end if;

  if p_action='cancel' then
    if ticket.status not in ('eligible','reserved','cancelled') then return 'unavailable'; end if;
    update networking_private.permits set status='cancelled' where permit_id=p_permit;
    return 'cancelled';
  end if;
  if ticket.status not in ('eligible','reserved') then return 'unavailable'; end if;
  perform 1 from networking_private.contacts
    where contact_id=current_contact and allowed and epoch=ticket.epoch;
  if not found then return 'unavailable'; end if;
  perform 1 from public.career_records
    where owner_id=actor and record_key=ticket.item_key and revision=ticket.expected_revision
    for share;
  if not found or ticket.expires_at <= clock_timestamp() then return 'unavailable'; end if;

  if p_action='reserve' then
    if ticket.status='reserved' then return 'reserved'; end if;
    if exists(select 1 from networking_private.permits where contact_id=current_contact
      and status in ('reserved','uncertain','sent')) then return 'unavailable'; end if;
    update networking_private.permits set status='reserved' where permit_id=p_permit;
    return 'reserved';
  end if;
  if ticket.status <> 'reserved' then return 'unavailable'; end if;
  update networking_private.permits set status='uncertain' where permit_id=p_permit;
  return 'handoff_started';
exception when unique_violation then return 'unavailable';
end $$;
revoke all on function public.networking_claim(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.networking_claim(uuid,text) to authenticated;
commit;
