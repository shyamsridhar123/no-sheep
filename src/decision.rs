//! Validate an explicit reviewer handoff, never execute the submitted checks.
use crate::{change::Change, locations::changed_lines};
use serde::{
    Deserialize, Deserializer, Serialize,
    de::{MapAccess, Visitor, value::MapAccessDeserializer},
};
use serde_json::{Value, json};
use std::{collections::HashMap, fs::File, io::Read, path::Path};

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Finding {
    path: String,
    side: String,
    line: usize,
    rule: String,
    requirement: String,
    precedent: String,
    cost: String,
    alternative: String,
    preserve: String,
    check: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    observed: Option<String>,
}

impl Finding {
    fn evidence(&self) -> [&str; 6] {
        [
            &self.rule,
            &self.requirement,
            &self.precedent,
            &self.cost,
            &self.preserve,
            &self.check,
        ]
    }
}

// Serde also accepts structs as positional sequences. Require a map, then
// delegate field types, duplicate keys and unknown fields to the derive.
struct FindingObject(Finding);

impl<'de> Deserialize<'de> for FindingObject {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct Object;
        impl<'de> Visitor<'de> for Object {
            type Value = FindingObject;

            fn expecting(&self, fmt: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                fmt.write_str("a finding object")
            }

            fn visit_map<M: MapAccess<'de>>(self, map: M) -> Result<Self::Value, M::Error> {
                Finding::deserialize(MapAccessDeserializer::new(map)).map(FindingObject)
            }
        }
        deserializer.deserialize_map(Object)
    }
}

// Each outcome admits exactly its own payload. Do not parse to Value first:
// duplicate fields could otherwise silently replace a different decision.
#[derive(Deserialize)]
#[serde(
    tag = "outcome",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum Decision {
    Ask {
        version: u8,
        evidence_id: String,
        question: String,
    },
    Keep {
        version: u8,
        evidence_id: String,
        behavior: String,
    },
    NoFindings {
        version: u8,
        evidence_id: String,
        reviewed_scope: String,
    },
    Findings {
        version: u8,
        evidence_id: String,
        findings: Vec<FindingObject>,
    },
}

fn present(s: &str) -> bool {
    !s.trim().is_empty()
}

fn validate_findings(
    change: &Change,
    findings: Vec<FindingObject>,
) -> Result<Vec<Finding>, String> {
    if findings.is_empty() {
        return Err("findings must not be empty".into());
    }
    let catalog = crate::catalog()?;
    let rules = catalog["framework"]["rules"].as_array().unwrap();
    let files: HashMap<_, _> = change
        .files
        .iter()
        .enumerate()
        .map(|(i, path)| (path, i))
        .collect();
    let edits = changed_lines(&change.files, &change.patch)?;
    let mut seen = HashMap::new();
    let mut unique: Vec<Finding> = Vec::new();
    for FindingObject(f) in findings {
        let new = match f.side.as_str() {
            "new" => true,
            "old" => false,
            _ => return Err("side must be old or new".into()),
        };
        if !files
            .get(&f.path)
            .is_some_and(|i| edits.contains(&(*i, new, f.line)))
        {
            return Err("finding must cite a changed line on the selected side".into());
        }
        if !rules.iter().any(|r| r["id"] == f.rule) {
            return Err("unknown finding rule".into());
        }
        let alternative = f.alternative.trim();
        if alternative.is_empty()
            || f.evidence().iter().any(|s| !present(s))
            || f.observed.as_deref().is_some_and(|s| !present(s))
        {
            return Err("finding evidence must not be blank".into());
        }
        let key = (f.path.clone(), new, f.line, alternative.to_owned());
        let index = *seen.entry(key).or_insert(unique.len());
        if let Some(first) = unique.get_mut(index) {
            if first.evidence() != f.evidence()
                || matches!((&first.observed, &f.observed), (Some(a), Some(b)) if a != b)
            {
                return Err("conflicting evidence for duplicate edit".into());
            }
            if first.observed.is_none() {
                first.observed = f.observed;
            }
        } else {
            unique.push(f);
        }
    }
    Ok(unique)
}

pub fn validate(path: &Path, packet: &Value, change: &Change) -> Result<Value, String> {
    const LIMIT: u64 = 1024 * 1024;
    if change.files.is_empty() {
        return Err("no changes to review".into());
    }
    let file = File::open(path).map_err(|e| format!("{}: {e}", path.display()))?;
    if !file.metadata().map_err(|e| e.to_string())?.is_file() {
        return Err("expected a regular result file".into());
    }
    let mut bytes = Vec::new();
    file.take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > LIMIT {
        return Err("review result exceeds 1 MiB".into());
    }
    let decision: Decision =
        serde_json::from_slice(&bytes).map_err(|e| format!("invalid review result: {e}"))?;
    let (version, id) = match &decision {
        Decision::Ask {
            version,
            evidence_id,
            ..
        }
        | Decision::Keep {
            version,
            evidence_id,
            ..
        }
        | Decision::NoFindings {
            version,
            evidence_id,
            ..
        }
        | Decision::Findings {
            version,
            evidence_id,
            ..
        } => (*version, evidence_id),
    };
    if version != 1 || packet["evidenceId"] != *id {
        return Err("unsupported version or stale review evidence; regenerate the packet".into());
    }
    if packet["intent"].is_null() && !matches!(decision, Decision::Ask { .. }) {
        return Err("supply --intent before returning a verdict".into());
    }
    let mut report = match decision {
        Decision::Ask { question, .. } if present(&question) => {
            json!({"status":"ask","question":question})
        }
        Decision::Keep { behavior, .. } if present(&behavior) => {
            json!({"status":"keep","behavior":behavior})
        }
        Decision::NoFindings { reviewed_scope, .. } if present(&reviewed_scope) => {
            json!({"status":"no_findings","reviewedScope":reviewed_scope})
        }
        Decision::Findings { findings, .. } => {
            json!({"status":"findings","findings":validate_findings(change, findings)?})
        }
        _ => return Err("review evidence must not be blank".into()),
    };
    for field in [
        "version",
        "evidenceId",
        "scope",
        "from",
        "to",
        "intent",
        "catalogId",
        "indexFingerprint",
    ] {
        report[field] = packet[field].clone();
    }
    Ok(report)
}
