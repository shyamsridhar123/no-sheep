use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};

struct Sandbox(PathBuf);
impl Drop for Sandbox {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

fn run(dir: &Path, args: &[&str], exit: i32) -> String {
    let out = Command::new(env!("CARGO_BIN_EXE_no-sheep"))
        .current_dir(dir)
        .args(args)
        .output()
        .unwrap();
    assert_eq!(out.status.code(), Some(exit), "{args:?}: {out:?}");
    if exit != 0 {
        assert!(!out.stderr.is_empty() && out.stdout.is_empty());
    }
    String::from_utf8(out.stdout).unwrap()
}

#[test]
fn init_at_root_is_repeatable_and_never_repairs_over_user_data() {
    let root = std::env::temp_dir().join(format!("no sheep setup {}", std::process::id()));
    fs::create_dir(&root).unwrap();
    let _cleanup = Sandbox(root.clone());
    let brief = root.join("NO-SHEEP.md");
    run(&root, &["init"], 1);
    assert!(!brief.exists());
    assert!(
        Command::new("git")
            .args(["init", "-q"])
            .current_dir(&root)
            .status()
            .unwrap()
            .success()
    );
    let nested = root.join("src");
    fs::create_dir(&nested).unwrap();
    fs::write(root.join("AGENTS.md"), "keep me").unwrap();
    run(&nested, &["verify"], 1);
    run(&nested, &["init", "--force"], 2);
    assert!(!brief.exists());
    run(&nested, &["init"], 0);
    let modified = brief.metadata().unwrap().modified().unwrap();
    run(&root, &["init"], 0);
    run(&nested, &["verify"], 0);
    assert_eq!(modified, brief.metadata().unwrap().modified().unwrap());
    assert_eq!(
        fs::read(&brief).unwrap(),
        include_bytes!("../no-sheep-agent.md")
    );
    assert!(!nested.join("NO-SHEEP.md").exists());
    assert_eq!(
        fs::read_to_string(root.join("AGENTS.md")).unwrap(),
        "keep me"
    );
    assert!(
        Command::new("git")
            .arg("ls-files")
            .current_dir(&root)
            .output()
            .unwrap()
            .stdout
            .is_empty()
    );
    fs::write(&brief, "custom policy").unwrap();
    run(&root, &["init"], 1);
    run(&root, &["verify"], 1);
    assert_eq!(fs::read_to_string(&brief).unwrap(), "custom policy");
    fs::remove_file(&brief).unwrap();
    fs::create_dir(&brief).unwrap();
    run(&root, &["init"], 1);
    assert!(brief.is_dir());
    #[cfg(unix)]
    {
        fs::remove_dir(&brief).unwrap();
        std::os::unix::fs::symlink("absent", &brief).unwrap();
        run(&root, &["init"], 1);
        assert!(!root.join("absent").exists());
    }
}

#[test]
fn explain_uses_bundled_rule_and_exception_outside_git() {
    let dir = std::env::temp_dir();
    let catalog: serde_json::Value =
        serde_json::from_str(include_str!("../anti-slop-catalog.json")).unwrap();
    let rule = catalog["framework"]["rules"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == "NS04")
        .unwrap();
    let text = run(&dir, &["explain", "NS04"], 0);
    for key in ["title", "exception", "remediation"] {
        assert!(text.contains(rule[key].as_str().unwrap()));
    }
    run(&dir, &["explain", "NS4"], 1);
    run(&dir, &["explain"], 2);
    assert!(run(&dir, &["--help"], 0).contains("check"));
}
