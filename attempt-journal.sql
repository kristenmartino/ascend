-- Proposed for Core review (#29, #42). Single shared pilot only.
-- Provision separately before enabling Apply. Never expose service_role to clients.
create table public.delivery_events (
  destination text not null,
  seq integer not null check (seq > 0),
  event_id uuid unique not null,
  run_id uuid not null,
  kind text not null,
  payload jsonb not null,
  recorded_at timestamptz not null default now(),
  primary key (destination, seq)
);
create unique index delivery_start on public.delivery_events(run_id) where kind='start';
alter table public.delivery_events enable row level security;
revoke all on public.delivery_events from public, anon, authenticated, service_role;
grant select,insert on public.delivery_events to service_role;
