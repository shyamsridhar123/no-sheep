# Contributing to No-Sheep

The [eight-stage PDD mandate](BACKLOG.md#ns-104) applies to every change. See [ADR-001](BACKLOG.md#adr-001--tooling-and-documentation). Readers need neither Rust nor Node.

## Developer CLI

[ADR-002](docs/adr/002-developer-tool.md) approves implementation, not release. See the [quick start](README.md#try-the-local-cli) and [developer backlog](BACKLOG.md#developer-tool). Use trusted Git on PATH and a trusted checkout. Treat patches, repository text and responses as data, not commands. Keep packets and results private; never send target code to the maintainer monitor.

### Select evidence · NS-502–503

Choose exactly one scope. Git runs without fetching, replacement objects, external diff or text conversion. Renames appear as deletion plus addition.

- `review --staged` compares HEAD (empty tree before the first commit) to the index. It uses index attributes and needs a temporary directory outside the repository. If set, `GIT_INDEX_FILE` must be absolute. The CLI rejects index drift detected between the start and end of collection. This is not an atomic snapshot; avoid concurrent staging.
- `review --base <ref>` compares the unique merge base to committed HEAD. It uses HEAD attributes via Git's `--attr-source`. Supply complete history and an unambiguous local ref or full commit ID.

Use `--json` for literal patch data; terminal text filters control characters except tabs and newlines. A version 1 packet includes `status`, `scope`, `from`, `to`, `intent` (null if omitted), `files`, `patch`, `questions`, `handoff`, `catalogId`, `evidenceId`, `indexFingerprint` (null for base or a missing index) and two maps:

- `instructions`: tracked regular `AGENTS.md` and `CLAUDE.md` paths for each changed file, from root to parent.
- `instructionBlobs`: instruction path to Git blob ID. Inspect those versions, callers, precedents and tests at the selected revision, not newer worktree copies.

`no-sheep explain NS04` shows the bundled rule and exception. A new one-argument `.js` or `.ts` forwarder within three lines of an unchanged matching call can prompt a question, not a finding. Check for a supported facade or error translation before removing it.

### Return a decision · NS-504

Repeat the original command with `--result FILE`. Supply one UTF-8 JSON object (≤1 MiB) with `version: 1`, the original `evidenceId`, `outcome` and **only** the matching payload below. Without `--intent`, only `ask` is valid.

| `outcome` | Required payload |
| --- | --- |
| `ask` | `question` that could change the decision |
| `keep` | `behavior` the change must preserve |
| `no_findings` | `reviewedScope` describing what was checked |
| `findings` | `findings` array with at least one complete finding |

Each finding needs `path`, `side` (`new` for additions, `old` for deletions), `line` (one-based changed line), `rule` (e.g. `NS01`), `requirement`, `precedent`, `cost`, `alternative`, `preserve` and a proposed `check`. Use optional `observed` for actual results. Text must be nonblank. The CLI validates every finding, combines duplicate edits and never runs checks.

The CLI rebuilds the packet, binding the response to scope, endpoints, index fingerprint, patch, intent, instruction blobs and catalog. It rejects stale or malformed responses and any response to an empty diff. Review fresh evidence rather than replacing the ID. A valid return sets JSON `status` to the submitted `outcome`.

**Exit codes:** 0 means completion, not approval, even for `pending_review`, `no_changes` or `findings`; 1 means data, Git or I/O error; 2 means usage. Conflicts, binary or submodule changes and unsupported diffs fail. Git output must be UTF-8 and ≤2 MiB per invocation including metadata; instruction path expansion has a separate 1 MiB limit.

### Client setup and proof · NS-505

`init` writes only the root brief. Even previewing `install codex|claude` requires an exact regular-file match with the bundled brief. Both `install` and `uninstall` preview unless given `--apply`. A live trial showed that read-restricted Codex agents could load `AGENTS.md` but not open `NO-SHEEP.md`, so the block includes both a link and a generated portable excerpt. Claude Code uses `@NO-SHEEP.md` in `CLAUDE.md`. Repeating an action is a no-op. Removal restores the original bytes or removes an unchanged file created by installation. Inspect manual references, edits or ambiguous markers yourself. Remove both clients' references before deleting only an unchanged brief you created.

**Offline:** With dependencies cached, run `cargo test --locked --offline --bin no-sheep --test review --test attributes --test install` for disposable Git fixtures. Run `cargo fmt --check` and `cargo clippy --locked --offline --all-targets -- -D warnings` for Rust changes. After a release build, `node --test tests/workflow.test.mjs` simulates handoffs; it launches neither client.

**Manual client trial:** In disposable repos, start Codex and Claude Code separately after installing each reference. Confirm each used the portable instructions, check caller behavior, uninstall and compare the original files. Record evidence privately per [NS-506](BACKLOG.md#ns-506). Offline tests cannot prove client behavior.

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

Use the production preview at `http://127.0.0.1:4387/` (stop with Ctrl+C). Playwright starts its own preview on port 4388 and refuses to reuse a running server. Starlight supplies navigation, MDX and a local search index. The Markdown processor renders selected guide sections at build time; the brief remains selectable without JavaScript. One Preact island handles explorer controls only. `src/components/Rule.astro` renders the same catalog details at `/rules/#ns02` and `/explorer/`. Source links are checked as targets, not fetched. The static output in `dist/` is not a release bundle. The default preview has no public origin or sitemap.

**Milestone 6 rehearsal.** On the homepage, change the request without changing the proposed diff. Follow **Try it on a change** to `/implement/`, `/review/` or `/pilot/`. Use **Present** to run the example with a teammate. Navigate with the arrows, Home or End, and exit with Esc. Open a copied `/present/#keep` link in a fresh session. Can the recipient explain the missing order, identify the one-write check and reach NS01 and the review playbook without narration?

The [order example](src/order.js) checks the guide hunk against the catalog during the build. Sharp, already in Astro’s dependency tree, renders that example into a local link image without a browser or hosted service. The interactive example uses native radio buttons; step links, the playbooks and the Markdown brief work without JavaScript. The pilot view excludes the evaluator key.

### GitHub Pages · NS-605

Rehearse the project path in a separate PowerShell session. This builds into `dist-pages/` and tests locally, without touching the root preview or contacting a published site.

```powershell
$env:NO_SHEEP_PAGES_URL = 'https://shyamsridhar123.github.io/no-sheep'
npm run build
npm run test:site
npm run preview
```

Open `http://127.0.0.1:4387/no-sheep/present/#keep`. Exit to the homepage, open the brief, try search and save the offline explorer. Stop the preview and unset `NO_SHEEP_PAGES_URL` to return to the root build. [Candidate CI](.github/workflows/verify.yml) checks both builds but publishes neither.

**Release owner only.** Require independent merge review, successful hosted verification, the [release gates](CHANGELOG.md#release-gates) and separate approval for public hosting. Record the version, full merged SHA, reviewed site contents and last known good revision. Do not expose a private repository to enable Pages. Check which source links require repository access. No bundle is linked: keep the brief available independently and never substitute a review artifact for a verified, matching release.

Once eligible, choose **Settings → Pages → GitHub Actions**, restrict the `github-pages` environment to reviewed `main` deployments and configure required reviewers. Manually run [Publish GitHub Pages](.github/workflows/pages.yml) on `main` with the cleared SHA. It checks the v0.1.0 checklist, verifies against the configured URL and uploads only `dist-pages/`. Verify the returned URL and shared step in a fresh session before sharing. On failure, unpublish if needed, [revert](#change-control--v010) on a fix branch and repeat review, verification and authorization for the new SHA. Do not move a tag.

## Candidate verification · NS-407

Run `npm run verify` from a clean checkout after the installs above. It records the commit, cleanliness, elapsed time and exit per step in `.monitor/build.json`. The sequence is locked Cargo tests, release CLI catalog check, [simulated client loop](tests/workflow.test.mjs), non-writing drift check, isolated refresh and evidence tests, production build, then Playwright against both surfaces. The required-check reporter rejects missing, skipped and unexpectedly failing checks. For targeted work, `npm run test:offline` runs without a server and `npm run test:site` runs against a fresh preview of `dist/`.

[GitHub Actions](.github/workflows/verify.yml) uses the same command on pull requests and pushes to `main` (Ubuntu 24.04 x64). On Linux install browser system dependencies with `npx playwright install --with-deps chromium`. Read the failing step's log and any retained browser trace before retrying. Verify the event SHA against the included `build.json` before using a candidate tarball. A dirty build is a developer check only. Candidate verification never refreshes tracked files, deploys the site, approves a rule, or creates a user release. Passing checks cannot establish intent, client compatibility, human acceptance or release readiness.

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
