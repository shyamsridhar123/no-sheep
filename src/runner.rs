use std::{
    io::{Read, Write},
    process::{Child, Command, Stdio},
    thread,
    time::{Duration, Instant},
};

pub fn run(mut command: Command, input: Vec<u8>, timeout: Duration) -> Result<Vec<u8>, String> {
    if timeout.is_zero() {
        return Err("reviewer timed out".into());
    }
    let start = Instant::now();
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("cannot start reviewer: {e}"))?;
    let result = exchange(&mut child, input, start, timeout);
    if result.is_err() {
        if let Err(e) = child.kill()
            && !matches!(child.try_wait(), Ok(Some(_)))
        {
            return Err(format!("cannot stop reviewer: {e}"));
        }
        child
            .wait()
            .map_err(|e| format!("cannot reap reviewer: {e}"))?;
    }
    result
}

fn exchange(
    child: &mut Child,
    input: Vec<u8>,
    start: Instant,
    timeout: Duration,
) -> Result<Vec<u8>, String> {
    let mut stdin = child.stdin.take().unwrap();
    let stdout = child.stdout.take().unwrap();
    // Either pipe can fill first. Never join a blocked worker: descendants can inherit both pipes.
    let mut writer = Some(
        thread::Builder::new()
            .spawn(move || stdin.write_all(&input))
            .map_err(|e| format!("cannot start reviewer writer: {e}"))?,
    );
    let mut reader = Some(
        thread::Builder::new()
            .spawn(move || read_response(stdout))
            .map_err(|e| format!("cannot start reviewer reader: {e}"))?,
    );
    let mut response = Vec::new();
    loop {
        let remaining = timeout
            .checked_sub(start.elapsed())
            .ok_or("reviewer timed out")?;
        let status = child
            .try_wait()
            .map_err(|e| format!("cannot wait for reviewer: {e}"))?;
        if let Some(status) = status
            && !status.success()
        {
            return Err(format!("reviewer failed ({status})"));
        }
        if let Some(done) = writer.take_if(|t| t.is_finished()) {
            done.join()
                .map_err(|_| "reviewer writer panicked")?
                .map_err(|e| format!("cannot write reviewer input: {e}"))?;
        }
        if let Some(done) = reader.take_if(|t| t.is_finished()) {
            response = done.join().map_err(|_| "reviewer reader panicked")??;
        }
        if status.is_some() && writer.is_none() && reader.is_none() {
            return Ok(response);
        }
        thread::sleep(remaining.min(Duration::from_millis(10)));
    }
}

fn read_response(stdout: impl Read) -> Result<Vec<u8>, String> {
    const LIMIT: u64 = 1024 * 1024;
    let mut bytes = Vec::new();
    stdout
        .take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("cannot read reviewer output: {e}"))?;
    if bytes.len() as u64 > LIMIT {
        return Err("reviewer output exceeds 1 MiB".into());
    }
    let text = std::str::from_utf8(&bytes).map_err(|_| "reviewer output is not UTF-8")?;
    if text.trim().is_empty() {
        return Err("missing reviewer response".into());
    }
    Ok(bytes)
}

#[test]
fn response_is_bounded_without_truncation() {
    const MIB: u64 = 1 << 20;
    assert_eq!(read_response(&b" ok\n"[..]).unwrap(), b" ok\n");
    assert_eq!(
        read_response(std::io::repeat(b'x').take(MIB)).unwrap(),
        vec![b'x'; MIB as usize]
    );
    for len in [0, MIB + 1, 4 * MIB] {
        assert!(read_response(std::io::repeat(b'x').take(len)).is_err());
    }
    assert!(read_response(&b" \n"[..]).is_err());
    assert!(read_response(&[0xff][..]).is_err());
}

#[test]
fn reviewer_deadline_prevents_a_late_result() {
    const CHILD: &str = "NO_SHEEP_TEST_SLEEP_CHILD";
    if std::env::var_os(CHILD).is_some() {
        thread::sleep(Duration::from_secs(5));
        return;
    }
    let mut cmd = Command::new(std::env::current_exe().unwrap());
    cmd.args([
        "--exact",
        "runner::reviewer_deadline_prevents_a_late_result",
    ])
    .env(CHILD, "1");
    assert_eq!(
        run(cmd, vec![], Duration::from_millis(250)).unwrap_err(),
        "reviewer timed out"
    );
}
