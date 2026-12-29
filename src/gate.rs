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
    io::{self, BufRead, Write},
    path::Path,
    process::ExitCode,
};

const MAX_PROBES: usize = 64;

mod admission;
mod policy;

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
    #[serde(default = "policy::legacy")]
    policy: Named<policy::Policy>,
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
    plan.policy.0.validate(&plan)?;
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

fn baseline() -> Result<String, String> {
    let baseline = change::select(&change::tips(None)?, false)?;
    if baseline.from == "empty" || !baseline.files.is_empty() {
        return Err("plan against a committed HEAD before staging changes".into());
    }
    Ok(baseline.from)
}

pub fn plan(path: &Path) -> Result<(), String> {
    let bytes = review::input(path, "PDD plan")?;
    let spec = read_plan(&bytes)?;
    println!("{}", pin(&bytes, &spec.precedent, &baseline()?)?);
    Ok(())
}

// Linux canonical terminals silently discard input after 4095 bytes before newline.
// Stay below that ambiguous boundary; saved plan JSON retains its separate 1 MiB limit.
const MAX_DRAFT_LINE_BYTES: usize = 4094;

pub fn draft(input: impl BufRead, mut out: impl Write) -> Result<Vec<u8>, String> {
    let from = baseline()?;
    writeln!(
        out,
        "Baseline: {from}\nDraft the owner's requirement before implementation. Use independently observed baseline results.\n\
         Each answer may contain up to {MAX_DRAFT_LINE_BYTES} UTF-8 bytes. Put longer or multiline values in JSON."
    )
    .map_err(|e| e.to_string())?;
    let (bytes, spec) = guide(input, &mut out)?;
    if baseline()? != from {
        return Err(
            "Baseline changed while drafting. Inspect the new baseline and start again.".into(),
        );
    }
    pin(&bytes, &spec.precedent, &from)?;
    writeln!(
        out,
        "Inspect the draft JSON and save it as UTF-8 in owner-controlled storage.\n\
         Before staging, run: no-sheep plan <plan.json>\n\
         Keep that pin and the trusted measurement harness outside the patch author's control.\n\
         Measure the baseline, candidate and smaller variants with the same harness.\n\
         A satisfied plan is not a formal proof, global minimality or permission to merge."
    )
    .map_err(|e| e.to_string())?;
    Ok(bytes)
}

fn guide(input: impl BufRead, mut out: impl Write) -> Result<(Vec<u8>, Plan), String> {
    let mut input = input.take(review::MAX_INPUT_BYTES + 1);
    let mut ask = |prompt: &str| -> Result<String, String> {
        write!(out, "{prompt}")
            .and_then(|_| out.flush())
            .map_err(|e| e.to_string())?;
        let mut value = String::new();
        if input.read_line(&mut value).map_err(|e| e.to_string())? == 0 {
            return Err("Plan cancelled before all answers were supplied.".into());
        }
        if input.limit() == 0 {
            return Err("Plan answers exceed 1 MiB.".into());
        }
        // Observations are exact strings. Strip only the terminal's line ending.
        if value.ends_with('\n') {
            value.pop();
            if value.ends_with('\r') {
                value.pop();
            }
        }
        if value.len() > MAX_DRAFT_LINE_BYTES {
            return Err(format!(
                "Plan answer exceeds {MAX_DRAFT_LINE_BYTES} UTF-8 bytes and may have been truncated by the terminal. Edit JSON for longer values. No draft emitted."
            ));
        }
        Ok(value)
    };
    let yes_no = |value: String| match value.trim() {
        "y" | "yes" => Ok(true),
        "n" | "no" => Ok(false),
        _ => Err("Answer yes or no. No draft emitted.".to_owned()),
    };
    let intent = ask("Intended outcome and behavior to preserve: ")?;
    let precedent = ask("Closest tracked precedent (repository-relative path): ")?;
    let mut files = Vec::new();
    let mut path = ask("Allowed file (repository-relative path): ")?;
    while !path.is_empty() {
        files.push(json!({"path": path, "why": ask("Why is this file needed? ")?}));
        path = ask("Another allowed file (blank finishes scope): ")?;
    }
    let mut checks = Vec::new();
    let mut id = ask(
        "Include at least one changed result and one preserved result.\n\
         Check ID: ",
    )?;
    while !id.is_empty() {
        let mut check = json!({
            "id": id,
            "before": ask("Observed before (exact one-line value; empty allowed): ")?,
            "expected": ask("Expected after (exact one-line value; empty allowed): ")?
        });
        if yes_no(ask(
            "Record an additional failure from a smaller variant? (yes/no): ",
        )?)? {
            check["counterexample"] = json!(ask("Predicted wrong value (empty allowed): ")?);
        }
        checks.push(check);
        id = ask("Next check ID (blank finishes checks): ")?;
    }
    let require_review = yes_no(ask("Require a separate contextual review? (yes/no): ")?)?;
    let mut bytes = serde_json::to_vec_pretty(&json!({
        "version": 1, "intent": intent, "precedent": precedent,
        "files": files, "checks": checks, "requireReview": require_review
    }))
    .map_err(|e| e.to_string())?;
    bytes.push(b'\n');
    if bytes.len() as u64 > review::MAX_INPUT_BYTES {
        return Err("PDD plan exceeds 1 MiB.".into());
    }
    let spec = read_plan(&bytes)?;
    Ok((bytes, spec))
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
    pub verification: Option<&'a Path>,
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
        let verification = self
            .verification
            .map(|p| review::input(p, "verification"))
            .transpose()?;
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
        let review_id = response.as_deref().map(crate::blob_id).transpose()?;
        let measurement_id = proof.as_deref().map(crate::blob_id).transpose()?;
        let review_status = if let Some(bytes) = response {
            decision::validate(&bytes, &packet, &change)?["status"].clone()
        } else {
            packet["status"].clone()
        };
        if review_status == "ask" || review_status == "findings" {
            blockers.push(json!({"code":"open_review","outcome":review_status}));
        } else if review_status != "keep" && !packet["questions"].as_array().unwrap().is_empty() {
            blockers.push(json!({"code":"unresolved_questions"}));
        } else if (spec.require_review || spec.policy.0.level >= 3)
            && review_status == "pending_review"
        {
            blockers.push(json!({"code":"missing_review"}));
        }
        let prior = blockers.len();
        let measurements = if let Some(bytes) = proof {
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
            if !change.files.is_empty()
                && blockers.len() == prior
                && !blockers.iter().any(|b| b["code"] == "out_of_scope")
            {
                "passed"
            } else {
                "failed"
            }
        } else {
            if !change.files.is_empty() {
                blockers.push(json!({"code":"missing_proof"}));
            }
            "missing"
        };
        let policy = spec.policy.0.assess(
            verification.as_deref(),
            self.pin,
            &packet["evidenceId"],
            matches!(review_status.as_str(), Some("keep" | "no_findings")),
            &mut blockers,
        )?;
        // Precedent and probe lookups follow collection. Blockers and review
        // packets must refer to the same selection just as a pass must.
        selection.recheck(&selected)?;
        let satisfied = blockers.is_empty();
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
                "files":change.files, "blobs":change.blobs, "reviewStatus":review_status, "reviewId":review_id,
                "probes":probes, "blockers":blockers, "policy":policy, "measurements":measurements,
                "measurementId":measurement_id,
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
            println!(
                "Policy L{} · measurements: {measurements} · reported formal status: {}",
                spec.policy.0.level,
                policy["reported"].as_str().unwrap()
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
        "formal_unproven" => format!("{}: supply a current independent replay with --verification.", blocker["obligation"]),
        "formal_refuted" => format!("{}: investigate the reported counterexample.", blocker["obligation"]),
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

pub mod demo;

#[cfg(test)]
mod draft_tests {
    use super::*;

    fn answers() -> Vec<String> {
        [
            "Format the total and retain history",
            "ui/summary.ts",
            "ui/order.ts",
            "Owns the order display",
            "",
            "total",
            "3.5",
            "$3.50",
            "no",
            "history",
            "[42]",
            "[42]",
            "yes",
            "[]",
            "",
            "yes",
        ]
        .map(str::to_owned)
        .to_vec()
    }

    fn collect(answers: &[String]) -> Result<(Vec<u8>, Plan), String> {
        guide(format!("{}\n", answers.join("\n")).as_bytes(), io::sink())
    }

    #[test]
    fn draft_carries_the_owners_scope_checks_and_explicit_review_requirement() {
        let mut answers = answers();
        answers.splice(4..4, ["ui/labels.json".into(), "Owns labels".into()]);
        let (bytes, _) = collect(&answers).unwrap();
        let value: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(
            value,
            json!({
                "version": 1, "intent": "Format the total and retain history",
                "precedent": "ui/summary.ts",
                "files": [
                    {"path": "ui/order.ts", "why": "Owns the order display"},
                    {"path": "ui/labels.json", "why": "Owns labels"}
                ],
                "checks": [
                    {"id": "total", "before": "3.5", "expected": "$3.50"},
                    {"id": "history", "before": "[42]", "expected": "[42]", "counterexample": "[]"}
                ],
                "requireReview": true
            })
        );
        *answers.last_mut().unwrap() = "no".into();
        assert!(!collect(&answers).unwrap().1.require_review);
    }

    #[test]
    fn draft_preserves_empty_unicode_and_space_sensitive_observations_with_crlf() {
        let mut answers = answers();
        answers[6] = "".into();
        answers[7] = " ".into();
        answers[10] = "  café\t ".into();
        answers[11] = answers[10].clone();
        answers[13] = "".into();
        let input = format!("{}\r\n", answers.join("\r\n"));
        let (bytes, spec) = guide(input.as_bytes(), io::sink()).unwrap();
        assert_eq!(spec.checks[0].0.before, "");
        assert_eq!(spec.checks[0].0.expected, " ");
        assert_eq!(spec.checks[1].0.before, "  café\t ");
        assert_eq!(spec.checks[1].0.expected, "  café\t ");
        assert_eq!(spec.checks[1].0.counterexample.as_deref(), Some(""));
        assert!(bytes.ends_with(b"\n"));
    }

    #[test]
    fn draft_does_not_turn_missing_answers_into_empty_observations_or_consent() {
        let answers = answers();
        for end in 0..answers.len() {
            let input = answers[..end]
                .iter()
                .map(|answer| format!("{answer}\n"))
                .collect::<String>();
            assert!(guide(input.as_bytes(), io::sink()).is_err(), "{end}");
        }
        for (index, replacement) in [(8, ""), (15, ""), (15, "maybe")] {
            let mut incomplete = answers.clone();
            incomplete[index] = replacement.into();
            assert!(collect(&incomplete).is_err());
        }
    }

    #[test]
    fn draft_reuses_the_existing_plan_contract() {
        for (index, replacement, reason) in [
            (0, " ", "explicit intent"),
            (1, "../summary.ts", "repository-relative precedent"),
            (3, " ", "justified"),
            (7, "3.5", "preservation check"),
            (11, "[43]", "preservation check"),
            (9, "total", "unique nonblank check IDs"),
            (13, "[42]", "counterexample must differ"),
        ] {
            let mut answers = answers();
            answers[index] = replacement.into();
            let err = collect(&answers).err().unwrap();
            assert!(err.contains(reason), "{err}");
        }
        let mut duplicate = answers();
        duplicate.splice(4..4, ["ui/order.ts".into(), "Same owner".into()]);
        assert!(collect(&duplicate).err().unwrap().contains("unique"));
    }

    #[test]
    fn draft_rejects_terminal_lines_that_may_have_been_truncated() {
        let mut rows = answers();
        rows[6] = "x".repeat(4094);
        assert_eq!(collect(&rows).unwrap().1.checks[0].0.before, rows[6]);
        for value in [
            "x".repeat(4095),
            "x".repeat(5000),
            format!("{} ", "é".repeat(2047)),
        ] {
            rows[6] = value;
            assert!(
                collect(&rows).is_err(),
                "accepted a potentially truncated terminal answer"
            );
        }
        let mut saved: Value = serde_json::from_slice(&collect(&answers()).unwrap().0).unwrap();
        saved["checks"][0]["before"] = json!("x".repeat(5000));
        let plan = read_plan(&serde_json::to_vec(&saved).unwrap()).unwrap();
        assert_eq!(plan.checks[0].0.before.len(), 5000);
    }

    #[test]
    fn draft_bounds_answers_and_serialized_json_without_truncating_either() {
        let mut rows = answers();
        let limit = review::MAX_INPUT_BYTES as usize;
        rows.splice(
            4..4,
            (0..300).flat_map(|i| [format!("ui/extra-{i}.ts"), "x".repeat(3000)]),
        );
        let mut padding = limit - collect(&rows).unwrap().0.len();
        for value in rows.iter_mut().filter(|value| value.starts_with('x')) {
            let take = padding.min(4094 - value.len());
            value.push_str(&"x".repeat(take));
            padding -= take;
        }
        assert_eq!(padding, 0);
        assert_eq!(collect(&rows).unwrap().0.len(), limit);
        rows.iter_mut()
            .find(|value| value.starts_with('x') && value.len() < 4094)
            .unwrap()
            .push('x');
        assert!(
            collect(&rows)
                .err()
                .unwrap()
                .contains("PDD plan exceeds 1 MiB")
        );
        let mut input = answers();
        input.splice(
            14..14,
            (0..300).flat_map(|i| {
                [
                    format!("stable-{i}"),
                    "same".into(),
                    "same".into(),
                    "no".into(),
                ]
            }),
        );
        let original = collect(&input).unwrap().0;
        let mut padding = limit - input.join("\n").len() - 1;
        for answer in input.iter_mut().filter(|value| value.as_str() == "no") {
            let take = padding.min(4094 - answer.len());
            answer.push_str(&" ".repeat(take));
            padding -= take;
        }
        assert_eq!(padding, 0);
        assert_eq!(collect(&input).unwrap().0, original);
        input
            .iter_mut()
            .find(|value| value.as_str() == "no")
            .unwrap()
            .push(' ');
        assert!(
            collect(&input)
                .err()
                .unwrap()
                .contains("Plan answers exceed 1 MiB")
        );
        for size in [limit + 1, 4 * limit] {
            rows[0] = "x".repeat(size);
            assert!(
                collect(&rows)
                    .err()
                    .unwrap()
                    .contains("Plan answers exceed 1 MiB")
            );
        }
    }
}
