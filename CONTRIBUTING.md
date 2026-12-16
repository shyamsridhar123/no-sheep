# Contributing to No-Sheep

The [eight-stage PDD mandate](BACKLOG.md#ns-104) applies to every change. See [ADR-001](BACKLOG.md#adr-001--tooling-and-documentation). Readers need neither Rust nor Node.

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
