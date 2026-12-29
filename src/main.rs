mod change;
mod context;
mod decision;
mod gate;
mod install;
mod locations;
mod review;
mod reviewer;
mod runner;
mod signal;

use std::{
    env, fs,
    io::{self, IsTerminal, Read, Write},
    path::Path,
    process::{Command, ExitCode, Stdio},
};

const USAGE: &str = "usage: no-sheep demo   (offline example, no repository required)\n       no-sheep init [--agent (codex | claude) [--apply]] | verify | explain <rule-id> | check <catalog-path> | --version\n       no-sheep review   (interactive scope and intent; no model)\n       no-sheep review (--staged | --base <ref> | --pr-event <file>) [--intent <request>] [--json]\n           [--result <file> | --preview-reviewer (codex | claude)\n            | --reviewer (codex | claude) --allow-disclosure (<disclosure-id> | <evidence-id> | current)]\n       Reviewer mode requires --intent and sends the patch and metadata to the selected client.\n       no-sheep plan   (interactive draft JSON on stdout; inspect and pin separately)\n       no-sheep plan <plan.json>   (prints the pre-change plan ID)\n       no-sheep gate (--staged | --base <ref> | --pr-event <file>) --plan <plan.json> --pin <plan-id>\n           [--proof <file|->] [--verification <file>] [--result <file>] [--json]   (exit 3 if blocked; never runs tests)\n           --json --review-packet   (initial request only; includes private patch if review needed)\n       no-sheep (install | uninstall) (codex | claude) [--apply]";
const CATALOG: &[u8] = include_bytes!("../anti-slop-catalog.json");
const BRIEF: &[u8] = include_bytes!("../no-sheep-agent.md");
const MAX_GIT_BYTES: u64 = 2 * 1024 * 1024;

fn portable() -> Result<&'static str, String> {
    include_str!("../no-sheep-agent.md")
        .split_once("## Only when contributing to No-Sheep")
        .map(|(brief, _)| brief)
        .ok_or_else(|| "missing portable brief".into())
}

fn read_git_output(reader: impl Read) -> Result<String, String> {
    let mut bytes = Vec::new();
    reader
        .take(MAX_GIT_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_GIT_BYTES {
        return Err("Git output exceeds 2 MiB; narrow the change".into());
    }
    String::from_utf8(bytes).map_err(|_| "Git output is not UTF-8".into())
}

fn git(args: &[&str]) -> Result<String, String> {
    run_git(args, None)
}

// Git's blob hash binds exact bytes without writing an object or using a second hash library.
fn blob_id(data: &[u8]) -> Result<String, String> {
    run_git(&["hash-object", "--stdin"], Some(data)).map(|s| s.trim_end().to_owned())
}

fn run_git(args: &[&str], hash_input: Option<&[u8]>) -> Result<String, String> {
    let mut child = Command::new("git")
        .args([
            "--no-pager",
            "--no-optional-locks",
            "-c",
            "core.fsmonitor=false",
            "-c",
            "diff.suppressBlankEmpty=false",
        ])
        .args(args)
        .env_remove("GIT_DIFF_OPTS")
        .env_remove("GIT_ATTR_SOURCE")
        .env("LC_ALL", "C")
        .env_remove("GIT_LITERAL_PATHSPECS")
        .env_remove("GIT_GLOB_PATHSPECS")
        .env_remove("GIT_NOGLOB_PATHSPECS")
        .env_remove("GIT_ICASE_PATHSPECS")
        .env("GIT_NO_REPLACE_OBJECTS", "1")
        .env("GIT_NO_LAZY_FETCH", "1")
        .env("GIT_ALLOW_PROTOCOL", "")
        .stdin(if hash_input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("cannot start Git: {e}"))?;
    if let Some(bytes) = hash_input
        && let Err(err) = child.stdin.take().unwrap().write_all(bytes)
    {
        let _ = child.wait();
        return Err(format!("git hash-object: {err}"));
    }
    let result = read_git_output(child.stdout.take().unwrap());
    if result.is_err() {
        let _ = child.kill();
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    let text = result?;
    if !status.success() {
        return Err(format!("git {} failed ({status})", args[0]));
    }
    Ok(text)
}

fn root() -> Result<std::path::PathBuf, String> {
    let root = git(&["rev-parse", "--show-toplevel"])
        .map_err(|e| format!("run inside a Git worktree: {e}"))?;
    Ok(Path::new(root.strip_suffix('\n').unwrap_or(&root)).to_owned())
}

fn setup(create: bool) -> Result<(), String> {
    let path = root()?.join("NO-SHEEP.md");
    let error = |e: io::Error| format!("{}: {e}", path.display());
    if create {
        match fs::File::create_new(&path) {
            Ok(mut file) => {
                file.write_all(BRIEF).map_err(error)?;
                println!(
                    "Created {}. Give this brief to your coding agent.",
                    path.display()
                );
                return Ok(());
            }
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => (),
            Err(e) => return Err(error(e)),
        }
    }
    verify_brief(&path)?;
    println!("{} matches the bundled brief.", path.display());
    Ok(())
}

fn verify_brief(path: &Path) -> Result<(), String> {
    let error = |e: io::Error| format!("{}: {e}", path.display());
    let meta = path.symlink_metadata().map_err(error)?;
    if !meta.is_file()
        || meta.len() != BRIEF.len() as u64
        || fs::read(path).map_err(error)? != BRIEF
    {
        return Err(format!(
            "{}: not the bundled brief; inspect it manually. Nothing overwritten.",
            path.display()
        ));
    }
    Ok(())
}

// Signals, validation and readable decisions use the same immutable bundled rules.
fn catalog() -> Result<&'static serde_json::Value, String> {
    static PARSED: std::sync::LazyLock<Result<serde_json::Value, String>> =
        std::sync::LazyLock::new(|| {
            let value = serde_json::from_slice(CATALOG).map_err(|e| e.to_string())?;
            no_sheep::validate(&value)?;
            Ok(value)
        });
    PARSED.as_ref().map_err(Clone::clone)
}

fn rule(id: &str) -> Result<&'static serde_json::Value, String> {
    catalog()?["framework"]["rules"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == id)
        .ok_or_else(|| format!("unknown rule: {id}"))
}

fn explain(id: &str) -> Result<(), String> {
    let rule = rule(id)?;
    let field = |name: &str| rule[name].as_str().unwrap();
    println!(
        "{id} · {} (candidate)\n{}\nAlternative: {}\nException: {}\nCheck: {}\n\nExperimental — comparative effectiveness unverified.",
        field("title"),
        field("symptom"),
        field("remediation"),
        field("exception"),
        field("automation")
    );
    Ok(())
}

fn check(path: &Path) -> Result<(), String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    let catalog = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
    no_sheep::validate(&catalog)
}

fn main() -> ExitCode {
    let args: Vec<_> = env::args_os().skip(1).collect();
    match run(&args) {
        Ok(code) => code,
        Err(err) => {
            eprintln!("{err}");
            ExitCode::FAILURE
        }
    }
}

fn interactive() -> bool {
    io::stdin().is_terminal()
        && io::stderr().is_terminal()
        && env::var_os("CI").is_none()
        && env::var_os("GITHUB_ACTIONS").is_none()
}

fn run(args: &[std::ffi::OsString]) -> Result<ExitCode, String> {
    match args {
        [cmd] if cmd == "--help" || cmd == "-h" => {
            println!("{USAGE}");
            Ok(())
        }
        [cmd, flag] if cmd == "review" && (flag == "--help" || flag == "-h") => {
            println!("{}", review::HELP);
            Ok(())
        }
        [cmd, flag] if cmd == "review" && flag == "--local-extensions" => {
            println!("{}", signal::EXTENSIONS.join("\n"));
            Ok(())
        }
        [cmd] if cmd == "demo" => gate::demo::run(interactive() && io::stdout().is_terminal()),
        [cmd] if cmd == "--version" => {
            println!("no-sheep {}", env!("CARGO_PKG_VERSION"));
            Ok(())
        }
        [cmd] if cmd == "init" || cmd == "verify" => setup(cmd == "init"),
        [cmd, flag, client, flags @ ..]
            if cmd == "init"
                && flag == "--agent"
                && (client == "codex" || client == "claude")
                && (flags.is_empty() || matches!(flags,[flag] if flag == "--apply")) =>
        {
            let client = client.to_str().unwrap();
            let apply = !flags.is_empty();
            install::run(client, "init", apply)?;
            if apply {
                let file = if client == "codex" {
                    "AGENTS.md"
                } else {
                    "NO-SHEEP.md"
                };
                println!(
                    "Client loading not verified. In a disposable copy, back up {file} and add a fresh project stamp inside its No-Sheep brief.\n\
                     In a new {client} session with project instructions enabled, ask without giving the stamp: \
                     Without tools, quote the project stamp, opening question and stage 5, or say absent.\n\
                     Restore the exact bytes even on failure. If any answer differs, provide the brief manually."
                );
            }
            Ok(())
        }
        [cmd, client, flags @ ..]
            if (cmd == "install" || cmd == "uninstall")
                && (client == "codex" || client == "claude")
                && (flags.is_empty() || matches!(flags,[flag] if flag == "--apply")) =>
        {
            install::run(
                client.to_str().unwrap(),
                cmd.to_str().unwrap(),
                !flags.is_empty(),
            )
        }
        [cmd] if cmd == "plan" && interactive() => {
            let bytes = gate::draft(io::stdin().lock(), io::stderr().lock())?;
            io::stdout()
                .lock()
                .write_all(&bytes)
                .map_err(|e| e.to_string())
        }
        [cmd, file] if cmd == "plan" => gate::plan(Path::new(file)),
        [cmd, flags @ ..] if cmd == "review" || cmd == "gate" => {
            let guided;
            let flags = if cmd == "review"
                && flags.is_empty()
                && interactive()
                && io::stdout().is_terminal()
            {
                guided = review::guide(io::stdin().lock(), io::stderr().lock())?;
                &guided[..]
            } else {
                flags
            };
            let Some((review, gate)) = review::Review::parse(flags, cmd == "gate") else {
                eprintln!("{USAGE}");
                return Ok(ExitCode::from(2));
            };
            if let Some(gate) = gate {
                return gate.run(review);
            }
            review.run()
        }
        [cmd, id] if cmd == "explain" => explain(&id.to_string_lossy()),
        [cmd, file] if cmd == "check" => {
            let path = Path::new(file);
            check(path).map_err(|e| format!("{}: {e}", path.display()))
        }
        _ => {
            eprintln!("{USAGE}");
            return Ok(ExitCode::from(2));
        }
    }?;
    Ok(ExitCode::SUCCESS)
}

#[test]
fn git_output_never_silently_truncates() {
    for len in [0, MAX_GIT_BYTES, MAX_GIT_BYTES + 1, 4 * MAX_GIT_BYTES] {
        let result = read_git_output(io::repeat(b'x').take(len));
        if len <= MAX_GIT_BYTES {
            assert_eq!(result.unwrap(), "x".repeat(len as usize));
        } else {
            assert!(result.unwrap_err().contains("2 MiB"));
        }
    }
    assert!(read_git_output(&[0xff][..]).is_err());
}
