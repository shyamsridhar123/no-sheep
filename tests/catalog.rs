use serde_json::{Value, json};
use std::{fs, path::Path, process::Command};

const CATALOG: &str = include_str!("../anti-slop-catalog.json");
fn catalog() -> Value {
    serde_json::from_str(CATALOG).unwrap()
}

#[test]
fn accepts_shared_patterns_exclusions_and_new_rules() {
    let mut c = catalog();
    let mut extra = c["framework"]["rules"][0].clone();
    extra["id"] = json!("NS100");
    c["framework"]["rules"].as_array_mut().unwrap().push(extra);
    no_sheep::validate(&c).unwrap();
}

#[test]
fn rejects_invalid_structure_and_links() {
    for (pointer, value, why) in [
        ("/framework/rules/1/id", json!("NS01"), "NS01"),
        ("/framework/rules/1/id", json!("NS"), "id"),
        ("/framework/rules/0/reasoning", json!(" \t"), "reasoning"),
        ("/framework/rules/1/family", json!("Other"), "Other"),
        ("/framework/rules/0/patternIds", json!([]), "patternIds"),
        (
            "/framework/rules/0/patternIds",
            json!(["I01", "I01"]),
            "I01",
        ),
        (
            "/framework/patternExclusions/0/reason",
            Value::Null,
            "reason",
        ),
        (
            "/framework/patternExclusions/0/patternIds/0",
            json!("I01"),
            "I01",
        ),
        (
            "/framework/patternExclusions/0/patternIds/0",
            json!("R02"),
            "R02",
        ),
        (
            "/framework/patternExclusions/0/patternIds",
            json!(["W02"]),
            "I04",
        ),
        (
            "/patterns/0/firstCheck",
            json!("missing-check"),
            "missing-check",
        ),
        ("/patterns/1/id", json!("I01"), "I01"),
        (
            "/patterns/0/sourceIds/0",
            json!("missing-ref"),
            "missing-ref",
        ),
        ("/patterns/0/sourceIds", json!(["eval", "eval"]), "eval"),
        ("/sources/1/id", json!("eval"), "eval"),
        ("/sources/0/url", Value::Null, "url"),
    ] {
        let mut c = catalog();
        *c.pointer_mut(pointer).unwrap() = value;
        let err = no_sheep::validate(&c).unwrap_err();
        assert!(err.contains(why), "{pointer}: {err}");
    }
    let mut c = catalog();
    c["framework"]["rules"][0]
        .as_object_mut()
        .unwrap()
        .remove("exception");
    assert!(no_sheep::validate(&c).unwrap_err().contains("exception"));
}

#[test]
fn command_reports_errors_without_writing() {
    let path = std::env::temp_dir().join(format!("no-sheep {}.json", std::process::id()));
    let run = |p: &Path| {
        Command::new(env!("CARGO_BIN_EXE_no-sheep"))
            .arg("check")
            .arg(p)
            .output()
            .unwrap()
    };
    assert!(!path.exists());
    let mut broken = catalog();
    broken["framework"]["rules"][0]["patternIds"][0] = json!("S99");
    for (input, error) in [
        (CATALOG.to_string(), ""),
        (broken.to_string(), "S99"),
        ("{".into(), "line 1"),
    ] {
        fs::write(&path, &input).unwrap();
        let result = run(&path);
        assert_eq!(
            result.status.code(),
            Some(if error.is_empty() { 0 } else { 1 })
        );
        let stderr = String::from_utf8(result.stderr).unwrap();
        if !error.is_empty() {
            assert!(
                stderr.contains(error) && stderr.contains(&path.display().to_string()),
                "{stderr}"
            );
        }
        assert_eq!(fs::read_to_string(&path).unwrap(), input);
        fs::remove_file(&path).unwrap();
    }
    let missing = run(&path);
    assert_eq!(missing.status.code(), Some(1));
    assert!(String::from_utf8_lossy(&missing.stderr).contains(&path.display().to_string()));
    assert!(!path.exists());
}
