# Claude Code review for Ascend

Read [AGENTS.md](AGENTS.md) and the [backlog](https://github.com/kristenmartino/ascend/issues/21). The current review brief is [issue #25](https://github.com/kristenmartino/ascend/issues/25). The [handoff prompt](docs/Handoffs.md#claude-code) can be reused in a fresh session.

For this independent review, inspect the code read-only and return the report in chat. Identify the commit reviewed. If a test is useful, use only fictional input and non-writing checks in an isolated copy. Do not edit the working tree, post comments, create PRs, change any environment, contact employers or use production credentials. Core handles triage and any follow-up implementation.

Prioritize concrete user impact. For each finding include severity, confidence, file and line, trigger, impact, minimal proposed fix and a regression test. Separate existing issues from new findings, observations from hypotheses, and checks actually run from recommended checks. End with any release blockers and the top three next actions.
