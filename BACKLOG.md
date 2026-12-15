# No-Sheep backlog

The first release should help a developer or coding agent prevent unnecessary work and simplify a real change. Start with the [agent instructions](no-sheep-agent.md) and [field guide](anti-slop-field-guide.md). The [catalog](anti-slop-catalog.json) holds the rule IDs and examples.

## Starting point

The research baseline includes 40 patterns, 12 rules, three worked reviews, a repository survey, and an interactive explorer. The following work is proposed. P0 defines the first usable release, P1 expands coverage after the pilot, and P2 makes distribution easier. The IDs below stay stable across trackers.

| Milestone | Outcome | Work |
| --- | --- | --- |
| 1 · Prevent | An agent can apply a short brief to an existing repository | NS-101–103 |
| 2 · Simplify | A reviewer can identify and remove avoidable work with context | NS-201–203 |
| 3 · Pilot | Maintainers decide which rules deserve to ship | NS-301–302 |
| 4 · Adapt | Teams can tailor and share the framework | NS-401–404 |

## 1 · Prevent

### NS-101 · P0 · Define the rule contract

Ambiguous rules invite blanket cleanup. Document the catalog fields, evidence needed to apply a rule, and the conditions for leaving code alone.

- [ ] Map each of the 12 rules to its patterns and explain any patterns outside the initial rule set.
- [ ] Provide one avoidable example and one justified exception for each rule, including the cost of applying it incorrectly.
- [ ] Document how to add or retire a rule while preserving existing IDs.

Depends on existing research only.

### NS-102 · P0 · Package the prevention instructions for coding agents

An agent needs guidance at the point it chooses scope, abstractions, and dependencies. Turn the portable instructions into a short, reusable skill.

- [ ] Provide a copyable entry point and a sample invocation that takes a request and repository context.
- [ ] Show how the agent identifies the requested behavior, an existing local solution, and a smaller implementation before editing.
- [ ] Demonstrate a small fix where the agent avoids adding a new extension point or package. Keep routine reasoning out of the generated diff.

Depends on NS-101.

### NS-103 · P0 · Teach the agent to use local conventions

Generic advice can duplicate an existing solution or introduce a second style.

- [ ] Show how to locate comparable call sites, module ownership, and applicable repository instructions.
- [ ] Include examples where local reuse is appropriate and where superficially similar code has a different contract.
- [ ] Explain how to proceed when context is missing or two precedents conflict.

Depends on NS-101. Can proceed alongside NS-102.

## 2 · Simplify

### NS-201 · P0 · Make a contextual diff review usable in one pass

Review comments should point to a concrete maintenance cost in the proposed change.

- [ ] Supply a review prompt taking the request, diff, and relevant surrounding code.
- [ ] Require each finding to name its location, rule, concrete cost, smaller alternative, and behavior to preserve.
- [ ] Show a clean review with zero findings and one where insufficient context warrants a focused question.

Depends on NS-102 and NS-103.

### NS-202 · P0 · Write the first simplification recipes

A diagnosis leaves the author to work out which code can safely go.

- [ ] Cover pass-through layers, duplicate policy, speculative options, redundant validation, and comments that restate code.
- [ ] Pair each before/after diff with its reason, affected callers, and an example where retaining the original is appropriate.
- [ ] Show how to preserve public behavior, failure handling, and existing compatibility requirements in the smaller change.

Depends on NS-101.

### NS-203 · P1 · Collect false positives and tune the rules

A useful adapter, compatibility path, or operational safeguard can look redundant in a narrow diff.

- [ ] Record at least one disputed example from each pilot repository with the maintainer's rationale.
- [ ] Update the affected rule's context or exception and explain the decision in the example.
- [ ] Combine overlapping findings that recommend the same edit.

Depends on NS-301.

## 3 · Pilot

### NS-301 · P0 · Try the framework on representative changes

The worked examples illustrate the approach. Establish how it performs on real tasks.

- [ ] Select at least six shareable tasks across two repositories, including a bug fix, a feature, and a change that already meets the brief cleanly.
- [ ] Compare ordinary and guided attempts with the same task, starting revision, model settings, and time budget. Keep paired diffs and record limitations.
- [ ] Have maintainers review the diffs in shuffled order for requirement coverage, unnecessary work, missed context, and harmful removals. Record disagreement.

Depends on NS-201 and NS-202.

### NS-302 · P0 · Decide what ships in the first release

A rule that generates more review work than it saves needs revision.

- [ ] Publish a per-rule summary of useful suggestions, rejected suggestions and reasons, missed opportunities, and any behavior lost.
- [ ] Record the decision to keep, revise, or defer each rule with examples. Resolve any harmful recommendations before including the affected rule.
- [ ] Update the agent instructions and field guide together and document the scope of the pilot.

Depends on NS-301. Use NS-203 for follow-up cases.

## 4 · Adapt

### NS-401 · P1 · Support repository-specific exceptions

Teams need to express local constraints without maintaining their own copy of every rule.

- [ ] Define a short optional project note keyed by rule ID, affected paths, and a concrete reason.
- [ ] Document precedence with existing project instructions and show the default behavior when no note exists.
- [ ] Demonstrate a justified exception in one module while the same rule still applies elsewhere.

Depends on NS-302.

### NS-402 · P1 · Extend examples across languages

A smaller implementation looks different across languages and frameworks.

- [ ] Choose two languages represented by the pilot and illustrate the same three rules in both.
- [ ] Include idiomatic exceptions and show how the examples use local tooling and existing abstractions.

Depends on NS-301.

### NS-403 · P1 · Make the explorer easy to maintain and navigate

The standalone explorer embeds a copy of the catalog that can drift as rules change.

- [ ] Provide a repeatable way to refresh embedded data from the catalog and document it.
- [ ] Exercise search, filtering, detail navigation, keyboard use, and narrow layouts from the local HTML file.
- [ ] Confirm the displayed rules, exceptions, and references agree with the refreshed catalog.

Depends on NS-101.

### NS-404 · P2 · Publish installation examples and a release bundle

Developers need a short path from discovery to applying the rules in their editor.

- [ ] Document enablement and removal for Codex and Claude Code using a single maintained instruction source.
- [ ] Walk through a first change and a review in a clean checkout on each client.
- [ ] Package the versioned guide, rules, agent instructions, examples, and explorer together with working relative links.

Depends on NS-302, NS-401, and NS-403.

## Scope

The [PDD Kit review](pdd-kit-review.md) informs the prevention brief. [Antithesis](antithesis-review.md) and the [deterministic testing comparison](hydo-openthesis-comparison.md) are background reading. Revisit them only if a real simplification case requires reproducing a specific behavior. Runtime infrastructure and aggregate slop scores are outside the release plan.
