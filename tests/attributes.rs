use serde_json::Value;
use std::{
    env, fs,
    path::PathBuf,
    process::{self, Command, Output},
};

struct Repo(PathBuf);

impl Drop for Repo {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

impl Repo {
    fn run(&self, dir: &str, program: &str, args: &[&str]) -> Output {
        let mut cmd = Command::new(program);
        for (key, _) in env::vars_os() {
            if key.to_string_lossy().starts_with("GIT_") {
                cmd.env_remove(key);
            }
        }
        cmd.current_dir(self.0.join(dir))
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_ATTR_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", self.0.join(".git/no-global-config"))
            .env("GIT_CEILING_DIRECTORIES", self.0.parent().unwrap())
            .args(args)
            .output()
            .unwrap()
    }

    fn git(&self, args: &[&str]) -> String {
        let out = self.run("", "git", args);
        assert!(out.status.success(), "{args:?}: {out:?}");
        String::from_utf8(out.stdout).unwrap()
    }
}

fn check_attributes(staged: bool) {
    let path = env::temp_dir().join(format!("no-sheep attributes {}-{staged}", process::id()));
    fs::create_dir(&path).unwrap();
    let repo = Repo(path);
    repo.git(&["init", "-b", "main"]);
    repo.git(&["config", "user.name", "Reviewer"]);
    repo.git(&["config", "user.email", "review@example.invalid"]);
    fs::create_dir(repo.0.join("app")).unwrap();
    let file = repo.0.join("app/test.js");
    let attrs = repo.0.join("app/.gitattributes");
    fs::write(&file, "start\n\nbefore\n").unwrap();
    repo.git(&["add", "-A"]);
    repo.git(&["commit", "-m", "initial"]);
    let base = repo.git(&["rev-parse", "HEAD"]);
    let scope = if staged {
        &["review", "--staged", "--json"][..]
    } else {
        &["review", "--base", base.trim(), "--json"][..]
    };
    fs::write(&file, "start\n\nafter\n").unwrap();
    for binary in [false, true] {
        if binary {
            fs::write(&attrs, "test.js -diff\n").unwrap();
        }
        repo.git(&["add", "-A"]);
        if !staged {
            repo.git(&["commit", "-m", "selected"]);
        }
        let expected = if staged {
            repo.git(&["diff", "--cached"])
        } else {
            repo.git(&["diff", base.trim(), "HEAD"])
        };
        repo.git(&["config", "diff.suppressBlankEmpty", "true"]);
        let override_rule = if binary {
            "test.js diff\n"
        } else {
            "test.js -diff\n"
        };
        fs::write(&attrs, override_rule).unwrap();
        if !staged {
            repo.git(&["add", "-A"]);
        }
        let index = fs::read(repo.0.join(".git/index")).unwrap();
        let objects = repo.git(&["count-objects", "-v"]);
        for dir in ["app", ""] {
            let out = repo.run(dir, env!("CARGO_BIN_EXE_no-sheep"), scope);
            if binary {
                assert_eq!(out.status.code(), Some(1), "{out:?}");
                assert!(out.stdout.is_empty());
                assert!(String::from_utf8_lossy(&out.stderr).contains("unsupported binary change"));
            } else {
                assert!(out.status.success(), "{out:?}");
                let packet: Value = serde_json::from_slice(&out.stdout).unwrap();
                assert_eq!(packet["patch"], expected);
            }
        }
        assert_eq!(fs::read(repo.0.join(".git/index")).unwrap(), index);
        assert_eq!(repo.git(&["count-objects", "-v"]), objects);
        assert_eq!(fs::read_to_string(&attrs).unwrap(), override_rule);
    }
}

#[test]
fn staged_uses_index_attributes() {
    check_attributes(true);
}

#[test]
fn base_uses_head_attributes() {
    check_attributes(false);
}
