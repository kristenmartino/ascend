-- A new isolated pool. No pipeline or member writes. Reapplying cannot refill it.
begin;
create schema ascend_ai;
revoke all on schema ascend_ai from public, anon, authenticated;
create table ascend_ai.pool (
  singleton boolean primary key default true check (singleton),
  proof_hash text not null check (proof_hash ~ '^[0-9a-f]{64}$'),
  spent bigint not null default 0 check (spent >= 0)
);
create table ascend_ai.calls (
  nonce uuid primary key, actor uuid not null, model text not null,
  reserved integer not null check(reserved between 1 and 5000000),
  charge integer check(charge between 0 and reserved),
  started timestamptz not null default now(), settled timestamptz,
  unverified_maximum boolean not null default false
    check (not unverified_maximum or (charge is not null and charge=reserved and settled is not null))
);
alter table ascend_ai.pool enable row level security;
alter table ascend_ai.calls enable row level security;
revoke all on all tables in schema ascend_ai from public,anon,authenticated;
create table ascend_ai.alerts (
  member_id uuid primary key,
  seen integer not null check (seen > 0)
);
alter table ascend_ai.alerts enable row level security;
revoke all on ascend_ai.alerts from public,anon,authenticated;
create function public.ascend_ai_v1(actor uuid,action text,nonce uuid,amount integer,model text,proof text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare total bigint; held integer; acknowledged integer;
begin
  if auth.uid() is distinct from actor or not exists(select 1 from public.members m where m.id=actor)
    then raise exception 'member required'; end if;
  select p.spent into strict total from ascend_ai.pool p
    where p.proof_hash=encode(sha256(convert_to(proof,'UTF8')),'hex') for update;
  if action='inspect' then
    return (select to_jsonb(case when c.charge is null then 'pending'::text
      when c.charge=0 then 'cancelled' else 'settled' end)
      from ascend_ai.calls c where c.nonce=$3 and c.actor=$1 and c.model=$5 and c.reserved=$4);
  end if;
  if action='cancel' then
    update ascend_ai.calls c set charge=0,settled=now()
      where c.nonce=$3 and c.actor=$1 and c.model=$5 and c.charge is null and c.reserved=$4
      returning c.reserved into strict held;
    update ascend_ai.pool set spent=total-held where singleton is true;
    return 'true'::jsonb;
  end if;
  if action='settle' then
    update ascend_ai.calls c set charge=amount,settled=now()
      where c.nonce=$3 and c.actor=$1 and c.model=$5 and c.charge is null and amount between 1 and c.reserved
      returning c.reserved into strict held;
    total:=total-held+amount;
    update ascend_ai.pool set spent=total where singleton is true;
  end if;
  -- Serializing both members stops a second call while billing is uncertain.
  if exists(select 1 from ascend_ai.calls c where c.charge is null)
    then raise exception 'reconciliation required'; end if;
  -- Only settled amounts count. The cursor belongs to the authenticated
  -- caller. A stale tab cannot acknowledge a newer milestone or skip one.
  if action in ('usage','settle','ack') then
    select coalesce((select a.seen from ascend_ai.alerts a where a.member_id=$1),0) into acknowledged;
    if action='ack' then
      if amount is null or amount>total/100000000 or amount not between acknowledged and acknowledged+1
        then raise exception 'invalid milestone'; end if;
      if amount>acknowledged then
        insert into ascend_ai.alerts(member_id,seen) values($1,$4)
        on conflict(member_id) do update set seen=excluded.seen where ascend_ai.alerts.seen<excluded.seen;
        acknowledged:=amount;
      end if;
    end if;
    return jsonb_build_object('spent',total::text,'seen',acknowledged,'unverified',
      (select coalesce(sum(c.charge),0)::text from ascend_ai.calls c where c.unverified_maximum));
  end if;
  if action='reserve' and model in ('gpt-6.2-sol','gpt-6.3-astra','gemini-4-hydrogen')
     and amount between 1 and 5000000 then
    insert into ascend_ai.calls(nonce,actor,model,reserved) values($3,$1,$5,$4);
    update ascend_ai.pool set spent=total+amount where singleton is true;
    return 'true'::jsonb;
  end if;
  raise exception 'unavailable';
end $$;
revoke all on function public.ascend_ai_v1(uuid,text,uuid,integer,text,text) from public,anon,authenticated;
grant execute on function public.ascend_ai_v1(uuid,text,uuid,integer,text,text) to authenticated;
commit;
