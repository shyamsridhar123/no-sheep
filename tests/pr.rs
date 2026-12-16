use serde_json::{Value, json};
use std::{
    env, fs,
    path::PathBuf,
    process::{self, Command},
    sync::atomic::{AtomicUsize, Ordering},
};

const CLI: &str = env!("CARGO_BIN_EXE_no-sheep");
const PR: [&str; 2] = ["--pr-event", "event.json"];
const INTENT: &str = "Record the order once when opened";

struct Repo(PathBuf);

impl Drop for Repo {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

impl Repo {
    fn empty() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let path = env::temp_dir().join(format!("no-sheep pr {}-{id}", process::id()));
        fs::create_dir(&path).unwrap();
        Self(path)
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
            .env("GIT_ALLOW_PROTOCOL", "file")
            .args(args)
            .output()
            .unwrap();
        assert_eq!(out.status.code(), Some(code), "{args:?}: {out:?}");
        if code != 0 {
            assert!(
                out.stdout.is_empty() && !out.stderr.is_empty(),
                "{args:?}: {out:?}"
            );
        }
        String::from_utf8(out.stdout).unwrap()
    }

    fn git(&self, args: &[&str]) -> String {
        self.run("git", args, 0).trim_end().to_owned()
    }

    fn event(&self, base: &str, head: &str) {
        let payload =
            json!({"number":7, "pull_request":{"base":{"sha":base}, "head":{"sha":head}}});
        fs::write(self.0.join(PR[1]), payload.to_string()).unwrap();
    }

    fn review(&self, selector: [&str; 2], flags: &[&str], code: i32) -> String {
        self.run(CLI, &[&["review"][..], &selector, flags].concat(), code)
    }

    fn packet(&self, selector: [&str; 2]) -> Value {
        let text = self.review(selector, &["--intent", INTENT, "--json"], 0);
        serde_json::from_str(&text).unwrap()
    }

    fn decision(&self, packet: &Value) {
        let result = json!({
            "version":1, "evidenceId":packet["evidenceId"],
            "outcome":"keep", "behavior":"Save recent orders on open"
        });
        fs::write(self.0.join("result.json"), result.to_string()).unwrap();
    }

    fn result(&self, selector: [&str; 2], code: i32) -> String {
        let flags = ["--intent", INTENT, "--json", "--result", "result.json"];
        self.review(selector, &flags, code)
    }
}

fn topic() -> (Repo, String, String, String) {
    let repo = Repo::empty();
    repo.git(&["init", "-b", "main"]);
    repo.git(&["config", "user.name", "Reviewer"]);
    repo.git(&["config", "user.email", "review@example.invalid"]);
    repo.git(&["commit", "--allow-empty", "-m", "root"]);
    fs::write(repo.0.join("AGENTS.md"), "Preserve order history.\n").unwrap();
    repo.git(&["add", "AGENTS.md"]);
    repo.git(&["commit", "-m", "shared instructions"]);
    let fork = repo.git(&["rev-parse", "HEAD"]);
    repo.git(&["branch", "topic"]);
    fs::write(repo.0.join("upstream"), "base only\n").unwrap();
    repo.git(&["add", "upstream"]);
    repo.git(&["commit", "-m", "upstream change"]);
    repo.git(&[
        "commit",
        "--allow-empty",
        "-m",
        "advance base without changing its tree",
    ]);
    let base = repo.git(&["rev-parse", "HEAD"]);
    repo.git(&["switch", "topic"]);
    fs::write(
        repo.0.join("order.ts"),
        "onOpen(() => saveRecentOrder(order.id))\n",
    )
    .unwrap();
    repo.git(&["add", "order.ts"]);
    repo.git(&["commit", "-m", "order history"]);
    let head = repo.git(&["rev-parse", "HEAD"]);
    (repo, fork, base, head)
}

#[test]
fn ns507_pr_reuses_local_evidence_and_labels_the_returned_decision() {
    let (repo, fork, base, head) = topic();
    repo.event(&base, &head);
    let local = repo.packet(["--base", &base]);
    let pr = repo.packet(PR);
    assert_eq!(pr["status"], "pending_review");
    assert_eq!(pr["pullRequest"], 7);
    assert_eq!(pr["intent"], INTENT);
    assert_eq!(pr["from"], fork);
    assert_eq!(pr["to"], head);
    assert_eq!(pr["baseTip"], base);
    assert_eq!(pr["patch"], repo.run("git", &["diff", "main...HEAD"], 0));
    for field in ["evidenceId", "from", "to", "baseTip", "patch"] {
        assert_eq!(pr[field], local[field], "{field}");
    }
    repo.decision(&local);
    let report: Value = serde_json::from_str(&repo.result(PR, 0)).unwrap();
    assert_eq!(report["status"], "keep");
    assert_eq!(report["pullRequest"], 7);
    assert_eq!(report["evidenceId"], local["evidenceId"]);
    assert_eq!(report["baseTip"], base);
}

#[test]
fn ns507_pr_without_intent_stays_pending_and_a_packet_is_not_a_decision() {
    let (repo, _, base, head) = topic();
    repo.event(&base, &head);
    let text = repo.review(PR, &[], 0);
    assert!(text.contains("pending_review") && text.contains("saveRecentOrder"));
    let packet = repo.review(PR, &["--json"], 0);
    fs::write(repo.0.join("result.json"), packet).unwrap();
    repo.review(PR, &["--result", "result.json"], 1);
}

#[test]
fn ns507_local_base_movement_invalidates_a_result_even_with_identical_diff() {
    let (repo, _, base, _) = topic();
    let previous = repo.git(&["rev-parse", "main^"]);
    let old = repo.packet(["--base", &previous]);
    repo.decision(&old);
    repo.result(["--base", &base], 1);
    let current = repo.packet(["--base", "main"]);
    assert_eq!(current["from"], old["from"]);
    assert_eq!(current["patch"], old["patch"]);
    assert_eq!(current["baseTip"], base);
    assert_ne!(current["evidenceId"], old["evidenceId"]);
}

#[test]
fn ns507_pr_base_movement_invalidates_a_local_result() {
    let (repo, _, base, head) = topic();
    let previous = repo.git(&["rev-parse", "main^"]);
    let local = repo.packet(["--base", &previous]);
    repo.decision(&local);
    repo.event(&previous, &head);
    repo.result(PR, 0);
    repo.event(&base, &head);
    repo.result(PR, 1);
    let pr = repo.packet(PR);
    assert_eq!(pr["from"], local["from"]);
    assert_eq!(pr["patch"], local["patch"]);
    assert_ne!(pr["evidenceId"], local["evidenceId"]);
}

#[test]
fn ns507_stale_head_refuses_the_event_and_a_refreshed_event_refuses_the_old_result() {
    let (repo, _, base, head) = topic();
    repo.event(&base, &head);
    repo.decision(&repo.packet(["--base", &base]));
    repo.git(&["commit", "--allow-empty", "-m", "new head, same patch"]);
    repo.review(PR, &[], 1);
    repo.result(PR, 1);
    repo.event(&base, &repo.git(&["rev-parse", "HEAD"]));
    repo.result(PR, 1);
}

#[test]
fn ns507_event_requires_known_full_commit_ids_and_exact_checkout() {
    let (repo, fork, base, head) = topic();
    let unknown = "f".repeat(head.len());
    let (base, head) = (base.as_str(), head.as_str());
    for (b, h) in [
        (unknown.as_str(), head),
        (base, &unknown),
        (&base[..base.len() - 1], head),
        (base, &head[..head.len() - 1]),
        ("main", head),
        (base, "HEAD"),
        (base, &fork),
    ] {
        eprintln!("base={b} head={h}");
        repo.event(b, h);
        repo.review(PR, &["--json"], 1);
    }
}

#[test]
fn ns507_shallow_clone_is_refused_even_when_git_can_find_the_merge_base() {
    let (source, fork, _, head) = topic();
    let repo = Repo::empty();
    repo.git(&[
        "clone",
        "--no-local",
        "--depth=2",
        source.0.to_str().unwrap(),
        ".",
    ]);
    assert_eq!(repo.git(&["rev-parse", "--is-shallow-repository"]), "true");
    assert_eq!(repo.git(&["merge-base", &fork, "HEAD"]), fork);
    repo.event(&fork, &head);
    repo.review(PR, &["--json"], 1);
    repo.review(["--base", &fork], &["--json"], 1);

    repo.git(&["rm", "--cached", "order.ts"]);
    let staged = repo.run(CLI, &["review", "--staged", "--json"], 0);
    let packet: Value = serde_json::from_str(&staged).unwrap();
    assert_eq!(packet["patch"], repo.run("git", &["diff", "--cached"], 0));
}

#[test]
fn ns507_pr_event_is_a_single_exclusive_selector() {
    let repo = Repo::empty();
    for args in [
        &["review", "--pr-event"][..],
        &["review", "--pr-event", "--json"],
        &[
            "review",
            "--pr-event",
            "event.json",
            "--pr-event",
            "event.json",
        ],
        &["review", "--pr-event", "event.json", "--staged"],
        &["review", "--base", "main", "--pr-event", "event.json"],
    ] {
        repo.run(CLI, args, 2);
    }
}

#[test]
fn ns507_rejects_positional_data_in_place_of_event_objects() {
    let (repo, _, base, head) = topic();
    for event in [
        json!([7, {"base":{"sha":base},"head":{"sha":head}}]),
        json!({"number":7,"pull_request":{"base":[base],"head":{"sha":head}}}),
    ] {
        fs::write(repo.0.join(PR[1]), event.to_string()).unwrap();
        repo.review(PR, &["--json"], 1);
    }
}

#[test]
fn qualified_branch_keeps_trailing_nonbreaking_space() {
    let (repo, _, base, head) = topic();
    repo.git(&["branch", "topic\u{a0}", &base]);
    assert_eq!(
        repo.packet(["--base", "refs/heads/topic\u{a0}"]),
        repo.packet(["--base", &base])
    );
    assert_eq!(
        repo.packet(["--base", "refs/heads/topic"]),
        repo.packet(["--base", &head])
    );
}
