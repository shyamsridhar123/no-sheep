use std::{
    env, fs,
    path::PathBuf,
    process::{self, Command},
    sync::atomic::{AtomicUsize, Ordering},
};

const CLI: &str = env!("CARGO_BIN_EXE_no-sheep");
const BRIEF: &str = "NO-SHEEP.md";
const CLIENTS: [(&str, &str); 2] = [("codex", "AGENTS.md"), ("claude", "CLAUDE.md")];

struct Repo(PathBuf);

impl Drop for Repo {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

impl Repo {
    fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let path = env::temp_dir().join(format!("no-sheep install {}-{id}", process::id()));
        fs::create_dir(&path).unwrap();
        let repo = Self(path);
        repo.run("git", &["init", "-q"], 0);
        repo
    }

    fn run(&self, program: &str, args: &[&str], code: i32) -> String {
        let mut cmd = Command::new(program);
        for (key, _) in env::vars_os() {
            if key.to_string_lossy().starts_with("GIT_") {
                cmd.env_remove(key);
            }
        }
        let out = cmd
            .current_dir(&self.0)
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", self.0.join(".git/no-global-config"))
            .env("GIT_CEILING_DIRECTORIES", self.0.parent().unwrap())
            .args(args)
            .output()
            .unwrap();
        assert_eq!(out.status.code(), Some(code), "{args:?}: {out:?}");
        String::from_utf8(out.stdout).unwrap()
    }
}

#[test]
fn codex_round_trip() {
    round_trip("codex", "AGENTS.md", "CLAUDE.md");
}

#[test]
fn claude_round_trip() {
    round_trip("claude", "CLAUDE.md", "AGENTS.md");
}

fn round_trip(client: &str, file: &str, other: &str) {
    let repo = Repo::new();
    let path = repo.0.join(file);
    let sibling = repo.0.join(other);
    fs::write(&sibling, "other client\n").unwrap();
    repo.run("git", &["add", other], 0);
    let index = repo.0.join(".git/index");
    let staged = fs::read(&index).unwrap();
    repo.run(CLI, &["init"], 0);
    let brief = repo.0.join(BRIEF);
    let bundled = fs::read(&brief).unwrap();
    let run = |args: &[&str]| {
        let stdout = repo.run(CLI, args, 0);
        assert_eq!(fs::read(&sibling).unwrap(), b"other client\n");
        assert_eq!(fs::read(&index).unwrap(), staged);
        assert_eq!(fs::read(&brief).unwrap(), bundled);
        stdout
    };
    for original in [
        None,
        Some(""),
        Some("keep me"),
        Some("café\r\n東京\r\n"),
        Some("line\n"),
    ] {
        if let Some(text) = original {
            fs::write(&path, text).unwrap();
        }
        let restored = || match original {
            Some(text) => assert_eq!(fs::read(&path).unwrap(), text.as_bytes()),
            None => assert_eq!(
                path.symlink_metadata().unwrap_err().kind(),
                std::io::ErrorKind::NotFound
            ),
        };
        assert!(run(&["install", client]).contains(file));
        restored();
        run(&["install", client, "--apply"]);
        let installed = fs::read_to_string(&path).unwrap();
        assert!(installed.contains(BRIEF) && installed.contains(original.unwrap_or_default()));
        if client == "codex" {
            let portable = include_str!("../no-sheep-agent.md")
                .split_once("## Only when contributing to No-Sheep")
                .unwrap()
                .0;
            assert!(installed.contains(portable.trim()));
            assert!(!installed.contains("## Only when contributing to No-Sheep"));
        }
        run(&["install", client, "--apply"]);
        assert_eq!(fs::read_to_string(&path).unwrap(), installed);
        assert!(run(&["uninstall", client]).contains(file));
        assert_eq!(fs::read_to_string(&path).unwrap(), installed);
        for _ in 0..2 {
            run(&["uninstall", client, "--apply"]);
            restored();
        }
    }
}

#[test]
fn install_requires_a_verified_brief_even_for_preview() {
    for (client, file) in CLIENTS {
        let repo = Repo::new();
        let brief = repo.0.join(BRIEF);
        let refuse = || {
            for args in [&["install", client][..], &["install", client, "--apply"]] {
                repo.run(CLI, args, 1);
                assert!(!repo.0.join(file).exists());
            }
        };
        refuse();
        assert!(!brief.exists());
        repo.run(CLI, &["init"], 0);
        let mut edited = fs::read(&brief).unwrap();
        edited[0] ^= 1;
        fs::write(&brief, &edited).unwrap();
        refuse();
        assert_eq!(fs::read(&brief).unwrap(), edited);
    }
}

#[test]
fn manual_references_and_edited_blocks_are_not_owned() {
    for (client, file) in CLIENTS {
        let repo = Repo::new();
        repo.run(CLI, &["init"], 0);
        let path = repo.0.join(file);
        let refuse = |text: &str| {
            fs::write(&path, text).unwrap();
            for action in ["uninstall", "install"] {
                for args in [&[action, client][..], &[action, client, "--apply"]] {
                    repo.run(CLI, args, 1);
                    assert_eq!(fs::read_to_string(&path).unwrap(), text);
                }
            }
        };
        refuse("Read [local guidance](NO-SHEEP.md).\n");
        fs::remove_file(&path).unwrap();
        repo.run(CLI, &["install", client, "--apply"], 0);
        let installed = fs::read_to_string(&path).unwrap();
        assert!(installed.contains(BRIEF));
        refuse(&installed.replace(BRIEF, "NO-SHEEP.md (edited)"));
        refuse(&installed.replace(BRIEF, "LOCAL.md"));
    }
}

#[cfg(any(unix, windows))]
#[test]
fn refuse_client_and_brief_symlinks() {
    #[cfg(unix)]
    use std::os::unix::fs::symlink;
    #[cfg(windows)]
    use std::os::windows::fs::symlink_file as symlink;

    let repo = Repo::new();
    repo.run(CLI, &["init"], 0);
    let path = repo.0.join("AGENTS.md");
    let target = repo.0.join("user.md");
    fs::write(&target, "keep").unwrap();
    let link = symlink(&target, &path);
    #[cfg(windows)]
    if link.as_ref().is_err_and(|e| e.raw_os_error() == Some(1314)) {
        eprintln!("symlink privilege unavailable");
        return;
    }
    link.unwrap();
    for action in ["install", "uninstall"] {
        repo.run(CLI, &[action, "codex", "--apply"], 1);
        assert_eq!(fs::read_link(&path).unwrap(), target);
        assert_eq!(fs::read(&target).unwrap(), b"keep");
    }
    fs::remove_file(&path).unwrap();
    let brief = repo.0.join(BRIEF);
    let copy = repo.0.join("copy.md");
    fs::rename(&brief, &copy).unwrap();
    symlink(&copy, &brief).unwrap();
    repo.run(CLI, &["install", "codex", "--apply"], 1);
    assert_eq!(fs::read_link(&brief).unwrap(), copy);
    assert!(!path.exists());
}

#[test]
fn invalid_client_or_arguments_are_usage_errors() {
    let repo = Repo::new();
    repo.run(CLI, &["init"], 0);
    for action in ["install", "uninstall"] {
        repo.run(CLI, &[action], 2);
        repo.run(CLI, &[action, "unknown", "--apply"], 2);
        repo.run(CLI, &[action, "codex", "--force"], 2);
        repo.run(CLI, &[action, "claude", "--apply", "--apply"], 2);
    }
    assert!(!repo.0.join("AGENTS.md").exists() && !repo.0.join("CLAUDE.md").exists());
}
