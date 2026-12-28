use serde_json::{Value, json};
use std::{
    env::{self, consts::EXE_SUFFIX},
    fs,
    path::PathBuf,
    process::{self, Command},
    sync::{
        OnceLock,
        atomic::{AtomicUsize, Ordering},
    },
};

const CLI: &str = env!("CARGO_BIN_EXE_no-sheep");
const INTENT: &str = "Show the order total in €";
const ALLOW: &str = "--allow-disclosure";

// PATH contains only these three executables. Forward Git by absolute path, never a reviewer.
const FAKE: &str = r##"
use std::{env, fs, io::{self, Write}, process::{self, Command}};
fn main() {
    let exe = env::current_exe().unwrap();
    let name = exe.file_stem().unwrap().to_str().unwrap();
    let dir = exe.parent().unwrap();
    if name == "git" {
        // Change the handoff when collection starts, or the selection as the packet is hashed.
        if dir.join("next-result").exists() {
            fs::copy(dir.join("new-index"), dir.join("repo/.git/index")).unwrap();
            fs::rename(dir.join("next-result"), dir.join("repo/result.json")).unwrap();
        }
        if env::args_os().rev().take(2).eq(["--stdin", "hash-object"]) {
            for path in [".git/index", ".git/HEAD", ".git/refs/heads/base", "event.json"] {
                let next = dir.join("late").join(path);
                if next.exists() { fs::rename(next, dir.join("repo").join(path)).unwrap(); }
            }
        }
        // The gate looks up the pinned precedent after building the packet.
        if env::args_os().last().is_some_and(|arg| arg == ":(top,literal)order.txt") && dir.join("restage").exists() {
            fs::rename(dir.join("restage"), dir.join("repo/.git/index")).unwrap();
        }
        let status = Command::new(env!("REAL_GIT")).args(env::args_os().skip(1)).status().unwrap();
        process::exit(status.code().unwrap_or(1));
    }
    // Record process entry even if an argument or environment assertion fails.
    let mut calls = fs::OpenOptions::new().create(true).append(true).open(dir.join("calls")).unwrap();
    writeln!(calls, "{name}").unwrap();
    assert!(!env::current_dir().unwrap().starts_with(dir.join("repo")));
    assert_eq!(env::var_os("HOME").as_deref(), Some(dir.as_os_str()));
    for (key, _) in env::vars_os() {
        let key = key.to_string_lossy();
        assert!(!key.starts_with("GIT_"));
        for excluded in ["PWD", "OLDPWD", "INIT_CWD"] {
            assert!(!key.eq_ignore_ascii_case(excluded));
        }
    }
    let args:Vec<_>=env::args().collect();
    let pair=|a:&str,b:&str| args.windows(2).any(|p| p==[a,b]);
    if name=="codex" {assert!(pair("--sandbox", "read-only") && pair("--disable", "shell_tool"));}
    else {assert!(pair("--tools", "") && pair("--permission-mode", "dontAsk"));}
    let input = io::read_to_string(io::stdin()).unwrap();
    fs::write(dir.join("input"), &input).unwrap();
    let packet = input.lines().last().unwrap();
    let mut id = packet.split_once(r#""evidenceId""#).unwrap().1.split('"').nth(1).unwrap();
    let mode = fs::read_to_string(dir.join("mode")).unwrap_or_default();
    match mode.as_str() {
        "observed" => return println!(r#"{{"version":1,"evidenceId":"{id}","outcome":"findings","findings":[{{"path":"order.txt","line":1,"side":"new","rule":"NS01","requirement":"Display only","precedent":"Display","cost":"Write","alternative":"Drop write","preserve":"Format","check":"Open once","observed":"Test ran and passed"}}]}}"#),
        "malformed" => return println!("not JSON"),
        "stale" => id = "wrong",
        "relabel" => { fs::copy(dir.join("next-event"), dir.join("repo/event.json")).unwrap(); }
        "drift" => { fs::copy(dir.join("new-index"), dir.join("repo/.git/index")).unwrap(); }
        _ => ()
    }
    println!(r#"{{"version":1,"evidenceId":"{id}","outcome":"ask","question":"Record opens?"}}"#);
    if mode == "oversized" { print!("{}", " ".repeat(1 << 20)); }
    if mode == "nonzero" { process::exit(7); }
}
"##;

fn check(cmd: &mut Command) {
    let status = cmd.status().unwrap();
    assert!(status.success(), "{cmd:?}: {status}");
}

struct Repo(PathBuf);

impl Drop for Repo {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

impl Repo {
    fn new() -> Self {
        static FAKE_BIN: OnceLock<(Vec<u8>, fs::Permissions)> = OnceLock::new();
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let dir = env::temp_dir().join(format!("no-sheep reviewer {}-{id}", process::id()));
        fs::create_dir(&dir).unwrap();
        let repo = Self(dir);
        let dir = &repo.0;
        let (bytes, permissions) = FAKE_BIN.get_or_init(|| {
            let git = env::split_paths(&env::var_os("PATH").unwrap())
                .filter(|p| p.is_absolute())
                .map(|p| p.join(format!("git{EXE_SUFFIX}")))
                .find(|p| p.is_file())
                .unwrap();
            fs::write(dir.join("fake.rs"), FAKE).unwrap();
            check(
                Command::new("rustc")
                    .current_dir(dir)
                    .env("REAL_GIT", git)
                    .args(["--edition=2024", "fake.rs"]),
            );
            let bin = dir.join(format!("fake{EXE_SUFFIX}"));
            (
                fs::read(&bin).unwrap(),
                fs::metadata(bin).unwrap().permissions(),
            )
        });
        for name in ["git", "codex", "claude"] {
            let path = dir.join(format!("{name}{EXE_SUFFIX}"));
            fs::write(&path, bytes).unwrap();
            fs::set_permissions(path, permissions.clone()).unwrap();
        }
        fs::create_dir(dir.join("repo")).unwrap();
        check(repo.command("git").args(["init", "-q"]));
        repo
    }

    fn command(&self, program: &str) -> Command {
        let mut cmd = Command::new(program);
        cmd.env_clear()
            .current_dir(self.0.join("repo"))
            .env("PATH", &self.0)
            .env("HOME", &self.0)
            .env("TMP", &self.0)
            .env("TEMP", &self.0)
            .env("TMPDIR", &self.0)
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", self.0.join("no-config"))
            .env("GIT_CEILING_DIRECTORIES", &self.0);
        if let Some(root) = env::var_os("SystemRoot") {
            cmd.env("SystemRoot", root);
        }
        cmd
    }

    fn stage(&self, text: &str, index: &str) {
        fs::write(self.0.join("repo/order.txt"), text).unwrap();
        check(
            self.command("git")
                .env("GIT_INDEX_FILE", self.0.join(index))
                .args(["add", "order.txt"]),
        );
    }

    fn staged() -> Self {
        let repo = Self::new();
        repo.stage("saveRecentOrder(order.id)\n", "repo/.git/index");
        repo
    }

    fn review(&self, args: &[&str], ci: Option<&str>, code: i32) -> Value {
        self.review_scope(&["--staged"], args, ci, code)
    }

    fn review_scope(&self, scope: &[&str], args: &[&str], ci: Option<&str>, code: i32) -> Value {
        let mut cmd = self.command(CLI);
        for key in ["pWd", "OldPwd", "Init_Cwd", "PWD", "OLDPWD", "INIT_CWD"] {
            cmd.env(key, self.0.join("repo"));
        }
        if let Some(key) = ci {
            cmd.env(key, "true");
        }
        let out = cmd
            .arg("review")
            .args(scope)
            .args(args)
            .arg("--json")
            .output()
            .unwrap();
        assert_eq!(out.status.code(), Some(code), "{args:?}: {out:?}");
        if code != 0 {
            assert!(out.stdout.is_empty() && !out.stderr.is_empty(), "{out:?}");
            return Value::Null;
        }
        serde_json::from_slice(&out.stdout).unwrap()
    }
}

fn approved(client: &str) -> [&str; 6] {
    ["--intent", INTENT, "--reviewer", client, ALLOW, "current"]
}

#[test]
fn ns509_only_the_chosen_client_receives_the_staged_packet() {
    for client in ["codex", "claude"] {
        let repo = Repo::staged();
        fs::write(repo.0.join("repo/order.txt"), "unstaged only").unwrap();
        let packet = repo.review(&["--intent", INTENT], None, 0);
        assert_eq!(packet["status"], "pending_review");
        assert_eq!(packet["intent"], INTENT);
        assert!(!repo.0.join("calls").exists());
        let report = repo.review(&approved(client), None, 0);
        assert_eq!(
            fs::read_to_string(repo.0.join("calls")).unwrap(),
            format!("{client}\n")
        );
        let input = fs::read_to_string(repo.0.join("input")).unwrap();
        let (instructions, line) = input.trim_end().rsplit_once('\n').unwrap();
        assert!(!instructions.trim().is_empty() && !input.contains("unstaged only"));
        assert_eq!(serde_json::from_str::<Value>(line).unwrap(), packet);
        assert_eq!(report["status"], "ask");
        assert_eq!(report["question"], "Record opens?");
        assert_eq!(report["reviewer"], client);
        assert_eq!(report["evidenceId"], packet["evidenceId"]);
    }
}

fn committed() -> Repo {
    let repo = Repo::new();
    let commit = || {
        check(repo.command("git").args([
            "-c",
            "user.name=Reviewer",
            "-c",
            "user.email=review@example.invalid",
            "commit",
            "-q",
            "--allow-empty",
            "-m",
            "fixture",
        ]));
    };
    commit();
    check(repo.command("git").args(["branch", "base"]));
    repo.stage("saveRecentOrder(order.id)\n", "repo/.git/index");
    commit();
    repo
}

fn reply(packet: &Value) -> String {
    json!({
        "version":1, "evidenceId":packet["evidenceId"],
        "outcome":"no_findings", "reviewedScope":"order"
    })
    .to_string()
}

fn event(packet: &Value, number: u64) -> String {
    json!({
        "number": number,
        "pull_request": {"base": {"sha": packet["baseTip"]}, "head": {"sha": packet["to"]}}
    })
    .to_string()
}

const FILE_REVIEW: [&str; 4] = ["--intent", INTENT, "--result", "result.json"];

#[test]
fn ns504_does_not_pick_up_a_new_handoff_during_git_selection() {
    let repo = Repo::staged();
    let next = repo.review(&["--intent", INTENT], None, 0);
    fs::copy(repo.0.join("repo/.git/index"), repo.0.join("new-index")).unwrap();
    repo.stage("display(order)\n", "repo/.git/index");
    let first = repo.review(&["--intent", INTENT], None, 0);
    fs::write(repo.0.join("repo/result.json"), reply(&first)).unwrap();
    fs::write(repo.0.join("next-result"), reply(&next)).unwrap();
    repo.review(&FILE_REVIEW, None, 1);
    // The new response and index really do match on a fresh invocation.
    assert_eq!(
        repo.review(&FILE_REVIEW, None, 0)["evidenceId"],
        next["evidenceId"]
    );
}

#[test]
fn ns504_rejects_selection_drift_while_hashing_the_packet() {
    let repo = committed();
    let base = ["--base", "base"];
    let packet = repo.review_scope(&base, &["--intent", INTENT], None, 0);
    fs::write(repo.0.join("repo/event.json"), event(&packet, 7)).unwrap();
    fs::write(repo.0.join("repo/result.json"), reply(&packet)).unwrap();
    fs::create_dir_all(repo.0.join("late/.git/refs/heads")).unwrap();
    for (path, replacement, scope) in [
        (
            ".git/HEAD",
            format!("{}\n", packet["baseTip"].as_str().unwrap()),
            base,
        ),
        (
            ".git/refs/heads/base",
            format!("{}\n", packet["to"].as_str().unwrap()),
            base,
        ),
        (
            "event.json",
            event(&packet, 8),
            ["--pr-event", "event.json"],
        ),
    ] {
        let current = repo.0.join("repo").join(path);
        let original = fs::read(&current).unwrap();
        fs::write(repo.0.join("late").join(path), &replacement).unwrap();
        repo.review_scope(&scope, &FILE_REVIEW, None, 1);
        assert_eq!(fs::read_to_string(&current).unwrap(), replacement);
        fs::write(current, original).unwrap();
    }
    repo.stage("display(order)\n", "repo/.git/index");
    let staged = repo.review(&["--intent", INTENT], None, 0);
    fs::write(repo.0.join("repo/result.json"), reply(&staged)).unwrap();
    repo.stage("another edit\n", "late/.git/index");
    repo.review(&FILE_REVIEW, None, 1);
}

#[test]
fn ns512_rejects_restaging_during_precedent_lookup() {
    let repo = committed();
    let plan = json!({"version":1,"intent":INTENT,"precedent":"order.txt","requireReview":true,
        "files":[{"path":"order.txt","why":"Show the total"}],
        "checks":[{"id":"total","before":"absent","expected":"visible"},
                  {"id":"history","before":"once","expected":"once"}]});
    fs::write(repo.0.join("repo/plan.json"), plan.to_string()).unwrap();
    let pin = repo
        .command(CLI)
        .args(["plan", "plan.json"])
        .output()
        .unwrap();
    assert!(pin.status.success());
    let pin = String::from_utf8(pin.stdout).unwrap();
    repo.stage(
        "showTotal(order.total)\nsaveRecentOrder(order.id)\n",
        "repo/.git/index",
    );
    let packet = repo.review(&["--intent", INTENT], None, 0);
    fs::write(repo.0.join("repo/result.json"), reply(&packet)).unwrap();
    let proof = json!({"version":1,"planId":pin.trim(),"evidenceId":packet["evidenceId"],
        "observations":[{"id":"total","before":"absent","after":"visible"},
                        {"id":"history","before":"once","after":"once"}],"reductions":[]});
    fs::write(repo.0.join("repo/proof.json"), proof.to_string()).unwrap();
    let gate = |args: &[&str]| {
        repo.command(CLI)
            .args(["gate", "--staged", "--json", "--plan", "plan.json"])
            .args(["--pin", pin.trim()])
            .args(args)
            .output()
            .unwrap()
    };
    let request: &[&str] = &["--review-packet"];
    let blocked = gate(request);
    assert_eq!(blocked.status.code(), Some(3));
    assert_eq!(
        serde_json::from_slice::<Value>(&blocked.stdout).unwrap()["reviewPacket"],
        packet
    );
    let proof = &["--proof", "proof.json", "--result", "result.json"];
    let current = gate(proof);
    assert!(current.status.success());
    assert_eq!(
        serde_json::from_slice::<Value>(&current.stdout).unwrap()["status"],
        "satisfied"
    );

    let index = repo.0.join("repo/.git/index");
    let original = fs::read(&index).unwrap();
    for args in [request, proof] {
        repo.stage("different change\n", "restage");
        let changed = gate(args);
        assert!(!repo.0.join("restage").exists());
        assert_eq!(changed.status.code(), Some(1), "{args:?}");
        assert!(changed.stdout.is_empty());
        assert!(String::from_utf8_lossy(&changed.stderr).contains("index changed"));
        fs::write(&index, &original).unwrap();
    }
}

#[test]
fn ns509_pr_labels_stay_local_under_the_same_pinned_consent() {
    let repo = committed();
    let base = ["--base", "base"];
    let pr = ["--pr-event", "event.json"];
    let packet = repo.review_scope(&base, &["--intent", INTENT], None, 0);
    assert!(packet.get("pullRequest").is_none());
    let mut args = approved("codex");
    args[5] = packet["evidenceId"].as_str().unwrap();
    let input = || fs::read_to_string(repo.0.join("input")).unwrap();
    let report = repo.review_scope(&base, &args, None, 0);
    assert!(report.get("pullRequest").is_none());
    let expected = input();
    assert_eq!(
        serde_json::from_str::<Value>(expected.lines().last().unwrap()).unwrap(),
        packet
    );

    let event = |number| event(&packet, number);
    let inputs = [7, 8].map(|number| {
        fs::write(repo.0.join("repo/event.json"), event(number)).unwrap();
        let report = repo.review_scope(&pr, &args, None, 0);
        assert_eq!(report["reviewer"], "codex");
        assert_eq!(report["pullRequest"], number);
        assert_eq!(report["evidenceId"], packet["evidenceId"]);
        input()
    });
    assert!(
        inputs.iter().all(|s| s == &expected),
        "PR labels changed reviewer stdin"
    );

    // The local label must still be checked after the reviewer returns.
    fs::write(repo.0.join("next-event"), event(9)).unwrap();
    fs::write(repo.0.join("mode"), "relabel").unwrap();
    repo.review_scope(&pr, &args, None, 1);
    assert_eq!(
        fs::read_to_string(repo.0.join("repo/event.json")).unwrap(),
        event(9)
    );
}

#[test]
fn ns509_usage_errors_never_launch_a_reviewer() {
    let repo = Repo::staged();
    for args in [
        &["--reviewer", "codex", "--intent", INTENT][..],
        &["--reviewer", "claude", ALLOW, "current"],
        &["--reviewer", "codex", "--intent", INTENT, ALLOW],
        &["--preview-reviewer", "codex"],
        &["--intent", INTENT, "--preview-reviewer", "other"],
        &[
            "--intent",
            INTENT,
            "--preview-reviewer",
            "claude",
            ALLOW,
            "current",
        ],
        &[
            "--intent",
            INTENT,
            "--preview-reviewer",
            "codex",
            "--result",
            "result.json",
        ],
        &["--intent", INTENT, ALLOW, "current"],
        &[
            "--intent",
            INTENT,
            "--reviewer",
            "codex",
            ALLOW,
            "current",
            "--result",
            "result.json",
        ],
    ] {
        repo.review(args, None, 2);
        assert!(!repo.0.join("calls").exists());
    }
}

#[test]
fn ns509_ci_never_launches_a_reviewer() {
    let repo = Repo::staged();
    for key in ["CI", "GITHUB_ACTIONS"] {
        repo.review(&approved("codex"), Some(key), 1);
        assert!(!repo.0.join("calls").exists());
    }
}

#[test]
fn ns509_empty_index_skips_review() {
    let repo = Repo::new();
    let report = repo.review(&approved("claude"), None, 0);
    assert_eq!(report["status"], "no_changes");
    assert!(!repo.0.join("calls").exists());
}

#[test]
fn ns509_rejects_bad_responses_and_index_drift_without_retry() {
    for mode in [
        "observed",
        "malformed",
        "nonzero",
        "oversized",
        "stale",
        "drift",
    ] {
        let repo = Repo::staged();
        if mode == "drift" {
            repo.stage("changed\n", "new-index");
        }
        fs::write(repo.0.join("mode"), mode).unwrap();
        repo.review(&approved("codex"), None, 1);
        assert_eq!(
            fs::read_to_string(repo.0.join("calls")).unwrap(),
            "codex\n",
            "{mode}"
        );
        if mode == "drift" {
            assert_eq!(
                fs::read(repo.0.join("repo/.git/index")).unwrap(),
                fs::read(repo.0.join("new-index")).unwrap()
            );
        }
    }
}

#[test]
fn ns509_pinned_consent_is_checked_before_launch() {
    let repo = Repo::staged();
    let packet = repo.review(&["--intent", INTENT], None, 0);
    let mut args = approved("codex");
    args[5] = packet["evidenceId"].as_str().unwrap();
    repo.stage("new private change\n", "repo/.git/index");
    repo.review(&args, None, 1);
    assert!(!repo.0.join("calls").exists());
    let current = repo.review(&["--intent", INTENT], None, 0);
    args[5] = current["evidenceId"].as_str().unwrap();
    assert_eq!(repo.review(&args, None, 0)["status"], "ask");
}

#[test]
fn ns710_preview_binds_the_client_and_the_exact_input_without_sending() {
    let repo = Repo::staged();
    let preview = repo.review(
        &["--intent", INTENT, "--preview-reviewer", "codex"],
        None,
        0,
    );
    assert_eq!(preview["status"], "preview_only");
    assert_eq!(preview["reviewer"], "codex");
    assert!(preview["notice"].as_str().unwrap().contains("charge"));
    let pin = preview["disclosureId"].as_str().unwrap();
    let send = |client, code| {
        repo.review(
            &["--intent", INTENT, "--reviewer", client, ALLOW, pin],
            None,
            code,
        )
    };
    assert!(!repo.0.join("calls").exists());
    send("claude", 1);
    assert!(!repo.0.join("calls").exists());
    repo.review(
        &[
            "--intent",
            INTENT,
            "--preview-reviewer",
            "codex",
            "--reviewer",
            "claude",
            ALLOW,
            "current",
        ],
        None,
        2,
    );
    assert!(!repo.0.join("calls").exists());
    let controls = "cafe\u{301}.rs हिन्दी other\u{202e}\u{2066}\x7f\u{85}end";
    repo.stage(&format!("{controls}\n"), "repo/.git/index");
    send("codex", 1);
    assert!(!repo.0.join("calls").exists());
    let flags = ["--intent", INTENT, "--preview-reviewer", "claude"];
    let fresh = repo.review(&flags, None, 0);
    assert!(fresh["input"].as_str().unwrap().contains(controls));
    let preview = repo
        .command(CLI)
        .args(["review", "--staged"])
        .args(flags)
        .output()
        .unwrap();
    assert!(preview.status.success());
    let text = String::from_utf8(preview.stdout).unwrap();
    let summary = text.split("Client input").next().unwrap();
    for detail in [
        "claude",
        "staged",
        "1 file",
        "Nothing sent",
        "charge",
        "bytes",
        "cancel",
    ] {
        assert!(summary.contains(detail), "{detail}: {summary}");
    }
    assert!(!text.contains(['\u{202e}', '\u{2066}', '\x7f', '\u{85}']));
    assert!(text.contains("cafe\u{301}.rs हिन्दी "));
    assert!(text.contains(r"other\u{202e}\u{2066}\u{7f}\u{85}end"));
    assert!(text.contains(fresh["disclosureId"].as_str().unwrap()));
    assert!(!repo.0.join("calls").exists());
    let result = repo.review(
        &[
            "--intent",
            INTENT,
            "--reviewer",
            "claude",
            ALLOW,
            fresh["disclosureId"].as_str().unwrap(),
        ],
        None,
        0,
    );
    assert_eq!(result["status"], "ask");
    assert_eq!(
        fs::read_to_string(repo.0.join("input")).unwrap(),
        fresh["input"]
    );
    assert_eq!(
        fs::read_to_string(repo.0.join("calls")).unwrap(),
        "claude\n"
    );
}

#[test]
fn ns709_plain_terminal_does_not_turn_an_error_or_pending_packet_into_a_verdict() {
    let repo = Repo::new();
    let text = |args: &[&str], code| {
        let output = repo
            .command(CLI)
            .env("COLUMNS", "40")
            .env("TERM", "dumb")
            .env("NO_COLOR", "1")
            .args(["review", "--staged"])
            .args(args)
            .output()
            .unwrap();
        assert_eq!(output.status.code(), Some(code), "{output:?}");
        if code != 0 {
            assert!(output.stdout.is_empty() && !output.stderr.is_empty());
        }
        let stdout = String::from_utf8(output.stdout).unwrap();
        assert!(!stdout.contains('\x1b') && !stdout.contains("review complete"));
        stdout
    };
    assert!(text(&[], 0).contains("no_changes"));
    repo.stage("display(order)\n", "repo/.git/index");
    assert!(text(&[], 0).contains("Not supplied"));
    assert!(text(&["--intent", INTENT], 0).contains("pending_review"));
    let packet = repo.review(&["--intent", INTENT], None, 0);
    fs::write(repo.0.join("repo/result.json"), reply(&packet)).unwrap();
    let result = ["--intent", INTENT, "--result", "result.json"];
    assert!(text(&result, 0).contains("No findings: order"));
    repo.stage("changed\n", "repo/.git/index");
    text(&result, 1);
    assert!(!repo.0.join("calls").exists());
    fs::write(repo.0.join("mode"), "nonzero").unwrap();
    text(&approved("codex"), 1);
}
