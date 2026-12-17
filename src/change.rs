use super::git;
use std::{env, fs, path::Path};

pub struct Change {
    pub base_tip: Option<String>,
    pub from: String,
    pub to: String,
    pub files: Vec<String>,
    pub patch: String,
    pub blobs: Vec<Blobs>,
}

#[derive(serde::Serialize)]
pub struct Blobs {
    pub before: Option<String>,
    pub after: Option<String>,
}

// Gate consumers replay the exact blobs, not a second read of a mutable index.
// Absence is different from an empty file; modes are outside the text proof.
fn file_blobs(header: &str) -> Result<Blobs, String> {
    let mut fields = header[1..].split(' ');
    let (old, new) = (fields.next(), fields.next());
    let side = |mode, id: Option<&str>| -> Result<Option<String>, String> {
        let id = oid(id.unwrap_or_default())?;
        match (mode, id.bytes().all(|b| b == b'0')) {
            (Some("000000"), true) => Ok(None),
            (Some("100644" | "100755"), false) => Ok(Some(id.to_owned())),
            _ => Err("PDD gate requires regular file changes".into()),
        }
    };
    let before = side(old, fields.next())?;
    let after = side(new, fields.next())?;
    if before.is_some() && after.is_some() && old != new {
        return Err("PDD gate cannot validate mode changes".into());
    }
    Ok(Blobs { before, after })
}

// Reject revision sets, exclusions and multiple merge bases, not just Git failures.
fn oid(output: &str) -> Result<&str, String> {
    let id = output.strip_suffix('\n').unwrap_or(output);
    if matches!(id.len(), 40 | 64) && id.bytes().all(|b| b.is_ascii_hexdigit()) {
        Ok(id)
    } else {
        Err("expected a single Git object ID".into())
    }
}

// Even --cached reads .gitattributes from the current directory first. Run
// outside the checkout so Git falls back to the index, without writing a tree.
fn staged_diff(args: &[&str]) -> Result<String, String> {
    if env::var_os("GIT_INDEX_FILE").is_some_and(|p| Path::new(&p).is_relative()) {
        return Err("use an absolute GIT_INDEX_FILE for staged review".into());
    }
    let paths = git(&[
        "rev-parse",
        "--path-format=absolute",
        "--absolute-git-dir",
        "--show-toplevel",
        "--git-common-dir",
        "--git-path",
        "objects",
    ])?;
    let paths: Vec<_> = paths.lines().collect();
    let [dir, _, _, _] = paths.as_slice() else {
        return Err("expected unambiguous Git paths".into());
    };
    let temp = env::temp_dir();
    let resolved = temp.canonicalize().map_err(|e| e.to_string())?;
    for path in &paths {
        if resolved.starts_with(fs::canonicalize(path).map_err(|e| e.to_string())?) {
            return Err("staged review needs a temporary directory outside the repository".into());
        }
    }
    let empty = temp.join(format!("no-sheep-{}", std::process::id()));
    let cwd = empty.to_str().ok_or("expected a UTF-8 temporary path")?;
    let git_dir = format!("--git-dir={dir}");
    let mut isolated = vec!["-C", cwd, &git_dir, "--work-tree=.", "-c", "attr.tree="];
    isolated.extend_from_slice(args);
    fs::create_dir(&empty).map_err(|e| format!("cannot isolate Git attributes: {e}"))?;
    let result = git(&isolated);
    fs::remove_dir(&empty).map_err(|e| format!("cannot remove temporary directory: {e}"))?;
    result
}

// Recheck mutable endpoints without recomputing the merge base, diff or context.
#[derive(PartialEq)]
pub struct Tips {
    pub head: String,
    pub base: Option<String>,
}

pub fn tips(base: Option<&str>) -> Result<Tips, String> {
    // --revs-only omits an unborn HEAD without swallowing command failures.
    let info = git(&["rev-parse", "--is-inside-work-tree", "--revs-only", "HEAD"])?;
    let head = info
        .strip_prefix("true\n")
        .ok_or("expected a Git worktree")?;
    let (head, base) = match base {
        None if head.is_empty() => ("empty", None),
        None => (oid(head)?, None),
        Some(base) => {
            if git(&["rev-parse", "--is-shallow-repository"])?.trim() != "false" {
                return Err("Base or PR review requires complete Git history".into());
            }
            let head = oid(head).map_err(|_| "expected a committed HEAD")?;
            // Plain rev-parse can silently prefer a tag over a same-named branch.
            let name;
            let base = if base.len() == head.len() && base.bytes().all(|b| b.is_ascii_hexdigit()) {
                base
            } else {
                name = git(&[
                    "-c",
                    "core.warnAmbiguousRefs=true",
                    "rev-parse",
                    "--symbolic-full-name",
                    "--verify",
                    "--end-of-options",
                    base,
                ])
                .map_err(|_| "invalid local base; use a qualified ref or full commit ID")?;
                let qualified = name.strip_suffix('\n').unwrap_or(&name);
                if !qualified.starts_with("refs/") && qualified != "HEAD" {
                    return Err(
                        "ambiguous or unsupported base; use a qualified ref or full commit ID"
                            .into(),
                    );
                }
                qualified
            };
            let rev = git(&[
                "rev-parse",
                "--verify",
                "--end-of-options",
                &format!("{base}^{{commit}}"),
            ])
            .map_err(|e| format!("invalid local base: {e}"))?;
            (head, Some(oid(&rev)?.to_owned()))
        }
    };
    Ok(Tips {
        head: head.to_owned(),
        base,
    })
}

pub fn select(tips: &Tips, with_blobs: bool) -> Result<Change, String> {
    let (from, to) = if let Some(base) = &tips.base {
        let bases = git(&["merge-base", "--all", base, &tips.head])
            .map_err(|e| format!("cannot find a common ancestor: {e}"))?;
        let fork = oid(&bases).map_err(|_| "expected a unique merge base")?;
        (fork.to_owned(), tips.head.clone())
    } else {
        (tips.head.clone(), "index".to_owned())
    };

    // Read metadata and hunks together, particularly for a mutable index.
    let mut args = vec![
        "diff",
        "--raw",
        "--numstat",
        "-z",
        "--unified=3",
        "--no-renames",
        "--no-relative",
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        "--ignore-submodules=none",
        "--src-prefix=a/",
        "--dst-prefix=b/",
    ];
    // --no-abbrev expands only the raw metadata, not the unified patch.
    if with_blobs {
        args.push("--no-abbrev");
    }
    let output = if tips.base.is_some() {
        let source = format!("--attr-source={to}");
        args.insert(0, &source);
        args.extend([from.as_str(), to.as_str(), "--"]);
        git(&args)?
    } else {
        let empty;
        args.push("--cached");
        if from == "empty" {
            // Pin the empty tree in the repository's hash format. No -w; stdin is null.
            empty = git(&["hash-object", "-t", "tree", "--stdin"])?;
            args.push(oid(&empty)?);
        } else {
            args.push(&from);
        }
        args.push("--");
        staged_diff(&args)?
    };
    let mut blobs = Vec::new();
    let (files, patch) = parse(&output, with_blobs.then_some(&mut blobs))?;
    Ok(Change {
        base_tip: tips.base.clone(),
        from,
        to,
        files,
        patch,
        blobs,
    })
}

fn parse(
    output: &str,
    mut blobs: Option<&mut Vec<Blobs>>,
) -> Result<(Vec<String>, String), String> {
    if output.is_empty() {
        return Ok((vec![], String::new()));
    }
    let invalid = "incomplete or inconsistent Git diff";
    let (metadata, patch) = output.split_once("\0\0").ok_or(invalid)?;
    let mut records = metadata.split('\0').peekable();
    let mut files = Vec::new();
    // --raw -z: one header and one literal path per change with renames off.
    while let Some(header) = records.next_if(|r| r.starts_with(':')) {
        let path = records.next().ok_or(invalid)?;
        if header.ends_with(" U") {
            return Err(format!("unmerged index path: {path:?}"));
        }
        if header[1..].split(' ').take(2).any(|mode| mode == "160000") {
            return Err(format!("unsupported submodule change: {path:?}"));
        }
        if let Some(pairs) = &mut blobs {
            pairs.push(file_blobs(header)?);
        }
        files.push(path.to_owned());
    }
    // --numstat -z marks binary data independently of Git's display language.
    for path in &files {
        let stat = records.next().ok_or(invalid)?;
        if stat.starts_with("-\t-\t") {
            return Err(format!("unsupported binary change: {path:?}"));
        }
        if stat.splitn(3, '\t').nth(2) != Some(path) {
            return Err(invalid.into());
        }
    }
    if patch.contains('\0') {
        return Err("unsupported non-text patch".into());
    }
    if files.is_empty()
        || records.next().is_some()
        || !patch.ends_with('\n')
        || patch
            .lines()
            .filter(|l| l.starts_with("diff --git "))
            .count()
            != files.len()
    {
        return Err(invalid.into());
    }
    Ok((files, patch.to_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requires_one_full_object_id() {
        for len in [40, 64] {
            let sha = "a".repeat(len);
            assert_eq!(oid(&format!("{sha}\n")).unwrap(), sha);
            for bad in [
                String::new(),
                format!("^{sha}"),
                format!("{sha}\n{sha}\n"),
                "z".repeat(len),
                "a".repeat(len - 1),
            ] {
                assert!(oid(&bad).is_err());
            }
        }
    }

    #[test]
    fn paths_come_from_nul_records_not_quoted_patch_lines() {
        let name = "z/é\twith\nspace ";
        let patch = "diff --git \"a/z/...\" \"b/z/...\"\ndeleted file mode 100644\n@@ -1 +0,0 @@\n-last \r\ndiff --git a/a b/a\nnew file mode 100644\n";
        let data = format!(
            ":100644 000000 a160000 0000000 D\0{name}\0:000000 100644 000 def A\0a\x001\t0\t{name}\x000\t0\ta\0\0{patch}"
        );
        let (files, actual) = parse(&data, None).unwrap();
        assert_eq!(files, [name, "a"]);
        assert_eq!(actual, patch);
        assert_eq!(parse("", None).unwrap(), (vec![], String::new()));
    }

    #[test]
    fn rejects_unmerged_binary_and_non_text_changes() {
        for (header, stat, line) in [
            (":000000 000000 000 000 U", "0\t0", "* Unmerged path f"),
            (
                ":100644 100644 abc def M",
                "-\t-",
                "Binary files a/f and b/f differ",
            ),
            (":000000 100644 000 def A", "1\t0", "+forced text\0"),
            (":160000 000000 abc 000 D", "0\t1", "-Subproject commit abc"),
        ] {
            let data = format!("{header}\0f\0{stat}\tf\0\0diff --git a/f b/f\n{line}\n");
            assert!(parse(&data, None).is_err(), "{data:?}");
        }
    }

    #[test]
    fn incomplete_or_mismatched_evidence_is_not_clean() {
        let record = ":100644 100644 abc def M\0f\0";
        for tail in [
            "",
            "1\t1\tf\0\0",
            "1\t1\tf\0\0diff --git a/f b/f\n+cut",
            "1\t1\tother\0\0diff --git a/f b/f\n",
        ] {
            assert!(parse(&format!("{record}{tail}"), None).is_err());
        }
    }
}
