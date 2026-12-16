use std::{env, fs, path::Path, process::ExitCode};

fn check(path: &Path) -> Result<(), String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    let catalog = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
    no_sheep::validate(&catalog)
}

fn main() -> ExitCode {
    let mut args = env::args_os().skip(1);
    match (args.next(), args.next(), args.next()) {
        (Some(cmd), Some(file), None) if cmd == "check" => {
            let path = Path::new(&file);
            match check(path) {
                Ok(()) => ExitCode::SUCCESS,
                Err(err) => {
                    eprintln!("{}: {err}", path.display());
                    ExitCode::FAILURE
                }
            }
        }
        _ => {
            eprintln!("usage: no-sheep check <catalog-path>");
            ExitCode::from(2)
        }
    }
}
