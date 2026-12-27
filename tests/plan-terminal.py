"""Check prompted plans against a real Linux canonical terminal in a disposable repo."""

import json
import os
import select
import subprocess
import sys
import termios
import time


def terminal():
    master, slave = os.openpty()
    settings = termios.tcgetattr(slave)
    assert settings[3] & termios.ICANON
    settings[3] &= ~termios.ECHO
    termios.tcsetattr(slave, termios.TCSANOW, settings)
    os.set_blocking(master, False)
    return master, slave


def send(master, data):
    deadline = time.monotonic() + 10
    while data:
        remaining = deadline - time.monotonic()
        assert remaining > 0 and select.select([], [master], [], remaining)[1], "terminal write timed out"
        try:
            data = data[os.write(master, data):]
        except BlockingIOError:
            pass


# Independent counterexample: the terminal discards bytes before the application reads them.
master, slave = terminal()
try:
    send(master, b"x" * 5000 + b"\n")
    received = b""
    deadline = time.monotonic() + 10
    while not received.endswith(b"\n"):
        remaining = deadline - time.monotonic()
        assert remaining > 0 and select.select([slave], [], [], remaining)[0], "terminal read timed out"
        received += os.read(slave, 8192)
    assert received == b"x" * 4095 + b"\n", len(received)
finally:
    os.close(master)
    os.close(slave)

cli = sys.argv[1]
env = {key: value for key, value in os.environ.items() if key not in ("CI", "GITHUB_ACTIONS")}


def draft(size):
    master, slave = terminal()
    process = subprocess.Popen([cli, "plan"], stdin=slave, stderr=slave, stdout=subprocess.PIPE, env=env)
    os.close(slave)
    pending = b""
    transcript = b""

    def prompt(marker):
        nonlocal pending, transcript
        deadline = time.monotonic() + 10
        while marker not in pending:
            remaining = deadline - time.monotonic()
            assert remaining > 0 and select.select([master], [], [], remaining)[0], ("missing prompt", marker, transcript[-500:])
            chunk = os.read(master, 8192)
            assert chunk, ("closed terminal", marker)
            pending += chunk
            transcript += chunk
        pending = pending.split(marker, 1)[1]

    rows = [
        (b"Intended outcome and behavior to preserve: ", b"Format the total and retain history"),
        (b"Closest tracked precedent (repository-relative path): ", b"ui/summary.ts"),
        (b"Allowed file (repository-relative path): ", b"ui/order.ts"),
        (b"Why is this file needed? ", b"Owns order display"),
        (b"Another allowed file (blank finishes scope): ", b""),
        (b"Check ID: ", b"total"),
        (b"Observed before (exact one-line value; empty allowed): ", b"x" * size),
        (b"Expected after (exact one-line value; empty allowed): ", b"$3.50"),
        (b"Record an additional failure from a smaller variant? (yes/no): ", b"no"),
        (b"Next check ID (blank finishes checks): ", b"history"),
        (b"Observed before (exact one-line value; empty allowed): ", b"[42]"),
        (b"Expected after (exact one-line value; empty allowed): ", b"[42]"),
        (b"Record an additional failure from a smaller variant? (yes/no): ", b"no"),
        (b"Next check ID (blank finishes checks): ", b""),
        (b"Require a separate contextual review? (yes/no): ", b"yes"),
    ]
    try:
        for index, (marker, answer) in enumerate(rows):
            prompt(marker)
            send(master, answer + b"\n")
            if size > 4094 and index == 6:
                prompt(b"may have been truncated by the terminal")
                break
        stdout, _ = process.communicate(timeout=10)
        assert process.returncode == (0 if size == 4094 else 1), transcript[-500:]
        if size > 4094:
            assert stdout == b"", "rejected terminal input emitted a draft"
            return None
        saved = json.loads(stdout)
        assert saved["checks"][0]["before"] == "x" * size
        assert saved["checks"][1]["before"] == "[42]"
        return saved
    finally:
        if process.poll() is None:
            process.kill()
            process.wait(timeout=5)
        os.close(master)


saved = draft(4094)
draft(4095)
draft(5000)
saved["checks"][0]["before"] = "x" * 5000
with open(".git/long-plan.json", "w", encoding="utf-8") as file:
    json.dump(saved, file)
result = subprocess.run([cli, "plan", ".git/long-plan.json"], env=env, capture_output=True, timeout=10)
assert result.returncode == 0, result.stderr
print("canonical input: 5000 -> 4095; draft: 4094 preserved, 4095/5000 refused; plan file: 5000 preserved")
