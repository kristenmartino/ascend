# Backlog and verification

[Issue #21](https://github.com/kristenmartino/ascend/issues/21) is the live task list. Each task has one owning workstream, acceptance criteria and a test plan. Use [the PR template](.github/PULL_REQUEST_TEMPLATE.md) for changes and [the handoff prompts](docs/Handoffs.md) for the initial review and automation sessions.

| Priority | Use |
| --- | --- |
| [P0](https://github.com/kristenmartino/ascend/issues?q=is%3Aopen+is%3Aissue+label%3AP0) | Immediate correctness, safety and reliability work |
| [P1](https://github.com/kristenmartino/ascend/issues?q=is%3Aopen+is%3Aissue+label%3AP1) | Verification, follow-up fixes and usability |
| [P2](https://github.com/kristenmartino/ascend/issues?q=is%3Aopen+is%3Aissue+label%3AP2) | Later enhancements |

## Verification by change

Use Node 22.17+ or 24+ as described in [Setup.md](Setup.md). Use an isolated development checkout without production environment files. Build hooks can generate entry files. Review the diff before staging. These commands apply to implementation work. A read-only review can inspect test coverage without building or installing anything.

### Baseline

```sh
npm ci
npm test
npm run build
```

The default suite lists specific test files in `package.json`. Include new automated tests in that suite or document how to run them. A skipped browser test needs a separate result.

### Form and delivery changes

Set `ASCEND_TEST_CHROME` to an available local Chrome or Chromium executable. Run the following in an isolated test checkout. These browser tests use intercepted fixtures.

```sh
node --test delivery.test.mjs daily.test.mjs assist.test.mjs
ASCEND_TEST_CHROME="/absolute/path/to/chrome" node --test screening.test.mjs form-browser.test.mjs
```

Verify inspection sends no application. For confirmed attempts, verify one intercepted submission, the correct version, exact form responses and receipt. For an ambiguous result, verify no automatic retry. Include the stale or changed form path and a mixed batch.

### Review and AI changes

Use a separate checkout and the following fictional configuration for the review browser test. It intercepts the workspace requests and uses a mock model. Real on-device model quality needs a separate review with fictional materials.

```sh
NEXT_PUBLIC_SUPABASE_URL=https://ascend-test.invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fixture npm run build
ASCEND_REVIEW_TEST=1 node --test review-browser.test.mjs
```

### Data and reporting changes

```sh
node --test career.test.mjs workflow.test.mjs table-order.test.mjs review.test.mjs
```

Check a linked tracker and history pair, legitimate repeats, an enriched reimport, absent evidence and a changed preference. Verify permissions in a separate test environment and identify checks limited to mocks.

## Original acceptance checklist

1. Sign in with two authorized accounts. Verify a third cannot read or change rows or files.
2. Save an opportunity and reload. Import the same RocketJob export twice and verify counts stay stable.
3. Adjust score weights and verify rankings and explanations update together.
4. Edit an approved draft and verify submission is blocked until approved again. Test concurrent submissions.
5. Replan after an appointment. Verify no overlaps or helper assignments at zero availability.
6. Track interviews, networking and outcomes by source. Exclude drafts from weekly totals.

## Release record

For each release, record the issue and PR, deployed commit, previous working commit, test results including skips, outstanding risks and verification of the affected flow. Use the issue as the record. Keep live submissions out of release smoke tests.
