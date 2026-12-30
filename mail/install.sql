-- Apply once in an operator transaction. Provision the runtime login separately.
create role ascend_mail_runtime nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls connection limit 4;
create schema ascend_mail;
revoke all on schema ascend_mail from public;
create table ascend_mail.store(
  owner_id uuid primary key references auth.users(id) on delete cascade,
  envelope text check (octet_length(envelope) between 16 and 1048576)
);
revoke all on ascend_mail.store from public;
grant usage on schema ascend_mail to ascend_mail_runtime;
grant select, update(envelope) on ascend_mail.store to ascend_mail_runtime;
alter table ascend_mail.store enable row level security;
create policy single_mailbox on ascend_mail.store for all to ascend_mail_runtime
using (owner_id::text = current_setting('ascend.mail_owner',true))
with check (owner_id::text = current_setting('ascend.mail_owner',true));
alter role ascend_mail_runtime set search_path to pg_catalog;
alter role ascend_mail_runtime set lock_timeout='3s';
alter role ascend_mail_runtime set statement_timeout='5s';
alter role ascend_mail_runtime set idle_in_transaction_session_timeout='55s';
