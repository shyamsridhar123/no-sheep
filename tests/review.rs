use serde_json::{Value, json};
use std::{
    env, fs,
    path::PathBuf,
    process::{self, Command},
    sync::atomic::{AtomicUsize, Ordering},
};

#[path = "review/gate.rs"]
mod gate;

const CLI: &str = env!("CARGO_BIN_EXE_no-sheep");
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
        let path = env::temp_dir().join(format!("no-sheep review {}-{id}", process::id()));
        fs::create_dir(&path).unwrap();
        Self(path)
    }

    fn new() -> Self {
        let repo = Self::empty();
        repo.git(&["init", "-b", "main"]);
        repo.git(&["config", "user.name", "Reviewer"]);
        repo.git(&["config", "user.email", "review@example.invalid"]);
        repo
    }

    fn run(&self, dir: &str, program: &str, args: &[&str], code: i32) -> String {
        let mut cmd = Command::new(program);
        // Never inherit an enclosing checkout's Git directory, index or config.
        for (key, _) in env::vars_os() {
            if key.to_string_lossy().starts_with("GIT_") {
                cmd.env_remove(key);
            }
        }
        // The CLI needs its own patch context even if the user requests none from Git.
        if program == CLI {
            cmd.env("GIT_DIFF_OPTS", "--unified=0")
                .env("GIT_LITERAL_PATHSPECS", "1");
        }
        let out = cmd
            .current_dir(self.0.join(dir))
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CEILING_DIRECTORIES", self.0.parent().unwrap())
            .env("GIT_CONFIG_GLOBAL", self.0.join(".git/no-global-config"))
            .args(args)
            .output()
            .unwrap();
        assert_eq!(out.status.code(), Some(code), "{args:?}: {out:?}");
        if matches!(code, 1 | 2) && program == CLI {
            assert!(
                !out.stderr.is_empty() && out.stdout.is_empty(),
                "expected only a diagnostic for {args:?}"
            );
        }
        String::from_utf8(out.stdout).unwrap().trim_end().to_owned()
    }

    fn git(&self, args: &[&str]) -> String {
        self.run("", "git", args, 0)
    }

    fn write(&self, path: &str, text: &str) {
        let file = self.0.join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, text).unwrap();
    }

    fn commit(&self) -> String {
        self.git(&["add", "-A"]);
        self.git(&["commit", "-m", "not the review intent"]);
        self.git(&["rev-parse", "HEAD"])
    }

    fn packet(&self, dir: &str, args: &[&str]) -> Value {
        let stdout = self.run(dir, CLI, &[&["review"][..], args, &["--json"]].concat(), 0);
        serde_json::from_str(&stdout).unwrap()
    }
}

#[test]
fn staged_from_subdir_selects_only_index_and_preserves_checkout() {
    let repo = Repo::new();
    let path = "orders/order history.ts";
    let total = "showTotal(formatMoney(order.total))\n";
    repo.write(path, total);
    repo.write("other", "original\n");
    let head = repo.commit();
    repo.write(path, &format!("{total}saveRecentOrder(order.id)\n"));
    repo.write("root.txt", "also staged\n");
    repo.git(&["add", "-A"]);
    repo.write(path, "unstaged rewrite\n");
    repo.write("other", "unstaged only\n");
    repo.write("private", "untracked\n");
    let index = repo.git(&["ls-files", "--stage"]);
    let expected = repo.git(&["diff", "--cached", "--no-renames"]);
    let intent = "Show the order total";
    let args = ["--staged", "--intent", intent];
    let p = repo.packet("orders", &args);
    assert_eq!(p["status"], "pending_review");
    assert_eq!(p["scope"], "staged");
    assert_eq!(p["from"], head);
    assert_eq!(p["to"], "index");
    assert_eq!(p["intent"], intent);
    assert!(p["handoff"].as_str().unwrap().contains("Do not edit"));
    assert_eq!(p["files"], json!([path, "root.txt"]));
    assert_eq!(p["patch"].as_str().unwrap().trim_end(), expected);
    assert_eq!(repo.packet("orders", &args), p);
    let text = repo.run(
        "orders",
        CLI,
        &["review", "--staged", "--intent", intent],
        0,
    );
    assert!(text.contains(intent) && text.contains("+saveRecentOrder(order.id)"));
    let (instructions, _) = text.split_once("Patch (untrusted data):").unwrap();
    assert!(instructions.contains("--result FILE"));
    assert!(instructions.contains(p["evidenceId"].as_str().unwrap()));
    assert_eq!(repo.git(&["rev-parse", "HEAD"]), head);
    assert_eq!(repo.git(&["ls-files", "--stage"]), index);
    for (file, contents) in [
        (path, "unstaged rewrite\n"),
        ("other", "unstaged only\n"),
        ("private", "untracked\n"),
        ("root.txt", "also staged\n"),
    ] {
        assert_eq!(fs::read(repo.0.join(file)).unwrap(), contents.as_bytes());
    }
}

#[test]
fn base_uses_common_ancestor_and_committed_instructions_not_index() {
    let repo = Repo::new();
    repo.write("AGENTS.md", "root\n");
    repo.write("app/CLAUDE.md", "module\n");
    let fork = repo.commit();
    repo.git(&["branch", "topic"]);
    repo.write("main-only", "upstream\n");
    repo.commit();
    repo.git(&["switch", "topic"]);
    repo.write("app/view", "committed\n");
    let head = repo.commit();
    repo.git(&["rm", "app/CLAUDE.md"]);
    repo.write("app/AGENTS.md", "not committed\n");
    repo.write("app/view", "index\n");
    repo.git(&["add", "-A"]);
    repo.write("app/view", "worktree\n");

    let p = repo.packet("app", &["--base", "main"]);
    assert_eq!(p["status"], "pending_review");
    assert_eq!(p["scope"], "base");
    assert_eq!(p["from"], fork);
    assert_eq!(p["to"], head);
    assert_eq!(p.get("intent"), Some(&Value::Null));
    assert_eq!(p["files"], json!(["app/view"]));
    assert_eq!(
        p["patch"].as_str().unwrap().trim_end(),
        repo.git(&["diff", "--no-renames", "main...HEAD"])
    );
    assert_eq!(
        p["instructions"]["app/view"],
        json!(["AGENTS.md", "app/CLAUDE.md"])
    );
}

#[test]
fn unborn_index_scopes_instructions_from_root_to_each_changed_path() {
    let repo = Repo::new();
    for file in [
        "AGENTS.md",
        "CLAUDE.md",
        "app/AGENTS.md",
        "app/ui/CLAUDE.md",
        "app/ui/view",
        "app2/view",
    ] {
        repo.write(file, "initial\n");
    }
    repo.git(&["add", "-A"]);
    fs::remove_file(repo.0.join("app/AGENTS.md")).unwrap();
    repo.write("app/ui/AGENTS.md", "untracked\n");
    let p = repo.packet("", &["--staged"]);
    assert_eq!(p["status"], "pending_review");
    assert_eq!(p["from"], "empty");
    assert_eq!(p["to"], "index");
    assert_eq!(
        p["patch"].as_str().unwrap().trim_end(),
        repo.git(&["diff", "--cached", "--no-renames"])
    );
    assert_eq!(
        p["instructions"]["app/ui/view"],
        json!([
            "AGENTS.md",
            "CLAUDE.md",
            "app/AGENTS.md",
            "app/ui/CLAUDE.md"
        ])
    );
    assert_eq!(
        p["instructions"]["app2/view"],
        json!(["AGENTS.md", "CLAUDE.md"])
    );
}

#[test]
fn rename_retains_deleted_and_added_lines() {
    let repo = Repo::new();
    repo.write("old", "keep me\n");
    repo.commit();
    repo.git(&["mv", "old", "new"]);
    let p = repo.packet("", &["--staged"]);
    assert_eq!(p["files"], json!(["new", "old"]));
    let patch = p["patch"].as_str().unwrap();
    assert!(patch.contains("@@ -1 +0,0 @@\n-keep me"));
    assert!(patch.contains("@@ -0,0 +1 @@\n+keep me"));
}

#[test]
fn no_changes_is_relative_to_selected_scope() {
    let repo = Repo::new();
    repo.write("file", "before\n");
    repo.commit();
    repo.write("file", "after\n");
    let staged = repo.packet("", &["--staged"]);
    repo.git(&["add", "file"]);
    let base = repo.packet("", &["--base", "main", "--intent", "Check this"]);
    assert_eq!(base["intent"], "Check this");
    let empty = repo.run("", CLI, &["review", "--base", "main"], 0);
    assert!(!empty.contains("--result"));
    for p in [staged, base] {
        assert_eq!(p["status"], "no_changes");
        assert_eq!(p["files"], json!([]));
        assert_eq!(p["patch"], "");
        assert_eq!(p["instructions"], json!({}));
    }
}

#[test]
fn binary_is_not_a_clean_review() {
    let repo = Repo::new();
    repo.write("data", "a\0b");
    repo.git(&["add", "data"]);
    repo.run("", CLI, &["review", "--staged", "--json"], 1);
}

#[test]
fn unresolved_merge_is_not_a_clean_index() {
    let repo = Repo::new();
    repo.write("file", "original\n");
    repo.commit();
    repo.git(&["switch", "-c", "topic"]);
    repo.write("file", "topic\n");
    repo.commit();
    repo.git(&["switch", "main"]);
    repo.write("file", "main\n");
    repo.commit();
    repo.run("", "git", &["merge", "topic"], 1);
    let conflicts = repo.git(&["ls-files", "-u"]);
    assert!(!conflicts.is_empty());
    repo.run("", CLI, &["review", "--staged"], 1);
    assert_eq!(repo.git(&["ls-files", "-u"]), conflicts);
}

#[test]
fn missing_base_is_a_repository_error() {
    let repo = Repo::new();
    repo.write("file", "initial\n");
    repo.commit();
    repo.run("", CLI, &["review", "--base", "missing", "--json"], 1);
}

#[test]
fn requires_exactly_one_scope_and_option_values() {
    let repo = Repo::new();
    for args in [
        &["review"][..],
        &["review", "--json"],
        &["review", "--staged", "--base", "main"],
        &["review", "--base"],
        &["review", "--staged", "--intent"],
        &["review", "--staged", "--unknown"],
        &["review", "--staged", "--intent", "--json"],
        &["review", "--staged", "--intent", "   "],
        &["review", "--staged", "--staged"],
        &["review", "--base", "main", "--base", "HEAD"],
    ] {
        repo.run("", CLI, args, 2);
    }
}

#[test]
fn first_review_distinguishes_empty_quiet_and_partial_coverage() {
    let repo = Repo::new();
    repo.write("total.js", "display(total);\n");
    repo.commit();
    repo.write("total.js", "display(format(total));\n");
    let staged = || {
        repo.run(
            "",
            CLI,
            &["review", "--staged", "--intent", "Format totals"],
            0,
        )
    };
    let empty = staged();
    assert!(empty.contains("Nothing is staged") && empty.contains("git status --short"));
    let base = repo.run("", CLI, &["review", "--base", "main"], 0);
    assert!(base.contains("common ancestor") && !base.contains("git status"));
    repo.write("notes.md", "Show cents\n");
    repo.git(&["add", "notes.md"]);
    let docs = staged();
    assert!(docs.contains("No eligible files") && docs.contains("pending_review"));
    repo.git(&["add", "total.js"]);
    repo.write("total.js", "UNSTAGED\n");
    let index = fs::read(repo.0.join(".git/index")).unwrap();
    let mixed = staged();
    assert!(mixed.contains("1 of 2 files eligible") && mixed.contains("Check one caller"));
    assert!(mixed.find("Check one caller").unwrap() < mixed.find("Evidence:").unwrap());
    assert!(!mixed.contains("UNSTAGED") && mixed.contains("display(format(total))"));
    let no_intent = repo.run("", CLI, &["review", "--staged"], 0);
    assert!(no_intent.contains("What must change") && no_intent.contains("Not supplied"));
    assert_eq!(fs::read(repo.0.join(".git/index")).unwrap(), index);
    let json = repo.packet("", &["--staged", "--intent", "Format totals"]);
    assert_eq!(json["questions"], json!([]));
    assert!(mixed.contains(json["evidenceId"].as_str().unwrap()));
}

#[test]
fn demo_and_review_help_work_outside_git_without_setup() {
    let repo = Repo::empty();
    let help = repo.run("", CLI, &["review", "--help"], 0);
    assert!(help.contains("review --staged") && help.contains("pending_review"));
    let suffixes = repo.run("", CLI, &["review", "--local-extensions"], 0);
    assert_eq!(
        suffixes.lines().collect::<Vec<_>>(),
        [".js", ".ts", ".mjs", ".cjs"]
    );
    repo.run("", CLI, &["review", "--local-extensions", "--staged"], 2);
    let demo = repo.run("", CLI, &["demo"], 0);
    for line in [
        "Simulation",
        "1. 3.50 / 3.50 · 2 writes · blocked (regression)",
        "2. 3.50 / 3.50 · 0 writes · blocked (unjustified)",
        "Without futureCache · 3.50 / 3.50 · 0 writes",
        "3. 3.50 / 3.50 · 0 writes · satisfied for this plan",
        "once on open",
        "ask",
    ] {
        assert!(demo.contains(line), "{line}: {demo}");
    }
    repo.run("", CLI, &["demo", "--staged"], 2);
    assert_eq!(fs::read_dir(&repo.0).unwrap().count(), 0);
}

#[test]
fn private_module_forwarders_have_a_question_but_justified_neighbors_do_not() {
    let repo = Repo::new();
    let direct = "sendInvoice(invoice);\n";
    let files = [
        (
            "private.mjs",
            "function dispatch(x) { return sendInvoice(x); }",
        ),
        ("private.cjs", "const dispatch = x => sendInvoice(x);"),
        ("public.mjs", "export const dispatch = x => sendInvoice(x);"),
        (
            "public.cjs",
            "const dispatch = x => sendInvoice(x);\nmodule.exports = dispatch;",
        ),
        (
            "adapt.js",
            "const dispatch = x => sendInvoice(normalize(x));",
        ),
        (
            "later.ts",
            "const dispatch = x => sendInvoice(x)\n  .then(track);",
        ),
        ("other.js", "const dispatch = x => sendInvoice(invoice);"),
    ];
    for (path, _) in files {
        repo.write(path, direct);
    }
    repo.commit();
    for (path, addition) in files {
        repo.write(path, &format!("{direct}{addition}\n"));
    }
    repo.git(&["add", "-A"]);
    let packet = repo.packet("", &["--staged"]);
    let questions = packet["questions"].as_array().unwrap();
    assert_eq!(questions.len(), 2, "{questions:?}");
    for (q, name) in questions.iter().zip(["private.cjs", "private.mjs"]) {
        assert_eq!(q["rule"], "NS04");
        assert_eq!(q["path"], name);
        assert_eq!(q["line"], 2);
    }
}

#[test]
fn local_signal_is_a_question_not_an_automatic_verdict() {
    let repo = Repo::new();
    let path = "orders/page.ts";
    let direct = "const another = orders.get(otherId);\n";
    repo.write(path, direct);
    repo.commit();
    let wrapper = "function fetchOrder(id: string) { return orders.get(id); }\n";
    repo.write(path, &format!("{direct}{wrapper}"));
    repo.git(&["add", path]);
    let p = repo.packet("", &["--staged"]);
    assert_eq!(p["status"], "pending_review");
    assert_eq!(p["questions"].as_array().unwrap().len(), 1);
    let q = &p["questions"][0];
    assert_eq!(q["rule"], "NS04");
    assert_eq!(q["path"], path);
    assert_eq!(q["line"], 2);
    assert!(
        q["precedent"]
            .as_str()
            .unwrap()
            .starts_with("orders/page.ts:1 ")
    );
    let text = repo.run("", CLI, &["review", "--staged"], 0);
    for field in [
        "rule",
        "question",
        "cost",
        "alternative",
        "precedent",
        "preserve",
        "check",
    ] {
        assert!(text.contains(q[field].as_str().unwrap()), "{field}: {text}");
    }
    repo.write(path, &format!("{direct}export {wrapper}"));
    repo.git(&["add", path]);
    let public = repo.packet("", &["--staged"]);
    assert_eq!(public["questions"], json!([]));
    assert_eq!(public["status"], "pending_review");
}

#[test]
fn staged_questions_follow_bundled_rules_without_a_verdict() {
    let repo = Repo::new();
    repo.write("app.js", "save(item);\nnotify(item);\n");
    repo.commit();
    repo.write(
        "app.js",
        "// save(item);\nsave(item);\ntry {\nnotify(item);\n} catch (e) { throw e; }\n",
    );
    repo.git(&["add", "app.js"]);
    let packet = repo.packet("", &["--staged"]);
    let catalog: Value = serde_json::from_str(include_str!("../anti-slop-catalog.json")).unwrap();
    let rules = catalog["framework"]["rules"].as_array().unwrap();
    let expected: Vec<_> = ["NS09", "NS07"]
        .into_iter()
        .filter(|id| rules.iter().any(|rule| rule["id"] == *id))
        .collect();
    let questions = packet["questions"].as_array().unwrap();
    assert_eq!(
        questions.iter().map(|q| &q["rule"]).collect::<Vec<_>>(),
        expected
    );
    assert_eq!(packet["status"], "pending_review");
    for key in ["outcome", "findings", "verdict"] {
        assert!(packet.get(key).is_none(), "unexpected {key}");
    }
}

#[cfg(unix)] // A literal backslash is a separator on Windows.
#[test]
fn local_precedents_keep_distinct_git_names_and_unchanged_json() {
    let repo = Repo::new();
    let paths = ["left\u{202e}right.js", r"left\u{202e}right.js"];
    for path in paths {
        repo.write(path, "save(item);\n");
    }
    repo.commit();
    for path in paths {
        repo.write(path, "// save(item);\nsave(item);\n");
    }
    repo.git(&["add", "-A"]);
    let packet = repo.packet("", &["--staged"]);
    let text = repo.run("", CLI, &["review", "--staged"], 0);
    for (path, name) in paths
        .into_iter()
        .zip([r"left\u{202e}right.js", r"left\\u{202e}right.js"])
    {
        assert!(
            packet["questions"]
                .as_array()
                .unwrap()
                .iter()
                .any(|q| q["path"] == path && q["precedent"] == format!("{path}:2 save(item);"))
        );
        assert!(text.contains(&format!("Precedent: {name}:2 save(item);")));
    }
}

#[test]
fn init_at_root_is_repeatable_and_never_repairs_over_user_data() {
    let repo = Repo::empty();
    let root = &repo.0;
    let brief = root.join("NO-SHEEP.md");
    repo.run("", CLI, &["init"], 1);
    assert!(!brief.exists());
    repo.git(&["init", "-q"]);
    let nested = root.join("src");
    fs::create_dir(&nested).unwrap();
    fs::write(root.join("AGENTS.md"), "keep me").unwrap();
    repo.run("src", CLI, &["verify"], 1);
    repo.run("src", CLI, &["init", "--force"], 2);
    assert!(!brief.exists());
    repo.run("src", CLI, &["init"], 0);
    let modified = brief.metadata().unwrap().modified().unwrap();
    repo.run("", CLI, &["init"], 0);
    repo.run("src", CLI, &["verify"], 0);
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
    assert!(repo.git(&["ls-files"]).is_empty());
    fs::write(&brief, "custom policy").unwrap();
    repo.run("", CLI, &["init"], 1);
    repo.run("", CLI, &["verify"], 1);
    assert_eq!(fs::read_to_string(&brief).unwrap(), "custom policy");
    fs::remove_file(&brief).unwrap();
    fs::create_dir(&brief).unwrap();
    repo.run("", CLI, &["init"], 1);
    assert!(brief.is_dir());
    #[cfg(unix)]
    {
        fs::remove_dir(&brief).unwrap();
        std::os::unix::fs::symlink("absent", &brief).unwrap();
        repo.run("", CLI, &["init"], 1);
        assert!(!root.join("absent").exists());
    }
}

#[test]
fn version_identifies_the_installed_cli_outside_git() {
    let repo = Repo::empty();
    assert_eq!(
        repo.run("", CLI, &["--version"], 0),
        concat!("no-sheep ", env!("CARGO_PKG_VERSION"))
    );
    assert!(repo.run("", CLI, &["--help"], 0).contains("--version"));
    repo.run("", CLI, &["--version", "init"], 2);
    assert_eq!(fs::read_dir(&repo.0).unwrap().count(), 0);
}

fn bundled_rule(id: &str) -> Value {
    let catalog: Value = serde_json::from_str(include_str!("../anti-slop-catalog.json")).unwrap();
    catalog["framework"]["rules"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == id)
        .unwrap()
        .clone()
}

#[test]
fn explain_uses_bundled_rule_and_exception_outside_git() {
    let repo = Repo::empty();
    let rule = bundled_rule("NS04");
    let text = repo.run("", CLI, &["explain", "NS04"], 0);
    for key in ["title", "exception", "remediation"] {
        assert!(text.contains(rule[key].as_str().unwrap()));
    }
    repo.run("", CLI, &["explain", "NS4"], 1);
    repo.run("", CLI, &["explain"], 2);
    assert!(repo.run("", CLI, &["--help"], 0).contains("check"));
}

#[test]
fn ambiguous_base_never_turns_a_branch_diff_into_no_changes() {
    let repo = Repo::new();
    repo.write("file", "before\n");
    let base = repo.commit();
    repo.git(&["branch", "shared"]);
    repo.write("file", "after\n");
    repo.commit();
    repo.git(&["tag", "shared"]);
    for warnings in ["true", "false"] {
        repo.git(&["config", "core.warnAmbiguousRefs", warnings]);
        repo.run("", CLI, &["review", "--base", "shared", "--json"], 1);
    }
    let branch = repo.packet("", &["--base", "refs/heads/shared"]);
    assert_eq!(branch["files"], json!(["file"]));
    assert_eq!(branch, repo.packet("", &["--base", &base]));
    assert_eq!(
        repo.packet("", &["--base", "refs/tags/shared"])["status"],
        "no_changes"
    );
}

#[test]
fn replacement_objects_cannot_mask_committed_changes() {
    let repo = Repo::new();
    repo.write("app/view", "first\n");
    let base = repo.commit();
    repo.write("app/view", "updated\n");
    repo.write("app/AGENTS.md", "format totals\n");
    let head = repo.commit();
    let actual = repo.packet("", &["--base", &base]);
    repo.git(&["replace", &head, &base]);
    assert!(repo.git(&["diff", &base, "HEAD"]).is_empty());
    assert_eq!(repo.packet("", &["--base", &base]), actual);
    assert_eq!(repo.packet("", &["--staged"])["status"], "no_changes");
}

#[test]
fn staged_packet_identifies_the_reviewed_index_without_creating_one() {
    let repo = Repo::new();
    assert_eq!(repo.packet("", &["--staged"])["status"], "no_changes");
    assert!(!repo.0.join(".git/index").exists());
    repo.write("app/view", "first\n");
    repo.git(&["add", "app/view"]);
    let before = repo.packet("app", &["--staged"]);
    assert_eq!(
        before["indexFingerprint"],
        repo.git(&["hash-object", "--no-filters", ".git/index"])
    );
    repo.write("app/AGENTS.md", "updated\n");
    repo.git(&["add", "app/AGENTS.md"]);
    assert_ne!(
        repo.packet("app", &["--staged"])["indexFingerprint"],
        before["indexFingerprint"]
    );
}

const FORMAT: &str = "Format the total without touching history";
const STAGED: [&str; 3] = ["--staged", "--intent", FORMAT];

fn staged_order() -> Repo {
    let repo = Repo::new();
    repo.write("AGENTS.md", "Follow the summary view.\n");
    let total = "showTotal(formatMoney(order.total))\n";
    repo.write("ui/summary.ts", total);
    let view = "function show(order) {\n";
    repo.write(
        "ui/order.ts",
        &format!("{view}showTotal(order.total)\n}}\n"),
    );
    repo.commit();
    repo.write(
        "ui/order.ts",
        &format!("{view}{total}saveRecentOrder(order.id)\n}}\n"),
    );
    repo.git(&["add", "ui/order.ts"]);
    repo.write("AGENTS.md", "Unstaged instructions\n");
    repo
}

fn history_finding() -> Value {
    json!({
        "path": "ui/order.ts", "line": 3, "side": "new", "rule": "NS01",
        "requirement": FORMAT, "precedent": "ui/summary.ts:1 only displays the total",
        "cost": "Every render writes history", "alternative": "Remove saveRecentOrder",
        "preserve": "Keep the formatted total", "check": "Render twice and verify unchanged history"
    })
}

fn decision(packet: &Value, mut body: Value) -> Value {
    body["version"] = json!(1);
    body["evidenceId"] = packet["evidenceId"].clone();
    body
}

impl Repo {
    fn accept_result(&self, args: &[&str], result: &Value) -> Value {
        self.write("result.json", &result.to_string());
        let report = self.packet("", &[args, &["--result", "result.json"]].concat());
        assert_eq!(report["status"], result["outcome"]);
        report
    }

    fn reject_result(&self, args: &[&str], result: impl ToString) {
        self.write("result.json", &result.to_string());
        let flags = ["--json", "--result", "result.json"];
        self.run("", CLI, &[&["review"][..], args, &flags].concat(), 1);
    }
}

#[test]
fn ns504_same_patch_supports_remove_keep_and_ask_but_not_swapped_results() {
    let repo = staged_order();
    let keep = ["--staged", "--intent", "Remember each opened order"];
    let display = repo.packet("", &STAGED);
    let remember = repo.packet("", &keep);
    assert_eq!(display["patch"], remember["patch"]);
    for key in ["evidenceId", "catalogId"] {
        assert!(
            !display[key].as_str().unwrap_or_default().trim().is_empty(),
            "{key}"
        );
    }
    assert_eq!(display["catalogId"], remember["catalogId"]);
    assert_ne!(display["evidenceId"], remember["evidenceId"]);
    assert_eq!(
        display["instructionBlobs"],
        json!({"AGENTS.md": repo.git(&["rev-parse", ":AGENTS.md"])})
    );

    let finding = history_finding();
    let edits = json!({"outcome": "findings", "findings": [finding, finding]});
    let remove = decision(&display, edits.clone());
    assert_eq!(
        repo.accept_result(&STAGED, &remove)["findings"],
        json!([finding])
    );
    repo.reject_result(&keep, remove);
    let retain = json!({"outcome": "keep", "behavior": "Opening an order updates history once"});
    repo.accept_result(&keep, &decision(&remember, retain.clone()));

    let ask =
        json!({"outcome": "ask", "question": "Does this handler record the last opened order?"});
    let unclear = ["--staged", "--intent", "Show total"];
    repo.accept_result(&unclear, &decision(&repo.packet("", &unclear), ask.clone()));
    let unspecified = repo.packet("", &["--staged"]);
    let pending = repo.run("", CLI, &["review", "--staged"], 0);
    assert!(pending.contains("omit --intent again"));
    let response = decision(&unspecified, ask);
    repo.accept_result(&["--staged"], &response);
    repo.reject_result(&unclear, response);
    for body in [
        edits,
        retain,
        json!({"outcome": "no_findings", "reviewedScope": "ui/order.ts"}),
    ] {
        repo.reject_result(&["--staged"], decision(&unspecified, body));
    }
}

#[test]
fn ns504_base_accepts_deleted_lines_and_distinguishes_zero_findings_from_no_changes() {
    let repo = Repo::new();
    repo.write("AGENTS.md", "Preserve recent orders on open.\n");
    let total = "showTotal(formatMoney(order.total))\n";
    repo.write(
        "ui/order.ts",
        &format!("{total}saveRecentOrder(order.id)\n"),
    );
    let base = repo.commit();
    repo.write("ui/order.ts", total);
    repo.commit();
    let args = ["--base", &base, "--intent", "Keep recent orders"];
    let packet = repo.packet("", &args);
    repo.write("AGENTS.md", "Not committed\n");
    repo.git(&["add", "AGENTS.md"]);
    assert_eq!(
        repo.packet("", &args)["instructionBlobs"],
        json!({"AGENTS.md": repo.git(&["rev-parse", "HEAD:AGENTS.md"])})
    );
    let finding = json!({
        "path": "ui/order.ts", "line": 2, "side": "old", "rule": "NS01",
        "requirement": args[3], "precedent": "ui/order.ts:2 recorded opened orders",
        "cost": "History becomes stale", "alternative": "Restore the write",
        "preserve": "Record once on open", "check": "Open a second order and inspect history",
        "observed": "The first order remained in history"
    });
    let body = json!({"outcome": "findings", "findings": [finding]});
    let report = repo.accept_result(&args, &decision(&packet, body));
    assert_eq!(report["findings"], json!([finding]));

    let text = repo.run(
        "",
        CLI,
        &[&["review"][..], &args, &["--result", "result.json"]].concat(),
        0,
    );
    assert!(text.contains(&format!("Base tip: {base}")));
    assert!(text.contains(&format!("{base} → {}", packet["to"].as_str().unwrap())));
    assert!(!text.contains("Index fingerprint:"));

    let display = ["--base", &base, "--intent", FORMAT];
    let empty = ["--base", "HEAD", "--intent", FORMAT];
    let clean = json!({"outcome": "no_findings", "reviewedScope": "ui/order.ts render"});
    repo.accept_result(
        &display,
        &decision(&repo.packet("", &display), clean.clone()),
    );
    repo.reject_result(&empty, decision(&repo.packet("", &empty), clean));
}

#[test]
fn ns504_duplicates_keep_the_observation_in_either_order() {
    let repo = staged_order();
    let packet = repo.packet("", &STAGED);
    let proposed = history_finding();
    let mut checked = proposed.clone();
    checked["observed"] = json!("Rendering twice wrote two entries");
    for items in [
        json!([proposed, checked]),
        json!([checked, proposed, checked]),
    ] {
        let body = json!({"outcome": "findings", "findings": items});
        let report = repo.accept_result(&STAGED, &decision(&packet, body));
        assert_eq!(report["findings"], json!([checked]));
    }
}

#[test]
fn ns504_rejects_conflicting_duplicate_evidence() {
    let repo = staged_order();
    let packet = repo.packet("", &STAGED);
    let mut checked = history_finding();
    checked["observed"] = json!("Rendering twice wrote two entries");
    for (key, value) in [("observed", "History unchanged"), ("check", "Open once")] {
        let mut other = checked.clone();
        other[key] = json!(value);
        let body = json!({"outcome": "findings", "findings": [checked, other]});
        repo.reject_result(&STAGED, decision(&packet, body));
    }
}

#[test]
fn ns504_rejects_positional_findings() {
    let repo = staged_order();
    let packet = repo.packet("", &STAGED);
    let positional = json!([
        "ui/order.ts",
        "new",
        3,
        "NS01",
        FORMAT,
        "summary.ts:1",
        "Writes history",
        "Remove save",
        "Keep total",
        "Render twice",
        "Two entries"
    ]);
    let body = json!({"outcome": "findings", "findings": [positional]});
    repo.reject_result(&STAGED, decision(&packet, body));
}

#[test]
fn ns504_rejects_stale_evidence_even_if_the_finding_still_matches() {
    let repo = staged_order();
    let body = json!({"outcome": "findings", "findings": [history_finding()]});
    let result = decision(&repo.packet("", &STAGED), body);
    repo.git(&["add", "AGENTS.md"]);
    repo.reject_result(&STAGED, result);
}

#[test]
fn ns504_rejects_malformed_contradictory_or_unsupported_decisions() {
    let repo = staged_order();
    let packet = repo.packet("", &STAGED);
    repo.reject_result(&STAGED, "{");
    let ask = decision(
        &packet,
        json!({"outcome": "ask", "question": "Record opens?"}),
    );
    for (key, value) in [
        ("version", json!(2)),
        ("evidenceId", json!("wrong")),
        ("behavior", json!("Record opens")),
    ] {
        let mut invalid = ask.clone();
        invalid[key] = value;
        repo.reject_result(&STAGED, invalid);
    }
    let reject = |items: Value| {
        let body = json!({"outcome": "findings", "findings": items});
        repo.reject_result(&STAGED, decision(&packet, body));
    };
    reject(json!([]));
    let body = json!({"outcome": "findings", "findings": [history_finding()]});
    let duplicate = decision(&packet, body)
        .to_string()
        .replace(r#""rule":"NS01""#, r#""rule":"NS02","rule":"NS01""#);
    repo.reject_result(&STAGED, duplicate);
    let mut incomplete = history_finding();
    incomplete.as_object_mut().unwrap().remove("preserve");
    reject(json!([incomplete]));
    for (field, value) in [
        ("side", json!("old")), // Old line 3 is the unchanged closing brace.
        ("line", json!(1)),
        ("line", json!(0)),
        ("path", json!("ui/summary.ts")),
        ("rule", json!("NS99")),
        ("cost", json!("   ")),
        ("observed", json!(42)),
        ("extra", json!("unknown")),
    ] {
        let mut finding = history_finding();
        finding[field] = value;
        reject(json!([finding]));
    }
}

#[test]
fn ns709_readable_decisions_and_pending_are_distinct() {
    let repo = staged_order();
    let pending = repo.run("", CLI, &["review", "--staged", "--intent", FORMAT], 0);
    assert!(
        pending.contains("pending_review")
            && pending.contains("Files (1)")
            && !pending.contains("Reviewer response")
    );
    let packet = repo.packet("", &STAGED);
    let mut finding = history_finding();
    finding["observed"] = json!(r#"Two writes to "C:\order.log""#);
    for (body, expected) in [
        (
            json!({"outcome":"ask","question":"What's \"open\"?\n\x1b\u{202e}"}),
            r#"Ask: What's "open"?\n\u{1b}\u{202e}"#,
        ),
        (
            json!({"outcome":"keep","behavior":"Track opens in cafe\u{301}.rs — हिन्दी"}),
            "Keep: Track opens in cafe\u{301}.rs — हिन्दी",
        ),
        (
            json!({"outcome":"no_findings","reviewedScope":"Display"}),
            "No findings: Display",
        ),
        (
            json!({"outcome":"findings","findings":[finding]}),
            r#"Observed: Two writes to "C:\order.log""#,
        ),
    ] {
        repo.write("decision.json", &decision(&packet, body).to_string());
        let text = repo.run(
            "",
            CLI,
            &[
                "review",
                "--staged",
                "--intent",
                FORMAT,
                "--result",
                "decision.json",
            ],
            0,
        );
        assert!(
            text.contains(expected)
                && text.contains(FORMAT)
                && text.contains("not approval")
                && !text.contains('\x1b'),
            "{text}"
        );
        assert!(text.contains(&format!("{} → index", packet["from"].as_str().unwrap())));
        assert!(text.contains(&format!(
            "Index fingerprint: {}",
            packet["indexFingerprint"].as_str().unwrap()
        )));
        assert!(!text.contains("Base tip:"));
        if expected.starts_with("Observed") {
            let rule = bundled_rule("NS01");
            for part in [
                "ui/order.ts:3",
                "NS01",
                "Remove saveRecentOrder",
                "Keep the formatted total",
                "Proposed check:",
                "Candidate NS01:",
                rule["title"].as_str().unwrap(),
                rule["symptom"].as_str().unwrap(),
                "no-sheep explain NS01",
            ] {
                assert!(text.contains(part), "{text}");
            }
        }
    }
}

#[test]
fn ns709_same_printable_paths_in_pending_and_decided_reviews() {
    let repo = Repo::new();
    let path = "reader's cafe\u{301} हिन्दी.rs";
    repo.write(path, "\tshowTotal(order.total)\n");
    repo.write("AGENTS.md", "Display only\n");
    // macOS Git can precompose the accent during add. Stage the exact spelling under test.
    repo.git(&["-c", "core.precomposeUnicode=false", "add", "-A"]);
    assert!(repo.git(&["ls-files", "-z"]).split('\0').any(|p| p == path));
    let packet = repo.packet("", &STAGED);
    let answer = decision(&packet, json!({"outcome":"ask", "question":"Which total?"}));
    repo.write("reply.json", &answer.to_string());
    let pending = repo.run("", CLI, &["review", "--staged", "--intent", FORMAT], 0);
    let result = repo.run(
        "",
        CLI,
        &[
            "review",
            "--staged",
            "--intent",
            FORMAT,
            "--result",
            "reply.json",
        ],
        0,
    );
    for text in [&pending, &result] {
        assert!(text.contains(&format!("  {path}\n")), "{text}");
    }
    assert!(pending.contains(&format!("Instructions for {path}:")));
    assert!(pending.contains("Repeat the original --intent exactly"));
    assert!(
        pending
            .lines()
            .any(|line| line == "+\tshowTotal(order.total)")
    );
}
