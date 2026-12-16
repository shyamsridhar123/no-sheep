use std::{collections::HashSet, ops::Range};

const INVALID: &str = "incomplete or inconsistent Git patch";

fn range(raw: &str) -> Result<Range<usize>, String> {
    let (start, count) = raw.split_once(',').unwrap_or((raw, "1"));
    let number = |s: &str| {
        s.parse::<usize>()
            .ok()
            .filter(|_| !s.starts_with('+'))
            .ok_or(INVALID)
    };
    let (start, count) = (number(start)?, number(count)?);
    if start == 0 && count != 0 {
        return Err(INVALID.into());
    }
    Ok(start..start.checked_add(count).ok_or(INVALID)?)
}

/// (Index in Git patch order, new side, one-based line) for each addition or deletion.
pub fn changed_lines(
    files: &[String],
    patch: &str,
) -> Result<HashSet<(usize, bool, usize)>, String> {
    let mut changed = HashSet::new();
    let mut lines = patch.lines().peekable();
    // With --no-renames the NUL-delimited paths are already in patch order.
    for file in 0..files.len() {
        let mut header = |prefix: &str| lines.next_if(|s| s.starts_with(prefix));
        header("diff --git ").ok_or(INVALID)?;
        let mut complete = if header("old mode ").is_some() {
            header("new mode ").ok_or(INVALID)?;
            true
        } else {
            header("new file mode ").is_some() || header("deleted file mode ").is_some()
        };
        header("index ");
        if header("--- ").is_some() {
            header("+++ ").ok_or(INVALID)?;
            complete = false;
        }

        while let Some(hunk) = lines.next_if(|s| s.starts_with("@@ ")) {
            let (old, new) = hunk
                .strip_prefix("@@ -")
                .and_then(|s| s.split_once(" @@"))
                .filter(|(_, tail)| tail.is_empty() || tail.starts_with(' '))
                .and_then(|(ranges, _)| ranges.split_once(" +"))
                .ok_or(INVALID)?;
            let (mut old, mut new) = (range(old)?, range(new)?);
            while !old.is_empty() || !new.is_empty() {
                match lines.next().and_then(|s| s.as_bytes().first()) {
                    Some(b' ') => {
                        old.next().ok_or(INVALID)?;
                        new.next().ok_or(INVALID)?;
                    }
                    Some(b'-') => {
                        changed.insert((file, false, old.next().ok_or(INVALID)?));
                    }
                    Some(b'+') => {
                        changed.insert((file, true, new.next().ok_or(INVALID)?));
                    }
                    _ => return Err(INVALID.into()),
                }
                lines.next_if_eq(&"\\ No newline at end of file");
            }
            complete = true;
        }
        if !complete {
            return Err(INVALID.into());
        }
    }
    if lines.next().is_some() {
        return Err(INVALID.into());
    }
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_only_edits_in_patch_order_even_when_content_looks_like_headers() {
        let files = ["z".into(), "a b".into(), "c".into()];
        let patch = "diff --git a/z b/z
old mode 100644
new mode 100755
diff --git a/a b b/a b
index e466781..84f471b 100644
--- a/a b
+++ b/a b
@@ -1,2 +1,3 @@
 ctx
--- old
+++ new
+extra
@@ -10 +11 @@ ctx
-end
\\ No newline at end of file
+last
\\ No newline at end of file
diff --git a/c b/c
@@ -0,0 +1 @@
+";
        assert_eq!(
            changed_lines(&files, patch).unwrap(),
            HashSet::from([
                (1, false, 2),
                (1, true, 2),
                (1, true, 3),
                (1, false, 10),
                (1, true, 11),
                (2, true, 1),
            ])
        );
    }

    #[test]
    fn deletion_with_an_empty_new_range_keeps_the_last_old_coordinate() {
        let patch = format!("diff --git a/f b/f\n@@ -{} +0,0 @@\n-old\n", usize::MAX - 1);
        assert_eq!(
            changed_lines(&["f".into()], &patch).unwrap(),
            HashSet::from([(0, false, usize::MAX - 1)])
        );
    }

    #[test]
    fn requires_one_section_per_file_including_empty_files() {
        let files = ["f".into(), "g".into()];
        let patch = "diff --git a/f b/f\nnew file mode 100644\nindex 0000000..e69de29\n";
        assert!(changed_lines(&[], "").unwrap().is_empty());
        assert!(changed_lines(&files[..1], patch).unwrap().is_empty());
        assert!(changed_lines(&files, patch).is_err());
        assert!(changed_lines(&[], patch).is_err());
        assert!(changed_lines(&files[..1], "").is_err());
    }

    #[test]
    fn rejects_bad_ranges_and_counts_without_returning_partial_locations() {
        for bad in [
            "@@ -1,2 +1 @@\n-old\n+new",
            "@@ -1 +1 @@\n-old\n+new\n+extra",
            "@@ -1 +1 @@\n-old\n@@ -3 +2 @@\n context",
            "@@ -0 +1 @@\n-old\n+new",
            "@@ -1 +1,x @@\n-old\n+new",
            "@@ -1 +1 @@\n-old\n-extra",
            "@@ -1 +1 @@\n?bad",
            "@@ -1 +1 @@@\n-old\n+new",
            "@@ -1 +1\n-old\n+new",
            &format!("@@ -{} +0,0 @@\n-old", usize::MAX),
            &format!("@@ -0,0 +{},2 @@\n+a\n+b", usize::MAX - 1),
            &format!("@@ -0,0 +1,{}0 @@\n+new", usize::MAX),
        ] {
            let patch = format!("diff --git a/f b/f\n{bad}\n");
            assert!(changed_lines(&["f".into()], &patch).is_err(), "{bad}");
        }
    }
}
