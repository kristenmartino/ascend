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
    raise exception 'Private record revision conflict' using errcode='PT409';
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

-- Backend-only policy changes always advance the epoch. Retire unused
-- authorizations, never a handoff already marked uncertain or sent.
create function networking_private.advance_epoch() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.contact_id <> old.contact_id then raise exception 'Immutable contact'; end if;
  new.epoch := old.epoch + 1;
  update networking_private.permits set status='cancelled'
    where contact_id=old.contact_id and status in ('eligible','reserved');
  return new;
end $$;
revoke all on function networking_private.advance_epoch() from public, anon, authenticated, service_role;
create trigger networking_consent_change before update on networking_private.contacts
for each row execute function networking_private.advance_epoch();

-- Only a trusted server may establish or revise the canonical contact gate.
-- Require the last observed epoch so a stale regrant cannot undo a newer hold.
create function public.networking_policy(p_contact uuid,p_epoch bigint,p_allowed boolean)
returns bigint language plpgsql security definer set search_path = '' as $$
declare result bigint;
begin
  if p_epoch=0 then
    insert into networking_private.contacts(contact_id,epoch,allowed) values(p_contact,1,p_allowed)
      on conflict do nothing returning epoch into result;
  else
    update networking_private.contacts set allowed=p_allowed
      where contact_id=p_contact and epoch=p_epoch returning epoch into result;
  end if;
  return result;
end $$;
revoke all on function public.networking_policy(uuid,bigint,boolean) from public, anon, authenticated;
grant execute on function public.networking_policy(uuid,bigint,boolean) to service_role;

-- The backend verifies canonical mapping, purpose and evidence before this call.
-- Do not expose a client proxy. Every issuance uses a short-lived capability.
create function public.networking_issue(p_member uuid,p_item text,p_revision integer,
  p_contact uuid,p_epoch bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare result uuid;
begin
  perform 1 from public.members where id=p_member for key share;
  if not found then return null; end if;
  perform 1 from networking_private.contacts
    where contact_id=p_contact and allowed and epoch=p_epoch for update;
  if not found then return null; end if;
  perform 1 from public.career_records
    where owner_id=p_member and record_key=p_item and revision=p_revision for share;
  if not found then return null; end if;
  insert into networking_private.permits(member_id,item_key,expected_revision,contact_id,epoch,expires_at)
    values(p_member,p_item,p_revision,p_contact,p_epoch,clock_timestamp()+interval '15 minutes')
    on conflict do nothing returning permit_id into result;
  if result is null then
    select permit_id into result from networking_private.permits
      where member_id=p_member and item_key=p_item and expected_revision=p_revision
      and contact_id=p_contact and epoch=p_epoch and status in ('eligible','reserved')
      and expires_at>clock_timestamp();
  end if;
  return result;
end $$;
revoke all on function public.networking_issue(uuid,text,integer,uuid,bigint) from public, anon, authenticated;
grant execute on function public.networking_issue(uuid,text,integer,uuid,bigint) to service_role;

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

  if ticket.status='uncertain' then return 'reconcile'; end if;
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
    -- Only reclaim an unused reservation with provably stale evidence.
    update networking_private.permits r set status='cancelled'
      where r.contact_id=current_contact and r.status='reserved'
      and (r.expires_at<=clock_timestamp() or not exists(
        select 1 from public.career_records d where d.owner_id=r.member_id
        and d.record_key=r.item_key and d.revision=r.expected_revision));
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
