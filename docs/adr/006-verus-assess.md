# ADR-006 · AI-generated Verus proofs for `gate::assess`

**Accepted · December 18, 2026.** The maintainer approved [NS-516](../../BACKLOG.md#ns-516) for one local proof of concept only. Acceptance does not freeze the inputs, authorize model disclosure or approve a proof. [Change control](../../CONTRIBUTING.md#change-control--v010) still applies.

## Context

Can a maintainer check that the [NS-512 gate](../../CONTRIBUTING.md#pdd-gate) rejects incomplete evidence without trusting a second implementation? At `e64774d`, [the caller](https://github.com/shyamsridhar123/no-sheep/blob/e64774dac455e8d22667e0bb4f3fa619841eefd0/src/gate.rs#L372-L392) propagates errors from [`assess`](https://github.com/shyamsridhar123/no-sheep/blob/e64774dac455e8d22667e0bb4f3fa619841eefd0/src/gate.rs#L254-L318) but also checks accumulated blockers. A missing observation can add `missing_check` and still return `Ok(())`. Proving only the return value would miss that failure.

## Decision

Borrow [PDD Kit's distinction between intent and proof](../../pdd-kit-review.md#follow-a-requirement-into-production). The change selects the code. The requirement owner freezes the contract independently of the patch. AI supplies proof steps. Verus checks them against the production function. The Rust `Proof` argument is **data being assessed**, not the formal proof.

### Contract to freeze

Assume the plan satisfies [`read_plan`](https://github.com/shyamsridhar123/no-sheep/blob/e64774dac455e8d22667e0bb4f3fa619841eefd0/src/gate.rs#L82-L121) and the probe count is in `0..=MAX_PROBES`. For arbitrary typed evidence in any order and any initial blockers, prove the following on return:

1. Existing blockers remain an unchanged prefix, even on early error. Unknown check IDs, probe indices outside `0..count`, repeated observation IDs or duplicate `(probe, check)` pairs return `Err`. Otherwise the result is `Ok(())`.
2. `assess` returns `Ok(())` **without adding blockers if and only if** all three conditions hold:
   - Observations cover exactly the planned check IDs, once each. Each `before` matches the planned baseline and each `after` matches `expected`, including preserved behavior.
   - Reductions cover exactly the pairs of probe indices and planned check IDs, once each. Zero probes require an empty reduction list.
   - For **each** probe at least one result differs from `expected`. **Every** difference equals that check's baseline or its explicitly declared `counterexample`.

Do not assume well-formed evidence. The reverse implication rules out an implementation that always blocks. This claim excludes parsing, Git selection, probe generation, reviewer decisions, diagnostic wording, termination and whether measurements reflect application behavior.

### Local experiment

1. **Check feasibility first.** The owner pins the commit, dependencies, contract, library assumptions, Verus toolchain, solver, flags, limits and controls outside the author's reach. Use a disposable, offline repository with no credentials. Run only trusted verification tools, never target code, tests, build scripts, patch-supplied procedural macros or model-supplied commands. If `HashMap`, `HashSet`, iterators or `serde_json` prevent checking the real body, report **unsupported** with the exact obstacle and stop.
2. **Generate proof only.** Run outside CI with explicit permission for each model invocation and its inputs. Give the model the selected source, types, caller and frozen obligations. Allow proof assertions, loop invariants and lemmas, with at most one proof-only revision from verifier diagnostics. Reject stronger preconditions, weaker conclusions, new axioms, `assume`, `admit`, unchecked bodies (including `external_body` on `assess`) or changes to verifier options.
3. **Verify independently.** After erasing proof additions, mechanically compare the executable signature and body with the pinned Git source. Check that types, bindings and the call from `Gate::run` are unchanged. The owner runs pinned Verus and requires a clean exit with every frozen obligation checked on `assess`, not just on helper lemmas. Changed inputs invalidate the result.

## Verification

Use the [zero-probe](../../tests/review/gate.rs#L47-L52) and [two-probe](../../tests/review/gate.rs#L427-L453) examples as static witnesses, not tests to execute. The total changes from `3.5` to `$3.50`; history stays `[42]`. In the two reductions, one restores the old total and the other loses history (`[]`) as explicitly predicted. Check empty and pre-populated blocker lists.

In separate scratch copies, change one decision at a time. Keep the contract and proof fixed. Require each mutant to fail at its intended obligation, not just fail to compile.

| Mutant | Distinguishing input |
| --- | --- |
| Treat an invalid index as an ordinary blocker | Supply probe 0 with zero probes. Expect `Err`, not `Ok`. |
| Ignore missing observations | Omit the history observation with zero probes. |
| Accept a regression | Change candidate history from `[42]` to `[]`. |
| Skip the coverage check | Drop the second probe's total row but retain its predicted history loss. |
| Allow an unexplained difference | For the same probe, restore the old total but report `crash` for history. |
| Ignore a redundant edit | Let one complete probe meet every check while another fails as predicted. |
| Always append a blocker | Supply the complete valid zero-probe case. |

For independent maintainer review, keep a private record of the commit, source, contract and proof digests, assumptions, model attempts, tool versions, verifier command and results by obligation and control. Record generation, verification and review time separately.

Report **proved** only for the checked original with all controls behaving as predicted. **Refuted** requires a checked counterexample. Missing proof, timeout, tool failure or a surviving mutant leaves the claim **unproven**, not refuted.

## Alternatives and consequences

Examples alone cover selected inputs. A rewritten Verus model could pass while `assess` is wrong. A proof of this function cannot establish that the measurements are genuine or that the patch is minimal. A shared production kernel would change shipped code and needs a separate decision. This narrower experiment may stop at unsupported Rust; report that cost rather than weakening the claim.

## Migration and rollback

No migration. Keep the CLI, `--proof` format, tests, [protected runner](004-protected-pdd-enforcement.md), CI and [release gates](../../CHANGELOG.md#release-gates) unchanged. Do not make Verus a contributor dependency. To stop, retire the disposable workspace and retain private evidence. No result approves a change, activates [NS-515](../../BACKLOG.md#ns-515) or authorizes release.
