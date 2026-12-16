# No-Sheep repository instructions

Follow [the portable instructions](no-sheep-agent.md), [NS-104](BACKLOG.md#ns-104) and [change control](CONTRIBUTING.md#change-control--v010). Do not edit generated catalog blocks by hand. Run `npm run check:offline` before any intentional refresh. Never infer a release decision from tool success.

For this v0.1.0 series keep changes and review artifacts local until the [release gates](CHANGELOG.md#release-gates) are met. Do not change remote issues, publish, tag or push early. The monitor is advisory; do not invoke it recursively from a review session.

Work from the [developer-tool queue](BACKLOG.md#developer-tool) in dependency order. ADR-001 still owns contributor tooling. [ADR-002](docs/adr/002-developer-tool.md) is a local experiment, not release approval. Use disposable Git repos for CLI tests. Do not send target code to the maintainer monitor or treat a review packet as a verdict. Use local NS IDs until issues are synchronized.
