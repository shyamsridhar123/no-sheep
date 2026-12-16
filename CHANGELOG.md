# Changelog

## Unreleased

Target: **v0.1.0**. Development build only; no tag or published bundle.

- Started the [developer tool](BACKLOG.md#developer-tool) under [ADR-002](docs/adr/002-developer-tool.md). NS-501–503 have local implementations: `init`, `verify`, `explain` and read-only Git review with scoped instruction paths. NS-504 produces pending packets and one NS04 question type, not completed reviews. Reviewer-result validation and NS-505–506 are outstanding.
- Revised the portable proof guidance for option boundaries, scaling and review effort (#7, #14).
- Added a read-only Rust catalog checker (#15), deterministic offline refresh and rule filtering (#11).
- Added static Astro/Starlight documentation with MDX, a progressively enhanced explorer and a selectable Markdown brief (#16).
- Added local verification, a GitHub Actions candidate workflow (#17) and an independent advisory review pipeline. No deployment.
- Added [local plans for discovery, guided use and team demos](BACKLOG.md#delivery-and-marketing-north-star) without changing the v0.1.0 release gates.

## Release gates

The [backlog](BACKLOG.md#roadmap) owns detailed acceptance. These checks track release readiness, not issue closure. Record evidence against the candidate SHA before marking a gate complete.

- [x] ADR-002 accepted for implementation on December 16, 2026, with a topic-branch push authorized separately from release.
- [ ] Verify [NS-501–506](BACKLOG.md#developer-tool) end to end before calling this a developer-tool release. No waiver of existing gates.
- [ ] Confirm the P0 contract and workflows (#1–5, #14) with maintainer review.
- [ ] Verify #15 → #11 → #16 → #17 in a clean checkout and reconcile the independent build reviews. Hosted checks run after the authorized branch push, before merge.
- [ ] #7: obtain blinded maintainer reviews and resolve missing effort evidence. Agent simulations and interrupted trials are not human approval.
- [ ] #8: reconcile all twelve candidate rules against the [pilot rubric](PILOT.md), resolve harmful findings and synchronize every shipped view. No blanket keep decision.
- [ ] #9: verify module-specific exceptions, nearby counterexamples and precedence after #8.
- [ ] #12: verify clean enable → change → review → removal on both Codex and Claude Code, versioned archive contents, provenance, links and standalone offline use after #8, #9 and #11. Do not reuse an old local ZIP.
- [ ] Release owner: record final version, exact SHA, clean build and evidence review, rollback plan and clearance for remote handoff. Recheck if the SHA changes.

## Local proof log · 2026-12-16

These are development observations, not remote CI or maintainer sign-off. Repeat verification on the release commit.

| Scope | Counterexample and outcome |
| --- | --- |
| #15 | A validator that accepted everything failed the broken-reference and CLI tests. The replacement accepts shared S01, justified exclusions and an additional NS100. Missing, malformed and S99-linked inputs exit 1 without a rewrite. |
| #11, #16 | On a disposable local clone of `9f168d0`, changing NS02’s exception to `Preserve <Widget> {name} & caller` made the non-writing drift check fail. After a deliberate refresh the rebuilt static and interactive views matched the altered value, including literal markup. The restored clone passed in 21 seconds. A locked `npm ci` took 46 seconds on that Windows host; a prior cache-preferred install failed to resolve Vite. |
| #17 | In that clone, an unclosed MDX component failed the build; redirecting End to the first tab failed the narrow offline focus check. Running just the deep-link test under the required-check reporter failed despite that test passing. A mismatched event SHA was rejected locally at `da2fa85`. Linux artifact transport and hosted timing remain untested. |
| Independent review | At `d73ca0a` two agents identified diverging reset state. The new test reproduced NS01 instead of NS02 on the site. `bc172e9` preserves the last visible rule, checks keyboard detail and overflow and verifies the visible brief. `da2fa85` rejects incomplete passing evidence. Neither fix changes ADR-001. |

**Release hold:** The interrupted holdout and simulated reviews cannot substitute for #7. Do not promote the twelve candidates, introduce project exceptions as release policy or ship a bundle ahead of the documented dependencies. An alternative approval policy would need explicit maintainer agreement before changing these gates.

At `17fb76e`, an unknown `firstCheck` passed the validator. It now fails with the pattern and field named. In a disposable checkout of `fc360f1`, a failing step that edited a tracked file invalidated its evidence, removing the family selector from tab order failed at both widths, and hiding exceptions failed the static reference check. A synthetic alternative to the starting pattern R02 also exposed an offline startup error. The explorer now falls back to the first pattern if R02 is absent; no real IDs were changed. Panel selection and visibility, visible source links and the unhydrated explorer are covered in the browser checks.

### Developer CLI proof · 2026-12-16

The catalog-only binary returned usage for all new commands. Disposable Git tests then exposed missing instruction scopes and a missing NS04 question. An independent check found a same-named tag could hide branch changes and `GIT_DIFF_OPTS=--unified=0` suppressed local precedent. The regression tests reject ambiguous shorthand with warnings on or off, match the qualified branch to its full commit ID, and retain the question even under that setting. The public export control remains pending with no question. This is local CLI evidence, not a client trial.
