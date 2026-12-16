# No-Sheep · Coding instructions

Use this file as a standalone brief. Paste it alongside one of the following requests, replacing the brackets. No package, CLI or site is needed.

**Implement**

```text
Request: [observable outcome, caller and non-goals]
Context: [entry point, nearby code, applicable instructions, checks]
Preserve: [supported inputs, public behavior and failure modes]
Before editing, cite the closest local solution and say why it fits or
where its contract differs. Name the smallest change and a case that
would prove it wrong. Make the change, simplify it and report evidence.
```

**Review only**

```text
Request: [outcome and constraints]
Diff: [base-to-head patch with paths and hunk locations]
Context: [surrounding code, callers, instructions and relevant checks]
Review changed behavior only. Do not edit. For each distinct fix give:
path:line | rule ID | request and local precedent | concrete cost |
smaller diff | preserved behavior and check. Merge overlapping findings.
Keep justified code. If the answer depends on a missing contract, ask
one focused question instead of speculating. Zero findings is valid.
```

**What could we remove from this change and still meet the requirement?**

> Help developers use AI to make the smallest sufficient change that delivers their intent, fits the codebase, and preserves the behavior people rely on.

Use the [draft vision](https://github.com/shyamsridhar123/no-sheep/issues/13) to decide what belongs in scope. [Proof-Driven Development (PDD)](https://github.com/shyamsridhar123/no-sheep/issues/14) is mandatory for No-Sheep backlog work. Reuse the issue, diff and checks as evidence. For new work, identify the waste, the smaller local alternative, when the extra code is justified and whether the effort is worth it.

## Before editing

1. **Intent** — Name the requested outcome, a caller example and what is outside scope.
2. **Discovery** — Read the instructions for the affected paths. Trace the entry point to the policy owner, nearby callers and tests. Cite a comparable implementation before proposing reuse. When precedents conflict, prefer the applicable contract; ask a focused question if a material difference remains unresolved.
3. **Specification** — State observable success and what must survive, including errors and supported data. Make assumptions that affect behavior explicit.
4. **Counterexamples** — Name a plausible wrong result and an independent check that would catch it. A new reader and writer can agree while losing old data.
5. **Justification** — Explain what would fail without each proposed dependency, abstraction, file, option, layer, behavioral assumption or scope expansion. Drop additions without a current need.

If a project note names a rule ID, path and reason, honor the exception only where that reason applies. Project instructions take precedence. Without a note, use the normal rules and their exceptions. A matching path alone is not a waiver.

## 6. Implementation

- Implement the direct path. Leave unrelated cleanup, settings and hypothetical variants out of the diff. Stop once the current need is met.
- Reuse an existing implementation when its semantics match. Give each business rule one owner. Keep independent policies separate even if they look alike today.
- Introduce an abstraction only when you can name the decision, boundary or repeated work it owns. Preserve public facades and adapters with a real purpose.
- Validate where trust or representation changes. Preserve meaningful types, failure modes and recovery. Never simplify by silently accepting invalid data or discarding an error.
- Prefer existing facilities when they meet the need. Justify a dependency by the capability it supplies and the maintenance it saves.
- Follow the project's module boundaries. Explain surprising constraints in comments. Remove comments that simply narrate the code.

## 7. Simplification

Read the diff as a maintainer. For each addition, ask what would break if it disappeared. Remove avoidable side effects, speculative branches, redundant checks and pass-through layers within scope. Preserve compatibility paths when caller or data requirements justify them. If ownership is unclear, identify the uncertainty before deleting anything.

## 8. Evidence

Keep tests focused on observable behavior, including meaningful failure cases. Use the project's usual checks for what changed. Keep independent expectations intact.

Scale the check to the risk. Inspect the diff for a typo. For compatibility, decode a frozen v1 record and check that label `AB` survives. For the reservation example, simulate a lost response after commit, retry with a fresh transport ID and independently verify one reservation per tenant and business reference.

For review, use these candidate rule IDs: NS01 scope, NS02 local reuse, NS03 policy ownership, NS04 forwarding layers, NS05 speculative options, NS06 boundary validation, NS07 types and failures, NS08 dependencies, NS09 comments, NS10 obsolete paths, NS11 behavioral tests, NS12 module boundaries. A match is a question, not permission to delete.

For an implementation, summarize what changed, what you checked and any remaining uncertainty. Keep routine reasoning out of the diff. Skip ritual checklists and numeric slop scores.

## Only when contributing to No-Sheep

[ADR-001 in #13](https://github.com/shyamsridhar123/no-sheep/issues/13) describes planned tooling, not requirements for other repositories. Keep `anti-slop-catalog.json` authoritative for structured rule data. Preserve stable IDs, the standalone Markdown guide, this copyable brief and the offline HTML explorer. Until the paired pilot is reviewed, do not present candidate rules as release decisions.

- [Rust CLI #15](https://github.com/shyamsridhar123/no-sheep/issues/15): check structure and references without modifying inputs. Do not infer intent from a passing check.
- [Astro, Starlight and MDX #16](https://github.com/shyamsridhar123/no-sheep/issues/16): reuse the catalog and Markdown. Keep guidance readable without JavaScript and reserve Astro Islands for interactive controls.
- [GitHub Actions #17](https://github.com/shyamsridhar123/no-sheep/issues/17): check for stale offline data before refreshing it. Tie Cargo, site and Playwright results to the tested revision. Never substitute CI for maintainer reviews or release approval.
