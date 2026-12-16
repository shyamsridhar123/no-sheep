use serde_json::Value;
use std::collections::BTreeMap;

pub fn discover(files: &[String], to: &str) -> Result<Value, String> {
    discover_with(files, to, super::git)
}

// Git paths use '/' even on Windows. A backslash can be part of a name.
fn candidates(file: &str) -> impl Iterator<Item = String> {
    std::iter::once("")
        .chain(file.match_indices('/').map(|(i, _)| &file[..=i]))
        .flat_map(|dir| ["AGENTS.md", "CLAUDE.md"].map(|name| format!("{dir}{name}")))
}

fn discover_with(
    files: &[String],
    to: &str,
    mut git: impl FnMut(&[&str]) -> Result<String, String>,
) -> Result<Value, String> {
    let command = match to {
        "index" => ["ls-files", "--stage", "--full-name", "-z", "--"],
        sha if matches!(sha.len(), 40 | 64) && sha.bytes().all(|b| b.is_ascii_hexdigit()) => {
            ["ls-tree", "--full-tree", "-z", sha, "--"]
        }
        _ => return Err("expected index or a pinned commit SHA".into()),
    };

    // Bound expansion before deduplication: deep, shared paths repeat in the report.
    let mut bytes = 0;
    let mut tracked = BTreeMap::new();
    for file in files {
        if file.contains('\0') || file.split('/').any(|part| matches!(part, "" | "." | "..")) {
            return Err("invalid Git path for context discovery".into());
        }
        bytes += file.len();
        for path in candidates(file) {
            bytes += path.len();
            if bytes > 1024 * 1024 {
                return Err("instruction candidates exceed 1 MiB; narrow the change".into());
            }
            tracked.insert(path, false);
        }
    }

    // Leave room for quoting on Windows. Never call Git without a pathspec.
    let specs: Vec<_> = tracked
        .keys()
        .map(|p| format!(":(top,literal){p}"))
        .collect();
    let mut pending = specs.iter().peekable();
    while pending.peek().is_some() {
        let mut args = command.to_vec();
        let mut left = 12 * 1024;
        while let Some(spec) = pending.next_if(|s| s.len() < left) {
            left -= spec.len() + 1;
            args.push(spec);
        }
        if args.len() == command.len() {
            return Err("instruction path too long for Git".into());
        }
        for record in git(&args)?.split_terminator('\0') {
            let (meta, path) = record
                .split_once('\t')
                .ok_or("invalid Git instruction entry")?;
            // A directory named AGENTS.md can also match its descendants.
            let Some(regular) = tracked.get_mut(path) else {
                continue;
            };
            if to == "index" && !meta.ends_with(" 0") {
                return Err("unmerged index entry during context discovery".into());
            }
            *regular = meta.starts_with("100644 ") || meta.starts_with("100755 ");
        }
    }

    let mut context = serde_json::Map::new();
    for file in files {
        let found: Vec<_> = candidates(file).filter(|p| tracked[p]).collect();
        context.insert(file.clone(), Value::from(found));
    }
    Ok(Value::Object(context))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const SHA: &str = "0123456789abcdef0123456789abcdef01234567";

    #[test]
    fn index_matches_literal_ancestors_only_in_scope_order() {
        let files = [":[x] *\t\n/子/deleted", ":[x] *\t\n/b", "a/b"].map(String::from);
        let result = discover_with(&files, "index", |args| {
            assert_eq!(
                &args[..5],
                ["ls-files", "--stage", "--full-name", "-z", "--"]
            );
            assert!(args.contains(&":(top,literal):[x] *\t\n/子/AGENTS.md"));
            assert_eq!(args[5..].len(), 8); // Four distinct scopes, including root.
            Ok("100644 abc 2\ta/AGENTS.md/unrelated\0\
                100644 abc 0\t:[x] *\t\n/子/CLAUDE.md\0\
                120000 abc 0\t:[x] *\t\n/AGENTS.md\0\
                100755 abc 0\t:[x] *\t\n/CLAUDE.md\0\
                100644 abc 0\tCLAUDE.md\0\
                100644 abc 0\tAGENTS.md\0"
                .into())
        })
        .unwrap();
        assert_eq!(
            result,
            json!({
                ":[x] *\t\n/子/deleted": ["AGENTS.md", "CLAUDE.md", ":[x] *\t\n/CLAUDE.md", ":[x] *\t\n/子/CLAUDE.md"],
                ":[x] *\t\n/b": ["AGENTS.md", "CLAUDE.md", ":[x] *\t\n/CLAUDE.md"],
                "a/b": ["AGENTS.md", "CLAUDE.md"]
            })
        );
    }

    #[test]
    fn commit_uses_the_pinned_tree_and_keeps_empty_matches() {
        let result = discover_with(&["src/a".into(), "src2/b".into()], SHA, |args| {
            assert_eq!(&args[..5], ["ls-tree", "--full-tree", "-z", SHA, "--"]);
            Ok("120000 blob abc\tAGENTS.md\0\
                100644 blob abc\tsrc/AGENTS.md\0"
                .into())
        })
        .unwrap();
        assert_eq!(result, json!({"src/a": ["src/AGENTS.md"], "src2/b": []}));
        assert_eq!(discover_with(&[], SHA, |_| panic!()).unwrap(), json!({}));
    }

    #[test]
    fn incomplete_evidence_is_not_an_empty_match() {
        let files = ["a".into()];
        assert!(
            discover_with(&files, "index", |_| Ok("100644 abc 2\tAGENTS.md\0".into())).is_err()
        );
        assert!(discover_with(&files, SHA, |_| Err("missing tree".into())).is_err());
        assert!(discover_with(&files, "HEAD", |_| panic!()).is_err());
        assert!(discover_with(&["../a".into()], "index", |_| panic!()).is_err());
    }

    #[test]
    fn batches_literal_queries_without_losing_the_last_match() {
        let dir = "d".repeat(12 * 1024 - ":(top,literal)/AGENTS.md ".len());
        let file = format!("{dir}/a");
        let target = format!("{dir}/CLAUDE.md");
        let mut calls = 0;
        let found = discover_with(std::slice::from_ref(&file), "index", |args| {
            calls += 1;
            if args.contains(&format!(":(top,literal){target}").as_str()) {
                return Ok(format!("100644 abc 0\t{target}\0"));
            }
            Ok(String::new())
        })
        .unwrap();
        assert_eq!(calls, 3);
        assert_eq!(found, json!({(file): [target]}));
        assert!(discover_with(&[format!("{dir}d/a")], "index", |_| Ok(String::new())).is_err());
    }

    #[test]
    fn bounds_ancestor_expansion_before_running_git() {
        let limit = 1024 * 1024 - "AGENTS.mdCLAUDE.md".len();
        for to in ["index", SHA] {
            let file = "x".repeat(limit);
            let found =
                discover_with(std::slice::from_ref(&file), to, |_| Ok(String::new())).unwrap();
            assert_eq!(found[&file], json!([]));
            for path in ["x".repeat(limit + 1), "d/".repeat(50_000) + "a"] {
                assert!(discover_with(&[path], to, |_| panic!()).is_err());
            }
        }
    }
}
