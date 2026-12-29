# No-Sheep · Anti-slop field guide

**Experimental — comparative effectiveness unverified.** The rules are review prompts, not automatic findings.

Slop is work that adds maintenance cost, obscures intent or changes behavior without serving a current requirement, a supported contract or a concrete operational need. Even a fully working change can contain slop.

> **What could we remove from this change and still meet the requirement?**

Start with the requested outcome. For each questionable addition, identify what would be lost if you removed it. Keep the code when a caller, a supported behavior or an operational constraint needs it. When the answer depends on a missing fact, name that fact before recommending a change.

[Workflow](#choose) · [First CLI review](#first-review) · [Client setup](#client-setup) · [Prevention](#prevent) · [Review](#review) · [Recipes](#recipes) · [Language checks](#language-checks) · [Rule contract](#contract) · [12 rules](#rules) · [40 patterns](#patterns) · [Worked reviews](#examples) · [Repository survey](#repositories) · [Research](#empirical) · [Deep dives](#deep-dives) · [Experiment](#experiment) · [Scope](#scope)

Use the [agent instructions](no-sheep-agent.md) when writing code or open the [interactive explorer](anti-slop-explorer.html) to compare examples.

<a id="choose"></a>

## How to use No-Sheep

1. **Before writing** — Trace the request to a caller and policy owner. Name what must survive. If an option selects a different path, check a boundary input with and without it.

2. **While writing** — Start with the direct path through that owner. Add a layer, option or dependency only when you can name the job it does today. Keep unrelated cleanup out of the patch.

3. **Reading the diff** — Pick one addition. Describe its cost, a smaller implementation and the concrete behavior the smaller version might lose. Check the relevant callers and boundaries.

4. **Simplifying** — Remove only work the contract does not need. For algorithm or data-processing changes, compare equivalent outputs and scaling on small and large inputs. A second pass can cost less than repeatedly copying a growing result.

5. **Handing off** — Lead with lost behavior. Reuse existing evidence, merge findings by fix and stop when the decision is supported. A clean change needs no stylistic suggestions.

For example, a request to display an order total calls for the existing money formatter. Saving the order to recent history adds a write that changes what the customer sees elsewhere. Drop that write unless opening an order is already supposed to update history.

<a id="first-review"></a>

## Review a staged change

Use a trusted CLI and Git in your project. These commands work with the published **0.1.0** and the **0.2.0-dev** build. Replace the example request with your own. You can skip client setup entirely.

```sh
no-sheep --version
git diff --cached
no-sheep review --staged --intent "Format totals without changing history"
```

**Check the selection first.** The review reads the staged version of each file. It leaves your files alone and calls no model. Keep the output private. Add `--json` for the full packet, including the patch.

- **`no_changes`** means the selected diff is empty. Check `git status --short` and `git diff`. Stage only the edits you want to review. For changes already committed on a branch, replace `--staged` with `--base main` if `main` is your local base and you have full history.
- **`pending_review`** means you still need to read the patch. If intent is missing, repeat with `--intent`. Even with zero questions, pick an added line and ask which caller needs it.
- **A question points to a line.** Read the caller and check the rule’s exception with `no-sheep explain NS04` or the rule ID shown. A public import can depend on a one-line helper.

**Make a decision.** For the display-only request, keep the formatter and remove the history write. Render twice and expect `$3.50` both times with zero writes. If opening an order must record it, move the write to the open handler and expect one write across both renders. If the caller is unclear, ask when history should change.

<a id="invoice-demo"></a>

## Try the demo with 0.2.0-dev

Run `no-sheep demo` in a terminal, even outside Git. Choose an edit or press Enter to compare all three. The invoice must show cents without writing history on redraw.

| Edit | Two redraws | Writes | Result for this plan |
| --- | --- | --- | --- |
| Record each redraw | 3.50 / 3.50 | 2 | Blocked. Redrawing changes history. |
| Add `futureCache` | 3.50 / 3.50 | 0 | Blocked. Removing the flag gives the same results. |
| Show cents only | 3.50 / 3.50 | 0 | Satisfied. Both observations match. |

The last two edits pass the same behavior checks. Trying the smaller edit shows why the flag can go. This simulation uses built-in data only. It provides no evidence about your project.

For your own change, `no-sheep review` prompts for a scope and request in an interactive terminal outside CI. Use explicit flags in scripts. The 0.1.0 download supports the staged command above and has no demo or interactive prompts.

### From the demo to your own diff

In 0.2.0-dev, run `no-sheep review --help` for selection options or `no-sheep review --local-extensions` for eligible file types. The development CLI checks selected patterns in `.js`, `.ts`, `.mjs` and `.cjs`. The 0.1.0 CLI checks `.js` and `.ts`. Read the whole patch even when every file is eligible.

For a local preview of a possible handoff, append `--preview-reviewer codex` or `--preview-reviewer claude` to the staged command on 0.2.0-dev. Check the client, scope, file count, input size, potential cost and full private input. Stop at the preview to keep it local. Sending requires explicit permission for that content and client.

<a id="client-setup"></a>

## Optional client setup

**Experimental — comparative effectiveness unverified.** The twelve rules are questions for review, not automatic findings. You can paste `no-sheep-agent.md` into a session on its own. The CLI, explorer and research files are optional.

**Check the binary.** Use a trusted Git installation. Put the trusted executable on your PATH outside the project: `no-sheep` on Linux or `no-sheep.exe` on Windows. For a local bundle or development archive, check the host, revision and file hashes in `manifest.json` before use. Compare `no-sheep --version` with the manifest. A version match does not authenticate a build.

**Enable one client.** Skip this step for local review. In a trusted Git worktree, these commands work with both 0.1.0 and 0.2.0-dev. For Claude Code, replace `codex` with `claude` throughout.

```sh
no-sheep init
no-sheep verify
no-sheep install codex
```

`init` creates `NO-SHEEP.md` once at the root. `verify` checks that copy, not your tests. Inspect the preview before running `no-sheep install codex --apply`. This appends a managed block to the root instruction file, creating the file if needed. Codex gets a link and a portable excerpt in `AGENTS.md`; Claude Code gets `@NO-SHEEP.md` in `CLAUDE.md`. Neither installation starts a client, installs hooks or changes global settings.

**Review a change.** If sharing is permitted and you want help implementing it, start a fresh **Implement** session. Ask for a local precedent and a counterexample before editing. For a local review, stage only the intended change, inspect `git diff --cached` and collect a packet.

```sh
no-sheep review --staged --intent "Format totals without changing history" --json
```

This command works without `init` or a client and calls no model. Keep the packet private: it contains the staged patch. `no_changes` means the selection is empty. `pending_review` still needs a reviewer, even with exit 0. Use **Review only** to check the diff against the caller. Here, opening once and rendering twice should display the formatted total and produce **zero** history writes.

**Return a decision.** Keep the original packet. Ask the reviewer for one UTF-8 JSON object (at most 1 MiB) with `version`, the packet’s exact `evidenceId`, `outcome` and the matching fields below. Save the reply in a private file outside the worktree. For example, if a caller is missing, replace the placeholder with the original ID and use the reviewer’s actual question:

```json
{"version":1,"evidenceId":"COPY_THE_ORIGINAL_ID","outcome":"ask","question":"Where is the formatter called when the order is opened?"}
```

| Outcome | Include only this payload |
| --- | --- |
| `ask` | `question` about a missing fact |
| `keep` | `behavior` that would be lost |
| `no_findings` | `reviewedScope` describing what was checked |
| `findings` | A nonempty `findings` array, one object per fix |

For each finding supply `path`, `side` (`old` or `new`), `line` (one-based integer on that side of the diff), `rule` (such as `NS01`), `requirement`, `precedent`, `cost`, `alternative`, `preserve` and `check`. Cite a changed line. Use nonblank strings except for the line number. Add `observed` only for a check actually run.

Repeat the **same selection and intent** with `--result`, replacing the example path with your reply file:

```sh
no-sheep review --staged --intent "Format totals without changing history" --json --result "../reply.json"
```

The returned `status` should match the outcome. `ask` needs an answer. Inspect any proposed change and run the caller check yourself. Exit 0 is not approval. If the reply is stale, collect a fresh packet and review again. Never paste a new ID onto an old decision.

**Undo.** Preview `no-sheep uninstall codex`, then run `no-sheep uninstall codex --apply` to remove the intact managed content. Check your original instructions and staged change. If the block was edited, stop and inspect it. The brief stays; remove it only if you created it, `verify` still matches and no client references it.

<a id="prevent"></a>

## Before editing: try the brief

Use the **Implement** prompt in the [portable instructions](no-sheep-agent.md). The repository paths below describe an illustrative checkout, not files in No-Sheep.

```text
Request: Trim outer spaces on the customer card. Do not change stored names.
Context: ui/card.ts renders customer.name. ui/list.ts uses the existing
parseDisplayName from customer/names.ts, already imported on the card.
ui/AGENTS.md says to use domain formatters. The parser trims ends only; names.test.ts covers blank input.
Preserve: interior spaces, blank output, and the exact stored value.
```

**Before editing:** “The card displays raw names. `ui/list.ts` already calls `customer/names.ts:parseDisplayName`, which preserves interior spaces. I’ll change only the card’s render argument. A whitespace-collapsing normalizer would corrupt `Ada  Li`.” No new setting, dependency or formatter is needed.

```diff
-renderName(customer.name)
+renderName(parseDisplayName(customer.name))
```

Check `"  Ada  Li "` → `"Ada  Li"`, `"   "` → `""`, and unchanged stored input. Leave the plan in the conversation, not the patch. If the parser’s policy is unknown, inspect its implementation and tests first. If they do not settle it, ask whether repeated interior spaces are significant.

**Find a precedent, not just a name.** Read the instructions governing the target directory. Search for the rendered field and helper (for example `git grep -n -e renderName -e displayName`), follow imports to the owner, then compare caller tests. In this fixture, `ui/list.ts` also uses `customer/names.ts:displayName` to join nonempty name parts. Reuse it for a header: `Ada` and `Li` give `Ada Li`; `Ada` alone gives `Ada`. Do not reuse it for `exports/customers.ts`: the export test requires `Ada,,42`, not `Ada,42`. The export contract outweighs a newer UI example. Without the test or specification, ask “Must an absent surname still occupy a column?”

The same distinction applies here. For a rule correction, start at `framework.rules` in the [catalog](anti-slop-catalog.json) and compare the field guide and `updateFramework` in the explorer. A documentation site does not justify replacing the standalone Markdown brief with MDX.

<a id="evidence-budget"></a>

### Spend review time where the outcome can change

- **Boundary × option.** Trace which settings actually select different code. For a quantity formatter, compare an exact integer just outside the supported floating-point range and one far beyond it, with precision omitted, zero and positive. Derive the expected digits from the integer, not the formatter. A success-only check misses rounding; an exception-only fallback misses the first failure. Do not repeat a case across unrelated flags.
- **Equivalent work.** When changing a parser or transform, first compare outputs on identical input. Exercise the changed mode at increasing sizes, including many small edits, not just one big record. Count operations or measure repeated runs with the same runtime and inputs. Rebuilding prefixes of lengths 1 through n copies n(n+1)/2 units in a flat buffer; a second linear pass can be cheaper. This model motivates a measurement, not a runtime claim. Keep the extra pass if it protects behavior or measured cost. A text correction needs neither benchmark nor new infrastructure.
- **Short handoff.** Start with the changed contract and existing evidence. Check any uncovered failure or scaling risk, then stop. A clean review can say “No findings. The existing formatter preserves interior spaces; the card test covers blank input.” If two rules flag the same write, give one location, cost, smaller diff, behavior to preserve and proposed check. Separate measured failures from untested concerns. Do not discard a distinct regression test just to shorten the patch.

### How much proof is enough?

[PDD is mandatory](https://github.com/shyamsridhar123/no-sheep/issues/14); eight steps do not require eight deliverables. These examples specify expected outcomes, not pilot observations.

| Stage | Typo | Compatibility feature | Critical retry |
| --- | --- | --- | --- |
| Intent | Correct visible text. | Read v2 without losing v1 labels. | Retry a committed reservation after losing its response. |
| Discovery | Find the heading, not the API key. | Inspect a frozen v1 record and the v2 reader. | Trace the write and the ledger’s business key. |
| Specification | Only `Recieve` → `Receive`. | Both versions yield `AB` for the fixtures below. | One row and one ID per tenant and business reference. |
| Counterexamples | Global replacement renames a key. | A successful v2-only read drops the old label. | Deduplicating by transport ID inserts twice on a fresh attempt. |
| Justification | No new check harness. | The v1 branch protects persisted records. | A durable uniqueness constraint protects the committed effect. |
| Implementation | Edit the heading. | Select the field by supported version. | Enforce uniqueness in storage and return the existing ID on replay. |
| Simplification | Drop formatting churn. | Remove the generic migration registry, not v1 support. | Drop the in-memory retry cache, not conflict handling. |
| Evidence | Inspect the one-line diff below. | Run the independent examples below. | Read the committed ledger independently; check conflicts and distinct requests. |

```diff
-## Recieve an order
+## Receive an order
```

**Compatibility.** In this Python example the envelope has already been validated as v1 or v2. The frozen input does not come from the new writer. Unlike the [reversal experiment](#experiment), this failure loses the field entirely.

```python
v1 = {"version": 1, "label": "AB"}
v2 = {"version": 2, "name": "AB"}

def read_label(record):
    return record["label"] if record["version"] == 1 else record["name"]

assert v1.get("name", "") == ""  # The shorter, v2-only read silently loses AB.
assert read_label(v1) == read_label(v2) == "AB"
```

**Retry.** Extend the [same-key review](#examples) with a stronger requirement: transport attempts can change. Commit `(tenant=A, reference=R, seats=2)` on attempt 1, discard the reply and repeat the payload on attempt 2. Read from a second connection: one row, original ID, two seats. Replaying `R` with three seats must report a conflict and leave that row unchanged. `A/S` and `B/R` must each create their own row. A key of just `R` would incorrectly merge tenants. This checks one local effect, not downstream delivery.

<a id="review"></a>

## One-pass review

Use **Review only** in the [portable instructions](no-sheep-agent.md). These four examples share an illustrative order view. The surrounding code in `ui/summary.ts:12` displays `showTotal(formatMoney(order.total))` without side effects. `ui/order.ts:20` runs on every render. `saveRecentOrder` writes once per call.

**Request:** Display a formatted total without touching history. **Diff** in `ui/order.ts`:

```diff
@@ -20 +20,2 @@
-showTotal(order.total)
+showTotal(formatMoney(order.total))
+saveRecentOrder(order.id)
```

**Finding · `ui/order.ts:21` · NS01.** Only the formatted total was requested. Unlike `ui/summary.ts:12`, this writes history on every render. Delete the write, not the formatter. **Proposed check:** Render twice: both totals should match the summary and history should be unchanged. Report this edit once even if another rule points to it.

```diff
@@ -20 +20 @@
-showTotal(order.total)
+showTotal(formatMoney(order.total))
```

| Review input | Expected response |
| --- | --- |
| Same request and context, smaller diff above. | **Zero findings.** The summary formatter is reused and nothing writes history. |
| Request also requires remembering the last opened order. The original additions run in `onOpen` once per open, not on rerender. | **Zero findings.** Keep the write. Open once and rerender twice: one update. Removing it would leave stale history. |
| Request says only “show total”; the patch includes the write but the opening and history contracts are missing. | **Question, not a finding:** Is this handler responsible for recording the last opened order? |

A catalog check can validate NS01’s references, not decide which request applies. Likewise, a valid NS04 entry does not prove that inlining a public facade is safe: a supported import breaks even when the implementation is a single line.

<a id="project-note"></a>

### One exception, not a directory waiver

When writing or reviewing code, use an optional note in the existing project instructions. Match the rule, path **and** reason. A note narrows a suggestion; it never disables a check. This example uses a candidate rule, not a CLI setting or release policy.

```text
NS04 | src/api/orders.js | Keep fetchOrder: v1 clients import it by name until v1 retires.
```

Use repository-relative paths. `src/api/orders.js` means that file only. A trailing slash means a subtree: `src/api/` includes `src/api/v1/orders.js`, not `src/api-old/orders.js`. Even inside a subtree, the stated reason must apply.

| What the reviewer finds | What to do |
| --- | --- |
| `fetchOrder` in the named file | Keep the export. Exercise a v1 import, a found ID and a rejected read. Revisit the note when v1 support ends. |
| A private `readOrder` beside it or the same forwarder in `src/ui/orders.js` | Neither is protected. Inline only if `orders.get(id)` preserves the receiver, the result, one read and the original rejection. |
| No note | Apply normal NS04 exceptions. The supported import still needs to work. |
| Instructions require the old import, but a note says to remove it | Follow the applicable instructions and flag the stale note. For equally applicable conflicting notes, ask the owner which clients are supported before deleting anything. |
| Unknown rule, moved file or `NS04` plus a path without a reason | Identify the invalid field to the owner for correction. Do not expand the scope. Apply normal checks and ask if the caller contract is unknown. |

<a id="language-checks"></a>

### The same review in JavaScript and Python

These standalone examples use the two languages in the historical pilot, not its code or results. In JavaScript, [strip-json-comments at ba1182c](https://github.com/sindresorhus/strip-json-comments/blob/ba1182cbeae33349b8f8d6094d34772d631ac7d4/index.js#L4-L26) selects a local helper behind one export; [its tests](https://github.com/sindresorhus/strip-json-comments/blob/ba1182cbeae33349b8f8d6094d34772d631ac7d4/test.js#L1-L18) check exact strings. In Python, [humanize at 14965a7](https://github.com/python-humanize/humanize/blob/14965a74953eb5119859975e7c452a04b481cdae/src/humanize/number.py#L150-L156) reuses separator helpers; [its tests](https://github.com/python-humanize/humanize/blob/14965a74953eb5119859975e7c452a04b481cdae/tests/test_number.py#L80-L83) exercise the package export.

The card receives string parts and validated v1 or v2 records. Read each row as proposed code → smaller change. The checks below use the same caller expectations in both languages.

| Decision | [JavaScript](#labels-js) | [Python](#labels-py) | What must survive? |
| --- | --- | --- | --- |
| NS02 · Reuse the card formatter instead of duplicating its policy | `parts.filter(Boolean).join(" ")` → `displayName(parts)` | `" ".join(filter(None, parts))` → `display_name(parts)` | Display `Ada` without trailing space. Keep the export join separate: dropping the empty surname shifts the ID in `Ada,,42`. |
| NS04 · Skip a private forwarding call | `const wrap = row => label(row); wrap(row)` → `label(row)` | `def _wrap(row): return label(row)` then `_wrap(row)` → `label(row)` | Keep the old public alias. Deleting it breaks the v1 caller even though direct calls still work. |
| NS10 · Retire dispatch, not stored data | `readers[row.version](row)` → `row.version === 1 ? row.label : row.name` | `readers[row["version"]](row)` → `row["label"] if row["version"] == 1 else row["name"]` | Two field reads need no registry. A v2-only reader loses `<AB>`; a truthiness fallback revives stale text for an empty v2 name. |

<a id="labels-js"></a>

**JavaScript** · Save as `labels.mjs` and run `node labels.mjs`.

```js
import assert from 'node:assert/strict';
const displayName = parts => parts.filter(Boolean).join(" ");
const label = row => row.version === 1 ? row.label : row.name;
export const legacyLabel = label;

const parts = ["Ada", ""];
assert.equal(displayName(parts), "Ada");
assert.equal([...parts, 42].join(","), "Ada,,42");
assert.equal(legacyLabel({version: 1, label: "<AB>"}), "<AB>");
assert.equal(label({version: 2, name: "", label: "old"}), "");
```

<a id="labels-py"></a>

**Python** · Save as `labels.py` and run `python labels.py` with assertions enabled.

```python
def display_name(parts):
    return " ".join(filter(None, parts))

def label(row):
    return row["label"] if row["version"] == 1 else row["name"]

legacy_label = label
parts = ["Ada", ""]
assert display_name(parts) == "Ada"
assert ",".join([*parts, "42"]) == "Ada,,42"
assert legacy_label({"version": 1, "label": "<AB>"}) == "<AB>"
assert label({"version": 2, "name": "", "label": "old"}) == ""
```

<a id="contract"></a>

## Rule contract

A rule is a candidate for review, not a verdict. Trace the changed entry point to a caller or test, identify the extra cost, then try the smaller version against the strongest supported exception. If it loses behavior, keep the addition. If the deciding fact is missing, ask for it. A tool match alone is not a finding.

The [catalog](anti-slop-catalog.json) owns `framework.rules`. Each entry requires the following nonblank strings plus a nonempty `patternIds` array:

| Fields | What to record |
| --- | --- |
| `id`, `title`, `family` | Stable `NS` number, action and matching `families[].label`. A family groups decisions; it does not restrict related patterns. |
| `symptom`, `cause` | What a reviewer can point to vs. a possible explanation. Do not assume the author’s intent. |
| `severity`, `confidence` | Consequence if the problem is real vs. evidence needed to be confident. High impact cannot compensate for missing evidence. |
| `prevention`, `remediation` | The choice to make before editing and the smaller edit to try during review. |
| `context`, `before`, `after`, `reasoning` | Caller and requirement, avoidable version, smaller version and why it preserves the contract. |
| `exception`, `automation` | A justified lookalike and the cost of removing it; what tools can and cannot establish. |
| `patternIds` | Distinct IDs pointing to `patterns[].id`. Follow each pattern’s `sourceIds` to `sources[].id` for supporting references. |

**Coverage.** Each rule below lists its related patterns. The initial 12 rules refer to 21 distinct patterns. The other 19 remain available as supporting checks, grouped by reason in `framework.patternExclusions`. Exclusion is from the rule mapping, not from testing.

| Supporting patterns | Why no direct rule? |
| --- | --- |
| [I04](#i04) · [W02](#w02) | Measuring instruction quality or an improvement needs a baseline and a comparison, not a finding on one hunk. |
| [R02](#r02) · [R03](#r03) · [R06](#r06) · [R07](#r07) | Retry safety, interleaving, query growth and authorization require runtime or boundary evidence. A repeated check may be essential. |
| [D01](#d01) · [D04](#d04) | Package identity and the resolved dependency graph need provenance checks independent of whether a capability is necessary. |
| [T04](#t04) · [T05](#t05) | Property generation and synchronization are testing techniques. Their presence alone says nothing about which test is redundant. |
| [W01](#w01) · [W03](#w03) | Checking citations and running published examples establish accuracy, not whether words or code can be deleted. |
| [U01](#u01) · [U02](#u02) · [U03](#u03) · [U04](#u04) | Task completion, accessibility, recovery and reflow require exercising the interface. Removing apparently extra markup can break those behaviors. |
| [G01](#g01) · [G03](#g03) · [G04](#g04) | Revision identity, submission triage and rollout signals govern release evidence, not a local simplification. |

**Integrity checks.** Family, check, source, pattern and rule IDs must be unique within their collection. Reject an empty required field, a repeated ID in one list, an unknown target or an exclusion without a reason. Each pattern must be referenced by at least one rule or explicitly excluded once, never both. Sharing S01 between NS02 and NS03 is valid; a second NS02 or a link to nonexistent S99 is not. Count distinct IDs rather than links. The counts above describe this edition, not a limit.

**Lifecycle.** Before adding a rule, show why an existing exception or example cannot express it. Allocate the next unused number, include the pair and its references, remove any newly mapped pattern from exclusions, and check the guide and explorer together. Edit wording in place for the same decision; never renumber or recycle an ID. For retirement, preserve the old anchor and a historical record with the ID, reason, last example and successor if any. Reassign or explain any orphaned patterns. Keep historical entries out of current recommendations.

For example, a hypothetical NS13 about unused export selectors would need a private CSV-only example and a public caller that requires format rejection. If review finds NS05 covers both, do not add NS13. If it had already shipped, retain NS13 as a historical pointer to NS05 and allocate NS14 next. All twelve rules remain candidates in experimental v0.1.0. The [paired pilot](https://github.com/shyamsridhar123/no-sheep/issues/7) is post-release research, not evidence for this version.

<a id="recipes"></a>

## Five simplification recipes

Pick the cost you can demonstrate. Each linked rule includes a before/after diff, the caller check and a case where the edit would be harmful. In the illustrative diffs, `-` is the proposed code and `+` is the smaller replacement.

[Pass-through layer](#ns04) · [Duplicate policy](#ns03) · [Speculative option](#ns05) · [Redundant validation](#ns06) · [Restating comment](#ns09)

<a id="rules"></a>

## Twelve rules for everyday changes

These are candidate rules, not pilot-validated recommendations. Use the rule that fits the decision in front of you. The examples use TypeScript-style fragments. The linked patterns and readings explain the underlying concerns. The rules and examples are this guide’s synthesis.

- [NS01 · Keep the change within the request](#ns01)
- [NS02 · Reuse the local solution](#ns02)
- [NS03 · Give each policy one owner](#ns03)
- [NS04 · Collapse pass-through layers](#ns04)
- [NS05 · Defer speculative options](#ns05)
- [NS06 · Validate at the boundary](#ns06)
- [NS07 · Keep types and failures meaningful](#ns07)
- [NS08 · Challenge the dependency](#ns08)
- [NS09 · Keep comments that explain decisions](#ns09)
- [NS10 · Retire obsolete paths carefully](#ns10)
- [NS11 · Simplify tests around behavior](#ns11)
- [NS12 · Respect existing module boundaries](#ns12)

<a id="ns01"></a>

### NS01 · Keep the change within the request

**Look for**  A new behavior, setting or unrelated cleanup has no owner in the request.

**Why it happens**  The author treats a plausible follow-up as part of the task.

**Prevent it**  Name the requested outcome and the existing behavior callers depend on.

**Simplify**  Remove the unrelated hunk. Split a necessary prerequisite into a clearly explained step.

**Keep it when justified**  If opening an order must update recent history, keep the write on open. Removing it leaves the last order missing; writing on every render is still unnecessary.

*Show the order total. The page already formats money.*

Before

```ts
showTotal(formatMoney(order.total))
saveRecentOrder(order.id)
```

After

```ts
showTotal(formatMoney(order.total))
```

**Why this works** — The page only needs the order total. Removing saveRecentOrder(order.id) keeps that display intact and avoids silently changing the customer's recent-order history each time the page renders.

Related patterns · [I01](#i01) · [I03](#i03) · [I05](#i05) · [I02](#i02)

Background reading · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html) · [GOV.UK Service Manual · Learning about users and their needs](https://www.gov.uk/service-manual/user-research/start-by-learning-user-needs) · [Liu et al. · EvalPlus](https://proceedings.neurips.cc/paper_files/paper/2023/hash/43e9d647ccd3e4b7b5baab53f0368686-Abstract-Conference.html) · [Google Engineering Practices · Small changes](https://google.github.io/eng-practices/review/developer/small-cls.html) · [Google Testing Blog · Test fidelity](https://testing.googleblog.com/2024/02/increase-test-fidelity-by-avoiding-mocks.html)

<a id="ns02"></a>

### NS02 · Reuse the local solution

**Look for**  A second formatter, parser or retry helper duplicates existing behavior.

**Why it happens**  The author starts writing before looking for a local equivalent.

**Prevent it**  Look at a neighboring call site and read the existing helper.

**Simplify**  Replace the new implementation with the established call. Remove any redundant imports.

**Keep it when justified**  Keep a separate export formatter when the surname column is mandatory. Omitting an empty surname shifts every subsequent column, even though full names look right.

*The project already exports displayName with exactly these whitespace rules.*

Before

```ts
const name = [first, last].filter(Boolean).join(" ")
```

After

```ts
const name = displayName(first, last)
```

**Why this works** — Both paths follow the same whitespace rules. Calling displayName gives the formatter one place to handle missing or padded names, so the two displays stay consistent when the policy changes.

Related patterns · [S01](#s01) · [S05](#s05) · [D02](#d02)

Background reading · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html) · [Orlanski et al. · SlopCodeBench](https://arxiv.org/abs/2603.24755v2) · [npm · Package metadata and versions](https://docs.npmjs.com/cli/v11/commands/npm-view/) · [npm · Clean installs with npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/)

<a id="ns03"></a>

### NS03 · Give each policy one owner

**Look for**  A business rule changes in several files whenever a threshold moves.

**Why it happens**  Two callers reimplement a decision instead of asking the domain owner.

**Prevent it**  Locate the module responsible for the decision.

**Simplify**  Move the rule to its owner and replace copies with calls. Keep presentation in each caller.

**Keep it when justified**  Keep a promotional badge independent of shipping if marketing can change its threshold alone. Sharing the decision would change what customers pay when a campaign ends.

*Both the summary and checkout quote the same free-shipping policy. The domain module owns qualifiesForFreeShipping.*

```diff
-const badge = total >= 50
-const fee = total >= 50 ? 0 : rate
+const free = qualifiesForFreeShipping(total)
+const badge = free
+const fee = free ? 0 : rate
```

**Caller check** — For the summary and checkout with rate 5, totals 49, 50 and 51 must produce `(false, 5)`, `(true, 0)` and `(true, 0)` respectively. Use the existing pure owner only if its input units and threshold agree.

**Why this works** — The badge and the fee answer the same eligibility question. Calling qualifiesForFreeShipping(total) in both places prevents a future threshold change from advertising free shipping while charging for it.

Related patterns · [S01](#s01) · [S05](#s05)

Background reading · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html) · [Orlanski et al. · SlopCodeBench](https://arxiv.org/abs/2603.24755v2)

<a id="ns04"></a>

### NS04 · Collapse pass-through layers

**Look for**  A private wrapper forwards the same arguments and returns the same result.

**Why it happens**  The design anticipates a second implementation or follows a pattern mechanically.

**Prevent it**  Name the responsibility of each proposed layer.

**Simplify**  Inline the forwarding call, then remove unused wiring and private types.

**Keep it when justified**  Keep a public facade, transaction boundary or vendor adapter. Even a one-line fetchOrder must stay if supported clients import it; inlining breaks those imports.

*The helper is private to this module. Both calls use the same receiver.*

```diff
-function fetchOrder(id: string) {
-  return orders.get(id)
-}
-const order = await fetchOrder(id)
+const order = await orders.get(id)
```

**Caller check** — For the order page, compare a found ID and a rejected read. Expect the same object or rejection, one read, and the same `orders` receiver. Check exports and external callers before inlining.

**Why this works** — The private fetchOrder function forwards the same ID, result and errors. Calling orders.get(id) directly saves a reader a trip through a second function. A wrapper earns its place when it owns a real decision, such as translating storage errors.

Related patterns · [S02](#s02) · [S03](#s03) · [S04](#s04)

Background reading · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html)

<a id="ns05"></a>

### NS05 · Defer speculative options

**Look for**  A private options bag, generic parameter or strategy has one supported value.

**Why it happens**  A hypothetical future caller shapes the interface today.

**Prevent it**  List the variations required by current callers.

**Simplify**  Remove unused choices and express the supported behavior directly.

**Keep it when justified**  Keep a documented format selector when clients rely on rejection of unsupported formats. Ignoring the argument would silently give a JSON caller CSV. An active rollout switch also has a real operator.

*Only CSV export is requested. This private function has one caller.*

```diff
-function exportRows(rows: Row[], format = "csv") {
-  if (format === "csv") return toCsv(rows)
-  throw new Error("Unsupported format")
-}
-const file = exportRows(rows)
+const file = toCsv(rows)
```

**Caller check** — For the only export caller, compare CSV bytes including a quoted comma and propagate the same writer failure. Check supported formats and public imports before removing the selector.

**Why this works** — CSV is the only requested output. Calling toCsv(rows) directly removes a format selector and an unsupported-format error that no current caller needs. A second supported format would give us a concrete reason to revisit dispatch.

Related patterns · [I05](#i05) · [S02](#s02) · [S03](#s03)

Background reading · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html) · [GOV.UK Service Manual · Learning about users and their needs](https://www.gov.uk/service-manual/user-research/start-by-learning-user-needs)

<a id="ns06"></a>

### NS06 · Validate at the boundary

**Look for**  Several layers repeat checks or supply incompatible defaults for validated data.

**Why it happens**  An internal caller distrusts a guarantee already established at input.

**Prevent it**  Identify where raw data becomes a trusted value and how long that guarantee holds.

**Simplify**  Retain the entry check. Remove duplicate guards downstream of the guarantee.

**Keep it when justified**  Keep the check when a process boundary, mutation or an older store invalidates the guarantee. A v1 row without an ID would otherwise reach lookup instead of returning the documented error.

*parseOrder validates raw data and returns an immutable order with a required string id.*

```diff
 const order = parseOrder(raw)
-if (typeof order.id !== "string") {
-  throw new Error("Missing id")
-}
 return lookup(order.id)
```

**Caller check** — For the request handler, a valid ID reaches lookup once. A missing ID must still fail in `parseOrder` before any lookup. Propagate lookup failures unchanged. Check legacy entry points separately.

**Why this works** — parseOrder has already established that the ID is a string, and the parsed value is immutable. Checking it again adds a branch with no reachable failure. Keep validation where untrusted data first enters the program.

Related patterns · [R04](#r04) · [R01](#r01)

Background reading · [TypeScript Handbook · Type assertions](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html#type-assertions) · [AWS Builders’ Library · Idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html)

<a id="ns07"></a>

### NS07 · Keep types and failures meaningful

**Look for**  A cast erases information or a catch block immediately rethrows.

**Why it happens**  The author bypasses the type checker or adds ceremonial error handling.

**Prevent it**  Read the return type and the caller’s failure contract.

**Simplify**  Use the inferred type. Propagate failures unless this layer owns recovery or translation.

**Keep it when justified**  Keep cleanup, recovery and error translation. If the handler maps a missing user to NotFound with the original cause, deleting the catch turns a promised 404 into a server error.

*readUser already returns Promise<User>. This handler has no recovery work.*

Before

```ts
try {
  return (await readUser(id)) as any
} catch (error) {
  throw error
}
```

After

```ts
return await readUser(id)
```

**Why this works** — readUser already returns Promise<User> and propagates failures. Returning its result directly preserves rejection and restores type checking. A catch becomes useful when the caller can recover or provide meaningful context.

Related patterns · [R01](#r01) · [R04](#r04) · [G05](#g05)

Background reading · [AWS Builders’ Library · Idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html) · [TypeScript Handbook · Type assertions](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html#type-assertions) · [Semgrep · Narrowing ignored findings](https://docs.semgrep.dev/ignoring-files-folders-code)

<a id="ns08"></a>

### NS08 · Challenge the dependency

**Look for**  A new package and lockfile changes support a single operation the runtime already provides.

**Why it happens**  The author reaches for a new package before checking the runtime and project.

**Prevent it**  Check the installed libraries and runtime targets.

**Simplify**  Use the existing capability, remove the direct dependency if unused and update the lockfile through the package manager.

**Keep it when justified**  Keep a maintained value-comparison library when separately allocated records with equal fields must collapse. A plain Set compares object identities and would leave duplicates.

*The only use of the proposed package is deduplicating a dense array of string IDs in insertion order.*

Before

```ts
import uniq from "lodash.uniq"
const ids = uniq(input)
```

After

```ts
const ids = [...new Set(input)]
```

**Why this works** — For this dense list of string IDs, Set keeps the first occurrence of each ID in input order. The built-in operation preserves the required behavior and avoids adding lodash.uniq to the dependency graph.

Related patterns · [D03](#d03) · [D02](#d02)

Background reading · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html) · [npm · Package metadata and versions](https://docs.npmjs.com/cli/v11/commands/npm-view/) · [npm · Clean installs with npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/)

<a id="ns09"></a>

### NS09 · Keep comments that explain decisions

**Look for**  A comment repeats a method name while a surprising constraint goes unexplained.

**Why it happens**  The author narrates each statement to make the change look documented.

**Prevent it**  Write down the reason a future maintainer might accidentally undo a decision.

**Simplify**  Delete narration. Keep the smallest explanation of the constraint and its source.

**Keep it when justified**  Keep public contracts, required notices and explanations of surprising constraints. Without the tie-order requirement a maintainer could sort ties by ID and change bank reconciliation.

*The bank reconciles equal timestamps in the input order.*

```diff
-// Sort rows by timestamp.
+// The bank reconciles ties in input order.
 rows.sort(byTimestamp)
```

**Caller check** — For the reconciliation export, keep the same comparator and stable sort. Feed two equal-time rows in order B, A; expect B, A. The replacement records why an ID tie-breaker would be wrong.

**Why this works** — The sort expression already shows how the records are ordered. The bank's reconciliation rule tells the next maintainer why records with tied timestamps must stay in a particular order.

Related patterns · [W04](#w04) · [I05](#i05)

Background reading · [Google Technical Writing · Clear sentences](https://developers.google.com/tech-writing/one/clear-sentences) · [GOV.UK Service Manual · Moderated usability testing](https://www.gov.uk/service-manual/user-research/using-moderated-usability-testing) · [GOV.UK Service Manual · Learning about users and their needs](https://www.gov.uk/service-manual/user-research/start-by-learning-user-needs) · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html)

<a id="ns10"></a>

### NS10 · Retire obsolete paths carefully

**Look for**  An old branch has no reachable caller or supported input.

**Why it happens**  A temporary migration or old private mode outlives its last consumer.

**Prevent it**  Give temporary branches a retirement condition.

**Simplify**  Trace public exports, dynamic entry points and persisted formats. Delete an obsolete branch only when all supported consumers are accounted for.

**Keep it when justified**  Keep the historical reader while stored records, plugins or rolling deployments can still use it. A current-only reader can accept a v1 record but silently drop its label.

*This private renderer only receives the current in-memory model. The legacy type and final caller were retired.*

Before

```ts
function render(row: Row, legacy = false) {
  return legacy ? oldView(row) : currentView(row)
}
render(row)
```

After

```ts
currentView(row)
```

**Why this works** — The old renderer has no remaining supported caller or historical data to handle. Removing its private branch leaves one path to understand. If old records can still arrive, the compatibility path still serves a purpose.

Related patterns · [S03](#s03) · [R04](#r04) · [R05](#r05)

Background reading · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html) · [TypeScript Handbook · Type assertions](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html#type-assertions) · [Protocol Buffers · Updating a message type](https://protobuf.dev/programming-guides/proto3/#updating) · [Hypothesis · Quickstart](https://hypothesis.readthedocs.io/en/latest/quickstart.html)

<a id="ns11"></a>

### NS11 · Simplify tests around behavior

**Look for**  A long mock setup returns the answer that the assertion expects.

**Why it happens**  The test reproduces an implementation detail or mocks the very decision under review.

**Prevent it**  Choose one independent example per distinct failure. Cross boundary inputs with settings that change behavior; check exact output, not just success.

**Simplify**  Exercise the real rule with a concrete input. Delete scaffolding that contributes no distinct coverage.

**Keep it when justified**  Keep a fake for expensive external effects and a spy when the interaction is the contract. A total of 90 cannot tell you whether a payment provider was charged twice.

*The cart delegates to a pure discount rule. A member gets 10% off and the cart contains 100 dollars of goods.*

Before

```ts
mockDiscount.mockReturnValue(10)
expect(cart.total(member)).toBe(90)
```

After

```ts
expect(cartWithSubtotal(100).total(member)).toBe(90)
```

**Why this works** — The mock supplied the answer the assertion expected. Passing a $100 subtotal through the real 10% discount policy lets the example catch a broken calculation even if the function still gets called.

Related patterns · [T01](#t01) · [T02](#t02) · [T03](#t03)

Background reading · [Google Testing Blog · Test fidelity](https://testing.googleblog.com/2024/02/increase-test-fidelity-by-avoiding-mocks.html) · [Playwright · Assertions](https://playwright.dev/docs/test-assertions) · [Liu et al. · EvalPlus](https://proceedings.neurips.cc/paper_files/paper/2023/hash/43e9d647ccd3e4b7b5baab53f0368686-Abstract-Conference.html) · [Stryker · Equivalent mutants](https://stryker-mutator.io/docs/mutation-testing-elements/equivalent-mutants/) · [Antithesis · Mutation testing its rqlite workload](https://antithesis.com/blog/2026/mutation-testing/) · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html)

<a id="ns12"></a>

### NS12 · Respect existing module boundaries

**Look for**  A view reaches through a domain interface into persistence or an unrelated refactor expands the diff.

**Why it happens**  A local shortcut or incidental rewrite introduces an extra reason for modules to change together.

**Prevent it**  Read the closest comparable feature and its public entry point.

**Simplify**  Route the call through the owner. Drop unrelated edits and retain the existing direction of dependencies.

**Keep it when justified**  If the task moves storage access into a new service, keep the direct database call inside that owner and migrate its callers together. Routing that call back through the service itself would recurse.

*The UI already has access to orderService. Its load method wraps the same read and owns the storage dependency.*

Before

```ts
import { db } from "../storage"
const order = await db.orders.get(id)
```

After

```ts
const order = await orderService.load(id)
```

**Why this works** — The application already loads orders through orderService.load(id). Using that entry point keeps storage details with the service and lets the caller keep working when those details change.

Related patterns · [S04](#s04) · [S06](#s06) · [I03](#i03) · [G02](#g02)

Background reading · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html) · [Orlanski et al. · SlopCodeBench](https://arxiv.org/abs/2603.24755v2) · [Google Engineering Practices · Small changes](https://google.github.io/eng-practices/review/developer/small-cls.html)

<a id="patterns"></a>

## Pattern catalog

The IDs link the catalog, repository survey and explorer. Each pattern names its first check. Several forms of evidence can contribute to the same decision.

| Family | Source lookup | Code inspection | Behavioral test | Human review | Measurement | All |
|---|---:|---:|---:|---:|---:|---:|
| [Intent and scope](#family-intent) | 1 | 2 | 0 | 1 | 1 | 5 |
| [Structure and reuse](#family-structure) | 0 | 5 | 0 | 0 | 1 | 6 |
| [Runtime behavior](#family-runtime) | 0 | 1 | 5 | 0 | 1 | 7 |
| [Dependencies and trust](#family-dependencies) | 3 | 1 | 0 | 0 | 0 | 4 |
| [Test integrity](#family-tests) | 0 | 1 | 4 | 0 | 0 | 5 |
| [Writing and evidence](#family-writing) | 1 | 0 | 1 | 1 | 1 | 4 |
| [UI and accessibility](#family-ui) | 0 | 0 | 3 | 1 | 0 | 4 |
| [Review and release](#family-release) | 1 | 2 | 0 | 1 | 1 | 5 |
| **All cataloged patterns** | **6** | **12** | **13** | **4** | **5** | **40** |

<a id="family-intent"></a>

### Intent and scope

<a id="i01"></a>

#### I01 · Turn a request into an observable outcome

The request says “make retries robust.” Everyone can agree while picturing a different result.

**First check · Human review.** Ask the owner for a failure example and an acceptance condition at the public entry point. Record what the user sees and what must be persisted.

**Passing evidence**  
The owner can judge one concrete before-and-after example, including what happens on a repeated request.

[multica-ai/andrej-karpathy-skills](#repo-karpathy) — Surface assumptions and write a verifiable goal.  
[obra/superpowers](#repo-superpowers) — Keep the acceptance example with the change plan.

[Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html) · [GOV.UK Service Manual · Learning about users and their needs](https://www.gov.uk/service-manual/user-research/start-by-learning-user-needs) · [Liu et al. · EvalPlus](https://proceedings.neurips.cc/paper_files/paper/2023/hash/43e9d647ccd3e4b7b5baab53f0368686-Abstract-Conference.html)

<a id="i02"></a>

#### I02 · Trace the entry point a user actually reaches

A helper passes its tests, but the live route still calls the previous implementation.

**First check · Code inspection.** Follow one representative request through routing, configuration, adapters and storage. Exercise that same route after the edit.

**Passing evidence**  
An entry-point test fails on the previous revision and passes on the proposed revision.

[Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html) · [Google Testing Blog · Test fidelity](https://testing.googleblog.com/2024/02/increase-test-fidelity-by-avoiding-mocks.html)

<a id="i03"></a>

#### I03 · Keep the patch tied to one purpose

A bug fix also renames files, reformats unrelated modules and introduces a new extension point.

**First check · Code inspection.** Assign each changed hunk to the requested behavior, its verification or a necessary prerequisite. Split independently useful work into a separate change.

**Passing evidence**  
A reviewer can trace every changed file to the acceptance example or an explicit prerequisite.

[multica-ai/andrej-karpathy-skills](#repo-karpathy) — Prompt for surgical changes.  
[obra/superpowers](#repo-superpowers) — Break work into small, verifiable steps.

[Google Engineering Practices · Small changes](https://google.github.io/eng-practices/review/developer/small-cls.html) · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html)

<a id="i04"></a>

#### I04 · Evaluate repository instructions on real tasks

The instruction file grows after each incident. Its claims of saving time have never been tested.

**First check · Measurement.** Compare the same representative tasks with and without a specific instruction change. Keep model, tools and budget fixed. Repeat paired runs when feasible.

**Passing evidence**  
Record task success, elapsed time and cost separately, including failures and variation. Keep instructions that earn their place under the chosen goal.

[multica-ai/andrej-karpathy-skills](#repo-karpathy) — A candidate instruction set to evaluate, with no assumed uplift.

[Gloaguen et al. · Evaluating AGENTS.md](https://arxiv.org/html/2602.11988v3) · [Lulla et al. · AGENTS.md and agent efficiency](https://arxiv.org/html/2601.20404v2)

<a id="i05"></a>

#### I05 · Trace each new requirement to a decision

An agent quietly adds a new permission, approval step, constraint or product rule.

**First check · Source lookup.** Find the requirement in the issue, specification, established behavior or a recorded owner decision. Escalate a genuinely unresolved choice and remove an unsupported constraint.

**Passing evidence**  
The patch links the decision or retains the existing contract. A regression example covers the previously valid workflow.

[multica-ai/andrej-karpathy-skills](#repo-karpathy) — Call out assumptions before encoding them.

[Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html) · [GOV.UK Service Manual · Learning about users and their needs](https://www.gov.uk/service-manual/user-research/start-by-learning-user-needs)

<a id="family-structure"></a>

### Structure and reuse

<a id="s01"></a>

#### S01 · Find duplicate implementations of one policy

Two handlers now calculate the same eligibility rule. A later change updates only one.

**First check · Code inspection.** Locate both definitions and their callers. Confirm they encode the same policy and should change together before giving them a common implementation.

**Passing evidence**  
A policy change reaches both routes through one owner and both public behaviors remain covered.

[kucherenko/jscpd](#repo-jscpd) — Locate repeated token sequences and compare both sites.  
[fallow-rs/fallow](#repo-fallow) — Flag duplication introduced by this change.  
[PostHog/coherence](#repo-coherence) — Check repeated definitions against project conventions.

[Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html) · [Orlanski et al. · SlopCodeBench](https://arxiv.org/abs/2603.24755v2)

<a id="s02"></a>

#### S02 · Give an abstraction a concrete purpose

A factory, adapter and interface merely forward one call and use no extension point.

**First check · Code inspection.** Trace the callers. Name the contract, second implementation, system boundary or isolation need. Inline pass-through layers that serve none of these.

**Passing evidence**  
The supported path still works, and each remaining layer can be explained in terms of an actual caller or boundary.

[DietrichGebert/ponytail](#repo-ponytail) — Look for an existing primitive or a direct implementation.  
[deterministic-machines/deslop-please](#repo-deslop) — Locate shallow modules for inspection.  
[antfu/eslint-plugin-slop](#repo-antfu) — Flag transparent wrappers and aliases.

[Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html)

<a id="s03"></a>

#### S03 · Prove a symbol is unused before removing it

A patch adds an export with no known caller, or a scanner proposes deleting a plugin hook.

**First check · Code inspection.** Check imports, framework entry points, generated access, runtime registration and any public API commitment. Configure known entry points before removal.

**Passing evidence**  
After removing the candidate, supported builds, integration paths and published API checks still pass.

[webpro-nl/knip](#repo-knip) — Find candidate unused exports, files and dependencies.  
[fallow-rs/fallow](#repo-fallow) — Identify new dead code relative to a base.

[Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html)

<a id="s04"></a>

#### S04 · Break an import cycle at its ownership boundary

A domain module imports an adapter that imports the domain module again.

**First check · Code inspection.** Inspect the dependency path and move the shared contract to its natural owner, or invert the edge that violates the intended direction.

**Passing evidence**  
The shortest offending cycle disappears and a narrow dependency rule catches a reintroduction.

[sverweij/dependency-cruiser](#repo-cruiser) — Show the cycle path and enforce module direction.  
[deterministic-machines/deslop-please](#repo-deslop) — List candidate dependency cycles.

[Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html)

<a id="s05"></a>

#### S05 · Make one component own each business rule

UI and persistence layers both decide which state transitions are allowed.

**First check · Code inspection.** Trace a transition through both layers. Move the decision to its domain owner and route callers through that interface. Keep presentation and storage concerns local.

**Passing evidence**  
Two public paths produce the same decision. An import or specification rule enforces the intended boundary.

[sverweij/dependency-cruiser](#repo-cruiser) — Enforce permitted dependency directions.  
[PostHog/coherence](#repo-coherence) — Encode the agreed rule in a project specification.  
[peteromallet/desloppify](#repo-desloppify) — Identify boundaries for a human to review.

[Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html)

<a id="s06"></a>

#### S06 · Track structural drift across successive changes

A feature passes each checkpoint while duplication, paths through a function or coordination between files keeps growing.

**First check · Measurement.** Compare the same modules across successive accepted changes under fixed analysis settings. Inspect the changes behind an upward movement.

**Passing evidence**  
The trend identifies named files and a concrete maintenance cost. A cleanup preserves earlier behavior and reduces the cited burden.

[SprocketLab/slop-code-bench](#repo-bench) — Study successive specification changes under benchmark conditions.  
[fallow-rs/fallow](#repo-fallow) — Compare changes against the chosen base.  
[peteromallet/desloppify](#repo-desloppify) — Track findings and rescans over time.

[Orlanski et al. · SlopCodeBench](https://arxiv.org/abs/2603.24755v2) · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html)

<a id="family-runtime"></a>

### Runtime behavior

<a id="r01"></a>

#### R01 · Make failure visible to the caller

A dependency fails. An empty catch returns a plausible empty list, so the caller reports success.

**First check · Behavioral test.** Make the dependency return a controlled failure. Define which exceptions represent an expected empty result and propagate or translate the others at the boundary.

**Passing evidence**  
A true empty result and a dependency failure produce distinct, contractually correct outcomes and useful diagnostic context.

[modem-dev/slop-scan](#repo-slopscan) — Locate hidden-error and empty-catch candidates.  
[elixir-vibe/ex_slop](#repo-exslop) — Flag swallowed failures in Elixir.

[AWS Builders’ Library · Idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html)

<a id="r02"></a>

#### R02 · Repeat a request after its acknowledgement is lost

A create request succeeds, its response gets lost, and the same logical request creates a second record.

**First check · Behavioral test.** Give the operation an explicit idempotency contract. Repeat the same key and payload across a lost response. Persist the key and local effect atomically when they share a store.

**Passing evidence**  
Exactly one logical record exists and the retry returns the agreed identity. A fresh key still creates a new record. Test reusing the key with a different payload.

[HypothesisWorks/hypothesis](#repo-hypothesis) — Generate sequences of new requests and retries against a model of recorded effects. The harness must supply any simulated lost acknowledgement.

[AWS Builders’ Library · Idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) · [PostgreSQL · Constraints](https://www.postgresql.org/docs/current/ddl-constraints.html) · [Hypothesis · Stateful testing](https://hypothesis.readthedocs.io/en/latest/stateful.html)

<a id="r03"></a>

#### R03 · Force two writes to interleave

Both workers observe an available slot before either writes. Each isolated request looks correct.

**First check · Behavioral test.** Synchronize two callers at the read/write boundary. Enforce the business invariant in the shared store with a constraint, conditional write or suitable transaction.

**Passing evidence**  
With independent connections, the invariant survives the forced overlap and each caller gets a documented success, conflict or retry outcome.

[PostgreSQL · Constraints](https://www.postgresql.org/docs/current/ddl-constraints.html) · [AWS Builders’ Library · Idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/)

<a id="r04"></a>

#### R04 · Validate data where it enters the system

A cast makes an unknown response look like a domain object. The first malformed input fails much later.

**First check · Code inspection.** Find the trust boundary. Parse external data into a validated shape there and pass the narrowed value onward. Keep casts only where a caller can verify the precondition.

**Passing evidence**  
An invalid fixture produces a predictable boundary error. A valid fixture passes without relying on an unchecked assertion.

[cloudflare/oxlint-config](#repo-cloudflare) — Flag selected assertion and guard patterns.  
[dmmulroy/anti-slop](#repo-original) — Flag unsafe assertions, including double assertions and non-null claims, for a boundary review.  
[antfu/eslint-plugin-slop](#repo-antfu) — Find chained assertions worth inspecting.

[TypeScript Handbook · Type assertions](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html#type-assertions)

<a id="r05"></a>

#### R05 · Exercise data produced by the previous version

Tests construct only new records. A deployment cannot read old payloads or stored state.

**First check · Behavioral test.** Keep a sanitized fixture produced by the previous released writer. Exercise the new reader and, where mixed versions are supported, the old reader with a new payload.

**Passing evidence**  
All supported version pairs read the documented fields and defaults. An unsupported change has an explicit migration or compatibility boundary.

[HypothesisWorks/hypothesis](#repo-hypothesis) — Generate valid legacy records from a frozen grammar and compare with independent expected fields.

[Protocol Buffers · Updating a message type](https://protobuf.dev/programming-guides/proto3/#updating) · [Hypothesis · Quickstart](https://hypothesis.readthedocs.io/en/latest/quickstart.html)

<a id="r06"></a>

#### R06 · Count queries as input size grows

Listing ten records issues roughly ten more queries than listing one.

**First check · Measurement.** Capture actual database statements for a representative relationship at two sizes. Fix the access path with appropriate batching or loading, then rerun the same workload.

**Passing evidence**  
The query count follows the intended bound for the workload, and the result set and ordering still match the contract.

[elixir-vibe/ex_slop](#repo-exslop) — Find common query-per-item patterns in Elixir/Ecto.

[SQLAlchemy · Relationship loading](https://docs.sqlalchemy.org/en/20/orm/queryguide/relationships.html#lazy-loading)

<a id="r07"></a>

#### R07 · Verify authorization at the server boundary

The interface hides an action, but the implementation relies on the client to decide who may use it.

**First check · Behavioral test.** Write a server-level acceptance test with two synthetic identities and owned fixture records. Encode the allowed and denied cases in the policy at the resource boundary.

**Passing evidence**  
The allowed fixture succeeds. The denied fixture receives the expected response and its resource is unchanged.

[semgrep/semgrep](#repo-semgrep) — Enforce a project-specific route or policy convention as a secondary check.

[OWASP · Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)

<a id="family-dependencies"></a>

### Dependencies and trust

<a id="d01"></a>

#### D01 · Confirm a proposed package’s identity

A proposed dependency has a plausible name or resembles an established package.

**First check · Source lookup.** Start from the intended project’s own install documentation. Match registry, scope, owner or repository and exact version. Where available, examine build provenance.

**Passing evidence**  
A reviewer can follow the upstream-to-registry link and identify the intended artifact. Ambiguous identities have been resolved before installation.

[Spracklen et al. · Package hallucinations](https://www.usenix.org/conference/usenixsecurity25/presentation/spracklen) · [npm · Viewing package provenance](https://docs.npmjs.com/viewing-package-provenance/) · [npm · Package metadata and versions](https://docs.npmjs.com/cli/v11/commands/npm-view/)

<a id="d02"></a>

#### D02 · Verify APIs against the installed version

The method exists in an online example, but the application pins a version with a different signature.

**First check · Source lookup.** Read the lockfile or installed package metadata, then open the docs or declarations for that version. Exercise the call in the same supported environment as CI.

**Passing evidence**  
A minimal call compiles or executes against the recorded version and produces the expected result.

[npm · Package metadata and versions](https://docs.npmjs.com/cli/v11/commands/npm-view/) · [npm · Clean installs with npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/)

<a id="d03"></a>

#### D03 · Justify a new dependency against existing capabilities

A change adds a package for work already handled by a project utility or the supported runtime.

**First check · Code inspection.** Search the actual codebase and supported standard library. Compare the required semantics, edge cases and maintenance burden before choosing the implementation.

**Passing evidence**  
The patch uses an existing capability or documents a concrete missing capability. Tests preserve the original behavior.

[DietrichGebert/ponytail](#repo-ponytail) — Prompt an explicit existing-code and standard-library search.  
[webpro-nl/knip](#repo-knip) — Find unused dependencies once the project graph is configured.

[Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html)

<a id="d04"></a>

#### D04 · Check the resolved dependency set

A manifest suggests a safe version, but the deployed lockfile resolves another version or CI regenerates it.

**First check · Source lookup.** Inspect the lockfile diff and actual resolution. Perform a clean locked install and match the resolved artifact against published advisories for its ecosystem.

**Passing evidence**  
The locked install succeeds and each applicable advisory has a recorded disposition. Package identity was established separately.

[google/osv-scanner](#repo-osvscanner) — Match the resolved graph or supported lockfile against OSV advisories.

[npm · Clean installs with npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/) · [OSV · Vulnerability database](https://osv.dev/)

<a id="family-tests"></a>

### Test integrity

<a id="t01"></a>

#### T01 · Use the real boundary when a mock can hide a defect

The mock returns exactly the shape the code assumes. A real request fails on a header, serialization detail or adapter configuration.

**First check · Behavioral test.** Retain fast unit tests and add one contract test through the production adapter against a controlled peer or disposable instance. Assert the received request and public result.

**Passing evidence**  
Changing the wire field, path or response parser breaks the new test while the original mock-only test may still pass.

[obra/superpowers](#repo-superpowers) — Red/green workflow can preserve a failing boundary example.

[Google Testing Blog · Test fidelity](https://testing.googleblog.com/2024/02/increase-test-fidelity-by-avoiding-mocks.html) · [Playwright · Assertions](https://playwright.dev/docs/test-assertions)

<a id="t02"></a>

#### T02 · Check that an assertion can catch the wrong answer

The test only asserts a truthy response, a success code or that a method was called.

**First check · Behavioral test.** Choose a plausible wrong result. Change the implementation temporarily or run a targeted mutation and confirm the test detects the mistake.

**Passing evidence**  
A meaningful, reachable mutation fails for the expected reason. Equivalent or unreachable survivors have an explanation.

[stryker-mutator/stryker-js](#repo-stryker) — Generate mutations and inspect surviving changes.  
[PostHog/coherence](#repo-coherence) — Perturb behavior under project-defined specifications.

[Liu et al. · EvalPlus](https://proceedings.neurips.cc/paper_files/paper/2023/hash/43e9d647ccd3e4b7b5baab53f0368686-Abstract-Conference.html) · [Stryker · Equivalent mutants](https://stryker-mutator.io/docs/mutation-testing-elements/equivalent-mutants/) · [Antithesis · Mutation testing its rqlite workload](https://antithesis.com/blog/2026/mutation-testing/)

<a id="t03"></a>

#### T03 · Build an independent expected result

The test calculates expected totals using the same helper, formula or generated implementation it intends to check.

**First check · Code inspection.** Derive expected values from a reviewed specification, hand-calculated fixture, reference model or independent implementation. Trace how the oracle was produced.

**Passing evidence**  
Altering the production rule leaves the expected value unchanged and breaks the test on a specific fixture.

[HypothesisWorks/hypothesis](#repo-hypothesis) — Use an independent reference model as a property oracle.

[Liu et al. · EvalPlus](https://proceedings.neurips.cc/paper_files/paper/2023/hash/43e9d647ccd3e4b7b5baab53f0368686-Abstract-Conference.html) · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html)

<a id="t04"></a>

#### T04 · Generate boundary cases from a domain property

Examples cover a happy path and one familiar error. Inputs can combine emptiness, repeated values or unusual orderings.

**First check · Behavioral test.** State a domain property and generate valid structured inputs around boundaries. Retain the smallest failing example and add a concrete regression if warranted.

**Passing evidence**  
A counterexample is replayable and violates a meaningful invariant. Test the generator or inspect examples to confirm it reaches the cases of interest.

[HypothesisWorks/hypothesis](#repo-hypothesis) — Generate and shrink examples for an explicit property.

[Hypothesis · Quickstart](https://hypothesis.readthedocs.io/en/latest/quickstart.html) · [Liu et al. · EvalPlus](https://proceedings.neurips.cc/paper_files/paper/2023/hash/43e9d647ccd3e4b7b5baab53f0368686-Abstract-Conference.html) · [Ravi & Coblenz · Empirical evaluation of property-based testing in Python](https://cseweb.ucsd.edu/~mcoblenz/assets/pdf/OOPSLA_2025_PBT.pdf)

<a id="t05"></a>

#### T05 · Replace timing guesses with observable synchronization

A test sleeps for a fixed interval or passes only when rerun after failure.

**First check · Behavioral test.** Wait for the actual event, condition or commit under a bounded deadline. Use a controllable clock for time semantics. Capture a failing seed, ordering or trace where possible.

**Passing evidence**  
The test detects a missing event and reports its absence. Repeated and reordered runs exercise the previously flaky path.

[deterministic-machines/deslop-please](#repo-deslop) — Surface selected sleeps and timing patterns for inspection.

[pytest · Flaky tests](https://docs.pytest.org/en/stable/explanation/flaky.html) · [Playwright · Assertions](https://playwright.dev/docs/test-assertions)

<a id="family-writing"></a>

### Writing and evidence

<a id="w01"></a>

#### W01 · Check that each citation supports its exact claim

The DOI or link resolves, but the study evaluated another population, comparison or outcome.

**First check · Source lookup.** Open the primary source and find the table, passage or experiment. Compare the sentence with its population, comparator, unit, conditions and uncertainty.

**Passing evidence**  
A reviewer can point to the result that entails the sentence. Split, narrow or remove claims extending beyond that result.

[Gao et al. · ALCE citation evaluation](https://aclanthology.org/2023.emnlp-main.398/) · [Lulla et al. · AGENTS.md and agent efficiency](https://arxiv.org/html/2601.20404v2) · [Gloaguen et al. · Evaluating AGENTS.md](https://arxiv.org/html/2602.11988v3)

<a id="w02"></a>

#### W02 · Measure a claimed improvement

A PR promises faster runs or fewer errors without preserving a baseline, input size or environment.

**First check · Measurement.** Measure the same representative workload before and after the change under the same conditions. Record repetitions, variability and the metric that matters to users.

**Passing evidence**  
The claim names the workload, metric and comparison. Include the observed spread and keep claims within what the experiment measured.

[pyperf · Running a benchmark](https://pyperf.readthedocs.io/en/latest/run_benchmark.html) · [Google SRE Workbook · Monitoring](https://sre.google/workbook/monitoring/)

<a id="w03"></a>

#### W03 · Execute the example exactly as published

A tutorial looks plausible, but its snippet needs undeclared setup or uses an obsolete call.

**First check · Behavioral test.** Run the published commands in a clean, supported environment with only the documented prerequisites. Where practical, execute the example in CI.

**Passing evidence**  
A reader can reproduce the stated output with the published inputs and versions. An incompatible edit breaks the documentation check.

[Python · doctest](https://docs.python.org/3/library/doctest.html) · [npm · Clean installs with npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/)

<a id="w04"></a>

#### W04 · Replace generic instructions with a reader task

“Configure the service appropriately” leaves the reader guessing which file to change or how to recognize success.

**First check · Human review.** Give the instruction to someone in its intended audience. Revise it around the prerequisite, action, exact artifact and observable result that they needed.

**Passing evidence**  
A fresh reader completes the task from the text and can distinguish success from a common failure.

[Google Technical Writing · Clear sentences](https://developers.google.com/tech-writing/one/clear-sentences) · [GOV.UK Service Manual · Moderated usability testing](https://www.gov.uk/service-manual/user-research/using-moderated-usability-testing) · [GOV.UK Service Manual · Learning about users and their needs](https://www.gov.uk/service-manual/user-research/start-by-learning-user-needs)

<a id="family-ui"></a>

### UI and accessibility

<a id="u01"></a>

#### U01 · Test whether the interface serves its primary task

An interchangeable card grid or large hero pushes a frequent action out of view. A style critique alone cannot settle the design.

**First check · Human review.** Give representative users a realistic task on the current design. Observe their first action, where they look for the control and whether they finish unaided.

**Passing evidence**  
The chosen hierarchy supports actual task completion. Preserve observations and the design decision they changed.

[pbakaus/impeccable](#repo-impeccable) — Generate design critiques to investigate in a task session.

[GOV.UK Service Manual · Moderated usability testing](https://www.gov.uk/service-manual/user-research/using-moderated-usability-testing) · [GOV.UK Service Manual · Learning about users and their needs](https://www.gov.uk/service-manual/user-research/start-by-learning-user-needs)

<a id="u02"></a>

#### U02 · Complete a task with keyboard and assistive technology

A page passes automated rules, but focus disappears after a modal closes or the result is never announced.

**First check · Behavioral test.** Walk the core task with a keyboard and a screen reader. Check focus order, names, error feedback and return focus. Run an automated scan on the same states.

**Passing evidence**  
A user can reach, operate and leave each control, and learns the outcome. Record the browser, assistive technology and task tested.

[dequelabs/axe-core](#repo-axe) — Detect automatable rules and identify incomplete checks.  
[pbakaus/impeccable](#repo-impeccable) — Review interface issues alongside task testing.

[W3C WAI · Selecting evaluation tools](https://www.w3.org/WAI/test-evaluate/tools/selecting/)

<a id="u03"></a>

#### U03 · Exercise empty, loading, error and recovery states

A polished success screen goes blank on a slow request, loses input on an error or allows a second submission.

**First check · Behavioral test.** Drive the UI through a slow response, an empty result, a controlled failure and recovery. Preserve user input and expose the appropriate next action.

**Passing evidence**  
The user can tell what happened, recover or retry where allowed, and complete the task without an unintended duplicate effect.

[GOV.UK Design System · Error message](https://design-system.service.gov.uk/components/error-message/) · [AWS Builders’ Library · Idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) · [Antithesis · Hegel and Bombadil dropdown case](https://antithesis.com/blog/2026/reliable-ui/)

<a id="u04"></a>

#### U04 · Check reflow at narrow widths and high zoom

Controls collide, labels clip or a form requires two-dimensional scrolling when zoomed.

**First check · Behavioral test.** Test the actual workflow at a 320 CSS-pixel viewport width and its zoom equivalent for horizontal writing. Check wrapping, focus visibility and task completion.

**Passing evidence**  
Content and actions remain operable under the applicable WCAG reflow criterion. Document any content whose meaning genuinely requires two dimensions.

[W3C WAI · Understanding reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)

<a id="family-release"></a>

### Review and release

<a id="g01"></a>

#### G01 · Match the green check to the revision under review

A review cites a green run from an earlier commit or from a workflow that skipped the affected path.

**First check · Source lookup.** Open the run and record the triggering event, tested revision or merge ref, job selection and result. Compare with the candidate revision and merge policy.

**Passing evidence**  
The intended jobs ran on the reviewed head or intended integration commit, with evidence of which revision was checked.

[GitHub Actions · Workflow run logs](https://docs.github.com/en/actions/how-tos/monitor-workflows/use-workflow-run-logs) · [GitHub Actions · Pull request event revisions](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request)

<a id="g02"></a>

#### G02 · Review findings introduced by the change

A project-wide scanner produces a large backlog. A new violation hides among unrelated findings.

**First check · Code inspection.** Choose and record the comparison base. Examine new and worsened findings on the change while retaining ownership of historical debt.

**Passing evidence**  
CI calls out a deliberately reintroduced violation in the diff and reports its location. The existing backlog stays separately traceable.

[fallow-rs/fallow](#repo-fallow) — Compare head to a known base.  
[modem-dev/slop-scan](#repo-slopscan) — Report introduced findings with a rule and location.  
[antfu/eslint-plugin-slop](#repo-antfu) — Limit opinionated lint to relevant changed code where configured.

[Google Engineering Practices · Small changes](https://google.github.io/eng-practices/review/developer/small-cls.html) · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html)

<a id="g03"></a>

#### G03 · Triage the submission using evidence a maintainer can inspect

A reviewer infers patch quality from writing style, contributor history or an automated authorship score.

**First check · Human review.** Request a concrete failing example, actual expected behavior, relevant source and patch-level evidence. If contributor signals manage queue access, give maintainers a review path for exceptions.

**Passing evidence**  
Two submissions with the same technical evidence get the same technical disposition. Queue decisions and patch decisions have separate reasons.

[mitchellh/vouch](#repo-vouch) — Use explicit trust relationships for participation decisions.  
[peakoss/anti-slop](#repo-peak) — Treat metadata heuristics as triage inputs and allow reconsideration.

[Daniel Stenberg · Triage costs at curl](https://daniel.haxx.se/blog/2025/07/14/death-by-a-thousand-slops/) · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html) · [Liang et al. · Bias in GPT text detectors](https://arxiv.org/abs/2304.02819)

<a id="g04"></a>

#### G04 · Tie rollout to a user-visible signal

A change is declared successful at merge. Nothing tracks whether requests now fail or take longer in production.

**First check · Measurement.** Choose a service indicator linked to the change, establish the comparison population and baseline, and assign an owner and action threshold for a limited rollout.

**Passing evidence**  
The owner can compare the candidate and reference populations over a stated window and show what would pause or reverse the rollout.

[Google SRE Workbook · Monitoring](https://sre.google/workbook/monitoring/) · [Google SRE Workbook · Canarying releases](https://sre.google/workbook/canarying-releases/)

<a id="g05"></a>

#### G05 · Keep suppressions narrow and reviewable

A directory-wide ignore or generic disable comment silences a valid exception and future defects.

**First check · Code inspection.** Inspect every new suppression. Limit it to a rule and location, record why the case is safe, and test that a nearby violating example still triggers the check.

**Passing evidence**  
The intended exception is quiet and a neighboring violation is detected. An owner or review condition is recorded for temporary exceptions.

[semgrep/semgrep](#repo-semgrep) — Verify that a local suppression only covers the intended finding.  
[cloudflare/oxlint-config](#repo-cloudflare) — Inspect which preset or rule is disabled.

[Semgrep · Narrowing ignored findings](https://docs.semgrep.dev/ignoring-files-folders-code) · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html)

<a id="repositories"></a>

## GitHub repository survey

GitHub reported the star counts below on **December 13, 2026, at 8:52 p.m. CST**. The survey includes 17 projects with at least 1,000 stars and seven smaller projects selected for a specific capability or upstream relationship. The counts measure interest in each whole repository. An agent workflow, a lint preset and a testing library have different audiences. Each repository name links to the revision inspected, so later changes to its README or defaults can be distinguished from this snapshot. [GitHub REST · Repository metadata](https://docs.github.com/en/rest/repos/repos#get-a-repository)

For JavaScript and TypeScript linting, the maintainer of `dmmulroy/anti-slop` says Cloudflare adopted most of the rules and directs new users to its preset. This explains why the smaller repository belongs beside the more-starred original. For Python correctness, Hypothesis can generate and shrink a failing input once someone specifies what the answer should satisfy. For contributor triage, a vouch or metadata rule answers a different question from whether the patch preserves behavior. [Dillon Mulroy · Anti-slop upstream notice](https://github.com/dmmulroy/anti-slop/tree/63dbb09f73438e550a6991dc6d778f979ffbf183#readme) · [Hypothesis · Quickstart](https://hypothesis.readthedocs.io/en/latest/quickstart.html) · [Google Engineering Practices · Code review](https://google.github.io/eng-practices/review/reviewer/looking-for.html)

### Anti-slop code tools

Tools expressly aimed at low-quality code and the upstream ruleset that adopted much of the original anti-slop linter.

<a id="repo-original"></a>

**[dmmulroy/anti-slop](https://github.com/dmmulroy/anti-slop/tree/63dbb09f73438e550a6991dc6d778f979ffbf183)** · 6,728 stars · JavaScript and TypeScript

Ships lint rules for assertion casts, copy-pasted type shapes and selected Effect error-handling wrappers. The maintainer directs new users to cloudflare/oxlint-config, which adopted most rules. Check preset differences. [R04](#r04)

<a id="repo-desloppify"></a>

**[peteromallet/desloppify](https://github.com/peteromallet/desloppify/tree/3a7735d531a96b6a226bfbdc9fd662b14195f857)** · 4,269 stars · Multiple languages

Combines structural findings with model-assisted review and tracks fixes through rescans. The score includes subjective judgments. Review individual findings and the project's license terms. [S05](#s05) · [S06](#s06)

<a id="repo-deslop"></a>

**[deterministic-machines/deslop-please](https://github.com/deterministic-machines/deslop-please/tree/18337978d886e819c96e540740fe81cf1ec11c1f)** · 1,861 stars · Multiple languages

Flags cycles, shallow modules, exposed fields and selected time-based testing patterns. An adapter, data type or timed operation can have a legitimate purpose. Inspect callers and contracts. [S02](#s02) · [S04](#s04) · [T05](#t05)

<a id="repo-cloudflare"></a>

**[cloudflare/oxlint-config](https://github.com/cloudflare/oxlint-config/tree/3a533e662d9a71a839b90f5ad0ab26fccebf1e9a)** · 494 stars · JavaScript and TypeScript

Supplies lint rules for guards, promises, assertions and contracts, including rules adopted from dmmulroy/anti-slop. Some rules express team preferences. Test presets against representative code before enforcing them. [R04](#r04) · [G05](#g05)

<a id="repo-slopscan"></a>

**[modem-dev/slop-scan](https://github.com/modem-dev/slop-scan/tree/bb366ef0b5ebb8c25e4c5f8c2dcb6533a55b23ce)** · 342 stars · JavaScript and TypeScript

Reports newly introduced patterns such as empty catches, pass-through wrappers and repeated test setup. Rule matches can include intentional adapters or fallbacks. Read the finding at its call site. [R01](#r01) · [G02](#g02)

<a id="repo-coherence"></a>

**[PostHog/coherence](https://github.com/PostHog/coherence/tree/3639bccbace5bb0cefe70cdb6f745a40c2267c8d)** · 246 stars · Project-specific specifications

Checks declared conventions, repeated definitions and boundaries, and can perturb behavior to assess test coverage. Coverage depends on the specifications, languages and boundaries declared by the project. [S01](#s01) · [S05](#s05) · [T02](#t02)

<a id="repo-exslop"></a>

**[elixir-vibe/ex_slop](https://github.com/elixir-vibe/ex_slop/tree/10f508ecc3b84b3e7dfbc8daa6d7e9b64a24ce04)** · 180 stars · Elixir and Ecto

Flags examples such as swallowed exceptions, filtering after an unbounded load and a query per item. Many rules rely on Elixir and Ecto semantics. Confirm performance findings with query instrumentation. [R01](#r01) · [R06](#r06)

<a id="repo-antfu"></a>

**[antfu/eslint-plugin-slop](https://github.com/antfu/eslint-plugin-slop/tree/98391afefc5000c0a40dfaf83c647dce479a80ee)** · 136 stars · JavaScript and TypeScript

Flags chained assertions, trivial aliases and transparent wrappers alongside editorial preferences. A punctuation preference and an unsafe cast have different consequences. Review rules individually. [S02](#s02) · [R04](#r04) · [G02](#g02)

### Engineering checks

General-purpose checks that produce evidence for specific failure modes, including duplication, weak assertions and integration drift.

<a id="repo-semgrep"></a>

**[semgrep/semgrep](https://github.com/semgrep/semgrep/tree/b4c8eefe0266a513f5e159ea8bd9ab8a9e7f8fef)** · 18,330 stars · Multiple languages

Matches source against rules such as a prohibited internal API or a missing project-specific safeguard. Rules need examples and counterexamples. Community Edition has function and file analysis limits. [R07](#r07) · [G05](#g05)

<a id="repo-knip"></a>

**[webpro-nl/knip](https://github.com/webpro-nl/knip/tree/70c8ae321fc4f066c40cfdbbc13859d7990c8797)** · 12,840 stars · JavaScript and TypeScript

Traces project entry points to find unused files, exports and dependencies. Framework conventions, runtime registration and public exports require configuration and review before deletion. [S03](#s03) · [D03](#d03)

<a id="repo-osvscanner"></a>

**[google/osv-scanner](https://github.com/google/osv-scanner/tree/12e48eaaf7ceebb7db9d46dc7b481404dc695c73)** · 11,771 stars · Multiple package ecosystems

Compares supported dependency data and versions with known advisories in OSV. Coverage depends on advisory data and the resolved dependency list. Check the publisher and intended package separately. [D04](#d04)

<a id="repo-hypothesis"></a>

**[HypothesisWorks/hypothesis](https://github.com/HypothesisWorks/hypothesis/tree/48a250a070d252645aa2c66b657e1a3aa29196b8)** · 9,466 stars · Python

Generates examples for a stated property and shrinks failures to smaller counterexamples. The guarantee is only as meaningful as the property and the inputs the strategy can generate. [R02](#r02) · [R05](#r05) · [T03](#t03) · [T04](#t04)

<a id="repo-axe"></a>

**[dequelabs/axe-core](https://github.com/dequelabs/axe-core/tree/6890d81f92f698fd384f967827ac65a9413af196)** · 8,017 stars · Web interfaces

Runs accessibility rules against the rendered document and reports violations and incomplete checks. Focus order, task completion and the usefulness of accessible names need direct evaluation. [U02](#u02)

<a id="repo-cruiser"></a>

**[sverweij/dependency-cruiser](https://github.com/sverweij/dependency-cruiser/tree/78facbc560d54ff57584b4c119e49d36f1ca6ed0)** · 7,529 stars · JavaScript and TypeScript

Checks dependency direction, cycles and other rules expressed against the module graph. Rules need to reflect the project's intended architecture and recognized imports. [S04](#s04) · [S05](#s05)

<a id="repo-jscpd"></a>

**[kucherenko/jscpd](https://github.com/kucherenko/jscpd/tree/55b9f3e774fea9bc3b1325e5c18c23669b67ba9d)** · 6,693 stars · Multiple languages

Reports both locations of repeated token sequences so a reviewer can compare the underlying concepts. Similar text can implement separate policies that must evolve independently. [S01](#s01)

<a id="repo-fallow"></a>

**[fallow-rs/fallow](https://github.com/fallow-rs/fallow/tree/d9e486a0914d5351417cd1f0d0d6dc0fee2a9a2f)** · 5,504 stars · JavaScript and TypeScript

Compares revisions for introduced dead code, duplication, complexity and architectural findings. Choice of base and configuration affects the change report. A signal needs a caller or behavior check. [S01](#s01) · [S03](#s03) · [S06](#s06) · [G02](#g02)

<a id="repo-stryker"></a>

**[stryker-mutator/stryker-js](https://github.com/stryker-mutator/stryker-js/tree/43a059b3b8535d2bca9f411b472334e6183cbaea)** · 3,507 stars · JavaScript and TypeScript

Changes small parts of source code and runs the existing tests to see which changes survive. A surviving mutant can be behaviorally equivalent. Check reachability and semantics before adding a test. [T02](#t02)

### Agent and design workflows

Instructions and review methods that change how work is produced. Each still needs a check on the resulting artifact.

<a id="repo-superpowers"></a>

**[obra/superpowers](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195)** · 337,382 stars · Coding agents

Takes a change from a design and small implementation steps through tests and verification. A faithfully followed workflow can still encode a wrong acceptance condition. [I01](#i01) · [I03](#i03) · [T01](#t01)

<a id="repo-karpathy"></a>

**[multica-ai/andrej-karpathy-skills](https://github.com/multica-ai/andrej-karpathy-skills/tree/2c606141936f1eeef17fa3043a72095b4765b9c2)** · 240,978 stars · Coding agents

Prompts an agent to state assumptions, keep a patch narrow and define a verifiable outcome. Community-authored guidance inspired by Andrej Karpathy. Following the instructions still requires independent verification. [I01](#i01) · [I03](#i03) · [I04](#i04) · [I05](#i05)

<a id="repo-ponytail"></a>

**[DietrichGebert/ponytail](https://github.com/DietrichGebert/ponytail/tree/5cc61361772831d090f2f4c37129580d3be692ff)** · 212,135 stars · Coding agents

Asks an agent to look for an existing implementation, native feature or standard-library function before adding code. A shorter patch can still lose required validation, accessibility or error handling. [S02](#s02) · [D03](#d03)

<a id="repo-impeccable"></a>

**[pbakaus/impeccable](https://github.com/pbakaus/impeccable/tree/e009f2ec23b43ddc9ff975ec7cdf15aa17f904f4)** · 126,187 stars · Frontend interfaces

Uses product context, design critique and interface audits to surface generic or ill-fitting UI decisions. The intended audience and a real task determine whether the design works. [U01](#u01) · [U02](#u02)

### Contribution policies

Mechanisms for managing incoming work and contributor trust. These address reviewer load.

<a id="repo-vouch"></a>

**[mitchellh/vouch](https://github.com/mitchellh/vouch/tree/d66fa29a64600490892131ad87597c30c91fcac4)** · 5,235 stars · Maintainer workflow

Records explicit vouches and lets maintainers use community trust information in participation decisions. An experimental trust mechanism. The patch still needs a technical review, including when the author is vouched. [G03](#g03)

<a id="repo-peak"></a>

**[peakoss/anti-slop](https://github.com/peakoss/anti-slop/tree/40a1cf0df3c40360df88f1e1f654dafb9b4e71c5)** · 898 stars · GitHub pull requests

Applies configurable heuristics to pull requests, changed files and contributor signals, with optional automatic closure. Metadata can flag a valid contribution. A reviewer needs a way to reconsider the decision. [G03](#g03)

### Agent benchmark

A research harness for evaluating agents across successive feature changes.

<a id="repo-bench"></a>

**[SprocketLab/slop-code-bench](https://github.com/SprocketLab/slop-code-bench/tree/de70a479acce7b565d2d0c772f48d7c881c15510)** · 381 stars · Agent evaluation

Measures solutions across successive changes to the specification, tracking correctness and structural degradation. The paper evaluates a Python track and uses specific metrics. A result cannot grade an arbitrary pull request. [S06](#s06)

<a id="deep-dives"></a>

## Antithesis and PDD Kit

Consider a reservation API whose owner requires one durable reservation per logical request. A property test can compare short sequences against a small reference model. With two writers, an integration test can force one known overlap. Antithesis can explore more schedules while the actual components run. A Verus contract can describe a modeled transition for every input satisfying its preconditions. For any of these, someone still needs to decide how to treat a lost acknowledgement, a repeated key with different contents and a failed dependency. [Hypothesis · Stateful testing](https://hypothesis.readthedocs.io/en/latest/stateful.html) · [AWS Builders’ Library · Idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) · [Antithesis · How the platform works](https://antithesis.com/docs/introduction/how_antithesis_works/) · [GitHub Next and Microsoft Research · PDD Kit](https://githubnext.com/projects/pdd-kit/)

| Approach | What a successful check establishes | What the reviewer must still establish |
|---|---|---|
| Unit or integration example | The specified outcome held for a named input on the exercised path. | That the expected result is independent and the path reaches production code. |
| Generated property test | The stated relation held on the generated cases. A failure can yield a smaller counterexample. | That the generator reaches meaningful cases and the property would reject an important defect. |
| Targeted mutation | The check rejected a particular deliberate change for an observable reason. | That the change matters and alternative incorrect implementations would also be noticed. |
| Antithesis exploration | An instrumented system maintained a property over explored histories or yielded a replayable violation. | That the triggering situation occurred, the workload used real boundaries and the property observed the business effect. |
| Verus proof in the PDD workflow | The modeled function meets its formal clauses under its stated assumptions. | That the clauses capture the owner's intent, production reaches the checked code and external components honor their contracts. |

[Hypothesis · Quickstart](https://hypothesis.readthedocs.io/en/latest/quickstart.html) · [Stryker · Equivalent mutants](https://stryker-mutator.io/docs/mutation-testing-elements/equivalent-mutants/) · [Antithesis · Assertion and reachability semantics](https://antithesis.com/docs/product/writing_tests/assertions/) · [Antithesis · Deterministic debugging](https://antithesis.com/docs/product/debugging/) · [GitHub Next and Microsoft Research · PDD Kit](https://githubnext.com/projects/pdd-kit/) · [Verus · Verifier for Rust](https://github.com/verus-lang/verus)

### Antithesis

**Can a running system violate a property under an unusual ordering or failure?**

Exercise a running system under varied schedules and faults. Pair a reachability check for a meaningful situation with an assertion over the resulting business state. Deterministic replay can preserve the execution that falsified it.

Antithesis opened a dropdown, disabled it while it was open, and selected an option. Its value changed. Hegel generated component states and Bombadil supplied browser actions. Mantine’s merged date-picker fix supplies an upstream example in the same class. The authors report that some maintainers chose a different behavior.

For a retry-prone service, commit a reservation, drop its acknowledgement, and resubmit the same key. Establish that the retry happened after the commit and check through an independent database connection that exactly one reservation exists. Keep the failing history. Hegel and Bombadil can run locally, and the Antithesis feature-workload skill can exercise local assertions. The hosted engine adds deterministic system exploration and time-travel debugging.

A passing run describes only the histories explored and properties checked. A run that never reaches a post-commit retry supplies no evidence about the duplicate-reservation case.

The inventory covers all 75 public antithesishq repositories (50 non-forks, 25 forks), the 123 Learn index entries, 127 documentation pages and four external research or context records. An additional check covered 128 official channel uploads, 29 podcast feed entries and six Copenhagen sessions. Fifty uploads match Learn by video ID, and all 29 audio entries have matching videos. The explorer folds matching editions together into 413 entries. Recordings were indexed by metadata. The 45 core items given deeper treatment are identified in the inventory. [Antithesis · How the platform works](https://antithesis.com/docs/introduction/how_antithesis_works/) · [Antithesis · Assertion and reachability semantics](https://antithesis.com/docs/product/writing_tests/assertions/) · [Antithesis · Deterministic debugging](https://antithesis.com/docs/product/debugging/) · [Antithesis · Hegel generators and shrinking](https://hegel.dev/) · [Antithesis · Bombadil browser property tests](https://github.com/antithesishq/bombadil) · [Antithesis · Hegel and Bombadil dropdown case](https://antithesis.com/blog/2026/reliable-ui/) · [Mantine · Date-picker regression fix #9411](https://github.com/mantinedev/mantine/pull/9411) · [Carl Sverre · Antithesis skills for agents](https://antithesis.com/blog/2026/agent_skills/) · [Antithesis · Local feature workloads and skill migration](https://raw.githubusercontent.com/antithesishq/antithesis-skills/acd775db74f55d47c037a3ee97858bd0c96791aa/README.md) · [GitHub · Public Antithesis organization repositories](https://github.com/orgs/antithesishq/repositories) · [Antithesis · Learn index](https://antithesis.com/learn/) · [Antithesis · Mutation testing its rqlite workload](https://antithesis.com/blog/2026/mutation-testing/) · [Antithesis · Official video uploads](https://www.youtube.com/playlist?list=UUz4hzKOYqRA9tBrvbw_fQjg) · [The BugBash Podcast · Publisher’s feed](https://anchor.fm/s/1068d6eac/podcast/rss) · [Antithesis · Bug Bash Europe program](https://antithesis.com/bugbash/europe/2026/?tab=agenda)

Applicable patterns include [R02](#r02) · [R03](#r03) · [T01](#t01) · [T02](#t02) · [T03](#t03) · [T04](#t04) · [T05](#t05) · [G01](#g01) · [U03](#u03). [Full review](antithesis-review.md) · [Item-level inventory](antithesis-inventory.json)

### GitHub Next PDD Kit

**Do the stated requirements actually rule out an implementation users would reject?**

GitHub Next and Microsoft Research demonstrate a proof-driven workflow for Rust. Humans review obligations and trusted assumptions. Verus checks the modeled code against the written contract, and tests exercise real boundaries.

A third party reconstructed the Pet Store login specification. All five selected mutations were rejected, while two incorrect token lifetimes still verified. The diagram describes a 24-hour lifetime. The checked clauses omitted the link between the signed expiry and the clock.

For the next change, have the owner name a plausible implementation that satisfies the clauses and still gives a wrong result. Trace the shipping entry point and convert the missing rule into a property with an independent expected value. This part of the method can be used today without installing the prototype.

GitHub Next described the Kit as a limited research preview at Universe on October 29, 2026. Chopin is its public planning host. The review found no author-designated public Kit release or complete Pet Store checkout as of December 13. The reconstruction used substitute types. Its reported verifier results were inspected without rerunning them.

Microsoft Research published its demonstration on November 5, 2026. A separate October 7 BugBash episode with Verus researchers and an Antithesis engineer discusses adding proofs to existing Rust code. Both projects raise the question of which assumptions a reviewer can check at the system boundary. [GitHub Next and Microsoft Research · PDD Kit](https://githubnext.com/projects/pdd-kit/) · [GitHub Universe · The PDD Kit demonstration](https://githubnext.com/talks/whats-next-with-github-next/) · [Independent Verus reconstruction of the published login contract](https://github.com/shivankur-code/pdd-kit-login-counterworlds/blob/e902671feaff73d95681b3dcd63bef920345b208/verus-login/RESULTS.md) · [GitHub Next · Chopin host at the inspected revision](https://github.com/githubnext/chopin/tree/84122de6d805390517b00b0e54bb38bd35c96955) · [Verus · Verifier for Rust](https://github.com/verus-lang/verus) · [Microsoft Research · Verified Rust login and trust boundary](https://www.microsoft.com/en-us/research/blog/formally-verifying-agent-written-full-stack-web-apps-with-pdd-kit/) · [The BugBash Podcast · Retrofitting proofs onto existing Rust code](https://podcasters.spotify.com/pod/show/antithesis1/episodes/Retrofitting-Proofs-onto-Existing-Rust-Codebases-e3q34ac)

Applicable patterns include [I01](#i01) · [I02](#i02) · [I05](#i05) · [R05](#r05) · [T01](#t01) · [T02](#t02) · [T03](#t03) · [G01](#g01). [Full review](pdd-kit-review.md)

<a id="empirical"></a>

## What the empirical evidence supports

These findings come from different tasks, populations and types of evidence. A measured result has its study's denominator. A maintainer account describes that maintainer's experience.

### Weak test suites can mis-rank solutions

*Benchmark experiment.* Liu et al. expanded HumanEval's tests approximately 80-fold and evaluated 26 language models. Stronger tests exposed previously accepted programs and changed some model rankings.

These were benchmark functions. The experiment gives a reason to challenge an oracle, while the defect rate in a production service requires its own data. [Liu et al. · EvalPlus](https://proceedings.neurips.cc/paper_files/paper/2023/hash/43e9d647ccd3e4b7b5baab53f0368686-Abstract-Conference.html)

### Property tests exposed different mutations in existing Python suites

*Observational corpus and mutation study.* Ravi and Coblenz examined 426 Python projects using Hypothesis and evaluated mutations in 40. An average property test exposed about 50 times as many mutants as an average unit test in that sample. Unit tests were far more numerous and detected more mutants overall.

The unit of comparison was one test. Multiple generated inputs can run within one property test, developers chose which properties to write, and the study did not compare authoring or maintenance costs. This gives no causal estimate for production defects or AI-generated changes. [Ravi & Coblenz · Empirical evaluation of property-based testing in Python](https://cseweb.ucsd.edu/~mcoblenz/assets/pdf/OOPSLA_2025_PBT.pdf)

### A distributed test campaign exposed gaps in its own assertions

*Vendor-run mutation experiment.* Antithesis tried 19 mutations across 46 cloud runs against an rqlite test workload. The runs produced a violation for 11 of the 13 selected properties. For two properties, the workload never produced failing evidence.

The two unresolved properties may reflect the workload, fault configuration or specification. For one of them the authors suggested enabling disk faults. These counts apply to the selected mutations on one system. [Antithesis · Mutation testing its rqlite workload](https://antithesis.com/blog/2026/mutation-testing/)

### A sequence of green changes can hide structural drift

*Research preprint.* SlopCodeBench v2 had 15 agents extend solutions over 36 problems and 196 checkpoints. Across the authors’ trajectories, their complexity-concentration measure rose in 77% and their redundant-code measure rose in 75.5%.

The measures operationalize selected aspects of maintainability in the evaluated setting. Inspect actual ownership and change cost before treating a metric increase as a defect. [Orlanski et al. · SlopCodeBench](https://arxiv.org/abs/2603.24755v2)

### Package suggestions warrant identity checks

*Peer-reviewed security study.* Spracklen et al. evaluated 16 models on 576,000 Python and JavaScript samples. They reported average percentages of hallucinated packages of at least 5.2% for the commercial models and 21.7% for the open-source models evaluated.

Those figures concern package suggestions in that experiment. They are unsuitable as estimates for all production dependencies, languages or current models. [Spracklen et al. · Package hallucinations](https://www.usenix.org/conference/usenixsecurity25/presentation/spracklen)

### Instruction files have task-dependent effects

*Two empirical studies.* Lulla et al. replayed 124 PR-derived tasks across 10 repositories. With AGENTS.md, median wall-clock time fell from 98.57 to 70.34 seconds and median output tokens from 2,925 to 2,440. Gloaguen et al. found no statistically significant change in issue resolution from adding model-generated files. Mean inference cost for those files rose 20% on SWE-bench and 23% on CTXbench.

The former studied operational metrics and sanity-checked a sample of outputs. The latter tested task resolution. Different tasks, agents, file construction and outcome measures preclude pooling the percentages. [Lulla et al. · AGENTS.md and agent efficiency](https://arxiv.org/html/2601.20404v2) · [Gloaguen et al. · Evaluating AGENTS.md](https://arxiv.org/html/2602.11988v3)

### Citation coverage and claim support need checking

*Peer-reviewed benchmark.* Gao et al.'s ALCE evaluates fluency, correctness and citation quality separately. On its ELI5 task, even the best evaluated systems lacked complete citation support roughly half the time.

The observation concerns that dataset and those systems. Check the paper and the exact claim when reviewing technical writing. [Gao et al. · ALCE citation evaluation](https://aclanthology.org/2023.emnlp-main.398/)

### Low-quality submissions consume skilled review time

*First-person maintainer account and separate detector study.* curl maintainer Daniel Stenberg described several maintainers spending time investigating low-quality reports. Separately, Liang et al. found that text detectors frequently misclassified English essays written by non-native speakers.

The curl account documents a workflow cost. The detector experiment evaluated prose. Neither supplies a validated score for deciding whether a particular patch is correct. [Daniel Stenberg · Triage costs at curl](https://daniel.haxx.se/blog/2025/07/14/death-by-a-thousand-slops/) · [Liang et al. · Bias in GPT text detectors](https://arxiv.org/abs/2304.02819)

<a id="examples"></a>

## Three worked reviews

These are illustrative change reviews. The fourth example below includes code and an observed local run.

### A retry creates two reservations

A reservation service commits reservation A and loses its response. The client retries the same operation. Both calls look successful in isolation, but a second reservation appears.

Send key K and payload P through the public create endpoint. Stop delivery of the first acknowledgement after commit, repeat K and P, then read the reservations from an independent connection. Also try a fresh key and a conflicting payload for K.

**Expected result**  
For the same tenant and key, both successful responses identify the same reservation and the ledger contains exactly one row. A fresh logical request creates its own row. The conflicting payload follows the documented error contract.

This example covers one effect in one transactional store. If an external service also acts, verify its own idempotency contract or the dispatch-and-consumption protocol. A database uniqueness constraint alone covers only the local row. [AWS Builders’ Library · Idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) · [PostgreSQL · Constraints](https://www.postgresql.org/docs/current/ddl-constraints.html)

[I01](#i01) · [R02](#r02) · [R03](#r03) · [T03](#t03)

### A green mock masks a broken adapter

The mock expects createInvoice(total=1200) and returns an invoice ID. The production adapter serializes that number under total, while the provider contract requires amount_minor.

Point the real adapter at a local HTTP peer that implements the independently reviewed contract. Exercise invoice creation from the public entry point and let the peer reject a missing amount_minor. Keep the existing unit test for domain behavior.

**Expected result**  
The peer receives amount_minor equal to 1200 and the caller receives the returned ID. Temporarily change the field name back to total. The contract test must fail on the rejected payload.

The field names and provider are illustrative. A local peer can drift from a real provider. Pin its contract or periodically run an authorized sandbox conformance check. [Google Testing Blog · Test fidelity](https://testing.googleblog.com/2024/02/increase-test-fidelity-by-avoiding-mocks.html) · [Stryker · Equivalent mutants](https://stryker-mutator.io/docs/mutation-testing-elements/equivalent-mutants/)

[I02](#i02) · [T01](#t01) · [T02](#t02)

### A genuine paper is attached to the wrong claim

Suppose a proposal says, “AGENTS.md makes agents 28.64% more likely to produce a correct fix,” and cites Lulla et al. The citation exists and the number appears in the paper.

Read Table 1 and the metrics section. The 28.64% is a reduction in median elapsed time on the study’s 124 PR-derived tasks. The authors did not run a comprehensive semantic correctness evaluation.

**Expected result**  
A supported sentence is “Median runtime fell from 98.57 to 70.34 seconds on these tasks.” A claim about correctness needs an independently scored success outcome, its denominator and a comparison.

Gloaguen et al. do measure issue resolution in a different setup. Their study belongs in the discussion as separate evidence. Combining its outcome with the first study’s percentage would create a new unsupported result. [Lulla et al. · AGENTS.md and agent efficiency](https://arxiv.org/html/2601.20404v2) · [Gloaguen et al. · Evaluating AGENTS.md](https://arxiv.org/html/2602.11988v3) · [Gao et al. · ALCE citation evaluation](https://aclanthology.org/2023.emnlp-main.398/)

[I04](#i04) · [W01](#w01) · [W02](#w02)

<a id="experiment"></a>

## Two wrong components pass every round trip

Enumerate all 15 labels of length zero through three over A and B. The changed writer reverses payload bytes and its reader reverses them back. Cross-check the reader against an independently encoded, frozen v1 contract. Each input is one label, and each count uses the same denominator. The two changed components agreed on 15/15 labels. The reader preserved only 9/15 old records. After correcting the reader, all 15 old records decoded as specified. The first failing old label was AB, returned as BA. This illustrates [R05](#r05) · [T02](#t02) · [T03](#t03) · [T04](#t04). [Protocol Buffers · Updating a message type](https://protobuf.dev/programming-guides/proto3/#updating) · [Hypothesis · Quickstart](https://hypothesis.readthedocs.io/en/latest/quickstart.html)

Run the following with Python 3. It uses only the standard library.

```python
from itertools import product

labels = ["".join(chars) for size in range(4) for chars in product("AB", repeat=size)]

def v1_bytes(label):
    # Frozen wire contract: one length byte, then ASCII in the original order.
    return bytes([len(label)]) + label.encode("ascii")

def new_writer(label):
    return bytes([len(label)]) + label[::-1].encode("ascii")

def new_reader(record):
    size = record[0]
    assert len(record) == size + 1
    return record[1:].decode("ascii")[::-1]

def corrected_reader(record):
    size = record[0]
    assert len(record) == size + 1
    return record[1:].decode("ascii")

round_trips = sum(new_reader(new_writer(s)) == s for s in labels)
old_records = sum(new_reader(v1_bytes(s)) == s for s in labels)
fixed_records = sum(corrected_reader(v1_bytes(s)) == s for s in labels)
print(f"New writer + new reader: {round_trips}/{len(labels)}")
print(f"Frozen v1 bytes + new reader: {old_records}/{len(labels)}")
print(f"Frozen v1 bytes + corrected reader: {fixed_records}/{len(labels)}")
print(f"First mismatch: v1 AB -> {new_reader(v1_bytes('AB'))}")
assert (round_trips, old_records, fixed_records) == (15, 9, 15)
```

Observed with Python 3.12.10, standard library.

```text
New writer + new reader: 15/15
Frozen v1 bytes + new reader: 9/15
Frozen v1 bytes + corrected reader: 15/15
First mismatch: v1 AB -> BA
```

This is an exhaustive check of an intentionally tiny input set and a single compatibility direction. It does not measure a product, verify malformed inputs, or establish that a real historical writer followed the example grammar. Shipping the corrected reader alongside the reversed writer would create a separate incompatibility.

<a id="scope"></a>

## Scope and reproducibility

- The field guide is an editorial synthesis of original research, maintainer reports, standards guidance, project documentation and versioned public repositories. The 40 entries cover eight families. The matrix counts catalog entries assigned to their first check. The underlying data includes the intervention, passing evidence, sources and tool mappings for each entry.
- The GitHub sample is purposive and code-first. It includes directly named anti-slop tools, generally applicable checks, agent workflows, contribution policies and an iterative benchmark. Tool availability and star counts are time-sensitive. All 24 projects were public and unarchived in the snapshot. The ≥1,000 threshold is an editorial convention for this guide. A star is a property of the whole repository. [GitHub REST metadata](https://docs.github.com/en/rest/repos/repos#get-a-repository)
- The Antithesis review inventories public repositories and defined publication indexes. The PDD Kit review distinguishes the official demonstration, the public planning host and a third-party reconstruction. Each review describes its access and evidence limits. [Antithesis review](antithesis-review.md) · [PDD Kit review](pdd-kit-review.md)
- The workspace contained no application when the research began. The executed compatibility example is a controlled demonstration. Platform results in the two reviews are attributed to their original authors. The guide makes no estimate of production impact, false-positive rates or comparative tool effectiveness.

[Interactive explorer](anti-slop-explorer.html) · [Machine-readable catalog and source URLs](anti-slop-catalog.json) · [Antithesis inventory](antithesis-inventory.json)
