# Contributing to No-Sheep

The [eight-stage PDD mandate](BACKLOG.md#ns-104) applies to every change. See [ADR-001](BACKLOG.md#adr-001--tooling-and-documentation). Readers need neither Rust nor Node.

## Developer CLI

[ADR-002](docs/adr/002-developer-tool.md) is the accepted developer-tool contract. See the [quick start](README.md#try-the-local-cli). From the No-Sheep checkout, run `cargo test --locked --bin no-sheep --test review` for the parser and disposable Git fixtures. Git must be on PATH; no model or Node runtime is needed. `cargo fmt --check` and `cargo clippy --locked --all-targets -- -D warnings` check the Rust changes.

- `init` writes only the root brief, not client instructions. `verify` requires an exact regular-file match. Preserve a conflicting or partial file for manual inspection. To undo, remove only the unmodified file you created. `explain` uses the catalog compiled into this binary, not a target repository's catalog.
- Use `review --staged` or `review --base <ref>` with optional `--intent <request>` and `--json`. Use an unambiguous local ref or full commit ID. Renames appear as deletion plus addition. Provide a complete history for the base comparison. Avoid concurrent staging. For staged reviews the CLI hashes the index before and after reading the patch and instruction paths, rejecting a changed fingerprint. This detects drift, not a transactional snapshot. JSON `indexFingerprint` is null for base comparisons or a missing index. Rerun after staging changes. Git replacement objects are ignored.
- JSON includes `scope`, `from`, `to`, `intent` (null if absent), `files`, `patch`, `instructions`, `questions`, `handoff` and `status`. Inspect the listed regular `AGENTS.md` and `CLAUDE.md` paths at the selected side, not a newer worktree copy. The tool lists paths, not their contents or policy decisions. The reviewer must check callers and resolve conflicting requirements before recommending edits.
- The NS04 heuristic looks for a simple new one-argument `.js` or `.ts` forwarding declaration within three lines of an unchanged matching call. Ambiguous syntax can suppress questions. Patch text cannot prove visibility or equivalence. Output may contain private code. Use JSON for literal patch data; terminal text drops control characters other than tabs and newlines.
- Exit 0 means the command completed (`pending_review` or `no_changes` for review), 1 a data, Git or I/O failure, 2 usage. Binary, submodule, conflicted index and unsupported diff formats fail rather than pass. Git output must be UTF-8 and at most 2 MiB per invocation including metadata. Candidate instruction paths have a separate 1 MiB expansion budget. Narrow the change on overflow.

## Validate the catalog · NS-405

From the repository root, with rustup (Rust 1.98.1 pinned in `rust-toolchain.toml`) and the native linker for your platform:

```sh
cargo build --locked --release
cargo test --locked
cargo run --locked -- check anti-slop-catalog.json
```

The release binary is `target/release/no-sheep` (`.exe` on Windows). `no-sheep check <catalog-path>` reads one file, never changes it, and exits 0 on success, 1 with a path and diagnostic on invalid input or I/O failure, 2 for incorrect usage. `serde_json` parses JSON; the command and integration tests share one validator. No network is used by the binary.

The [contract](anti-slop-field-guide.md#contract) permits shared patterns but not duplicate IDs in a list. Every pattern needs sources and either a current mapping or one reasoned exclusion. Only active rules belong in `framework.rules`. Historical anchors, ID reuse across revisions, source quality, and the justification for an exception require review, not a single-file check. This is not a validator for unrelated research metadata.

## Offline explorer · NS-403

Use Node 24 and npm 11 at the root. Install once with `npm ci` and `npx playwright install chromium`. Playwright is for verification, not a runtime dependency. Open `anti-slop-explorer.html` directly to browse without a server.

```sh
npm run check:offline
node --test tests/drift.test.mjs
npm run test:offline
```

After an intentional catalog or `src/filter.js` change, run `npm run refresh:offline`, review the diff and repeat the checks. Check mode never writes. Refresh replaces the catalog projection and shared filter, preserving the separately curated Antithesis inventory. A second refresh must be byte-identical. The check does not certify the freshness of the research inventory.

## Documentation · NS-406

```sh
npm ci
npx playwright install chromium
npm run build
npm run test:site
npm run preview
```

Use the production preview at `http://127.0.0.1:4387/` (stop with Ctrl+C). Stop an existing preview before testing. Starlight supplies navigation, MDX and a local search index. The Markdown processor renders selected guide sections at build time; the brief remains selectable without JavaScript. One Preact island handles explorer controls only. `src/components/Rule.astro` renders the same catalog details at `/rules/#ns02` and `/explorer/`. Source links are checked as targets, not fetched. The static output in `dist/` is not a release bundle. No hosting URL or sitemap is configured.

## Candidate verification · NS-407

Run `npm run verify` from a clean checkout after the installs above. It records the commit, cleanliness, elapsed time and exit per step in `.monitor/build.json`. The sequence is locked Cargo tests and release CLI check, non-writing drift check, isolated refresh tests, production build, then Playwright against both surfaces. The required-check reporter rejects missing, skipped and unexpectedly failing checks. For targeted work, `npm run test:offline` runs without a server and `npm run test:site` runs against a fresh preview of `dist/`.

[GitHub Actions](.github/workflows/verify.yml) uses the same command on pull requests and pushes to `main` (Ubuntu 24.04 x64). On Linux install browser system dependencies with `npx playwright install --with-deps chromium`. Read the failing step's log and any retained browser trace before retrying. Verify the event SHA against the included `build.json` before using a candidate tarball. A dirty build is a developer check only. CI never refreshes tracked files, deploys the site, approves a rule, or creates a user release. Passing checks cannot establish intent, client compatibility, human acceptance or release readiness.

## Change control · v0.1.0

1. **Open the change locally.** Start from a clean `main` on `codex/<short-topic>`; use `codex/v0.1.0` for this integration series. Record the issue, dependency, caller, non-goal and behavior at risk. Follow the [eight PDD stages](BACKLOG.md#ns-104). Before implementing, show a failing check or explain the baseline and a plausible wrong answer.
2. **Keep the history reviewable.** Separate inherited edits from new changes. Use one concern per commit, `type(scope): outcome (#issue)`, including tests, affected views and lockfiles. Review `git diff --cached --check` and the actual diff. Keep reports, builds, pilot material and machine-specific settings untracked. Do not rewrite shared history.
3. **Review the candidate.** Run `npm run verify` after committing. Run the advisory monitor at integration checkpoints. Triage each finding as fix, justified rejection or follow-up with owner and evidence. Use the [change template](.github/pull_request_template.md) locally until remote work is authorized. The implementer supplies proof; a maintainer reviews the diff and exceptions, and the release owner verifies the gates. A change to the architecture requires a proposed `docs/adr/NNN-title.md` (context, alternatives, consequences, migration, verification, rollback). Obtain maintainer acceptance before implementation. Supersede rather than silently rewriting an accepted decision.
4. **Release only after approval.** Track changes under [Unreleased](CHANGELOG.md#unreleased). Keep Cargo on `0.1.0-dev` until the [release checklist](CHANGELOG.md#release-gates) is complete. Use semantic versions: patch for compatible fixes, minor for new functionality and pre-1.0 breaking changes (document migrations), major for breaking changes after 1.0. Align Cargo metadata, lockfile, docs, changelog and bundle version in a release commit; rebuild and check the extracted bundle against that exact revision. Never reuse a tag.
5. **Remote handoff.** The maintainer authorized a development checkpoint push of `codex/v0.1.0` through NS-506 on December 16, 2026. Fetch and check divergence first. This exception covers the topic branch only. Keep evidence private and open a review against `main` when ready. Require the hosted verification job and independent maintainer approval before merge. Retest the merged SHA before an annotated `v0.1.0` tag. No direct push to `main`, force push, automated tags or public deployment. Repository protection settings must be configured separately.
6. **Rollback.** Revert the offending commit(s) newest first on a fix branch, restore matching lockfiles and generated views, and repeat verification and review. Withdraw a faulty release, retain its history, and issue a new patch version rather than moving a tag. For unreleased changes do not alter other local work.

## Independent monitoring pipeline

Run `npm run monitor` manually after a clean `npm run verify` (including a failed build). This separate, local-only orchestration uses the installed, signed-in Codex CLI (`codex exec`, tested with 0.178.0). It uses three model sessions and consumes your normal model quota; it is not offline inference. Use only on trusted local revisions. No hosted CI job calls it. No checkout edits, commits, publication or automatic ADR decisions are part of this pipeline.

The **architecture** agent checks ADR-001 and checks ADR-002. It recommends a new decision only when necessary. **Verification** looks for false greens and missing counterexamples. **Release** compares dependency progress and sign-off evidence against the backlog. They receive the same build record and scoped, line-numbered tracked source from that commit (not the embedded dataset or pilot logs). They work independently in ephemeral read-only sessions. Reports stay under `.monitor/<commit>/<run>/` beside the build snapshot. Stale or dirty evidence is refused. An incomplete response, missing source citation, timeout or failed build returns nonzero. A successful monitor means reports arrived, not that the recommendations were accepted. Re-run after fixes; never use a previous SHA's findings as current approval.
