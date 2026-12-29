//! Check the coverage and identity of supplied verifier reports. The owner controls
//! the verifier, artifacts and independent replay. The CLI never executes any of them.
use super::{Named, Plan};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashMap;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Policy {
    pub level: u8,
    #[serde(default)]
    obligations: Vec<Named<Obligation>>,
}

pub(super) fn legacy() -> Named<Policy> {
    Named(Policy {
        level: 2,
        obligations: Vec::new(),
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Obligation {
    id: String,
    claim: String,
    contract_sha256: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Verification {
    version: u8,
    plan_id: String,
    evidence_id: String,
    results: Vec<Named<ResultRow>>,
}

#[derive(Deserialize)]
#[serde(
    tag = "status",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum ResultRow {
    Proved {
        id: String,
        artifact_sha256: String,
        replay_sha256: String,
    },
    Refuted {
        id: String,
        artifact_sha256: String,
    },
    Unproven {
        id: String,
    },
}

fn digest(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}

impl Policy {
    pub fn validate(&self, plan: &Plan) -> Result<(), String> {
        if !(1..=4).contains(&self.level)
            || (self.level == 4) == self.obligations.is_empty()
            || self.obligations.len() > 16
        {
            return Err(
                "expected policy level 1–4 with 1–16 formal obligations at level 4 only".into(),
            );
        }
        if self.level == 1
            && plan.files.iter().any(|Named(f)| {
                ![".md", ".txt", ".rst"]
                    .iter()
                    .any(|suffix| f.path.ends_with(suffix))
            })
        {
            return Err("level 1 is limited to .md, .txt and .rst files".into());
        }
        let mut ids = std::collections::HashSet::new();
        for Named(item) in &self.obligations {
            if item.id.trim().is_empty()
                || item.claim.trim().is_empty()
                || !digest(&item.contract_sha256)
                || !ids.insert(&item.id)
            {
                return Err(
                    "expected unique formal IDs, nonblank claims and contract SHA-256 values"
                        .into(),
                );
            }
        }
        Ok(())
    }

    pub fn assess(
        &self,
        bytes: Option<&[u8]>,
        pin: &str,
        evidence: &Value,
        reviewed: bool,
        blockers: &mut Vec<Value>,
    ) -> Result<Value, String> {
        let mut rows = HashMap::new();
        if let Some(bytes) = bytes {
            if self.level != 4 {
                return Err("verification requires a level 4 plan".into());
            }
            let Named(record): Named<Verification> = serde_json::from_slice(bytes)
                .map_err(|e| format!("invalid formal verification record: {e}"))?;
            if record.version != 1
                || record.plan_id != pin
                || evidence.as_str() != Some(&record.evidence_id)
            {
                return Err("unsupported version or stale formal verification".into());
            }
            for Named(row) in record.results {
                let (id, code) = match row {
                    ResultRow::Proved {
                        id,
                        artifact_sha256,
                        replay_sha256,
                    } if digest(&artifact_sha256)
                        && digest(&replay_sha256)
                        && artifact_sha256 != replay_sha256 =>
                    {
                        (id, 1)
                    }
                    ResultRow::Refuted {
                        id,
                        artifact_sha256,
                    } if digest(&artifact_sha256) => (id, 2),
                    ResultRow::Unproven { id } => (id, 0),
                    _ => return Err("invalid formal artifact or replay SHA-256".into()),
                };
                if rows.insert(id, code).is_some() {
                    return Err("duplicate formal result".into());
                }
            }
        }
        let results: Vec<_> = self
            .obligations
            .iter()
            .map(|Named(o)| rows.remove(&o.id).unwrap_or(0))
            .collect();
        if !rows.is_empty() {
            return Err("unknown formal obligation".into());
        }
        let allowed = super::admission::permits(
            self.level,
            !blockers.is_empty(),
            reviewed,
            self.obligations.len(),
            &results,
        );
        let reported = if results.is_empty() {
            "not_required"
        } else if results.contains(&2) {
            "refuted"
        } else if results.contains(&0) {
            "unproven"
        } else {
            "proved"
        };
        let mut obligations = Vec::new();
        for (Named(item), code) in self.obligations.iter().zip(results) {
            let status = match code {
                1 => "proved",
                2 => "refuted",
                _ => "unproven",
            };
            obligations.push(json!({"id":item.id,"claim":item.claim,"contractSha256":item.contract_sha256,"reported":status}));
            if code != 1 {
                blockers.push(json!({"code":format!("formal_{status}"),"obligation":item.id}));
            }
        }
        if allowed != blockers.is_empty() {
            return Err("inconsistent proof policy decision".into());
        }
        let record_id = bytes.map(crate::blob_id).transpose()?;
        Ok(
            json!({"level":self.level,"reported":reported,"obligations":obligations,"recordId":record_id}),
        )
    }
}
