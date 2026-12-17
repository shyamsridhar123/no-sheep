# No-Sheep repository instructions

Follow [the portable instructions](no-sheep-agent.md), [NS-104](BACKLOG.md#ns-104) and [change control](CONTRIBUTING.md#change-control--v010). Do not edit generated catalog blocks by hand. Run `npm run check:offline` before any intentional refresh. Never infer a release decision from tool success.

The maintainer authorized a checked development push of `codex/v0.1.0` through NS-511, including read-only PR checks and development packaging. Model-assisted product review must be explicitly enabled per invocation outside CI. Keep review artifacts local. Do not change remote issues, merge, publish or tag. The [release gates](CHANGELOG.md#release-gates) still apply. The monitor is advisory; do not invoke it recursively from a review session.

Work from the [developer-tool queue](BACKLOG.md#developer-tool) in dependency order. ADR-001 still owns contributor tooling. [ADR-002](docs/adr/002-developer-tool.md) is accepted for implementation, not release approval. [ADR-003](docs/adr/003-experimental-agent-review.md) is accepted only for one experimental v0.1.0 comparison. Freeze new inputs and check prerequisites before launch. Keep attempts, keys, measurements and locked reviews private. Neither pilot agents nor monitors can approve evidence or a release. Use disposable Git repos for CLI tests. Do not send target code to the maintainer monitor or treat a review packet as a verdict. Use local NS IDs until issues are synchronized.

[ADR-004](docs/adr/004-protected-pdd-enforcement.md) permits local validation of protected PDD enforcement in disposable repositories. The NS-512 gate checks supplied measurements, not their origin. Do not enable hosted execution or change branch settings without separate authorization.
