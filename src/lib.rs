//! Structural checks only. Whether a rule helps a caller is a review decision.
use serde_json::Value;
use std::collections::HashSet;

type Ids<'a> = HashSet<&'a str>;

fn text<'a>(entry: &'a Value, field: &str, at: &str) -> Result<&'a str, String> {
    entry[field]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| format!("{at}.{field}: expected nonblank string"))
}

fn array<'a>(value: &'a Value, at: &str) -> Result<&'a [Value], String> {
    value
        .as_array()
        .map(Vec::as_slice)
        .ok_or_else(|| format!("{at}: expected array"))
}

fn ids<'a>(rows: &'a [Value], name: &str, fields: &[&str]) -> Result<Ids<'a>, String> {
    if rows.is_empty() {
        return Err(format!("{name}: empty collection"));
    }
    let mut seen = Ids::new();
    for (i, row) in rows.iter().enumerate() {
        let at = format!("{name}[{i}]");
        let id = text(row, "id", &at)?;
        if !seen.insert(id) {
            return Err(format!("{at}.id: duplicate {id}"));
        }
        for field in fields {
            text(row, field, &at)?;
        }
    }
    Ok(seen)
}

fn links<'a>(row: &'a Value, field: &str, at: &str, targets: &Ids) -> Result<Ids<'a>, String> {
    let at = format!("{at}.{field}");
    let values = array(&row[field], &at)?;
    if values.is_empty() {
        return Err(format!("{at}: expected at least one ID"));
    }
    let mut seen = Ids::new();
    for (i, v) in values.iter().enumerate() {
        let id = v
            .as_str()
            .ok_or_else(|| format!("{at}[{i}]: expected ID"))?;
        if !targets.contains(id) {
            return Err(format!("{at}[{i}]: unknown {id}"));
        }
        if !seen.insert(id) {
            return Err(format!("{at}[{i}]: repeated {id}"));
        }
    }
    Ok(seen)
}

pub fn validate(catalog: &Value) -> Result<(), String> {
    let families = array(&catalog["families"], "families")?;
    let family_ids = ids(families, "families", &["label"])?;
    let checks = array(&catalog["checks"], "checks")?;
    let check_ids = ids(checks, "checks", &["label"])?;
    let sources = array(&catalog["sources"], "sources")?;
    let source_ids = ids(sources, "sources", &["label", "kind", "url"])?;
    let patterns = array(&catalog["patterns"], "patterns")?;
    let pattern_ids = ids(
        patterns,
        "patterns",
        &[
            "family",
            "firstCheck",
            "title",
            "symptom",
            "intervention",
            "evidence",
        ],
    )?;
    for pattern in patterns {
        let at = format!("patterns[{}]", pattern["id"]);
        if !family_ids.contains(text(pattern, "family", &at)?) {
            return Err(format!("{at}.family: unknown {}", pattern["family"]));
        }
        if !check_ids.contains(text(pattern, "firstCheck", &at)?) {
            return Err(format!(
                "{at}.firstCheck: unknown {}",
                pattern["firstCheck"]
            ));
        }
        links(pattern, "sourceIds", &at, &source_ids)?;
    }
    let framework = &catalog["framework"];
    let rules = array(&framework["rules"], "framework.rules")?;
    ids(
        rules,
        "framework.rules",
        &[
            "title",
            "family",
            "symptom",
            "cause",
            "severity",
            "confidence",
            "prevention",
            "remediation",
            "context",
            "before",
            "after",
            "reasoning",
            "exception",
            "automation",
        ],
    )?;
    let mut covered = Ids::new();
    for rule in rules {
        let at = format!("framework.rules[{}]", rule["id"]);
        let id = text(rule, "id", &at)?;
        if !id
            .strip_prefix("NS")
            .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
        {
            return Err(format!("{at}.id: expected NS followed by digits"));
        }
        if !families.iter().any(|f| f["label"] == rule["family"]) {
            return Err(format!("{at}.family: unknown {}", rule["family"]));
        }
        covered.extend(links(rule, "patternIds", &at, &pattern_ids)?);
    }
    // Shared rule references are valid, but exclusions must be disjoint and unique.
    let exclusions = array(
        &framework["patternExclusions"],
        "framework.patternExclusions",
    )?;
    for (i, entry) in exclusions.iter().enumerate() {
        let at = format!("framework.patternExclusions[{i}]");
        text(entry, "reason", &at)?;
        let excluded = links(entry, "patternIds", &at, &pattern_ids)?;
        if let Some(id) = excluded.intersection(&covered).min() {
            return Err(format!("{at}.patternIds: {id} already mapped or excluded"));
        }
        covered.extend(excluded);
    }
    if let Some(id) = pattern_ids.difference(&covered).min() {
        return Err(format!("patterns: {id} neither mapped nor excluded"));
    }
    Ok(())
}
