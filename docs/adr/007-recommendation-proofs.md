# ADR-007 · Verify the effect of an individual recommendation

**Accepted for [NS-703](../../BACKLOG.md#ns-703).** The maintainer approved the two local comparisons below, not their inputs or results. The separately authorized [ADR-006](006-verus-assess.md) attempt concerns only the production assessment function.

## Context

A valid assessment of supplied observations can still miss a changed error path. The question here is whether applying a recorded recommendation to an actual implementation removes a violation or reduces work under [one frozen contract](../release/0.2.0-quality.md). This is not a study of the brief, a measurement of reviewer accuracy or a CLI feature.

## Decision

Limit the first comparison to two owner-selected, non-demo Rust changes that admit direct source verification: an effect or error correction, and the removal of a repeated pure traversal. Use a local, owner-pinned verifier outside CI. Do not accept a transcribed implementation, a proof of a surrogate model, an assumed caller precondition or a cost counter that changes the executable. Stop if the verifier cannot check either production body as written.

1. The requirement owner freezes the common base, original patch, observable behavior, permitted assumptions, cost semantics and bounds before review. The reviewer records the recommendation before the revised patch is available. The owner then pins the revision pair and checks that only the recommendation separates them.
2. Prove both executions against the same specification. For a correction, require no new violation and an explicit repaired witness. For reuse, prove that the original and simplified callers meet the contract, including error behavior, and discharge purity, aliasing and cost obligations at the call site. Count visits, not source lines. Check that the domain includes an empty input and a reachable strict gain.
3. Mechanically compare both executable bodies after erasing proof annotations. Reject assumptions introduced to close a goal, unchecked callees outside the frozen trust boundary, missing obligations, or an altered toolchain. Execute only the approved verifier, not the submitted code. No automatic retries or model calls.
4. An independent reviewer replays the proofs and negative controls. Preserve failures and limitations privately. Attach an approved statement only to its exact revisions, contract and proof. Changing any of them requires fresh evidence.

## Alternatives and consequences

Testing the order example is cheaper but covers only selected traces. A general proof of a rewrite without checking its premises in each caller does not cover that caller. Restricting the first proof to supported Rust may yield no eligible result; it says nothing about other languages or developer productivity.

## Verification and rollback

A changed exception must refute preservation. Repeating the original traversal must destroy the strict cost witness. A stateful traversal must fail the reuse premise. A parse error or timeout proves none of these. Reject replay on different source even if the example outputs match. If the work stops, retain the private attempt and withdraw unsupported claims. No migration, release permission, hosted check or change to `gate --proof` follows from this decision.
