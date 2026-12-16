# Changelog

## Unreleased

Target: **v0.1.0**. Development build only; no tag or published bundle.

- Revised the portable proof guidance for option boundaries, scaling and review effort (#7, #14).
- Added a read-only Rust catalog checker (#15), deterministic offline refresh and rule filtering (#11).
- Added static Astro/Starlight documentation with MDX, a progressively enhanced explorer and a selectable Markdown brief (#16).
- Added local verification, a GitHub Actions candidate workflow (#17) and an independent advisory review pipeline. No deployment.

## Release gates

The [backlog](BACKLOG.md#roadmap) owns detailed acceptance. These checks track release readiness, not issue closure. Record evidence against the candidate SHA before marking a gate complete.

- [ ] Confirm the P0 contract and workflows (#1–5, #14) with maintainer review.
- [ ] Verify #15 → #11 → #16 → #17 in a clean checkout and reconcile the independent build reviews. Hosted checks run after the authorized branch push, before merge.
- [ ] #7: obtain blinded maintainer reviews and resolve missing effort evidence. Agent simulations and interrupted trials are not human approval.
- [ ] #8: reconcile all twelve candidate rules against the [pilot rubric](PILOT.md), resolve harmful findings and synchronize every shipped view. No blanket keep decision.
- [ ] #9: verify module-specific exceptions, nearby counterexamples and precedence after #8.
- [ ] #12: verify clean enable → change → review → removal on both Codex and Claude Code, versioned archive contents, provenance, links and standalone offline use after #8, #9 and #11. Do not reuse an old local ZIP.
- [ ] Release owner: record final version, exact SHA, clean build and evidence review, rollback plan and clearance for remote handoff. Recheck if the SHA changes.
