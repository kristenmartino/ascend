-- Private, server-only. Never grant the web client access to artifacts or events.
create schema application_review;
revoke all on schema application_review from public;
create table application_review.material (
  owner_id text not null, job_id text not null, revision integer not null check (revision>0),
  digest text not null check (digest ~ '^[0-9a-f]{64}$'), packet jsonb not null,
  saved_at timestamptz not null default clock_timestamp(),
  primary key(owner_id,job_id,revision),
  unique(owner_id,job_id,revision,digest)
);
create table application_review.intent (
  id uuid primary key, owner_id text not null, job_id text not null, destination text not null,
  revision integer not null, digest text not null, binding text not null,
  reviewed_at timestamptz not null default clock_timestamp(),
  foreign key(owner_id,job_id,revision,digest)
    references application_review.material(owner_id,job_id,revision,digest),
  unique(owner_id,job_id,revision)
);
create table application_review.event (
  seq bigint generated always as identity primary key,
  intent_id uuid not null references application_review.intent(id),
  stage text not null check (stage in ('upload','final','confirmed','stopped','unknown')),
  detail text not null, recorded_at timestamptz not null default clock_timestamp(),
  unique(intent_id,stage)
);
create unique index one_outcome on application_review.event(intent_id)
  where stage in ('confirmed','stopped','unknown');
create index by_destination on application_review.intent(owner_id,destination);
-- The service role needs only USAGE on the schema and SELECT and INSERT on
-- these tables. No client RPC, edit, delete, history override or send grant.
revoke all on all tables in schema application_review from public;
