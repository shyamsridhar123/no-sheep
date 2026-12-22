# Changelog

## Release gates

The [backlog](BACKLOG.md#roadmap) owns detailed acceptance. These checks track release readiness, not issue closure. Record evidence against the candidate SHA before marking a gate complete.

- [x] ADR-002 accepted for implementation on December 16, 2026, with a topic-branch push authorized separately from release.
- [x] Repeat [NS-501–506](BACKLOG.md#developer-tool) against the final release candidate. Development rehearsal is not release or pilot sign-off.
- [x] Maintainer confirmed the P0 contract and workflows (#1–5, #14) on December 16, 2026.
- [x] Verify #15 → #11 → #16 → #17 in a clean checkout and reconcile the independent build reviews. Hosted checks run after the authorized branch push, before merge.
- [x] Maintainer accepted [ADR-005](docs/adr/005-experimental-release.md) on December 18, 2026, for experimental v0.1.0 on Linux and Windows only. #7 and #8 remain open after release.
- [x] Experimental guidance: review public materials for **Experimental — comparative effectiveness unverified**. No claims of time saved, fewer defects, superiority or endorsement.
- [x] Candidate review: maintainer checks all twelve [Hold rows](docs/release/0.1.0-readiness.md#provisional-decision-matrix--8-pending-7) as review prompts only. Confirm agreement across catalog, brief, guide, CLI, site and offline explorer. Unresolved harm or regression blocks release.
- [x] #9: after candidate review, verify scoped exceptions and precedence. Preserve a supported public import without waiving review of its private neighbor.
- [x] #12: after candidate review, #9 and #11, repeat clean enable → change → review → removal in both live clients (Codex and Claude Code). Check the experimental label in the release notes and fresh versioned bundle. Verify provenance, contents, links and standalone offline use outside Git on the exact candidate. No simulation or development archive qualifies.
- [x] Release owner: record final version, exact SHA, clean build and evidence review, rollback plan and clearance for remote handoff. Recheck if the SHA changes.

## Unreleased

**Experimental — comparative effectiveness unverified.** The homepage and brief now link to the verified v0.1.0 release. The brief remains available without installing the CLI.

- The local protected runner, supervisor and advisory monitor refuse all eight CI markers recognized by the release signer. A CI refusal leaves the current attempt intact and starts no advisory clients. Existing freezes bind the old controller, so use a fresh freeze after upgrading. Hosted enforcement remains inactive (NS-515).
- The local PDD adapter rejects a late CLI result even when the child closes before a delayed timeout callback can run (NS-513).
- Apple Silicon upgrade checks now inspect the installed architecture before running each CLI. An Intel baseline can no longer pass as native just because the host reports arm64. Development builds also check the syntax of the owner's signing requirement (NS-707).
- A [local comparison example](docs/release/0.2.0-quality.md#reconcile-one-comparison-after-review) keeps all six tasks in the denominator, preserves reviewer disagreements and counts overlapping PDD time once. Only synthetic inputs have been exercised (NS-104, NS-704).
- Development CLI: preview combined setup with `init --agent codex` or `init --agent claude`. Applied setup now prompts a separate check of what the client loaded. Bare `review` guides terminal users through scope and intent. Readable decisions distinguish proposed and observed checks. `--preview-reviewer` shows the complete input and binds disclosure to the selected client without launching it. Explicit scripts and the local file handoff still work (NS-708–710).
- Added [Apple Silicon review builds](CONTRIBUTING.md#apple-silicon-review-builds--ns-707) to the host checks. Upgrade and rollback now exercise two native CLI versions. Release owners can opt into local Developer ID signing before bundle hashing. No macOS release is available (NS-707).
- The [installer rehearsal](tests/install_bundle.py) now removes the candidate itself as well as the restored CLI. On a clean Apple Silicon Mac, the release owner can supply an independent archive digest and certificate fingerprint to check the signed, notarized executable before running it (NS-707).
- The [optional installer](scripts/install.py) verifies and installs the published v0.1.0 binary on Linux and Windows x64. It does not install these development features (NS-706).
- `main` now builds `0.2.0-dev`, so bundles built from this change on, including CI review bundles, say **Development build only.** instead of looking like the release. Builds of `21d1f3b` and `046b4fc` still report `0.1.0`. The published v0.1.0 archives are unchanged (#12).
- No-Sheep is now licensed under the [Apache License 2.0](LICENSE). Bundles, development archives and site builds include the license text; the live site gains it at its next approved deployment (#12).
- `npm run verify` now starts with `cargo fmt --check` and clippy with warnings denied, so hosted verification enforces both. The pinned toolchain installs the two components (NS-407).
- Pull requests and pushes to `main` now run the full verification on Windows Server 2025 as well as Ubuntu, including the protected PDD fixtures and both browser surfaces. Host packaging waits for both. Windows previously ran only Cargo tests and packaging (NS-407).
- The release owner approved public hosting. [GitHub Pages](https://shyamsridhar123.github.io/no-sheep/) now serves the site built from `046b4fc` on `main`, replacing development previews published from a topic branch since December 16 ([record](BACKLOG.md#ns-605), NS-605).
- The README now names the JS/TS context that drops all of a file's questions (NS-508).
- The catalog contract now names the collections whose IDs `no-sheep check` keeps unique (NS-405).
- The advisory monitor now assesses NS-501 through NS-516 and gives all three roles [ADR-006](docs/adr/006-verus-assess.md) (NS-516).

## [0.1.0 · Experimental](https://github.com/shyamsridhar123/no-sheep/releases/tag/v0.1.0) · December 19, 2026

**Experimental — comparative effectiveness unverified.** Linux and Windows only. Review staged changes or a base revision locally, return a decision with `--result`, and check trusted measurements with `gate`. The twelve rules remain prompts, not findings. The CLI can omit questions in ambiguous contexts, including private wrappers beside exports. Inspect the full patch.

The release owner cleared `be39b49d3cdfed13a72b3ad26fbc7ea0dc2b7b83` after [PR #29](https://github.com/shyamsridhar123/no-sheep/pull/29). The tagged tree predates this record: its checklist still shows four gates open, so `npm run check:release` fails at `v0.1.0` and passes from `21d1f3b` ([PR #30](https://github.com/shyamsridhar123/no-sheep/pull/30)) onward. The tag stays where it is. The [merged build](https://github.com/shyamsridhar123/no-sheep/actions/runs/50500255323) passed all eight verification stages and both host jobs. The review found a missing development-warning test; the fix caught a deliberately removed warning. The maintainer authorized the merge without a second human reviewer. The [preflight](docs/release/0.1.0-readiness.md#candidate-preflight) and live checks below address the remaining evidence concerns.

NS-501–506 and #12: both x64 bundles matched the revision, manifest and portable files. The extracted Windows bundle passed offline browser checks. Live Codex and Claude Code trials in disposable Git repositories identified the extra render-time write and preserved the original instructions and staged change on removal. Claude Code first returned a question without project guidance; the authorized retry with project settings loaded the brief. The public archives and checksums matched the tested downloads. If a build is faulty, withdraw it and issue a reviewed patch; never move the tag.

- Linux and Windows verification now retains versioned bundles separately from developer archives. The bundled README identifies the source revision without claiming publication status. No release or tag is created by CI (NS-404).
- `npm run bundle` builds a [versioned local archive](README.md#build-a-portable-bundle) with instructions for returning an offline review decision and undoing setup. A nonempty text review now points to `--result FILE`. The JSON evidence contract and development archive format are unchanged. See the live checks above (NS-404, NS-504).
- The standalone brief, CLI rule explanations, documentation, shared presentation steps and launch preview now carry the experimental warning (NS-511). For an existing brief, follow the [upgrade steps](CONTRIBUTING.md#client-setup-and-proof--ns-505); `init` never overwrites it.
- The site now builds the pasture backgrounds and jumping sheep from SVG sources. The same PNG URLs and pixel dimensions work at the root and under the Pages project path, without excluding binary changes from PR evidence (NS-507, NS-601).
- The [pilot plan](PILOT.md) distinguishes rehearsal from post-release research. Added [manual exception and language examples](anti-slop-field-guide.md#project-note) and a [guide drift check](tests/drift.test.mjs). The [backlog reconciliation](#backlog-reconciliation) leaves release gates unchanged.
- The maintainer accepted [ADR-006](docs/adr/006-verus-assess.md) for one local [Verus experiment on `assess`](BACKLOG.md#ns-516). The gate and its evidence requirements are unchanged.
- On the playbooks, agent brief and reference pages, a `+` travels from the fence to the opening line. A sheep tracks reading progress without covering linked headings. Pause the animation or use reduced motion for a still pasture (NS-406, NS-602).
- Follow an added line from the pasture to the order diff. The demo and team presentation now compare history writes with and without that line, leaving the count unknown when the caller is missing. The example also works without motion or JavaScript (NS-601, NS-603).
- The docs source now includes the preview’s pausable day/night pasture and direct `#example` link. The link preview explains when to keep line 21, and the thumbnail’s alt text identifies both calls in the diff (NS-601, NS-604).
- The [portable client walkthrough](anti-slop-field-guide.md#client-setup) now ships in development archives and appears on the brief page. Extraction tests exercise both install paths, staged packet collection and removal without running either client (NS-505, NS-510).
- Added `no-sheep --version` outside Git. Development packaging rejects a manifest whose version differs from the extracted CLI even if all payload hashes match (NS-510).
- On December 18, 2026 the maintainer accepted [ADR-005](docs/adr/005-experimental-release.md), superseding only ADR-003’s release exception. The pinned checklist now requires public guidance and candidate reviews instead of #7 and #8. Both research items remain open; all twelve rules stay on Hold (NS-511).
- `npm run check:release` lists outstanding gates. Manual Pages publication now requires the same ten obligations directly below the changelog title, not just ten checked lines (NS-511, NS-605). It still requires separate approval.
- Linux and Windows development archives now include the three optional research files linked by the guide and explorer, using the same file list as the static site (NS-510). The brief still works alone.
- The local supervisor reserves cleanup time even on a shortened budget. If its watchdog fires first, it requests termination of the controller's process tree and removes the phase's temporary Git and measurement directories after the controller closes (NS-513–514).
- The local supervisor rechecks the active job, tips and inputs before forwarding a blocked check's obligations or review request. Superseded feedback no longer directs work (NS-514).
- The local `gate` rechecks Git tips, PR identity and the staged index before returning a pass, blocking obligations or a private review packet (NS-512).
- On Node 24.0 and 24.1 the protected controller, supervisor and development packager now run when launched directly, not when imported from an eval or print expression with a matching filename argument (NS-510, NS-513–514).
- Timed `plan` and `gate` runs now request termination of the CLI's process tree, including a POSIX group left holding output pipes after the CLI exits. A timeout or oversized output still blocks the attempt (NS-513).
- JSON key trials now remove the selected member directly from the source. This avoids a normalization trial per object and prevents a redundant alias masking a nested duplicate key from passing proof (NS-512–513).
- An out-of-scope edit that also raises a review question now goes back to the author with the path, rather than asking the owner for a review packet that was never issued (NS-513).
- Drafted a [local walkthrough announcement](CONTRIBUTING.md#launch-draft--ns-604) and updated the README and link preview to show why the history write can be necessary (NS-604). Reader testing and publication are still pending.
- On December 17, 2026 the maintainer approved [ADR-001](BACKLOG.md#adr-001--tooling-and-documentation) for contributor implementation and reaffirmed [ADR-002](docs/adr/002-developer-tool.md) (developer tool), [ADR-003](docs/adr/003-experimental-agent-review.md) (one experimental comparison) and [ADR-004](docs/adr/004-protected-pdd-enforcement.md) (local validation) as written. Pilot results, [hosted activation](CONTRIBUTING.md#ns-515), merge and release remain separate decisions.
- Both local PDD processes now reject changes to the controller, CLI, plan, harness, policy, review or receipt observed during their final Git tip check (NS-513–514). This is a sampled check, not an atomic merge guard.
- Browser verification requires a single passing check in the expected spec file for each obligation. A passing namesake can no longer hide a skipped keyboard check (#17).
- File reviews now read the supplied decision before collecting Git evidence. Packet collection rechecks the selected tips, PR identity and staged index after hashing, without repeating the diff (NS-504, NS-507).
- A newly registered PDD check now supersedes earlier receipts in the same owner directory. Restoring old review bytes after a blocked attempt no longer revives a stale job (NS-514).
- Added a [local supervisor](CONTRIBUTING.md#protected-pdd) for one complete owner-controlled `check` and `confirm` attempt (NS-514). Existing freezes must be replaced before new work because the supervisor is now pinned too. No remote settings or hosted enforcement enabled.
- Added the [protected PDD runner](CONTRIBUTING.md#protected-pdd) (NS-513). [ADR-004](docs/adr/004-protected-pdd-enforcement.md) permits local validation of `check` and merge-time `confirm` in disposable repositories only. No hosted enforcement or changes to GitHub branch protection, approvals or release gates.
- Fixed two false passes in NS-512: the gate now probes keys in new JSON objects and stops when ambiguous JS/TS context would hide a question. Terminal reports filter control characters without changing JSON evidence.
- Added [local `plan` and `gate`](CONTRIBUTING.md#pdd-gate) (NS-512) with a caller-owned measurement example. Gate exit 3 blocks incomplete or insufficient proof. `review` remains advisory. The portable brief now covers projects using the gate; follow the [manual upgrade](CONTRIBUTING.md#client-setup-and-proof--ns-505) for older installations. No pilot result carries over to changed guidance.
- The downloadable guide links to the PDD and pilot issues instead of missing repository files (#16). The PR checker ignores inherited Git pathspec settings like the CLI (NS-507).
- PR checks read only applicable instruction paths so unrelated non-UTF-8 names do not invalidate evidence (NS-507).
- PR checks independently verify packet and catalog hashes (NS-507). The PR number stays local because the consent ID does not cover it (NS-509). The static download includes the standalone explorer's linked Markdown fallback (#11, #16).
- Local `--base` now rejects shallow history like PR review; `--staged` still works. PR questions must point to added lines (NS-507). Verification and monitoring reject linked evidence destinations (#17).
- The PR check compares both packets with Git's unique merge base, files, patch and scoped instruction identities (NS-507). CLI questions now require a bundled rule before using the question budget (NS-508). No change to candidate membership.
- Added keyboard family selection, desktop no-JS checks and literal recipe diffs with protected caller examples on the review page (#5, #11, #16).
- The standalone explorer no longer imports or exports host widget state. Tab enters the selected panel directly; arrows switch tabs. Browser checks now exercise keyboard-only search entry on the site (#11, #16).
- Verification, packaging and monitoring reject Git index flags that hide tracked changes. Browser checks run separately from the developer preview (#17).
- Accepted [ADR-003](docs/adr/003-experimental-agent-review.md) for one new experimental v0.1.0 pilot. It changes the external review evidence allowed for #7, not release authority.
- Hardened checkout and Cargo host selection, isolated advisory sessions and stripped directory hints from reviewer launches (#17, NS-509). Added keyboard and empty-filter recovery checks for both explorers (#11, #16). Verification now checks [worksheet coverage](docs/release/0.1.0-readiness.md) separately from approval (NS-511).
- Added [read-only PR parity](.github/workflows/pr-evidence.yml), JS/TS rethrow and repeated-comment questions, and one explicitly authorized Codex or Claude Code review with no automatic fallback (NS-507–509). Base-tip binding changes packet identities; regenerate pending packets before submitting decisions.
- Added cross-version client removal, revision-bound development archives, extraction controls and a Linux and Windows CI matrix (NS-510). [All twelve release decisions](docs/release/0.1.0-readiness.md) remain on hold (NS-511).
- Implemented the [developer workflow](BACKLOG.md#developer-tool) through NS-506 under [ADR-002](docs/adr/002-developer-tool.md): portable setup, scoped Git evidence, explicit reviewer-result validation, reversible Codex and Claude Code integration and offline rehearsal. No implicit review, application edits or release approval.
- The portable review prompt now asks for preserved behavior and separates proposed checks from observed results (#4). Older installations need the [manual brief upgrade](CONTRIBUTING.md#client-setup-and-proof--ns-505) rather than overwriting local changes.
- Revised the portable proof guidance for option boundaries, scaling and review effort (#7, #14).
- Added a read-only Rust catalog checker (#15), deterministic offline refresh and rule filtering (#11).
- Added static Astro/Starlight documentation with MDX, a progressively enhanced explorer and a selectable Markdown brief (#16).
- Added local verification, a GitHub Actions candidate workflow (#17) and an independent advisory review pipeline. No deployment.
- Implemented the [order-history example, task playbooks and team tour](BACKLOG.md#ns-601) locally (NS-601–603). The homepage, presentation and link image use the same diff. Switching requests keeps line 21 in place, the playbooks highlight when to stop, and presenters can jump to a numbered step. The teammate walkthrough and public launch remain separate.
- The static site offers the Markdown companion and optional local research files (#11, #16). The Linux review build checks its revision again before packing (#17). Candidate builds preserve tabs in Git paths and reject invalid UTF-8 instead of silently changing names (NS-510).
- The offline explorer shows the field guide instead of inert controls until initialization succeeds (#11). PR parity now verifies the catalog against the event head (NS-507).
- The tour skip link preserves the selected step and focuses its content without requiring JavaScript (NS-603).
- Added [Pages project-path checks and a manual publishing workflow](CONTRIBUTING.md#github-pages--ns-605) (NS-605). PRs and pushes verify only. Publication still requires release-owner clearance.

## Local proof log · 2026-12-16

These are development observations, not remote CI or maintainer sign-off. Repeat verification on the release commit.

| Scope | Counterexample and outcome |
| --- | --- |
| #15 | A validator that accepted everything failed the broken-reference and CLI tests. The replacement accepts shared S01, justified exclusions and an additional NS100. Missing, malformed and S99-linked inputs exit 1 without a rewrite. |
| #11, #16 | On a disposable local clone of `9f168d0`, changing NS02’s exception to `Preserve <Widget> {name} & caller` made the non-writing drift check fail. After a deliberate refresh the rebuilt static and interactive views matched the altered value, including literal markup. The restored clone passed in 21 seconds. A locked `npm ci` took 46 seconds on that Windows host; a prior cache-preferred install failed to resolve Vite. |
| #17 | In that clone, an unclosed MDX component failed the build; redirecting End to the first tab failed the narrow offline focus check. Running just the deep-link test under the required-check reporter failed despite that test passing. A mismatched event SHA was rejected locally at `da2fa85`. Linux artifact transport and hosted timing remain untested. |
| Independent review | At `d73ca0a` two agents identified diverging reset state. The new test reproduced NS01 instead of NS02 on the site. `bc172e9` preserves the last visible rule, checks keyboard detail and overflow and verifies the visible brief. `da2fa85` rejects incomplete passing evidence. Neither fix changes ADR-001. |

**Release hold:** The interrupted holdout and prior simulated reviews cannot substitute for #7. Do not promote the twelve candidates, introduce project exceptions as release policy or ship a bundle ahead of the documented dependencies. The later ADR-003 exception is prospective only and does not promote these records.

At `17fb76e`, an unknown `firstCheck` passed the validator. It now fails with the pattern and field named. In a disposable checkout of `fc360f1`, a failing step that edited a tracked file invalidated its evidence, removing the family selector from tab order failed at both widths, and hiding exceptions failed the static reference check. A synthetic alternative to the starting pattern R02 also exposed an offline startup error. The explorer now falls back to the first pattern if R02 is absent; no real IDs were changed. Panel selection and visibility, visible source links and the unhydrated explorer are covered in the browser checks.

### Protected PDD · NS-513

At `5146b35` a caller could report a preserved v1 label even when its committed mapping was gone. In disposable repositories with 1 and 4,096 unchanged rows the owner runner blocked the missing label and an unused cache key, and accepted the necessary mapping. The local comparison needed 4, 6 and 5 trials respectively at either size. The controller also repeats passing jobs at confirmation. [Regression cases](tests/protect.test.mjs) cover interrupted receipt writes, changed observations, a required reviewer with different Git display settings and a redundant alias masking a 53-bit rounding error. `gate --json --review-packet` is an explicit private handoff, not a verdict.

### Developer CLI proof · 2026-12-16

The catalog-only binary returned usage for all new commands. Disposable Git tests then exposed missing instruction scopes and a missing NS04 question. An independent check found a same-named tag could hide branch changes and `GIT_DIFF_OPTS=--unified=0` suppressed local precedent. The regression tests reject ambiguous shorthand with warnings on or off, match the qualified branch to its full commit ID, and retain the question even under that setting. The public export control remains pending with no question. This is local CLI evidence, not a client trial.

## Developer workflow checkpoint

On December 16, 2026, the Windows build at `8737301` completed four live review trials: Codex and Claude Code each reviewed the same staged patch under two different requirements in disposable Git repositories. Both identified the history write at `orders.js:5` as NS01 when forbidden and returned `no_findings` when required once per open. Both reproduced a per-repository code and the opening brief question. Independent Node probes showed one write on open and none on two re-renders; the alternative produced the same three formatted totals and zero writes. Removal restored user instruction bytes and retained the application change and index. Raw packets, timings and client logs stay private.

- NS-502/503: unselected attributes could hide a text diff. Both scopes now isolate project attributes and retain instruction blob IDs. The selected binary control still fails without changing the index or object database.
- NS-504: `--result` previously returned usage. Tests now reject wrong requests, stale data, contradictory outcomes and unchanged lines, validate old-side deletions, and preserve observations when merging repeated edits. A check at exactly 1 MiB passed; one byte over failed. IDs bind evidence, not reviewer identity or correctness.
- NS-505/506: a reference alone did not let the restricted Codex client read the brief. Its managed block now includes the portable excerpt from the same source. Claude Code used its Markdown import and a compatible model. The [offline rehearsal](tests/workflow.test.mjs) covers interruption, clean and justified cases, and a smaller patch that loses required behavior. Neither rehearsal replaces #7, #8, #9 or #12.

## PR and assisted review proof

Two different base tips previously produced identical evidence when the common ancestor stayed fixed. The PR and local paths now agree for the same commits but reject that replay. A stale head, shallow checkout and a positional array in place of a GitHub object all failed the new controls.

Both authorized live clients identified the same forbidden history write on a synthetic staged change, without changing the staged evidence. Fake clients cover no consent, CI, nonzero exit, bad JSON, oversized output and mid-review index drift without contacting a provider. JS/TS controls retain translation and explanatory comments. Upgrade fixtures distinguish user-edited blocks from intact older projections. These checks test delivery and validation, not the comparative pilot or human approval.

## Backlog reconciliation

December 18, 2026 · Local development evidence only.

- **NS-101–104, NS-201–203:** The [contract](anti-slop-field-guide.md#contract) accounts for 21 mapped and 19 excluded patterns. The new test rejected an altered exception, a wrong link target and a changed exclusion reason in disposable copies. The [prevention and review examples](anti-slop-field-guide.md#prevent) cover conflicting precedents, a clean diff, an unanswered question and five paired recipes. [Duplicate finding tests](tests/review.rs#L646-L675) preserve an observation in either order and reject conflicting evidence. No pilot disputes or timings are inferred.
- **NS-401–402, NS-404:** Both [language fixtures](anti-slop-field-guide.md#language-checks) passed locally. In each, keeping the empty name part on display, dropping the old API name or falling back from an empty current name to stale text failed. These are examples, not new pilot tasks. In a disposable two-module fixture the v1 named import and UI caller returned the same object or rejection with one read each, both before and after inlining private helpers. Removing the public export broke the import. Repeat exception checks after maintainer review and the [client trials](#developer-workflow-checkpoint) on the release candidate.
- **NS-403, NS-405–407:** A clean Windows clone of `1efaf3b` (a local commit; its rebased copy `2b6a5d7` is on `main`) passed all eight `npm run verify` stages in 12m 57s before these documentation and test edits. The [earlier negative controls](#local-proof-log--2026-12-16) cover failures a successful build alone would miss. The [prior hosted job](https://github.com/shyamsridhar123/no-sheep/actions/runs/50176892553/job/154739269869) uploaded the Linux review artifact for event revision `07463c3169d515befc00344d05d104916322b6b8`, not this checkout or a release.
- **NS-511:** The [CLI check](tests/workflow.test.mjs) compared all twelve candidate explanations with the catalog. [Drift checks](tests/drift.test.mjs) caught a changed example, reversed exception, duplicated brief ID and missing experimental label. They cannot tell whether a suggestion is safe. The [experimental release policy](docs/adr/005-experimental-release.md) requires maintainer review.
- **Before reconciliation with main:** Offline drift and all 19 focused Node checks (build, drift and workflow) passed. Both production builds passed all 24 required browser checks each (root and `/no-sheep/`), including the no-JavaScript language links and rehearsal notice. No live pilot, publication or release approval.
