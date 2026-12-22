// Private launcher for timed runs of the trusted PDD adapter. Never bundled with the CLI.
#[cfg(not(windows))]
fn main() {
    std::process::exit(1);
}

#[cfg(windows)]
fn main() {
    use std::io::Write;

    let mut stage = "target validation";
    let status = run(&mut stage).unwrap_or_else(|error| {
        // Never echo paths, arguments or arbitrary error text. Cancellation may
        // have closed stderr, and a real child can also exit with status 125.
        let detail = error
            .raw_os_error()
            .map(|code| format!(" (OS error {code})"))
            .unwrap_or_default();
        let _ = writeln!(
            std::io::stderr(),
            "Windows job launcher failed during {stage}{detail}"
        );
        125
    });
    std::process::exit(status);
}

#[cfg(windows)]
fn run(stage: &mut &'static str) -> std::io::Result<i32> {
    use std::io::{Error, Result};
    use std::os::windows::ffi::OsStrExt;
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use std::ptr::{from_mut, from_ref, null, null_mut};
    use std::time::{Duration, Instant};
    use windows_sys::Win32::Foundation::*;
    use windows_sys::Win32::System::{
        Console::*, Environment::GetCommandLineW, JobObjects::*, Pipes::PeekNamedPipe, Threading::*,
    };

    unsafe extern "C" {
        fn _get_osfhandle(fd: i32) -> isize;
        fn wcslen(text: *const u16) -> usize;
    }
    fn check(ok: i32) -> Result<()> {
        if ok == 0 {
            Err(Error::last_os_error())
        } else {
            Ok(())
        }
    }
    fn connected(pipe: HANDLE) -> bool {
        // SAFETY: only query the pipe state. No buffers or result pointers.
        unsafe { PeekNamedPipe(pipe, null_mut(), 0, null_mut(), null_mut(), null_mut()) != 0 }
    }

    // Node supplies the real executable as argv[0]. Preserve its quoting, stdin,
    // stdout and stderr. Only the launcher gets the cancellation pipe on fd 3.
    let target = std::path::PathBuf::from(std::env::args_os().next().unwrap());
    if !target.is_absolute()
        || !target
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"))
        || target.canonicalize()? == std::env::current_exe()?.canonicalize()?
    {
        return Err(Error::other("invalid job target"));
    }
    let exe: Vec<_> = target.as_os_str().encode_wide().chain([0]).collect();
    *stage = "control pipe setup";
    // SAFETY: fd 3 belongs to the adapter, and the system command line is
    // NUL-terminated. CreateProcessW requires a private writable copy.
    let (control, mut command) = unsafe {
        let pipe = _get_osfhandle(3) as HANDLE;
        check(SetHandleInformation(pipe, HANDLE_FLAG_INHERIT, 0))?;
        if !connected(pipe) {
            return Err(Error::other("missing control pipe"));
        }
        let line = GetCommandLineW();
        (
            pipe,
            std::slice::from_raw_parts(line, wcslen(line) + 1).to_vec(),
        )
    };

    *stage = "job setup";
    // SAFETY: this unnamed job has a single non-inheritable owner. All buffers
    // and the job handle live through CreateProcessW. Assignment is atomic, so
    // no user instruction runs outside the job, even on a very fast exit.
    let (job, child) = unsafe {
        let handle = CreateJobObjectW(null(), null());
        if handle.is_null() {
            return Err(Error::last_os_error());
        }
        let job = OwnedHandle::from_raw_handle(handle);
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        check(SetInformationJobObject(
            handle,
            JobObjectExtendedLimitInformation,
            from_ref(&limits).cast(),
            size_of_val(&limits) as u32,
        ))?;

        let mut bytes = 0;
        InitializeProcThreadAttributeList(null_mut(), 1, 0, &mut bytes);
        let mut storage = vec![0usize; bytes.div_ceil(size_of::<usize>())];
        let list = storage.as_mut_ptr().cast();
        check(InitializeProcThreadAttributeList(list, 1, 0, &mut bytes))?;
        let mut info = PROCESS_INFORMATION::default();
        let startup = STARTUPINFOEXW {
            lpAttributeList: list,
            StartupInfo: STARTUPINFOW {
                cb: size_of::<STARTUPINFOEXW>() as u32,
                dwFlags: STARTF_USESTDHANDLES,
                hStdInput: GetStdHandle(STD_INPUT_HANDLE),
                hStdOutput: GetStdHandle(STD_OUTPUT_HANDLE),
                hStdError: GetStdHandle(STD_ERROR_HANDLE),
                ..Default::default()
            },
        };
        let launched = check(UpdateProcThreadAttribute(
            list,
            0,
            PROC_THREAD_ATTRIBUTE_JOB_LIST as usize,
            from_ref(&handle).cast(),
            size_of_val(&handle),
            null_mut(),
            null(),
        ))
        .and_then(|_| {
            *stage = "process creation";
            check(CreateProcessW(
                exe.as_ptr(),
                command.as_mut_ptr(),
                null(),
                null(),
                1,
                EXTENDED_STARTUPINFO_PRESENT | CREATE_NO_WINDOW,
                null(),
                null(),
                from_ref(&startup).cast(),
                &mut info,
            ))
        });
        DeleteProcThreadAttributeList(list);
        launched?;
        CloseHandle(info.hThread);
        (job, OwnedHandle::from_raw_handle(info.hProcess))
    };

    *stage = "process wait";
    // SAFETY: the process and job handles are owned until cleanup finishes.
    // A closed control pipe also covers an interrupted parent.
    unsafe {
        let mut status = 125;
        loop {
            match WaitForSingleObject(child.as_raw_handle(), 20) {
                WAIT_OBJECT_0 => {
                    check(GetExitCodeProcess(child.as_raw_handle(), &mut status))?;
                    break;
                }
                WAIT_TIMEOUT if connected(control) => continue,
                WAIT_TIMEOUT => break,
                _ => return Err(Error::last_os_error()),
            }
        }
        *stage = "job cleanup";
        let handle = job.as_raw_handle();
        // The leader's exit code is provisional while workers can still write
        // to inherited pipes. Node keeps the original deadline on the control pipe.
        let mut cleanup_end = None;
        loop {
            let mut counts = JOBOBJECT_BASIC_ACCOUNTING_INFORMATION::default();
            check(QueryInformationJobObject(
                handle,
                JobObjectBasicAccountingInformation,
                from_mut(&mut counts).cast(),
                size_of_val(&counts) as u32,
                null_mut(),
            ))?;
            if counts.ActiveProcesses == 0 {
                return Ok(status as i32);
            }
            if let Some(end) = cleanup_end {
                if Instant::now() >= end {
                    return Err(Error::other("job cleanup timed out"));
                }
            } else if !connected(control) {
                check(TerminateJobObject(handle, 125))?;
                status = 125;
                cleanup_end = Some(Instant::now() + Duration::from_secs(2));
            }
            std::thread::sleep(Duration::from_millis(10));
        }
    }
}
