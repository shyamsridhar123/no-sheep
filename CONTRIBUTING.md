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
