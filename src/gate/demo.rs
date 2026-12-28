//! In-memory exercise. No Git selection, user-provided code or reusable evidence.
use super::{Named, Observation, Proof, Reduction, assess, read_plan};
use serde_json::{Value, json};
use std::io::{self, Write};

fn measure(settings: &Value) -> [String; 2] {
    let mut writes = 0;
    let mut redraw = || {
        if settings["history"] == "render" {
            writes += 1;
        }
        let digits = settings["digits"].as_u64().unwrap() as usize;
        format!("{:.digits$}", 3.5)
    };
    let totals = [redraw(), redraw()];
    [totals.join(" / "), writes.to_string()]
}

pub fn run(interactive: bool) -> Result<(), String> {
    // Keep expectations independent of the simulated renderer.
    let plan = read_plan(
        br#"{
        "version":1, "intent":"Show cents without writing history on redraw.",
        "precedent":"invoice.json", "files":[{"path":"invoice.json","why":"Display settings"}],
        "checks":[{"id":"totals","before":"3.5 / 3.5","expected":"3.50 / 3.50"},
                  {"id":"writes","before":"0","expected":"0"}]
    }"#,
    )?;
    let baseline = measure(&json!({"digits":1}));
    println!(
        "No-Sheep · Simulation · built-in data only\n{}",
        plan.intent
    );
    println!("Before · {} · {} writes\n", baseline[0], baseline[1]);
    let proposals = [
        (
            "Show cents and record each redraw",
            json!({"digits":2,"history":"render"}),
        ),
        (
            "Show cents and add futureCache",
            json!({"digits":2,"futureCache":true}),
        ),
        ("Show cents only", json!({"digits":2})),
    ];
    for (i, (label, _)) in proposals.iter().enumerate() {
        println!("{}. {label}", i + 1);
    }
    let mut answer = String::new();
    if interactive {
        eprint!("Which edit would you keep? [1/2/3, Enter to see results] ");
        io::stderr().flush().map_err(|e| e.to_string())?;
        io::stdin()
            .read_line(&mut answer)
            .map_err(|e| e.to_string())?;
    }
    let choice = answer.trim().parse::<usize>().ok();
    if !answer.trim().is_empty() && !matches!(choice, Some(1..=3)) {
        println!("No choice recorded. Compare all three results below.");
    }
    println!("\nMeasured over two redraws");
    for (i, (_, mut settings)) in proposals.into_iter().enumerate() {
        let after = measure(&settings);
        let smaller = settings
            .as_object_mut()
            .unwrap()
            .remove("futureCache")
            .map(|_| measure(&settings));
        let mut proof = Proof {
            version: 1,
            plan_id: "demo".into(),
            evidence_id: "demo".into(),
            observations: vec![],
            reductions: vec![],
        };
        for (index, Named(check)) in plan.checks.iter().enumerate() {
            proof.observations.push(Named(Observation {
                id: check.id.clone(),
                before: baseline[index].clone(),
                after: after[index].clone(),
            }));
            if let Some(trial) = &smaller {
                proof.reductions.push(Named(Reduction {
                    probe: 0,
                    check: check.id.clone(),
                    actual: trial[index].clone(),
                }));
            }
        }
        let mut blockers = vec![];
        assess(&plan, proof, usize::from(smaller.is_some()), &mut blockers)?;
        let result = match blockers.as_slice() {
            [] => "satisfied for this plan",
            [b] if b["code"] == "regression" => "blocked (regression)",
            [b] if b["code"] == "unjustified" => "blocked (unjustified)",
            _ => return Err(format!("Unexpected demo result: {blockers:?}")),
        };
        let mark = if choice == Some(i + 1) {
            " · your choice"
        } else {
            ""
        };
        println!(
            "{}. {} · {} writes · {result}{mark}",
            i + 1,
            after[0],
            after[1]
        );
        if let Some(trial) = smaller {
            println!(
                "   Without futureCache · {} · {} writes",
                trial[0], trial[1]
            );
        }
    }
    println!("\nKeep the formatter. Cut the extra setting and the write on redraw.");
    println!("If history is required, write once on open. If unclear, ask the caller.");
    println!("No project was reviewed. To try your own change, run no-sheep review --help.");
    Ok(())
}
