# Offline application reporting

Run `node --test history/*.test.mjs` with synthetic input. No dashboard, private reader, export or database integration is enabled.

The report applies source, search and Eastern date filters before counting and paginating. Each eligible submitted attempt counts once, including a matched history and tracker pair. Distinct supported repeat attempts remain distinct. Drafts, duplicates, unverified automated claims and attempts held for review are excluded. Missing or disputed dates appear as Undated outside dated filters. Imported history earns no weekly activity credit.

| Measure | Numerator | Denominator |
| --- | --- | --- |
| Known outcomes | Eligible submissions with a supported outcome or interview milestone | Eligible submissions |
| Interviews among known outcomes | Known outcomes that reached interview | Known outcomes |
| Interviews overall | Eligible submissions that reached interview | Eligible submissions |
| Referrals | Referred eligible submissions | Eligible submissions |
| Referral conversion | Referred submissions that reached interview | Referred submissions |
| Contact replies | People with a dated reply on or after a dated send | People with a dated send, independent of application filters |

Empty denominators yield an unavailable rate. One interview in four submissions with two known outcomes gives 50% among known outcomes and 25% overall. A later rejection can remain visible while a completed interview or offer still counts. A tracker disposition that needs review cannot supply missing evidence.

Missing flags have no effect. A malformed or conflicting duplicate flag holds the whole linked attempt for review. Only boolean interview flags count. An invalid value is ignored and marked for review. If valid flags disagree the tracker correction takes precedence and a warning remains visible. That precedence does not establish chronology.
