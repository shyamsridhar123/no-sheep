//! Explicit, project-local references. Neither action starts a client.
use std::{
    fs,
    io::{self, Write},
    path::Path,
};

const MARKER: &str = "<!-- no-sheep:";

fn block(original: Option<&str>, client: &str) -> Result<String, String> {
    // A pre-existing empty file must survive removal. Include the original byte
    // identity so edits to either side of the boundary require manual review.
    let (separator, owner) = match original {
        None => ("", "created".to_owned()),
        Some(text) => ("\n\n", crate::blob_id(text.as_bytes())?),
    };
    let reference = if client == "codex" {
        // A read-only client may load AGENTS.md but not be allowed to open a second file.
        let (portable, _) = include_str!("../no-sheep-agent.md")
            .split_once("## Only when contributing to No-Sheep")
            .ok_or("cannot isolate the portable instructions")?;
        format!("From [NO-SHEEP.md](NO-SHEEP.md):\n\n{}", portable.trim())
    } else {
        "@NO-SHEEP.md".to_owned()
    };
    Ok(format!(
        "{separator}{MARKER}v1 {client} {owner} -->\n{reference}\n<!-- /no-sheep -->\n"
    ))
}

fn read(path: &Path) -> Result<Option<String>, String> {
    let meta = match path.symlink_metadata() {
        Ok(meta) => meta,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    if !meta.is_file() || meta.len() > 1024 * 1024 {
        return Err("expected a regular instruction file of at most 1 MiB".into());
    }
    let text = fs::read_to_string(path).map_err(|e| e.to_string())?;
    if text.contains('\0') {
        return Err("expected UTF-8 instructions without NULs".into());
    }
    Ok(Some(text))
}

fn replace(path: &Path, previous: &str, next: &str) -> Result<(), String> {
    let permissions = path.metadata().map_err(|e| e.to_string())?.permissions();
    if permissions.readonly() {
        return Err("read-only instructions".into());
    }
    // Finish the new file first: a failed write must not truncate user content.
    let temp = path.with_extension(format!("md.no-sheep-{}.tmp", std::process::id()));
    let mut output = fs::File::create_new(&temp).map_err(|e| e.to_string())?;
    let publish = || -> io::Result<()> {
        output.set_permissions(permissions)?;
        output.write_all(next.as_bytes())?;
        output.sync_all()?;
        drop(output);
        if read(path).map_err(io::Error::other)?.as_deref() != Some(previous) {
            return Err(io::Error::other("instructions changed; retry"));
        }
        fs::rename(&temp, path)
    };
    publish().map_err(|e| {
        let _ = fs::remove_file(&temp);
        e.to_string()
    })
}

pub fn run(client: &str, install: bool, apply: bool) -> Result<(), String> {
    let name = if client == "codex" {
        "AGENTS.md"
    } else {
        "CLAUDE.md"
    };
    let root = crate::root()?;
    if install {
        crate::verify_brief(&root.join("NO-SHEEP.md"))?;
    }
    let path = root.join(name);
    let current = read(&path)?;
    let text = current.as_deref().unwrap_or_default();
    let conflict = format!("{name}: edited or ambiguous No-Sheep reference; inspect manually");
    let (original, installed) = match text.split_once(MARKER) {
        Some((prefix, _)) => {
            let original = if prefix.is_empty() {
                None
            } else {
                Some(prefix.strip_suffix("\n\n").ok_or(&conflict)?)
            };
            let raw = original.unwrap_or_default();
            if text[raw.len()..] != block(original, client)? {
                return Err(conflict);
            }
            (original, true)
        }
        None => (current.as_deref(), false),
    };
    let lower = original.unwrap_or_default().to_ascii_lowercase();
    if lower.contains("no-sheep.md") || lower.contains(MARKER) || lower.contains("<!-- /no-sheep") {
        return Err(conflict);
    }
    if installed == install {
        println!("{name}: no change needed");
        return Ok(());
    }
    let suffix = block(original, client)?;
    if install && text.len() + suffix.len() > 1024 * 1024 {
        return Err("installed instructions would exceed 1 MiB".into());
    }
    let action = if install { "append to" } else { "remove from" };
    if !apply {
        println!("Preview only: {action} {name} (use --apply to confirm)\n{suffix}");
        return Ok(());
    }
    match (install, original) {
        (true, None) => {
            let mut file = fs::File::create_new(&path).map_err(|e| e.to_string())?;
            file.write_all(suffix.as_bytes())
                .map_err(|e| e.to_string())?;
        }
        (true, Some(_)) => replace(&path, text, &format!("{text}{suffix}"))?,
        (false, Some(old)) => replace(&path, text, old)?,
        (false, None) => {
            if read(&path)? != current {
                return Err(conflict);
            }
            fs::remove_file(&path).map_err(|e| e.to_string())?;
        }
    }
    println!(
        "{name}: No-Sheep reference {}",
        if install { "installed" } else { "removed" }
    );
    Ok(())
}
