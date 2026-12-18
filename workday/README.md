# Offline Workday tracking fixtures

Run `node --test workday/*.test.mjs` with Node 24. The reducer and fixture adapter use fictional observations. This directory has no runtime connection to the dashboard, accounts, mailbox, employer sites or persistent storage.

Keep each member, employer and filing mailbox separate. A sign-in observation establishes only the matching account. A mixed dashboard can update matching roles only. Do not infer that two mailboxes share a login. Preserve ambiguous observations for human review without acknowledging them. Legacy IDs that were already evicted cannot be recovered.

The version 1 snapshots exercise migration in memory. No deployment migrates user data. Durable atomic storage, concurrent updates, retention and a separate activation decision remain open. Navigation hints must stay transient.
