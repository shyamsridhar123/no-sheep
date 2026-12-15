# Hydo or OpenThesis for No-Sheep?

**Pilot Hydo for the reservation retry.** Its released HTTP proxy let a service commit a reservation, hid the reply, and delivered a second request with the same key and payload. The test caught both a duplicate insert and a reply that named the wrong reservation. OpenThesis is worth revisiting when an expensive setup makes it attractive to explore many fault sequences from one saved state. Its public build and guest packaging currently stand in the way of running this test. [Hydo release][hy-release] · [OpenThesis design][ot-readme] · [OpenThesis build][ot-build]

Reviewed December 14, 2026. No-Sheep has no checked-in reservation application. Its field guide specifies one durable reservation per logical request and the same reservation ID on a retry. The local experiment used a small HTTP service backed by SQLite. A full-system pilot would use the target application's own client, service and database. [Visual comparison](visualizations/hydo-openthesis-evidence.html) · [Anti-slop field guide](anti-slop-field-guide.md) · [Antithesis review](antithesis-review.md)

## Hydo's reservation experiment

The experiment ran the released Linux `hydo-world` binary under WSL. For the lost-reply cases, the proxy forwarded the first POST and suppressed its response with `drop,effect=yes`. After the client's timeout, a separate read-only SQLite connection looked up the client's original business reference and found the committed row. Only then did the driver clear the fault and retry. The service recorded the key and exact request bytes on each attempt. The test also recorded which row IDs survived and which ID the retry returned. [Runnable probe](hydo-reservation-probe.py) · [Proxy implementation][hy-proxy] · [Proxy cache test][hy-cache]

| Case | POSTs at service | Final row IDs | Reply ID | What the check showed |
|---|---:|---|---:|---|
| Correct service, lost reply | 2 | 1 | 1 | The retry identified the original row |
| Service always inserts, lost reply | 2 | 1, 2 | 2 | Duplicate reservation detected |
| Service invents a new reply ID, lost reply | 2 | 1 | 2 | Correct row count, incorrect reply detected |
| Always-insert service, proxy cache enabled | 1 | 1 | 1 | The proxy answered the retry and concealed the defect |
| Correct service, no loss | 1 | 1 | 1 | The post-commit retry never happened |

All five cases gave the same observations in three independent trials. **Keep the proxy's `idempotent` route option off for the service under test.** Count requests at the service and read the primary database. The proxy's record that it forwarded a request cannot establish that the database committed it. This host's WSL environment had no `/dev/kvm`, so the 15 executions establish proxy and application behavior only. [How the cache answers repeated keys][hy-cache]

To repeat the experiment, extract the v0.11.0 x86-64 Linux archive and run the following command on Linux with Python 3. The archive used here had SHA-256 `782b776c199eb4399c3d585ef95e64c0706d8870b85adb9fb940e61d0975b287`. [Release assets and checksums][hy-assets]

```sh
python3 hydo-reservation-probe.py /path/to/hydo-linux-0.11.0/guest/hydo-world
```

## OpenThesis's build and packaging checks

The parallel investigation cross-built the guest init and both PostgreSQL example binaries for Linux/amd64 with Go 1.25.5. Selected Go tests passed for fault selection, snapshot-tree persistence and event-store queries. One Windows history test failed on path separators. The Linux-target CLI build stopped at its import of the missing `github.com/openthesis/openthesis/web` package. [CLI import][ot-web] · [PostgreSQL example][ot-pg-config]

A temporary Go harness ran the upstream archive builder unchanged. A stand-in for `docker save` supplied a synthetic image containing `/usr/bin/reservation-marker`. The importer extracted that executable on the host and named it in the guest manifest. Inspection of the generated CPIO archive found its containers directory empty. The probe exercised packaging without a Docker daemon. It stopped before guest startup. [Compose preparation and guest archive writer][ot-compose]

## How the two tools fit

| Decision | Hydo v0.11.0 · `4a50766` | OpenThesis · `5516aaa` |
|---|---|---|
| How to find a failure | Import a Docker Compose stack as a starting point. Write a workload and a check for the business rule. Target an HTTP route during a chosen workload step. Some Compose features, including devices and capabilities, need a different setup. [Onboarding][hy-project] · [Importer][hy-compose] | Use coverage and application hints to choose a saved VM state, restore it, and try a different fault or command. This is attractive when many failures share a long prefix of healthy execution. [Design and backends][ot-readme] |
| What replay checks | `hydo repro` boots the original image with the saved schedule and compares whole-guest fingerprints on a matched setup. Across engines or fingerprint epochs, it can compare only the verdict category. On earlier Hydo commit `d7c58e65`, the maintainer recorded two fingerprints across five fresh KVM boots of one Ghost scenario. Its control transcript, consoles and verdict were identical. [Replay comparison][hy-repro] · [Ghost build][hy-ghost-build] · [Ghost results][hy-ghost] | An artifact can carry a seed, fault schedule and root snapshot. The replay code prefers the same property and message, then accepts the property name alone. Verifying the same reservation history still requires the request log, reply ID and database observations. [Artifact format][ot-artifact] · [Replay comparison][ot-replay] |
| Host and licensing | For our x86-64 Linux guest, stock Linux KVM on Intel or AMD with accessible `/dev/kvm`. Apple Silicon macOS runs arm64 Linux guests with separate fingerprints. The core is Apache-2.0. The optional Intel kernel module is GPL-2.0-only. [Installation][hy-install] · [Platform limits][hy-limits] · [License][hy-license] | AGPL-3.0-only. Upstream describes a software QEMU/TCG backend and a faster patched Firecracker backend on Linux/KVM. Its full Firecracker determinism claim also requires host KVM patches. The quoted unpatched percentage measures kernel coverage edges. [Requirements and license][ot-readme] |
| Release and test status | Hydo calls v0.11.0 experimental. The release pipeline succeeded. A separate tag CI run failed a CLI documentation-output check on Linux and macOS. The parallel investigation also ran 40 upstream schedule tests successfully. [Project status][hy-status] · [Release workflow][hy-build] · [Tag CI][hy-ci] | GitHub listed no release. The artifact workflow failed on the guest kernels and patched Firecracker, then skipped publication. The Makefile's installer and prerequisite-check scripts were missing from the checkout. [Releases][ot-releases] · [Workflow][ot-build] · [Installer][ot-make] |

**Closest upstream precedent.** Hydo's maintainer ran Formance Ledger with PostgreSQL 16 on Apple Silicon using the older Mac release 0.3.1. With idempotency keys omitted, a retry after a lost reply duplicated transfers. A saved schedule passed on the build that reused the key. That exercise changed the client. Our local probe held the client's key constant and changed how the server handled a repeated request. [Formance test environment][hy-formance-build] · [Formance results][hy-formance] · [Saved regression][hy-formance-schedule]

**Why the database check needs an expected request.** We also ran Hydo's Blnk duplicate-detection SQL against PostgreSQL 17.10. Both an empty fixture and a single applied row produced zero violation groups. Duplicate applications and contradictory terminal statuses each produced one. For the reservation test, count by the client's original business reference, require exactly one row even when the first reply is lost, and compare the retry's returned ID to it. [Blnk check][hy-blnk]

**When snapshot branching would help.** A workload with a slow setup, such as a multi-node election, could reuse that state across many subsequent fault sequences. Disk-backed data needs a separate check. OpenThesis's Firecracker backend attaches a writable root drive. Its exported snapshot contains VM state, RAM and clock/RNG metadata. Firecracker assigns backup of writable block-device files to the caller. We found no corresponding block-image rollback in the inspected path. The PostgreSQL example copies seed data from a read-only image to `/var/lib/pg/data`. Its behavior depends on what backs that directory in the actual guest. No OpenThesis VM ran locally, so the disk finding comes from source inspection. [Exploration loop][ot-explore] · [Drive configuration][ot-drive] · [Snapshot creation][ot-snap] · [Files bundled for replay][ot-snap-files] · [PostgreSQL startup][ot-pg-server] · [Firecracker snapshot support][fc-disks]

To qualify that backend, save a checkpoint with one known row present. In branch A insert and flush a second row to the target database volume. Restore the checkpoint and start branch B. Reopen the database and require the first row to be present and the second absent. Then replay a reservation failure and compare the client’s missing reply, both service requests, the committed ID and the retry response. OpenThesis's replay loop can log a fault-injection error and continue, and its verifier can accept another failure with the same property name. [Fault replay][ot-faults] · [Replay matching][ot-replay]

## First whole-VM acceptance test

1. Use one fixed x86-64 Linux KVM runner. Import a minimal client, service and primary database. Build separate images for the correct service, an always-insert variant and a variant that returns the wrong ID. Keep the driver and independent database check identical across the three builds. [Linux quickstart][hy-quickstart]
2. Put only the first POST inside the HTTP fault window. Require evidence of the missing response and an independent read of the committed row **before** permitting the retry. Then require two matching POSTs at the actual service and check the final row count and reply ID. Classify runs missing any part of that sequence as unexercised. [HTTP fault window][hy-rules]
3. Keep the original guest image and its build metadata, service digests, engine/version, fingerprint epoch, CPU model and VM settings, saved schedule, run directory, and client and SQL observations. On the same runner, replay each failing build from a fresh boot three times. Compare each build with its own original fingerprint, named violation and request and database history. A completed `hydo run` can exit zero after a violation, so read `verdict.kind` in `result.json`. [Replay implementation][hy-repro] · [Linux quickstart][hy-quickstart] · [Platform limits][hy-limits]
4. Run the saved scenario on the separately built fix. Both requests must reach the service. Record the original reservation ID from the database before the retry. Afterwards, require exactly one row for that business reference and require the retry to return the original reservation ID. If fresh boots diverge on the original build, keep the proxy regression and leave VM replay out of the acceptance gate. [Saved-schedule precedent][hy-formance-schedule]

[hy-release]: https://github.com/kakoc/hydo/releases/tag/v0.11.0
[hy-status]: https://github.com/kakoc/hydo/blob/4a50766d65ce95be9424d582669d31d2fc4a41e4/README.md#L197-L205
[hy-assets]: https://github.com/kakoc/hydo/releases/expanded_assets/v0.11.0
[hy-build]: https://github.com/kakoc/hydo/actions/runs/49280496106
[hy-ci]: https://github.com/kakoc/hydo/actions/runs/49280496118
[hy-install]: https://github.com/kakoc/hydo/blob/4a50766d65ce95be9424d582669d31d2fc4a41e4/docs/INSTALL.md
[hy-quickstart]: https://github.com/kakoc/hydo/blob/4a50766d65ce95be9424d582669d31d2fc4a41e4/hydo/dist/linux/QUICKSTART-linux.md
[hy-limits]: https://github.com/kakoc/hydo/blob/4a50766d65ce95be9424d582669d31d2fc4a41e4/docs/LIMITS.md
[hy-license]: https://github.com/kakoc/hydo/blob/4a50766d65ce95be9424d582669d31d2fc4a41e4/hv/hvx/LICENSE.md
[hy-project]: https://github.com/kakoc/hydo/blob/4a50766d65ce95be9424d582669d31d2fc4a41e4/docs/YOUR-PROJECT.md
[hy-compose]: https://github.com/kakoc/hydo/blob/4a50766d65ce95be9424d582669d31d2fc4a41e4/hydo/crates/hydo-compose/src/lib.rs#L118-L144
[hy-proxy]: https://github.com/kakoc/hydo/blob/4a50766d65ce95be9424d582669d31d2fc4a41e4/hydo/crates/hydo-world/src/serve.rs#L598-L671
[hy-cache]: https://github.com/kakoc/hydo/blob/4a50766d65ce95be9424d582669d31d2fc4a41e4/hydo/crates/hydo-world/tests/proxy_idempotent.rs
[hy-rules]: https://github.com/kakoc/hydo/blob/4a50766d65ce95be9424d582669d31d2fc4a41e4/hydo/onboard/MANIFEST.md#L2744-L2768
[hy-repro]: https://github.com/kakoc/hydo/blob/4a50766d65ce95be9424d582669d31d2fc4a41e4/hydo/crates/hydo-cli/src/runs.rs#L1287-L1305
[hy-ghost-build]: https://github.com/kakoc/hydo/blob/4a50766d65ce95be9424d582669d31d2fc4a41e4/hydo/onboard/examples/ghost/RESULTS.md#L28-L38
[hy-ghost]: https://github.com/kakoc/hydo/blob/4a50766d65ce95be9424d582669d31d2fc4a41e4/hydo/onboard/examples/ghost/RESULTS.md#L255-L268
[hy-formance-build]: https://github.com/kakoc/hydo/blob/4a50766d65ce95be9424d582669d31d2fc4a41e4/hydo/onboard/examples/formance-ledger/RESULTS.md#L12-L20
[hy-formance]: https://github.com/kakoc/hydo/blob/4a50766d65ce95be9424d582669d31d2fc4a41e4/hydo/onboard/examples/formance-ledger/RESULTS.md#L223-L256
[hy-formance-schedule]: https://github.com/kakoc/hydo/blob/4a50766d65ce95be9424d582669d31d2fc4a41e4/hydo/onboard/examples/formance-ledger/hydo/regressions/retry-after-lost-answer.schedule
[hy-blnk]: https://github.com/kakoc/hydo/blob/4a50766d65ce95be9424d582669d31d2fc4a41e4/hydo/onboard/examples/blnk/hydo/checks/final_reference_once.sql
[ot-readme]: https://github.com/openthesis/openthesis/blob/5516aaa07d0d594afde1a65f7a0478316228f3bd/README.md
[ot-build]: https://github.com/openthesis/openthesis/actions/runs/27220817163
[ot-releases]: https://github.com/openthesis/openthesis/releases
[ot-make]: https://github.com/openthesis/openthesis/blob/5516aaa07d0d594afde1a65f7a0478316228f3bd/Makefile#L84-L105
[ot-web]: https://github.com/openthesis/openthesis/blob/5516aaa07d0d594afde1a65f7a0478316228f3bd/cmd/openthesis/serve.go#L8-L17
[ot-compose]: https://github.com/openthesis/openthesis/blob/5516aaa07d0d594afde1a65f7a0478316228f3bd/internal/orchestrator/prepare.go#L917-L1076
[ot-artifact]: https://github.com/openthesis/openthesis/blob/5516aaa07d0d594afde1a65f7a0478316228f3bd/internal/report/artifact.go
[ot-replay]: https://github.com/openthesis/openthesis/blob/5516aaa07d0d594afde1a65f7a0478316228f3bd/internal/orchestrator/replay.go#L128-L159
[ot-drive]: https://github.com/openthesis/openthesis/blob/5516aaa07d0d594afde1a65f7a0478316228f3bd/internal/hypervisor/firecracker.go#L718-L770
[ot-snap]: https://github.com/openthesis/openthesis/blob/5516aaa07d0d594afde1a65f7a0478316228f3bd/internal/hypervisor/firecracker.go#L1078-L1104
[ot-snap-files]: https://github.com/openthesis/openthesis/blob/5516aaa07d0d594afde1a65f7a0478316228f3bd/internal/report/artifact.go#L226-L252
[ot-explore]: https://github.com/openthesis/openthesis/blob/5516aaa07d0d594afde1a65f7a0478316228f3bd/internal/orchestrator/explore.go#L677-L756
[ot-faults]: https://github.com/openthesis/openthesis/blob/5516aaa07d0d594afde1a65f7a0478316228f3bd/internal/orchestrator/faults.go#L33-L54
[ot-pg-config]: https://github.com/openthesis/openthesis/blob/5516aaa07d0d594afde1a65f7a0478316228f3bd/examples/postgres/openthesis.json
[ot-pg-server]: https://github.com/openthesis/openthesis/blob/5516aaa07d0d594afde1a65f7a0478316228f3bd/examples/postgres/cmd/pg-server/main.go#L31-L64
[fc-disks]: https://github.com/firecracker-microvm/firecracker/blob/7db02adc28eaeb5f54a0d4a8c312e7e9954070b6/docs/snapshotting/snapshot-support.md
