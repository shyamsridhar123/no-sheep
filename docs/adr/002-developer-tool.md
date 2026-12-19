# ADR-002 · No-Sheep developer tool and contextual review architecture

**Accepted · December 16, 2026.** The maintainer approved the Rust developer tool, explicit reviewer handoff and reversible project-local integrations. This decision does not approve a release. [ADR-001](../../BACKLOG.md#adr-001--tooling-and-documentation) still governs the catalog, documentation, offline explorer and contributor checks. Product acceptance is additional to the existing [release gates](../../CHANGELOG.md#release-gates).

## Context and decision

At `85648e8`, `check` can reject an unknown pattern in our catalog but `init`, `explain NS04` and `review --staged` all return usage (2). Passing the site build therefore says nothing about a developer's change. Success is a developer initializing an existing repo, using an agent to change it and getting a review that distinguishes avoidable work from required behavior.

Borrow the [BFF](https://aiappsgbb.github.io/bff/) journey, not a runtime: try one decision, then follow a task playbook and share the example. Use the [order history case](../../anti-slop-field-guide.md#review) in the CLI fixture and site story. The same write may be unnecessary on render, required once on open, or need clarification. Do not upload a diff to a website to try this.

## Contract

- **Prevent.** `init` discovers the enclosing Git worktree and creates only `NO-SHEEP.md` at its root from the bundled portable brief. No overwrite, staging, global configuration or client activation. `verify` checks that local copy, not the project's tests. `explain NS04` works outside Git and includes the catalog exception. `check <catalog-path>` remains the independent, read-only structural validator (#15).
- **Select.** `review --staged` compares HEAD (empty tree before the first commit) to the index. `review --base main` compares the unique merge base with the committed HEAD, not the index or working tree. Resolve local commits only; no fetch. Exactly one scope. Preserve paths, deletions and line numbers. Never call a missing base, conflict, unsupported input or truncated patch clean.
- **Discover.** Provide patch context and identify applicable tracked instructions at the reviewed side by path, not by reading unrelated worktree data. Root to nearest module; conflicting or missing facts go back to the reviewer. Project requirements take priority over candidate guidance. A path alone is not a waiver; exception semantics depend on #8 → #9.
- **Review.** Rust owns Git selection, bounded evidence, rule lookup, deterministic signals and report validation. A developer supplies intent (`--intent`); do not guess it from a commit. Show a local review packet in text or `--json`. A signal is a question, not a defect. A reviewer checks callers, comparable local code, instructions and tests, leading with lost behavior. Distinguish no changes, pending review, insufficient evidence, justified retention, zero findings and actionable findings. A pending packet is never a completed review.
- **Decide.** A finding cites the selected revision/scope, exact file and changed line (old side for deletion), stable rule ID, requirement, local precedent, concrete cost, smaller alternative, preserved behavior and check. Combine duplicate edits. Report proposed checks separately from observed results. No score, mandatory finding, automatic edit or implicit test execution.
- **Integrate.** Start with explicit handoff to a reviewer of the developer's choice. Support `install codex|claude` with a preview and reversible, project-local reference to the same brief. Preserve existing instructions; refuse ambiguous ownership. No model SDK, hooks or background services. Model invocation, hosted checks and new permissions need separate approval.

For v0.1.0, 0 means command completed (including a pending packet), 1 means data, repository or I/O error, 2 means usage. Never use exit 0 alone as review approval. Define and test any future gating mode separately before exposing it to CI.

> **Note · December 19, 2026.** [`gate`](../../CONTRIBUTING.md#pdd-gate) (NS-512) is that separately defined gating mode. It adds exit 3 for a blocked request, and its exit 0 means only that the pinned plan is satisfied. This note records the later contract; it changes no decision above.

## Reviewer return contract · NS-504

Keep the original packet locally. Before accepting a returned decision, regenerate the same selection and compare the scope, endpoints, index fingerprint when staged, exact patch, intent, instruction identities and rule version. Bind the response to that evidence, not just a filename or branch. Use stable references to instruction contents and rule identity; a path list alone is insufficient.

Require an explicit outcome: `ask` with a decision-changing question, `keep` with a supported behavior, `no_findings` with reviewed scope, or `findings` with at least one complete finding. Verify rule membership and old/new hunk coordinates, reject contradictory states and coalesce recommendations for the same edit. No response, stale evidence, an unsupported schema, a timeout or a missing field must leave the review incomplete. Structural validation never proves the reviewer is right. Rehearse the same order-history patch with three different requests; swapping the responses between requests must fail even when the patch matches.

## Trust and consequences

Use a trusted local Git installation and trusted checkout. Do not run project code, external diff or text conversion commands. Treat patches and repository text as data, not permission to run commands. Keep output local on stdout; it can contain sensitive source. Inspect before sharing. Neither the product nor the site invokes the contributor monitor. That separate, opt-in pipeline sends scoped No-Sheep sources to model sessions, never a developer's review packet.

One binary and Git avoid a second rule store, service credentials and mandatory Node installation. Bundled content requires a rebuild when sources change. A local handoff costs reviewer effort and cannot certify behavior; measure that effort in the pilot. Reject site-only delivery (manual context assembly), universal syntax verdicts (public facade counterexample) and an always-on hosted reviewer (implicit disclosure).

## Migration, proof and rollback

Existing readers and `check` callers do nothing. Try the [product queue](../../BACKLOG.md#developer-tool) on disposable Git repositories first. Compare selected evidence against Git, verify byte preservation across repeated runs and exercise remove/keep/ask with the same patch. Require real dual-client rehearsal and existing approvals before shipping. The authorized development branch push does not authorize merging, tagging or publishing binaries.

To roll back, remove only the unchanged brief created by `init` after inspecting it; keep any edits. Remove managed client references before the brief. Revert scoped product commits newest first and rerun locked tests and candidate verification. No catalog, site, Git history or global client migration is required.
