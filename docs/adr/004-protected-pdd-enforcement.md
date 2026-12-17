# ADR-004 · Protected PDD enforcement for unattended changes

**Accepted · December 16, 2026.** The maintainer approved the design and local validation in disposable repositories. Hosted execution and branch protection changes require separate authorization. This decision does not change [ADR-002](002-developer-tool.md), [ADR-003](003-experimental-agent-review.md), merge policy or release authority.

## Context

[NS-512](../../BACKLOG.md#ns-512) lets a trusted caller test whether smaller variants still meet a pinned plan. Its exit code can stop that caller, not another process. A patch author who also controls the plan, binary or observation producer can invent a passing run. `review` exit 0 is intentionally not a gate.

## Decision

For repositories that explicitly opt in, put the following controls outside the implementation agent’s write access:

1. The requirement owner freezes a plan and baseline, including the protected behaviors, expected counterexamples and whether contextual review is mandatory. Retain its pin independently of the branch. Changing the requirement invalidates prior work evidence.
2. On each proposed revision, a repository-controlled runner obtains the trusted CLI and harness independently of the candidate. Select the exact head and base. Never execute a command from a plan, review, or patch. If running target code is needed, require a separately approved isolated test environment, no ambient secrets, and explicit resource and network limits.
3. Measure baseline, candidate and smaller variants. Return only the failing obligation and location to the author. A revision, plan, required review or evidence change invalidates the outcome. No retry on missing intent; route contradictions and questions to the owner. A coding agent may propose a smaller patch on its own branch, not waive the check, weaken the oracle or merge.
4. Require the exact-revision gate as a protected check. Missing, timed-out, incomplete or inconclusive runs do not pass. Keep raw inputs and outputs private. No implicit model invocation, self-approval, automatic merge, release or deployment.

## Alternatives and consequences

Local `gate` needs no new permissions but can be skipped. A Git hook is bypassable and changes the checkout. A model verdict alone cannot establish a behavioral counterexample. A protected runner adds isolation and maintenance costs, and omission trials can be expensive or syntactically invalid. Keep narrow scopes and report unsupported cases rather than assuming they pass.

## Migration, verification and rollback

Test in a disposable repository before requesting hosted execution or branch settings. Compare local and protected outcomes. Challenge the runner with an edited plan, changed harness, stale head, missing job, swallowed test failure, redundant configuration, and a necessary compatibility branch. Require the same input identity at merge time. Preserve independent maintainer review and release checks. To roll back, pause automated changes, restore prior protection settings with owner authorization and return to explicit local review; do not reinterpret missing results as successes.
