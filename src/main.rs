mod change;
mod context;
mod review;
mod signal;

use std::{
    env, fs,
    io::{self, Read, Write},
    path::Path,
    process::{Command, ExitCode, Stdio},
};

const USAGE: &str = "usage: no-sheep init | verify | explain <rule-id> | check <catalog-path>\n       no-sheep review (--staged | --base <ref>) [--intent <request>] [--json]";
const BRIEF: &[u8] = include_bytes!("../no-sheep-agent.md");
const MAX_GIT_BYTES: u64 = 2 * 1024 * 1024;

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
    let mut child = Command::new("git")
        .args([
            "--no-pager",
            "--no-optional-locks",
            "-c",
            "core.fsmonitor=false",
        ])
        .args(args)
        .env_remove("GIT_DIFF_OPTS")
        .env_remove("GIT_LITERAL_PATHSPECS")
        .env_remove("GIT_GLOB_PATHSPECS")
        .env_remove("GIT_NOGLOB_PATHSPECS")
        .env_remove("GIT_ICASE_PATHSPECS")
        .env("GIT_NO_REPLACE_OBJECTS", "1")
        .env("GIT_NO_LAZY_FETCH", "1")
        .env("GIT_ALLOW_PROTOCOL", "")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("cannot start Git: {e}"))?;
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

fn setup(create: bool) -> Result<(), String> {
    let root = git(&["rev-parse", "--show-toplevel"])
        .map_err(|e| format!("run inside a Git worktree: {e}"))?;
    let path = Path::new(root.strip_suffix('\n').unwrap_or(&root)).join("NO-SHEEP.md");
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
    let meta = path.symlink_metadata().map_err(error)?;
    if !meta.is_file()
        || meta.len() != BRIEF.len() as u64
        || fs::read(&path).map_err(error)? != BRIEF
    {
        return Err(format!(
            "{}: not the bundled brief; inspect it manually. Nothing overwritten.",
            path.display()
        ));
    }
    println!("{} matches the bundled brief.", path.display());
    Ok(())
}

fn explain(id: &str) -> Result<(), String> {
    let catalog: serde_json::Value =
        serde_json::from_str(include_str!("../anti-slop-catalog.json"))
            .map_err(|e| e.to_string())?;
    no_sheep::validate(&catalog)?;
    let rule = catalog["framework"]["rules"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == id)
        .ok_or_else(|| format!("unknown rule: {id}"))?;
    let field = |name: &str| rule[name].as_str().unwrap();
    println!(
        "{id} · {} (candidate)\n{}\nAlternative: {}\nException: {}\nCheck: {}",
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
    let result = match args.as_slice() {
        [cmd] if cmd == "--help" || cmd == "-h" => {
            println!("{USAGE}");
            Ok(())
        }
        [cmd] if cmd == "init" || cmd == "verify" => setup(cmd == "init"),
        [cmd, flags @ ..] if cmd == "review" => {
            let Some(review) = review::Review::parse(flags) else {
                eprintln!("{USAGE}");
                return ExitCode::from(2);
            };
            review.run()
        }
        [cmd, id] if cmd == "explain" => explain(&id.to_string_lossy()),
        [cmd, file] if cmd == "check" => {
            let path = Path::new(file);
            check(path).map_err(|e| format!("{}: {e}", path.display()))
        }
        _ => {
            eprintln!("{USAGE}");
            return ExitCode::from(2);
        }
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            eprintln!("{err}");
            ExitCode::FAILURE
        }
    }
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
