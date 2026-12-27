# No-Sheep editor prototype · NS-713

Open the CLI's local review in VS Code. Questions and reviewer findings link to the same file, changed line, candidate rule and evidence. Source opens as a **read-only snapshot** of the selected index or commit, including the old side of deletions. Your current editor buffer can differ from that snapshot.

This is a source-only development prototype under [ADR-002](../../docs/adr/002-developer-tool.md), not a published extension or part of the CLI archive. It adds no dependency, review engine, model call, hook or service. Rust still selects the change, generates questions and validates a supplied reviewer reply. The extension runs only the CLI and read-only Git commands after an explicit command. It writes no project files, instructions or settings.

## Try it locally

Use a trusted local Git repository, VS Code, trusted Git on PATH for the CLI, and a native No-Sheep executable. Source snapshots use a separately selected native Git executable by absolute path. Both selected executables must be `.exe` files on Windows. A development CLI can be built with `cargo build --locked --release`; the prototype also consumes the published CLI's version 1 JSON. No extra npm install is needed for the extension.

Open a development window from PowerShell, replacing both paths:

```powershell
code --new-window --disable-extensions --extensionDevelopmentPath 'C:\path\to\No-Sheep\integrations\vscode' 'C:\path\to\your-repo'
```

On Linux:

```sh
code --new-window --disable-extensions --extensionDevelopmentPath /path/to/No-Sheep/integrations/vscode /path/to/your-repo
```

1. Run **No-Sheep: Review Change Locally** from the Command Palette. Select the trusted `no-sheep.exe` or `no-sheep` executable, then the trusted native Git executable for snapshots. In a workspace with several folders, choose the repository first.
2. Choose staged changes or committed changes against an explicit local base. Enter the request and preserved behavior. A whitespace-only request leaves intent unknown, as in the CLI. Nonblank requests retain their original text, including surrounding spaces.
3. Choose local questions, or select a local reviewer reply JSON file for the CLI to validate with `--result`. The view never invokes a reviewer. An existing reply requires the same selection and exact intent that produced its evidence ID.
4. In **No-Sheep Review**, open **Review JSON**, **Selected patch**, or a location. A location opens selected source at the CLI line and a separate JSON document with its evidence and the CLI's rule explanation. Proposed checks and any supplied observations remain separate fields.

**Pending review** remains pending with zero questions. **No changes selected** is an empty comparison. **Ask**, **Keep**, **No findings** and **Findings** are structurally validated reviewer responses, not approval. The full selected patch is available even when no location is listed.

## Freshness and failure

Each navigation reruns the same local selection and any result validation. Source navigation checks again after reading the Git snapshot. A changed index, HEAD, base, intent, instruction identity or reviewer reply invalidates the view. Start a new review. Unstaged edits and unsaved buffers do not change a staged selection; the source tab deliberately shows the selected bytes.

Source navigation supports LF and CRLF line endings. A standalone CR is refused because Git and the editor count it differently; inspect the CLI packet for those files.

These are sampled checks, not a live watcher or merge guard. Open tabs and tree labels describe a snapshot until another command. The UI always labels it as a snapshot and never edits the working file. Commands have a 15-second deadline and an 8 MiB UTF-8 output limit. Missing executables, unsupported output, failed Git/CLI commands and stale results clear the view and report unavailable evidence. Inspect the same selection in the terminal for detailed CLI errors. No fallback reviewer or automatic retry runs.

## Clear or remove

Run **No-Sheep: Clear Review** to cancel pending startup and reads, close the prototype's snapshot tabs (including either side of a diff) and discard its in-memory view. If a picker is already open, close it; the cancelled startup opens no later prompts. Close the development window and reopen VS Code normally without `--extensionDevelopmentPath` to remove the prototype. There is no global installation, workspace configuration or project instruction block to undo. Do not remove your separately installed CLI unless you also want to stop using it in the terminal.

## Contributor checks

`node --test tests/editor.test.mjs` uses disposable Git repositories and the built CLI. It compares exact CLI questions and evidence, navigates index and deleted-file snapshots, rejects changed selections and replies, exercises missing/interrupted/malformed CLI output and the output limit, and checks editor lifecycle through a host double. These tests are part of `npm run verify`. They do not prove a native editor UI or human workflow; record any live extension-host rehearsal separately.
