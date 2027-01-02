-- Apply once after browser.sql inside one operator transaction. FOR SHARE
-- requires UPDATE privileges. Keep those exclusively with the journal owner.
do $$
begin
 if current_user <> 'postgres' or
    pg_has_role('postgres','ascend_journal_writer','SET') or
    has_schema_privilege('ascend_journal_writer','delivery_private','CREATE') or
    not has_schema_privilege('ascend_journal_writer','delivery_private','USAGE')
 then raise exception 'Unexpected journal setup'; end if;
end $$;
grant ascend_journal_writer to postgres with set true, inherit false granted by postgres;
grant create on schema delivery_private to ascend_journal_writer;
set local role ascend_journal_writer;
create function delivery_private.browser_epoch(member_id uuid) returns uuid
 language sql security definer strict set search_path=pg_catalog as $$
 select epoch from delivery_private.epochs where owner_id=$1 for share
$$;
revoke all on function delivery_private.browser_epoch(uuid) from public,anon,authenticated,service_role,ascend_delivery_runtime;
grant execute on function delivery_private.browser_epoch(uuid) to postgres;
reset role;
revoke create on schema delivery_private from ascend_journal_writer;
revoke ascend_journal_writer from postgres granted by postgres;

-- Preserve the installed function's owner, signature, ACLs and every other check.
do $migration$
declare
 gate regprocedure:='application_review.browser_gate(uuid,uuid,text,bigint,uuid,text,text)'::regprocedure;
 src text:=pg_get_functiondef(gate);
 old_read text:='select epoch into gen from delivery_private.epochs where owner_id=person for share;';
begin
 if cardinality(string_to_array(src,old_read))<>2 or
    (select proowner from pg_proc where oid=gate)<>'postgres'::regrole or
    pg_has_role('postgres','ascend_journal_writer','SET') or
    has_schema_privilege('ascend_journal_writer','delivery_private','CREATE') or
    exists(select from unnest(array['anon','authenticated','service_role','ascend_delivery_runtime']) role_name
           where has_function_privilege(role_name,'delivery_private.browser_epoch(uuid)','EXECUTE'))
 then raise exception 'Unexpected browser gate or role permissions'; end if;
 execute replace(src,old_read,'gen:=delivery_private.browser_epoch(person);');
end $migration$;
