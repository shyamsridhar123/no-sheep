//! Patch-local questions, not evidence of a contract or safe removal.
use serde_json::{Value, json};
use std::collections::HashSet;

const MAX_QUOTED_BYTES: usize = 160;
pub const ADDITIONAL_LIMIT: usize = 32;

struct Active {
    forwarder: Option<&'static str>,
    rethrow: Option<&'static str>,
    comment: Option<&'static str>,
}

impl Active {
    fn from_catalog(catalog: &Value) -> Self {
        let rules = catalog["framework"]["rules"].as_array().unwrap();
        let active = |id: &'static str| rules.iter().any(|r| r["id"] == id).then_some(id);
        Self {
            forwarder: active("NS04"),
            rethrow: active("NS07"),
            comment: active("NS09"),
        }
    }
}

pub const EXTENSIONS: [&str; 4] = [".js", ".ts", ".mjs", ".cjs"];

pub fn eligible(path: &str) -> bool {
    EXTENSIONS.iter().any(|suffix| path.ends_with(suffix))
}

pub fn questions(
    files: &[String],
    patch: &str,
    catalog: &Value,
    gated: bool,
) -> Result<Vec<Value>, String> {
    // Git supplies paths separately in patch order; don't tokenize quoted filenames.
    let sections = patch.split("\ndiff --git ");
    if !patch.starts_with("diff --git ") || sections.clone().count() != files.len() {
        if gated && !(patch.is_empty() && files.is_empty()) {
            return Err("PDD cannot match patch sections to selected files".into());
        }
        return Ok(Vec::new());
    }
    let active = Active::from_catalog(catalog);
    // A small patch can repeat many tiny calls. Don't displace existing NS04 questions.
    let mut remaining = ADDITIONAL_LIMIT;
    let mut questions = Vec::new();
    for (path, section) in files
        .iter()
        .zip(sections)
        .filter(|(path, _)| eligible(path))
    {
        match in_file(path, section, &mut remaining, &active, gated) {
            Some(found) => questions.extend(found),
            None if gated => {
                return Err(format!(
                    "PDD cannot verify all review questions in {path:?}; narrow the change"
                ));
            }
            None => (),
        }
    }
    Ok(questions)
}

fn range(raw: &str) -> Option<(usize, usize)> {
    let (start, count) = raw.split_once(',').unwrap_or((raw, "1"));
    let start: usize = start.parse().ok()?;
    let count = count.parse().ok()?;
    start.checked_add(count)?;
    (start != 0 || count == 0).then_some((start, count))
}

// Never carry block-comment state across lines: a delimiter inside a template
// can otherwise erase real code. Accept only self-contained comment lines.
fn block_gap(line: &str) -> Option<&str> {
    let mut text = line[1..].trim_start();
    if !text.starts_with("/*") {
        return Some(line);
    }
    while let Some(body) = text.strip_prefix("/*") {
        text = body.split_once("*/")?.1.trim_start();
    }
    // Retain the diff marker and position, but not ambiguous mixed code.
    (text.is_empty() || text.starts_with("//")).then_some(&line[..1])
}

fn statement_end(text: &str) -> bool {
    text.ends_with([';', ')', '}', '{'])
}

fn new_side<'a>(
    hunk: &'a str,
    ambiguous: &mut bool,
    uncertain_scope: &mut bool,
    replaced: &mut HashSet<usize>,
) -> Option<(usize, Vec<&'a str>)> {
    let (header, body) = hunk.split_once('\n')?;
    let (old, new) = header
        .strip_prefix('-')?
        .split_once(" @@")?
        .0
        .split_once(" +")?;
    let (old_start, old_count) = range(old)?;
    let (start, count) = range(new)?;
    let mut old_len = 0;
    let mut lines = Vec::new();
    // Compare declarations only within one hunk and never carry a binding
    // across a possible change of scope. Uncertain matches retain the question.
    let mut old_scope = Scope::default();
    let mut new_scope = Scope::default();
    let mut reliable = !*uncertain_scope;
    let mut shared_prefix = true;
    let mut statement = old_start == 1;
    for line in body.lines() {
        // An unchanged header can span several lines. Carry shared context
        // through its parentheses, but never infer it from equal depths alone.
        let code = line.get(1..)?.trim();
        let shared = line.starts_with(' ')
            && (shared_prefix
                || (old_scope.outer() && new_scope.outer() && !code.starts_with('{')));
        if reliable && line.starts_with([' ', '-']) {
            match old_scope.line(&line[1..], statement && line.starts_with('-'), shared) {
                Some(code) if !code.is_empty() => statement = statement_end(code),
                Some(_) => {}
                None => reliable = false,
            }
        }
        match line.as_bytes().first()? {
            b'-' => {
                old_len += 1;
                if old_scope.crossed {
                    reliable = false;
                }
            }
            b' ' | b'+' => {
                if reliable
                    && new_scope.outer()
                    && !old_scope.names.is_empty()
                    && let Some((_, declaration)) = added_helper(line)
                    && old_scope.names.contains(binding(declaration))
                {
                    replaced.insert(lines.len());
                }
                if reliable && !new_scope.advance(&line[1..], shared) {
                    reliable = false;
                }
                if line.starts_with('+') && new_scope.crossed
                    || line.starts_with(' ') && old_scope.crossed != new_scope.crossed
                {
                    // The two sides no longer share an enclosing scope.
                    reliable = false;
                }
                // An export in another hunk can expose this helper. Don't issue
                // questions in ambiguous module, comment or string context.
                if line.contains("export")
                    || line.contains("/*")
                    || line.contains("*/")
                    || line.contains('`')
                    || line.ends_with('\\')
                {
                    *ambiguous = true;
                }
                old_len += usize::from(line.starts_with(' '));
                lines.push(block_gap(line)?);
            }
            b'\\' if line == "\\ No newline at end of file" => continue,
            _ => return None,
        }
        // A brace on a line of its own belongs to the preceding header.
        // Blank lines and line comments do not make changed headers equal.
        if !code.is_empty() && !code.starts_with("//") {
            shared_prefix = shared || (old_scope.complete && new_scope.complete);
        }
    }
    // Git omits lines between hunks. Never use the gap as evidence that
    // two different enclosing scopes have become the same scope again.
    *uncertain_scope = !reliable || !shared_prefix || !old_scope.outer() || !new_scope.outer();
    (lines.len() == count && old_len == old_count).then_some((start, lines))
}

fn js_space(ch: char) -> bool {
    ch.is_whitespace() || ch == '\u{feff}'
}

fn binding(text: &str) -> &str {
    text.trim_start_matches(js_space)
        .split(|c| js_space(c) || matches!(c, '(' | '=' | ':' | ',' | ';'))
        .next()
        .unwrap_or_default()
}

fn declaration(mut text: &str) -> Option<(&str, &str)> {
    let keyword = loop {
        let (word, rest) = text.trim_start_matches(js_space).split_once(js_space)?;
        text = rest.trim_start_matches(js_space);
        if !matches!(word, "export" | "default" | "async") {
            break word;
        }
    };
    matches!(keyword, "function" | "const" | "let" | "var").then_some((keyword, text))
}

fn regex_start(prefix: &str) -> bool {
    let prefix = prefix.trim_end_matches(js_space);
    prefix.ends_with(['=', '(', '[', ',', ':', '?'])
        || prefix.ends_with("=>")
        || ["return", "throw", "case"].iter().any(|keyword| {
            prefix.strip_suffix(keyword).is_some_and(|before| {
                // A property such as obj.return may be followed by division.
                let before = before.trim_end_matches(js_space);
                before.is_empty() || before.ends_with(['{', '}', ';', ')', ':'])
            })
        })
}

#[derive(Default)]
struct Scope<'a> {
    crossed: bool,
    complete: bool,
    names: HashSet<&'a str>,
    depth: usize,
    quoted: Option<char>,
}

impl<'a> Scope<'a> {
    fn outer(&self) -> bool {
        self.depth == 0 && self.quoted.is_none()
    }

    fn advance(&mut self, text: &'a str, shared: bool) -> bool {
        self.line(text, false, shared).is_some()
    }

    // Record an outer declaration before entering its body. Deleted nested
    // declarations, string contents and block comments cannot replace a helper.
    fn line(&mut self, text: &'a str, statement: bool, shared: bool) -> Option<&'a str> {
        self.crossed = false;
        let mut list = false;
        if statement
            && self.outer()
            && let Some((kind, rest)) = declaration(text)
        {
            self.names.insert(binding(rest));
            list = kind != "function";
        }
        let mut code = text;
        let mut chars = text.char_indices().peekable();
        while let Some((i, ch)) = chars.next() {
            if let Some(quote) = self.quoted {
                if ch == quote {
                    self.quoted = None;
                } else if ch == '\\' {
                    chars.next();
                }
                continue;
            }
            match ch {
                '\'' | '"' => self.quoted = Some(ch),
                '/' if chars.next_if(|(_, c)| *c == '/').is_some() => {
                    code = &text[..i];
                    break;
                }
                // At an expression start the slash opens a regex literal.
                // Only an unescaped slash outside a character class ends it.
                '/' if regex_start(&text[..i]) => {
                    let mut class = false;
                    loop {
                        match chars.next()?.1 {
                            '\\' => {
                                chars.next()?;
                            }
                            '[' => class = true,
                            ']' => class = false,
                            '/' if !class => break,
                            _ => {}
                        }
                    }
                }
                // Other slash positions may require a parser to resolve division.
                '/' => return None,
                '{' if shared && self.depth == 0 => self.names.clear(),
                '(' | '[' | '{' => self.depth += 1,
                ')' | ']' | '}' if self.depth == 0 => {
                    self.crossed = true;
                    self.names.clear();
                }
                ')' | ']' | '}' => self.depth -= 1,
                ',' if list && self.depth == 0 => {
                    self.names.insert(binding(&text[i + 1..]));
                }
                ';' if self.depth == 0 => list = false,
                '<' => list = false,
                _ => {}
            }
        }
        let code = code.trim_end();
        if !code.is_empty() {
            self.complete = self.outer() && code.ends_with([';', '}']);
        }
        Some(code)
    }
}

fn in_file(
    path: &str,
    section: &str,
    remaining: &mut usize,
    active: &Active,
    gated: bool,
) -> Option<Vec<Value>> {
    let mut result = Vec::new();
    let mut budget = *remaining;
    let mut ambiguous = false;
    let mut matched_replacement = false;
    // Removing the two delimiters of an example can span separate hunks,
    // even when the helper itself changed in a third hunk. Keep the question.
    let mut uncertain_old_context = section
        .lines()
        .filter_map(|line| line.strip_prefix('-'))
        .any(|text| {
            text.contains('`') || text.contains("/*") || text.contains("*/") || text.ends_with('\\')
        });
    for hunk in section.split("\n@@ ").skip(1) {
        let mut replaced = HashSet::new();
        let (start, lines) = new_side(
            hunk,
            &mut ambiguous,
            &mut uncertain_old_context,
            &mut replaced,
        )?;
        for i in 0..lines.len() {
            if !lines[i].starts_with('+') {
                continue;
            }
            // Recognize the shape before applying the continuation guard. Review
            // skips uncertain matches; a gate must not count them as absent.
            let previous = lines[..i].last().map_or("", |s| s[1..].trim());
            let boundary = previous.is_empty()
                || if previous.contains("//") {
                    Scope::default()
                        .line(previous, false, false)
                        .is_some_and(statement_end)
                } else {
                    statement_end(previous)
                };
            if budget > 0
                && let Some(candidate) = around_call(path, start + i, &lines[i..], active)
            {
                if let CallMatch::Question(q) = candidate
                    && boundary
                    && !previous.starts_with("//")
                {
                    result.push(q);
                    budget -= 1;
                } else if gated {
                    return None;
                }
                continue;
            }
            let Some(rule) = active.forwarder else {
                continue;
            };
            let Some((name, target, arg, last)) = wrapper(&lines[i..], path.ends_with(".ts"))
            else {
                continue;
            };
            // Only context lines can match; nearest first, earlier on a tie.
            let nearby = i.saturating_sub(3)..(i + last + 4).min(lines.len());
            let Some((j, call)) = nearby
                .filter_map(|j| direct(lines[j], target).map(|call| (j, call)))
                .min_by_key(|(j, _)| j.abs_diff(i + last / 2))
            else {
                continue;
            };
            if !boundary {
                if gated {
                    return None;
                }
                continue;
            }
            if replaced.contains(&i) {
                matched_replacement = true;
                continue;
            }
            result.push(json!({
                "rule": rule, "path": path, "line": start + i,
                "precedent": format!("{path}:{} {call}", start + j),
                "question": format!("Does {name} provide a supported facade, transaction boundary or vendor adapter that callers need?"),
                "cost": format!("Readers follow {name} to see the call to {target}."),
                "alternative": format!("If private and only forwarding, consider calling {target}({arg}) directly."),
                "preserve": "Keep supported imports, the receiver, argument, call count, result and error behavior.",
                "check": format!("Check exports and callers of {name}. For success and failure, verify one call on the same receiver and the same result or error.")
            }));
        }
        // An export alone is fine. A discarded match, even in another hunk,
        // cannot be treated as a complete scan by the gate.
        if ambiguous && (matched_replacement || !result.is_empty()) {
            return None;
        }
    }
    // Discarded files don't count against the patch limit.
    *remaining = budget;
    Some(result)
}

// None means no supported shape matched. Don't conflate that with a match
// whose context or size prevents us from asking a reliable question.
enum CallMatch {
    Question(Value),
    Uncertain,
}

fn around_call(path: &str, line: usize, lines: &[&str], active: &Active) -> Option<CallMatch> {
    let (first, rest) = lines.split_first()?;
    let added = first.strip_prefix('+')?.trim();
    let is_try = added == "try {";
    let rule = if is_try {
        active.rethrow
    } else {
        active.comment
    }?;
    // Look through gaps only to recognize a possible rethrow. Never cite a
    // line number from a filtered sequence or change NS09 adjacency.
    let mut gapped = false;
    let mut lines = rest.iter().copied().filter(|line| {
        if !is_try {
            return true;
        }
        let text = line[1..].trim();
        let skip = text.is_empty() || text.starts_with("//");
        gapped |= skip;
        !skip
    });
    let Some(context) = lines.next() else {
        return is_try.then_some(CallMatch::Uncertain);
    };
    let text = context.strip_prefix(' ')?.trim();
    if !is_try && added.strip_prefix("// ") != Some(text) {
        return None;
    }
    let stmt = text.strip_suffix(';').unwrap_or(text);
    let rhs = stmt.strip_prefix("return ").unwrap_or(stmt);
    let (target, _) = call(rhs.strip_prefix("await ").unwrap_or(rhs))?;
    if matches!(
        target,
        "if" | "while" | "for" | "switch" | "with" | "return" | "throw" | "catch"
    ) {
        return None;
    }
    if is_try {
        // Git may omit unchanged lines between two hunks. Running out of
        // context mid-pattern isn't evidence of a different handler.
        let mut clipped = false;
        let Some(binding) = rethrow(|| {
            let row = lines.next();
            clipped = row.is_none();
            row?.strip_prefix('+').map(str::trim)
        }) else {
            return clipped.then_some(CallMatch::Uncertain);
        };
        if let Some(next) = lines.next() {
            let next = next[1..].trim();
            // Visible cleanup is a real exception. A gap can hide cleanup.
            if next
                .strip_prefix("finally")
                .is_some_and(|tail| tail.is_empty() || tail.trim_start().starts_with('{'))
            {
                return None;
            }
            if next.starts_with("finally") {
                return Some(CallMatch::Uncertain);
            }
        }
        if gapped || text.len() > MAX_QUOTED_BYTES || binding.len() > MAX_QUOTED_BYTES {
            return Some(CallMatch::Uncertain);
        }
        return Some(CallMatch::Question(json!({
            "rule": rule, "path": path, "line": line + 2,
            "precedent": format!("{path}:{} {text}", line + 1),
            "question": "Does the caller rely on this layer for cleanup, recovery or translation to a specific error type?",
            "cost": format!("Readers trace an extra handler that throws {binding} unchanged."),
            "alternative": "If failures should propagate unchanged, keep the original statement without the try/catch.",
            "preserve": "Keep the call count, result, await timing, error identity and any required cleanup or translation.",
            "check": "Exercise success and failure. Verify one call, the same result and the exact error or rejection seen by the caller."
        })));
    }
    // A following line could continue a semicolonless expression.
    if text.len() > MAX_QUOTED_BYTES
        || (!text.ends_with(';') && lines.next().is_some_and(|s| s[1..].trim() != "}"))
    {
        return Some(CallMatch::Uncertain);
    }
    Some(CallMatch::Question(json!({
        "rule": rule, "path": path, "line": line,
        "precedent": format!("{path}:{} {text}", line + 1),
        "question": "Is this exact comment a required notice, public example or input to documentation tooling?",
        "cost": "The comment repeats the next statement and can drift when the call changes.",
        "alternative": "If it only repeats the call, omit the comment or explain the constraint instead.",
        "preserve": "Keep the statement, required notices, public contracts and reasons for non-obvious behavior.",
        "check": "Check notice requirements and generated documentation. Verify the executable statement is unchanged."
    })))
}

// Recognize the complete body before judging the following line.
fn rethrow<'a>(mut added: impl FnMut() -> Option<&'a str>) -> Option<&'a str> {
    let (binding, body) = added()?.strip_prefix("} catch (")?.split_once(") {")?;
    if !identifier(binding) {
        return None;
    }
    let body = if body.is_empty() {
        let statement = added()?;
        if added()? != "}" {
            return None;
        }
        statement
    } else {
        body.strip_suffix('}')?.trim()
    };
    let thrown = body.strip_prefix("throw ")?;
    (thrown.strip_suffix(';').unwrap_or(thrown) == binding).then_some(binding)
}

fn identifier(s: &str) -> bool {
    call_identifier(s.as_bytes())
}

// Keep the byte predicate and loop explicit: the traversal proof counts one
// visit per loop iteration, excluding the initial digit check.
#[allow(
    clippy::len_zero,
    clippy::manual_range_contains,
    clippy::manual_is_ascii_check
)]
fn call_identifier(bytes: &[u8]) -> bool {
    if bytes.len() == 0 || (b'0' <= bytes[0] && bytes[0] <= b'9') {
        return false;
    }
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        if !((b'a' <= b && b <= b'z')
            || (b'A' <= b && b <= b'Z')
            || (b'0' <= b && b <= b'9')
            || b == b'_'
            || b == b'$')
        {
            return false;
        }
        i += 1;
    }
    true
}

fn valid_call_parts(receiver: &[u8], method: Option<&[u8]>, arg: &[u8]) -> bool {
    call_identifier(receiver)
        && (match method {
            Some(bytes) => call_identifier(bytes),
            None => true,
        })
        && call_identifier(arg)
}

fn call(text: &str) -> Option<(&str, &str)> {
    let (target, arg) = text.strip_suffix(')')?.split_once('(')?;
    let (receiver, method) = match target.split_once('.') {
        Some((receiver, method)) => (receiver, Some(method.as_bytes())),
        None => (target, None),
    };
    if matches!(receiver, "this" | "super" | "arguments" | "eval" | "import")
        || matches!(
            receiver,
            "typeof" | "void" | "delete" | "new" | "await" | "yield"
        )
    {
        return None;
    }
    valid_call_parts(receiver.as_bytes(), method, arg.as_bytes()).then_some((target, arg))
}

fn statement(s: &str) -> &str {
    s.trim().trim_end_matches(';').trim_end()
}

fn added_helper(line: &str) -> Option<(&str, &str)> {
    let (kind, rest) = line
        .strip_prefix('+')?
        .trim_start_matches(js_space)
        .split_once(js_space)?;
    matches!(kind, "const" | "function").then_some((kind, rest.trim_start_matches(js_space)))
}

fn wrapper<'a>(lines: &[&'a str], ts: bool) -> Option<(&'a str, &'a str, &'a str, usize)> {
    let (kind, declaration) = added_helper(lines[0])?;
    let (name, param, expression, last) = if kind == "const" {
        // A newline can continue the expression. Require an explicit end here.
        let (name, rhs) = declaration.trim_end().strip_suffix(';')?.split_once('=')?;
        let (input, expr) = rhs.split_once("=>")?;
        let input = input.trim();
        let param = input
            .strip_prefix('(')
            .and_then(|s| s.strip_suffix(')'))
            .unwrap_or(input);
        (name.trim(), param, expr.trim(), 0)
    } else {
        function_body(declaration, lines)?
    };
    let (target, arg) = call(expression)?;
    let receiver = target.split('.').next()?;
    let param = match param.split_once(':') {
        Some((p, ty)) if ts && matches!(ty.trim(), "string" | "number" | "boolean") => p.trim(),
        Some(_) => return None,
        None => param,
    };
    (identifier(name) && param == arg && name != arg && receiver != name && receiver != arg)
        .then_some((name, target, arg, last))
}

fn function_body<'a>(
    declaration: &'a str,
    lines: &[&'a str],
) -> Option<(&'a str, &'a str, &'a str, usize)> {
    let (name, rest) = declaration.split_once('(')?;
    let (param, rest) = rest.split_once(')')?;
    let body = rest.trim().strip_prefix('{')?;
    let (body, last) = if body.is_empty() {
        if lines.get(2)?.strip_prefix('+')?.trim() != "}" {
            return None;
        }
        (lines[1].strip_prefix('+')?, 2)
    } else {
        (body.strip_suffix('}')?, 0)
    };
    Some((name, param, statement(body).strip_prefix("return ")?, last))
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

    #[test]
    fn bare_calls_skip_only_the_absent_method() {
        for target in ["save", "save.save", "obj.$x_2", "_", "$"] {
            let text = format!("{target}(arg1)");
            let (name, arg) = call(&text).unwrap();
            assert_eq!((name, arg), (target, "arg1"));
            assert_eq!(name.as_ptr(), text.as_ptr());
            assert_eq!(arg.as_ptr(), text[target.len() + 1..].as_ptr());
        }
        for text in [
            "",
            "save.(x)",
            ".save(x)",
            "save..x(y)",
            "save.1(x)",
            "save(1)",
            "save()",
            "1save(x)",
            "é(x)",
            "save(é)",
            "this.save(x)",
            "save(x))",
        ] {
            assert_eq!(call(text), None, "{text}");
        }
    }

    #[test]
    fn identifier_matches_the_original_ascii_policy() {
        for byte in 0..=u8::MAX {
            let allowed = byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'$');
            assert_eq!(call_identifier(&[byte]), allowed && !byte.is_ascii_digit());
            assert_eq!(call_identifier(&[b'a', byte]), allowed);
        }
        assert!(!call_identifier(&[]));
    }

    const WRAPPER: &str = "function fetchOrder(id) { return orders.get(id); }";
    const DIRECT: &str = "const previous = await orders.get(otherId);";

    fn patch(path: &str, hunks: &str) -> String {
        format!("diff --git a/{path} b/{path}\n--- a/{path}\n+++ b/{path}\n{hunks}\n")
    }

    fn scan_patch(files: &[String], patch: &str) -> Vec<Value> {
        let catalog = json!({"framework":{"rules":[{"id":"NS04"},{"id":"NS07"},{"id":"NS09"}]}});
        questions(files, patch, &catalog, false).unwrap()
    }

    #[test]
    fn inactive_rethrows_do_not_spend_the_question_budget() {
        let catalog = json!({"framework":{"rules":[{"id":"NS04"},{"id":"NS09"}]}});
        let files = ["a.js".into(), "b.ts".into()];
        let last = patch(
            "b.ts",
            &format!("@@ -1,2 +1,4 @@\n+// save(item);\n save(item);\n {DIRECT}\n+{WRAPPER}"),
        );
        let expected = scan_patch(&files[1..], &last);
        assert_eq!(expected.len(), 2);
        assert_eq!(expected[0]["rule"], "NS09");
        assert_eq!(expected[1]["rule"], "NS04");
        for n in [1, 31, 32, 33, 4096] {
            let tries = "+try {\n save(item);\n+} catch (e) { throw e; }\n".repeat(n);
            let diff = patch(
                "a.js",
                &format!("@@ -1,{n} +1,{} @@\n{}", n * 3, tries.trim_end()),
            ) + &last;
            let actual = questions(&files, &diff, &catalog, false).unwrap();
            assert_eq!(actual, expected, "{n} rethrows");
        }
    }

    fn scan(hunks: &str) -> Vec<Value> {
        scan_patch(&["app.js".into()], &patch("app.js", hunks))
    }

    #[test]
    fn asks_in_patch_order_with_the_actual_unchanged_statements() {
        let path = "user page.ts";
        let diff = patch(
            path,
            &format!(
                "@@ -9,2 +9 @@\n-old\n kept\n@@ -20,5 +19,11 @@ scope
 {DIRECT}
+{WRAPPER}
 async function load(id) {{
+  // rows.sort(byTimestamp);
   rows.sort(byTimestamp);
+  try {{
     return await readUser(id)
+  }} catch (error) {{
+    throw error;
+  }}
 }}"
            ),
        );
        let qs = scan_patch(&[path.into()], &diff);
        assert_eq!(qs.len(), 3);
        assert_eq!(qs[0]["rule"], "NS04");
        for (q, rule, line, evidence, exception) in [
            (&qs[1], "NS09", 22, "23 rows.sort(byTimestamp);", "notice"),
            (
                &qs[2],
                "NS07",
                26,
                "25 return await readUser(id)",
                "cleanup",
            ),
        ] {
            assert_eq!(q["rule"], rule);
            assert_eq!(q["path"], path);
            assert_eq!(q["line"], line);
            assert_eq!(q["precedent"], format!("{path}:{evidence}"));
            let ask = q["question"].as_str().unwrap();
            assert!(ask.contains(exception) && ask.ends_with('?'));
            let fields = q.as_object().unwrap();
            assert!(fields.keys().eq(qs[0].as_object().unwrap().keys()));
            for key in ["cost", "alternative", "preserve", "check"] {
                assert!(!q[key].as_str().unwrap().trim().is_empty());
            }
        }
        let only_rethrow = json!({"framework":{"rules":[{"id":"NS07"}]}});
        assert_eq!(
            questions(&[path.into()], &diff, &only_rethrow, false).unwrap(),
            qs[2..]
        );
        let padded = diff + "@@ -50,0 +56,4096 @@\n" + &"+other(id);\n".repeat(4096);
        assert_eq!(scan_patch(&[path.into()], &padded), qs);
    }

    #[test]
    fn requires_only_a_rethrow_of_the_same_simple_binding() {
        let start = "@@ -1 +1,3 @@\n+try {\n   save(item);\n+} catch (e) {";
        let qs = scan(&format!("{start} throw e; }}"));
        assert_eq!(qs.len(), 1);
        assert_eq!(qs[0]["rule"], "NS07");
        assert_eq!(qs[0]["precedent"], "app.js:2 save(item);");
        for body in [
            "throw other;",
            "throw e.cause;",
            "throw new NotFound(e);",
            "return fallback;",
            "log(e); throw e;",
            "// throw e;",
            "throw e;;",
        ] {
            assert!(scan(&format!("{start} {body} }}")).is_empty(), "{body}");
        }
        for hunk in [
            "@@ -1 +1,3 @@\n+try {\n save(item);\n+} catch ({e}) { throw e; }",
            "@@ -1 +1,4 @@\n+try {\n save(item);\n+} catch (e) { throw e; }\n+finally { close(); }",
            "@@ -1 +1,6 @@\n+try {\n save(item);\n+} catch (e) {\n+  close();\n+  throw e;\n+}",
            "@@ -1,2 +1,3 @@\n+try {\n save(item);\n } catch (e) { throw e; }",
            "@@ -0,0 +1,3 @@\n+try {\n+save(item);\n+} catch (e) { throw e; }",
            "@@ -1 +1,4 @@\n+try {\n save(item);\n+} catch (e) {\n+  throw e;",
        ] {
            assert!(scan(hunk).is_empty(), "{hunk}");
        }
    }

    #[test]
    fn requires_a_literal_comment_and_adjacent_unchanged_call() {
        let pair = "+// save(item);\n save(item);";
        let hunk = format!("@@ -1 +1,2 @@\n{pair}");
        let qs = scan(&hunk);
        assert_eq!(qs.len(), 1);
        assert_eq!(qs[0]["rule"], "NS09");
        assert!(scan_patch(&["app.jsx".into()], &patch("app.jsx", &hunk)).is_empty());
        for comment in [
            "// Save item.",
            "// save(other);",
            "// save(item)",
            "// save(item); required by law",
            "// @ts-ignore",
            "/// save(item);",
        ] {
            assert!(
                scan(&format!("@@ -1 +1,2 @@\n+{comment}\n save(item);")).is_empty(),
                "{comment}"
            );
        }
        for hunk in [
            "@@ -0,0 +1,2 @@\n+// save(item);\n+save(item);",
            "@@ -1 +1,3 @@\n+// save(item);\n+\n save(item);",
            "@@ -1,2 +1,3 @@\n const value =\n+// save(item);\n save(item);",
            "@@ -1,2 +1,3 @@\n // Public example: init();\n+// save(item);\n save(item);",
            "@@ -1,2 +1,3 @@\n+// save(item)\n save(item)\n   .then(report);",
            "@@ -1 +1,2 @@\n+// if(item)\n if(item)",
            "@@ -1 +1,2 @@\n+// save(item); log(item);\n save(item); log(item);",
            "@@ -1 +1,2 @@\n+// save(item);\n old();\n@@ -20 +21 @@\n save(item);",
            "@@ -1 +1,2 @@\n+// save(item);\n save(item);\n@@ -20 +21,2 @@\n keep\n+`",
        ] {
            assert!(scan(hunk).is_empty(), "{hunk}");
        }
    }

    #[test]
    fn limits_quoted_calls_and_does_not_charge_discarded_hunks() {
        let catalog = json!({"framework":{"rules":[{"id":"NS09"}]}});
        for (width, count) in [(160, 1), (161, 0), (4096, 0)] {
            let stmt = format!("f({});", "x".repeat(width - 4));
            let hunk = format!("@@ -1 +1,2 @@\n+// {stmt}\n {stmt}");
            assert_eq!(scan(&hunk).len(), count);
            let gated = questions(&["a.js".into()], &patch("a.js", &hunk), &catalog, true);
            assert_eq!(gated.is_ok(), width <= 160);
        }
        let mut remaining = 1;
        let invalid = "header\n@@ -1 +1,2 @@\n+// save(item);\n save(item);\n@@ -20 +21,2 @@\n bad";
        let active = Active::from_catalog(&catalog);
        assert!(in_file("a.js", invalid, &mut remaining, &active, false).is_none());
        assert_eq!(remaining, 1);
    }

    #[test]
    fn following_context_distinguishes_uncertainty_from_a_real_exception() {
        let catalog = json!({"framework":{"rules":[{"id":"NS07"},{"id":"NS09"}]}});
        let files = ["a.js".into()];
        let start = "+try {\n save(item);\n+} catch (e) { throw e; }";
        for (hunk, uncertain) in [
            (
                "@@ -1,2 +1,3 @@\n+// save(item)\n save(item)\n next(item)".into(),
                true,
            ),
            (format!("@@ -1,2 +1,4 @@\n{start}\n "), true),
            (format!("@@ -1,2 +1,4 @@\n{start}\n // next"), true),
            (
                format!("@@ -1 +1,4 @@\n{start}\n+finally {{ close(); }}"),
                false,
            ),
            (
                "@@ -1,2 +1,4 @@\n+try {\n save(item);\n+} catch (e) { throw translated; }\n "
                    .into(),
                false,
            ),
        ] {
            let diff = patch("a.js", &hunk);
            assert!(scan_patch(&files, &diff).is_empty());
            assert_eq!(
                questions(&files, &diff, &catalog, true).is_err(),
                uncertain,
                "{hunk}"
            );
        }
    }

    #[test]
    fn a_gap_anywhere_in_a_simple_rethrow_does_not_make_it_disappear() {
        let files = ["a.js".into()];
        let catalog = json!({"framework":{"rules":[{"id":"NS07"}]}});
        let body = [
            "+try {",
            " save(item);",
            "+} catch (e) {",
            "+throw e;",
            "+}",
        ];
        for (gap, count) in [
            ("+/* note */", 1),
            (" /* note */", 1),
            ("+/* a */ /* b */ // c", 1),
            ("+", 1),
            (" // rationale", 1),
            ("+// note", 4096),
        ] {
            for index in 1..body.len() {
                let mut lines = body.to_vec();
                lines.splice(index..index, std::iter::repeat_n(gap, count));
                let old = if gap.starts_with(' ') { count + 1 } else { 1 };
                let hunk = format!("@@ -1,{old} +1,{} @@\n{}", lines.len(), lines.join("\n"));
                let diff = patch("a.js", &hunk);
                assert!(scan_patch(&files, &diff).is_empty());
                assert!(
                    questions(&files, &diff, &catalog, true).is_err(),
                    "{gap:?} at {index}"
                );
                let translated = diff.replace("throw e;", "throw other;");
                assert!(
                    questions(&files, &translated, &catalog, true)
                        .unwrap()
                        .is_empty()
                );
            }
        }
        let multiline = patch(
            "a.js",
            "@@ -1 +1,6 @@\n+try {\n save(item);\n+/*\n+ note\n+ */\n+} catch (e) { throw e; }",
        );
        assert!(questions(&files, &multiline, &catalog, true).is_err());
        assert!(scan_patch(&files, &multiline).is_empty());
    }

    #[test]
    fn never_assume_a_clipped_try_or_catch_has_no_rethrow() {
        let catalog = json!({"framework":{"rules":[{"id":"NS07"}]}});
        let files = ["a.js".into()];
        for prefix in [
            "+try {",
            "+try {\n save(item);",
            "+try {\n save(item);\n+} catch (e) {",
            "+try {\n save(item);\n+} catch (e) {\n+throw e;",
        ] {
            let old = 3 + usize::from(prefix.contains("save"));
            let new = 3 + prefix.lines().count();
            let diff = patch(
                "a.js",
                &format!("@@ -1,{old} +1,{new} @@\n{prefix}\n // a\n // b\n // c"),
            );
            assert!(scan_patch(&files, &diff).is_empty());
            assert!(
                questions(&files, &diff, &catalog, true).is_err(),
                "{prefix}"
            );
        }
    }

    #[test]
    fn gated_scans_distinguish_empty_from_missing_or_incomplete_sections() {
        let catalog = json!({"framework":{"rules":[{"id":"NS09"}]}});
        let files = ["a.js".into()];
        let partial = patch("a.js", "@@ -1 +1,3 @@\n+// save(item);\n save(item);");
        assert!(questions(&[], "", &catalog, true).unwrap().is_empty());
        for text in ["", &partial, &partial.repeat(2)] {
            assert!(questions(&files, text, &catalog, false).unwrap().is_empty());
            assert!(questions(&files, text, &catalog, true).is_err());
        }
    }

    #[test]
    fn uncertain_boundaries_do_not_hide_active_wrapper_or_rethrow_matches() {
        let catalog = json!({"framework":{"rules":[{"id":"NS04"},{"id":"NS07"}]}});
        let files = ["a.js".into()];
        for hunk in [
            format!("@@ -1 +1,3 @@\n {DIRECT}\n+const digits = 2\n+{WRAPPER}"),
            "@@ -1 +1,4 @@\n+const digits = 2\n+try {\n save(item);\n+} catch (e) { throw e; }"
                .into(),
        ] {
            let diff = patch("a.js", &hunk);
            assert!(scan_patch(&files, &diff).is_empty());
            assert!(questions(&files, &diff, &catalog, true).is_err());
        }
    }

    #[test]
    fn bounds_extra_questions_across_files_without_crowding_out_ns04() {
        let pairs = |n| {
            format!(
                "@@ -1,{n} +1,{} @@\n{}",
                n * 2,
                "+// save(item);\n save(item);\n".repeat(n).trim_end()
            )
        };
        let first = patch("a.js", &pairs(31));
        let last = patch("c.js", &format!("@@ -1 +1,2 @@\n {DIRECT}\n+{WRAPPER}"));
        let run = |n| {
            scan_patch(
                &["a.js".into(), "b.ts".into(), "c.js".into()],
                &format!("{first}{}{last}", patch("b.ts", &pairs(n))),
            )
        };
        let qs = run(1);
        assert_eq!(qs.len(), 33);
        assert_eq!(qs[31]["path"], "b.ts");
        assert_eq!(qs[32]["rule"], "NS04");
        assert_eq!(run(2), qs);
        assert_eq!(run(4096), qs);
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
        let result = scan_patch(&files, &diff);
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
        assert!(scan_patch(&files[..1], &diff).is_empty());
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
    fn a_nested_or_distant_deletion_does_not_hide_a_new_helper() {
        for hunk in [
            "@@ -1,4 +1,4 @@\n function oldJob() {\n-  const dispatch = legacy;\n }\n send(invoice);\n+const dispatch = x => send(x);",
            "@@ -1,4 +1,2 @@\n-function oldJob() {\n-const dispatch = legacy;\n-}\n send(invoice);\n+const dispatch = x => send(x);",
            "@@ -1,3 +1,2 @@\n-function oldJob() {\n-const dispatch = legacy; }\n send(invoice);\n+const dispatch = x => send(x);",
            "@@ -1,2 +1 @@\n-const dispatch = legacy;\n oldJob();\n@@ -50 +49,2 @@\n send(invoice);\n+const dispatch = x => send(x);",
        ] {
            for gated in [false, true] {
                let qs = questions(
                    &["billing.js".into()],
                    &patch("billing.js", hunk),
                    crate::catalog().unwrap(),
                    gated,
                )
                .unwrap();
                assert_eq!(qs.len(), 1, "{hunk}");
                assert_eq!(qs[0]["rule"], "NS04");
            }
        }
    }

    #[test]
    fn split_hunks_do_not_restore_an_uncertain_scope() {
        for (header, expected) in [
            (
                "@@ -1,2 +1,2 @@\n-function job() {\n+if (ready) {\n   work();",
                1,
            ),
            ("@@ -1,2 +1,2 @@\n-old();\n+newJob();\n function job() {", 0),
        ] {
            let changes = "   send(invoice);\n-  const dispatch = old;\n+  const dispatch = x => send(x);\n }";
            for diff in [
                format!("{header}\n@@ -17,3 +17,3 @@\n{changes}"),
                format!("{}\n{changes}", header.replace("-1,2 +1,2", "-1,5 +1,5")),
            ] {
                for gated in [false, true] {
                    let result = questions(
                        &["billing.js".into()],
                        &patch("billing.js", &diff),
                        crate::catalog().unwrap(),
                        gated,
                    )
                    .unwrap();
                    assert_eq!(result.len(), expected, "{diff}");
                }
            }
        }
    }

    #[test]
    fn a_regular_expression_is_not_a_line_comment_or_a_continuation() {
        for prefix in [
            r"const separator = /\/\//;",
            r"const sep = /[//]/g;",
            r"const sep = /\/\//; // path",
            r"function pattern() { return /[//]/; }",
            r"function pattern() { return/\/\//; } // literal",
            r"const pattern = () => /[//]/;",
        ] {
            let diff = format!("@@ -1,2 +1,3 @@\n {prefix}\n+// send(item);\n send(item);");
            for gated in [false, true] {
                let result = questions(
                    &["billing.js".into()],
                    &patch("billing.js", &diff),
                    crate::catalog().unwrap(),
                    gated,
                )
                .unwrap();
                assert_eq!(result[0]["rule"], "NS09");
            }
        }
        for prefix in [
            r"const sep = /\/\// + // ;",
            "const half = total / amount + // ;",
            r"return /[//]/ + // ;",
            "const ratio = obj.return / amount + // ;",
        ] {
            let diff = patch(
                "billing.js",
                &format!("@@ -1,2 +1,3 @@\n {prefix}\n+// send(item);\n send(item);"),
            );
            let files = ["billing.js".into()];
            let catalog = crate::catalog().unwrap();
            assert!(questions(&files, &diff, catalog, false).unwrap().is_empty());
            assert!(questions(&files, &diff, catalog, true).is_err());
        }
    }

    #[test]
    fn shared_braces_need_a_finished_statement_on_both_sides() {
        for (before, after, expected) in [
            ("function job()", "recordRun();", 1),
            ("recordRun();", "if (ready)", 1),
            ("function job() // ;", "if (ready) // ;", 1),
            ("function job()", "if (ready) // }", 1),
            ("old(); // before", "recordRun(); // after", 0),
        ] {
            let diff = format!(
                "@@ -1,5 +1,5 @@\n-{before}\n+{after}\n {{\n   send(invoice);\n-  const dispatch = old;\n+  const dispatch = x => send(x);\n }}"
            );
            for gated in [false, true] {
                let qs = questions(
                    &["billing.js".into()],
                    &patch("billing.js", &diff),
                    crate::catalog().unwrap(),
                    gated,
                )
                .unwrap();
                assert_eq!(qs.len(), expected, "{diff}");
            }
        }
    }

    #[test]
    fn shared_multiline_headers_and_one_sided_exits_are_distinct() {
        for (hunk, count) in [
            (
                "@@ -1,5 +1,5 @@\n-function job()\n+if (ready)\n {\n   send(invoice);\n-  const dispatch = old;\n+  const dispatch = x => send(x);\n }",
                1,
            ),
            (
                "@@ -1,5 +1,5 @@\n function job(\n invoice) {\n   send(invoice);\n-  function dispatch(x) { return old(x); }\n+  function dispatch(x) { return send(x); }\n }",
                0,
            ),
            (
                "@@ -1,4 +1,4 @@\n function job() {\n   send(invoice);\n-}\n-const dispatch = old;\n+  const dispatch = x => send(x);\n+}",
                1,
            ),
            (
                "@@ -1,4 +1,4 @@\n function job() {\n   send(invoice);\n-  const dispatch = old;\n-}\n+}\n+const dispatch = x => send(x);",
                1,
            ),
            (
                "@@ -1,4 +1,4 @@\n function job() {\n   send(invoice);\n-  const dispatch = old;\n+  const dispatch = x => send(x);\n }",
                0,
            ),
        ] {
            for gated in [false, true] {
                let result = questions(
                    &["invoice.js".into()],
                    &patch("invoice.js", hunk),
                    crate::catalog().unwrap(),
                    gated,
                )
                .unwrap();
                assert_eq!(result.len(), count, "{hunk}");
            }
        }
    }

    #[test]
    fn changed_enclosing_blocks_cannot_prove_helper_identity() {
        for (opening, context, expected) in [
            (
                "-function job() {\n+if (ready) {",
                "const label = 'ready';",
                1,
            ),
            ("-function job() {\n+if (ready) {", "const label = '}';", 1),
            (" function job() {", "const label = '{';", 0),
        ] {
            let hunk = format!(
                "@@ -1,5 +1,5 @@\n{opening}\n   {context}\n   send(invoice);\n-  const dispatch = old;\n+  const dispatch = x => send(x);\n }}"
            );
            for gated in [false, true] {
                let result = questions(
                    &["invoice.js".into()],
                    &patch("invoice.js", &hunk),
                    crate::catalog().unwrap(),
                    gated,
                )
                .unwrap();
                assert_eq!(result.len(), expected, "{hunk}");
            }
        }
    }

    #[test]
    fn quoted_slashes_and_new_loop_headers_preserve_binding_scope() {
        let file = "billing.js";
        let catalog = crate::catalog().unwrap();
        for gated in [false, true] {
            for prefix in [
                "const url = \"https://example.invalid\";",
                "const url = '//'; // reason",
            ] {
                let hunk = format!(
                    "@@ -1,3 +1,3 @@\n send(invoice);\n {prefix}\n-const dispatch = old;\n+const dispatch = x => send(x);"
                );
                let result = questions(&[file.into()], &patch(file, &hunk), catalog, gated);
                assert!(result.unwrap().is_empty(), "{prefix}");
            }
            for removed in ["dispatch", "other"] {
                let hunk = format!(
                    "@@ -1,2 +1,5 @@\n-const {removed} = old;\n send(invoice);\n+for (\n+\n+  const dispatch = x => send(x);\n+  active(); tick()) run(dispatch);"
                );
                let result =
                    questions(&[file.into()], &patch(file, &hunk), catalog, gated).unwrap();
                assert_eq!(result.len(), 1, "{removed}");
                assert_eq!(result[0]["line"], 4);
            }
        }
    }

    #[test]
    fn context_nesting_and_indented_bindings_use_the_same_obligations() {
        for (hunk, expected) in [
            (
                "@@ -1,6 +1,7 @@\n for (\n ;\n-function dispatch(x) { return old(x); };\n+condition;\n )\n tick();\n send(invoice);\n+const dispatch = x => send(x);",
                1,
            ),
            (
                "@@ -1,3 +1,4 @@\n function job() {\n   send(invoice);\n+  const dispatch = x => send(x);\n }",
                1,
            ),
            (
                "@@ -1,3 +1,4 @@\n function job() {\n \tsend(invoice);\n+\tfunction dispatch(x) { return send(x); }\n }",
                1,
            ),
            (
                "@@ -1,4 +1,4 @@\n function job() {\n   send(invoice);\n-  const dispatch = old;\n+  const dispatch = x => send(x);\n }",
                0,
            ),
            (
                "@@ -1,4 +1,4 @@\n function job() {\n-  const dispatch = old;\n }\n send(invoice);\n+const dispatch = x => send(x);",
                1,
            ),
        ] {
            for gated in [false, true] {
                let result = questions(
                    &["invoice.mjs".into()],
                    &patch("invoice.mjs", hunk),
                    crate::catalog().unwrap(),
                    gated,
                )
                .unwrap();
                assert_eq!(result.len(), expected, "{hunk}");
            }
        }
    }

    #[test]
    fn loop_bindings_and_semicolonless_calls_respect_declaration_boundaries() {
        for (hunk, expected) in [
            (
                "@@ -1,4 +1,5 @@\n for (\n-const dispatch of invoices\n+const item of invoices\n ) notify();\n send(invoice);\n+const dispatch = x => send(x);",
                1,
            ),
            (
                "@@ -1,5 +1,6 @@\n for (\n-let dispatch = 0;\n+let item = 0;\n false;\n ) notify();\n send(invoice);\n+const dispatch = x => send(x);",
                1,
            ),
            (
                "@@ -1,4 +1,2 @@\n send(invoice)\n-function dispatch(x) {\n-  return send(x);\n-}\n+function dispatch(x) { return send(x); }",
                0,
            ),
            (
                "@@ -1,2 +1,2 @@\n send(invoice)\n-const dispatch = x => old(x);\n+const dispatch = x => send(x);",
                0,
            ),
        ] {
            for gated in [false, true] {
                let qs = questions(
                    &["billing.js".into()],
                    &patch("billing.js", hunk),
                    crate::catalog().unwrap(),
                    gated,
                )
                .unwrap();
                assert_eq!(qs.len(), expected, "{hunk}");
                if expected == 1 {
                    assert_eq!(qs[0]["rule"], "NS04");
                }
            }
        }
    }

    #[test]
    fn deleted_delimiters_and_expression_context_do_not_hide_a_new_helper() {
        let mut hunks = Vec::new();
        for (start, end) in [("/*", "*/"), ("const sample = `", "`;")] {
            hunks.push(format!("@@ -1,2 +1 @@\n-{start}\n unrelated\n@@ -20,2 +19,2 @@\n send(invoice);\n-const dispatch = legacy;\n+const dispatch = x => send(x);\n@@ -45,2 +44 @@\n unrelated\n-{end}"));
        }
        for (prefix, suffix) in [
            ("const handler =", ";"),
            ("const list = [", "];"),
            ("use(", ");"),
            ("const handler =\n // next expression", ";"),
        ] {
            let count = prefix.lines().count() + 4;
            let context = prefix.replace('\n', "\n ");
            hunks.push(format!("@@ -1,{} +1,{count} @@\n {context}\n-function dispatch(x) {{ return old(x); }}\n+replacement\n {suffix}\n send(invoice);\n+const dispatch = x => send(x);", count-1));
        }
        for hunk in hunks {
            for gated in [false, true] {
                let qs = questions(
                    &["billing.js".into()],
                    &patch("billing.js", &hunk),
                    crate::catalog().unwrap(),
                    gated,
                )
                .unwrap();
                assert_eq!(qs.len(), 1, "{hunk}");
                assert_eq!(qs[0]["rule"], "NS04");
            }
        }
    }

    #[test]
    fn a_possible_replacement_in_ambiguous_context_still_blocks_the_gate() {
        for hunk in [
            "@@ -1,4 +1,4 @@\n const text = `\n-const dispatch = legacy;\n `;\n send(invoice);\n+const dispatch = x => send(x);",
            "@@ -20,3 +20,3 @@\n-const dispatch = legacy;\n */\n send(invoice);\n+const dispatch = x => send(x);",
            "@@ -1,4 +1,4 @@\n /*\n-const dispatch = legacy;\n */\n send(invoice);\n+const dispatch = x => send(x);",
        ] {
            let files = ["billing.js".into()];
            let diff = patch("billing.js", hunk);
            let catalog = crate::catalog().unwrap();
            assert!(questions(&files, &diff, catalog, false).unwrap().is_empty());
            assert!(questions(&files, &diff, catalog, true).is_err(), "{hunk}");
        }
    }

    #[test]
    fn deleted_text_is_not_a_binding_but_a_reformatted_function_is() {
        for (old, expected) in [
            ("/*\nconst dispatch = legacy;\n*/", 1),
            (
                "function oldJob() {\nconst end = /\\}/;\nconst dispatch = legacy;\nconst start = /\\{/;\n}",
                1,
            ),
            (
                "const sample = `outer ${`inner\nconst dispatch = legacy;\n`}`;",
                1,
            ),
            ("const note = `\nconst dispatch = legacy;\n`;", 1),
            ("const note = 'line\\\nconst dispatch = legacy;\\\nend';", 1),
            ("function dispatch(x) {\n  return send(x);\n}", 0),
            (
                "function dispatch(x) {\n  // }\n  if (x) { log('}'); }\n  return send(x);\n}",
                0,
            ),
            (
                "function outer() {\n  function dispatch(x) {\n    return old(x);\n  }\n}",
                1,
            ),
        ] {
            let count = old.lines().count() + 1;
            let deletion = old.replace('\n', "\n-");
            let hunk = format!(
                "@@ -1,{count} +1,2 @@\n send(invoice);\n-{deletion}\n+function dispatch(x) {{ return send(x); }}"
            );
            for gated in [false, true] {
                let questions = questions(
                    &["billing.js".into()],
                    &patch("billing.js", &hunk),
                    crate::catalog().unwrap(),
                    gated,
                )
                .unwrap();
                assert_eq!(questions.len(), expected, "{old}");
            }
        }
    }

    #[test]
    fn only_declarators_count_as_replaced_names() {
        for (removed, expected) in [
            ("function\tdispatch(x) { return old(x); }", 0),
            ("const\tdispatch = x => old(x);", 0),
            ("let backup, dispatch = x => old(x);", 0),
            ("var dispatch;", 0),
            ("let dispatch, backup;", 0),
            ("const backup = make(a, b), dispatch = old;", 0),
            ("const backup = make(a, dispatch);", 1),
            ("const backup = [a, dispatch];", 1),
            ("const backup = 'a, dispatch';", 1),
            ("const backup = {a, dispatch};", 1),
        ] {
            let hunk = format!(
                "@@ -1,2 +1,2 @@\n send(invoice);\n-{removed}\n+const dispatch = x => send(x);"
            );
            for gated in [false, true] {
                let qs = questions(
                    &["billing.js".into()],
                    &patch("billing.js", &hunk),
                    crate::catalog().unwrap(),
                    gated,
                )
                .unwrap();
                assert_eq!(qs.len(), expected, "{removed}");
            }
        }
    }

    #[test]
    fn replacing_one_helper_or_deleting_a_callback_keeps_unrelated_questions() {
        let catalog = json!({"framework":{"rules":[{"id":"NS04"},{"id":"NS07"},{"id":"NS09"}]}});
        for removed in [
            "items.map(x => x.id);",
            "const dispatch = x => old(x);",
            "function dispatch(x) { return old(x); }",
        ] {
            let diff = patch(
                "billing.mjs",
                &format!(
                    "@@ -1,4 +1,8 @@\n-{removed}\n send(item);\n+const dispatch = x => send(x);\n+const deliver = x => send(x);\n+// log(item);\n log(item);\n+try {{\n notify(item);\n+}} catch (e) {{ throw e; }}"
                ),
            );
            for gated in [false, true] {
                let qs = questions(&["billing.mjs".into()], &diff, &catalog, gated).unwrap();
                let rules: Vec<_> = qs.iter().map(|q| q["rule"].as_str().unwrap()).collect();
                if removed.starts_with("items") {
                    assert_eq!(rules, ["NS04", "NS04", "NS09", "NS07"]);
                } else {
                    assert_eq!(rules, ["NS04", "NS09", "NS07"]);
                    assert_eq!(qs[0]["line"], 3);
                }
            }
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
