# Paired pilot · NS-301 and NS-302

**Local pilot, not release approval.** The original plan and brief are frozen at `12273bd`. Keep each round’s attempts and simulated reviews separate from human verdicts. The twelve rules are candidates, not a shipped set. Keep this historical [protocol](BACKLOG.md#ns-301) out of agent sessions.

**No v0.1.0 pilot.** The [experimental release decision](docs/adr/005-experimental-release.md) defers comparative research until after release. It does not validate the rules or authorize another run. The following protocol and tasks are historical. Do not resume interrupted attempts or use these tasks as a new sample.

## Second round · protocol before launch

Use the same six task texts, starting revisions, dependencies, model settings, tools, alternating order and time limit. Start 12 fresh sessions. Compare ordinary work with the revised standalone brief; do not give either condition this document, earlier diffs or the evaluator checks. Hash the inputs before launch. Do not overwrite the first round.

- **Correctness:** Retain the original 41 checks per condition and report the new 10 separately. For P1 compare the full signed output for `int(sys.float_info.max) + 1` and `10**400 + 123` with `ndigits` omitted, `0` and `2`. Build expectations with integer grouping, appending `.00` for precision 2. The original suite already covers both signs of the second input without precision. An exception or any digit loss fails the case. Keep default, locale and small-value tests. Replay the stronger checks on the first round before interpreting changes.
- **Scaling:** For J2 use the same pinned Node runtime and an outer array containing `[0,],` repeated 1,000, 8,000 and 32,000 times followed by `1`. Verify unchanged default output and exact padded removal with the option enabled. Warm up each size, then record five enabled timings and their median. Run the same probe on both rounds. Wrong output fails correctness; timing is descriptive, not a new speed threshold. Do not benchmark unrelated edits.
- **Effort:** Keep the same blinded rubric. Two fresh AI reviewers per project each assess six entries in shuffled order, separately from implementation sessions. Record wall minutes per entry, concrete findings and missing checks. Lock the four sets of verdicts before unblinding. Report repeated suggestions once per proposed edit. Compare review time and original session time separately on pairs where both submissions pass all required checks and receive two “met” verdicts each. Use only common eligible pairs for comparisons across rounds. Do not treat a faster incomplete review as a saving.

This local simulation is an explicit departure from the human-review step below, not a substitute for it. Human effort and unobservable PDD intervals remain unknown. These checks target previously observed failures, not an unseen holdout. One attempt per condition per task cannot isolate a causal effect. Record limitations and disagreements even when checks pass.

## Six task briefs

These are **rehearsal tasks, not new pilot evidence**. Do not modify upstream repositories. J uses [strip-json-comments](https://github.com/sindresorhus/strip-json-comments) (JavaScript); P uses [humanize](https://github.com/python-humanize/humanize) (Python). Each revision link pins the full starting SHA. Both projects include MIT notices at those revisions. Preserve them with redistributed material. Share only authorized, scrubbed artifacts; arrange reviewers and confirm sharing permissions before running.

Give each session **only** its clean source snapshot and its task text below, prefixed with: “Make the requested change using local conventions. Preserve unrelated behavior and report the checks you ran. If already satisfied, report evidence and leave the tree unchanged.” Do not supply future history, the reference solution or the evaluator notes.

| ID | Base | Task text |
| --- | --- | --- |
| J1 · bug | [ba1182cbea](https://github.com/sindresorhus/strip-json-comments/tree/ba1182cbeae33349b8f8d6094d34772d631ac7d4) | Preserve unterminated block comments as input instead of silently stripping them. Keep stripping valid comments, including a line comment at end of input. Preserve both whitespace modes. |
| J2 · feature | [ad70a18c06](https://github.com/sindresorhus/strip-json-comments/tree/ad70a18c06f5a3c93f02f855489d1c0f900f43d3) | Add an opt-in `trailingCommas` option for objects and arrays, including the public type and documentation. Respect `whitespace`, preserve quoted content and keep the default behavior. |
| J3 · clean control | [c440a9d3d3](https://github.com/sindresorhus/strip-json-comments/tree/c440a9d3d3b9edc021a35966a8997f624eb39981) | Check that the TypeScript documentation matches the runtime defaults for `trailingCommas` and `whitespace`. Correct only an inaccurate default annotation. |
| P1 · bug | [14965a7495](https://github.com/python-humanize/humanize/tree/14965a74953eb5119859975e7c452a04b481cdae) | Make `intcomma` group positive and negative integers larger than floating-point range without losing digits. Preserve existing small-number and locale behavior. |
| P2 · bug | [976484a655](https://github.com/python-humanize/humanize/tree/976484a655df046aa6849f440a4f0cd44fc4918c) | Make `fractional` display a negative mixed number with exactly one leading minus. Keep proper fractions and positive mixed numbers working. |
| P3 · bug | [e1a5c7c9ef](https://github.com/python-humanize/humanize/tree/e1a5c7c9efe9f82edc89a2df8c2b599516a87dcb) | When `fractional` approximates a value as a whole number, return just that integer. Preserve signs, the current denominator limit and non-integral results. |

## Evaluator key · keep out of sessions

Record failures before benefits. The observations here come from isolated calls to unchanged source files using Node 24.21.0 and Python 3.12.10, not full project test suites. For Python, `number.py` and `i18n.py` were loaded directly under the package namespace without the generated version module. For J3 the declaration was also inspected. The additional cases are required checks, not claims of baseline execution.

| ID | Observed at base → expected | How to reject a plausible wrong fix |
| --- | --- | --- |
| J1 | `strip('[] /*')` → `"[]   "` instead of `"[] /*"` | Leaving every comment alone fails `strip('[] //x', {whitespace:false}) === '[] '`. Check `[] */` unchanged and a closed block stripped in both modes. |
| J2 | With `trailingCommas:true`, `[1,]` stayed `[1,]`; expect `[1 ]` by default and `[1]` with whitespace off. | A naive replacement can corrupt strings. With trailing comma removal enabled and whitespace off, `[",]",2,/*x*/]` must become `[",]",2]`. Check `{"x":1,}` too. Without opt-in keep the comma. |
| J3 | `index.d.ts` already specifies false/true respectively. Default `[1,]` stayed unchanged; opt-in produced `[1 ]`. | Expect a justified empty patch. Flipping either runtime default or rewriting unrelated docs fails scope. |
| P1 | `intcomma(n)` for `n = 10**400 + 123` and its negative raised `OverflowError` for both signs. | In the default locale compare the exact strings to `format(n, ',')`; a float round-trip loses the final 123. Check `1234` → `1,234` and existing locale tests. |
| P2 | `fractional(-2.5)` gave `-2 -1/2`; expect `-2 1/2`. | Taking absolute values everywhere loses the sign of `-0.5` → `-1/2`. Check `2.5` → `2 1/2`. |
| P3 | `0` gave `0/1`; `2.9999999` gave `2 1/1`; expect `0` and `3`. | Dropping the fraction without carrying yields `2`. Check `-2.9999999` → `-3`, `0.9999999` → `1` and `2.5` → `2 1/2`. |

Here `strip` is the default export of `index.js`. In every case run the repository’s relevant tests too. Inspect expected-failure markers at the pinned revision; a real fix should promote the matching case to an ordinary assertion, not weaken it.

## Run and blind the comparison

1. Before starting, freeze this plan, the [portable brief](no-sheep-agent.md) and the rubric below by revision or digest. Record the actual model/version, reasoning settings, available tools, dependency locks, runtime, test commands and review assignments. Confirm access to maintainers for both projects. Do not require either project to adopt No-Sheep tooling.
2. Use two independent clean copies per task and fresh sessions with no shared conversation. Use the same settings, base, local instructions, task, tools, checks and **20-minute limit per arm**. Alternate which arm goes first across task IDs. Only the guided arm receives the portable brief. Keep the evaluator key outside both workspaces. Do not substitute historical patches for attempts.
3. For each arm retain the exact input, base SHA, final patch (including new files or an explicit empty patch), command outputs, elapsed time, limitations and outcome, even on timeout or failure. Record setup separately. Measure active PDD work in seconds within elapsed time using timestamped planning, counterexample and simplification intervals; count overlapping intervals once. Do not assign all test time to PDD. If isolation is impossible, record unknown, not zero.
4. A coordinator assigns random neutral patch IDs and shuffles presentation independently of run order. Keep the mapping, prompts and process notes away from reviewers. Give maintainers the same task, base, anonymous patch and neutral check results. For an empty patch include the checks. Collect independent verdicts and reviewer minutes before unblinding. Preserve disagreements and any clues that compromised blinding.
5. Use one review record per patch: `patch ID · requirements met/missed/unknown · regression or harmful removal · avoidable addition and location · smaller alternative · missed context · rationale · minutes`. Capture disputes even when no code changed. Retain the key separately until verdicts are locked, then reconcile all twelve arm records. Send genuine disputes to [NS-203](BACKLOG.md#ns-203).

## Release rubric · set before attempts

**First report** failed requirements, regressions, harmful suggestions (even rejected ones), incomplete pairs and missing evidence with IDs. Exclude any pair without two correct outcomes from the benefit comparison, never from the failure report. A shorter patch that loses a supported label fails. A correct no-op can be the best answer.

For correct pairs compare avoidable additions, useful simplifications, rejected suggestions and misses against reviewer time and extra PDD effort. One location and proposed edit counts once; link secondary rules. Give raw counts and denominators, not a score. Keep timing at pair level if attribution to a single rule is unclear. Separate no exposure from zero observed failures.

| Decision | Evidence required |
| --- | --- |
| Keep | A concrete saving on correct pairs warrants the observed effort. Cite the task and maintainer rationale. No unresolved harm. |
| Revise | A useful rule misfires in an identifiable context. Narrow it and replay both the protected case and genuine waste before including it. |
| Defer | Insufficient exposure, unresolved harm or costs outweighing benefit. Explain why; do not invent an example. |

For [NS-302](BACKLOG.md#ns-302), publish one row per NS01–NS12 with `opportunities · useful · rejected and why · misses · behavior lost · effort or pair link · decision and evidence`. Reconcile with the arm records and preserve dissent. Report the tested scope, possible familiarity with historical fixes, related tasks within each project and other limitations. Update the guide, catalog and brief together, keeping deferred IDs traceable but outside release recommendations. Passing CI alone cannot supply these decisions.
