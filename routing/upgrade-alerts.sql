begin;
set local lock_timeout='3s';
lock table ascend_ai.pool, ascend_ai.calls in access exclusive mode;
do $check$ begin
  if (select encode(sha256(convert_to(prosrc,'UTF8')),'hex') from pg_proc
      where oid='public.ascend_ai_v1(uuid,text,uuid,integer,text,text)'::regprocedure)
      is distinct from '8593c43b384fbce8e846d81cfd23815accbf4c3bf16feb86c38943bb9ebdc2eb'
    or (select count(*) from ascend_ai.pool)<>1
    or exists(select 1 from ascend_ai.calls where charge is null)
    or (select spent from ascend_ai.pool)<>(select coalesce(sum(charge),0) from ascend_ai.calls)
    then raise exception 'Unexpected prior function or unsettled ledger'; end if;
end $check$;
alter table ascend_ai.pool drop constraint pool_spent_check;
alter table ascend_ai.pool alter column spent type bigint;
alter table ascend_ai.pool add constraint pool_spent_check check (spent >= 0);
create table ascend_ai.alerts (
  member_id uuid primary key,
  seen integer not null check (seen > 0)
);
alter table ascend_ai.alerts enable row level security;
revoke all on ascend_ai.alerts from public,anon,authenticated;
create or replace function public.ascend_ai_v1(actor uuid,action text,nonce uuid,amount integer,model text,proof text)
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
