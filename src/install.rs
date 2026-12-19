//! Explicit, project-local references. Neither action starts a client.
use std::{
    fs,
    io::{self, Write},
    path::Path,
};

const MARKER: &str = "<!-- no-sheep:";
const END: &str = "\n<!-- /no-sheep -->\n";
const LINK: &str = "From [NO-SHEEP.md](NO-SHEEP.md):\n\n";
const CLAUDE: &str = "@NO-SHEEP.md";

fn ambiguous(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    lower.contains("no-sheep.md") || lower.contains(MARKER) || lower.contains("<!-- /no-sheep")
}

fn owner(original: Option<&str>) -> Result<String, String> {
    // A pre-existing empty file must survive removal.
    match original {
        None => Ok("created".to_owned()),
        Some(text) => crate::blob_id(text.as_bytes()),
    }
}

fn bundled_reference(client: &str) -> Result<String, String> {
    if client == "claude" {
        return Ok(CLAUDE.to_owned());
    }
    // A read-only client may load AGENTS.md but not be allowed to open a second file.
    let portable = crate::portable()?;
    Ok(format!("{LINK}{}", portable.trim()))
}

fn valid_reference(client: &str, reference: &str) -> bool {
    if client == "claude" {
        return reference == CLAUDE;
    }
    reference.strip_prefix(LINK).is_some_and(|excerpt| {
        !excerpt.is_empty() && excerpt.trim() == excerpt && !ambiguous(excerpt)
    })
}

fn header(client: &str, owner: &str, reference: &str) -> Result<String, String> {
    if client == "claude" {
        return Ok(format!("v1 claude {owner}"));
    }
    // Bind the exact projection to its prefix, independently of the next binary's brief.
    let id = crate::blob_id(format!("{owner}\n{reference}").as_bytes())?;
    Ok(format!("v2 codex {owner} {id}"))
}

fn legacy_codex(reference: &str) -> Result<bool, String> {
    // v1 carried no projection checksum. Recognize the link from 0c53b9f
    // and pin the cc8abed projection (Git SHA-1 / SHA-256) across brief changes.
    Ok(reference
        == "Before implementing or reviewing a change, read NO-SHEEP.md at the repository root and apply its portable instructions."
        || matches!(
            crate::blob_id(reference.as_bytes())?.as_str(),
            "1cf28d22a1cad5ff6182ca87920f716dc248d088"
                | "ff97c4b7a41edd0ed5081dab7ef6f79ee93f7437a2de645d6d18506d84cc69fb"
        )
        || reference == bundled_reference("codex")?)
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

pub fn run(client: &str, action: &str, apply: bool) -> Result<(), String> {
    let install = action != "uninstall";
    let name = if client == "codex" {
        "AGENTS.md"
    } else {
        "CLAUDE.md"
    };
    let root = crate::root()?;
    let brief = root.join("NO-SHEEP.md");
    let create = action == "init"
        && matches!(brief.symlink_metadata(), Err(e) if e.kind()==io::ErrorKind::NotFound);
    if install && !create {
        crate::verify_brief(&brief)?;
    }
    let path = root.join(name);
    let current = read(&path)?;
    let text = current.as_deref().unwrap_or_default();
    let conflict = format!("{name}: edited or ambiguous No-Sheep reference; inspect manually");
    let (original, installed) = match text.split_once(MARKER) {
        Some((prefix, rest)) => {
            let original = if prefix.is_empty() {
                None
            } else {
                Some(prefix.strip_suffix("\n\n").ok_or(&conflict)?)
            };
            let (stored, body) = rest.split_once(" -->\n").ok_or(&conflict)?;
            let reference = body.strip_suffix(END).ok_or(&conflict)?;
            let owner = owner(original)?;
            let valid = if client == "codex" && stored == format!("v1 codex {owner}") {
                legacy_codex(reference)?
            } else {
                valid_reference(client, reference) && stored == header(client, &owner, reference)?
            };
            if !valid {
                return Err(conflict);
            }
            if install && reference != bundled_reference(client)? {
                return Err(format!(
                    "{name}: older No-Sheep reference; preview `no-sheep uninstall {client}` before reinstalling"
                ));
            }
            (original, true)
        }
        None => (current.as_deref(), false),
    };
    if ambiguous(original.unwrap_or_default()) {
        return Err(conflict);
    }
    // Validate both files before writing either. A successfully created brief is
    // independently usable if a later instruction-file write fails.
    let prepare_brief = || -> Result<(), String> {
        if create && !apply {
            println!(
                "Preview only: create NO-SHEEP.md from the bundled brief (use --apply to confirm)\n{}",
                include_str!("../no-sheep-agent.md")
            );
        } else if action == "init" && apply {
            crate::setup(true)?;
        }
        Ok(())
    };
    if installed == install {
        prepare_brief()?;
        println!("{name}: no change needed");
        return Ok(());
    }
    let suffix: &str = if install {
        let reference = bundled_reference(client)?;
        if !valid_reference(client, &reference) {
            return Err(conflict);
        }
        let header = header(client, &owner(original)?, &reference)?;
        let separator = if original.is_some() { "\n\n" } else { "" };
        &format!("{separator}{MARKER}{header} -->\n{reference}{END}")
    } else {
        &text[original.unwrap_or_default().len()..]
    };
    if install && text.len() + suffix.len() > 1024 * 1024 {
        return Err("installed instructions would exceed 1 MiB".into());
    }
    if apply && current.is_some() {
        // A writable directory can permit a rename over a file we cannot write.
        // Check effective access without truncating it or creating the brief.
        let file = fs::File::options()
            .write(true)
            .open(&path)
            .map_err(|e| format!("cannot write {name}: {e}"))?;
        if file
            .metadata()
            .map_err(|e| e.to_string())?
            .permissions()
            .readonly()
        {
            return Err("read-only instructions".into());
        }
    }
    prepare_brief()?;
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
