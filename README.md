<h1 id="no-sheep" align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/readme-hero.svg#still">
    <img src="docs/readme-hero.svg" alt="No-Sheep — Catch the code you didn’t ask for." width="100%">
  </picture>
</h1>

<p align="center">
  <strong><a href="#try-the-local-cli">CLI quickstart</a></strong> ·
  <a href="no-sheep-agent.md">Agent brief</a> ·
  <a href="integrations/vscode/README.md">VS Code preview</a> ·
  <a href="https://shyamsridhar123.github.io/no-sheep/">Documentation</a>
</p>

**No-Sheep** helps you review an AI-generated Git diff locally. Which lines serve the request? What could you remove? How would you check that the smaller change still works?

**Experimental — comparative effectiveness unverified.**

Start with the [agent brief](#try-it-on-your-next-change) without installing anything, or [review a staged diff](#try-the-local-cli) with Git and the CLI. Local review needs no model, account or project setup.

## Keep the last line?

In this [worked example](anti-slop-field-guide.md#review), you asked for a formatted order total. Your agent changed the render function:

```diff
-showTotal(order.total)
+showTotal(formatMoney(order.total))
+saveRecentOrder(order.id)
```

**Display only?** Cut the history write. Render twice and expect `$3.50` both times, with zero writes.

**Remember the last order opened?** Keep the write, but move it to the open handler. Open once, render twice, and expect exactly one write.

**Unclear?** Ask which event owns history before recommending a deletion.

[Change the request](https://shyamsridhar123.github.io/no-sheep/#example) · [Implement](https://shyamsridhar123.github.io/no-sheep/implement/) · [Review only](https://shyamsridhar123.github.io/no-sheep/review/) · [Present to a team](https://shyamsridhar123.github.io/no-sheep/present/#keep)

## Try the local CLI

| What you have | Where to start |
| --- | --- |
| [Published v0.1.0](https://github.com/shyamsridhar123/no-sheep/releases/tag/v0.1.0) for Linux or Windows x64 | Use the explicit staged command below. The archive includes the offline guide and explorer. |
| [Development build](#upgrade-or-build-from-source) reporting `0.2.0-dev` | Use the same command, run `no-sheep review` interactively or try [`no-sheep demo`](anti-slop-field-guide.md#invoice-demo) outside Git. |
| [VS Code preview](integrations/vscode/README.md) | Build the unsigned extension separately and select either CLI. There is no Marketplace release. |

**Install v0.1.0.** Verify the downloaded archive against `SHA256SUMS` before extracting it, then follow the bundled README. Alternatively, from a trusted checkout of this repository, use the [installer](scripts/install.py) with Python 3.9 or later. It downloads only the **published 0.1.0 CLI**, even from `main`. No Rust or Node is needed.

- **Windows** · `py -3 -I scripts/install.py` with the Python launcher, or `python -I scripts/install.py` if Python is on PATH. If Windows opens the Store, use the launcher or the verified archive.
- **Linux** · `python3 -I scripts/install.py`

Add the printed directory to PATH (default `~/.local/bin`, Windows `%USERPROFILE%\.local\bin`) or pass `--bin-dir DIR` for a trusted directory already on PATH. For an offline install, append `--archive PATH` with a local copy of the published tarball. The installer checks the pinned archive and executable digests, source revision, platform and version without running archive code.

### Your first review · published and development CLI

In a trusted Git repository, check the installed version and inspect the staged changes. Replace the example request with yours.

```sh
no-sheep --version
git diff --cached
no-sheep review --staged --intent "Format totals without changing history"
```

- **`no_changes`** · Check `git status --short` and `git diff`. Stage only the intended changes. For a committed branch, use `--base main` instead of `--staged` with full history and a local `main`.
- **`pending_review`** · Read the entire diff, even with zero questions. If intent is missing, repeat with `--intent`. In the [order example](#keep-the-last-line), render twice and count history writes. Exit zero does not grant approval.
- **A question points to a line** · Open the caller and check the rule’s exception before cutting code. For example, `no-sheep explain NS04` explains why a one-line helper can still matter to a public caller.

**No diff handy?** With **0.2.0-dev**, run `no-sheep demo`. All three invoice edits show `3.50` twice. One writes history twice. Another adds `futureCache`, which you can remove without changing either measurement. Only the formatter alone satisfies this example plan. The demo uses built-in data and provides no evidence for your own patch.

**Next steps** · [Return a local decision](#try-one-review) · [Preview a reviewer handoff](#ask-a-reviewer-in-one-command) · [Review a PR](#review-a-github-pull-request) · [Open VS Code](#review-in-your-editor) · [Check a smaller variant](#enforce-a-pdd-plan-locally)

### Upgrade or build from source

Only 0.1.0 is pinned today. Upgrades or rollbacks require a reviewed installer containing both pins and `--version VERSION`. To remove the known CLI, repeat the installer command with `--uninstall` and the same directory. Omit `--archive` and `--version`. Modified files are refused. Project instructions stay in place.

For **0.2.0-dev**, run `cargo build --locked --release` with the pinned Rust toolchain in this checkout. Try `./target/release/no-sheep demo` on Linux or `.\target\release\no-sheep.exe demo` on Windows. To use the shorter commands above, put the build directory first on PATH for this terminal and check `no-sheep --version`. If you see an unexpected version, check `Get-Command no-sheep -All` in PowerShell or `type -a no-sheep` in Bash.

### Build a portable bundle

From a clean checkout on Linux or Windows, run `npm run bundle` with Node 24, Git, tar and the pinned Rust toolchain. No site build or `npm ci` needed. Extract the printed archive outside your project and open its `README.md`. For the [local walkthrough](anti-slop-field-guide.md#client-setup), the recipient needs only the trusted CLI and Git. Collect a staged review, return a decision with `--result`, then remove the client integration without losing the change. No model is called by default.

The archive is a local build, not a published release. Verify its origin before running the binary. See [bundle checks](CONTRIBUTING.md#pr-checks-and-development-packages).

### Enforce a PDD plan locally

**Development CLI · 0.2.0-dev.** The requirement owner can now [pin a proof policy](CONTRIBUTING.md#proof-policy) in the plan. L1 limits scope to documentation, L2 checks behavior, L3 also requires a reviewer decision and L4 requires a formal result with replay evidence for every named claim. All levels check the baseline, candidate and generated smaller variants. Existing plans default to L2 and retain any required review.

Use `--verification FILE` for an owner-supplied L4 record. The CLI reports measurements and formal results separately. It checks the supplied data. The [local protected runner](CONTRIBUTING.md#protected-pdd) also checks the referenced file contents. Neither establishes who supplied the evidence. Hosted enforcement remains off.

**Would the smaller change still work?** A Proof-Driven Development (PDD) plan states what must change and what must stay the same. Both CLI versions support `no-sheep plan <plan.json>` and `no-sheep gate`. The gate checks measurements supplied by a trusted harness. To try the [working example](tests/workflow.test.mjs) in this checkout with Node 24 after `cargo build --locked --release`, run

```sh
node --test --test-name-pattern=NS-512 tests/workflow.test.mjs
```

The example accepts two necessary order-display edits, rejects an unused setting next to a required edit, catches a history regression and keeps a required documentation example. It uses disposable Git repositories, not your working files.

For your own project, [define the plan and harness](CONTRIBUTING.md#pdd-gate). In a terminal, the development CLI's bare `no-sheep plan` asks for intent, allowed files, baseline and expected observations, behavior to preserve, and smaller-variant counterexamples. Each prompted answer supports up to 4094 UTF-8 bytes; edit the JSON for longer or multiline values. It emits draft JSON on stdout. Save it as UTF-8 and inspect it before pinning. Keep the plan, pin and harness under the requirement owner's control, separate from the proposed change. For example, in PowerShell 7:

```powershell
no-sheep plan > ../plan.json       # use a fresh owner-controlled file
if ($LASTEXITCODE -ne 0) { throw 'Draft incomplete' }
# Inspect the draft and confirm the baseline observations before pinning.
$pin = no-sheep plan ../plan.json    # committed baseline, before staging
if ($LASTEXITCODE -ne 0) { throw 'Invalid plan' }
# After staging, inspect the obligations. Exit 3 is expected until measured.
no-sheep gate --staged --plan ../plan.json --pin $pin --json
```

Have your test process submit measurements with `--proof -` and stop on **any nonzero exit**. The [optional Node adapter](examples/pdd.mjs) does the selection, in-memory trials and resubmission for a caller-supplied measurement function. The Rust CLI never executes project code or installs hooks. Satisfying the plan is not a review verdict, merge approval or proof of untested behavior.

**Already have a test harness or formal verifier?** Run the [external evidence adapter](CONTRIBUTING.md#external-evidence) from your own Git repository. It checks your trusted results against the exact staged bytes without running the proposed code. No project initialization, model or source upload is required.

**The local gate trusts its caller.** An author who controls the harness can supply invented results or skip the check.

### Rehearse a protected PDD check

[Try the NS-513 runner](CONTRIBUTING.md#protected-pdd) against a disposable repository. Run `scripts/protect.mjs` with Node 24 from a separate, repository-controlled checkout, never the proposed branch.

The owner freezes the plan, baseline, CLI and data-only harness **before** implementation. Once the proposal is committed, one invocation runs both measurement and confirmation:

```sh
node scripts/supervise.mjs "$repo" "$owner" "$pin" "$base" "$head"
```

Use the owner’s retained pin and current full commit IDs. The supervisor measures the committed blobs and smaller variants without executing target code. It records a job only after a successful check process, then remeasures the same inputs. Require exit 0 and exactly `{"status":"satisfied"}`. A blocked attempt cannot approve a change or merge it.

[ADR-004](docs/adr/004-protected-pdd-enforcement.md) permits local validation only. This does not enable GitHub branch protection or authorize a merge or release.

**Contributing to No-Sheep?** Push your branch and open a PR as usual. The existing Linux and Windows verification jobs check that the required proof regression tests actually ran. No extra command, model, account or proof upload is required. For an optional [headless status check](CONTRIBUTING.md#ns-515), run `node scripts/pr-proof.mjs PR_NUMBER` in a trusted checkout. It prints one JSON result with the next action. Only an owner-controlled check can match independent evidence.

### Try one review

**Development build (0.2.0-dev):** Run `no-sheep review` in a terminal. Choose `staged` or `base`, supply a local ref for the latter, and describe what must change and what must stay the same. A blank answer cancels. This local preview never stages files or starts a reviewer. For scripts and the published CLI, use explicit arguments below.

Use `--staged` to review the index against HEAD. For committed changes since the common ancestor with local `main`, use `--base main` instead (requires full history and Git with `--attr-source`). In the [order history example](anti-slop-field-guide.md#review), keep the formatter. Remove a history write on render, keep it once on open if required, or ask when the contract is unclear.

For this **PowerShell 7** example, deliberately leave the history requirement unspecified. Collect a fresh packet because the intent has changed. Keep it private. It includes your patch.

```powershell
$intent = 'Show the formatted order total'
$packet = no-sheep review --staged --intent $intent --json
$packet
$p = $packet | ConvertFrom-Json -AsHashtable
if ($p.status -ne 'pending_review') { throw 'Expected a staged change' }
```

In the same session, simulate the reviewer asking about history. For a real review, use their response instead. `--result` reads a regular UTF-8 JSON file (at most 1 MiB).

```powershell
$result = [IO.Path]::GetTempFileName()
@{ version = 1; evidenceId = $p.evidenceId; outcome = 'ask'
   question = 'Should opening an order record it in history?' } |
  ConvertTo-Json | Set-Content -LiteralPath $result -Encoding utf8NoBOM
no-sheep review --staged --intent $intent --json --result $result
```

Expect `"status":"ask"`. Validation checks the response against the packet, not whether the reviewer is right. Exit 0 is not approval. `pending_review` still needs review even with no questions; `no_changes` means only that the selected diff is empty. If the index or intent changes, regenerate the packet and review again. See [return fields and limits](CONTRIBUTING.md#developer-cli).

### Ask a reviewer in one command

**Development build (0.2.0-dev)** · Preview the handoff locally. Substitute `claude` for Claude Code.

```sh
no-sheep review --staged --intent "Format totals without changing history" --preview-reviewer codex
```

Check the client, scope, file count, input size, potential charges and exact client input, including the private patch. **Stop here to keep it local.** Only if sharing is allowed, replace `--preview-reviewer codex` with the printed `--reviewer codex --allow-disclosure preview:…` arguments. The ID binds the client name and complete input. A different client, request or patch needs a fresh preview. Never run commands from the patch itself.

**Published v0.1.0 and development builds:** The older packet-ID flow below binds the packet, not the client or surrounding prompt.

First inspect the packet locally. **Only if you are allowed to share it**, select one trusted, signed-in client on PATH. The following sends the intent, selected patch, instruction paths and IDs, local questions and portable guidance to that client. Its configured provider may receive the data and charge for usage.

```powershell
$intent = 'Format totals without changing history'
$preview = no-sheep review --staged --intent $intent --json | ConvertFrom-Json -AsHashtable
$preview.patch
# After inspection, bind consent to this exact packet:
no-sheep review --staged --intent $intent --reviewer codex --allow-disclosure $preview.evidenceId --json
```

For one-step use, `--allow-disclosure current` explicitly authorizes the selection **at invocation time**, without checking a prior preview. Prefer the ID when inspecting first.

Substitute `claude` for `codex` to use Claude Code. Each invocation needs its own consent. Missing context can yield `ask`. A failed client or a changed packet cannot become a clean review. For sensitive work, stay with local evidence and a file-based response. See [reviewer boundaries](CONTRIBUTING.md#explicit-reviewer--ns-509).

### Review a GitHub pull request

Check out the event's exact head with full history. Run `no-sheep review --pr-event event.json --json` against a GitHub pull request payload. The [advisory workflow](.github/workflows/pr-evidence.yml) compares this packet with local `--base` evidence for same-repository PRs. Its job summary shows the exact base tip, merge base, head, counts and next local review action. A pending review asks for intent; zero questions still requires reviewing the full patch. An empty comparison asks you to confirm the selection, and a failed check reports unavailable evidence. The summary contains no paths, patch, instructions or PR body and never invokes a reviewer or posts comments.

Check that the displayed revisions still match the PR. The checker rechecks its event and checkout before reporting, but cannot tell whether an offline event is still current on GitHub. Rerun with a fresh event after either tip changes; historical summaries are not current approval.

### Review in your editor

Follow the [VS Code preview instructions](integrations/vscode/README.md) to launch from source or install a locally built VSIX in a separate profile. Bring your own trusted CLI and Git. Run **No-Sheep: Review Change Locally**, choose staged or committed changes and enter the request. Select a location to open a read-only snapshot of the index or commit, including deleted lines. Unsaved edits stay outside that snapshot. If the selection changes, start a fresh review. **No-Sheep: Clear Review** closes the snapshots. The extension never calls a model or edits your project.

### Optional client setup

**Development build (0.2.0-dev):** In a trusted Git worktree, run `no-sheep init --agent codex` or `no-sheep init --agent claude` to preview both the brief and the client instructions. Repeat with `--apply` to create the missing brief and install the reference. This does not launch a client. Run `no-sheep verify` to check the file, then [check what the client loaded](CONTRIBUTING.md#client-setup-and-proof--ns-505) in a fresh session. If the second write fails, inspect both files; the standalone brief can remain. Fix the conflict and preview again. Use `no-sheep uninstall codex` or `no-sheep uninstall claude` to preview removal; add `--apply` to remove just the managed reference.

Follow [enable → change → review → removal](anti-slop-field-guide.md#client-setup) for Codex or Claude Code. The walkthrough is in the development archive’s field guide. After `no-sheep init` and `no-sheep verify`, preview `no-sheep install codex` or `no-sheep install claude` before using `--apply`. [Upgrading an existing installation?](CONTRIBUTING.md#client-setup-and-proof--ns-505)

## Try it on your next change

No-Sheep requires [Proof-Driven Development (PDD) · #14](https://github.com/shyamsridhar123/no-sheep/issues/14) for every backlog item. Follow the [eight stages](BACKLOG.md#ns-104). Keep the evidence proportional to the risk and reuse the issue, diff, and existing checks.

1. Copy the [agent instructions](no-sheep-agent.md) and fill in **Implement** or **Review only**. See the [sample invocation](anti-slop-field-guide.md#prevent) or the [one-pass review](anti-slop-field-guide.md#review).
2. Before editing, find the nearest working example in the repository. Identify where the relevant policy already lives.
3. Name a plausible wrong result and how you would detect it. Write the smallest change that serves the request. Review the diff against the rules below.
4. For each candidate simplification, name the location, rule, local precedent, cost, smaller alternative and behavior to preserve. Keep the code when the evidence supports it.

For example, a request to trim a customer name might yield a new normalization service, a factory, and a second copy of the trimming policy. If the existing customer parser already owns normalization, change it there. Keep the adapter if it also translates an external format that callers rely on.

## Rules

These are candidate review prompts. A match is a reason to check the caller, not a reason to delete code.

| ID | Review prompt |
| --- | --- |
| NS01 | Keep the change within the request |
| NS02 | Reuse the local solution |
| NS03 | Give each policy one owner |
| NS04 | Collapse pass-through layers |
| NS05 | Defer speculative options |
| NS06 | Validate at the boundary |
| NS07 | Keep types and failures meaningful |
| NS08 | Challenge the dependency |
| NS09 | Keep comments that explain decisions |
| NS10 | Retire obsolete paths carefully |
| NS11 | Simplify tests around behavior |
| NS12 | Respect existing module boundaries |

The [rule contract](anti-slop-field-guide.md#contract) explains the evidence and exceptions. Use the [five simplification recipes](anti-slop-field-guide.md#recipes) to compare edits with cases where they would break a caller. The [catalog](anti-slop-catalog.json) contains the structured rules, patterns, examples, and source records.

## Explore the research

Download or clone the repository and open [anti-slop-explorer.html](anti-slop-explorer.html) locally in a browser. The explorer embeds its data and runs offline. GitHub displays the HTML source.

| Resource | What to look for |
| --- | --- |
| [Field guide](anti-slop-field-guide.md) | 40 patterns across 8 families, 12 rules, and 3 worked reviews |
| [Research catalog](anti-slop-catalog.json) | 24 GitHub projects, 8 research findings, and 64 source records |
| [GitHub Next PDD Kit](pdd-kit-review.md) | How to capture intent and examples before an agent writes code |
| [Antithesis review](antithesis-review.md) and [inventory](antithesis-inventory.json) | Background on failure discovery and reproducible examples |
| [Hydo and OpenThesis](hydo-openthesis-comparison.md) | Supplementary comparison with a [probe](hydo-reservation-probe.py) and [visualization](visualizations/hydo-openthesis-evidence.html) |

## Project status

**[Draft vision · #13](https://github.com/shyamsridhar123/no-sheep/issues/13)**

> Help developers use AI to make the smallest sufficient change that delivers their intent, fits the codebase, and preserves the behavior people rely on.

**Experimental v0.1.0 · Linux and Windows:** the [Rust CLI](#try-the-local-cli), the Markdown guide, copyable agent instructions, JSON catalog and standalone HTML explorer. No Rust or Node installation is needed for manual use. The 12 rules are candidates, not pilot-validated release decisions.

Check `no-sheep --version`. The v0.1.0 release prints `no-sheep 0.1.0`. Later builds of `main` print `no-sheep 0.2.0-dev`, and their bundle READMEs say **Development build only.** The exceptions are `21d1f3b` and `046b4fc`: they came after the tag but before the version change, so they still print `0.1.0`. To identify the release, check that a bundle README says it was built from `be39b49`. The [release checklist](CHANGELOG.md#release-gates) tracks publication separately from the build. Under [ADR-005](docs/adr/005-experimental-release.md), all twelve rules stay on Hold as review prompts only.

Local questions cover selected patterns in `.js` and `.ts` on v0.1.0. The development scanner adds `.mjs` and `.cjs`, including simple forwarding arrows and functions. Use `no-sheep review --help` and `no-sheep review --local-extensions` on 0.2.0-dev. An eligible file can still receive no question. A [supported public import](anti-slop-field-guide.md#project-note) may need to stay even when a private wrapper beside it does not.

The [pilot plan](PILOT.md) records starting behavior, not comparative results. [Comparison](BACKLOG.md#ns-301) and [rule decisions](BACKLOG.md#ns-302) remain open for research after release. One separately authorized study can inform v0.2.0. Agent reviews do not establish human savings.

The [backlog](BACKLOG.md#roadmap) separates the 16 GitHub delivery issues from [delivery and marketing work](BACKLOG.md#delivery-and-marketing-north-star). The [evidence guidance](anti-slop-field-guide.md#evidence-budget) covers option interactions, scaling and concise reviews.

### Local development · ADR-001

The [architecture decision in #13](https://github.com/shyamsridhar123/no-sheep/issues/13) keeps the framework language-agnostic. The contributor tools below are optional for readers. See [build and change control](CONTRIBUTING.md) and [release gates](CHANGELOG.md#release-gates). Check the specific workflow run before using an artifact.

| Work | Purpose |
| --- | --- |
| [Rust CLI · #15](https://github.com/shyamsridhar123/no-sheep/issues/15) | Validate the canonical JSON catalog and its references without modifying it or judging developer intent. |
| [Astro, Starlight and MDX · #16](https://github.com/shyamsridhar123/no-sheep/issues/16) | Build static pages from the catalog and existing Markdown. Use Astro Islands for interactive controls and keep the [offline explorer](BACKLOG.md#ns-403) independent. |
| [GitHub Actions · #17](https://github.com/shyamsridhar123/no-sheep/issues/17) | Run Cargo tests, catalog checks, the site build and Playwright checks on the same revision. Produce review artifacts, not an automatic release. |

Use a checkout with rustup, Node 24 and npm 11. On Linux, `npm run verify` also needs `python3` with the standard library's `ctypes` module for the [orphaned worker test](CONTRIBUTING.md#protected-pdd).

```sh
npm ci
npx playwright install chromium
npm run verify
npm run preview
```

Open `http://127.0.0.1:4387/`. Choose **CLI** for the quickstart, **Try it on a change** for the playbooks and editor preview, or **Present** for the [team walkthrough](CONTRIBUTING.md#documentation--ns-406). For independent architecture, verification and release assessments, see the [optional local monitor](CONTRIBUTING.md#independent-monitoring-pipeline). It uses model quota and cannot approve a release.

## License

No-Sheep is licensed under the [Apache License 2.0](LICENSE). Bundles and site builds from revisions that contain this file include it; the v0.1.0 archives predate it. The site's [Geist font](public/fonts/OFL.txt) ships under the SIL Open Font License 1.1.
