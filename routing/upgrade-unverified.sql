-- Run once on an existing installation. No request is closed by this migration.
alter table ascend_ai.calls add column unverified_maximum boolean not null default false
  check (not unverified_maximum or (charge is not null and charge=reserved and settled is not null));
