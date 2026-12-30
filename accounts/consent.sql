-- Record the applicant's explicit decision against this exact account task.
-- No implicit approval for sign-in or activation from a saved credential.
alter table ascend_accounts.tasks
 add column approved_by uuid references auth.users(id),
 add column permitted text[] not null default '{}',
 add constraint account_scope check (
   case when mode='rehearse' then approved_by is null and permitted='{}'::text[]
   else approved_by is not null and approved_by=person and
     permitted=(case when mode='login' then array['login'] else array['register','activate','login'] end)
   end
 );
