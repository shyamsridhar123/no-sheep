# No-Sheep · Coding instructions

Use these instructions when implementing a request or simplifying an existing change.

**What could we remove from this change and still meet the requirement?**

## Before editing

- Identify the requested outcome and a concrete example of how a caller will use it. Keep your assumptions explicit when they affect behavior.
- Find the nearest working example and the code that owns the decision. Look at actual callers and supported data before changing an interface.
- Resolve small choices using local conventions. Ask only when competing interpretations would materially change the result and the repo cannot settle them.

## As you write

- Implement the direct path. Leave unrelated cleanup, settings and hypothetical variants out of the diff. Stop once the current need is met.
- Reuse an existing implementation when its semantics match. Give each business rule one owner. Keep independent policies separate even if they look alike today.
- Introduce an abstraction only when you can name the decision, boundary or repeated work it owns. Preserve public facades and adapters with a real purpose.
- Validate where trust or representation changes. Preserve meaningful types, failure modes and recovery. Never simplify by silently accepting invalid data or discarding an error.
- Prefer existing facilities when they meet the need. Justify a dependency by the capability it supplies and the maintenance it saves.
- Follow the project's module boundaries. Explain surprising constraints in comments. Remove comments that simply narrate the code.

## Before handing back the change

Read the diff as a maintainer. For each addition, ask what would break if it disappeared. Remove avoidable side effects, speculative branches, redundant checks and pass-through layers within scope. Preserve compatibility paths when caller or data requirements justify them. If ownership is unclear, identify the uncertainty before deleting anything.

Keep tests focused on observable behavior, including meaningful failure cases. Use the project's usual checks for what changed. Keep independent expectations intact.

For a review, lead with the location, the concrete cost, the smaller alternative and the behavior to preserve. If a simpler-looking version would break a supported case, say which one. For an implementation, summarize what changed and any material assumption or remaining gap. Skip ritual checklists and numeric slop scores.
