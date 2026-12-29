use super::{CLI, FORMAT, Repo, decision, history_finding};
use serde_json::{Value, json};
use std::fs;

const FILE: &str = "ui/order.ts";
const PLAN: &str = ".git/plan.json";
const PROOF: &str = ".git/proof.json";
const WITH_PROOF: &[&str] = &["--staged", "--proof", PROOF];
const FORMATTED: &str = "function show(order) {\nshowTotal(formatMoney(order.total))\n}\n";

fn spec() -> Value {
    json!({"version":1, "intent":FORMAT, "precedent":"ui/summary.ts",
        "files":[{"path":FILE,"why":"Owns order display"}],
        "checks":[{"id":"total","before":"3.5","expected":"$3.50"},
                  {"id":"history","before":"[42]","expected":"[42]"}]})
}

fn baseline() -> Repo {
    let repo = Repo::new();
    repo.write("ui/summary.ts", "showTotal(formatMoney(order.total))\n");
    repo.write(FILE, "function show(order) {\nshowTotal(order)\n}\n");
    repo.commit();
    repo.write(PLAN, &spec().to_string());
    repo
}

#[test]
#[cfg(target_os = "linux")]
fn interactive_plan_refuses_canonical_terminal_truncation() {
    let repo = baseline();
    let index = fs::read(repo.0.join(".git/index")).unwrap();
    let head = repo.git(&["rev-parse", "HEAD"]);
    let script = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/plan-terminal.py");
    let report = repo.run("", "python3", &["-I", script.to_str().unwrap(), CLI], 0);
    assert!(report.contains("4094 preserved, 4095/5000 refused"));
    assert_eq!(fs::read(repo.0.join(".git/index")).unwrap(), index);
    assert_eq!(repo.git(&["rev-parse", "HEAD"]), head);
}

fn stage(repo: &Repo, text: &str) {
    repo.write(FILE, text);
    repo.git(&["add", FILE]);
}

fn gate(repo: &Repo, pin: &str, args: &[&str], code: i32) -> Value {
    let args = [&["gate", "--json", "--plan", PLAN, "--pin", pin][..], args].concat();
    let out = repo.run("", CLI, &args, code);
    if code == 1 || code == 2 {
        return Value::Null;
    }
    let report: Value = serde_json::from_str(&out).unwrap();
    assert_eq!(
        report["status"],
        if code == 0 { "satisfied" } else { "blocked" }
    );
    assert_eq!(report["planId"], pin);
    report
}

fn proof(report: &Value) -> Value {
    json!({"version":1, "planId":report["planId"], "evidenceId":report["evidenceId"],
        "observations":[{"id":"history","before":"[42]","after":"[42]"},
                        {"id":"total","before":"3.5","after":"$3.50"}],
        "reductions":[]})
}

#[test]
fn policy_levels_are_pinned_and_cannot_weaken_the_existing_gate() {
    let repo = baseline();
    let mut plan = spec();
    for invalid in [
        json!(null),
        json!([2]),
        json!({"level":0}),
        json!({"level":5}),
        json!({"level":4}),
        json!({"level":1}),
        json!({"level":2,"obligations":[{"id":"x","claim":"a","contractSha256":"0".repeat(64)}]}),
    ] {
        plan["policy"] = invalid;
        repo.write(PLAN, &plan.to_string());
        repo.run("", CLI, &["plan", PLAN], 1);
    }
    plan["policy"] = json!({"level":1});
    plan["files"][0]["path"] = json!("guide.md");
    repo.write(PLAN, &plan.to_string());
    repo.run("", CLI, &["plan", PLAN], 0);
    plan["files"][0]["path"] = json!(FILE);
    plan["policy"] = json!({"level":3});
    repo.write(PLAN, &plan.to_string());
    let pin = repo.run("", CLI, &["plan", PLAN], 0);
    stage(&repo, FORMATTED);
    let request = gate(&repo, &pin, &["--staged"], 3);
    assert_eq!(request["measurements"], "missing");
    repo.write(PROOF, &proof(&request).to_string());
    let report = gate(&repo, &pin, WITH_PROOF, 3);
    assert_eq!(report["measurements"], "passed");
    blocked(&report, "missing_review");
    plan["policy"] = json!({"level":2});
    repo.write(PLAN, &plan.to_string());
    gate(&repo, &pin, WITH_PROOF, 1);
}

#[test]
fn pinned_formal_policy_needs_review_and_complete_current_replay() {
    let repo = baseline();
    let mut plan = spec();
    plan["policy"] = json!({"level":4,"obligations":[
        {"id":"display","claim":"Display cents","contractSha256":"a".repeat(64)},
        {"id":"history","claim":"Never write on redraw","contractSha256":"b".repeat(64)}]});
    repo.write(PLAN, &plan.to_string());
    let pin = repo.run("", CLI, &["plan", PLAN], 0);
    stage(&repo, FORMATTED);
    let request = gate(&repo, &pin, &["--staged", "--review-packet"], 3);
    blocked(&request, "missing_review");
    blocked(&request, "formal_unproven");
    assert_eq!(request["reviewPacket"]["evidenceId"], request["evidenceId"]);
    let reply = json!({"version":1,"evidenceId":request["evidenceId"],"outcome":"no_findings",
        "reviewedScope":"checked both redraws"});
    repo.write(".git/reply.json", &reply.to_string());
    repo.write(PROOF, &proof(&request).to_string());
    let measured = ["--staged", "--proof", PROOF, "--result", ".git/reply.json"];
    blocked(&gate(&repo, &pin, &measured, 3), "formal_unproven");
    let file = ".git/verification.json";
    let args = [&measured[..], &["--verification", file]].concat();
    let row = |id| json!({"id":id,"status":"proved","artifactSha256":"1".repeat(64),"replaySha256":"2".repeat(64)});
    let mut report = json!({"version":1,"planId":pin,"evidenceId":request["evidenceId"],
        "results":[row("history"),row("display")]});
    repo.write(file, &report.to_string());
    let pass = gate(&repo, &pin, &args, 0);
    assert_eq!(pass["policy"]["level"], 4);
    assert_eq!(pass["policy"]["reported"], "proved");
    let mut bad_proof = proof(&request);
    bad_proof["observations"][0]["after"] = json!("lost");
    repo.write(PROOF, &bad_proof.to_string());
    blocked(&gate(&repo, &pin, &args, 3), "regression");
    repo.write(PROOF, &proof(&request).to_string());
    for rows in [
        json!([]),
        json!([row("display")]),
        json!([{"id":"history","status":"unproven"},row("display")]),
    ] {
        report["results"] = rows;
        repo.write(file, &report.to_string());
        blocked(&gate(&repo, &pin, &args, 3), "formal_unproven");
    }
    report["results"] =
        json!([{"id":"display","status":"refuted","artifactSha256":"9".repeat(64)}]);
    repo.write(file, &report.to_string());
    blocked(&gate(&repo, &pin, &args, 3), "formal_refuted");
    for rows in [
        json!([row("display"), row("display")]),
        json!([row("other")]),
        json!([{"id":"history","status":"proved"}]),
        json!([{"id":"history","status":"tested"}]),
    ] {
        report["results"] = rows;
        repo.write(file, &report.to_string());
        gate(&repo, &pin, &args, 1);
    }
    report["results"] = json!([row("history"), row("display")]);
    report["planId"] = json!("stale");
    repo.write(file, &report.to_string());
    gate(&repo, &pin, &args, 1);
    report["planId"] = json!(pin);
    report["evidenceId"] = json!("stale");
    repo.write(file, &report.to_string());
    gate(&repo, &pin, &args, 1);
}

fn blocked(report: &Value, code: &str) {
    assert!(
        report["blockers"]
            .as_array()
            .unwrap()
            .iter()
            .any(|b| b["code"] == code),
        "{report}"
    );
}

#[test]
fn requires_proof_of_the_actual_change_and_protected_behavior() {
    let repo = baseline();
    let pin = repo.run("", CLI, &["plan", PLAN], 0);
    blocked(&gate(&repo, &pin, &["--staged"], 3), "no_changes");
    stage(&repo, FORMATTED);
    repo.write(FILE, "unselected\n");
    let index = fs::read(repo.0.join(".git/index")).unwrap();
    let report = gate(&repo, &pin, &["--staged"], 3);
    blocked(&report, "missing_proof");
    assert!(report.get("patch").is_none());
    assert_eq!(
        report["evidenceId"],
        repo.packet("", &super::STAGED)["evidenceId"]
    );
    let valid = proof(&report);
    repo.write(PROOF, &valid.to_string());
    let ok = gate(&repo, &pin, WITH_PROOF, 0);
    assert_eq!(ok["reviewStatus"], "pending_review");
    assert_eq!(ok["blockers"], json!([]));
    for (index, key, value, code) in [
        (0, "after", "[]", "regression"),
        (1, "before", "$3.50", "wrong_baseline"),
        (1, "after", "$3.5", "unmet_check"),
    ] {
        let mut wrong = valid.clone();
        wrong["observations"][index][key] = json!(value);
        repo.write(PROOF, &wrong.to_string());
        blocked(&gate(&repo, &pin, WITH_PROOF, 3), code);
    }
    assert_eq!(fs::read(repo.0.join(".git/index")).unwrap(), index);
    assert_eq!(
        fs::read_to_string(repo.0.join(FILE)).unwrap(),
        "unselected\n"
    );
    repo.write(PROOF, &valid.to_string());
    stage(&repo, "a different patch\n");
    gate(&repo, &pin, WITH_PROOF, 1);
}

#[test]
fn module_question_also_requires_a_gate_decision() {
    let repo = baseline();
    let path = "invoice.mjs";
    let mut plan = spec();
    plan["files"][0]["path"] = json!(path);
    repo.write(PLAN, &plan.to_string());
    repo.write(path, "send(invoice);\n");
    repo.commit();
    let pin = repo.run("", CLI, &["plan", PLAN], 0);
    repo.write(
        path,
        "send(invoice);\nconst dispatch = (item) => send(item);\n",
    );
    repo.git(&["add", path]);
    let report = gate(&repo, &pin, &["--staged"], 3);
    blocked(&report, "unresolved_questions");
    assert_eq!(report["probes"][0]["rule"], "NS04");
}

#[test]
fn a_clean_summary_cannot_override_a_surplus_edit_or_an_unanswered_question() {
    let repo = baseline();
    let pin = repo.run("", CLI, &["plan", PLAN], 0);
    stage(&repo, &format!("{FORMATTED}\n// caching for later\n"));
    let report = gate(&repo, &pin, &["--staged"], 3);
    let mut data = proof(&report);
    assert_eq!(
        report["probes"],
        json!([
        {"kind":"omit","file":0,"old":{"start":1,"end":2},"new":{"start":1,"end":2}},
        {"kind":"omit","file":0,"old":{"start":3,"end":3},"new":{"start":3,"end":5}}])
    );
    data["reductions"] = json!([{"probe":0,"check":"total","actual":"3.5"},
                                    {"probe":0,"check":"history","actual":"[42]"}]);
    repo.write(PROOF, &data.to_string());
    blocked(&gate(&repo, &pin, WITH_PROOF, 3), "missing_reduction");
    data["reductions"].as_array_mut().unwrap().extend([
        json!({"probe":1,"check":"total","actual":"$3.50"}),
        json!({"probe":1,"check":"history","actual":"[42]"}),
    ]);
    repo.write(PROOF, &data.to_string());
    blocked(&gate(&repo, &pin, WITH_PROOF, 3), "unjustified");

    stage(
        &repo,
        "function show(order) {\n// showTotal(order)\nshowTotal(order)\n}\n",
    );
    let report = gate(&repo, &pin, &["--staged"], 3);
    assert_eq!(report["probes"][0]["rule"], "NS09");
    assert_eq!(report["probes"][0]["line"], 2);
    let mut data = proof(&report);
    data["reductions"] = json!([{"probe":0,"check":"total","actual":"3.5"},
                                    {"probe":0,"check":"history","actual":"[42]"}]);
    repo.write(PROOF, &data.to_string());
    let flags = &["--staged", "--proof", PROOF, "--result", "response.json"];
    for outcome in [
        json!({"outcome":"no_findings","reviewedScope":"Display"}),
        json!({"outcome":"ask","question":"Required example?"}),
    ] {
        repo.write("response.json", &decision(&report, outcome).to_string());
        gate(&repo, &pin, flags, 3);
    }
}

#[test]
fn gate_refuses_to_silently_discard_a_question_in_ambiguous_context() {
    let repo = baseline();
    let middle = "next(order);\n".repeat(12);
    let direct = format!("showTotal(order);\n{middle}showTotal(order)\nnext(order)\n");
    repo.write(FILE, &direct);
    repo.commit();
    let pin = repo.run("", CLI, &["plan", PLAN], 0);
    let export = "export const digits = 2;\n";
    let comment = "// showTotal(order);\n";
    for text in [
        format!("const label = `\n/*\n`;\n{comment}{direct}"),
        format!("const label = `\n/*\n`;\n{comment}{direct}const end = `*/`;\n"),
        direct.replace(
            "showTotal(order);",
            "try {\nshowTotal(order);\n\n} catch (e) { throw e; }",
        ),
        direct.replace(
            "showTotal(order)\n",
            "export const digits = 2;\n// showTotal(order)\nshowTotal(order)\n",
        ),
        format!("export const digits = 2\n{comment}{direct}"),
        format!("const label = `Total`\n{comment}{direct}"),
        format!("const digits = 2\n{comment}{direct}"),
        format!("{export}{comment}{direct}"),
        format!("{comment}{direct}const label = `Total`;\n"),
    ] {
        stage(&repo, &text);
        let packet = repo.packet("", &super::STAGED);
        assert_eq!(packet["questions"], json!([]));
        let mut data = proof(&packet);
        data["planId"] = json!(pin);
        repo.write(PROOF, &data.to_string());
        gate(&repo, &pin, WITH_PROOF, 1);
    }
    // An export alone does not suppress any recognizable question.
    stage(&repo, &format!("{export}{direct}"));
    let report = gate(&repo, &pin, &["--staged"], 3);
    repo.write(PROOF, &proof(&report).to_string());
    gate(&repo, &pin, WITH_PROOF, 0);
}

#[test]
fn gate_never_borrows_rethrow_evidence_across_a_hunk_boundary() {
    for gap in [5, 6, 7, 4096] {
        let repo = baseline();
        let body = format!("showTotal(order);\n{}", "// unchanged\n".repeat(gap));
        repo.write(FILE, &body);
        repo.commit();
        let pin = repo.run("", CLI, &["plan", PLAN], 0);
        stage(
            &repo,
            &format!("try {{\n{body}}} catch (e) {{ throw e; }}\n"),
        );
        let packet = repo.packet("", &super::STAGED);
        assert_eq!(packet["questions"], json!([]));
        assert_eq!(
            packet["patch"].as_str().unwrap().matches("\n@@ ").count(),
            if gap == 5 { 1 } else { 2 }
        );
        gate(&repo, &pin, &["--staged"], 1);
    }
}

#[test]
fn gate_filters_controls_from_display_only() {
    let repo = baseline();
    repo.write("display.json", "{}");
    repo.commit();
    let mut plan = spec();
    plan["files"][0]["path"] = json!("display.json");
    plan["checks"][1]["id"] = json!("history\u{7f}");
    repo.write(PLAN, &plan.to_string());
    let pin = repo.run("", CLI, &["plan", PLAN], 0);
    let key = "cache\u{85}é";
    repo.write("display.json", &json!({(key):true}).to_string());
    repo.git(&["add", "display.json"]);
    let report = gate(&repo, &pin, &["--staged"], 3);
    let mut data = proof(&report);
    data["observations"].as_array_mut().unwrap().remove(0);
    repo.write(PROOF, &data.to_string());
    let report = gate(&repo, &pin, WITH_PROOF, 3);
    assert_eq!(report["probes"][0]["key"], key);
    assert_eq!(report["blockers"][0]["check"], "history\u{7f}");
    let text = repo.run(
        "",
        CLI,
        &[
            "gate", "--staged", "--plan", PLAN, "--pin", &pin, "--proof", PROOF,
        ],
        3,
    );
    assert!(text.contains("history") && text.contains("cacheé"));
    assert!(!text.contains(['\u{7f}', '\u{85}']));
}

#[test]
fn scope_and_explicit_findings_block_even_with_matching_measurements() {
    let repo = baseline();
    let pin = repo.run("", CLI, &["plan", PLAN], 0);
    repo.write("ui/summary.ts", "changed the precedent instead\n");
    repo.git(&["add", "ui/summary.ts"]);
    let report = gate(&repo, &pin, &["--staged"], 3);
    repo.write(PROOF, &proof(&report).to_string());
    blocked(&gate(&repo, &pin, WITH_PROOF, 3), "out_of_scope");
    repo.git(&["restore", "--staged", "ui/summary.ts"]);
    stage(
        &repo,
        "function show(order) {\nshowTotal(formatMoney(order.total))\nsaveRecentOrder(order.id)\n}\n",
    );
    let report = gate(&repo, &pin, &["--staged"], 3);
    repo.write(PROOF, &proof(&report).to_string());
    let body = json!({"outcome":"findings", "findings":[history_finding()]});
    repo.write("response.json", &decision(&report, body).to_string());
    let flags = &["--staged", "--proof", PROOF, "--result", "response.json"];
    blocked(&gate(&repo, &pin, flags, 3), "open_review");
    stage(&repo, FORMATTED);
    gate(&repo, &pin, &["--staged", "--result", "response.json"], 1);
}

#[test]
fn plans_are_pinned_before_staging_and_not_interchangeable() {
    let repo = baseline();
    for (field, value) in [
        ("intent", json!(" \t")),
        ("precedent", json!("ui")),
        ("precedent", json!("../order.ts")),
        ("precedent", json!("absent")),
        ("checks", json!([spec()["checks"][0]])),
        ("checks", json!([spec()["checks"][1]])),
        (
            "checks",
            json!([
                spec()["checks"][0],
                spec()["checks"][0],
                spec()["checks"][1]
            ]),
        ),
        ("files", json!([{"path":FILE,"why":"  "}])),
        ("files", json!([[FILE, "looks plausible"]])),
        ("files", json!([spec()["files"][0], spec()["files"][0]])),
        ("version", json!(2)),
        ("approve", json!(true)),
    ] {
        let mut invalid = spec();
        invalid[field] = value;
        repo.write(PLAN, &invalid.to_string());
        repo.run("", CLI, &["plan", PLAN], 1);
    }
    repo.write(PLAN, &spec().to_string());
    let pin = repo.run("", CLI, &["plan", PLAN], 0);
    let mut revised = spec();
    revised["files"][0]["why"] = json!("a different justification");
    repo.write(PLAN, &revised.to_string());
    let other = repo.run("", CLI, &["plan", PLAN], 0);
    assert_ne!(pin, other);
    stage(&repo, FORMATTED);
    repo.run("", CLI, &["plan", PLAN], 1);
    gate(&repo, &pin, &["--staged"], 1);
    let report = gate(&repo, &other, &["--staged"], 3);
    repo.write(PROOF, &proof(&report).to_string());
    repo.write(PLAN, &spec().to_string());
    gate(&repo, &pin, WITH_PROOF, 1);
    repo.git(&["commit", "-m", "another baseline"]);
    gate(&repo, &pin, &["--staged"], 1);
}

#[test]
fn requires_measurements_not_just_a_pass_flag() {
    let repo = baseline();
    let pin = repo.run("", CLI, &["plan", PLAN], 0);
    stage(&repo, FORMATTED);
    let report = gate(&repo, &pin, &["--staged"], 3);
    let valid = proof(&report);
    let mut incomplete = valid.clone();
    incomplete["observations"].as_array_mut().unwrap().pop();
    repo.write(PROOF, &incomplete.to_string());
    blocked(&gate(&repo, &pin, WITH_PROOF, 3), "missing_check");
    let obs = &valid["observations"][0];
    for (key, value) in [
        ("version", json!(0)),
        ("passed", json!(true)),
        ("observations", json!([obs, obs])),
        (
            "observations",
            json!([{"id":"not-planned","before":"","after":""}]),
        ),
        ("observations", json!([{"id":"history","passed":true}])),
        (
            "reductions",
            json!([{"probe":0,"check":"total","actual":"3.5"}]),
        ),
    ] {
        let mut invalid = valid.clone();
        invalid[key] = value;
        repo.write(PROOF, &invalid.to_string());
        gate(&repo, &pin, WITH_PROOF, 1);
    }
    let duplicate = valid
        .to_string()
        .replace(r#""version":1"#, r#""version":2,"version":1"#);
    repo.write(PROOF, &duplicate);
    gate(&repo, &pin, WITH_PROOF, 1);
    for len in [1024 * 1024, 1024 * 1024 + 1, 2 * 1024 * 1024] {
        let body = valid.to_string();
        repo.write(PROOF, &(body.clone() + &" ".repeat(len - body.len())));
        gate(&repo, &pin, WITH_PROOF, i32::from(len > 1024 * 1024));
    }
}

#[test]
fn base_and_event_share_the_pinned_selection_but_not_a_changed_base_tip() {
    let repo = baseline();
    let pin = repo.run("", CLI, &["plan", PLAN], 0);
    let base = repo.git(&["rev-parse", "HEAD"]);
    repo.git(&["switch", "-c", "feature"]);
    stage(&repo, FORMATTED);
    let head = repo.commit();
    let report = gate(&repo, &pin, &["--base", "main"], 3);
    let event = json!({"number":1, "pull_request":{"base":{"sha":base},"head":{"sha":head}}});
    repo.write("event.json", &event.to_string());
    repo.write(PROOF, &proof(&report).to_string());
    let flags = &["--pr-event", "event.json", "--proof", PROOF];
    gate(&repo, &pin, flags, 0);
    repo.git(&["switch", "main"]);
    gate(&repo, &pin, flags, 1);
    repo.write("unrelated", "new base tip");
    repo.git(&["add", "unrelated"]);
    repo.git(&["commit", "-m", "advance main"]);
    repo.git(&["switch", "feature"]);
    gate(&repo, &pin, &["--base", "main", "--proof", PROOF], 1);
}

#[test]
fn gate_requires_one_plan_pin_and_scope_and_never_starts_a_client() {
    let repo = Repo::empty();
    for args in [
        &["plan"][..],
        &["gate", "--staged"][..],
        &["review", "--staged", "--plan", PLAN],
        &["review", "--base", "main", "--proof", PROOF],
        &["gate", "--staged", "--plan", PLAN],
        &["gate", "--staged", "--pin", "1"],
        &["review", "--staged", "--json", "--review-packet"],
        &[
            "gate",
            "--staged",
            "--plan",
            PLAN,
            "--pin",
            "1",
            "--review-packet",
        ],
    ] {
        repo.run("", CLI, args, 2);
    }
    for flags in [
        &[][..],
        &["--staged", "--base", "main"],
        &["--staged", "--pin", "2"],
        &["--staged", "--proof", PROOF, "--proof", PROOF],
        &["--staged", "--review-packet", "--review-packet"],
        &["--staged", "--review-packet", "--proof", PROOF],
        &["--staged", "--review-packet", "--result", "decision.json"],
        &["--staged", "--intent", "swapped"],
        &[
            "--staged",
            "--reviewer",
            "codex",
            "--allow-disclosure",
            "current",
        ],
    ] {
        gate(&repo, "1", flags, 2);
    }
}

#[test]
fn preservation_can_justify_an_edit_but_only_for_a_planned_failure() {
    let repo = baseline();
    let mut plan = spec();
    plan["checks"][1]["counterexample"] = json!("[42]");
    repo.write(PLAN, &plan.to_string());
    repo.run("", CLI, &["plan", PLAN], 1);
    plan["checks"][1]["counterexample"] = json!("[]");
    repo.write(PLAN, &plan.to_string());
    let pin = repo.run("", CLI, &["plan", PLAN], 0);
    stage(&repo, &format!("{FORMATTED}restoreHistory(order)\n"));
    let report = gate(&repo, &pin, &["--staged"], 3);
    let mut data = proof(&report);
    data["reductions"] = json!([
        {"probe":0,"check":"total","actual":"3.5"},
        {"probe":0,"check":"history","actual":"[42]"},
        {"probe":1,"check":"total","actual":"$3.50"},
        {"probe":1,"check":"history","actual":"[]"}
    ]);
    repo.write(PROOF, &data.to_string());
    gate(&repo, &pin, WITH_PROOF, 0);
    data["reductions"][3]["actual"] = json!("crash");
    repo.write(PROOF, &data.to_string());
    blocked(&gate(&repo, &pin, WITH_PROOF, 3), "unexpected_reduction");
    data["reductions"][3]["check"] = json!("total");
    repo.write(PROOF, &data.to_string());
    gate(&repo, &pin, WITH_PROOF, 1);
}

#[test]
fn gate_bounds_work_without_silent_truncation() {
    let repo = baseline();
    let calls = |n: usize| {
        (0..100)
            .map(|i| {
                let call = format!("call{i}(x);\n");
                if i < n {
                    format!("// {call}{call}")
                } else {
                    call
                }
            })
            .collect::<String>()
    };
    repo.write(FILE, &calls(0));
    repo.git(&["add", FILE]);
    repo.git(&["commit", "-m", "Existing calls"]);
    let pin = repo.run("", CLI, &["plan", PLAN], 0);
    for n in [1, 32, 33, 100] {
        stage(&repo, &calls(n));
        if n > 32 {
            gate(&repo, &pin, &["--staged"], 1);
            continue;
        }
        let report = gate(&repo, &pin, &["--staged"], 3);
        let probes = report["probes"].as_array().unwrap();
        assert_eq!(probes.len(), if n == 1 { 1 } else { 2 * n });
        assert_eq!(probes.last().unwrap()["line"], 2 * n - 1);
    }
}

#[test]
fn newly_added_and_deleted_files_are_not_empty_blobs() {
    let repo = baseline();
    let mut plan = spec();
    plan["files"] = json!([spec()["files"][0],{"path":"ui/display.ts","why":"New display entry"}]);
    repo.write(PLAN, &plan.to_string());
    let pin = repo.run("", CLI, &["plan", PLAN], 0);
    repo.git(&["mv", FILE, "ui/display.ts"]);
    let report = gate(&repo, &pin, &["--staged"], 3);
    assert_eq!(report["files"], json!(["ui/display.ts", FILE]));
    let old = repo.git(&["rev-parse", "HEAD:ui/order.ts"]);
    assert_eq!(
        report["blobs"],
        json!([{"before":null,"after":old},{"before":old,"after":null}])
    );
    assert_eq!(report["probes"][0]["old"], json!({"start":0,"end":0}));
    assert_eq!(report["probes"][1]["new"], json!({"start":0,"end":0}));
    repo.write("ui/display.ts", "");
    repo.git(&["add", "ui/display.ts"]);
    gate(&repo, &pin, &["--staged"], 1);
}

#[test]
fn only_an_explicit_pending_gate_handoff_returns_the_private_patch() {
    let repo = baseline();
    let flags = &["--staged", "--review-packet"];
    let optional = repo.run("", CLI, &["plan", PLAN], 0);
    let mut plan = spec();
    plan["requireReview"] = json!(true);
    repo.write(PLAN, &plan.to_string());
    let pin = repo.run("", CLI, &["plan", PLAN], 0);
    stage(&repo, FORMATTED);
    let normal = gate(&repo, &pin, &["--staged"], 3);
    assert!(normal.get("reviewPacket").is_none());
    let mut handoff = gate(&repo, &pin, flags, 3);
    let packet = handoff
        .as_object_mut()
        .unwrap()
        .remove("reviewPacket")
        .unwrap();
    assert_eq!(packet, repo.packet("", &super::STAGED));
    assert_eq!(handoff, normal);
    repo.write(PLAN, &spec().to_string());
    assert!(
        gate(&repo, &optional, flags, 3)
            .get("reviewPacket")
            .is_none()
    );
    repo.write(PLAN, &plan.to_string());
    repo.write("unplanned", "private\n");
    repo.git(&["add", "unplanned"]);
    assert!(gate(&repo, &pin, flags, 3).get("reviewPacket").is_none());
}

#[test]
fn a_pinned_review_requirement_cannot_be_downgraded_by_omitting_the_result() {
    let repo = baseline();
    let mut plan = spec();
    plan["requireReview"] = json!(true);
    repo.write(PLAN, &plan.to_string());
    let pin = repo.run("", CLI, &["plan", PLAN], 0);
    stage(&repo, FORMATTED);
    let report = gate(&repo, &pin, &["--staged"], 3);
    repo.write(PROOF, &proof(&report).to_string());
    blocked(&gate(&repo, &pin, WITH_PROOF, 3), "missing_review");
    let clean = decision(
        &report,
        json!({"outcome":"no_findings", "reviewedScope":"Order display and history"}),
    );
    repo.write("response.json", &clean.to_string());
    gate(
        &repo,
        &pin,
        &["--staged", "--result", "response.json", "--proof", PROOF],
        0,
    );
    let text = repo.run(
        "",
        CLI,
        &["gate", "--staged", "--plan", PLAN, "--pin", &pin],
        3,
    );
    assert!(text.contains("--proof") && text.contains("--result") && !text.contains("showTotal"));
}

#[test]
fn a_new_json_setting_is_probed_or_rejected_never_silently_dropped() {
    let repo = baseline();
    let config = "display.json";
    repo.write(config, r#"{"current":1}"#);
    repo.git(&["add", config]);
    repo.git(&["commit", "-m", "Existing settings"]);
    let mut plan = spec();
    plan["files"][0]["path"] = json!(config);
    repo.write(PLAN, &plan.to_string());
    let pin = repo.run("", CLI, &["plan", PLAN], 0);
    let probe = |raw: &str, code| {
        repo.write(config, raw);
        repo.git(&["add", config]);
        gate(&repo, &pin, &["--staged"], code)
    };
    for count in [1, 64, 65, 256] {
        let mut config = json!({"current":2});
        for n in 0..count {
            config[n.to_string()] = json!(n);
        }
        let report = probe(&config.to_string(), if count > 64 { 1 } else { 3 });
        if count <= 64 {
            assert_eq!(report["probes"].as_array().unwrap().len(), count);
        }
    }
    for len in [1024, 1025, 4096] {
        let raw = json!({("x".repeat(len)):true});
        probe(&raw.to_string(), if len > 1024 { 1 } else { 3 });
    }
    probe("{", 1);
    probe(r#"{"current":0,"cu\u0072rent":2}"#, 1);
}
