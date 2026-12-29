# Contributing to No-Sheep

The [eight-stage PDD mandate](BACKLOG.md#ns-104) applies to every change. See [ADR-001](BACKLOG.md#adr-001--tooling-and-documentation). Readers need neither Rust nor Node.

## Developer CLI

[ADR-002](docs/adr/002-developer-tool.md) approves implementation, not release. See the [quick start](README.md#try-the-local-cli) and [developer backlog](BACKLOG.md#developer-tool). Use trusted Git on PATH and a trusted checkout. Treat patches, repository text and responses as data, not commands. Keep packets and results private; never send target code to the maintainer monitor.

### Select evidence · NS-502–503

In 0.2.0-dev, bare `review` prompts for staged or base scope and intent only if stdin, stdout and stderr are terminals outside CI. It never selects a reviewer. Redirected and CI calls still require explicit flags (usage exit 2). Terminal decisions identify the reviewed range and files, show the candidate rule and its symptom alongside each finding, and separate proposed checks from observations. Use `--json` for the full machine-readable record.

Choose exactly one scope. Git runs without fetching, replacement objects, external diff or text conversion. Renames appear as deletion plus addition.

- `review --staged` compares HEAD (empty tree before the first commit) to the index. It uses index attributes and needs a temporary directory outside the repository. If set, `GIT_INDEX_FILE` must be absolute. The CLI rejects index drift detected between the start and end of collection. This is not an atomic snapshot; avoid concurrent staging.
- `review --base <ref>` compares the unique merge base to committed HEAD. It uses HEAD attributes via Git's `--attr-source`. Supply complete history and an unambiguous local ref or full commit ID.
- `review --pr-event FILE` expects a regular UTF-8 JSON file up to 1 MiB with a positive `number` and full commit IDs at `pull_request.base.sha` and `pull_request.head.sha`. Use a trusted event and the actual head checkout, not GitHub’s merge commit. The command cannot check whether an offline event is still current on GitHub. Supply a fresh event after updates. No tokens or API calls are needed. The same `--intent` and exact commits produce the same evidence ID as local `--base`. `pullRequest` labels the local result only. The number is not proof of identity and is omitted from the reviewer packet. Both modes bind the base tip as well as the merge base. Regenerate older packets before returning results.

Use `--json` for literal patch data; multiline review text preserves tabs and newlines and escapes other controls. Individual fields escape tabs and newlines too. A version 1 packet includes `status`, `scope`, `from`, `to`, `baseTip` (null for staged), `intent` (null if omitted), `files`, `patch`, `questions`, `handoff`, `catalogId`, `evidenceId`, `indexFingerprint` (null for base or a missing index) and two maps:

- `instructions`: tracked regular `AGENTS.md` and `CLAUDE.md` paths for each changed file, from root to parent.
- `instructionBlobs`: instruction path to Git blob ID. Inspect those versions, callers, precedents and tests at the selected revision, not newer worktree copies.

`no-sheep explain NS04` shows the bundled rule and exception. In the development build, local questions cover selected patterns in `.js`, `.ts`, `.mjs` and `.cjs` files. A new one-argument function or single-line `const dispatch = x => send(x);` within three lines of an unchanged matching call can prompt a question. Arrows require a terminating semicolon. Check for a supported facade, receiver or error translation before removing a helper. Changed questions require fresh review evidence and can introduce new alternative checks in the gate.

With **0.2.0-dev**, run `no-sheep review --help` for scope selection and `no-sheep review --local-extensions` for file suffixes. Text output gives the next action for the selected scope. Eligibility counts describe suffixes only. A pending packet with no questions still needs review. A reviewer preview summarizes the scope and input byte count before the full input. Check the named client, data and potential cost before authorizing that exact preview.

Additional JS/TS questions: NS07 checks an added catch that only rethrows the same binding around one unchanged call. NS09 checks an added `//` comment that literally repeats the next unchanged call. Error translation and explanatory prose are controls. Both are limited to simple calls, 160-byte snippets and 32 additional questions combined. Required notices, cleanup and supported interfaces override apparent redundancy. A missing question is not a pass.

### Explicit reviewer · NS-509

**Development preview (NS-710).** Use `--preview-reviewer codex` or `--preview-reviewer claude` with an explicit scope and intent, without `--result`, `--reviewer` or consent. No client launches. With `--json`, a nonempty selection returns `status: preview_only`, `reviewer`, `notice`, the exact stdin string `input` and a `disclosureId` prefixed with `preview:`. Empty selections return the existing `no_changes` packet. Keep the preview private. To consent once, supply the same scope and intent with `--reviewer NAME --allow-disclosure DISCLOSURE_ID`. The ID covers the client name, portable brief, contract and packet, not the executable, provider or local PR label. It is a content check, not an expiring credential. Review the executable and account separately. The following older forms remain supported.

Use `--reviewer codex` or `--reviewer claude` with `--intent` and `--allow-disclosure <evidenceId>` **instead of** `--result`. The inspected ID must match before launch. The literal `current` authorizes the current selection without prior ID matching; it does not pin an earlier preview. This opt-in is for authorized local use on a trusted machine. Inspect `--json` first: the packet includes source and may contain private data. The child receives the evidence packet (minus the PR label), bundled portable instructions and response contract via stdin, not a request to read your worktree. It sees instruction paths and Git identities, not their file contents unless included in the patch. If the reviewer needs additional context, use a manual handoff.

Use a trusted native executable on an absolute PATH entry outside the project. The child runs from a new temporary directory with Git overrides and inherited directory hints (`PWD`, `OLDPWD`, `INIT_CWD`) removed. The clients still inherit their normal account environment; this is not an OS isolation boundary. Use a compatible configured model. The Windows rehearsal used Codex CLI 0.178.0 and Claude Code 2.1.229 with `ANTHROPIC_MODEL=claude-sonnet-4-6`. No automatic fallback, posting or second model attempt. CI and GitHub Actions environment markers block reviewer invocation. Empty patches skip it. Input is capped at 256 KiB, stdout at 1 MiB, and the direct child at 180 seconds. Timeout does not cancel remote work or guarantee descendant termination. A nonzero exit, invalid response or changed evidence fails without a verdict. Inspect client setup independently; stderr is not forwarded.

### Return a decision · NS-504

Repeat the original command with `--result FILE`. Supply one UTF-8 JSON object (≤1 MiB) with `version: 1`, the original `evidenceId`, `outcome` and **only** the matching payload below. Without `--intent`, only `ask` is valid.

| `outcome` | Required payload |
| --- | --- |
| `ask` | `question` that could change the decision |
| `keep` | `behavior` the change must preserve |
| `no_findings` | `reviewedScope` describing what was checked |
| `findings` | `findings` array with at least one complete finding |

Each finding needs `path`, `side` (`new` for additions, `old` for deletions), `line` (one-based changed line), `rule` (e.g. `NS01`), `requirement`, `precedent`, `cost`, `alternative`, `preserve` and a proposed `check`. Only file-based responses may supply `observed` for actual results. Assisted findings with this field are rejected. Text must be nonblank. The CLI validates every finding, combines duplicate edits and never runs checks.

The CLI reads the result before rebuilding the packet, binding the response to scope, endpoints, index fingerprint, patch, intent, instruction blobs and catalog. After hashing it rechecks HEAD and the selected base, PR identity or index. These samples do not lock the checkout. It rejects detected changes, stale or malformed responses and any response to an empty diff. Review fresh evidence rather than replacing the ID. A valid return sets JSON `status` to the submitted `outcome`.

**Exit codes:** 0 means completion, not approval, even for `pending_review`, `no_changes` or `findings`; 1 means data, Git or I/O error; 2 means usage. Conflicts, binary or submodule changes and unsupported diffs fail. Git output must be UTF-8 and ≤2 MiB per invocation including metadata; instruction path expansion has a separate 1 MiB limit.

### Editor prototype · NS-713

The [VS Code preview and local packaging instructions](integrations/vscode/README.md) use the same version 1 JSON under ADR-002. The view uses the developer-selected native CLI for an explicit staged/base selection and optional `--result` validation. Source snapshots use a separately selected native Git executable by absolute path. Rust owns evidence and review policy. Keep the unsigned VSIX local. Marketplace publication is outside this checkpoint.

The adapter reruns the selection and result validation on each navigation, then checks again after reading source. Old-side findings read the selected `from` commit; new-side locations read the selected index or `to` commit. A read-only content provider keeps those coordinates independent of changed or unsaved working files. The full packet, validated response, location fields and CLI rule explanation stay available as text. No markdown commands or source-provided commands execute.

The view is a snapshot, not an atomic freshness guarantee. A missing CLI, failure, unsupported JSON or changed evidence clears it. Cancellation and **Clear Review** invalidate pending startup and reads and close its snapshot tabs. After an outstanding picker closes, a cancelled startup opens no later prompts. Each child has a 15-second deadline and an 8 MiB UTF-8 output limit. The process deadline stops the direct child; this local prototype is not a process-tree sandbox. Use trusted Git and CLI executables. See the [disposable adapter and editor lifecycle checks](tests/editor.test.mjs), included in `npm run verify`. Native extension-host rehearsal is separate from those host doubles.

<a id="pdd-gate"></a>

### Local PDD gate · NS-512

`review` prepares evidence. **`gate` decides whether the selected change satisfies a previously pinned, measurable contract.** These are different questions. The gate is read-only and model-free. It never runs target code, accepts a test command, edits a file or installs a hook. [ADR-004](docs/adr/004-protected-pdd-enforcement.md) defines a separate protected runner. Validate it in disposable repositories first; hosted execution and branch settings need separate authorization.

**1. Pin the requirement before implementation.** The owner supplies a UTF-8 JSON plan. To draft it with the development CLI, run bare `no-sheep plan` in a terminal before staging. It displays the baseline commit and asks for intent, a tracked precedent, justified file paths, named observations and an explicit contextual-review requirement. Include at least one result to improve and one to preserve. Enter exact single-line values of at most 4094 UTF-8 bytes; an empty line is a valid observation. An optional counterexample names another predicted wrong value from a smaller variant.

The completed JSON goes to stdout and prompts go to stderr, so stdout can be redirected to a fresh owner-controlled file. The CLI creates no file. EOF, invalid answers, an invalid plan, a missing precedent or a changed baseline emits no draft. Noninteractive input and CI do not prompt; use an existing file with `no-sheep plan <plan.json>`. Total answers and emitted JSON remain bounded to 1 MiB. The per-answer limit refuses terminal lines at the boundary where input may already have been truncated. For longer or multiline observations, edit the JSON as UTF-8 before pinning; plan files retain their existing 1 MiB limit. The owner must inspect the draft and obtain baseline observations independently; drafting neither measures behavior nor establishes ownership.

This example matches the [order fixture](tests/workflow.test.mjs):

```json
{
  "version": 1,
  "intent": "Display cents and an empty state without changing order history.",
  "precedent": "order display.json",
  "files": [{ "path": "order display.json", "why": "Existing display configuration" }],
  "checks": [
    { "id": "total", "before": "$3.5", "expected": "$3.50" },
    { "id": "empty", "before": "", "expected": "No orders" },
    { "id": "history", "before": "[42]", "expected": "[42]" }
  ]
}
```

Use a committed HEAD with no staged changes. `no-sheep plan ../plan.json` verifies a tracked regular precedent and prints a pin for the baseline commit, bundled catalog and **exact plan bytes**. Keep it independently of the author and the patch. Use literal repository-relative paths with `/`, no glob expansion. Each allowed path needs a reason; unused paths need not change. Check IDs are unique. Require at least one improvement (`before` differs from `expected`) and one invariant (equal). Values are exact strings, including empty strings. A check may specify another `counterexample` string, distinct from `expected`, e.g. `"[]"` for a smaller implementation that breaks a required history write. Set top-level `"requireReview": true` to require a reviewer even when no local questions are raised.

**2. Inspect the candidate.** Use `no-sheep gate --staged --plan ../plan.json --pin <original-pin> --json`, or substitute `--base <ref>` or `--pr-event <file>` as in review. The plan provides the intent. The selected starting commit must match the pin. With no proof this is a **blocked** request, never a pass. Look at `blockers` before measuring. `files[i]` and `blobs[i]` identify the same path and its exact Git blob IDs (`before` and `after`, `null` for absence). Read these objects, not working files. The gate does not include the full patch by default; questions can contain source snippets. To request a private handoff on an initial `gate --json` call (without `--proof` or `--result`), add `--review-packet`. This adds `reviewPacket` only when an in-scope change needs a reviewer or raises a question. It contains the actual patch and intent. The gate stays blocked.

**3. Measure and simplify.** Run the same trusted, isolated checks on the baseline, candidate and each smaller variant. Each trial starts from the complete candidate. Do not count an error, timeout or skipped test as the predicted failure. Each `probes` index is zero-based:

- `omit`: in `files[file]`, replace the `new` line range with the `old` baseline range. Ranges are zero-based, end exclusive. Contiguous added/deleted lines form one edit. For a whole file addition/deletion restore its previous absence/content. For a sole edit the baseline already supplies this trial.
- `drop_key`: remove just the named top-level member from the candidate `.json` object. Every key is new if the file did not exist or the baseline was a non-object JSON value. Use a semantic JSON check. The Node adapter cuts that member and its separator from the original text without normalizing the others. This preserves wide integers, escapes, field order and repeated names in nested objects.
- `alternative`: test the smaller alternative for the specific rule and location. Interpret it as data, never code. A question also needs a matching `keep` decision via `--result FILE` using the [review response format](#return-a-decision--ns-504). A blanket `no_findings` cannot clear a question. `ask` and `findings` always block when supplied. Run `review` separately with the same selection and exact plan intent to inspect the packet.

**4. Return measurements.** The [Node 24 adapter](examples/pdd.mjs) illustrates an automated loop for a trusted test process. `measure` takes a `Map` of **changed paths only** to UTF-8 text or `null`, and returns an object of check IDs to observed strings. It must not derive answers from the plan or load executable code from the proposed change. When needed, a third argument `(question, source) => smallerSource` provides a trusted in-memory variant. An absent variant stays blocked. See [the runnable tests](tests/workflow.test.mjs) for both cases. On Windows, build the [local launcher](#protected-pdd) before using `timeoutMs`.

```js
import { prove } from './examples/pdd.mjs';

// In the owner's test process, with its own measure function and protected inputs:
const report = await prove({ plan, pin, scope: ['--staged'] }, measure);
if (report.status !== 'satisfied') throw Error(JSON.stringify(report.blockers));
```

Other harnesses can repeat the exact gate command with `--proof -` (stdin) or `--proof FILE`. Supply one object with `version: 1`, the original `planId` and `evidenceId` from the request, `observations` (one `{id, before, after}` per check), and `reductions` (one `{probe, check, actual}` per probe **and** check, or `[]` without probes). Duplicate, unknown or stale data is invalid. A smaller variant meeting the entire contract is `unjustified`: simplify or identify a missing requirement. Every variant must reproduce at least one planned wrong result, and no unpredicted ones. Never stamp old observations with a new ID.

Use the same plan and independent measurement function to distinguish these [executable examples](tests/workflow.test.mjs):

| Proposed edit | Observations and smaller variants | Gate result |
| --- | --- | --- |
| Format cents and add the required empty state | The candidate meets all three checks. Omitting either edit reproduces its planned wrong result. History stays `[42]`. | Satisfied for the supplied plan and measurements |
| Also add an unused cache setting | Removing the setting still meets every check. | Blocked: `unjustified`; remove it or ask the owner about a missing requirement |
| Record history on every render | Rendering twice returns `[42,42]` instead of `[42]`. | Blocked: `regression`; restore the behavior |

**Stop on every nonzero exit.** `3` means blocked, `1` invalid or unsupported evidence, `2` usage. `0` from `gate` means `satisfied` for this plan only. `reviewStatus` can still be `pending_review` if no question or plan requirement called for judgment. No result establishes authorship, execution, coverage of unmodeled behavior, general minimality or approval. Only trust measurements from a harness you control. Content IDs detect drift; they are not signatures or proof of when the plan was created. The CLI alone cannot prevent a user skipping the command.

**Ambiguous JS/TS:** `review` omits questions it cannot support. `gate` stops with exit 1 if a recognizable match exceeds the snippet limit or its context is uncertain. Examples include exports, template literals, possible statement continuations and blank lines or standalone comments within or after a simple rethrow. A hunk that ends mid-pattern cannot rule out a rethrow. An export alone, an error translation or a visible `finally` block does not trigger this stop. The scanner recognizes line patterns, not arbitrary JS/TS syntax. A line starting with `/*` must contain only complete comments on that line; otherwise the gate stops rather than risk hiding later code. Narrow the change and inspect the context.

**Limits:** regular files or proof stdin, 1 MiB each. Git selection limits above apply. At most 32 contiguous edit groups (so the NS-508 question budget cannot hide an obligation) and 64 total probes; narrow the change rather than truncating it. Mode changes, nonregular paths and files without text edits are unsupported. Added or modified `.json` files must parse, have unique top-level keys for objects and fit the 2 MiB Git limit; new key names are limited to 1,024 UTF-8 bytes. The example adapter limits each blob to 2 MiB. Contiguous changes can mask unrelated work; preserve unrequested effects explicitly in the checks.

<a id="proof-policy"></a>

### Pin a proof policy · development CLI

Choose the level **before** implementation. Add `policy` to the existing plan object before running `no-sheep plan PLAN`. A level change requires a new pin. The scope, baseline, expected change, preservation checks and every generated smaller variant remain mandatory at all levels. For a single edit the unmodified baseline already measures its omission.

| Level | Owner use | Extra requirement |
| --- | --- | --- |
| 1 | Plain documentation | All allowed paths must end in `.md`, `.txt` or `.rst`. Check the contents too. A suffix alone cannot establish risk. |
| 2 | Behavioral changes | Existing gate contract. This is the default for plans without `policy`. |
| 3 | Refactoring, dependencies or compatibility | A matching `--result` decision is mandatory. Open questions still need an explicit keep decision and tested alternatives. |
| 4 | A critical property with a frozen specification | L3 plus 1–16 unique formal obligations. Each needs reported proof and independent replay. |

For levels 1–3 use a value such as `{"level":3}`. For level 4, a policy value and its separate verification record have the shapes below. Replace every placeholder with owner-held data. Keep raw records and results private.

```json
{
  "level": 4,
  "obligations": [{
    "id": "history",
    "claim": "Each open appends exactly one entry. Redrawing appends none.",
    "contractSha256": "<digest of frozen specification, assumptions and toolchain>"
  }]
}
```

```json
{
  "version": 1,
  "planId": "<original plan pin>",
  "evidenceId": "<gate selection ID>",
  "results": [{
    "id": "history",
    "status": "proved",
    "artifactSha256": "<digest of the proof bundle and controls>",
    "replaySha256": "<digest of the separate replay record>"
  }]
}
```

Use the gate's JSON request to obtain the evidence ID. Keep the original pin separately. In a trusted shell with an owner directory outside the target repository, check a staged selection with the development CLI.

```sh
no-sheep gate --staged --plan "$OWNER/plan.json" --pin "$PIN" --json
no-sheep gate --staged --plan "$OWNER/plan.json" --pin "$PIN" --json \
  --proof "$OWNER/proof.json" --result "$OWNER/review.json" \
  --verification "$OWNER/verification.json"
```

The first call normally exits 3 with outstanding obligations. The second checks the selected revision and supplied records. `proof.json` holds the existing measured observations and reductions. `review.json` is the separate contextual reply. `verification.json` binds the formal results to this plan and evidence ID. Each SHA-256 is 64 lowercase hex digits. A refuted row uses `id`, `status` and `artifactSha256` for the counterexample. An unproven row uses only `id` and `status`. Omitted rows remain unproven. Unknown or duplicate rows, stale records and malformed inputs fail. Never turn verifier errors, timeouts or tests into proved rows.

Read `measurements`, `reviewStatus`, `policy.reported`, `policy.obligations` and `blockers` separately. A refutation takes precedence in the summary. A reported proof never overrides a regression. Stop on every nonzero exit. The CLI validates the record format and binding, **not** the proof, author identity or independence. The external adapter also accepts `--result FILE` and `--verification FILE` after its records argument. Its compact summary retains `measurements`, `level` and `reported`.

Once scope and review are settled, the adapter measures the change even when a formal result is missing or refuted. It preserves the formal blockers alongside any measured regression. The external adapter uses private copies of the selected reply and verification record for both gate calls and compares the originals again before returning a result.

**Local protected rehearsal.** Use the [owner setup below](#protected-pdd). Before freezing, place each nonempty contract bundle in the private owner directory as `proof-<sha256>`. After review, put the decision in `review.json`, the result record in `verification.json` and each proof, counterexample and replay file under its own `proof-<sha256>` name. Files must be regular, singly linked and at most 1 MiB each. The controller registers the new attempt before checking contract files, includes the verification record in the job binding and repeats those checks during confirmation. Restoring a missing contract cannot revive a superseded job. Formal feedback uses a zero-based `obligation` index and prioritizes a refutation over a missing result. Any controller or pinned input change requires a fresh freeze. The owner must still establish provenance, check the underlying proof and assign a separate reviewer. No artifact is executed.

**Reproduce the admission check.** On a trusted local installation outside CI, run `node scripts/verify-admission.mjs ABSOLUTE_TRUSTED_VERUS` with Verus `0.2026.09.20.aef82ed`, its matching Rust 1.98.1 sysroot, libraries and solver. The [driver](scripts/verify-admission.mjs) checks the source digest, enables the inline specifications in [the production predicate](src/gate/admission.rs), names its return value and checks the body and loop without compiling or running a target binary. It also requires seven altered copies to fail the postcondition. Check the verifier and solver installation independently on each replay.

This check covers only the Boolean admission decision for already classified inputs. It excludes the parser, evidence origin, classification, the measurement evaluator and recommendation correctness. The [NS-702 experiment](docs/adr/006-verus-assess.md) and [NS-703 comparisons](docs/adr/007-recommendation-proofs.md) still need independent inputs and replay. No local result enables hosted execution.

<a id="protected-pdd"></a>

### Protected PDD rehearsal · NS-513

**Who measured it?** `gate` can accept made-up observations if the caller supplies them. For [ADR-004](docs/adr/004-protected-pdd-enforcement.md), a repository-controlled process runs [the controller](scripts/protect.mjs) on each proposed commit, then requires **both** that successful job and an independent remeasurement at the merge boundary. This is a local implementation for disposable repositories. No hosted protection, hooks, model calls or automatic merge. The portable CLI still needs no Node runtime.

To reproduce the [comparison](tests/protect.test.mjs), build `cargo build --locked --release`, then run `node --test tests/protect.test.mjs tests/supervise.test.mjs tests/measure.test.mjs tests/protected-git.test.mjs`. The fixtures use synthetic inputs, not the repository being built.

**Windows preparation.** Run `node scripts/build-windows-job.mjs` from the trusted installation before running the tests or freezing a policy. `npm run verify` includes this step on Windows. The [build](scripts/build-windows-job.mjs) stages an independent copy of the [Rust launcher](examples/windows-job.rs) at `target/windows-job.exe`. The controller pins that executable along with the adapter. Use a fresh owner freeze after upgrading. The launcher and its Windows bindings are development tools outside the distributed CLI.

Timed Windows calls require an `.exe` target (case insensitive). The adapter adds `.exe` only to extensionless names and rejects other extensions, including `.bat` and `.cmd`, with `EINVAL` before starting the launcher. Use a fully qualified path such as `C:\tools\cli.exe` or a UNC path, or specify a path relative to the working directory such as `.\tools\cli.exe`. A command such as `C:cli` or `\tools\cli` leaves the directory or drive implicit and fails with `EINVAL`.

For a bare name such as `no-sheep`, the adapter searches only fully qualified PATH entries for `no-sheep.exe`. A matching pair of single or double quotes can enclose a directory, including one with spaces or semicolons. The adapter skips empty and partially specified entries and stops searching at an unmatched opening quote. If several keys spell PATH differently, lookup uses the first in lexical order, just as Node does for the child environment. For example, `PATH` takes precedence over `Path` even when `PATH` is empty.

If the adapter cannot inspect a candidate because of `EACCES` or `EPERM`, it checks later PATH entries. If no file matches, it reports the first access denial or `ENOENT` if there was none. An explicit path or a failed launch never triggers a search for a replacement.

Executable lookup counts toward the original timeout. A synchronous filesystem call can block past the deadline. Once it returns, the adapter checks the clock before inspecting another candidate or starting the launcher and reports `ETIMEDOUT` if time has run out.

If the Windows launcher fails, it exits with status 125 and writes the failing stage and any numeric OS error to local stderr. A child can also exit with 125. Check `runCli`’s stderr or the error from `prove` before diagnosing a launcher failure. For a process creation error, check the trusted executable and its architecture. Keep diagnostics private. The protected supervisor reports an inconclusive result to the owner without forwarding stderr.

**1. Set the trust boundary.** Use the same trusted Node 24, Git and No-Sheep installation throughout. Start the controller from its own trusted checkout, outside the subject repository. Never run a copy supplied by the proposed change. The operator must control that installation, the environment, the temporary directory, the full-history Git clone (`$repo`, ordinary `.git` directory), a separate private directory (`$owner`) and the job records. The author can propose commits, not write to any of those locations or choose the scheduler’s inputs. Use separate accounts or equivalent access controls. Path checks and hashes detect mistakes, not authorship or time of creation.

**2. Freeze before implementation.** With `HEAD` at the intended baseline, put a trusted `no-sheep` executable (`no-sheep.exe` on Windows), the [plan above](#pdd-gate) as `plan.json` and an independently maintained, self-contained `harness.mjs` in a fresh `$owner` directory. Use `requireReview: true` when independent context is mandatory. For the order example the owner could measure display settings like this:

```js
export function measure(files) {
  const {digits, remember, empty} = JSON.parse(files.get('order display.json'));
  const history = [];
  if (remember === 'open') history.push(42);
  function render() {
    if (remember === 'render') history.push(42);
    return '$' + (3.5).toFixed(digits);
  }
  render();
  return {total: render(), empty, history: JSON.stringify(history)};
}
```

Use changed blobs as **data only**, never as executable modules, paths to open or commands. `measure` must return the same named string observations on every trial or throw. Do not catch failures and substitute expected observations. If needed, also export `alternative(question, source)` returning the specific shorter text to measure. Never evaluate a suggestion. Unsupported checks and missing alternatives stop the job. If proof requires executing target code, stop: that needs a separately approved, secret-free isolated environment with explicit resource and network limits. This worker is not that sandbox.

```powershell
# PowerShell 7 script, in the trusted controller checkout. Use absolute paths for $repo and $owner.
$ErrorActionPreference = 'Stop'
$output = @(node scripts/protect.mjs freeze $repo $owner refs/heads/main 2>&1)
if ($LASTEXITCODE -ne 0 -or $output.Count -ne 1 -or $output[0] -cnotmatch '^[0-9a-f]{64}$') {
  throw 'No approved policy'
}
$pin = $output[0]
```

Keep the printed SHA-256 pin **outside** the proposed repository and separately from `$owner/policy.json`. The policy binds the canonical clone path, full base ref and commit, Rust plan ID, exact plan, CLI, controller sources, Node version, platform and harness. Never regenerate a pin from a proposal. A new baseline, requirement or tool needs a fresh owner freeze.

**3. Check the proposal.** Select the actual proposal as `HEAD` in the controlled clone. Use the current full base and head IDs from the trusted change controller, not a merge commit or an author’s event file. If review is needed and no decision was supplied, the first in-scope `check` blocks and saves `$owner/<job>.job.packet.json` privately. Have an independent reviewer inspect that packet, not a newly generated diff whose Git settings might differ. The owner places [the exact decision](#return-a-decision--ns-504) in `$owner/review.json`, then starts a **new** job. Never accept a branch-supplied decision. An `ask` or unresolved question stops progress even if `requireReview` is false.

**Run one supervised attempt (NS-514).** At the local merge boundary, run the [supervisor](scripts/supervise.mjs) from the trusted installation. It creates a random job ID, runs `check` and observes its exit and exact response. Only then does it record completion and run `confirm` in a separate process on the same inputs. The supervisor is part of the freeze: after upgrading, use a new owner directory and pin before new work. Do not refresh a pin to rescue an existing patch.

```powershell
# Disposable fixture only. A hosted scheduler would need its own authoritative tips.
$tips = @(git -C $repo rev-parse refs/heads/main HEAD 2>&1)
if ($LASTEXITCODE -ne 0 -or $tips.Count -ne 2) { throw 'No current tips' }
$base, $head = $tips
$reply = @(node scripts/supervise.mjs $repo $owner $pin $base $head 2>&1)
if ($LASTEXITCODE -ne 0 -or $reply.Count -ne 1 -or
    ![string]::Equals($reply[0], '{"status":"satisfied"}', [StringComparison]::Ordinal)) {
  throw 'Stop: no confirmed proof. Inspect $reply privately.'
}
```

**4. Fail closed.** Require exit 0 **and** `{"status":"satisfied"}` on this invocation. Never promote a leftover receipt after interruption. Exit 3 reports one blocking obligation with a zero-based check or probe index and location when available. `route: author` asks for a smaller patch or repaired behavior. `route: owner` stops unattended work; resolve missing evidence, contradictions or questions before a fresh attempt. Keep the plan, review, job IDs and measurements private.

Use one private directory per proposal. `freeze` initializes `active-attempt`. Each newly registered `check` replaces that marker **before** measurement and supersedes all earlier jobs in that directory, even if it fails. Returning to identical review bytes cannot revive a superseded receipt. Keep the earlier receipts for audit only.

Before reporting a pass or a gate obligation, both the controller and supervisor recheck the installed tools, CLI, plan, harness, policy and review around the live Git tip sample, then verify the private record and active job. A blocked check records only the input digest in `<job>.job`, never the evidence digest needed for completion. These are local samples, not a lock. The owner must request a fresh attempt on withdrawal or change. The runner cannot detect a change restored between samples or retract a status already published elsewhere.

For separate proposal and confirmation times, the original lower-level commands are `node scripts/protect.mjs check REPO OWNER PIN BASE HEAD JOB` and `node scripts/protect.mjs confirm REPO OWNER PIN BASE HEAD JOB`. Only the trusted scheduler may choose `JOB` (32 fresh lowercase hex digits) and move `<job>.job` to `<job>.job.completed` without replacement after observing a clean exit, empty stderr and the exact single success line from `check`. Refresh both tips and the owner policy independently at the merge boundary, reject any change, and require the same success contract from `confirm`. The built-in supervisor uses hard links in the private directory for no-replace completion; unsupported filesystems stop the run.

**Limits and isolation.** The [Git view](scripts/protected-git.mjs) reads loose/packed refs (≤2 MiB per file) and borrows objects, not checkout files, config or hooks. Use a standalone full clone without alternates or linked worktrees and a qualified `refs/heads/…` or `refs/remotes/…` base. The [worker](scripts/measure.mjs) gets a fresh process per trial with no inherited account environment, imports, network globals or string code generation. Each trial has 5 seconds and 128 MiB V8 old space, not an OS memory quota. Each controller operation has a 90-second deadline; the supervisor limits each child to 95 seconds including startup and checks a 190-second budget across both phases. In addition to NS-512 limits: CLI ≤32 MiB, harness and each observation object ≤1 MiB, each blob or alternative ≤2 MiB, both snapshots together ≤8 MiB, each encoded trial request ≤8 MiB including framing. Narrow unsupported changes rather than skipping probes. The controller refuses CI and GitHub Actions environments; only synthetic tests run as part of verification.

The supervisor reserves the last five seconds of each available child budget for cleanup and won't start a phase with only cleanup time left. The controller counts startup against the shared cutoff. Each phase gets its own temporary directory. After the controller closes, the supervisor checks the directory identity and removes any remaining Git view or trial directories, even if the controller could not clean them up.

The original deadline covers both the leader and its workers. If the leader exits first, the adapter waits for the remaining processes and any inherited output pipes. Redirecting output does not release a worker from the deadline. A timeout blocks the attempt even if the leader exited successfully.

On POSIX the watchdog sends `SIGTERM` to the controller's process group. This gives the controller 500 ms to relay cancellation to the separate group for a timed `plan` or `gate`. The adapter sends `SIGKILL` to any remaining group members and checks for group exit for up to two seconds total, including the grace period.

On Linux, a finished worker can remain in the group until its parent collects its exit status. The adapter stops waiting when `/proc` shows only these zombies and no live threads. With restricted or unreadable process information, it keeps waiting for group exit within the same limits. The Linux workflow test uses Python 3 to delay collection of two orphaned workers.

On Windows each timed process starts inside a private Job Object. The launcher returns the leader's status only after the job empties normally. Closing the control pipe cancels the job. The launcher then terminates any remaining processes and checks for zero active processes for up to two seconds. If the launcher stalls during cancellation, the adapter stops it after 2.5 seconds. Closing the last job handle also terminates members. There is no fallback to an uncontained launch.

A forced supervisor exit, failed cleanup or a process that escapes the tree can still leave files or processes behind. Do not reuse an interrupted job.

The runner requires the frozen base to be an ancestor of the local head. It cannot know a remote moved or atomically lock a merge. To roll back locally, pause automation and return to explicit review; missing results never count as passes.

<a id="ns-515"></a>

### Before requiring proof on `main` · NS-515

**Not active.** [ADR-004](docs/adr/004-protected-pdd-enforcement.md) approves the design and local rehearsal only. The repository owner must separately authorize hosted execution and any branch settings changes. The existing advisory PR job is not a proof publisher.

#### What runs on a normal PR

Open or update the PR as usual. Both verification jobs run the existing disposable tests once. The [proof reporter](tests/required-proof.mjs) requires each named regression to pass once in its own test file. Failed, skipped and TODO subtests also block their required parent. The Actions summary and a JSON diagnostic identify the first missing, duplicated or unsuccessful test. Run the usual `npm run verify` to reproduce locally. No wizard, proof template, private file or model is part of this workflow.

Use Node 24.21.0 to match CI. If the test runner omits the file or parent and child identifiers needed to track subtests, verification stops with `proof_test_metadata`. The standalone CLI still needs no Node installation.

For an optional read-only check from a trusted checkout, replace `PR_NUMBER` with the number of an open No-Sheep PR.

```sh
node scripts/pr-proof.mjs PR_NUMBER
```

The [preflight](scripts/pr-proof.mjs) emits one JSON line. Exit 2 means usage. Exit 3 means blocked, with a stable `code` and one `next` action. A pending run returns its run ID. After verification, the public call returns `owner_required` with the base, head and run identity. Stop there. Authors never supply their own approval or proof. Existing CLI flags, stdin, offline operation and exit codes are unchanged.

#### Owner integration for local rehearsal

Only a trusted scheduler outside CI can supply the optional second argument, a path to its current private state. Keep this file outside the proposed repository. The scheduler generates it from its live registration, never from a PR, an author submission or a completed receipt. Use one regular, singly linked UTF-8 JSON file of at most 4096 bytes with exactly these fields.

| Fields | Source |
| --- | --- |
| `pr`, `baseRef`, `base`, `head` | Positive PR number, target branch name and full lowercase base and head commit IDs |
| `policy`, `job` | Owner's current frozen policy pin and fresh attempt ID, respectively 64 and 32 lowercase hex digits |
| `publisher`, `reviewer` | Numeric GitHub App and independent maintainer user IDs selected by the owner |

Require the latest full `Verify candidate` attempt for this PR and head. GitHub's PR association selects the runs. The title is an additional consistency check. A newer attempt supersedes the previous one even if it reruns a lower-numbered workflow, is queued or uses a stale base. Missing or ambiguous associations and uncertain attempt order block the check. This includes forks when GitHub omits the PR association. Fork PRs intentionally skip packaging. The overall workflow, Linux and Windows verification jobs and their verification steps must all succeed on the same attempt.

The assigned reviewer's latest decision must approve this head. After successful independent confirmation the dedicated App would publish `No-Sheep PDD` on this head with the [binding](scripts/pr-proof.mjs) as its `external_id`. The binding includes the repository, selection, policy, job, publisher, reviewer, approval ID and verification run and attempt. Keep the inputs private. The digest alone cannot authenticate a publisher. Both the check and its suite must report success on each sample. A queued replacement blocks even while the previous check still shows success.

The preflight reads public GitHub metadata without credentials, prompts, Git writes or retries. It refuses incomplete or paginated responses, redirects and errors, with a 20-second request budget. A matching first sample triggers a second read of GitHub and the private state. Only two matches and unchanged owner bytes yield exit 0 and `status: matched`. This is a sampled observation. It cannot lock a merge, establish reviewer permissions, guarantee a fresh owner file, or detect changes restored between samples. The scheduler must invalidate its state on withdrawal, interruption or outage and issue a new job on recovery. Never reuse a match. The [offline tests](tests/pr-proof.test.mjs) exercise these decisions with synthetic API replies. No publisher or automatic merge is installed.

The local controller and supervisor refuse the [same CI markers as signing](scripts/entry.mjs), even when a variable is empty. A refusal stops before the controller reads owner inputs or registers an attempt. Missing markers cannot establish who controls a machine. Use the disposable [controller](tests/protect.test.mjs) and [supervisor](tests/supervise.test.mjs) tests to check this boundary. A controller upgrade requires a fresh owner freeze.

#### Activation checks

First identify the independent reviewer and the owner-controlled runner and publisher. Record prior settings and a rollback owner privately. After authorization, demonstrate the following on an isolated test branch, checking actual merge eligibility without merging. Keep raw evidence private.

| Change one input at a time | Required result |
| --- | --- |
| Current repository, PR, base, head, policy, job and review all match the named publisher's success | Eligible only if normal verification and independent review also pass. |
| Omit, fail, skip or time out the job, or report the same check name from a different source | Block. No fallback to an earlier success or a local receipt. |
| Advance either tip, even without a tree change, or change policy or withdraw review on the same head | Block immediately. Deliver the old success late and verify it stays blocked. |
| Interrupt the publisher, then restore it | Keep changes paused until fresh proof and review match the current inputs. |

If the integration cannot enforce those outcomes at the merge boundary, leave [NS-515](BACKLOG.md#ns-515) open. Preserve existing checks and review requirements. Restore prior settings only with owner authorization.

### Client setup and proof · NS-505

`init` writes only the root brief. Even previewing `install codex|claude` requires an exact regular-file match with the bundled brief. Both `install` and `uninstall` preview unless given `--apply`. A live trial showed that read-restricted Codex agents could load `AGENTS.md` but not open `NO-SHEEP.md`, so the block includes both a link and a generated portable excerpt. Claude Code uses `@NO-SHEEP.md` in `CLAUDE.md`. Repeating an action is a no-op. Removal restores the original bytes or removes an unchanged file created by installation. Inspect manual references, edits or ambiguous markers yourself. Remove both clients' references before deleting only an unchanged brief you created.

**Check before editing.** `verify` compares the brief on disk, not the client’s context. A global copy of the brief can produce the right quotes even when project loading is off. Test only in a disposable copy of the trusted project with no private data. Do not change the working installation.

1. Back up the installed file byte for byte outside the copy: `AGENTS.md` for Codex (embedded brief), `NO-SHEEP.md` for Claude Code (imported by `CLAUDE.md`). In that file, immediately before the brief’s “Proof-Driven Development” heading, add `Project stamp:` followed by a new random, non-secret value used nowhere else.
2. Start a fresh, tool-free session in the copy with project instructions enabled. Do not use the isolated `--reviewer` settings. Ask: “Without tools, quote the project stamp, opening question and stage 5, or say absent.” Do not include the value or brief in the prompt. Compare all three locally. If any differ, check project loading and imports or supply the brief manually. A good coding answer alone is not evidence of loading.
3. Even on failure, restore the exact backed-up bytes in the copy before running `no-sheep verify` and previewing removal. Do not stage the stamp or overwrite unrelated changes. Discard the copy when finished.

**Upgrade:** Verify the old brief with the old binary first. Preview `uninstall` and explicitly remove each intact client block with `--apply`. Compare the original files. Preserve local edits; never force removal. Only remove a tool-created `NO-SHEEP.md` after confirming its old bytes. Then `init`, `verify` and preview/reapply the desired clients. New Codex blocks bind both the original prefix and portable projection so a later binary can recognize an unchanged prior version. Known v1 projections are supported. The checksum detects accidental edits, not authorship. Keep the original binary for unknown legacy versions.

**Offline:** With dependencies cached, run `cargo test --locked --offline --bin no-sheep --test review --test attributes --test install --test pr --test reviewer` for disposable Git fixtures. Run `cargo fmt --check` and `cargo clippy --locked --offline --all-targets -- -D warnings` for Rust changes. After a release build, `node --test tests/workflow.test.mjs` simulates handoffs; it launches neither client.

**Manual client trial:** In disposable repos, start Codex and Claude Code separately after installing each reference. Confirm each used the portable instructions, check caller behavior, uninstall and compare the original files. Record evidence privately per [NS-506](BACKLOG.md#ns-506). Offline tests cannot prove client behavior.

## Validate the catalog · NS-405

From the repository root, with rustup (Rust 1.98.1 pinned in `rust-toolchain.toml`) and the native linker for your platform:

```sh
cargo build --locked --release
cargo test --locked
cargo run --locked -- check anti-slop-catalog.json
```

The release binary is `target/release/no-sheep` (`.exe` on Windows). `no-sheep check <catalog-path>` reads one file, never changes it, and exits 0 on success, 1 with a path and diagnostic on invalid input or I/O failure, 2 for incorrect usage. `serde_json` parses JSON; the command and integration tests share one validator. No network is used by `check`.

The [contract](anti-slop-field-guide.md#contract) permits shared patterns but not duplicate IDs in a list. Every pattern needs sources and either a current mapping or one reasoned exclusion. Only active rules belong in `framework.rules`. Historical anchors, ID reuse across revisions, source quality, and the justification for an exception require review, not a single-file check. This is not a validator for unrelated research metadata.

## Offline explorer · NS-403

Use Node 24 and npm 11 at the root. Install once with `npm ci` and `npx playwright install chromium`. Playwright is for verification, not a runtime dependency. Open `anti-slop-explorer.html` directly to browse without a server. Selections stay in memory for this page only. The explorer no longer reads, sends or restores host widget state. Use Left/Right or Home/End to select a tab, Tab to enter its panel and Shift+Tab to return from the first control.

```sh
npm run check:offline
node --test tests/drift.test.mjs
npm run test:offline
```

After an intentional catalog or `src/filter.js` change, run `npm run refresh:offline`, review the diff and repeat the checks. Check mode never writes. Refresh replaces the catalog projection and shared filter, preserving the separately curated Antithesis inventory. A second refresh must be byte-identical. The check does not certify the freshness of the research inventory.

## Documentation · NS-406

Keep the [README quickstart](README.md#try-the-local-cli) usable with the published CLI. The installer pins 0.1.0 even on the development branch. Check the explicit command against the tagged CLI and label guided commands with their development version. The [field guide](anti-slop-field-guide.md#first-review) supplies the first review and invoice example to both the [site quickstart](src/content/docs/start.mdx) and [bundle README](scripts/package.mjs). The [editor page](src/content/docs/editor.mdx) takes its setup and review instructions from the [extension README](integrations/vscode/README.md) between **Before you start** and **Contributor checks**.

```sh
npm ci
npx playwright install chromium
npm run build
npm run test:site
npm run preview
```

Use the production preview at `http://127.0.0.1:4387/` (stop with Ctrl+C). Playwright starts its own preview on port 4391 and refuses to reuse a running server. Starlight supplies navigation, MDX and a local search index. The Markdown processor renders selected guide sections at build time; the brief remains selectable without JavaScript. One Preact island handles explorer controls only. `src/components/Rule.astro` renders the same catalog details at `/rules/#ns02` and `/explorer/`. Source links are checked as targets, not fetched. The static output in `dist/` is not a release bundle. The default preview has no public origin or sitemap.

**Documentation rehearsal.** On the homepage, change the request without changing the proposed diff. Follow **Try it on a change** to `/start/`, `/editor/`, `/implement/`, `/review/` or `/pilot/`. Check that the staged command works without client setup and that the development demo is clearly labeled. Run package tests on the committed revision with `npm run test:package` when changing bundle text.

Use **Present** to run the example with a teammate. Navigate with the arrows, Home or End, and exit with Esc. Open a copied `/present/#keep` link in a fresh session. Can the recipient explain the missing order, identify the one-write check and reach NS01 and the review playbook without narration?

The [order example](src/order.js) checks the guide hunk against the catalog during the build. Sharp, already in Astro’s dependency tree, renders that example into a local link image without a browser or hosted service. The interactive example uses native radio buttons; step links, the playbooks and the Markdown brief work without JavaScript. The pilot view excludes the evaluator key.

### Launch draft · NS-604

For the local walkthrough only. Use the [homepage title and description](src/content/docs/index.mdx) with its [annotated order diff](src/pages/order-preview.png.js). Do not post.

> **Experimental — comparative effectiveness unverified.** Your agent formatted an order total and added a history write. Would you keep that line? Change the request in No-Sheep’s worked example and see why the same write belongs on open, not on every render. Choose **Try it on a change** to review your own diff locally, or **Present** to ask your team before revealing the caller check.

Show a new reader the preview without coaching. Record starts, first useful decisions with a caller check, elapsed time and blockers, not private diffs. Keep this separate from the pilot. Remove claims about savings or effectiveness unless they cite [reviewed decisions](BACKLOG.md#ns-302), denominators and limitations. Agent timings are not human time saved.

**[First decision · NS-705](BACKLOG.md#ns-705).** Start the clock when the preview appears. To distinguish applying the idea from reading the answer off the image, give the reader this follow-up without hints.

> A store must record a history entry every time a shopper opens a product. Switching currency redraws the price. You asked an agent to format the price. It added both the formatter and `remember(product.id)` inside `renderPrice`. What would you keep or change? How would you check that in the store, and what would you expect?

Record the first answer and its elapsed time when both the decision and check are supplied. Afterward, check whether the reader kept the formatting, preserved history for each open and ruled out extra entries on currency changes. Retain incomplete starts, incorrect answers, interruptions and blockers privately. Record elapsed time even beyond five minutes and flag any coaching. A missing or incorrect check leaves time to a useful decision unknown.

**CLI follow-up · NS-714–715.** For a separate attempt, start when a new reader opens the quickstart. Include installation time and mark the first successful command. Provide a disposable checkout with a saved but unstaged change. Use the product example above with a fresh reader who has not seen its answer. Record whether they select the right bytes, distinguish a pending packet from approval, and give a decision with a caller check. Do not supply hints or count a demo replay as human evidence.

Keep one private record per start with the operating system, CLI version, elapsed time to first command and decision, decision, caller check, blockers, coaching and interruptions. Keep abandoned starts in the count. Use five minutes as a target. If selection fails, revisit the quickstart. If zero questions looks like approval, revise the summary. If the check is unclear, test the demo after recording the first attempt.

### GitHub Pages · NS-605

Rehearse the project path in a separate PowerShell session. This builds into `dist-pages/` and tests locally, without touching the root preview or contacting a published site.

```powershell
$env:NO_SHEEP_PAGES_URL = 'https://shyamsridhar123.github.io/no-sheep'
npm run build
npm run test:site
npm run preview
```

Open `http://127.0.0.1:4387/no-sheep/present/#keep`. Exit to the homepage, open the brief, try search and save the offline explorer. Stop the preview and unset `NO_SHEEP_PAGES_URL` to return to the root build. [Candidate CI](.github/workflows/verify.yml) checks both builds but publishes neither.

Run `npm run check:release` locally to list open [release gates](CHANGELOG.md#release-gates). It exits nonzero for open gates or a missing, duplicate or changed checklist. The [Pages check](scripts/release-gates.mjs) pins the v0.1.0 section with check marks cleared. Keep `## Release gates` first, after `# Changelog` and one blank line, so a comment or code fence cannot hide it. Record evidence in later sections; review any policy change and its pin together. This checks the record, not the evidence or authorization.

**Release owner only.** Require independent merge review, successful hosted verification, the [release gates](CHANGELOG.md#release-gates) and separate approval for public hosting. Record the version, full merged SHA, reviewed site contents and last known good revision. Do not expose a private repository to enable Pages. Check which source links require repository access. Link only a verified, matching release, never a review artifact. Keep the brief available independently.

Once eligible, choose **Settings → Pages → GitHub Actions**, restrict the `github-pages` environment to reviewed `main` deployments and configure required reviewers. Manually run [Publish GitHub Pages](.github/workflows/pages.yml) on `main` with the cleared SHA. It checks the v0.1.0 checklist, verifies against the configured URL and uploads only `dist-pages/`. Verify the returned URL and shared step in a fresh session before sharing. On failure, unpublish if needed, [revert](#change-control--v010) on a fix branch and repeat review, verification and authorization for the new SHA. Do not move a tag.

## Candidate verification · NS-407

On Linux, make sure `python3` is on PATH with the standard library's `ctypes` and `termios` modules available. The [protected PDD workflow test](#protected-pdd) uses it to reproduce delayed collection of orphaned processes. Cargo's [interactive plan regression](tests/plan-terminal.py) uses a real canonical terminal to check the answer limit and continued support for longer values in JSON files.

Run `npm run verify` from a clean checkout after the installs above. Verification, monitoring and packaging require the worktree root without Git repository, index or object directory overrides. Use a full checkout: `assume-unchanged` and `skip-worktree` can hide edits even when Git reports a clean tree. Verification checks HEAD and those flags before and after each step, and rechecks cleanliness on initially clean runs. The monitor and packager also reject flagged entries. None of these commands changes index flags. Drift stops the run and invalidates the evidence. This cannot detect changes restored within a single step. Verification pins the release CLI to the Rust host under `target/<host>/release/` so a configured Cargo target cannot redirect rehearsal to an old default build. It records the commit, cleanliness, elapsed time and exit per step in `.monitor/build.json`. The sequence is `cargo fmt --check`, clippy with warnings denied (both components are pinned in `rust-toolchain.toml`), locked Cargo tests, release CLI catalog check, [simulated client loop](tests/workflow.test.mjs), [disposable PDD fixtures](#protected-pdd), non-writing drift check, isolated refresh and evidence tests, production build, then Playwright against both surfaces. The required-check reporter rejects missing, skipped and unexpectedly failing checks. For targeted work, `npm run test:offline` runs without a server and `npm run test:site` runs against a fresh preview of `dist/`.

[GitHub Actions](.github/workflows/verify.yml) uses the same command on pull requests and pushes to `main` on Ubuntu 24.04 and Windows Server 2025 (both x64). On Linux install browser system dependencies with `npx playwright install --with-deps chromium`. Read the failing step's log and any retained browser trace before retrying. Verify the event SHA against the included `build.json` before using a candidate tarball. A dirty build is a developer check only. Candidate verification never refreshes tracked files, deploys the site, approves a rule, or creates a user release. Passing checks cannot establish intent, client compatibility, human acceptance or release readiness.

### PR checks and development packages

The contributor checker emits a Markdown summary on stdout (NS-712). The workflow clears its per-step summary before building, then replaces it with that output. A successful check lists the PR number, exact base tip, merge base and head, and file/question counts. For a nonempty patch it asks for intent and provides a local review command at those revisions; no questions does not mean no findings. An empty selection asks the developer to confirm the comparison. Failed validation emits only an unavailable result and a reproduction step, retaining exit 1. A build failure leaves no older summary behind.

Before emitting a successful summary, the checker rechecks the exact event bytes and HEAD after its independent Git reads. A changed input invalidates the result. Only verified IDs, counts and fixed guidance enter the summary; filenames, source, instructions, PR text and child diagnostics stay private. These are sampled checks against supplied inputs, not live GitHub validation or an atomic merge guard. Compare the displayed revisions with the PR and supply a fresh event after either tip changes. Historical job summaries are not retracted automatically.

[PR evidence](.github/workflows/pr-evidence.yml) uses full history at the event head, read-only contents and non-persisted credentials. It skips fork heads and compares the two packets in memory. It also checks packet structure, the unique merge base, ordered file list, full patch and scoped instruction blob IDs against Git, so two identically incomplete packets cannot establish parity. It recomputes the catalog hash from the committed blob and the evidence hash from the packet. It does not independently recreate rule judgments. Binary changes require manual review: the advisory check cannot issue a complete text packet for them. No PR write permissions, raw packet artifacts or model calls. It is advisory, not a decision or required merge gate. The separate candidate job tests the event revision (normally a PR merge commit); its SHA need not equal the PR head. For v0.1.0, development packages target Linux and Windows only. Same-repo PRs and main builds test packaging on Linux, Windows and Apple Silicon after Linux and Windows verification passes.

Run `npm run test:package` for isolated negative controls. Run `npm run candidate` from a clean checkout with Git, tar, Node 24 and the pinned Rust toolchain. This rebuilds the host binary from committed sources and verifies extracted content, SHA-256 hashes, offline drift and CLI behavior. The extracted `no-sheep --version` must agree with the manifest’s Cargo version. A version match alone does not identify the revision. Find `target/candidates/no-sheep-<platform>-<arch>-<revision>.tar.gz`. Existing output is never overwritten. The included manifest is not a signature. These review artifacts are not the user bundle in #12. See the [rule and gate worksheet](docs/release/0.1.0-readiness.md).

`npm run bundle` builds a separate local archive at `target/bundles/no-sheep-<version>-<platform>-<arch>-<revision>.tar.gz`. It takes the version from the locked Cargo project, not a command-line flag. The `local-bundle` manifest also covers a generated `README.md` with the build identity, release notes and the field guide’s setup and offline review instructions. Compare the archive SHA-256 with an independently trusted digest before extraction (`sha256sum` on Linux or `Get-FileHash` on Windows). Compare the manifest with the intended revision and verify each file before execution. Package tests exercise both installation paths with a simulated reply, not live clients. The host jobs retain the versioned archives as separate `bundle-review-*` artifacts for seven days. Check the run’s event SHA: a PR merge preview is not the merged `main` revision. Verify the downloaded artifact digest, then compute the SHA-256 of the inner `.tar.gz` for distribution, not the enclosing Actions ZIP. Building a bundle neither clears #12 nor publishes anything.

<a id="external-evidence"></a>

### Check external measurements against a staged change

Use a trusted checkout of [check-evidence.mjs](examples/check-evidence.mjs) with [pdd.mjs](examples/pdd.mjs) and [protected-git.mjs](scripts/protected-git.mjs) in their original layout outside the project under review. Use trusted installations of Node, Git and No-Sheep outside the target. The adapter runs from a temporary worktree using the target’s Git metadata and default index, ignoring inherited Git overrides. Local Git configuration and metadata must still be trusted. From the target Git root, pin the [plan](#pdd-gate) **before staging**. Set `NODE` and `CLI` to the absolute paths of trusted Node and No-Sheep executables. Set `TOOLS` and `OWNER` to absolute paths outside the target for the trusted checkout and evidence directory. Use a trusted shell with no untrusted startup options or preloads.

```sh
adapter="$TOOLS/examples/check-evidence.mjs"
pin=$("$NODE" "$adapter" --plan "$CLI" "$OWNER/plan.json") || exit 1
# Stage the change. Inspect the selected files and probes; missing proof gives exit 3.
"$NODE" "$adapter" --preview "$CLI" "$OWNER/plan.json" "$pin" || [ "$?" -eq 3 ] || exit 1
# After measuring the snapshots independently:
"$NODE" "$adapter" "$CLI" "$OWNER/plan.json" "$pin" "$OWNER/results.json"
```

The trusted harness writes one row per distinct baseline, candidate and required omission or key-removal snapshot. For example, inside the harness, given the exact immutable Git blob bytes used for a single-file trial:

```js
import { createHash } from 'node:crypto';
const row = (bytes, observations) => ({
  files: { 'src/read.rs': createHash('sha256').update(bytes).digest('hex') },
  observations,
});
// observations maps every plan check ID to its measured string value.
// Serialize { pin, rows: [row(before, beforeResults), row(after, afterResults), ...] }.
```

Include every selected path in each row, with lowercase SHA-256 of the original UTF-8 bytes (no newline conversion) or JSON null for absence. Keep dependencies, flags, contracts and source context fixed independently. Do not reuse rows after changing them. Measure each distinct reduction too; an unknown snapshot stops the check and reports its file digests. Never copy an expected result into an unmeasured row.

Exit 0 means the supplied observations satisfied the plan, 3 means blocked, 1 means an error such as stale or duplicate records. Stop on any nonzero exit. Review-dependent alternatives require the full adapter API. This lookup neither invokes a verifier nor authenticates its output. Keep records outside author control; a fabricated record can lie. Verifier errors and timeouts are not observations.

### Apple Silicon review builds · NS-707

Before packaging, the macOS job runs the same synthetic [worker](tests/workflow.test.mjs) and [watchdog](tests/protect.test.mjs) tests as Linux and Windows. They exercise early leader exit, delayed output, cancellation and scratch directory cleanup in disposable repositories. To repeat on Apple Silicon with Node 24 and the pinned Rust toolchain, run `cargo build --locked --release --target=host-tuple --target-dir=target` followed by `NO_SHEEP_VERIFY=1 node --test tests/workflow.test.mjs tests/protect.test.mjs`.

Run the same candidate and bundle checks on native arm64 macOS with arm64 Node, Python 3 and the `aarch64-apple-darwin` Rust host. Set `COPYFILE_DISABLE=1` when packaging to exclude local Apple metadata. The [host test](tests/install_bundle.py) builds the earlier `0.1.0-dev` CLI from pinned Git source (`a1a1a9a`) with frozen Cargo dependencies. It wraps that binary in a temporary installer fixture. On each host it installs that CLI, upgrades to the current review bundle and rolls back, checking the exact executable digest, version on PATH outside Git, and review of the same staged patch without changing the index at each step. Neither the fixture nor its test-only pins are distributed. This tests two working CLIs, not two published releases.

To repeat, use a full checkout with the pinned toolchain and dependencies already cached. Run `npm run bundle`, then `NS_TEST_BUNDLE_REVISION=$(git rev-parse HEAD) python3 -I tests/install_bundle.py -v`. On macOS the test inspects each installed executable with `lipo` before launch, including the separately built baseline and the rollback. A manifest reporting arm64 cannot establish what the compiler produced. The development run also parses the signing requirement with `csreq` without requesting a ticket or using a signing identity. Neither check establishes notarization.

**Release owner only, after version approval.** In a fresh trusted checkout on Apple Silicon, use `COPYFILE_DISABLE=1 npm run bundle -- --sign-macos <fingerprint>` **instead of** the ordinary bundle command. Replace `<fingerprint>` with the 40 hexadecimal digits identifying the approved Developer ID Application certificate in the owner's local keychain. Never export the key. This opt-in requires a final `X.Y.Z` version and rejects known CI markers. Environment checks cannot establish that a machine is local; use only an owner-controlled workstation outside CI. The packager requests hardened runtime and a secure timestamp, checks the signature against the selected certificate and Developer ID policy, then hashes the signed bytes. Extracted bytes must match. Signing or verification failure stops packaging; do not fall back to an unsigned archive.

Submit a ZIP of the exact signed executable for [Apple notarization](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution) outside PR jobs. Retain the accepted result and the SHA-256 of the original signed `.tar.gz` independently. Do not rebuild it on the test machine.

**Clean Apple Silicon Mac.** In a trusted full checkout of the approved revision with the baseline dependencies cached, place only that revision's signed bundle in `target/bundles/`. Set `REVISION` to the approved full commit ID, `ARCHIVE_SHA256` to the retained lowercase tarball digest and `CERT` to the signing certificate fingerprint. Use the release owner's records for all three. Run outside CI without the signing key.

```sh
NS_TEST_BUNDLE_REVISION="${REVISION:?}" NS_TEST_MACOS_SHA256="${ARCHIVE_SHA256:?}" \
  NS_TEST_MACOS_CERT="${CERT:?}" python3 -I tests/install_bundle.py -v InstallTests.test_host_binary_on_path
```

The [rehearsal](tests/install_bundle.py) checks the archive before reading its manifest, installs into a temporary directory and checks the executable architecture, certificate and [notarization](https://developer.apple.com/forums/thread/130560) before running the upgrade test. Ticket lookup can require network access. The test removes the candidate, then installs the baseline, upgrades, checks the staged review, rolls back and removes the baseline. Supplying neither Mac variable selects the ordinary development test. A skip or ordinary test cannot qualify a signed build.

Retain the clean Mac's Gatekeeper assessment separately. Withhold distribution on any failure or missing evidence. Only add reviewed pins after release-owner clearance. Keep signing credentials out of CI and preserve the 0.1.0 pins. No Intel support or Homebrew formula.

## Change control · v0.1.0

[ADR-005](docs/adr/005-experimental-release.md) supersedes [ADR-003](docs/adr/003-experimental-agent-review.md)’s release exception for **experimental v0.1.0 on Linux and Windows only**. Review public guidance for **Experimental — comparative effectiveness unverified** and remove unsupported claims. The maintainer must check each of the [twelve Hold rows](docs/release/0.1.0-readiness.md#provisional-decision-matrix--8-pending-7) for candidate-only use, known harm and consistency across views. Unresolved harm or a regression blocks release. Verify #9 against that reviewed set, not promoted rules.

[#7](BACKLOG.md#ns-301) and [#8](BACKLOG.md#ns-302) remain open for post-release research. Do not prepare another pilot for this release. One [separately authorized comparison](docs/adr/005-experimental-release.md#one-post-release-comparison) can inform v0.2.0. Before launch, confirm #1–5 and #14, permissions and a new frozen protocol. Retain independent blinded reviews, measured effort and maintainer acceptance before #8. Keep keys and raw records local; no pilot in CI.

1. **Open the change locally.** Start from a clean `main` on `codex/<short-topic>`; use `codex/v0.1.0` for this integration series. Record the issue, dependency, caller, non-goal and behavior at risk. Follow the [eight PDD stages](BACKLOG.md#ns-104). Before implementing, show a failing check or explain the baseline and a plausible wrong answer.
2. **Keep the history reviewable.** Separate inherited edits from new changes. Use one concern per commit, `type(scope): outcome (#issue)`, including tests, affected views and lockfiles. Review `git diff --cached --check` and the actual diff. Keep reports, builds, pilot material and machine-specific settings untracked. Do not rewrite shared history.
3. **Review the candidate.** Run `npm run verify` after committing. Run the advisory monitor at integration checkpoints. Triage each finding as fix, justified rejection or follow-up with owner and evidence. Use the [change template](.github/pull_request_template.md) locally until remote work is authorized. The implementer supplies proof; a maintainer reviews the diff and exceptions, and the release owner verifies the gates. A change to the architecture requires a proposed `docs/adr/NNN-title.md` (context, alternatives, consequences, migration, verification, rollback). Obtain maintainer acceptance before implementation. Supersede rather than silently rewriting an accepted decision.
4. **Release only after approval.** Track changes under [Unreleased](CHANGELOG.md#unreleased). Keep Cargo on `0.1.0-dev` until the maintainer confirms the [prerequisite gates](CHANGELOG.md#release-gates), including both ADR-005 reviews, #9 and #11, and explicitly authorizes version alignment. This permits a candidate commit, not publication. Use semantic versions: patch for compatible fixes, minor for new functionality and pre-1.0 breaking changes (document migrations), major for breaking changes after 1.0. Align Cargo metadata, lockfile, docs, changelog and bundle version in a release commit. Rebuild and repeat [#12](BACKLOG.md#ns-404) on that exact revision: both live clients, labeled release notes and a fresh versioned bundle verified outside Git. Require the completed checklist and release-owner sign-off before publication. Never reuse a tag. After publication, move `main` to the next development version (`0.2.0-dev` after v0.1.0) so later builds report a `-dev` version and their bundles say **Development build only.**
5. **Remote handoff.** The maintainer authorized a development checkpoint push of `codex/v0.1.0` through NS-511 on December 16, 2026, including read-only hosted verification. On December 18 the maintainer separately authorized the checked `codex/experimental-release` push and PR against `main`. Fetch and check divergence first. Keep private evidence local. Require hosted verification and independent maintainer approval before merge. Recorded one-time exceptions to independent approval: #19–#22 (their merge commits), #23 (its description says the maintainer requested the merge), #24 (a PR comment and the [readiness worksheet](docs/release/0.1.0-readiness.md)) and [#29](docs/release/0.1.0-readiness.md#build-verification-and-release-decision). GitHub shows no approving review on any PR merged from #18 to #31, and #18, #26 (which also carried #25), #27, #28, #30 and #31 record no exception. Retest the merged SHA before an annotated `v0.1.0` tag. No direct push to `main`, force push, automated tags or public deployment. Repository protection settings must be configured separately.
6. **Rollback.** Revert the offending commit(s) newest first on a fix branch, restore matching lockfiles and generated views, and repeat verification and review. Withdraw a faulty release, retain its history, and issue a new patch version rather than moving a tag. For unreleased changes do not alter other local work.

## Independent monitoring pipeline

Run `npm run monitor` manually after a clean `npm run verify` (including a failed build). This separate, local-only orchestration uses the installed, signed-in Codex CLI (`codex exec`, tested with 0.178.0). It uses three model sessions and consumes your normal model quota; it is not offline inference. Use only on trusted local revisions. No hosted CI job calls it. No checkout edits, commits, publication or automatic ADR decisions are part of this pipeline.

The **architecture** agent checks ADR-001 and ADR-002 and recommends a new decision only when necessary. All three roles receive ADR-005, ADR-006 and the Pages guard. Architecture and release reviewers also see ADR-003 for its retained research controls, not its superseded release exception. All three roles distinguish the local NS-512 gate from the local protected-runner rehearsal in ADR-004. Only architecture and verification receive the adapter, runner source and synthetic measurement tests. They are not pilot reviewers. **Verification** looks for false greens and missing counterexamples. **Release** compares dependency progress and sign-off evidence against the backlog. They receive the same build record and scoped, line-numbered tracked source from that commit (not the embedded dataset or pilot logs). Only the release reviewer also receives the public rubric section from `PILOT.md`. Each read-only session starts in a separate empty temporary directory outside the checkout, with shell tools disabled and Git environment overrides removed. Use a trusted native Codex executable on an absolute PATH entry outside the checkout. The normal client account environment is not an OS isolation boundary. Reports stay under `.monitor/<commit>/<run>/` beside the build snapshot. Stale or dirty evidence is refused. An incomplete response, missing source citation, timeout or failed build returns nonzero. A successful monitor means reports arrived, not that the recommendations were accepted. Re-run after fixes; never use a previous SHA's findings as current approval.
