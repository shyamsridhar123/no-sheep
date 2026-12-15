# No-Sheep

A language-agnostic anti-slop framework for AI-assisted software development.

**What could we remove from this change and still meet the requirement?**

Code can work and still add unnecessary maintenance. No-Sheep helps authors and reviewers spot changes that obscure intent, duplicate policy, or add behavior without a current requirement, a supported contract, or a concrete operational need.

## Try it on your next change

1. Give your coding assistant the [agent instructions](no-sheep-agent.md) alongside a specific task. Name the behavior you need and any compatibility constraints.
2. Before editing, find the nearest working example in the repository. Identify where the relevant policy already lives.
3. Write the smallest change that serves the request. Review the diff against the rules below.
4. For each candidate simplification, name the location, cost, smaller alternative, and behavior to preserve. Keep the code when the evidence supports it.

For example, a request to trim a customer name might yield a new normalization service, a factory, and a second copy of the trimming policy. If the existing customer parser already owns normalization, change it there. Keep the adapter if it also translates an external format that callers rely on.

## Rules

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

The [field guide](anti-slop-field-guide.md) explains when each rule applies, its exceptions, and how to simplify safely. The [catalog](anti-slop-catalog.json) contains the structured rules, patterns, examples, and source records.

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

The guide, agent instructions, and explorer are ready for manual use. The first development milestone turns them into a repeatable authoring and review workflow. The [backlog](BACKLOG.md) tracks proposed work and how to tell when each item is complete. The framework's impact on real changes still needs evaluation.
