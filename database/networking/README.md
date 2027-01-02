# Private networking reservations

Draft for #85 on the single-workspace schema. This directory is outside automatic migrations. It does not send messages, approve applications, or enable a UI.

## Verification

Use a clean checkout on a Mac with Docker Desktop running, Supabase CLI, Node 24+ and Bash. Run `bash database/networking/verify-local.sh`. The launcher creates an isolated local stack and three fictional Auth users, tests the real private record client and RPC over loopback, then removes the stack. It rejects other Docker targets. The first run may need images. Do not point these fixtures at a persistent database.

For direct PostgreSQL verification use an empty disposable cluster with Supabase roles and an auth.uid() test fixture. Load schema.sql, career.sql and guards.sql in that order. Check both lock orders with separate authenticated sessions. The first transaction to hold the membership lock must finish before a conflicting member deletion or write can complete. Recheck membership after revocation. Verify a failed or rolled-back reservation leaves no new claim.

## Integration boundary

1. A trusted service resolves one canonical contact ID across owners, verifies identity, permission, prior outcomes, holds and the exact reviewed draft. Use service_role on a trusted server only. Call networking_policy with epoch zero to initialize a contact or the current epoch to change consent. Every successful update advances that epoch. Call networking_issue with the member, exact item key, expected revision, canonical contact and current epoch. It locks membership, contact and draft and returns a permit valid for 15 minutes. A null result requires review. A client-supplied name, approval flag or contact ID is insufficient. The private tables have no client grants. The application must still supply the trusted verification and outcome recording paths. Never forward unchecked client arguments to the service functions.
2. Store only the opaque permit identifier with the owner's review. Use the signed-in user's token for public.networking_claim. Send the permit UUID as p_permit and the action as p_action. Never expose a second member's identity, contact mapping or decision. Unknown results block progress.
3. A reserve retry can return reserved again for that permit. Two members cannot reserve the same canonical contact. An owner may cancel an unused permit even after the draft changes. Cancellation only retires that permit. Reissuing after cancellation, expiry or regrant requires a fresh reviewed revision. Never auto-edit a draft to obtain one. Keep the existing revision equality filter on PATCH. The trigger also requires exactly one step forward on every private update, including non-networking rows.
4. Call begin_handoff only following a fresh explicit user action. A successful result is handoff_started and records uncertainty, never Sent. Only act after commit. A timeout or lost acknowledgment requires reconciliation. A retry by the owner returns reconcile after a handoff starts. Another reserve can retire an expired or stale draft reservation only before handoff. A policy change cancels unused permits. Uncertainty and sent blocks persist across consent changes and membership revocation. A trusted reviewer should retire proven unused reservations, preserve uncertain outcomes and record actual sent evidence separately. Advance the contact epoch on any eligibility change including a regrant. Do not reuse contact IDs or epoch values.
5. Remove access by deleting membership. Once that transaction commits, earlier writes have completed or failed. It cannot undo an already committed handoff. Retain blocks on uncertain and sent rows. Clear cached decisions when sessions change. There is no enforcement over untracked outreach outside Ascend.

## Recovery boundary

A public-schema-only backup omits networking_private. Before any release, include contacts, permits, constraints, triggers and grants in a consistent encrypted backup and verify a restore with synthetic data. In a fresh session, verify that a restored uncertain or sent handoff still blocks a different owner and that old consent versions remain invalid. Keep handoffs disabled after restore until any events newer than the backup have been reconciled. Never recreate empty claim tables and resume outreach on the assumption that no records means no history.

## Release and rollback

Core must confirm compatibility with existing record writers, including administrative jobs without auth.uid(), validate the issuer and final reconciliation, and run authenticated API and UI checks. Do not apply to a hosted project as part of this test. To disable claims, first stop handoffs and revoke authenticated execute on public.networking_claim(uuid,text). Preserve the private tables and revision checks while reconciling outstanding claims. Never drop the history to resolve a conflict.
