# Antithesis: public work review for No-Sheep

**Can Antithesis expose a meaningful defect in a generated patch or its tests?** The clearest application is a change that can lose, duplicate or corrupt durable state when an operation is interrupted. Exercise the interruption, record that it occurred, and read the resulting state independently. A later section applies this to a reservation retried after commit.

The December 13, 2026 Central-time snapshot covers 329 core records, 78 additional channel uploads and six Copenhagen agenda sessions. Forty-five core items received extended review. The inventory includes author and speaker attribution, forks and upstream projects, edition links, review depth, and the original index checks. The workspace contained no application code at review time. The proposed evaluation therefore uses an illustrative workload. [Item-level inventory](antithesis-inventory.json) · [Interactive explorer](anti-slop-explorer.html)

---

## 1. Bottom line

1. **Several checks work in local development.** Antithesis documents these techniques for workloads and assertions.
   - Declarative **properties** in four kinds: always, always-or-unreachable, reachable/unreachable, and sometimes.
   - **Sometimes assertions** that record whether a test reached a particular situation, such as a retry after the first commit.
   - **Workloads** built from composable test commands instead of scripted step sequences.
   - **Brown M&Ms** (deliberately planted known bugs) and **mutation testing** to show a suite can fail at all.
   - **Statistical "fixed?" reasoning** for rare bugs.

   Sources: [assertions](https://antithesis.com/docs/product/writing_tests/assertions/), [sometimes assertions](https://antithesis.com/docs/best_practices/sometimes_assertions/), [test commands](https://antithesis.com/docs/product/writing_tests/test_templates/test_composer_reference/), [is Antithesis working?](https://antithesis.com/docs/best_practices/is_antithesis_working/), [mutation testing](https://antithesis.com/blog/2026/mutation-testing/), [findability](https://antithesis.com/blog/2025/findability/).
2. **Hegel and Bombadil run locally. The simulator is hosted.**
   - **Public source:** the SDKs (MIT), the CLI `snouty` (Apache-2.0), CI actions, agent plugin and skills (Apache-2.0), Bombadil (UI property testing, MIT), Hegel (property-based testing libraries, MIT, in the separate `hegeldev` org), and many example workloads. Licences vary: 19 of the org's 50 non-fork repos have no licence GitHub can detect.
   - **Hosted only:** the deterministic hypervisor, fault injector, guided exploration, multiverse (time-travel) debugging, triage reports and findings history.
   - **Outside Antithesis:** the SDKs turn into no-ops, local JSON logs, or standard-library shims ([SDK runtime modes](https://antithesis.com/docs/reference/sdk/)).
3. **Replay preserves a failing history.** Each run explores a sample of histories. The platform uses statistical evidence to classify a finding as resolved ([findings](https://antithesis.com/docs/product/understanding_test_results/reports/findings/), [is Antithesis working?](https://antithesis.com/docs/best_practices/is_antithesis_working/)).
4. **Antithesis fits a narrow target.** The vendor says it is "primarily used for fault-tolerance testing of stateful distributed systems" and points application-logic testing to Hegel and UI testing to Bombadil ([prerequisites](https://antithesis.com/docs/faq/prerequisites/)). Requirements:
   - x86-64 Linux containers, Docker Compose or Kubernetes, no internet inside the simulation, no nested virtualization.
   - A paid tenant: Teams (beta) is US$2,999/month for 2,400 compute hours ([pricing](https://antithesis.com/pricing/)).
5. **The available evidence has three distinct sources.**
   - **Vendor-authored or vendor-hosted** (all 118 antithesis.com publications, including customer stories and the one "Report").
   - **Third-party records:** upstream issue trackers and upstream-maintained integrations such as [etcd's `tests/antithesis`](https://github.com/etcd-io/etcd/tree/main/tests/antithesis).
   - **Comparative or peer-reviewed evaluation of Antithesis itself:** none found within this bounded search.
6. **Agent-generated tests have a weak point.** The vendor's own AI work shows it:
   - Agent-inferred properties needed mutation testing; 2 of 13 could not be falsified ([mutation testing](https://antithesis.com/blog/2026/mutation-testing/)).
   - The formal Raft artifacts are labelled "almost entirely AI-generated", with proofs that cover the model, not the code ([etcd-raft-formalized](https://github.com/antithesishq/etcd-raft-formalized)).

   For a consequential requirement, try one plausible wrong implementation and check whether the intended assertion fails.

---

## 2. Coverage and method

### 2.1 What was enumerated

| Universe | Method | Count | Cross-check |
|---|---|---|---|
| GitHub org `antithesishq` | `GET /orgs/antithesishq/repos?type=all`, once at 100/page (1 page) and once at 30/page following `Link: rel="next"` (30+30+15) | **75 repos**: 50 non-fork, 25 forks, **0 archived**, 0 templates, all public | Equals `public_repos=75` from `GET /orgs/antithesishq`; the two paginations give identical name sets |
| Fork parents | Each fork's GitHub page (`data-testid="fork-parent"`) | 25/25 resolved | Network root recorded |
| Fork divergence | `GET /repos/antithesishq/{fork}/compare/{parent}:{branch}...antithesishq:{branch}` | 10 forks ahead of parent, 12 strictly behind, 3 identical | Default branches only |
| Repo content | READMEs via raw.githubusercontent.com | 72/75 have a root README; `.github` uses `profile/README.md`; 2 have none (`S3-Compatible-Workload`, `speedrun-cadence`) | Directory listings checked for the two |
| Official publication index | Every card on [/learn/](https://antithesis.com/learn/) | **123**: Blog 60, Podcast 23, Bug Bash talks 22, Customer stories 9, Other talks 6, Reports 1, Resources 1, Newsletter 1 | 118 internal URLs all in [sitemap-0.xml](https://antithesis.com/sitemap-0.xml); 5 external (4 YouTube, 1 Core Memory) |
| Blog | [sitemap](https://antithesis.com/sitemap-index.xml) vs [RSS](https://antithesis.com/blog/rss.xml) vs /learn/ | 71 = 71 = 71 | 60 "Blog" + 9 "Customer stories" + 1 "Reports" + 1 "Other talks" live under `/blog/` |
| Sitemap publication-prefix URLs | `/blog/`, `/bugbash/`, `/resources/` | 123 = 118 indexed + 5 Bug Bash event pages | Event pages are recorded as supporting pages, not publications |
| Official video channel | Enumerated both pages of the public uploads playlist | **128 videos** (100 + 28) | 50 exact video IDs already occur in Learn. The remaining 78 have separate records. [Uploads playlist](https://www.youtube.com/playlist?list=UUz4hzKOYqRA9tBrvbw_fQjg) |
| BugBash audio | Enumerated the publisher's RSS feed by episode GUID | **29 episodes** | All 29 have corresponding uploads. 23 also match a Learn episode. [Publisher feed](https://anchor.fm/s/1068d6eac/podcast/rss) |
| Bug Bash Europe technical sessions | Followed the six individually linked titles on the September 30, 2026 Copenhagen agenda | **6 session listings** | Breaks and social events are excluded. [Official agenda](https://antithesis.com/bugbash/europe/2026/?tab=agenda) |
| Documentation and technical writing | Sitemap `/docs/` vs [/docs/llms.txt](https://antithesis.com/docs/llms.txt) | **127 pages** (13 "General reliability resources") | All 127 appear in llms.txt; llms.txt has 144 entries, and **17 of them return 404** |
| Authors | 45 `/author/` pages plus the byline on each page | 45 authors: 35 staff role lines, 4 customer, 2 external guests, 1 external collaborator, 1 research fellow, 1 unverified "Contributor", 1 office dog | — |
| Pages fetched | All 306 non-legal sitemap pages | 306 × HTTP 200 | `<link rel=canonical>` matched the path on every page |

The core inventory passed all 11 checks recorded in `verification`. The cross-checks cover the following.
- counts and paginations reconcile;
- sitemap = RSS = /learn/ for the blog;
- sitemap minus /learn/ is exactly the 5 event pages;
- every docs page is in llms.txt;
- 144 llms.txt entries, 17 dead;
- item URLs and IDs are unique;
- every item has a URL, source, topic and relevance.

### 2.2 Deduplication and canonical URLs
- The 329 core records use one canonical URL per item. Matching video IDs and podcast GUIDs attach additional editions to an existing record. The explorer presents 413 distinct listings across these indexes (329 + 78 + 6). Similar titles alone do not establish that two talks are the same recording. Learn dates come from its cards and underlying pages.
- `/blog/2026/keeping-cloud-afloat/` is filed under "Other talks" but lives under `/blog/`. It appears once.
- These redirects are recorded as aliases, not items:
  - `/blog/` → `/learn/`
  - `/bugbash/` → `/bugbash/dc/2027/`
  - `/bugbash/podcast/`, `/bugbash/talks/`, `/resources/` → `/learn/?category=…`
  - `/solutions/case_studies/` (still linked from the org profile) → `/learn/?category=Customer+stories`
- There is **no official research-paper index**: `/research/`, `/papers/`, `/case_studies/` and `/customers/` all return 404.

### 2.3 How authorship and provenance were classified

**Repositories:**
- **antithesis_authored** (46) is the inventory label for an org-hosted non-fork with no identified upstream source. This describes repository provenance. Individual commit authorship was sampled in 12 repositories.
- **upstream_derived_copy_with_antithesis_additions** (3). Not GitHub forks, but they carry upstream history: `etcd-raft-formalized`, `hashicorp-raft-formalized`, `hashicorp-raft-poc`. Their contributor lists are the upstream maintainers.
- **antithesis_authored_from_upstream_sample** (1): `orleans-bank-test`.
- **upstream_fork** (24): forks of other projects.
- **in_org_fork** (1): `guided-walkthrough`, forked from `hands-on-tutorial-1`.

**Publications**, from author role lines and named speakers:

| Class | Count |
|---|---|
| antithesis_authored | 63 |
| antithesis_with_external_coauthor | 3 (Colin Percival, Mysten Labs' Mark Logan, etcd maintainer Marek Siarkowicz) |
| customer_authored_vendor_hosted | 3 (MongoDB alumnus, Formance, Readyset) |
| guest_authored_vendor_hosted | 2 (one Datadog engineer; one "Contributor" of unverified affiliation) |
| antithesis_unattributed | 2 (Ethereum merge case study; newsletter) |
| vendor_hosted_external_speaker | 37 |
| vendor_hosted_antithesis_speaker | 5 |
| vendor_hosted_mixed_speakers | 2 |
| vendor_hosted_speaker_unnamed | 1 |
| antithesis_speaker_external_venue | 4 (videos on the vendor's YouTube channel) |
| third_party_media_interview | 1 (Core Memory) |

There are 39 distinct external speakers and guests.

**Every antithesis.com item is vendor-published.** That includes customer-authored stories and external speakers' talks, so none of them counts as an independent evaluation.

### 2.4 External items (bounded, individually verified)
| Item | Provenance | Status |
|---|---|---|
| [POPL 2027 FPBT: "Hegel: Universal Property-Based Testing"](https://popl27.sigplan.org/details/fpbt-2027-papers/6/Hegel-Universal-Property-Based-Testing) | Five authors listed as Antithesis, plus Liam DeVoe listed as Northeastern. Session Tue 12 Jan 2027, program marked tentative | Verified on the program page. Talk not yet given |
| [UMD PL Reading Group: "Specifications are about to rule software"](https://talks.cs.umd.edu/talks/4489) | Liam DeVoe, listed as Antithesis, 2026-02-05 | Verified listing (abstract only) |
| [Hypothesis Corpus 2026](https://huggingface.co/datasets/HypothesisWorks/Hypothesis-Corpus-2026) and [post](https://hypothesis.works/articles/hypothesis-corpus/) | Hypothesis project / Liam DeVoe. **No corporate sponsorship claimed** | Context only; not Antithesis output |
| [OSDI '26 kSTEP](https://www.usenix.org/conference/osdi26/presentation/cao) | UW–Madison and Purdue authors; deterministic testing of Linux CPU scheduler bugs | Independent academic work. Does **not** mention or evaluate Antithesis |

### 2.5 Coverage outside the main site

The uploads playlist exposes titles and runtimes for all 128 public entries. The channel's latest-entry feed also provided timestamps for 15. The publisher's audio feed supplied dates, durations and links for all 29 episodes. These recordings were reviewed at the metadata level. A speaker's talk hosted by Antithesis and a podcast episode distributed by Antithesis retain their original attribution. [Video channel](https://www.youtube.com/playlist?list=UUz4hzKOYqRA9tBrvbw_fQjg) · [BugBash audio feed](https://anchor.fm/s/1068d6eac/podcast/rss)

One October 7 episode brings Microsoft Research’s Jay Lorch and Chris Hawblitzel together with Antithesis engineer Shuxian Wang to discuss applying proofs to existing Rust code. Its connection to PDD Kit is the verifier and the problem of translating existing behavior into specifications. On the September 30 Copenhagen agenda, William Schor's Netflix session offers a question a reviewer can apply immediately: would the same test still describe the right behavior if the implementation changed? [Verus discussion](https://podcasters.spotify.com/pod/show/antithesis1/episodes/Retrofitting-Proofs-onto-Existing-Rust-Codebases-e3q34ac) · [Copenhagen agenda](https://antithesis.com/bugbash/europe/2026/?tab=agenda) · [PDD Kit review](pdd-kit-review.md)

The public indexes define the scope of this inventory. Private repositories, tenant logs, social posts, Discord, legal pages, job announcements and generated SDK reference pages sit outside it. The separate `hegeldev` organization is identified as related work. Staff publication lists at other institutions and unindexed talks may contain additional material.

---

## 3. What the inventory contains

### 3.1 Repositories (75)

| Group | Repos | Notes |
|---|---|---|
| SDKs (7) | `antithesis-sdk-{go,rust,python,java,cpp,net,typescript}` | MIT. Assert, random and lifecycle APIs; Go/Python/Rust/.NET also catalog assertions. **The TypeScript README says "Under development."** |
| Instrumentation (2) | `antithesis-instrumentation-rust`, `antithesis_stub` | The stub `libvoidstar.so` lets instrumented binaries run outside Antithesis. The Rust shim deliberately fails builds on non-Linux targets instead of silently building nothing |
| Clients and CI (5) | `snouty` (CLI), `antithesis-trigger-action`, `antithesis-triage-action` (v0.1 prototype, LLM triage), `antithesis-tui`, `.github` | All need a tenant except `snouty validate` |
| Agent tooling (2) | `antithesis-plugin` (Apache-2.0), `antithesis-skills` (Apache-2.0, 317★) | Write workloads, launch, triage and root-cause. Includes the mutation-testing skill |
| UI testing (4) | `bombadil` (3,938★, MIT), `bombadil-action`, `bombadil-drivers`, `bombadil-zoo` | Fully local or CI; usable without Antithesis |
| Reference systems and workloads (22) | `glitch-grid`, `etcd-test-composer`, `examples`, `workloads-for-kv-datastores`, `workloads-for-message-queues`, `kafka-workload`, `postgres-workload`, `S3-Compatible-Workload`, `orleans-bank-test`, `dgraph`, `valthree`, `aardvark-arena`, `demo-data-streaming`, `hands-on-tutorial-1`, `etcd_demo`, `weaviate_demo`, `rand-tree-search`, `whisper`, `otel-datagen`, `otel-lgtm`, `speedrun-cadence`, `speedrun-polkadot` | Property-catalog reference implementations and demos |
| Formal methods + DST (3) | `etcd-raft-formalized`, `hashicorp-raft-formalized`, `hashicorp-raft-poc` | Upstream-derived copies |
| Internal and incidental (5) | `madness`, `fluke`, `eleventy-plugin-mdlite`, `snouty-badge`, `snouty-badge-tufty` | Not about testing |
| Forks (25) | 24 upstream projects plus 1 in-org fork | 10 have commits ahead of their parent; authorship of those commits was not inspected. Antithesis work also lives on **non-default branches** (`rqlite-demo:antithesis-skills`, `sqlite:3.51.x-instrumented`) that the default-branch compare cannot see |

Licenses on the 50 non-fork repos: MIT 21, Apache-2.0 6, MPL-2.0 2, BSD-3-Clause 1, NOASSERTION 1, **none detected 19**. Several useful workload repos have no license, which matters before anyone copies code from them.

### 3.2 Publications (123, 2024-02-13 → 2026-12-07)
By year: 2024: 22, 2025: 45, 2026: 56. Agent and AI themes dominate 2026: the plugin, skills, time-traveling agents, mutation testing, and formal models made with AI. Relevance to No-Sheep: 13 high, 40 medium, 57 low, 13 none. High and curated levels were set item by item; the rest come from /learn/ topic tags and are marked as heuristic in the JSON.

### 3.3 Documentation (127)
Reference 47, Product 31, General reliability resources 13, Other 10, then Setup, Best practices, Configuration, Workflows, AI, FAQ, Introduction and Release notes. Docs pages carry no per-page dates. The release notes run from 2023-12-20 to 2026-12-09 (53 dated entries).

---

## 4. Deep assessment

### 4.1 Properties and assertions
**What exists** ([assertions](https://antithesis.com/docs/product/writing_tests/assertions/), [define properties](https://antithesis.com/docs/reference/sdk/define_test_properties/), [default properties](https://antithesis.com/docs/reference/default_properties/)):
- **Four assertion kinds:**
  - `always`: one false evaluation fails it, and by its type definition it must also be reached.
  - `alwaysOrUnreachable`: never reaching it counts as a pass.
  - `reachable` / `unreachable`.
  - `sometimes`: must be true at least once per run.
- **Properties aggregate by message string.** One property per unique message. Renaming a message loses its history. Moving an assertion keeps it.
- **Failed assertions do not exit the program**, so the same build can run in test and production, and the platform may escalate a failure into a more severe bug.
- **Default properties** are checked on every run. They include setup checks (images are amd64; at least one image built within the last 72 hours; software was instrumented; the fault injector started), correctness (no unexpected crashes or container exits), and test-template health (every command started and completed at least once, zero exit codes). Language-specific panic, data-race and exception properties exist for Go, Rust and Java, but are **off by default** and enabled by a forward-deployed engineer.

**Why this matters for No-Sheep:**
- **Against vacuous or brittle tests:** sometimes assertions measure situations, not lines. The docs put it this way: coverage is `assertSometimes(true)` on every line, which is both too coarse and too noisy ([sometimes assertions](https://antithesis.com/docs/best_practices/sometimes_assertions/)). Requiring that rare situations (a failover, a retry after an ambiguous timeout) are *proven reached* blocks the most common silent failure of generated tests: they pass because they never exercise the hard case.
- **Against unreproducible claims:** each assertion becomes a named, cataloged property with a run history. The catalog is generated locally (`python -m antithesis.catalog`; the Rust and Go catalogs/instrumentor), so the *list of claims* can be reviewed in code review even without a tenant.

**Pitfalls to encode in No-Sheep rules:**
- Treat property messages as stable IDs, because renames reset history.
- Pair every `alwaysOrUnreachable` with a `reachable` or `sometimes`, or it can pass vacuously. The docs' wording on zero-encounter `always` is awkward, so make reachability explicit.
- Defaults (crashes, exit codes) catch only loud failures. Silent wrong answers need domain properties.

### 4.2 Deterministic simulation and replay
**Mechanism** (vendor description, [deterministic hypervisor](https://antithesis.com/blog/deterministic_hypervisor/), [environment](https://antithesis.com/docs/configuration/the_antithesis_environment/)):
- A deterministic fork of FreeBSD's bhyve (the "Determinator") runs the whole containerized system inside one VM.
- Inputs enter through a hypercall channel, and those input points become branch points of a tree of timelines (the "multiverse").
- **Each VM runs on one physical core**; parallelism comes from running many VMs. Guest concurrency comes from the guest scheduler that Antithesis controls, plus thread-pause fault injection.
- `/dev/random` and `/dev/urandom` are replaced with platform entropy. Runtime-seeded PRNGs are an anti-pattern: draw from the SDK or reseed.
- The environment is a simulated Skylake-class x86-64 CPU, 10 GB of memory, a Linux 6.x kernel, and no network outside the simulation.

**What replay gives you:**
- A bit-for-bit reproduction of a failing timeline.
- [Multiverse debugging](https://antithesis.com/docs/product/debugging/simple_mvd/): shell into the moment of failure, branch, run commands.
- [Causality analysis](https://antithesis.com/blog/2026/causality_analysis/): when did the bug become inevitable.
- The vendor's anecdotes of agents using this as a feedback loop ([time-traveling agents](https://antithesis.com/blog/2026/time-traveling-agents/)).

**Limits:**
- Replay exists inside the vendor's tenant. A finding is reproducible by anyone with access to that tenant, not by a third party with a laptop.
- Determinism covers only what is inside the box. External services must be containerized or mocked ([dependencies](https://antithesis.com/docs/reference/dependencies/)), and a mock's fidelity becomes part of the claim.
- **My inference, not tested:** because each VM uses one physical core, hardware memory-ordering races beyond what scheduling can interleave are outside the model. ARM and other architectures are not supported at all ([prerequisites](https://antithesis.com/docs/faq/prerequisites/)).
- Determinism does **not** make *exploration* repeatable across runs. The mutation-testing post records one mutant failing without being credited, then not failing at all ("no clear reason why the earlier collateral catch didn't repeat"), then being caught on a third run ([mutation testing](https://antithesis.com/blog/2026/mutation-testing/)).

### 4.3 Workloads and fault scenarios
- **Workloads are test templates:** executables in `/opt/antithesis/test/v1/<template>/` whose filename prefix sets scheduling. The prefixes are `first_`, `parallel_driver_`, `serial_driver_`, `singleton_driver_`, `anytime_`, `eventually_` (after drivers; faults stopped) and `finally_` ([test commands](https://antithesis.com/docs/product/writing_tests/test_templates/test_composer_reference/)). An existing integration test can be lifted in as a `singleton_driver`. The vendor's advice is to state "what must always be true" plus a continuous workload, rather than scripting the failure ([product FAQ](https://antithesis.com/docs/faq/customer_faq/)).
- **Fault menu** ([fault types](https://antithesis.com/docs/reference/fault_types/)):
  - network: latency, partitions, asymmetric clogs (stopped, slowed or jammed);
  - node: throttle, pause, terminate;
  - thread pausing (needs instrumentation);
  - clock skips (**`CLOCK_REALTIME` only; monotonic clocks unaffected**);
  - CPU modulation;
  - custom faults (your own scripts, invoked at random).
- **Fault levels** ([configuring faults](https://antithesis.com/docs/product/launching_tests/configuring_faults/)): `none`, `resilient`, `high_availability` and `legacy`. **`legacy` is the default for `basic_test`.** It enables all network faults and thread pausing, but no node pauses or kills, no clock skips and no CPU modulation; those need `resilient` (pauses, clock skips, CPU modulation) or `high_availability` (adds partitions, stopped clogs, node termination). A claim like "passed Antithesis" means little unless the fault level is stated.
- **Disk faults** (power loss, torn writes, EIO, latency) exist but are deployed by a forward-deployed engineer on request. They are not on the public fault-type page ([nightmare mode](https://antithesis.com/blog/2026/nightmare-mode/)). The post's bbolt example matches the still-open [etcd-io/bbolt#1335](https://github.com/etcd-io/bbolt/issues/1335).
- **Recovery windows:** `ANTITHESIS_STOP_FAULTS <seconds>` pauses faults so liveness can be checked ([pausing faults](https://antithesis.com/docs/product/writing_tests/pausing_faults/)).
- **Reusable property catalogs** (vendor technical writing): [KV stores](https://antithesis.com/docs/resources/kv_property_catalog/), [message queues](https://antithesis.com/docs/resources/message_queues_property_catalog/), [blockchains](https://antithesis.com/docs/resources/blockchain_property_catalog/), [general reliability properties](https://antithesis.com/docs/resources/reliability_properties/), [ring test](https://antithesis.com/docs/resources/ring_test/). Reference implementations: [`workloads-for-kv-datastores`](https://github.com/antithesishq/workloads-for-kv-datastores), [`workloads-for-message-queues`](https://github.com/antithesishq/workloads-for-message-queues).
- **How an independent project maps existing checks onto properties:** etcd's own `tests/antithesis` README describes turning `gofail` failpoints into `assert.Reachable` and its `verify` assertions into `assert.Always` ([etcd tests/antithesis](https://github.com/etcd-io/etcd/tree/main/tests/antithesis)). Wrapping existing invariant checks this way is the most direct adoption pattern.

### 4.4 Evidence limits
| Claim type | What actually supports it | Limit |
|---|---|---|
| "Bug found" | A failing property in a deterministic timeline, replayable in the tenant | Reproducible only with tenant access; public links carry tokens or need login (see `speedrun-polkadot`) |
| "No bugs" / green run | Properties not violated in the explored timelines | Proving a negative. Exploration is random per run, so rare bugs may not appear every run ([findings](https://antithesis.com/docs/product/understanding_test_results/reports/findings/)) |
| "Fixed" | The "Resolved" label after enough clean runs. The findability graph uses survival analysis with a 94% confidence marker | Assumes independent subtrees and an exponential time-to-bug; the post says these assumptions can fail ([findability](https://antithesis.com/blog/2025/findability/)) |
| "Our tests are strong" | Sometimes assertions hit; brown M&M caught; mutants killed | Only as strong as the mutants and properties chosen. 2/13 agent-inferred rqlite properties were never falsified ([mutation testing](https://antithesis.com/blog/2026/mutation-testing/)) |
| "Formally verified" (AI-assisted) | TLAPS and Lean/Veil proofs plus TLC trace validation | Proofs cover the model. Code conformance holds only "on the behaviours the tests reach"; artifacts are "almost entirely AI-generated"; features such as lease reads and HashiCorp async heartbeats were left out ([README](https://github.com/antithesishq/etcd-raft-formalized), [post](https://antithesis.com/blog/2026/verifying-formal-models/)) |
| Vendor report or case study | Vendor-written analysis (e.g. [Tigris](https://antithesis.com/blog/2026/tigris_report/): 261 workload runs, 54,669 virtual hours, 20.4M states) | Vendor-authored; customer-commissioned; not independent; no public reproduction package seen |
| Performance demos | e.g. [`rand-tree-search`](https://github.com/antithesishq/rand-tree-search): depth 48 of (1/6)^48 in 15 min | A vendor-run single demo, not a benchmark against alternatives |
| Retention | Docs promise 200 MB of logs per simulation hour kept 6 months ([environment](https://antithesis.com/docs/configuration/the_antithesis_environment/)) | The pricing page says Teams keeps **30 days** ([pricing](https://antithesis.com/pricing/)). Export what you need as evidence |

**Independent corroboration found (sampled, not exhaustive):**
- The 118 publications cite 296 GitHub issue/PR URLs. Of these, 270 are UI-library PRs from one post. In a 1-in-10 sample of 27: 8 merged, 14 open, 5 closed unmerged. Every sampled PR was opened by `Xapollon430`, a public `antithesishq` member.
- All 26 other cited links were checked, plus 5 cited only in READMEs:
  - Issues: 13 closed, 13 open.
  - PRs: 4 merged, 1 closed (merged by a bot).
  - Examples closed upstream: etcd [#20221](https://github.com/etcd-io/etcd/issues/20221) and [#20418](https://github.com/etcd-io/etcd/issues/20418); rqlite [#2746](https://github.com/rqlite/rqlite/issues/2746), [#2747](https://github.com/rqlite/rqlite/issues/2747), [#2759](https://github.com/rqlite/rqlite/issues/2759); lakeFS [#10627](https://github.com/treeverse/lakeFS/issues/10627).
  - Still open: etcd-io/raft [#551](https://github.com/etcd-io/raft/issues/551) and [#558](https://github.com/etcd-io/raft/issues/558); hashicorp/raft [#695–#697](https://github.com/hashicorp/raft/issues/695), [#746](https://github.com/hashicorp/raft/issues/746); llvm [#107642](https://github.com/llvm/llvm-project/issues/107642).
  - Some cited etcd issues were *re-findings* of known bugs on old releases. `etcd_demo` labels only #20221 as new.
- Upstream projects maintaining their own integrations: [etcd `tests/antithesis`](https://github.com/etcd-io/etcd/tree/main/tests/antithesis), [Cardano Foundation `cardano-node-antithesis`](https://github.com/cardano-foundation/cardano-node-antithesis) (the old `cardano-foundation/antithesis` URL redirects here), and a [MongoDB wiki page](https://github.com/mongodb/mongo/wiki/Testing-MongoDB-with-Antithesis). A MongoDB `buildscripts/antithesis` link from a vendor post now returns 404.

These records show that maintainers acted on reported bugs. They are not controlled evaluations of how efficient the tool is or how often it raises false alarms.

### 4.5 Local and open source vs hosted

| Capability | Local / open source | Hosted (tenant) |
|---|---|---|
| Assertions, randomness, lifecycle (SDKs, MIT) | Yes. No-ops, local JSON (`ANTITHESIS_SDK_LOCAL_OUTPUT`) or stdlib shims; arguments are still evaluated; can be compiled out | Full semantics, cataloging and guidance |
| Assertion catalog | Yes (Python/Rust catalog; Go instrumentor `-assert_only`; .NET source generator) | — |
| Coverage instrumentation | Builds locally; stub library | Only useful inside Antithesis |
| Test templates | `docker compose up` plus `docker compose exec` of commands; "not … exhaustive" ([testing locally](https://antithesis.com/docs/product/writing_tests/test_templates/testing_locally/)); `snouty validate` | Scheduling, fault interleaving, branching |
| Deterministic hypervisor, fault injector, exploration | **No** | Yes |
| Multiverse debugging, causality analysis, findings, findability, logs explorer | **No** | Yes |
| Agent plugin and skills | Text and scripts are open (Apache-2.0) | Launch, triage and debug need a tenant |
| Bombadil (UI property-based testing) | **Yes**, fully local and in CI | Optional |
| Hegel (property-based testing libraries, `hegeldev`, beta, MIT) | **Yes**: Rust, Python, TypeScript, C++, Java, C#/F#, OCaml | Optional integration |
| Disk faults, language-specific default properties | No | Engineer-enabled |

**Hosted requirements:**
- Linux x86-64 container images pushed to a registry Antithesis provides.
- Docker Compose or Kubernetes topology.
- Everything the system needs runs inside the simulation (no internet).
- Exactly one `setup_complete` signal.
- No restart policies that hide node kills.
- Logging under 200 MB per core-hour.

**Commercial terms:**
- **Teams (beta):** US$2,999/month (first month 25% off), 2,400 compute hours, US$2.50 per extra hour, Google Workspace login, ET-hours support, no forward-deployed engineer.
- **Enterprise:** custom pricing, OIDC, optional single tenant.
- **Proof of concept:** a 2-week sprint needing 2–4 developer-days of setup ([POC FAQ](https://antithesis.com/docs/faq/poc_faq/)).
- **Rough scale (my arithmetic, using the vendor's own numbers):** the vendor's anecdote of "~240 compute-hours" per agent bug-hunt session is about 10% of a Teams month ([plugin launch](https://antithesis.com/blog/2026/plugin-launch/)).

### 4.6 Agent tooling, as it relates to generated code
- **[antithesis-plugin](https://github.com/antithesishq/antithesis-plugin) and [docs](https://antithesis.com/docs/ai/plugin/):** one `/antithesis` entry point that writes workloads, imports properties, launches runs, triages and finds root causes. The vendor says it tests mainly with one frontier model, and that other models may refuse because the plugin fuzzes software.
- **[antithesis-skills](https://github.com/antithesishq/antithesis-skills):** experimental skills, including `antithesis-mutation-testing`. That skill injects *semantic* bugs (for example, restoring the oldest snapshot instead of the newest) rather than syntactic flips, then checks that the property fails.
  - On rqlite: 19 mutants, 46 runs of 15–60 minutes (about 24 hours), 11/13 properties falsified ([post](https://antithesis.com/blog/2026/mutation-testing/)).
  - This is the most directly reusable idea for No-Sheep's "brittle or vacuous generated tests" problem.
- **[antithesis-triage-action](https://github.com/antithesishq/antithesis-triage-action):** a v0.1 prototype that uses an LLM to triage runs. Its output is secondary evidence; the properties and logs stay primary.

---

## 5. Specific uses for No-Sheep

| No-Sheep problem | Antithesis idea to adopt | Works without the tenant? | Evidence to require |
|---|---|---|---|
| Generated code that passes weak tests | Mutation-test the suite with *semantic* mutants; require each named property to be falsified by at least one mutant | Yes, with local property-based tests or a deterministic harness | Mutant list, kill matrix, surviving mutants with explanations |
| Vacuous tests | `sometimes`/`reachable` for the hard situations (retry after an ambiguous timeout, concurrent duplicate, failover) | Yes: plain counters or local SDK JSON output | Hit counts per named situation; a CI fail when a "sometimes" was never hit |
| Brittle scripted integration tests | Declarative properties plus continuous randomized workloads (first/driver/eventually/finally) instead of a fixed step sequence | Partly. Local compose runs check plumbing only | Property catalog (names are stable IDs), workload source, seeds |
| Unreproducible "it's fixed" claims | Brown M&M controls; rare-bug fixes judged statistically, not by one green run | Yes, as a practice | Re-run counts; findability or survival estimate; the planted bug was caught |
| Unreproducible "it passed" claims | A required evidence bundle per claim | Yes | Commit/image digests, config (fault level!), duration and compute, property list with pass/fail, sometimes-coverage, seeds or run IDs, retention/export |
| Flaky concurrency failures | Deterministic replay; locally, make clock/RNG/scheduler injectable and seed-replayable (FoundationDB-style "pluggable nondeterminism" per the [DST resource](https://antithesis.com/docs/resources/deterministic_simulation_testing/)) | Yes, for code you control | Failing seed plus a one-command replay |
| UI regressions from generated front-end code | Bombadil properties ("the spinner eventually disappears", "a disabled control ignores selection") | Yes | Spec file, violation traces |
| Application-logic bugs | Hegel, Hypothesis, proptest or fast-check | Yes | Shrunk counterexamples saved as regression tests |

---

## 6. When simpler checks are enough
Use the cheapest tool that can falsify the claim:

- **Pure functions, parsers, serializers, business rules:** property-based testing locally (Hypothesis, Hegel, proptest, fast-check). The vendor itself routes application-level logic to Hegel ([prerequisites](https://antithesis.com/docs/faq/prerequisites/)).
- **Single-process retry, backoff or timeout logic:** a deterministic unit simulation with an injected clock and seeded RNG covers the state space far more cheaply than a hypervisor.
- **Stateless services over a managed database with no fault-tolerance claims:** integration and contract tests. Antithesis would mostly test the database mock.
- **UI behaviour:** Bombadil locally or in CI.
- **Out of Antithesis's reach:** ARM-only, GPU-bound, real-hardware-timing or SaaS-dependent systems with no emulator; nested virtualization.
- **Escalate to Antithesis only when all of these hold:**
  1. there are several stateful processes;
  2. the system makes explicit claims about partitions, crashes, pauses or clock behaviour;
  3. bugs have appeared that you could not reproduce;
  4. you can containerize everything for x86-64.

---

## 7. Prioritized evaluation plan for an unspecified codebase

Run each step until it gives a clear stop or escalate answer. Steps P0–P2 need no vendor account.

**P0: Write the claims down (½ day).**
Inventory the correctness claims the code makes, such as "retries are idempotent" or "at most one lease holder". Give each a stable property ID and owner.
*Evidence:* a property catalog (a markdown or JSON list) reviewed like code.
*Stop if:* no claim involves concurrency, retries or faults. Then use ordinary tests and property-based tests.

**P1: Harmless retry/idempotency invariant, tested locally (1–2 days).**
System under test: a client retries `submit(request, idempotency_key)` after timeouts; the server stores results keyed by `idempotency_key`.

Properties:
- `always`: for each key, the effect is applied **at most once**.
- `always`: a duplicate request returns a response equal to the first.
- `always`: an acknowledged key is present after a restart (durability).
- `sometimes`: a retry arrived **after the first attempt had already succeeded** (the ambiguous-timeout case).
- `sometimes`: a duplicate arrived **while the original was still in flight**.
- `unreachable`: the "double-apply detected" branch.
- `eventually` (after faults stop): every key is either acknowledged or definitively failed, and retry loops terminate (bounded attempts).

Harness: injectable clock and RNG; a seeded scheduler that interleaves the original, the retry and the server commit; fault hooks for "drop response", "delay commit" and "restart server". Run N seeds. Record and replay any failing seed.

*Evidence:* all `sometimes` hit at least once; failing seeds reproduce exactly; **mutation check**: three planted bugs must each fail a property. The bugs are (a) dedup check after commit instead of before, (b) the idempotency record not written durably before acknowledging, (c) the duplicate path regenerating its response.
*Stop if:* the logic lives in one process and P1 passes with mutants killed.

**P2: Concurrency invariant across processes, locally (2–3 days).**
Example: a lease or lock with fencing tokens across two workers and a store.
- `always`: no two holders with overlapping validity act on the store unless fencing tokens are strictly increasing.
- `always`: the store rejects stale tokens.
- `sometimes`: a holder paused past expiry and then resumed.
- `sometimes`: the wall clock jumped while the lease was held.

Run it in Docker Compose with the Antithesis SDK in local mode (`ANTITHESIS_SDK_LOCAL_OUTPUT`) and the same test-command layout (`parallel_driver_*`, `eventually_*`). That validates the plumbing and makes a later move to Antithesis cheap.

*Evidence:* local assertion JSON with every property declared; `sometimes` hit counts; any failure replayable by seed. A real-container run alone will *not* replay timing failures. Treat any flake as a signal to escalate.
*Check:* the code measures expiry with a **monotonic** clock. Antithesis clock skips move only `CLOCK_REALTIME`, so wall-clock leases are exactly what they expose.

**P3: Hosted Antithesis trial, only if P2 shows irreproducible failures or the system makes fault-tolerance claims (2-week POC, or one Teams month).**
- Use one nightly 6–8 hour run plus a 30–60 minute per-commit run, as the vendor recommends.
- Use fault level `resilient`, then `high_availability`. **Never accept the `legacy` default silently.**
- Plant one brown M&M (re-introduce bug (b) from P1) as a control.
- Run the mutation-testing skill against the agent-written workload and require falsified properties.

*Evidence bundle (required to accept any claim):*
- image digests and commit;
- full launch config, including the fault level;
- duration and compute hours;
- property list with status, and default properties green (setup, instrumentation, fault injector started);
- every `sometimes` hit;
- the brown M&M caught;
- for each finding, a multiverse-debugging moment;
- for "fixed", the findability history rather than one green run;
- exported logs, because Teams retention is 30 days.

*Decision rule:* adopt if the control bug is caught on every run, at least one previously unknown real issue is confirmed by a maintainer, and evidence export works. Drop if the controls are missed or setup cost exceeds the budget.

**P4: Keep it honest (ongoing).**
- Re-run mutation checks when properties change.
- Treat surviving mutants as test debt.
- Count production incidents that a property *should* have caught. The vendor's docs take the same stance: "any bug that reaches production for our customers is a bug in Antithesis."

---

## 8. Items given deeper treatment (45 flagged `depth: "deep"` in the JSON)
- **Repositories:**
  - [antithesis-sdk-go](https://github.com/antithesishq/antithesis-sdk-go), [-python](https://github.com/antithesishq/antithesis-sdk-python), [-rust](https://github.com/antithesishq/antithesis-sdk-rust)
  - [antithesis_stub](https://github.com/antithesishq/antithesis_stub), [snouty](https://github.com/antithesishq/snouty), [antithesis-plugin](https://github.com/antithesishq/antithesis-plugin), [antithesis-skills](https://github.com/antithesishq/antithesis-skills), [bombadil](https://github.com/antithesishq/bombadil)
  - [glitch-grid](https://github.com/antithesishq/glitch-grid), [etcd-test-composer](https://github.com/antithesishq/etcd-test-composer), [hands-on-tutorial-1](https://github.com/antithesishq/hands-on-tutorial-1)
  - [workloads-for-kv-datastores](https://github.com/antithesishq/workloads-for-kv-datastores), [workloads-for-message-queues](https://github.com/antithesishq/workloads-for-message-queues)
  - [etcd_demo](https://github.com/antithesishq/etcd_demo), [rqlite-demo](https://github.com/antithesishq/rqlite-demo)
  - [etcd-raft-formalized](https://github.com/antithesishq/etcd-raft-formalized), [hashicorp-raft-formalized](https://github.com/antithesishq/hashicorp-raft-formalized)
- **Publications:**
  - [mutation testing](https://antithesis.com/blog/2026/mutation-testing/), [findability](https://antithesis.com/blog/2025/findability/), [verifying formal models](https://antithesis.com/blog/2026/verifying-formal-models/), [bugs in Raft implementations](https://antithesis.com/blog/2026/finding-bugs-in-raft-implementations/)
  - [deterministic hypervisor](https://antithesis.com/blog/deterministic_hypervisor/), [causality analysis](https://antithesis.com/blog/2026/causality_analysis/), [time-traveling agents](https://antithesis.com/blog/2026/time-traveling-agents/), [plugin launch](https://antithesis.com/blog/2026/plugin-launch/)
  - [Hegel](https://antithesis.com/blog/2026/hegel/), [reliable UI](https://antithesis.com/blog/2026/reliable-ui/), [Test Composer](https://antithesis.com/blog/test_composer/), [Tigris report](https://antithesis.com/blog/2026/tigris_report/), [nightmare mode](https://antithesis.com/blog/2026/nightmare-mode/)
  - Podcasts: [property-testing AI-generated code](https://antithesis.com/bugbash/podcast/hypothesis-vs-hallucinations/), [simple workloads](https://antithesis.com/bugbash/podcast/why-simple-workloads-find-the-hardest-bugs/)
- **Docs:**
  - [how it works](https://antithesis.com/docs/introduction/how_antithesis_works/), [assertions](https://antithesis.com/docs/product/writing_tests/assertions/), [sometimes assertions](https://antithesis.com/docs/best_practices/sometimes_assertions/), [default properties](https://antithesis.com/docs/reference/default_properties/)
  - [fault types](https://antithesis.com/docs/reference/fault_types/), [configuring faults](https://antithesis.com/docs/product/launching_tests/configuring_faults/), [environment](https://antithesis.com/docs/configuration/the_antithesis_environment/)
  - [prerequisites](https://antithesis.com/docs/faq/prerequisites/), [product FAQ](https://antithesis.com/docs/faq/customer_faq/), [testing locally](https://antithesis.com/docs/product/writing_tests/test_templates/testing_locally/), [SDK overview](https://antithesis.com/docs/reference/sdk/), [is Antithesis working?](https://antithesis.com/docs/best_practices/is_antithesis_working/), [findings](https://antithesis.com/docs/product/understanding_test_results/reports/findings/)

---

## 9. Boundaries and caveats
- **Snapshot.** The core site and organization inventory was collected on December 13, 2026, 9:00–9:40 p.m. CST (December 14, 03:00–03:40 UTC). The channel, podcast and agenda supplements were checked the same local evening.
- **Vendor-heavy evidence.** Every technical claim about how the platform works (determinism, single-core VMs, fault semantics, findability maths) comes from Antithesis's own docs and posts. None was independently reproduced; that needs a tenant.
- **Independence.** Public web searches, arXiv queries, venue programs and the vendor's indexes yielded affiliated research and independent work on related techniques. The review found no peer-reviewed comparative evaluation of Antithesis itself. Customer stories and the indexed report are vendor-published. An upstream issue records its maintainer's disposition.
- **GitHub limits.** Requests were unauthenticated (60 requests/hour), so contributors were fetched for 12 repos only. Fork divergence covers default branches only, and authorship of fork commits was not inspected. "Antithesis-authored" for non-fork repos means "original repo in the org", not a verified per-commit authorship audit.
- **Heuristic relevance.** About half of the publications have relevance set from /learn/ topic tags; the JSON marks these. High-relevance items were reviewed individually.
- **Not opened:** public triage-report pages, `?auth=` run reports, and tenant log links.
- **Index defects found:** 17 dead llms.txt entries; a stale case-studies link in the org profile; a MongoDB link that returns 404; one blog post with no byline.

---

## 10. Reproducing the inventory
1. `GET https://api.github.com/orgs/antithesishq`, then `/orgs/antithesishq/repos?type=all&per_page=100` and `per_page=30`, following `Link` headers.
2. For forks: parse the GitHub page's fork-parent link, then the compare endpoint.
3. `GET https://antithesis.com/sitemap-index.xml` → `sitemap-0.xml`. Parse `/learn/` cards (`a.learn-card[href][data-category][data-topics][data-date]`), `/blog/rss.xml` and `/docs/llms.txt`.
4. Fetch each page and read its `<link rel=canonical>`, `section.authors` links and `/author/` role lines.
5. Inspect the core reconciliations in `verification.checks`. Compare video IDs in the uploads playlist with `publication.youtube_id` and the four externally linked Learn videos. Match podcast GUIDs to channel videos and Learn season/episode numbers. Read the six linked session anchors in the Copenhagen agenda. The edition identifiers are preserved under `distribution_indexes`.
