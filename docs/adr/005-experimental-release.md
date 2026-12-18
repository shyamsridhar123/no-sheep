# ADR-005 · Separate an experimental release from effectiveness research

**Proposed · December 18, 2026 · [NS-511](../../BACKLOG.md#ns-511).** The maintainer endorsed the direction. Pending acceptance of this scope, [ADR-003](003-experimental-agent-review.md) and the [current release gates](../../CHANGELOG.md#release-gates) remain in force. Keep `0.1.0-dev`.

## Context

Can a developer install, use and remove No-Sheep without losing required behavior? Does its brief improve outcomes compared with ordinary AI coding? [Workflow checks](../../CHANGELOG.md#developer-workflow-checkpoint) can help answer the first question, not the second. The interrupted comparison remains incomplete. More runner rehearsals cannot supply the missing outcomes or measured effort.

## Proposed decision

For **experimental v0.1.0 on Linux and Windows only**, supersede ADR-003’s release exception. Defer [#7](../../BACKLOG.md#ns-301) and [#8](../../BACKLOG.md#ns-302) to research after release. Neither is passed, closed or replaced by a build. Stop pilot preparation for this release. Keep NS01–NS12 on Hold as review prompts, not validated recommendations or automatic findings.

Change only these dependencies in the release checklist:

| Current requirement | Required for this experimental release instead |
| --- | --- |
| ADR-003 and #7 comparison | Record acceptance of ADR-005 and review the public guidance for **Experimental — comparative effectiveness unverified**. No claims of time saved, fewer defects, superiority or endorsement. |
| #8 rule decisions | Have the maintainer review all twelve [Hold rows](../release/0.1.0-readiness.md#provisional-decision-matrix--8-pending-7) for candidate-only use, known harm and agreement across the catalog, brief, guide, CLI, site and offline explorer. No blanket Keep. Unresolved harmful guidance or a regression still blocks release. |
| [#9](../../BACKLOG.md#ns-401) after #8 | Verify scoped exceptions and precedence against that reviewed candidate set. A supported public import must survive; its private neighbor gets no waiver. |
| [#12](../../BACKLOG.md#ns-404) after #8, #9 and #11 | Require the candidate review, #9 and #11. Repeat enable → change → review → removal in **both live clients**. Check the experimental label in the release notes and fresh versioned bundle, then verify provenance, contents, links and offline use outside Git on the exact candidate. A development archive or simulation does not qualify. |

Retain [PDD](../../BACKLOG.md#ns-104), #1–5, #14, [ADR-001](../../BACKLOG.md#adr-001--tooling-and-documentation), [ADR-002](002-developer-tool.md) and [ADR-004](004-protected-pdd-enforcement.md). Keep NS-501–506, clean #15 → #11 → #16 → #17 verification, independent reviews, hosted checks, version authorization, release-owner clearance and merged-revision retest. Acceptance grants no model, data, execution, merge, tag, hosting or publication permissions.

## One post-release comparison

Plan one separately authorized, preregistered comparison of the released brief to inform v0.2.0. Use the [pairing, blinding, measurement and stop rules](003-experimental-agent-review.md#experimental-protocol), not its release exception. Use six new tasks across two repositories and two languages, including a bug, a feature and a justified no-op. Give ordinary and guided sessions identical settings, tools and 20 minutes each. Only the guided session gets the brief. Lock two independent blinded assessments per submission and measure active PDD and review time separately. Report failures first. No restarts, pooled rounds or replacement pairs. Fewer than six eligible pairs or a guided-only miss or regression stops advancement. Preserve all previous attempts, locks and dissent privately.

Use the [rubric](../../PILOT.md#release-rubric--set-before-attempts) for subsequent rule decisions only after maintainer review. Agent time is not human time. Validate with developers before making claims about developer outcomes. No later release inherits this exception.

## Alternatives and consequences

Waiting for the comparison preserves the original sequence but delays feedback on installation and actual use. Calling earlier simulations validation would overstate the evidence. Shipping an experiment risks users mistaking a prompt for a verdict; the label, counterexamples and independent review are required even if every test passes.

## Migration, verification and rollback

After acceptance, update the [change-control sequence](../../CONTRIBUTING.md#change-control--v010), backlog, worksheet, advisory prompts, checklist, [pin](../../scripts/release-gates.mjs) and tests together. Preserve the historical decisions. Require the replacement reviews, #9, #11 and explicit maintainer authorization before version alignment. Rebuild and repeat release checks on the new revision.

Prove that an old fully checked list, a missing candidate review, a duplicate gate or an unchecked owner row still blocks Pages. Check that all twelve rows remain on Hold. If the scope is withdrawn, stop distribution, revert the policy and pin together on a reviewed branch and restore the prior gates without crediting missing evidence. Withdraw any affected bundle; never move a tag.
