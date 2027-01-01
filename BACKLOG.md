# No-Sheep backlog

**Next · [v0.2.0](#v020)** — [First useful review](#ns-714). Can a new developer select the intended change, make a keep, cut or ask decision and name a caller check within five minutes? [Record the first attempt](#ns-604) before drawing a conclusion.

<a id="p0-checkpoint"></a>

**P0 development checkpoint closed · December 22, 2026 · 30/30 accounted for.** The [December 21 checkpoint](https://github.com/shyamsridhar123/no-sheep/blob/3faf9106d9f6a1607c2cc81d0e574966d96d3985/BACKLOG.md) covered 20 items, including the simulated [first decision](#ns-705) and [client setup](#ns-708). At the maintainer’s request, [nine more items used simulations](docs/release/0.2.0-quality.md#p0-development-simulation) and macOS distribution was skipped. That gives **29 completed in scope and one excluded**.

The checkboxes below track this development scope. The original evidence requirements remain under each item. The [human walkthrough](#ns-604), formal work, research, hosted activation and signed distribution remain open outside the checkpoint. No performance or release decision follows.

| Items | Checkpoint result | Still required outside the checkpoint |
| --- | --- | --- |
| [NS-515](#ns-515) | Simulated publication and withdrawal | Separate owner decisions and a live isolated merge-boundary test |
| [NS-516](#ns-516) and [NS-702](#ns-702) | Exercised seven control inputs at the CLI | Owner freeze, production Verus proof, mutation controls and independent replay |
| [NS-701](#ns-701) and [NS-703](#ns-703) | Simulated correction and traversal reuse | Two owner-selected production changes with proof and replay |
| [NS-104](#ns-104), [NS-301](#ns-301), [NS-302](#ns-302) and [NS-704](#ns-704) | Reconciled fictional pairs, effort, dissent and twelve example dispositions | Authorized blinded comparison, measured effort and maintainer decisions |
| [NS-707](#ns-707) | Skipped by request | Signed and notarized archive verified on a clean Apple Silicon Mac |

**v0.1.0 product test:** In an existing Git repo, a developer can enable No-Sheep, make an agent-assisted change, and get a contextual review that shows what to remove, keep or ask about without losing required behavior. Start with the [developer tool](#developer-tool), not the site build. The [brief](no-sheep-agent.md) also works manually.

## Draft vision [#13](https://github.com/shyamsridhar123/no-sheep/issues/13)

> Help developers use AI to make the smallest sufficient change that delivers their intent, fits the codebase, and preserves the behavior people rely on.

**What could we remove from this change and still meet the requirement?**

Apply the four questions in [the vision issue](https://github.com/shyamsridhar123/no-sheep/issues/13) when proposing or prioritizing work. Identify the waste, the simpler approach that fits this repository, a case where the extra complexity is justified, and the cost to developers.

## Developer tool

[ADR-002](docs/adr/002-developer-tool.md) was **accepted on December 16, 2026**. NS-501–516 are local issue IDs, not GitHub numbers. Build and verify the P0 slices in this order. In this local queue a check means development evidence, not release or GitHub sign-off. See the [checkpoint proof](CHANGELOG.md#developer-workflow-checkpoint). [NS-104](#ns-104) applies throughout.

| Priority | Developer outcome | Depends on | Local work |
| --- | --- | --- | --- |
| P0 | Start and understand a rule | [brief](#ns-102), [catalog](#ns-405) | [NS-501](#ns-501) |
| P0 | Select the exact change | NS-501 | [NS-502](#ns-502) |
| P0 | Identify relevant project instructions | NS-502, [local conventions](#ns-103) | [NS-503](#ns-503) |
| P0 | Get a contextual decision with evidence | NS-503, [review contract](#ns-201) | [NS-504](#ns-504) |
| P0 | Enable and remove the tool in both clients | NS-504 | [NS-505](#ns-505) |
| P0 | Prove the workflow on real repositories | NS-505, [pilot protocol](#ns-301) | [NS-506](#ns-506) |
| P1 | Review a PR without a second engine | NS-506, [CI](#ns-407) | [NS-507](#ns-507) |
| P1 | Ask about justified vs redundant code | NS-504 | [NS-508](#ns-508) |
| P1 | Request a reviewer explicitly | NS-507, NS-508 | [NS-509](#ns-509) |
| P1 | Verify portable development archives and upgrades | NS-505, NS-507 | [NS-510](#ns-510) |
| P0 local | Enforce proof on a selected change | NS-502–504, NS-508, NS-104 | [NS-512](#ns-512) |
| P0 local | Rehearse a repository-controlled PDD check | NS-512, [ADR-004](docs/adr/004-protected-pdd-enforcement.md) | [NS-513](#ns-513) |
| P0 local | Supervise the complete PDD attempt | NS-513 | [NS-514](#ns-514) |
| P0 local PoC | Check AI-generated proofs of `assess` with Verus | NS-512, [ADR-006](docs/adr/006-verus-assess.md) | [NS-516](#ns-516) |
| P0 activation | Require fresh evidence on `main` | NS-514, owner authorization | [NS-515](#ns-515) |
| P0 release | Reconcile experimental v0.1.0 evidence | NS-506, NS-509, NS-510, [ADR-005](docs/adr/005-experimental-release.md) reviews, #9, #11, #12 | [NS-511](#ns-511) |

<a id="ns-501"></a>

### NS-501 · P0 · Initialize without taking over the repository

- [x] `init` creates the canonical brief once at the worktree root. `verify` checks it without repair. `explain <id>` shows the candidate rule, smaller alternative and exception without requiring a checkout. Preserve `check` and its exit codes.

**PDD proof:** Run twice from a nested directory in an unborn repo. Compare bytes, modification time, agent files and index. Reject conflicting files, links, non-repos and unknown IDs. A green setup is not an installation or test pass.

<a id="ns-502"></a>

### NS-502 · P0 · Review exactly what the author selected

- [x] Accept exactly one of `--staged` or `--base <ref>` and report scope, endpoints, paths and unified patch. Work from subdirectories. No target-repository writes, fetching, external diff tools or text conversion.

**PDD proof:** Stage one value, then edit it again. Compare against Git, including an initial commit, space in a name, delete/add and a diverged base. Ignore untracked and unstaged bytes. Fail visibly on unsupported binary data, oversized output, unresolved index or missing base; distinguish an empty diff.

<a id="ns-503"></a>

### NS-503 · P0 · Scope context to each changed path

- [x] Identify tracked instruction paths from root through the file's parent at the selected index or commit. Supply local patch context. Do not treat an instruction in a sibling or an edited worktree file as evidence.

**PDD proof:** Compare two sibling modules with a common root and conflicting nested instructions. Verify missing and non-regular files, staged-only changes and a different HEAD. Surface uncertainty to the reviewer. Do not implement exception waivers ahead of [#9](#ns-401).

<a id="ns-504"></a>

### NS-504 · P0 · Turn the patch into a defensible review

- [x] Give a reviewer intent, patch, applicable instructions and location-backed questions in text and JSON. A local signal without contract evidence is not a finding. No model call by default.
- [x] Complete the reviewer round trip: validate evidence against the selected change, reject stale or malformed results and deduplicate edits. Distinguish pending, ask, keep, zero findings and actionable results. Include the [finding fields](docs/adr/002-developer-tool.md) and show proposed versus executed checks.

**PDD proof:** Compare a new private forwarder with a nearby direct call, a supported public facade, and a wrapper translating an error. Reuse the [same NS01 patch](#ns-601) under three requirements. Missing intent must not become a removal. A reviewer failure must not become approval.

<a id="ns-505"></a>

### NS-505 · P0 · Enable and undo Codex and Claude Code integration

- [x] Preview a project-only reference to the existing brief. Require explicit installation. Repeated enable and removal preserve user-owned bytes. No global settings, hooks, automatic staging or silent client execution.

**PDD proof:** Exercise both clients with absent, existing, edited and conflicting instructions. Compare files before/after, require evidence each client actually consumed the brief, and refuse to remove edited content. Packaging stays in [#12](#ns-404).

<a id="ns-506"></a>

### NS-506 · P0 · Rehearse a first useful decision end to end

- [x] In two disposable repositories run enable → change → review → caller check → removal on both clients. Record revision, observed behavior, reviewer, effort and limitations privately. No raw customer patches in telemetry.

**PDD proof:** Include a clean control, justified complexity, a regression that would look smaller, and an interrupted review. Confirm zero writes on render vs one on open, and compare checkout state after removal. Keep [rule decisions](#ns-302), human sign-off and [release gates](CHANGELOG.md#release-gates) independent.

<a id="ns-507"></a>

### NS-507 · P1 · Reuse local review for pull requests

- [x] Bind the same report to reviewed commits with minimal read permissions. No public posting, model disclosure or merge gate by default.

**PDD proof:** Compare local and PR evidence on identical commits. Reject stale heads, shallow missing bases and incomplete reviews; a fork must not gain credentials.

<a id="ns-508"></a>

### NS-508 · P1 · Expand deterministic questions

- [x] Reuse the selected patch, canonical candidate IDs and evidence fields. Ask only when local context supports the question. No finding by default.

**PDD proof:** Check precise line numbers, unrelated context, supported error translation and explanatory comments. Compare small and large equivalent diffs. Keep NS04 behavior.

<a id="ns-509"></a>

### NS-509 · P1 · Request one explicit agent-assisted review

- [x] Require an explicit reviewer, local intent and per-call consent to send the packet. No implicit provider, fallback, hooks, model calls from CI or automated fixes. Validate returned evidence with the same Rust contract as file-based results.

**PDD proof:** No subprocess on missing consent, empty diff or CI. Verify valid, interrupted, oversized, malformed and stale responses, including checkout drift during review. Verify each client on synthetic data only.

<a id="ns-510"></a>

### NS-510 · P1 · Verify development archives and safe upgrades

- [x] Produce v0.1.0 development candidates for Linux and Windows only, with hashes and provenance. Verify extraction and smoke tests, demonstrate reversible client upgrades and refuse ambiguous content. No release publishing.

**PDD proof:** Reject drift, corrupted artifacts and user edits; distinguish a pre-existing empty file from one installed by the CLI. Keep packaging checks separate from the user bundle in #12.

<a id="ns-511"></a>

### NS-511 · P0 release · Reconcile evidence without waiving gates

- [x] Account for all twelve candidates and flag missing exposure and unresolved decisions. [Check worksheet coverage](tests/drift.test.mjs) without promoting rules.
- [x] Maintainer confirmed the technical prerequisites for #1–5 and #14 on December 16, 2026.
- [x] Maintainer accepted [ADR-005](docs/adr/005-experimental-release.md) on December 18, 2026, for experimental v0.1.0 on Linux and Windows only. This supersedes ADR-003’s release exception, not its research protocol.
- [x] Review public guidance for **Experimental — comparative effectiveness unverified** and remove unsupported claims.
- [x] Obtain maintainer review of all twelve Hold rows for candidate-only use, harm, regressions and agreement across the catalog, brief, guide, CLI, site and offline explorer. Unresolved harm or regression blocks release.
- [x] Verified scoped exceptions (#9) against the reviewed candidates. Offline explorer drift and navigation checks passed (#11). Both live clients and the versioned bundles passed #12 on `be39b49`. The release owner cleared the [release gates](CHANGELOG.md#release-gates).

**Evidence:** [v0.1.0 release record](CHANGELOG.md#release-gates). For [PR #29](https://github.com/shyamsridhar123/no-sheep/pull/29), as a one-time exception, the maintainer authorized merging without the independent approval normally required by [change control](CONTRIBUTING.md#change-control--v010), which lists the other merge records. [Twelve-rule worksheet and named responsibilities](docs/release/0.1.0-readiness.md). Neither the interrupted comparison nor simulations satisfy [#7](#ns-301) or [#8](#ns-302). Both remain open for research after release. [Candidate checks](CHANGELOG.md#backlog-reconciliation) do not promote a rule.

**PDD proof:** Missing evidence is not zero failures. Verify the decision record against [the pilot](PILOT.md) and [release gates](CHANGELOG.md#release-gates); no automatic promotion.

<a id="ns-512"></a>

### NS-512 · P0 · Enforce PDD in a local, model-free gate

An author or test runner needs a stop signal, not another prompt. At `a5e6174`, a staged comment repeating `format(order);` raised NS09 but `review` correctly returned `pending_review` and exit 0. Using that exit as approval would let an unanswered question through.

- [x] Pin the requested outcome, tracked precedent, justified paths, discriminating counterexample and preserved behavior before staging. Bind subsequent proof to that plan and the existing NS-502–504 selection.
- [x] Require actual baseline and candidate observations from the caller’s trusted harness. Challenge each independent edit and each NS-508 alternative. Block incomplete, stale, contradicted, out-of-scope and unnecessary changes without changing `review` or claiming approval.

**PDD proof:** [Run the gate](CONTRIBUTING.md#pdd-gate) in disposable repos. Format totals without changing history. Reject a lost history write, an unrelated edit that survives all checks, a generic clean verdict with an open question and replay after restaging. Keep a necessary change. No project execution, hooks, new permissions, automated edits, hosted gate or release decision under [ADR-002](docs/adr/002-developer-tool.md). [ADR-004](docs/adr/004-protected-pdd-enforcement.md) is accepted for local validation of a protected runner, not hosted enforcement.

<a id="ns-513"></a>

### NS-513 · P0 · Validate the protected PDD runner locally

For unattended changes, a repository owner needs fresh measurements, not an author’s copy of the plan’s expected values.

- [x] Run `scripts/protect.mjs` (Node 24) outside the proposed checkout. Before implementation, the owner freezes the [NS-512](#ns-512) plan, exact base commit and ref, trusted Rust CLI and single-file data-only harness. The plan specifies whether independent contextual review is required.
- [x] `check` measures changed Git blobs at the pinned base and exact head, then tests smaller variants without executing target code. Keep evidence private. Return only the failed obligation and location to the author. Route missing or conflicting requirements to the owner.
- [x] At merge time, `confirm` must match the revision, policy and review to a successful private `check` job and remeasure the same inputs. Block missing, stale, incomplete or inconclusive evidence. No CI activation, GitHub protection changes, self-approval, merge, deployment or release.

**PDD proof:** [Compare the runner](CONTRIBUTING.md#protected-pdd) with NS-512 in disposable repositories. Keep the mapping that preserves v1 label `AB`; reject an unused cache key. For a valid change with no questions, omit review: block when required, not when optional. Reject a changed plan, CLI, harness or review, a moved base or head and a missing job. A failed or timed-out `confirm` must block even after `check` succeeds.

<a id="ns-514"></a>

### NS-514 · P0 · Supervise a local attempt end to end

At `22c086b` the operator had to carry job identity, process status and completion between two commands. A valid-looking file alone does not prove a successful process exit.

- [x] The owner runs the [supervisor](scripts/supervise.mjs) once with the freeze pin and exact tips. Record a fresh private completion only after a clean check exit and exact response. Never overwrite a completed attempt.
- [x] Recheck live tips and owner inputs, confirm that job with fresh trials, and expose only the disposition and failing obligation/location. No target execution, retry, branch mutation or merge.
- [x] Reject a delayed local confirmation after a newer check registers, including a blocked attempt followed by restoration of the exact prior review. Never use completion order as proof of freshness.

**PDD proof:** Compare against the [manual handoff](CONTRIBUTING.md#protected-pdd) in disposable repositories. Keep the v1 mapping, reject a redundant key, and stop on missing review, changed review, same-tree head movement, malformed success, failed exit or a damaged receipt.

<a id="ns-516"></a>

### NS-516 · P0 local PoC · Verify the production `assess` decision

[ADR-006](docs/adr/006-verus-assess.md) was **accepted on December 18, 2026 for this local experiment only**. It does not authorize [NS-515](#ns-515) or add a release gate.

**Unproven · December 18, 2026.** The owner-authorized feasibility run superseded the dependency preflight. The pinned verifier stopped on an internal error involving generated deserialization code before checking the unchanged `assess` at `e64774d`. This is neither a counterexample nor evidence of unsupported Rust. No proof, mutation results or independent verdict. See [NS-702](#ns-702) for the separately authorized follow-up.

- [x] [Simulation](docs/release/0.2.0-quality.md#p0-development-simulation) · Exercise the seven distinguishing inputs against the CLI with synthetic measurements in a disposable repository.

**The production experiment remains unproven.**

- Have the owner pin the [NS-512](#ns-512) revision, independent contract, trusted tools, assumptions, controls and attempt limits. Check whether Verus can analyze the actual `assess` body in [src/gate.rs](src/gate.rs) without executing target code. Stop as unsupported rather than proving a copy.
- With explicit opt-in outside CI, have AI generate proof annotations and lemmas only. Have the owner run pinned Verus locally in a disposable repository. Retain private, revision-bound results for independent review.
- Check both directions of the contract and challenge it with the [mutation controls](docs/adr/006-verus-assess.md#verification). Report unproved obligations and effort separately. Leave the CLI, measurement gate and protected runner unchanged.

**PDD proof:** `Ok(())` alone is insufficient: `assess` can also append blockers. A missing observation, regression, incomplete probe or smaller variant meeting every check must not pass assessment. Complete valid evidence must add no blocker, including with zero probes. Preserve earlier blockers. A timeout or unrelated verifier error is not a counterexample.

<a id="ns-515"></a>

### NS-515 · P0 · Activate a mandatory exact-revision check

The maintainer chose to proceed without hosted enforcement. The [ADR-004](docs/adr/004-protected-pdd-enforcement.md) owner decisions and [activation checks](CONTRIBUTING.md#ns-515) still apply before making a hosted check mandatory.

- [x] [Simulation](docs/release/0.2.0-quality.md#p0-development-simulation) · Reject mismatched, delayed, withdrawn and unavailable results and accept a fresh matching job in memory.
- [x] [Read-only preflight](CONTRIBUTING.md#ns-515) · Check both verification jobs, the assigned review and the publisher binding twice before reporting a match. Require the core regression cases in the existing verification command.

**Hosted activation remains deferred.**

- Authorize the hosted runner and a dedicated check publisher outside author control. Bind repository, PR, base, head and the owner's current policy, job and reviewer decision. Never expose raw evidence. Prove the publisher on an isolated test branch before enforcing on `main`.
- Authorize branch settings separately. Preserve existing verification and independent maintainer review. Establish an eligible independent reviewer, record prior settings and rehearse outage recovery without bypassing proof.
- Demonstrate at the actual merge boundary that missing, failed, skipped, wrong-source or stale checks block. A moved base or a withdrawn decision on an unchanged head must invalidate green; a delayed earlier job cannot restore it. Demonstrate a valid reviewed change remains eligible. Do not automate the merge.

## Delivery and marketing north star

[Bright Factory Framework (BFF)](https://aiappsgbb.github.io/bff/) gives a visitor something to try before asking them to read the framework. A rule index alone cannot show why the same line is waste in one change and necessary in another. Borrow the path from example to action, not the autonomy levels.

| BFF pattern | How No-Sheep uses it |
| --- | --- |
| Interactive autonomy dimmer | [Change the caller context](#ns-601), not the rule. Keep the order diff in view so the effect of a new requirement is visible. |
| [Guided start](https://aiappsgbb.github.io/bff/get-started/) and [playbooks](https://aiappsgbb.github.io/bff/playbooks/) | [Start from the work in hand](#ns-602): a request, a diff or a team trial. Take instructions into the repo instead of sending code to a site. |
| [Presenter view](https://aiappsgbb.github.io/bff/present/) | [Ask a team to make the call](#ns-603), then reveal the check. A shared step must explain itself without the speaker. |

Make [the NS-406 static site](#ns-406) the primary way to discover and share No-Sheep. Developers take [the brief](no-sheep-agent.md) into their editor. Keep the Markdown guide and [offline explorer](anti-slop-explorer.html) usable without the site.

**Success means a first useful decision.** From a shared link, a developer can apply the brief to a real diff and show which caller check supports removing or keeping code, or which fact is missing. Visits, copies and lines deleted alone do not count.

## Definition of done

Proof-Driven Development (PDD) is mandatory for every backlog item, including new work. Follow [NS-104](#ns-104) from discovery through handoff. Before closing an item, show how the result serves the vision, how the evidence distinguishes it from a plausible mistake, and which behavior it preserves. Use the existing diff, examples or test results wherever they suffice.

## Roadmap

**Execution order:** [Developer tool P0](#developer-tool) first. Milestones 1–5 mirror 16 GitHub delivery issues. Checks record [development evidence](CHANGELOG.md#backlog-reconciliation), not GitHub closure or release sign-off. For experimental v0.1.0 only, use [NS-511](#ns-511) instead of waiting for milestone 3. See [local progress and release gates](CHANGELOG.md) and [contributor verification](CONTRIBUTING.md). Milestone 6 tracks development work, not new GitHub issues or v0.1.0 release gates. An open box is not a passing result.

| Milestone | Outcome | Work |
| --- | --- | --- |
| [1 · Prevent](#ns-101) | Apply a short brief and PDD to an existing repository | NS-101–104 |
| [2 · Simplify](#ns-201) | Identify avoidable work without removing necessary behavior | NS-201–203 |
| [3 · Pilot](#ns-301) | Study the released brief and inform later rule decisions | NS-301–302 |
| [4 · Adapt](#ns-401) | Tailor the rules, verify the offline explorer and share the framework | NS-401–404 |
| [5 · Tooling and documentation](#ns-405) | Validate one catalog and publish consistent views for review | NS-405–407 |
| [6 · Delivery and marketing](#ns-601) | Help a visitor try one change and show the decision to a team | NS-601–605 |
| [7 · v0.2.0](#v020) | Review in place and prove a specific quality improvement | NS-701–719 |

The v0.2.0 queue uses local IDs. Its P0 proof work starts with [NS-701](#ns-701); the developer workflow starts with [NS-705](#ns-705). Neither requires running a pilot.

The manual P0 work alone does not deliver the executable product. P1 extends coverage, tooling and guided use. P2 covers packaging, CI and distribution. Follow the prerequisites rather than treating milestones as a strict sequence. The manual workflow and pilot do not depend on the CLI, site or CI.

## ADR-001 · Tooling and documentation

[Decision in #13](https://github.com/shyamsridhar123/no-sheep/issues/13) · Originally accepted for planning. **Approved for contributor implementation on December 17, 2026.** Rust and Node are for contributors building tools, not for people using the brief or opening the offline explorer.

- Author rules, structured examples and references once in the [JSON catalog](anti-slop-catalog.json). Use stable IDs across the Rust CLI, static site and standalone HTML.
- Build static Astro and Starlight pages with MDX, reusing the Markdown guide and portable instructions. Limit Astro Islands to interactive controls.
- Check the same revision with Cargo and Playwright in GitHub Actions. Keep review artifacts separate from a published release. Record setup and CI time to judge the cost of maintaining two builds.

**Cross-check:** Change one exception in a disposable catalog and compare the rebuilt site and refreshed offline detail. Detect a stale copy even when both builds succeed. Separately, verify manual use without either toolchain.

## Manual P0 work products

The [rule contract](anti-slop-field-guide.md#contract) and [portable prompts](no-sheep-agent.md) lead into the [prevention walkthrough](anti-slop-field-guide.md#prevent), [review cases](anti-slop-field-guide.md#review) and [five recipes](anti-slop-field-guide.md#recipes). The [pilot plan](PILOT.md) records starting behavior and a release rubric, not comparative results. Simulated reviews are not human sign-off. Isolated PDD timing, human review and release decisions remain outstanding.

## 1 · Prevent

<a id="ns-101"></a>

### NS-101 · P0 · [Define the rule contract](https://github.com/shyamsridhar123/no-sheep/issues/1)

Ambiguous rules invite blanket cleanup. Document the catalog fields, evidence needed to apply a rule, and the conditions for leaving code alone.

- [x] Map each of the 12 rules to its patterns and explain any patterns outside the initial rule set.
- [x] Provide one avoidable example and one justified exception for each rule, including the cost of applying it incorrectly.
- [x] Document how to add or retire a rule while preserving existing IDs.

**Required PDD acceptance** ([#14](https://github.com/shyamsridhar123/no-sheep/issues/14), guided by [#13](https://github.com/shyamsridhar123/no-sheep/issues/13)) — Pair each rule with a wasteful change and a justified lookalike. Name the requirement that makes the difference and show what breaks if the justified code is removed.

**Verify:** Account for all 40 patterns, including explicit exclusions. Show 12 paired decisions and distinguish a shared reference from a broken one for the CLI and both explorers.

**Prerequisites:** None.

<a id="ns-102"></a>

### NS-102 · P0 · [Package the prevention instructions for coding agents](https://github.com/shyamsridhar123/no-sheep/issues/2)

An agent needs guidance at the point it chooses scope, abstractions, and dependencies. Turn the portable instructions into a short, reusable skill.

- [x] Provide a copyable entry point and a sample invocation that takes a request and repository context.
- [x] Show how the agent identifies the requested behavior, an existing local solution, and a smaller implementation before editing.
- [x] Demonstrate a small fix where the agent avoids adding a new extension point or package. Keep routine reasoning out of the generated diff.

**Required PDD acceptance** ([#14](https://github.com/shyamsridhar123/no-sheep/issues/14), guided by [#13](https://github.com/shyamsridhar123/no-sheep/issues/13)) — Walk through intent, discovery, specification, counterexamples, justification, implementation, simplification and evidence. Show how the same instructions scale from a typo to a compatibility change and a critical retry.

**Verify:** Show the filled invocation, smaller diff and three risk levels. The brief must still work when copied without a CLI, site or research files.

**Prerequisites:** [NS-101](#ns-101).

<a id="ns-103"></a>

### NS-103 · P0 · [Teach the agent to use local conventions](https://github.com/shyamsridhar123/no-sheep/issues/3)

Generic advice can duplicate an existing solution or introduce a second style.

- [x] Show how to locate comparable call sites, module ownership, and applicable repository instructions.
- [x] Include examples where local reuse is appropriate and where superficially similar code has a different contract.
- [x] Explain how to proceed when context is missing or two precedents conflict.

**Required PDD acceptance** ([#14](https://github.com/shyamsridhar123/no-sheep/issues/14), guided by [#13](https://github.com/shyamsridhar123/no-sheep/issues/13)) — Cite a nearby implementation before proposing reuse. Show one case where it fits and one where reusing it would change required behavior.

**Verify:** Cite the caller and owner. Compare a display name that omits empty parts with an export that must retain an empty column. Follow the target project’s conventions, not No-Sheep’s stack.

**Prerequisites:** [NS-101](#ns-101). Can proceed alongside NS-102.

<a id="ns-104"></a>

### NS-104 · P0 · [Mandate Proof-Driven Development](https://github.com/shyamsridhar123/no-sheep/issues/14)

#### Why

The [draft vision](https://github.com/shyamsridhar123/no-sheep/issues/13) asks us to deliver the smallest sufficient change. A short patch can still discard promised behavior. A plausible patch can add a dependency for a problem the repository already solves.

#### Required practice

Apply Proof-Driven Development (PDD) to every backlog item, starting now. NS-104 can proceed alongside NS-101.

1. **Intent** — Identify the requirement and scope.
2. **Discovery** — Find existing implementations and conventions.
3. **Specification** — State observable acceptance criteria and behavior to preserve.
4. **Counterexamples** — Identify a plausible wrong solution. Cross boundary inputs with supported settings that change the path. Check exact values as well as exceptions.
5. **Justification** — Explain why each new dependency, abstraction, file, configuration option, layer of indirection, behavioral assumption or scope expansion earns its place.
6. **Implementation** — Make the smallest change that meets the criteria.
7. **Simplification** — Remove unjustified additions and recheck the original requirement. For algorithm or data-processing changes, compare work at different sizes while holding output constant.
8. **Evidence** — Reuse existing checks. Report each distinct risk once, with the result and remaining uncertainty. No separate write-up per stage.

#### Acceptance criteria

- [x] Make PDD explicit in the roadmap, existing issues and portable agent instructions. Carry the vision questions into future work.
- [x] Show how evidence scales with risk. A typo needs a diff check. A feature needs a counterexample such as a decoder that silently drops valid v1 labels. Critical logic needs an explicit invariant such as one reservation per business reference after a retry.
- [x] Include a justified addition. Keep a compatibility branch when deleting it loses a promised v1 field, and demonstrate the loss with an example.
- [x] [Simulation](docs/release/0.2.0-quality.md#p0-development-simulation) · Reconcile overlapping active intervals and preserve missing reviewer time in the six-pair simulation.

**Real effort remains unmeasured.**

- Use existing work products as evidence. Formal proofs are optional. Measure added effort in the pilot. [Count overlapping intervals once](docs/release/0.2.0-quality.md#reconcile-one-comparison-after-review) and preserve missing measurements as unknown.

**Verify:** Check every item, including new work, against the [four vision questions](https://github.com/shyamsridhar123/no-sheep/issues/13): the waste, the local alternative, the requirement that justifies keeping extra code and the effort trade-off. A bare PDD link without an observable check is insufficient. A typo diff must change only the intended word. A frozen v1 label `AB` must decode to `AB`, not disappear; a new writer/reader round trip cannot show this. After a lost response and a new transport ID, independently confirm one reservation per tenant and business reference. A different reference must still succeed and a conflicting payload must follow the declared error contract. Apply PDD now; collect timing in the pilot. A green build cannot establish intent.

**Stack acceptance · [ADR-001](#adr-001--tooling-and-documentation):** For [NS-405](#ns-405)–[NS-407](#ns-407) and later tooling changes, show that a broken reference, stale rendered exception or missing check fails as intended, then show the corrected result. Use Cargo and Playwright results only for the surfaces they exercise. A green GitHub Actions run cannot establish maintainer acceptance or that added complexity is justified. A typo still needs only proportionate evidence.

**Evidence:** Each item in milestones 1–6 states its required PDD acceptance; [developer-tool](#developer-tool) and [v0.2.0](#v020) items name the cases their evidence must reject. The [typo, compatibility and retry examples](anti-slop-field-guide.md#evidence-budget) show what each check rejects and which behavior remains. The [timing method](PILOT.md#run-and-blind-the-comparison) was set before [NS-301](#ns-301) and keeps active PDD time separate from reviewer time. No pilot timing records exist to link yet.

**Prerequisites:** None.

## 2 · Simplify

<a id="ns-201"></a>

### NS-201 · P0 · [Make a contextual diff review usable in one pass](https://github.com/shyamsridhar123/no-sheep/issues/4)

Review comments should point to a concrete maintenance cost in the proposed change.

- [x] Supply a review prompt taking the request, diff, and relevant surrounding code.
- [x] Require each finding to name its location, rule, concrete cost, smaller alternative, and behavior to preserve.
- [x] Show a clean review with zero findings and one where insufficient context warrants a focused question.

**Required PDD acceptance** ([#14](https://github.com/shyamsridhar123/no-sheep/issues/14), guided by [#13](https://github.com/shyamsridhar123/no-sheep/issues/13)) — Tie each finding to the requested behavior and a local example. Show a smaller diff and a case where the reviewer should keep the original code.

**Verify:** Compare actionable, justified, clean and uncertain cases. Merge findings that propose the same edit. A structurally valid catalog cannot tell whether removing a facade breaks a caller.

**Prerequisites:** [NS-102](#ns-102), [NS-103](#ns-103).

<a id="ns-202"></a>

### NS-202 · P0 · [Write the first simplification recipes](https://github.com/shyamsridhar123/no-sheep/issues/5)

A diagnosis leaves the author to work out which code can safely go.

- [x] Cover pass-through layers, duplicate policy, speculative options, redundant validation, and comments that restate code.
- [x] Pair each before/after diff with its reason, affected callers, and an example where retaining the original is appropriate.
- [x] Show how to preserve public behavior, failure handling, and existing compatibility requirements in the smaller change.

**Required PDD acceptance** ([#14](https://github.com/shyamsridhar123/no-sheep/issues/14), guided by [#13](https://github.com/shyamsridhar123/no-sheep/issues/13)) — For each recipe, show the behavior preserved by the smaller version and a counterexample where applying the recipe would break it.

**Verify:** Link five paired diffs by stable rule ID. Keep the retain case with each example and verify literal diff markers in Markdown and MDX.

**Prerequisites:** [NS-101](#ns-101).

<a id="ns-203"></a>

### NS-203 · P1 · [Collect false positives and tune the rules](https://github.com/shyamsridhar123/no-sheep/issues/6)

A useful adapter, compatibility path, or operational safeguard can look redundant in a narrow diff.

- [ ] Record at least one disputed example from each pilot repository with the maintainer's rationale.
- [ ] Update the affected rule's context or exception and explain the decision in the example.
- [x] Combine overlapping findings that recommend the same edit.

**Required PDD acceptance** ([#14](https://github.com/shyamsridhar123/no-sheep/issues/14), guided by [#13](https://github.com/shyamsridhar123/no-sheep/issues/13)) — Replay a false positive alongside a genuine instance of the same pattern. Show that tuning drops the former and keeps the latter.

**Verify:** Keep actual maintainer rationales and replay results for both repositories. Link the changed catalog field for the offline and site checks; structural validity alone does not prove tuning worked.

**Prerequisites:** [NS-301](#ns-301).

## 3 · Pilot

**Post-release research, not a v0.1.0 gate.** [ADR-005](docs/adr/005-experimental-release.md#one-post-release-comparison) defers both #7 and #8, without fulfilling them. Do not prepare or run another pilot for v0.1.0. One separately authorized comparison can inform v0.2.0. Retain [ADR-003’s controls](docs/adr/003-experimental-agent-review.md#experimental-protocol) for pairing, blinding, measured effort and failure stops. Agent assessments and minutes do not satisfy the original human criteria below.

<a id="ns-301"></a>

### NS-301 · P0 · [Try the framework on representative changes](https://github.com/shyamsridhar123/no-sheep/issues/7)

The worked examples illustrate the approach. Establish how it performs on real tasks.

- [x] [Simulation](docs/release/0.2.0-quality.md#p0-development-simulation) · Reconcile six fictional bug, feature and no-op cases across two example projects, retaining disagreement and missing evidence.

**The post-release comparison remains open.**

- Select at least six shareable tasks across two repositories, including a bug fix, a feature, and a change that already meets the brief cleanly.
- Compare ordinary and guided attempts with the same task, starting revision, model settings, and time budget. Keep paired diffs and record limitations.
- Have maintainers review the diffs in shuffled order for requirement coverage, unnecessary work, missed context, and harmful removals. Record disagreement.

**Required PDD acceptance** ([#14](https://github.com/shyamsridhar123/no-sheep/issues/14), guided by [#13](https://github.com/shyamsridhar123/no-sheep/issues/13)) — Define the expected behavior and a plausible wrong solution before each attempt. Record time spent on PDD separately from reviewer effort and preserve the work products for blinded review.

**Six candidates identified.** The private post-release proposal uses the released brief and includes a bug, a feature and a no-change control in each of two languages. All 105 archived files, including both license notices, matched their pinned public Git trees. No attempts were made. Permission to share diffs remains unconfirmed.

Before launching or sharing any diff, the coordinator must [confirm permission for each repository, recipient and model use](docs/adr/003-experimental-agent-review.md#experimental-protocol). Keep the selection open until task eligibility and sharing permissions are confirmed. The [post-release comparison](docs/adr/005-experimental-release.md#one-post-release-comparison) also requires preregistration and independent assignments.

**Verify:** Freeze the rubric from NS-302 before the first run. Retain at least 12 arm records across six tasks, two repositories and two languages. Keep tool access constant, record setup, PDD and review time separately, and withhold the arm key until verdicts are recorded.

**Prerequisites:** [NS-201](#ns-201), [NS-202](#ns-202).

<a id="ns-302"></a>

### NS-302 · P0 · [Decide what ships in the first release](https://github.com/shyamsridhar123/no-sheep/issues/8)

A rule that generates more review work than it saves needs revision.

- [x] [Simulation](docs/release/0.2.0-quality.md#p0-development-simulation) · Apply the rubric to twelve fictional examples, including harm, rejection and no exposure. All actual rules remain on Hold.

**Real per-rule decisions remain open.**

- Publish a per-rule summary of useful suggestions, rejected suggestions and reasons, missed opportunities, and any behavior lost.
- Record the decision to keep, revise, or defer each rule with examples. Resolve any harmful recommendations before including the affected rule.
- Update the agent instructions and field guide together and document the scope of the pilot.

**Required PDD acceptance** ([#14](https://github.com/shyamsridhar123/no-sheep/issues/14), guided by [#13](https://github.com/shyamsridhar123/no-sheep/issues/13)) — Report requirement failures and regressions first. For correct pairs, weigh avoided work and useful simplifications against false positives, reviewer effort and PDD overhead before choosing which rules to ship.

**Verify:** Reconcile all 12 decisions with the pilot. Distinguish no exposure from zero failures. Keep deferred IDs traceable but outside shipped recommendations in the guide, catalog, brief, explorers and bundle. Route disputes to NS-203.

**Prerequisites:** [NS-301](#ns-301).

## 4 · Adapt

<a id="ns-401"></a>

### NS-401 · P1 · [Support repository-specific exceptions](https://github.com/shyamsridhar123/no-sheep/issues/9)

The [project note](anti-slop-field-guide.md#project-note) and [caller check](CHANGELOG.md#backlog-reconciliation) demonstrate candidate NS04 locally. This is not a CLI waiver. See the [v0.1.0 exception checks](docs/release/0.1.0-readiness.md#candidate-preflight) for the reviewed set.

- [x] Define a short optional project note keyed by rule ID, affected paths, and a concrete reason.
- [x] Document precedence with existing project instructions and show the default behavior when no note exists.
- [x] Demonstrate a justified exception in one module while the same rule still applies elsewhere.

**Required PDD acceptance** ([#14](https://github.com/shyamsridhar123/no-sheep/issues/14), guided by [#13](https://github.com/shyamsridhar123/no-sheep/issues/13)) — Document the requirement behind each exception. Include a case it permits and a nearby case where the rule still applies.

**Verify:** Compare the protected facade, nearby private helper, absent note, conflicting instructions and malformed note. A path alone never waives a rule. No CLI flag or MDX setup is required.

**Prerequisites:** For experimental v0.1.0, the [NS-511 candidate review](#ns-511) instead of [NS-302](#ns-302).

<a id="ns-402"></a>

### NS-402 · P1 · [Extend examples across languages](https://github.com/shyamsridhar123/no-sheep/issues/10)

The [six examples and source precedents](anti-slop-field-guide.md#language-checks) use the languages in the [historical pilot](PILOT.md#six-task-briefs). [Local checks](CHANGELOG.md#backlog-reconciliation) verify the examples, not the outcome of NS-301. Recheck applicability if the post-release study changes languages.

- [x] Choose two languages represented by the pilot and illustrate the same three rules in both.
- [x] Include idiomatic exceptions and show how the examples use local tooling and existing abstractions.

**Required PDD acceptance** ([#14](https://github.com/shyamsridhar123/no-sheep/issues/14), guided by [#13](https://github.com/shyamsridhar123/no-sheep/issues/13)) — Demonstrate the same intent in each language using its local idioms. Include a smaller change and a counterexample that requires the extra code.

**Verify:** Link six examples with local checks. Choose languages from the pilot, not the tooling stack. Verify braces and angle brackets render literally; highlighting is not execution evidence.

**Prerequisites:** [NS-301](#ns-301).

<a id="ns-403"></a>

### NS-403 · P1 · [Make the explorer easy to maintain and navigate](https://github.com/shyamsridhar123/no-sheep/issues/11)

The standalone explorer embeds a copy of the catalog that can drift as rules change.

- [x] Provide a repeatable way to refresh embedded data from the catalog and document it.
- [x] Exercise search, filtering, detail navigation, keyboard use, and narrow layouts from the local HTML file.
- [x] Confirm the displayed rules, exceptions, and references agree with the refreshed catalog.

**Required PDD acceptance** ([#14](https://github.com/shyamsridhar123/no-sheep/issues/14), guided by [#13](https://github.com/shyamsridhar123/no-sheep/issues/13)) — Identify the catalog change and check that the explorer reflects it. Exercise a filter that should include the entry and one that should exclude it.

**Verify:** Check for drift without rewriting the file. After refresh, a second refresh must produce no diff. Exercise the local HTML with Playwright at 320 CSS pixels and desktop zoom, including no results, reset, visible focus, references and the Antithesis index.

**Prerequisites:** [NS-101](#ns-101).

<a id="ns-404"></a>

### NS-404 · P2 · [Publish installation examples and a release bundle](https://github.com/shyamsridhar123/no-sheep/issues/12)

The [client instructions](README.md#optional-client-setup) and [v0.1.0 release](https://github.com/shyamsridhar123/no-sheep/releases/tag/v0.1.0) are available. See the [release evidence](CHANGELOG.md#release-gates) for the live trials and bundle checks.

- [x] Document enablement and removal for Codex and Claude Code using a single maintained instruction source.
- [x] Walk through a first change and a review in a clean checkout on each client.
- [x] Package the versioned guide, rules, agent instructions, examples, and explorer together with working relative links.

**Required PDD acceptance** ([#14](https://github.com/shyamsridhar123/no-sheep/issues/14), guided by [#13](https://github.com/shyamsridhar123/no-sheep/issues/13)) — Use the published instructions in a clean checkout. Demonstrate that the installed guidance requires PDD and distinguish required files from optional research material.

**Verify:** Record enablement, change, review and removal in both live clients. Check the experimental label in the release notes and fresh versioned bundle. Extract it outside Git and verify the exact revision, contents, relative links and offline use. Separate the minimal install from optional tooling and research. Simulations and development packages do not qualify.

**Prerequisites:** [NS-401](#ns-401), [NS-403](#ns-403) and, for experimental v0.1.0, the [NS-511 candidate review](#ns-511) instead of [NS-302](#ns-302).

## 5 · Tooling and documentation

<a id="ns-405"></a>

### NS-405 · P1 · [Validate the canonical JSON catalog with a Rust CLI](https://github.com/shyamsridhar123/no-sheep/issues/15)

Give maintainers one deterministic check before publishing a rule. Start from `framework.rules`, `patterns` and `sources` in `anti-slop-catalog.json` and the contract in [#1](https://github.com/shyamsridhar123/no-sheep/issues/1). Keep structural checks separate from a reviewer’s decision about whether code is justified.

- [x] Expose `no-sheep check <catalog-path>` through a Rust CLI. Keep validation in one place, callable from Cargo tests and the command. No daemon, network, auto-fix or source-code scanner.
- [x] Exit zero for valid input. For unreadable or malformed JSON, missing required fields, duplicate IDs and broken rule → pattern → source references, exit nonzero and identify the file and offending field or ID on stderr. Never modify the input.
- [x] Honor [#1](https://github.com/shyamsridhar123/no-sheep/issues/1)’s lifecycle and exclusions. Accept a pattern shared by two rules and an explicitly excluded pattern. Do not hard-code the current rule count or reject justified exceptions.
- [x] Document the Rust toolchain, locked build, local command and `cargo test` from a clean checkout. Reading the guide must not require Cargo.

**Required PDD acceptance** ([#14](https://github.com/shyamsridhar123/no-sheep/issues/14), guided by [#13](https://github.com/shyamsridhar123/no-sheep/issues/13)) — Follow all eight stages. State the contract and a plausible wrong outcome before editing; justify new dependencies and remove unnecessary steps before handoff.

**Verify:** Run `cargo test` and show CLI exit codes and diagnostics for valid, broken, malformed and missing inputs. Compare bytes before and after. A new valid ID must not require a Rust allowlist edit.

**Prerequisites:** [NS-101](#ns-101).

<a id="ns-406"></a>

### NS-406 · P1 · [Build static Astro and Starlight documentation with MDX](https://github.com/shyamsridhar123/no-sheep/issues/16)

Help a developer find a rule, understand its exception and copy the prevention brief without installing the CLI. Use Astro + Starlight for static navigation and MDX for authored pages. Start with the existing guide, catalog, portable brief and explorer; do not fork their content.

- [x] Document a clean, locked install, production build and local preview. Provide navigable entry points for getting started, PDD, rules, review and the explorer. Distinguish candidate guidance from release decisions in [#8](https://github.com/shyamsridhar123/no-sheep/issues/8).
- [x] Render structured rule content from `anti-slop-catalog.json` at build time, with stable ID links, before/after examples, exceptions and source links. Reuse the existing Markdown brief and guide; preserve their standalone paths and anchors. No hand-maintained copies in MDX.
- [x] Keep rule text and the brief readable without JavaScript. Use an Astro Island for interactive explorer controls, not a site-wide app. Reuse the data and interaction contract from [#11](https://github.com/shyamsridhar123/no-sheep/issues/11); keep its independent offline HTML. Site authoring can start now; explorer parity requires [#11](https://github.com/shyamsridhar123/no-sheep/issues/11) before sign-off.
- [x] Provide Playwright checks for the built site: direct rule links, find/filter/reset, keyboard navigation, narrow layout, source targets and the copyable brief. Do not require a Rust process in the browser or a hosted service.

**Required PDD acceptance** ([#14](https://github.com/shyamsridhar123/no-sheep/issues/14), guided by [#13](https://github.com/shyamsridhar123/no-sheep/issues/13)) — Follow all eight stages. State the contract and a plausible wrong outcome before editing; justify new dependencies and remove unnecessary steps before handoff.

**Verify:** Compare a direct rule link with JavaScript disabled, the interactive detail and the offline output. Test literal code, keyboard access and filtering at narrow and desktop widths. Compare the copyable brief with `no-sheep-agent.md`.

**Prerequisites:** [NS-101](#ns-101). NS-403 is required for explorer parity before sign-off.

<a id="ns-407"></a>

### NS-407 · P2 · [Verify the CLI, docs and offline explorer in GitHub Actions](https://github.com/shyamsridhar123/no-sheep/issues/17)

Catch drift between a valid catalog and stale published views before release. Run the same commands locally and in GitHub Actions. Produce candidate artifacts for review, not an automatic public deployment or a substitute for the pilot.

- [x] On pull requests and pushes to `main`, identify the tested revision, use documented toolchains and lockfiles, run `cargo test` and the Rust catalog check, and build the static Astro/Starlight MDX site.
- [x] Run the non-writing offline drift check from [#11](https://github.com/shyamsridhar123/no-sheep/issues/11) before any refresh could mask a stale file. Run Playwright against the production site preview and the local standalone HTML. Fail on missing expected checks or failed assertions; keep diagnostics for the failing step.
- [x] On success, make the static site output and CLI build for the documented runner target available as revision-labeled review artifacts. Keep the versioned user bundle in [#12](https://github.com/shyamsridhar123/no-sheep/issues/12) separate. No public publish, hosting target or credentials required for PR checks.
- [x] Document local reproduction and what CI does not prove: PDD justification, human review, client compatibility and the [#8](https://github.com/shyamsridhar123/no-sheep/issues/8) release decision remain separate.

**Required PDD acceptance** ([#14](https://github.com/shyamsridhar123/no-sheep/issues/14), guided by [#13](https://github.com/shyamsridhar123/no-sheep/issues/13)) — Follow all eight stages. State the contract and a plausible wrong outcome before editing; justify new dependencies and remove unnecessary steps before handoff.

**Verify:** Show failures for a broken reference, stale HTML, invalid MDX and broken keyboard action. Restore each input and verify a clean run and matching artifact revision. Record elapsed time; do not publish on a pull request.

**Prerequisites:** [NS-405](#ns-405), [NS-406](#ns-406), [NS-403](#ns-403).

## 6 · Delivery and marketing

Checks here record local implementation, not sign-off. See [how to rehearse the walkthrough](CONTRIBUTING.md#documentation--ns-406) and the [browser checks](tests/site.spec.js). The independent teammate walkthrough for NS-603 is still open.

<a id="ns-601"></a>

### NS-601 · P1 · Show what to keep or cut on the homepage

“You asked your agent to format the total. Why did it update order history?”

- [x] Show how No-Sheep helps developers simplify AI-generated code without losing behavior. Lead with **Try it on a change** and keep direct links to the brief, PDD, rules and explorer.
- [x] Instead of BFF’s autonomy dimmer, let readers change the caller context in the [NS01 order diff](anti-slop-field-guide.md#review). Show the proposed edit, the decision (**Remove**, **Keep** or **Ask**) and why. Use this annotated diff as the visual for the site, demo and link preview.

**Required PDD acceptance** ([NS-104](#ns-104)) — Keep the formatter. Remove the history write on render, keep it once on open when required, and ask when the history contract is missing.

**Verify:** Compare all three states with the guide, including zero writes after two renders versus one after an open and two renders. Check keyboard use at 320 and 1280 CSS pixels and readable alternatives without JavaScript.

**Prerequisites:** [NS-201](#ns-201), [NS-406](#ns-406).

<a id="ns-602"></a>

### NS-602 · P1 · Turn “Get started” into three task playbooks

- [x] From **Try it on a change**, ask “What are you working on?” Route a request to [Implement](anti-slop-field-guide.md#prevent), a diff to [Review only](anti-slop-field-guide.md#review), and a team trial to [the pilot plan](PILOT.md). Give each a direct link that skips the question.
- [x] Show inputs, a worked example, the check and when to stop. Let people copy the canonical brief or open its Markdown for an agent. Keep [Codex and Claude Code setup](#ns-404) optional; no diff upload or contributor setup.

**Required PDD acceptance** ([NS-104](#ns-104)) — The author preserves interior spaces and stored names in the customer card example. The reviewer makes no edits and can return zero findings. A team gets a protocol, not a verdict.

**Verify:** Follow each route from home and a fresh deep link without JavaScript. Compare the copied brief with `no-sheep-agent.md` and exercise the two prompt modes separately.

**Prerequisites:** [NS-102](#ns-102), [NS-201](#ns-201), [NS-406](#ns-406). Use the [NS-301](#ns-301) plan without waiting for results.

<a id="ns-603"></a>

### NS-603 · P1 · Let a teammate present No-Sheep from the site

- [x] Add **Present** to the homepage. Ask the audience whether to delete `saveRecentOrder`, reveal the changed requirement, then show the caller check. End with a link to review their own diff or plan a pilot.
- [x] Give each step a shareable link, keyboard navigation and a way back to the full example. Reuse the same guide and catalog content rather than maintaining a separate slide deck.

**Required PDD acceptance** ([NS-104](#ns-104)) — Someone opening the **Keep** step directly must see why removing the write would break history, even if they missed the talk.

**Verify:** Have a teammate run the tour from a local preview, then reopen the shared step in a new session and follow it to the matching rule and playbook.

**Prerequisites:** [NS-601](#ns-601), [NS-602](#ns-602).

<a id="ns-604"></a>

### NS-604 · P2 · Draft and test the launch message

- [x] Draft a [README introduction](README.md), social link preview (title, description and annotated diff) and [short announcement](CONTRIBUTING.md#launch-draft--ns-604). Point authors to **Try it on a change** and team leads to **Present**. Explain why keeping code can be the right outcome.
- [x] Label worked examples and candidate rules as such. Require reviewed [pilot decisions](#ns-302), denominators and limitations for any claim about savings or effectiveness.
- [ ] Complete the uncoached local walkthrough below. Browser checks do not measure a reader's decision.

**Required PDD acceptance** ([NS-104](#ns-104)) — Remove unsupported claims from a draft even when CI passes or simulated reviewers agree. Keep the example and its check useful without a performance claim.

**Verify:** In a local walkthrough, let a new reader start from the preview without coaching. Record starts, first useful decisions, time and blockers, not private diffs. Keep this separate from pilot evidence.

**Prerequisites:** [NS-601](#ns-601) for the draft, [NS-603](#ns-603) for the team walkthrough. Do not post.

<a id="ns-605"></a>

### NS-605 · P2 · Rehearse GitHub Pages delivery locally

- [x] Preview the [Astro/Starlight build](#ns-406) at both the root and the `/no-sheep/` project path. Check navigation, search, assets, shared steps, rule anchors and portable downloads.
- [x] Document [version, revision and rollback checks](CONTRIBUTING.md#github-pages--ns-605) for the release owner. Keep PRs and pushes review-only.
- [x] Verify the matching approved [bundle](#ns-404) before linking it, never a CI artifact or an old local ZIP. The brief must work without a bundle.

**Required PDD acceptance** ([NS-104](#ns-104)) — A root-only preview can hide a broken `/brief/` link under a project path. An unavailable bundle must not block copying the brief.

**Verify:** Serve only the project subpath, open a launch link in a fresh browser, reach the exact Markdown brief and open the downloaded explorer offline. Repeat at the root and reject a mismatched bundle revision.

**Prerequisites:** [NS-406](#ns-406) for local preview, [NS-407](#ns-407) and [NS-604](#ns-604) for the full rehearsal. Keep CI review-only.

**Approved deployment · December 19, 2026.** After the v0.1.0 gates cleared, the release owner approved public hosting of the experimental v0.1.0 site built from `046b4fcf54b95cd7c32f4caa73c29dd105ff0b12` on `main`. The [Publish GitHub Pages run](https://github.com/shyamsridhar123/no-sheep/actions/runs/50516694845) verified that build and deployed it to the [project site](https://shyamsridhar123.github.io/no-sheep/) once the required reviewer approved the `github-pages` environment: “Maintainer explicitly approved publication of the verified No-Sheep website from main at 046b4fcf54b95cd7c32f4caa73c29dd105ff0b12.” [PR #31](https://github.com/shyamsridhar123/no-sheep/pull/31), which produced that SHA, has no independent approving review or recorded exception. From December 16 to 18, GitHub’s branch publishing had served five development previews of `codex/milestone-6-pages` (`bf84b54` to `4c4b33f`) at the same URL with no recorded approval; this deployment replaced them. No earlier deployment has a recorded approval, so there is no approved revision to restore: on failure, unpublish and follow [change control](CONTRIBUTING.md#change-control--v010). Each later deployment needs the same clearance for its own SHA. Outreach still requires separate authorization.

<a id="v020"></a>

## 7 · v0.2.0 · Developer experience and formal evidence

**Product test:** A developer keeps their editor, agent and Git workflow. They state the request, inspect a proposed change, decide what to keep, cut or ask about, and verify the decision before committing. The brief works without software installation. The CLI works locally without a model. A team can inspect the evidence without trusting a score.

**Development queue, not a release record.** Checks below record implementation evidence only. Follow [NS-104](#ns-104) throughout. Formal verification is required for the improvement claim below, not for every contribution. New architecture, verifier scope or distribution channels need a maintainer decision before implementation. This plan authorizes no proof run, pilot, disclosure, hosted enforcement or release.

**Proof objective:** A reviewer can replay a machine-checked argument that a specific No-Sheep recommendation strictly improved a patch under an independently specified contract. A passing test suite or a green gate is not that argument.

<a id="ns-701"></a>

### NS-701 · P0 · Define the quality claim before inspecting results

- [x] [Simulation](docs/release/0.2.0-quality.md#p0-development-simulation) · Specify the required price, history writes and traversal cost before checking the two simulated changes.

**A production contract still requires independent selection.**

- Before review, have the requirement owner pin the original agent patch **B**, the input and initial-state domain **D**, and observable obligations: outputs, errors, allowed effects, ordering and termination where required. Record the exact No-Sheep recommendation and the resulting patch **C** against the same base. Isolate the recommended edit from unrelated fixes.
- Define **V(P)** as the set of (input, obligation) pairs that program P violates on D. For a **correctness improvement**, prove **V(C) ⊊ V(B)**: no new violation anywhere and a concrete violation removed. Require **V(C) = ∅** before calling C correct under that contract. An unchanged bug is not a fix.
- For a **simplification of already correct code**, prove both satisfy the contract, preserve required observations and do no more work on any input under a frozen cost measure, with a strict decrease on at least one witness. Name the unit, e.g. redundant traversals, not a composite quality score. A tie, fewer lines or an improvement on one example alone does not qualify.

**[Formal obligations and counterexamples](docs/release/0.2.0-quality.md):** The definitions are specified; no owner-pinned production pair or machine-checked improvement yet. Reject a shorter formatter that loses a supported export or changes an error. Require a nonempty domain and reachable witnesses; do not narrow the domain after seeing a failure.

<a id="ns-702"></a>

### NS-702 · P0 · Establish what the review gate actually guarantees

- [x] [Simulation](docs/release/0.2.0-quality.md#p0-development-simulation) · Check valid zero-probe evidence, malformed rows, missing measurements and retention of an earlier review blocker in the simulated gate scenarios.

**The independent proof and replay remain open.**

- The maintainer authorized one fresh [NS-516](#ns-516) attempt. Obtain a new independent owner freeze before running it. The previous Verus attempt stopped before verifying the production function; status remains **unproven**. Follow [ADR-006](docs/adr/006-verus-assess.md) without substituting a copy, weakening the contract or assuming valid evidence.
- Check both directions of the assessment contract, preservation of earlier blockers and all mutation controls. Include valid zero-probe evidence and a missing observation that returns success but adds a blocker. Require independent review of the pinned source, assumptions and verifier results.

**Limit:** The [source audit](docs/release/0.2.0-quality.md#source-audit-of-the-gate) traces both directions of the check and preservation of earlier blockers. It cannot establish measurement origin, replace independent Verus replay or activate [NS-515](#ns-515).

<a id="ns-703"></a>

### NS-703 · P0 · Machine-check a before/after improvement on real code

**Depends on:** [NS-701](#ns-701) and [ADR-007](docs/adr/007-recommendation-proofs.md) (accepted). The two implementation pairs still need owner selection and a pre-review freeze. This is independent of whether NS-702 succeeds.

- [x] Start with the [order-history example](anti-slop-field-guide.md#review) as a control. For display only, prove the same formatted output and zero history writes for every allowed render sequence. Exhibit B’s unwanted write. Under the tracking contract, require exactly one write per open and none on re-render. Deleting every write must fail; missing intent calls for **Ask**.
- [x] [Simulation](docs/release/0.2.0-quality.md#p0-development-simulation) · Compare six open and render traces and three list lengths. Include a stateful counterexample to traversal reuse.

**Production implementation proofs remain open.**

- Prove one correctness improvement and one behavior-preserving cost improvement on pinned, non-demo implementations. Connect each theorem to the actual before/after executable bodies and caller contract. A proof of a model alone is not a proof of the implementation. Record any trusted libraries, bounds and excluded behavior.
- Prove a reusable rule for one class of simplification and check its preconditions at the real call site. For example, reusing a pure, deterministic traversal of unchanged input must preserve results and failures while reducing element visits from 2n to n. Include n = 0 (tie), n > 0 (strict gain) and a stateful traversal where reuse is unsound.
- Have an independent reviewer reproduce each result from pinned inputs. Change the implementation, invalidate stale evidence and require a relevant mutant to fail at the intended obligation. Reject unchecked bodies, new axioms and proof gaps. A checked counterexample refutes the claim; a timeout, unsupported construct or missing result leaves it **unproven**.

**Evidence:** The [scanner comparison](docs/release/0.2.0-quality.md#where-the-scanner-saves-work) accounts for early failures, dotted calls and the bare target at the actual caller. This retrospective analysis leaves both prospective comparisons open. Keep private, replayable records of revisions, recommendation, contract, verifier and options, proof artifacts, witnesses, mutation results, review and effort. State the exact property proved, never global minimality or universal benefit.

<a id="ns-704"></a>

### NS-704 · P0 · Separate proof of an edit from evidence about No-Sheep

- [x] Link each formal claim to a reviewed result from NS-702 or NS-703. Show **proved**, **refuted** and **unproven** separately from measured tests and reviewer opinions. Include the comparison baseline, coverage, failures and limitations. See the [evidence through December 21](docs/release/0.2.0-quality.md#evidence-through-december-21-2026). An always-blocking gate, more findings or a hand-picked success cannot establish effectiveness.
- [x] [Simulation](docs/release/0.2.0-quality.md#p0-development-simulation) · Count all six fictional pairs, keep failures first and stop on the simulated regression. No comparative claim follows.

**The actual study and effectiveness assessment remain open.**

- For comparative evidence, reuse [#7](#ns-301) → [#8](#ns-302), not a second pilot. The maintainer authorized one post-release comparison, not a restart of an earlier round. Before launch confirm #1–5 and #14, repository and recipient permissions, a new preregistration and independent assignments. Follow [ADR-005](docs/adr/005-experimental-release.md#one-post-release-comparison): six new frozen pairs, identical conditions except the released brief, two independent blinded reviews per submission, separate effort measurements and failures first. No restarts, pooling or replacements. Fewer than six eligible pairs, any guided-only miss or regression, or unresolved harm stops advancement.
- Report paired wins, ties, losses and unknowns with denominators and reviewer dissent. Do not infer human savings from agent time or attribute a brief-only comparison to the CLI. Require developer validation for developer-outcome claims. Keep NS01–NS12 on Hold pending the separate rule decisions. Publish only an authorized, scrubbed summary.

**Developer workflow:** Try the brief → set up an existing repo → implement → review the staged diff → check the evidence → commit through the usual Git workflow.

**Coordinator check.** [Reconcile the six pairs](docs/release/0.2.0-quality.md#reconcile-one-comparison-after-review) only after the verdicts are locked. The example has synthetic coverage for missing tasks, disagreement, timing gaps and reused records. No study outcomes are recorded here.

<a id="ns-705"></a>

### NS-705 · P0 · Reach a useful decision in the first five minutes

- [x] Connect [README](README.md), [interactive example](#ns-601), [playbooks](#ns-602) and [Present](#ns-603). Let a new reader change the request, then choose **Implement**, **Review only** or a team walkthrough. Keep the brief copyable without a download, signup or code upload.
- [x] For this development checkpoint, the maintainer requested a simulation of the [first decision](CONTRIBUTING.md#launch-draft--ns-604). Apply the example to a different caller, give a decision and check it against two plausible mistakes.

**Simulation at `a8e3f37`.** The scripted response kept price formatting on redraw and recorded product history once per open. The event check rejected both a write on every redraw and deletion of all writes. The [site tests](tests/site.spec.js) also exercise the entry points and playbooks without JavaScript. No human participated. The [NS-604 walkthrough](#ns-604) still requires uncoached time to a correct decision with a caller check, including failures and blockers. Five minutes remains a target.

<a id="ns-706"></a>

### NS-706 · P0 · Install, verify, upgrade and remove in one supported path

- [x] Build on [NS-510](#ns-510). Provide a documented one-command install per supported platform, with a verified archive fallback. Check version, platform, provenance and digest before use. No Rust or Node prerequisite for a prebuilt CLI.
- [x] In a clean environment, verify the binary on PATH outside Git, upgrade and roll back. Reject a corrupt or wrong-platform archive without damaging an existing install. Uninstall without touching project instructions or user changes.

**Evidence:** [Installer](scripts/install.py) and [offline controls](tests/install_bundle.py). On Windows x64, installed the pinned public 0.1.0 CLI, upgraded to the verified `4d98dde` Windows development bundle from the main workflow and rolled back. Checked each version on a temporary PATH outside Git and removed the CLI. Only the isolated test process added a development pin. The [host checks](tests/install_bundle.py) now require a working earlier development CLI before upgrade and after rollback. This is not a two-release production upgrade.

<a id="ns-707"></a>

### NS-707 · P0 · Add verified macOS distribution

- [x] After NS-706, decide supported architectures, signing and distribution ownership. Evaluate Homebrew without advertising an unavailable formula. Build and smoke-test natively on every claimed architecture, including install, staged review, upgrade and removal.
- [x] Retain Linux and Windows coverage. An untested architecture is unsupported; do not relabel v0.1.0 or reuse its tag.
- [x] [Skipped](#p0-checkpoint) · Exclude macOS distribution from this development checkpoint at the maintainer’s request. Linux and Windows coverage stays in place.

**Before distributing a Mac build, the following is still required.**

- Have the release owner sign and notarize the final Apple Silicon build. Verify that archive on a clean Mac, including Gatekeeper, install, staged review, upgrade, rollback and removal, before adding a distribution pin.

**Decision:** The maintainer selected Apple Silicon first, with signing and notarization by the release owner. Defer Intel and Homebrew: a tap needs a second package definition and an owner for checksums, upgrades and withdrawals. [Native review builds](CONTRIBUTING.md#apple-silicon-review-builds--ns-707) use test pins only. Distribution still requires signed, notarized final bytes and a clean native upgrade check.

**Verified on `main` at `4d98dde`:** The [Apple Silicon job](https://github.com/shyamsridhar123/no-sheep/actions/runs/50576618613/job/156062169712) built the native CLI and checked installation on PATH, staged review, replacement of a fixture, rollback and removal. [Linux and Windows passed in the same run](https://github.com/shyamsridhar123/no-sheep/actions/runs/50576618613). For all three downloaded development bundles, the Actions ZIP digest, manifest, executable architecture, payload hashes and committed portable files matched. This checks the review builds, not release signatures or an upgrade between two Mac versions.

**Two native versions on December 21, 2026.** The [Apple Silicon job](https://github.com/shyamsridhar123/no-sheep/actions/runs/50755024248/job/156623068966) on `main` at `fd9b6e8` rebuilt `0.1.0-dev` from `a1a1a9a`, upgraded to `0.2.0-dev` and rolled back. The [installer test](tests/install_bundle.py) checked the staged diff and index at each step, then removed the restored CLI. [Linux and Windows](https://github.com/shyamsridhar123/no-sheep/actions/runs/50755024248) passed the same five tests. The signed archive still needs the [owner rehearsal](CONTRIBUTING.md#apple-silicon-review-builds--ns-707).

**Merged development bundles.** At `7ab0d51`, [all five jobs](https://github.com/shyamsridhar123/no-sheep/actions/runs/50958516260) passed. A separate inspection of the three downloaded archives matched the Actions ZIP digests, manifest revisions, all ten payload hashes and eight committed portable files per host. The macOS executable header identified arm64. This inspection did not check a release signature or Gatekeeper.

<a id="ns-708"></a>

### NS-708 · P0 · Set up Codex or Claude Code without taking over the repo

- [x] After NS-705–706, streamline [NS-505](#ns-505). Preview a single setup flow such as `no-sheep init --agent codex` or `--agent claude`. Show exactly what changes, require explicit application and verify which brief the client actually loads. Keep manual setup and review without initialization.
- [x] Rehearse both clients with authorized synthetic work. Preserve existing instructions through repeated setup, partial failure, upgrade and removal. Refuse ambiguous ownership. Confirm the agent follows nearby precedent, preserves named behavior and challenges a plausible mistake before editing.

**Setup and recovery:** [Combined setup tests](tests/install.rs) cover previews, ambiguous ownership, edited briefs and read-only instructions. On Windows, blocking the final rename for each client left a verifiable brief, the original instructions and no temporary file. Retrying twice and removing the integration restored the original bytes. The [upgrade and rollback](#ns-706) also preserved the staged index for both clients.

**Behavior before editing:** In read-only synthetic trials at `efbb23e`, both clients showed why `Number(style.opacity) || 1` turns explicit zero into one, cited `style.stroke ?? 1` and proposed `style.opacity ?? 1`. Seven independent caller checks covered missing, undefined, null, zero and other numeric values. Neither client edited the fixture.

**[Client loading](CONTRIBUTING.md#client-setup-and-proof--ns-505) confirmed:** Codex returned the project stamp, opening question and stage 5. Claude Code reported no project instructions with user settings alone. At `4d98dde`, the first project-enabled attempt timed out. In a separately authorized trial, Claude Code 2.1.351 returned the fresh stamp from the imported brief and both exact quotes without tools. The prompt contained neither the stamp nor the quotes. The brief and original instructions were restored; source and Git index bytes were unchanged.

**Checkpoint evidence.** The simulated [NS-705](#ns-705) decision satisfies this checkpoint’s setup prerequisite. The setup implementation and bundled brief at `a8e3f37` match the live loading trial at `4d98dde`. The human outcome remains tracked under [NS-604](#ns-604).

<a id="ns-709"></a>

### NS-709 · P0 · Make the terminal review understandable at a glance

- [x] Reuse [NS-502–504](#ns-502) and [NS-508](#ns-508). Let bare `no-sheep review` guide an interactive user to an explicit scope and intent. Never guess, stage files or prompt indefinitely in scripts. Preserve explicit staged/base modes, JSON and exit semantics.
- [x] Show intent, scope, changed files and exact locations. Separate local questions and pending packets from **Keep**, **Ask**, **No findings** and actionable findings returned by a reviewer. For a proposed cut, show the smaller edit, protected behavior, rule explanation and how to verify it. Distinguish proposed checks from observations.
- [x] Exercise an empty diff, a valid zero-finding review, incomplete context, stale evidence and a failed reviewer in a narrow, colorless terminal. Never show “review complete” for a pending packet or treat exit 0 as approval.

<a id="ns-710"></a>

### NS-710 · P0 · Streamline reviewer consent and handoff

- [x] After NS-709, preview the exact patch and data leaving the machine, named client and potential cost. Bind explicit per-call consent to the inspected packet. Keep the [local file handoff](#ns-509) available. No implicit model, fallback, background calls or model use in CI.
- [x] Show that cancellation or a changed selection sends nothing. Reject a stale, malformed or interrupted reply without reporting a clean review or applying edits.

**NS-709–710 evidence:** [Terminal and result checks](tests/review.rs), [plain 40-column environment and client doubles](tests/reviewer.rs). The staged prompt was exercised in a disposable worktree. Fake clients capture the exact previewed stdin and check changed selections, consent and failure behavior without disclosing code to a provider.

<a id="ns-711"></a>

### NS-711 · P1 · Make a PDD plan practical to author

- [x] After NS-701 and NS-709, guide an owner from intent to a [pinned plan](#ns-512): baseline, expected result, preserved behavior, counterexample and smaller variants. Keep plan ownership and trusted measurements separate from the patch author.
- [x] Demonstrate a necessary edit, a redundant edit and a regression. Distinguish a satisfied measurement plan from a machine-checked theorem, global minimality or permission to merge.

**Evidence:** [Bare `plan`](CONTRIBUTING.md#pdd-gate) prompts in a terminal and emits validated draft JSON for the owner to inspect and pin separately. [Draft tests](src/gate.rs) cover exact empty, whitespace and Unicode observations, CRLF, incomplete answers, invalid contracts, the 4094-byte answer limit and both 1 MiB aggregate boundaries. A [Linux canonical-terminal regression](tests/plan-terminal.py) checks saturated input and longer values supplied through plan files. In a Windows terminal, a redirected draft produced the same pin with the previous and current CLI. A disposable data-only fixture accepted the necessary change, blocked an unused setting as `unjustified` and blocked lost history as `regression`, preserving the plan and index. Changing HEAD during the prompts emitted no draft. The existing `plan <file>` and gate contracts are unchanged.

<a id="ns-712"></a>

### NS-712 · P1 · Show the next review action on a pull request

- [x] After NS-709, extend [NS-507](#ns-507) with a concise read-only summary tied to the exact head and base. Surface the next check or missing fact without raw patches, automatic comments or merge authority. Invalidate stale results and preserve fork isolation.

**Evidence:** The [advisory checker](scripts/pr-evidence.mjs) emits a job summary with exact base, merge-base and head IDs, counts and a next action. [Disposable tests](tests/pr-evidence.test.mjs) distinguish pending review, zero questions, empty selection and unavailable evidence; reject event or HEAD changes after the last context read; and check a persisted success → failure → fresh-head recovery. Private event fields at the 1 MiB limit leave the summary unchanged; larger events fail. The workflow clears earlier output before building and keeps its same-repository guard, read-only contents and non-persisted credentials. The first authorized [PR #44 advisory run](https://github.com/shyamsridhar123/no-sheep/actions/runs/51990871152) passed for `21eed72`. Each later head requires its own hosted result; a successful summary is not review approval.

<a id="ns-713"></a>

### NS-713 · P2 · Bring the same review into the editor

- [x] After NS-709–710, prototype an opt-in view that navigates to the same file, line, rule and evidence as the CLI. Reuse its JSON, not a second review engine. Test changed files, unavailable CLI and removal. No hidden uploads or edits.

**Evidence:** The [original VS Code prototype](integrations/vscode/README.md) consumes the existing version 1 packet and optional validated reviewer result. It opens read-only index or commit snapshots, including old-side findings, with the CLI's rule explanation. [Disposable tests](tests/editor.test.mjs) compare exact JSON, paths and lines; preserve changed worktree bytes; reject index/ref/reply drift and unavailable or malformed CLI output; check the 8 MiB boundary, cancellation, late editor opens and removal. Lifecycle regressions cover overlapping navigation, cancelled or failed startup cleanup, retries with an undismissed error and snapshot diff tabs. Cancellation at every dialog stops subsequent prompts. Windows fixtures retain the selected Git despite workspace `git.exe` and `git.com` decoys. Blank intent matches the CLI's Unicode whitespace definition; nonblank text and reply bindings retain their original bytes. A fresh activation cannot reuse an earlier snapshot URI. No CLI schema, rule logic or dependency changed.

**Native rehearsal · December 27, 2026.** VS Code 1.150.0 on Windows x64 displayed exact synthetic CLI evidence and selected lines, blocked typing in snapshot documents, navigated a deleted file, cleared stale tabs and reported a missing CLI. Concurrent navigation kept source and evidence paired; clearing closed snapshots on either side of a diff while preserving an unrelated local editor. The selected Git ignored a workspace executable decoy, and a whitespace-only request matched the CLI's unknown-intent packet. Dialog answers were scripted. This verifies the native extension host, not a human walkthrough or Linux editor UI. There is no published extension; close the development window to remove it. Formal research, hosted enforcement, release decisions and macOS distribution retain their separate requirements.

### First useful review · development follow-up

This queue follows the [December 22 checkpoint](#p0-checkpoint). The earlier count covers its original 30 entries. The five-minute target still needs an uncoached human attempt under [NS-604](#ns-604). The example, editor tests and measurements below are development checks.

<a id="ns-714"></a>

#### NS-714 · First review on the installed version

- [x] Put the [version check and explicit staged review](README.md#try-the-local-cli) before optional setup. Include the Windows launcher fallback, a prebuilt path and a worked example. The [installer rehearsal](tests/install_bundle.py) checks a staged selection before and after upgrade and rollback.

<a id="ns-715"></a>

#### NS-715 · Explain the next review action

- [x] Separate empty staged and base selections, missing intent, no eligible files, quiet patches, questions and reviewer decisions. [Terminal checks](tests/review.rs) keep unstaged changes out of evidence. [Editor checks](tests/editor.test.mjs) exercise recovery without writing workspace files.

<a id="ns-716"></a>

#### NS-716 · Compare three edits locally

- [x] Run [the demo](src/gate/demo.rs) without Git, a client or a custom harness. Measure two redraws, remove the cache setting and pass observations to the same assessment function as the gate. The result applies only to the built-in exercise. It supplies no measurement for a user's patch.

<a id="ns-717"></a>

#### NS-717 · Review the handoff before sending

- [x] Summarize the client, scope, file count, input size and possible cost before the complete input. [Client doubles](tests/reviewer.rs) require a fresh matching preview when using a disclosure ID. Keep local file replies available.

<a id="ns-718"></a>

#### NS-718 · Recognize private module forwarders

- [x] Reproduce a silent forwarding helper in a JavaScript module. Cover simple arrow functions and CommonJS alongside unchanged calls. [Paired cases](tests/review.rs) leave public exports, argument transformations and continued expressions alone. A question still needs a caller check. Recollect affected evidence before using the [gate](tests/review/gate.rs).

<a id="ns-719"></a>

#### NS-719 · Package a local editor preview

- [x] Build an [unsigned VSIX](integrations/vscode/README.md) from committed files, verify the allowed package contents and use an isolated profile for installation and removal. Keep the CLI separate. No publication or new hosted integration.

### Proof policy follow-up

The development [gate policy](CONTRIBUTING.md#proof-policy) adds owner-selected levels, matching review and formal records, private artifact checks through confirmation, and local editor inspection. The [Verus check](scripts/verify-admission.mjs) covers only the new admission predicate. Its seven altered copies are separate from the seven NS-516 controls. This work does not close [NS-515](#ns-515), the [production evaluator proof](#ns-702) or either [real recommendation comparison](#ns-703).

## Scope

The [PDD Kit review](pdd-kit-review.md) informs the prevention brief. [Antithesis](antithesis-review.md) and the [deterministic testing comparison](hydo-openthesis-comparison.md) are background reading. Revisit them only if a real simplification case requires reproducing a specific behavior. Runtime infrastructure and aggregate slop scores are outside the release plan.
