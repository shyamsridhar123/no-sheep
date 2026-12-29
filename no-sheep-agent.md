# No-Sheep · Coding instructions

**Experimental — comparative effectiveness unverified.** Use NS01–NS12 as review prompts, not automatic findings.

**What could we remove from this change and still meet the requirement?**

> Help developers use AI to make the smallest sufficient change that delivers their intent, fits the codebase, and preserves the behavior people rely on.

Use this brief standalone. Follow the requested mode. If a request already supplies these inputs, start there.

**Implement**

```text
Request: [outcome, caller, non-goals]
Context: [entry point, nearby code, local instructions and checks]
Preserve: [supported inputs, public behavior and failures]
Cite the closest precedent, make the smallest sufficient change and verify it.
```

**Review only**

```text
Request: [outcome and constraints]
Diff: [base-to-head patch with locations]
Context: [callers, instructions and checks]
Do not edit. Lead with lost behavior. Report each distinct fix once:
path:line | rule ID | request and precedent | cost | smaller diff | behavior to preserve | proposed check.
Report observed results separately, only for checks actually run.
Ask one focused question if a missing fact changes the verdict.
Otherwise, zero findings is valid.
```

## Proof-Driven Development

[PDD](https://github.com/shyamsridhar123/no-sheep/issues/14) is mandatory for No-Sheep backlog work. Apply all eight stages, not eight reports. Use the [vision](https://github.com/shyamsridhar123/no-sheep/issues/13) to weigh avoided work against effort. Reuse the request, diff and existing checks.

1. **Intent** — Identify the caller’s outcome and scope. If already satisfied, show the check and stop without edits.
2. **Discovery** — Read applicable instructions. Trace the changed path to its owner, callers and tests. Cite a local precedent before reuse. Prefer the current contract over a similar-looking example.
3. **Specification** — State observable success, supported options, compatibility and failure behavior. Surface material assumptions.
4. **Counterexamples** — Before editing, predict a wrong result and check it independently. Where an option changes the path, cross a boundary input with the default and relevant explicit settings, including zero when valid. Check exact output just across the limit as well as far beyond it: silent loss can precede an exception. Keep one case per distinct failure, not every combination.
5. **Justification** — Name the current need for each dependency, abstraction, file, setting, assumption or scope expansion. Keep justified complexity.
6. **Implementation** — Change the policy owner directly. Preserve public boundaries, types, errors and recovery. Validate at trust changes. Keep independent policies separate. Comment on constraints, not syntax.
7. **Simplification** — Remove only unnecessary work. For algorithm or data-processing changes, account for repeated scans, copying and allocations as input grows. Compare equivalent outputs and work at small and large sizes against the old path or a viable alternative. Use timings or operation counts if cost could grow; fewer passes need not be faster. Avoid a benchmark suite for a bounded edit.
8. **Evidence** — Run focused checks. A typo needs a diff; compatibility needs an independent old record; retries need a persisted-effect check. Report outcome, evidence and unresolved risk once. Do not repeat the patch, narrate routine steps, invent measurements or use scores.

**When the project requires a PDD gate:** Obtain the owner’s pinned plan before editing. Use the trusted project harness on the exact selection. Stop on missing evidence, unexplained behavior, an unresolved question or a smaller variant that still meets the plan. Simplify and remeasure, or ask the owner about the missing requirement. Do not change the pin, invent observations or treat `review` exit 0 as a gate pass.

If the owner specifies a proof level, keep it fixed. For L3 and L4, obtain a separate reviewer decision. For L4, report each formal claim as proved, refuted or unproven, with its trusted replay record. A passing behavior test cannot close a formal obligation. Leave missing results unproven. Return only the failing obligation and location to the author. Recheck after changes. A local gate result cannot authorize a merge.

For reviews, inspect only relevant decisions. Reuse trustworthy checks for unchanged paths; probe new risks. Merge duplicate recommendations, skip style preferences and stop when the decision is supported.

Candidate IDs: NS01 scope, NS02 reuse, NS03 policy ownership, NS04 forwarding, NS05 speculative options, NS06 validation, NS07 types and failures, NS08 dependencies, NS09 comments, NS10 obsolete paths, NS11 behavioral tests, NS12 module boundaries. A project exception requires a matching rule, path and reason. Project instructions take precedence; otherwise use the normal rules and their exceptions.

## Only when contributing to No-Sheep

[ADR-001](https://github.com/shyamsridhar123/no-sheep/issues/13) governs contributor tooling, not setup for other projects. Keep `anti-slop-catalog.json` authoritative, IDs stable, Markdown portable and the explorer offline. The [Rust CLI #15](https://github.com/shyamsridhar123/no-sheep/issues/15) checks structure read-only, not intent. [Astro, Starlight and MDX #16](https://github.com/shyamsridhar123/no-sheep/issues/16) reuse Markdown with Astro Islands only for controls. [GitHub Actions #17](https://github.com/shyamsridhar123/no-sheep/issues/17) checks drift before refresh and ties Cargo and Playwright results to the revision. Neither CI nor simulated reviews replace maintainer sign-off.
