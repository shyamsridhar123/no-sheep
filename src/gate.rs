//! Read-only PDD gate. Trust the caller to pin intent and measure the selected blobs.
use crate::{
    change,
    decision::{self, Named},
    locations,
    review::{self, Review},
};
use serde::{
    Deserialize, Deserializer,
    de::{MapAccess, Visitor},
};
use serde_json::{Value, json};
use std::{
    collections::{BTreeSet, HashMap, HashSet},
    io,
    path::Path,
    process::ExitCode,
};

const MAX_PROBES: usize = 64;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Plan {
    version: u8,
    intent: String,
    precedent: String,
    files: Vec<Named<Scope>>,
    checks: Vec<Named<Check>>,
    #[serde(default)]
    require_review: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Scope {
    path: String,
    why: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Check {
    id: String,
    before: String,
    expected: String,
    counterexample: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Proof {
    version: u8,
    plan_id: String,
    evidence_id: String,
    observations: Vec<Named<Observation>>,
    reductions: Vec<Named<Reduction>>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Observation {
    id: String,
    before: String,
    after: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Reduction {
    probe: usize,
    check: String,
    actual: String,
}

fn git_path(path: &str) -> bool {
    !path.trim().is_empty()
        && !path.contains('\0')
        && !path.split('/').any(|part| matches!(part, "" | "." | ".."))
}

fn read_plan(bytes: &[u8]) -> Result<Plan, String> {
    let Named(plan): Named<Plan> =
        serde_json::from_slice(bytes).map_err(|e| format!("invalid PDD plan: {e}"))?;
    if plan.version != 1
        || plan.intent.trim().is_empty()
        || !git_path(&plan.precedent)
        || plan.precedent.len() > 12 * 1024
    {
        return Err(
            "expected a v1 plan, explicit intent and a repository-relative precedent".into(),
        );
    }
    let mut paths = HashSet::new();
    for Named(file) in &plan.files {
        if !git_path(&file.path) || file.why.trim().is_empty() || !paths.insert(&file.path) {
            return Err("expected unique, justified repository-relative paths in files".into());
        }
    }
    if paths.is_empty() {
        return Err("plan has no justified files".into());
    }
    let mut ids = HashSet::new();
    for Named(check) in &plan.checks {
        if check.counterexample.as_ref() == Some(&check.expected) {
            return Err("a counterexample must differ from the expected observation".into());
        }
        if check.id.trim().is_empty() || !ids.insert(&check.id) {
            return Err("expected unique nonblank check IDs".into());
        }
    }
    let preserve = plan
        .checks
        .iter()
        .filter(|Named(c)| c.before == c.expected)
        .count();
    if preserve == 0 || preserve == plan.checks.len() {
        return Err("plan needs a counterexample (before != expected) and a preservation check (before == expected)".into());
    }
    Ok(plan)
}

// Bind exact plan bytes, the baseline tree's commit and the bundled rule catalog.
// A content ID is not an identity: the caller must keep the original pin independently.
fn pin(plan: &[u8], precedent: &str, from: &str) -> Result<String, String> {
    if from == "empty" {
        return Err("PDD needs a committed baseline".into());
    }
    let entry = crate::git(&[
        "ls-tree",
        "--full-tree",
        "-z",
        from,
        "--",
        &format!(":(top,literal){precedent}"),
    ])?;
    if !entry.split_once('\t').is_some_and(|(meta, name)| {
        (meta.starts_with("100644 blob ") || meta.starts_with("100755 blob "))
            && name.strip_suffix('\0') == Some(precedent)
    }) {
        return Err("precedent must be a tracked regular file at the baseline".into());
    }
    crate::blob_id(
        &[
            b"no-sheep-pdd-v1\0".as_slice(),
            from.as_bytes(),
            b"\0",
            crate::CATALOG,
            b"\0",
            plan,
        ]
        .concat(),
    )
}

pub fn plan(path: &Path) -> Result<(), String> {
    let bytes = review::input(path, "PDD plan")?;
    let spec = read_plan(&bytes)?;
    let baseline = change::select(&change::tips(None)?, false)?;
    if baseline.from == "empty" || !baseline.files.is_empty() {
        return Err("plan against a committed HEAD before staging changes".into());
    }
    println!("{}", pin(&bytes, &spec.precedent, &baseline.from)?);
    Ok(())
}

// A Value map alone accepts a second setting with the same decoded name.
// Keep only top-level names; the test harness owns the meaning of the values.
fn json_keys(id: &str) -> Result<BTreeSet<String>, String> {
    struct Keys;
    impl<'de> Visitor<'de> for Keys {
        type Value = BTreeSet<String>;
        fn expecting(&self, fmt: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            fmt.write_str("a JSON object with unique keys")
        }
        fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
            let mut keys = BTreeSet::new();
            while let Some(key) = map.next_key::<String>()? {
                if !keys.insert(key) {
                    return Err(serde::de::Error::custom("duplicate top-level JSON key"));
                }
                map.next_value::<Value>()?;
            }
            Ok(keys)
        }
    }
    let text = crate::git(&["cat-file", "blob", id])?;
    let mut de = serde_json::Deserializer::from_str(&text);
    let parsed = if text.trim_start().starts_with('{') {
        de.deserialize_map(Keys)
    } else {
        Value::deserialize(&mut de).map(|_| BTreeSet::new())
    };
    parsed
        .and_then(|keys| de.end().map(|_| keys))
        .map_err(|e| format!("cannot inspect selected JSON: {e}"))
}

// A trailing comma can fuse a speculative setting to a necessary text edit.
fn added_keys(change: &change::Change, probes: &mut Vec<Value>) -> Result<(), String> {
    for (file, pair) in change.blobs.iter().enumerate() {
        let Some(after) = &pair.after else {
            continue;
        };
        if !change.files[file].ends_with(".json") {
            continue;
        }
        let old = match &pair.before {
            Some(before) => json_keys(before)?,
            None => BTreeSet::new(),
        };
        for key in json_keys(after)?.difference(&old) {
            if key.len() > 1024 || probes.len() >= MAX_PROBES {
                return Err("PDD JSON probe budget exceeded; narrow the change".into());
            }
            probes.push(json!({"kind":"drop_key","file":file,"key":key}));
        }
    }
    Ok(())
}

fn probes(change: &change::Change, packet: &Value) -> Result<Vec<Value>, String> {
    let mut probes = Vec::new();
    let mut covered = HashSet::new();
    locations::edits(&change.files, &change.patch, |file, old, new| {
        // Additional NS07/09 questions each end a distinct edit before a context line.
        // Never let the review question budget silently truncate the gate's obligations.
        if probes.len() == crate::signal::ADDITIONAL_LIMIT {
            return Err("PDD gate exceeds 32 independent edits; narrow the change".into());
        }
        covered.insert(file);
        probes.push(json!({"kind":"omit", "file":file, "old":old, "new":new}));
        Ok(())
    })?;
    if covered.len() != change.files.len() {
        return Err("PDD gate needs a text edit in each changed file".into());
    }
    // Omitting the sole edit is exactly the baseline. Do not demand the same run twice.
    if probes.len() == 1 {
        probes.clear();
    }
    added_keys(change, &mut probes)?;
    for question in packet["questions"].as_array().unwrap() {
        if probes.len() >= MAX_PROBES {
            return Err("PDD probe budget exceeded; narrow the change".into());
        }
        let mut probe = question.clone();
        probe["kind"] = json!("alternative");
        probes.push(probe);
    }
    Ok(probes)
}

fn assess(
    spec: &Plan,
    proof: Proof,
    count: usize,
    blockers: &mut Vec<Value>,
) -> Result<(), String> {
    let checks: HashMap<_, _> = spec.checks.iter().map(|Named(c)| (&c.id, c)).collect();
    let mut seen = HashSet::new();
    for Named(obs) in &proof.observations {
        let check = checks
            .get(&obs.id)
            .ok_or("observation cites an unknown check")?;
        if !seen.insert(&obs.id) {
            return Err("duplicate observation".into());
        }
        if obs.before != check.before {
            blockers.push(json!({"code":"wrong_baseline", "check":obs.id}));
        }
        if obs.after != check.expected {
            let code = if check.before == check.expected {
                "regression"
            } else {
                "unmet_check"
            };
            blockers.push(json!({"code":code, "check":obs.id}));
        }
    }
    for Named(check) in &spec.checks {
        if !seen.contains(&check.id) {
            blockers.push(json!({"code":"missing_check", "check":check.id}));
        }
    }
    // Every smaller variant must run the same cases. An invented failure,
    // missing result or different output isn't the predicted counterexample.
    let mut coverage = vec![HashSet::new(); count];
    let mut changed = vec![false; count];
    for Named(trial) in proof.reductions {
        let ids = coverage
            .get_mut(trial.probe)
            .ok_or("unknown reduction probe")?;
        let check = checks
            .get(&trial.check)
            .ok_or("reduction cites an unknown check")?;
        if !ids.insert(trial.check) {
            return Err("duplicate check for a reduction probe".into());
        }
        if trial.actual != check.expected {
            changed[trial.probe] = true;
            if trial.actual != check.before && check.counterexample.as_ref() != Some(&trial.actual)
            {
                blockers.push(
                    json!({"code":"unexpected_reduction", "probe":trial.probe, "check":check.id}),
                );
            }
        }
    }
    for (probe, ids) in coverage.iter().enumerate() {
        if ids.len() != checks.len() {
            blockers.push(json!({"code":"missing_reduction", "probe":probe}));
        } else if !changed[probe] {
            blockers.push(json!({"code":"unjustified", "probe":probe}));
        }
    }
    Ok(())
}

pub struct Gate<'a> {
    pub plan: &'a Path,
    pub pin: &'a str,
    pub proof: Option<&'a Path>,
    pub review_packet: bool,
}

impl Gate<'_> {
    pub fn run(self, selection: Review<'_>) -> Result<ExitCode, String> {
        // Read even a slow producer before selecting Git evidence, not after it.
        let proof = match self.proof {
            Some(path) if path == Path::new("-") => {
                Some(review::bounded(io::stdin().lock(), "proof")?)
            }
            Some(path) => Some(review::input(path, "proof")?),
            None => None,
        };
        let response = selection.read_result()?;
        let bytes = review::input(self.plan, "PDD plan")?;
        let spec = read_plan(&bytes)?;
        let (packet, change, selected) = selection.collect(Some(&spec.intent))?;
        if pin(&bytes, &spec.precedent, &change.from)? != self.pin {
            return Err("plan pin does not match the selected baseline, catalog or plan".into());
        }
        let mut blockers = Vec::new();
        if change.files.is_empty() {
            blockers.push(json!({"code":"no_changes"}));
        }
        let allowed: HashSet<_> = spec.files.iter().map(|Named(f)| &f.path).collect();
        for path in &change.files {
            if !allowed.contains(path) {
                blockers.push(json!({"code":"out_of_scope","rule":"NS01","path":path}));
            }
        }
        // Do not open additional blobs for an unplanned change.
        let probes = if blockers.is_empty() {
            probes(&change, &packet)?
        } else {
            vec![]
        };
        let review_status = if let Some(bytes) = response {
            decision::validate(&bytes, &packet, &change)?["status"].clone()
        } else {
            packet["status"].clone()
        };
        if review_status == "ask" || review_status == "findings" {
            blockers.push(json!({"code":"open_review","outcome":review_status}));
        } else if review_status != "keep" && !packet["questions"].as_array().unwrap().is_empty() {
            blockers.push(json!({"code":"unresolved_questions"}));
        } else if spec.require_review && review_status == "pending_review" {
            blockers.push(json!({"code":"missing_review"}));
        }
        if let Some(bytes) = proof {
            let Named(proof): Named<Proof> =
                serde_json::from_slice(&bytes).map_err(|e| format!("invalid PDD proof: {e}"))?;
            if proof.version != 1
                || proof.plan_id != self.pin
                || proof.evidence_id != packet["evidenceId"]
            {
                return Err(
                    "unsupported version or stale PDD proof; measure the selected change again"
                        .into(),
                );
            }
            assess(&spec, proof, probes.len(), &mut blockers)?;
        } else if !change.files.is_empty() {
            blockers.push(json!({"code":"missing_proof"}));
        }
        let satisfied = blockers.is_empty();
        // The precedent and probe lookups run after packet collection. Do not
        // return a pass for a selection that changed during those Git calls.
        if satisfied {
            selection.recheck(&selected)?;
        }
        let status = if satisfied { "satisfied" } else { "blocked" };
        if selection.json {
            // Reuse the exact selected packet. Another checkout's diff preferences
            // can change the evidence ID even for the same two commit IDs.
            let handoff = self.review_packet
                && matches!(
                    blockers.first().and_then(|b| b["code"].as_str()),
                    Some("missing_review" | "unresolved_questions")
                );
            let mut report = json!({
                "version":1, "status":status, "planId":self.pin, "evidenceId":packet["evidenceId"],
                "scope":packet["scope"], "from":change.from, "to":change.to, "baseTip":change.base_tip,
                "files":change.files, "blobs":change.blobs, "reviewStatus":review_status,
                "probes":probes, "blockers":blockers,
            });
            if handoff {
                report["reviewPacket"] = packet;
            }
            println!("{report}");
        } else {
            println!(
                "PDD {status} · review: {} · not approval\nEvidence: {}",
                review_status.as_str().unwrap(),
                packet["evidenceId"].as_str().unwrap()
            );
            for blocker in blockers {
                println!("- {}", review::terminal(reason(&blocker)));
            }
            if !satisfied {
                for (i, probe) in probes.iter().enumerate() {
                    let location = if let Some(file) = probe["file"].as_u64() {
                        let path = &change.files[file as usize];
                        if probe["kind"] == "drop_key" {
                            format!("{path:?}: omit JSON key {}", probe["key"])
                        } else {
                            format!(
                                "{path:?}: restore old lines {}..{} in place of new lines {}..{} (zero-based, end exclusive)",
                                probe["old"]["start"],
                                probe["old"]["end"],
                                probe["new"]["start"],
                                probe["new"]["end"]
                            )
                        }
                    } else {
                        format!(
                            "{}:{} · {} {}",
                            probe["path"], probe["line"], probe["rule"], probe["question"]
                        )
                    };
                    println!("Probe {i}: {}", review::terminal(location));
                }
            }
        }
        Ok(if satisfied {
            ExitCode::SUCCESS
        } else {
            ExitCode::from(3)
        })
    }
}

fn reason(blocker: &Value) -> String {
    let check = &blocker["check"];
    let probe = &blocker["probe"];
    match blocker["code"].as_str().unwrap() {
        "no_changes" => "No change selected. An empty diff cannot establish the requested improvement.".into(),
        "out_of_scope" => format!("NS01: {} is outside the pinned scope.", blocker["path"]),
        "missing_proof" => "Supply --proof from the trusted harness for this selection (use --json for blob IDs).".into(),
        "missing_review" => "The plan requires a matching reviewer --result.".into(),
        "open_review" => format!("Resolve the review before proceeding: {}.", blocker["outcome"]),
        "unresolved_questions" => "Resolve the questions below. Retention needs a matching keep decision and measured alternatives.".into(),
        "wrong_baseline" => format!("{check}: the baseline does not reproduce the plan."),
        "regression" => format!("{check}: the candidate lost protected behavior."),
        "unmet_check" => format!("{check}: the candidate did not meet the requirement."),
        "missing_check" => format!("{check}: missing observations."),
        "missing_reduction" => format!("Probe {probe}: measure every planned check on the smaller variant."),
        "unexpected_reduction" => format!("Probe {probe}: {check} changed in an unpredicted way. Investigate before proceeding."),
        "unjustified" => format!("Probe {probe}: the smaller variant also meets the plan. Simplify or identify the missing requirement."),
        _ => blocker.to_string(),
    }
}
