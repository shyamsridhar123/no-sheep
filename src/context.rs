use serde_json::{Map, Value};

pub struct Context {
    pub instructions: Value,
    pub blobs: Value,
}

fn is_oid(id: &str) -> bool {
    matches!(id.len(), 40 | 64) && id.bytes().all(|b| b.is_ascii_hexdigit())
}

pub fn discover(files: &[String], to: &str) -> Result<Context, String> {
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
) -> Result<Context, String> {
    let command = match to {
        "index" => ["ls-files", "--stage", "--full-name", "-z", "--"],
        sha if is_oid(sha) => ["ls-tree", "--full-tree", "-z", sha, "--"],
        _ => return Err("expected index or a pinned commit SHA".into()),
    };

    // Bound expansion before deduplication: deep, shared paths repeat in the report.
    let mut bytes = 0;
    let mut blobs = Map::new();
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
            blobs.insert(path, Value::Null);
        }
    }

    // Leave room for quoting on Windows. Never call Git without a pathspec.
    let specs: Vec<_> = blobs.keys().map(|p| format!(":(top,literal){p}")).collect();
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
            let Some(blob) = blobs.get_mut(path) else {
                continue;
            };
            if to == "index" && !meta.ends_with(" 0") {
                return Err("unmerged index entry during context discovery".into());
            }
            if let Some(("100644" | "100755", data)) = meta.split_once(' ') {
                let oid = if to == "index" {
                    data.strip_suffix(" 0")
                } else {
                    data.strip_prefix("blob ")
                };
                *blob = Value::from(
                    oid.filter(|id| is_oid(id))
                        .ok_or("invalid Git instruction blob ID")?,
                );
            }
        }
    }

    blobs.retain(|_, id| !id.is_null());
    let mut instructions = Map::new();
    for file in files {
        let found = candidates(file)
            .filter(|p| blobs.contains_key(p))
            .map(Value::String)
            .collect();
        instructions.insert(file.clone(), Value::Array(found));
    }
    Ok(Context {
        instructions: Value::Object(instructions),
        blobs: Value::Object(blobs),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const SHA: &str = "0123456789abcdef0123456789abcdef01234567";
    const ROOT: &str = "599b471ed942bf433b3cad7b5d0f2cd0ea65085f";
    const MODULE: &str = "ddf99e633eaa64b1c0c1eb25245c4a3eb94206f4";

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
            Ok(format!(
                "100644 {MODULE} 2\ta/AGENTS.md/unrelated\0\
                100644 {MODULE} 0\t:[x] *\t\n/子/CLAUDE.md\0\
                120000 {ROOT} 0\t:[x] *\t\n/AGENTS.md\0\
                100755 {MODULE} 0\t:[x] *\t\n/CLAUDE.md\0\
                100644 {ROOT} 0\tCLAUDE.md\0\
                100644 {ROOT} 0\tAGENTS.md\0"
            ))
        })
        .unwrap();
        assert_eq!(
            result.blobs,
            json!({
                "AGENTS.md": ROOT, "CLAUDE.md": ROOT,
                ":[x] *\t\n/CLAUDE.md": MODULE, ":[x] *\t\n/子/CLAUDE.md": MODULE
            })
        );
        assert_eq!(
            result.instructions,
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
            Ok(format!(
                "120000 blob {ROOT}\tAGENTS.md\0\
                100644 blob {MODULE}\tsrc/AGENTS.md\0"
            ))
        })
        .unwrap();
        assert_eq!(
            result.instructions,
            json!({"src/a": ["src/AGENTS.md"], "src2/b": []})
        );
        assert_eq!(result.blobs, json!({"src/AGENTS.md": MODULE}));
        let empty = discover_with(&[], SHA, |_| panic!()).unwrap();
        assert_eq!(empty.instructions, json!({}));
        assert_eq!(empty.blobs, json!({}));
    }

    #[test]
    fn same_instruction_path_can_have_different_blobs() {
        let files = ["a".into()];
        let tree = discover_with(&files, SHA, |_| {
            Ok(format!("100644 blob {ROOT}\tAGENTS.md\0"))
        })
        .unwrap();
        let index = discover_with(&files, "index", |_| {
            Ok(format!("100644 {MODULE} 0\tAGENTS.md\0"))
        })
        .unwrap();
        assert_eq!(tree.instructions, index.instructions);
        assert_eq!(tree.blobs, json!({"AGENTS.md": ROOT}));
        assert_eq!(index.blobs, json!({"AGENTS.md": MODULE}));
    }

    #[test]
    fn incomplete_evidence_is_not_an_empty_match() {
        let files = ["a".into()];
        for (to, meta) in [
            ("index", format!("100644 {ROOT} 2")),
            ("index", "100644 abc 0".into()),
            (SHA, "100644 blob invalid".into()),
        ] {
            assert!(discover_with(&files, to, |_| Ok(format!("{meta}\tAGENTS.md\0"))).is_err());
        }
        assert!(discover_with(&files, SHA, |_| Err("missing tree".into())).is_err());
        assert!(discover_with(&files, "HEAD", |_| panic!()).is_err());
        assert!(discover_with(&["../a".into()], "index", |_| panic!()).is_err());
    }

    #[test]
    fn batches_literal_queries_without_losing_the_last_match() {
        let dir = "d".repeat(12 * 1024 - ":(top,literal)/AGENTS.md ".len());
        let file = format!("{dir}/a");
        let target = format!("{dir}/CLAUDE.md");
        let oid = "ab".repeat(32);
        let mut calls = 0;
        let found = discover_with(std::slice::from_ref(&file), "index", |args| {
            calls += 1;
            if args.contains(&format!(":(top,literal){target}").as_str()) {
                return Ok(format!("100644 {oid} 0\t{target}\0"));
            }
            Ok(String::new())
        })
        .unwrap();
        assert_eq!(calls, 3);
        assert_eq!(found.instructions, json!({(file): [target]}));
        assert_eq!(found.blobs, json!({(target): oid}));
        assert!(discover_with(&[format!("{dir}d/a")], "index", |_| Ok(String::new())).is_err());
    }

    #[test]
    fn bounds_ancestor_expansion_before_running_git() {
        let limit = 1024 * 1024 - "AGENTS.mdCLAUDE.md".len();
        for to in ["index", SHA] {
            let file = "x".repeat(limit);
            let found =
                discover_with(std::slice::from_ref(&file), to, |_| Ok(String::new())).unwrap();
            assert_eq!(found.instructions[&file], json!([]));
            assert_eq!(found.blobs, json!({}));
            for path in ["x".repeat(limit + 1), "d/".repeat(50_000) + "a"] {
                assert!(discover_with(&[path], to, |_| panic!()).is_err());
            }
        }
    }
}
