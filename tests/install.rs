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

    fn blob(&self, text: &str) -> String {
        fs::write(self.0.join("hash-input"), text).unwrap();
        self.run("git", &["hash-object", "--no-filters", "hash-input"], 0)
            .trim_end()
            .to_owned()
    }

    fn refuse(&self, client: &str, file: &str, text: &str) {
        let path = self.0.join(file);
        fs::write(&path, text).unwrap();
        for action in ["uninstall", "install"] {
            for args in [&[action, client][..], &[action, client, "--apply"]] {
                self.run(CLI, args, 1);
                assert_eq!(fs::read_to_string(&path).unwrap(), text);
            }
        }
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

const OLD: &str = "From [NO-SHEEP.md](NO-SHEEP.md):\n\n# No-Sheep · Coding instructions\n\nPrior portable guidance.";

fn current_reference() -> String {
    let portable = include_str!("../no-sheep-agent.md")
        .split_once("## Only when contributing to No-Sheep")
        .unwrap()
        .0
        .trim();
    format!("From [NO-SHEEP.md](NO-SHEEP.md):\n\n{portable}")
}

// Build the on-disk record independently of the CLI and its bundled brief.
fn codex_v2(repo: &Repo, original: Option<&str>, reference: &str) -> String {
    let (prefix, owner) = match original {
        None => (String::new(), "created".to_owned()),
        Some(text) => (format!("{text}\n\n"), repo.blob(text)),
    };
    let id = repo.blob(&format!("{owner}\n{reference}"));
    format!("{prefix}<!-- no-sheep:v2 codex {owner} {id} -->\n{reference}\n<!-- /no-sheep -->\n")
}

#[test]
fn upgraded_codex_previews_and_removes_the_exact_previous_projection() {
    let repo = Repo::new();
    let path = repo.0.join("AGENTS.md");
    let brief = repo.0.join(BRIEF);
    fs::write(&brief, "prior brief").unwrap();
    for original in [None, Some(""), Some("café\r\n東京")] {
        let old = codex_v2(&repo, original, OLD);
        fs::write(&path, &old).unwrap();
        let preview = repo.run(CLI, &["uninstall", "codex"], 0);
        let suffix = old.strip_prefix(original.unwrap_or_default()).unwrap();
        assert_eq!(
            preview,
            format!("Preview only: remove from AGENTS.md (use --apply to confirm)\n{suffix}\n")
        );
        assert_eq!(fs::read_to_string(&path).unwrap(), old);
        repo.run(CLI, &["uninstall", "codex", "--apply"], 0);
        match original {
            Some(text) => assert_eq!(fs::read(&path).unwrap(), text.as_bytes()),
            None => assert!(!path.try_exists().unwrap()),
        }
        assert_eq!(fs::read(&brief).unwrap(), b"prior brief");
    }
}

#[test]
fn stale_codex_is_not_silently_kept_or_migrated() {
    let repo = Repo::new();
    let path = repo.0.join("AGENTS.md");
    repo.run(CLI, &["init"], 0);
    let old = codex_v2(&repo, None, OLD);
    fs::write(&path, &old).unwrap();
    for args in [&["install", "codex"][..], &["install", "codex", "--apply"]] {
        repo.run(CLI, args, 1);
        assert_eq!(fs::read_to_string(&path).unwrap(), old);
    }
    repo.run(CLI, &["uninstall", "codex", "--apply"], 0);
    assert!(!path.try_exists().unwrap());
}

#[test]
fn codex_rejects_edited_or_ambiguous_previous_projections() {
    let repo = Repo::new();
    repo.run(CLI, &["init"], 0);
    let refuse = |text: &str| repo.refuse("codex", "AGENTS.md", text);
    let old = codex_v2(&repo, Some("keep me"), OLD);
    refuse(&old.replace("keep me", "keep ME"));
    refuse(&old.replace("Prior", "Other"));
    let absent = codex_v2(&repo, None, OLD);
    refuse(&format!(
        "\n\n{}",
        absent.replace("created", &repo.blob(""))
    ));
    refuse(&old.replace("v2", "v3"));
    refuse(&format!("{old}more instructions"));
    refuse(&format!("{old}{old}"));
    refuse(&codex_v2(
        &repo,
        None,
        &format!("{OLD}\n<!-- /no-sheep -->"),
    ));
    refuse(&codex_v2(&repo, None, "user instructions"));
    refuse(&format!(
        "<!-- no-sheep:v1 codex created -->\n{OLD}\n<!-- /no-sheep -->\n"
    ));
}

#[test]
fn codex_v1_preserves_current_blocks_and_removes_the_original_link_only_format() {
    let repo = Repo::new();
    repo.run(CLI, &["init"], 0);
    let path = repo.0.join("AGENTS.md");
    let current = format!(
        "<!-- no-sheep:v1 codex created -->\n{}\n<!-- /no-sheep -->\n",
        current_reference()
    );
    fs::write(&path, &current).unwrap();
    repo.run(CLI, &["install", "codex", "--apply"], 0);
    assert_eq!(fs::read_to_string(&path).unwrap(), current);
    repo.run(CLI, &["uninstall", "codex", "--apply"], 0);
    assert!(!path.try_exists().unwrap());

    repo.refuse(
        "codex",
        "AGENTS.md",
        &current.replace("\n<!-- /no-sheep", "!\n<!-- /no-sheep"),
    );

    // Frozen output of 0c53b9f for a previously absent AGENTS.md.
    let link = "<!-- no-sheep:v1 codex created -->\nBefore implementing or reviewing a change, read NO-SHEEP.md at the repository root and apply its portable instructions.\n<!-- /no-sheep -->\n";
    fs::write(&path, link).unwrap();
    assert!(repo.run(CLI, &["uninstall", "codex"], 0).contains(link));
    repo.run(CLI, &["uninstall", "codex", "--apply"], 0);
    assert!(!path.try_exists().unwrap());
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
            assert_eq!(installed, codex_v2(&repo, original, &current_reference()));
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
        let refuse = |text: &str| repo.refuse(client, file, text);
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

#[test]
fn ns708_setup_previews_both_files_and_preserves_user_content() {
    for (client, name) in [("codex", "AGENTS.md"), ("claude", "CLAUDE.md")] {
        let repo = Repo::new();
        let path = repo.0.join(name);
        let brief = repo.0.join(BRIEF);
        let user = "User instructions\r\n";
        fs::write(&path, user).unwrap();
        let preview = repo.run(CLI, &["init", "--agent", client], 0);
        assert!(preview.contains(BRIEF) && preview.contains(name) && preview.contains("--apply"));
        assert!(!brief.exists());
        assert_eq!(fs::read_to_string(&path).unwrap(), user);
        let apply = ["init", "--agent", client, "--apply"];
        fs::write(&path, "manual NO-SHEEP.md reference").unwrap();
        repo.run(CLI, &apply, 1);
        assert!(!brief.exists());
        fs::write(&path, user).unwrap();
        fs::write(&brief, "local edits").unwrap();
        repo.run(CLI, &apply, 1);
        assert_eq!(fs::read_to_string(&path).unwrap(), user);
        assert_eq!(fs::read_to_string(&brief).unwrap(), "local edits");
        fs::remove_file(&brief).unwrap();
        let original = path.metadata().unwrap().permissions();
        let mut readonly = original.clone();
        readonly.set_readonly(true);
        fs::set_permissions(&path, readonly).unwrap();
        repo.run(CLI, &apply, 1);
        fs::set_permissions(&path, original).unwrap();
        assert!(
            !brief.exists(),
            "a known write failure must not create the brief"
        );
        assert_eq!(fs::read_to_string(&path).unwrap(), user);
        let check = "fresh project stamp";
        assert!(!preview.contains(check));
        let applied = repo.run(CLI, &apply, 0);
        let challenge_file = if client == "codex" { name } else { BRIEF };
        let backup = format!("back up {challenge_file}");
        for message in [check, "not verified", &backup, "Restore the exact bytes"] {
            assert!(applied.contains(message), "{applied}");
        }
        repo.run(CLI, &["verify"], 0);
        let installed = fs::read_to_string(&path).unwrap();
        assert!(installed.starts_with(user) && installed.contains(BRIEF));
        assert!(repo.run(CLI, &apply, 0).contains(check));
        assert_eq!(fs::read_to_string(&path).unwrap(), installed);
        // A temporary stamp must not cause us to discard changes or leave an unremovable block.
        let probe = repo.0.join(challenge_file);
        let saved = fs::read(&probe).unwrap();
        let stamped = String::from_utf8(saved.clone()).unwrap().replacen(
            "## Proof-Driven Development",
            "Project stamp: sample-42\n\n## Proof-Driven Development",
            1,
        );
        assert_ne!(stamped.as_bytes(), saved);
        fs::write(&probe, &stamped).unwrap();
        repo.run(CLI, &apply, 1);
        assert_eq!(fs::read_to_string(&probe).unwrap(), stamped);
        fs::write(&probe, saved).unwrap();
        repo.run(CLI, &["verify"], 0);
        let removed = repo.run(CLI, &["uninstall", client, "--apply"], 0);
        assert!(!removed.contains(check));
        assert_eq!(fs::read_to_string(&path).unwrap(), user);
        assert!(brief.exists());
    }
}

#[cfg(windows)]
#[test]
fn ns708_failed_instruction_rename_leaves_a_reusable_brief() {
    use std::os::windows::fs::OpenOptionsExt;

    for (client, name) in CLIENTS {
        let repo = Repo::new();
        let path = repo.0.join(name);
        let original = b"Existing instructions\r\n";
        fs::write(&path, original).unwrap();
        let apply = ["init", "--agent", client, "--apply"];
        // Permit the write preflight but deny delete sharing for the final rename.
        let lock = fs::File::options()
            .read(true)
            .share_mode(1 | 2)
            .open(&path)
            .unwrap();
        repo.run(CLI, &apply, 1);
        assert_eq!(fs::read(&path).unwrap(), original);
        for entry in fs::read_dir(&repo.0).unwrap() {
            let name = entry.unwrap().file_name();
            assert!(!name.to_string_lossy().ends_with(".tmp"), "left {name:?}");
        }
        repo.run(CLI, &["verify"], 0);
        drop(lock);

        repo.run(CLI, &apply, 0);
        let installed = fs::read_to_string(&path).unwrap();
        assert!(installed.as_bytes().starts_with(original) && installed.contains(BRIEF));
        repo.run(CLI, &apply, 0);
        assert_eq!(fs::read_to_string(&path).unwrap(), installed);
        repo.run(CLI, &["uninstall", client, "--apply"], 0);
        assert_eq!(fs::read(path).unwrap(), original);
        repo.run(CLI, &["verify"], 0);
    }
}

#[cfg(any(unix, windows))]
#[test]
fn ns708_refuses_inaccessible_writes_even_when_mode_looks_writable() {
    let repo = Repo::new();
    let path = repo.0.join("AGENTS.md");
    fs::write(&path, "Keep this").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        // A group write bit does not grant the owner write access.
        fs::set_permissions(&path, fs::Permissions::from_mode(0o464)).unwrap();
        if fs::File::options().write(true).open(&path).is_ok() {
            return; // Privileged test user, e.g. root in a container.
        }
    }
    #[cfg(windows)]
    let _lock = {
        use std::os::windows::fs::OpenOptionsExt;
        // Allow reads and renames but not a write open.
        fs::File::options()
            .read(true)
            .share_mode(1 | 4)
            .open(&path)
            .unwrap()
    };
    assert!(!path.metadata().unwrap().permissions().readonly());
    repo.run(CLI, &["init", "--agent", "codex"], 0);
    repo.run(CLI, &["init", "--agent", "codex", "--apply"], 1);
    assert!(!repo.0.join(BRIEF).exists());
    assert_eq!(fs::read_to_string(path).unwrap(), "Keep this");
}
