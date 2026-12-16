//! Patch-local NS04 questions, not evidence of visibility or safe removal.
use serde_json::{Value, json};

pub fn questions(files: &[String], patch: &str) -> Vec<Value> {
    let Some(diff) = patch.strip_prefix("diff --git ") else {
        return Vec::new();
    };
    // Git supplies paths separately in patch order; don't tokenize quoted filenames.
    let sections = diff.split("\ndiff --git ");
    if sections.clone().count() != files.len() {
        return Vec::new();
    }
    files
        .iter()
        .zip(sections)
        .filter(|(path, _)| path.ends_with(".js") || path.ends_with(".ts"))
        .flat_map(|(path, section)| in_file(path, section).unwrap_or_default())
        .collect()
}

fn range(raw: &str) -> Option<(usize, usize)> {
    let (start, count) = raw.split_once(',').unwrap_or((raw, "1"));
    let start: usize = start.parse().ok()?;
    let count = count.parse().ok()?;
    start.checked_add(count)?;
    (start != 0 || count == 0).then_some((start, count))
}

fn new_side(hunk: &str) -> Option<(usize, Vec<&str>)> {
    let (header, body) = hunk.split_once('\n')?;
    let (old, new) = header
        .strip_prefix('-')?
        .split_once(" @@")?
        .0
        .split_once(" +")?;
    let (_, old_count) = range(old)?;
    let (start, count) = range(new)?;
    let mut old_len = 0;
    let mut lines = Vec::new();
    for line in body.lines() {
        match line.as_bytes().first()? {
            // A replaced or moved function isn't necessarily new.
            b'-' if line.contains("function") => return None,
            b'-' => old_len += 1,
            b' ' | b'+' => {
                // An export in another hunk can expose this helper. Don't try to
                // interpret module syntax, block comments or multiline strings.
                if line.contains("export")
                    || line.contains("/*")
                    || line.contains("*/")
                    || line.contains('`')
                    || line.ends_with('\\')
                {
                    return None;
                }
                old_len += usize::from(line.starts_with(' '));
                lines.push(line);
            }
            b'\\' if line == "\\ No newline at end of file" => (),
            _ => return None,
        }
    }
    (lines.len() == count && old_len == old_count).then_some((start, lines))
}

fn in_file(path: &str, section: &str) -> Option<Vec<Value>> {
    let mut result = Vec::new();
    for hunk in section.split("\n@@ ").skip(1) {
        let (start, lines) = new_side(hunk)?;
        for i in 0..lines.len() {
            let Some((name, target, arg, last)) = wrapper(&lines[i..], path.ends_with(".ts"))
            else {
                continue;
            };
            // Don't mistake a continued expression for a function declaration.
            if i > 0 {
                let previous = lines[i - 1][1..].trim();
                if !previous.is_empty() && !previous.ends_with([';', ')', '}', '{']) {
                    continue;
                }
            }
            // Only context lines can match; nearest first, earlier on a tie.
            let nearby = i.saturating_sub(3)..(i + last + 4).min(lines.len());
            let Some((j, call)) = nearby
                .filter_map(|j| direct(lines[j], target).map(|call| (j, call)))
                .min_by_key(|(j, _)| j.abs_diff(i + last / 2))
            else {
                continue;
            };
            result.push(json!({
                "rule": "NS04", "path": path, "line": start + i,
                "precedent": format!("{path}:{} {call}", start + j),
                "question": format!("Does {name} provide a supported facade, transaction boundary or vendor adapter that callers need?"),
                "cost": format!("Readers follow {name} to see the call to {target}."),
                "alternative": format!("If private and only forwarding, consider calling {target}({arg}) directly."),
                "preserve": "Keep supported imports, the receiver, argument, call count, result and error behavior.",
                "check": format!("Check exports and callers of {name}. For success and failure, verify one call on the same receiver and the same result or error.")
            }));
        }
    }
    Some(result)
}

fn identifier(s: &str) -> bool {
    !s.is_empty()
        && !s.as_bytes()[0].is_ascii_digit()
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'$'))
}

fn call(text: &str) -> Option<(&str, &str)> {
    let (target, arg) = text.strip_suffix(')')?.split_once('(')?;
    let (receiver, method) = target.split_once('.').unwrap_or((target, target));
    if matches!(receiver, "this" | "super" | "arguments" | "eval" | "import")
        || matches!(
            receiver,
            "typeof" | "void" | "delete" | "new" | "await" | "yield"
        )
    {
        return None;
    }
    (identifier(receiver) && identifier(method) && identifier(arg)).then_some((target, arg))
}

fn statement(s: &str) -> &str {
    s.trim().trim_end_matches(';').trim_end()
}

fn wrapper<'a>(lines: &[&'a str], ts: bool) -> Option<(&'a str, &'a str, &'a str, usize)> {
    let (name, rest) = lines[0].strip_prefix("+function ")?.split_once('(')?;
    let (param, rest) = rest.split_once(')')?;
    let param = match param.split_once(':') {
        Some((p, ty)) if ts && matches!(ty.trim(), "string" | "number" | "boolean") => p.trim(),
        Some(_) => return None,
        None => param,
    };
    let body = rest.trim().strip_prefix('{')?;
    let (body, last) = if body.is_empty() {
        if lines.get(2)?.strip_prefix('+')?.trim() != "}" {
            return None;
        }
        (lines[1].strip_prefix('+')?, 2)
    } else {
        (body.strip_suffix('}')?, 0)
    };
    let (target, arg) = call(statement(body).strip_prefix("return ")?)?;
    let receiver = target.split('.').next()?;
    (identifier(name) && param == arg && name != arg && receiver != name && receiver != arg)
        .then_some((name, target, arg, last))
}

fn direct<'a>(line: &'a str, target: &str) -> Option<&'a str> {
    let text = statement(line.strip_prefix(' ')?);
    let rhs = if let Some(binding) = text.strip_prefix("const ") {
        let (name, rhs) = binding.split_once('=')?;
        if !identifier(name.trim()) {
            return None;
        }
        rhs.trim_start()
    } else {
        text.strip_prefix("return ").unwrap_or(text)
    };
    let expr = rhs.strip_prefix("await ").unwrap_or(rhs);
    (call(expr)?.0 == target).then_some(expr)
}

#[cfg(test)]
mod tests {
    use super::*;

    const WRAPPER: &str = "function fetchOrder(id) { return orders.get(id); }";
    const DIRECT: &str = "const previous = await orders.get(otherId);";

    fn patch(path: &str, hunks: &str) -> String {
        format!("diff --git a/{path} b/{path}\n--- a/{path}\n+++ b/{path}\n{hunks}\n")
    }

    fn scan(hunks: &str) -> Vec<Value> {
        questions(&["app.js".into()], &patch("app.js", hunks))
    }

    #[test]
    fn cites_new_coordinates_and_asks_about_the_boundary() {
        let files = ["notes.md".into(), "order page.ts".into()];
        let diff = patch("notes.md", &format!("@@ -1 +1,2 @@\n {DIRECT}\n+{WRAPPER}"))
            + &patch(
                "order page.ts",
                &format!(
                    "@@ -9,3 +9 @@
-x
-y
 z
@@ -20,2 +18,4 @@ scope
-old()
+function fetchOrder(id: string) {{
+  return orders.get(id)
+}}
 {DIRECT}"
                ),
            );
        let result = questions(&files, &diff);
        assert_eq!(result.len(), 1);
        let q = &result[0];
        assert_eq!(q["rule"], "NS04");
        assert_eq!(q["path"], "order page.ts");
        assert_eq!(q["line"], 18);
        assert_eq!(q["precedent"], "order page.ts:21 orders.get(otherId)");
        let ask = q["question"].as_str().unwrap();
        assert!(ask.contains("fetchOrder") && ask.ends_with('?'));
        for field in ["cost", "alternative", "preserve", "check"] {
            assert!(!q[field].as_str().unwrap().trim().is_empty());
        }
        assert!(
            q["alternative"]
                .as_str()
                .unwrap()
                .contains("orders.get(id)")
        );
        assert!(questions(&files[..1], &diff).is_empty());
    }

    #[test]
    fn cites_nearest_unchanged_call_once() {
        let result = scan(&format!(
            "@@ -4,2 +4,3 @@\n {DIRECT}\n orders.get(key);\n+{WRAPPER}"
        ));
        assert_eq!(result.len(), 1);
        assert_eq!(result[0]["line"], 6);
        assert_eq!(result[0]["precedent"], "app.js:5 orders.get(key)");
    }

    #[test]
    fn requires_a_complete_new_identity_body() {
        for added in [
            "export function fetchOrder(id) { return orders.get(id); }",
            "async function fetchOrder(id) { return orders.get(id); }",
            "function fetchOrder(id) { return orders.get(trim(id)); }",
            "function fetchOrder(id) { return orders.get(otherId); }",
            "function fetchOrder(id) { return orders.get(id) ?? fallback; }",
            "function fetchOrder(id) { try { return orders.get(id) } catch { return null } }",
            "function fetchOrder(orders) { return orders.get(orders); }",
            "function orders(id) { return orders.get(id) }",
            "// function fetchOrder(id) { return orders.get(id); }",
            "function fetchOrder(id) { return orders.get(id); } // adapter",
        ] {
            assert!(
                scan(&format!("@@ -1 +1,2 @@\n {DIRECT}\n+{added}")).is_empty(),
                "{added}"
            );
        }
        let edited = format!(
            "@@ -1,3 +1,4 @@\n {DIRECT}\n function fetchOrder(id) {{\n+  return orders.get(id)\n }}"
        );
        assert!(scan(&edited).is_empty());
    }

    #[test]
    fn skips_lookalikes_and_visible_exports() {
        for context in [
            "// orders.get(id)",
            "const text = 'orders.get(id)'",
            "other.get(id)",
            "orders.getAll(id)",
            "if (orders.get(id)) {}",
        ] {
            assert!(
                scan(&format!("@@ -1 +1,2 @@\n {context}\n+{WRAPPER}")).is_empty(),
                "{context}"
            );
        }
        for context in [
            "export { fetchOrder }",
            "module.exports = fetchOrder",
            "/*",
            "const text = `",
        ] {
            assert!(
                scan(&format!(
                    "@@ -1,2 +1,3 @@\n {context}\n {DIRECT}\n+{WRAPPER}"
                ))
                .is_empty(),
                "{context}"
            );
        }
    }

    #[test]
    fn skips_replacements_expressions_and_operators() {
        for hunks in [
            format!(
                "@@ -1,2 +1,2 @@\n {DIRECT}\n-function fetchOrder(id) {{ return old(id); }}\n+{WRAPPER}"
            ),
            format!("@@ -1 +1,3 @@\n {DIRECT}\n+const facade =\n+{WRAPPER}"),
            "@@ -1 +1,2 @@\n fetchOrder(key);\n+function fetchOrder(id) { return fetchOrder(id) }"
                .into(),
            "@@ -1 +1,2 @@\n const type = typeof(other);\n+function kind(x) { return typeof(x); }"
                .into(),
            format!(
                "@@ -1 +1,2 @@\n {DIRECT}\n+{WRAPPER}\n@@ -20 +21,2 @@\n unrelated\n+export {{ fetchOrder }}"
            ),
        ] {
            assert!(scan(&hunks).is_empty(), "{hunks}");
        }
    }

    #[test]
    fn accepts_a_bare_call_at_the_context_limit() {
        let diff = "@@ -1 +1,4 @@\n read(key);\n+\n+\n+function lookup(x) { return read(x); }\n\\ No newline at end of file";
        let result = scan(diff);
        assert_eq!(result.len(), 1);
        assert_eq!(result[0]["line"], 4);
        assert_eq!(result[0]["precedent"], "app.js:1 read(key)");
    }

    #[test]
    fn does_not_borrow_changed_distant_or_incomplete_evidence() {
        for hunks in [
            format!("@@ -1 +1,2 @@\n-{DIRECT}\n+{DIRECT}\n+{WRAPPER}"),
            format!(
                "@@ -1 +1,2 @@\n {DIRECT}\n+unrelated\n@@ -30 +31,2 @@\n unrelated\n+{WRAPPER}"
            ),
            format!("@@ -1 +1,5 @@\n {DIRECT}\n+\n+\n+\n+{WRAPPER}"),
            format!("@@ -1 +1,3 @@\n {DIRECT}\n+{WRAPPER}"),
        ] {
            assert!(scan(&hunks).is_empty(), "{hunks}");
        }
    }
}
