# No-Sheep Local Review · VS Code preview

**Experimental — comparative effectiveness unverified.**

Open the CLI's local review in VS Code. Questions and reviewer findings link to the same file, changed line, candidate rule and evidence. Source opens as a **read-only snapshot** of the selected index or commit, including the old side of deletions. Your current editor buffer can differ from that snapshot.

This development preview runs the CLI and read-only Git commands on demand. The extension writes no project files, instructions or settings. It adds no runtime dependencies or model calls.

## Before you start

Use VS Code 1.96 or later, a trusted local Git workspace and native Git on PATH. Install a trusted No-Sheep CLI separately. The preview reads version 1 review JSON from both the published 0.1.0 CLI and 0.2.0-dev. The extension is available from source or a locally built, unsigned VSIX. There is no Marketplace release.

Check `no-sheep --version` and `git diff --cached` in the repository. For a staged review, confirm the same selection in a terminal with your own request.

```sh
no-sheep review --staged --intent "Format totals without changing history"
```

## Install a local VSIX

Build from a trusted checkout on Windows or Linux with Git, Python 3.9+ and Node 24 with npm. From the repository root, run `py -3 -I scripts/package_editor.py` on Windows or `python3 -I scripts/package_editor.py` on Linux. The build uses committed files from HEAD. Local edits stay out. npm fetches the pinned VS Code packager and its dependencies if uncached. The script checks the archive contents and prints a new path and SHA-256 under `target/`. It refuses to overwrite an existing archive.

Install only your own trusted build or one checked against an independently trusted digest. This unsigned VSIX contains the extension and license. Bring your own CLI and Git. Replace the sample path below with the printed one.

```sh
code --profile "No-Sheep Preview" --install-extension "/path/to/no-sheep-editor-REVISION.vsix"
code --profile "No-Sheep Preview" --new-window "/path/to/your-repo"
```

Run **No-Sheep: Review Change Locally**. To remove this preview, run **No-Sheep: Clear Review** and then `code --profile "No-Sheep Preview" --uninstall-extension no-sheep-local.no-sheep-local-review`. This leaves your separate CLI and project files in place.

## Run from source instead

You can skip packaging and run the extension directly from a trusted checkout. No extra npm install is needed for the extension.

Open a development window from PowerShell, replacing both paths:

```powershell
code --new-window --disable-extensions --extensionDevelopmentPath 'C:\path\to\No-Sheep\integrations\vscode' 'C:\path\to\your-repo'
```

On Linux:

```sh
code --new-window --disable-extensions --extensionDevelopmentPath /path/to/No-Sheep/integrations/vscode /path/to/your-repo
```

## Review a change

1. Run **No-Sheep: Review Change Locally** from the Command Palette. Select the trusted `no-sheep.exe` or `no-sheep` executable, then the trusted native Git executable for snapshots. Both must be `.exe` files on Windows. In a workspace with several folders, choose the repository first.
2. Choose staged changes or committed changes against an explicit local base. Enter the request and preserved behavior. A whitespace-only request leaves intent unknown, as in the CLI. Nonblank requests retain their original text, including surrounding spaces.
3. Choose local questions, or select a local reviewer reply JSON file for the CLI to validate with `--result`. The view never invokes a reviewer. An existing reply requires the same selection and exact intent that produced its evidence ID.
4. In **No-Sheep Review**, open **Review JSON**, **Selected patch**, or a location. A location opens selected source at the CLI line and a separate JSON document with its evidence and the CLI's rule explanation. Proposed checks and any supplied observations remain separate fields.

**Pending review** remains pending with zero questions. The view asks the selected CLI for eligible suffixes with `review --local-extensions`. Earlier builds without this query use their known `.js` and `.ts` scope. An unknown legacy version shows eligibility as unavailable. The count covers file types only. Review the full patch even when no location is listed.

**No changes selected** is an empty comparison. Check `git status --short` and stage the intended edits or switch to the correct base. **Ask**, **Keep**, **No findings** and **Findings** are structurally validated reviewer responses. None grants approval.

## Inspect a proof plan

With the development CLI, run **No-Sheep: Review Change Locally** and choose **Check a staged proof plan** or **Check a committed proof plan against a local base**. Enter the original owner-held plan pin. Select `plan.json` and any matching `proof.json` (measurements), `review.json` (reviewer decision) and `verification.json` (formal results) together. Use trusted local files with those exact names. The extension passes only the files you select to the CLI.

The tree separates measurements, reported formal results and blockers. Open **Proof report and smaller variants** for the full local JSON snapshot. Opening a row reruns the gate and checks the plan pin, selection and identities of all supplied files. Replacing measurements, a reviewer reply or a verification record invalidates the snapshot even if the verdict stays the same. A missing L4 result stays unproven. The editor does not run a verifier, authenticate a reviewer or publish a check.

## Freshness and failure

Each navigation reruns the same local selection and any result validation. Source navigation checks again after reading the Git snapshot. A changed index, HEAD, base, intent, instruction identity or reviewer reply invalidates the view. Start a new review. Unstaged edits and unsaved buffers do not change a staged selection; the source tab deliberately shows the selected bytes.

Source navigation supports LF and CRLF line endings. A standalone CR is refused because Git and the editor count it differently; inspect the CLI packet for those files.

These are sampled checks, not a live watcher or merge guard. Open tabs and tree labels describe a snapshot until another command. The UI always labels it as a snapshot and never edits the working file. Commands have a 15-second deadline and an 8 MiB UTF-8 output limit. Missing executables, unsupported output, failed Git/CLI commands and stale results clear the view and report unavailable evidence. Inspect the same selection in the terminal for detailed CLI errors. No fallback reviewer or automatic retry runs.

## Clear or remove

Run **No-Sheep: Clear Review** to cancel pending startup and reads, close snapshot tabs (including either side of a diff) and discard the in-memory view. If a picker is already open, close it. For a source session, close the development window and reopen VS Code normally without `--extensionDevelopmentPath`.

## Contributor checks

`node --test tests/editor.test.mjs` uses disposable Git repositories and the built CLI. It compares exact CLI questions and evidence, navigates index and deleted-file snapshots, rejects changed selections and replies, exercises missing/interrupted/malformed CLI output and the output limit, and checks editor lifecycle through a host double. These tests are part of `npm run verify`. They do not prove a native editor UI or human workflow; record any live extension-host rehearsal separately.
