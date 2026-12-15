"""Exercise a released hydo-world HTTP proxy with a real SQLite commit and retry.

On Linux, run: python3 hydo-reservation-probe.py /path/to/guest/hydo-world
The probe uses loopback, temporary databases and Unix sockets. It needs no KVM.
"""

import argparse
from contextlib import closing, contextmanager
from http.client import HTTPConnection, RemoteDisconnected
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import socket
import sqlite3
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread
import time


KEY = "R-17"
BUSINESS_REF = "pilot-001"
PAYLOAD = json.dumps({"business_ref": BUSINESS_REF, "seats": 2}).encode()


def read_ids(database):
    with closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True)) as db:
        rows = db.execute(
            "SELECT id FROM reservations WHERE business_ref = ? ORDER BY id", (BUSINESS_REF,)
        )
        return [row[0] for row in rows]


@contextmanager
def service(database, behavior, attempts):
    with closing(sqlite3.connect(database)) as db:
        db.execute(
            "CREATE TABLE reservations "
            "(id INTEGER PRIMARY KEY, business_ref TEXT NOT NULL, request_key TEXT NOT NULL)"
        )
        db.commit()

    class Reservations(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            pass

        def do_POST(self):
            payload = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            key = self.headers["Idempotency-Key"]
            attempts.append((key, payload))
            business_ref = json.loads(payload)["business_ref"]
            with closing(sqlite3.connect(database)) as db:
                db.execute("PRAGMA synchronous=FULL")
                row = db.execute("SELECT id FROM reservations WHERE request_key = ?", (key,)).fetchone()
                if row is None or behavior == "always_insert":
                    reply = db.execute(
                        "INSERT INTO reservations(business_ref, request_key) VALUES (?, ?)",
                        (business_ref, key),
                    ).lastrowid
                else:
                    reply = row[0] + (1 if behavior == "wrong_reply" else 0)
                db.commit()
            body = json.dumps({"id": reply}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    with HTTPServer(("127.0.0.1", 0), Reservations) as server:
        thread = Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02})
        thread.start()
        try:
            yield server.server_port
        finally:
            server.shutdown()
            thread.join()


def control(sock_path, command):
    with socket.socket(socket.AF_UNIX) as sock:
        sock.settimeout(4)
        sock.connect(str(sock_path))
        sock.sendall((command + "\n").encode())
        with sock.makefile("rb") as stream:
            reply = stream.readline().strip()
        if reply != b"ok":
            raise RuntimeError(f"hydo-world rejected {command!r}: {reply!r}")


def submit(port, timeout):
    with closing(HTTPConnection("127.0.0.1", port, timeout=timeout)) as client:
        client.request("POST", "/reservations", body=PAYLOAD, headers={
            "Idempotency-Key": KEY, "Content-Type": "application/json",
        })
        response = client.getresponse()
        if response.status != 200:
            raise RuntimeError(f"unexpected HTTP {response.status}")
        return json.loads(response.read())["id"]


@contextmanager
def proxy(binary, work, upstream, caches_replies):
    with socket.socket() as available_port:
        available_port.bind(("127.0.0.1", 0))
        port = available_port.getsockname()[1]
    control_path = work / "world.sock"
    config = {
        "log": str(work / "world.log"), "sock": str(control_path), "fakes": [],
        "proxies": [{
            "name": "reservation", "addr": "127.0.0.1", "port": port,
            "to": f"127.0.0.1:{upstream}", "protocol": "http",
            "idempotency": "header:Idempotency-Key",
            "routes": [{"name": "reserve", "method": "POST", "path": "/reservations",
                        "idempotent": caches_replies}],
        }],
    }
    config_path = work / "world.json"
    config_path.write_text(json.dumps(config))
    with subprocess.Popen([str(binary), "serve", str(config_path)]) as child:
        try:
            deadline = time.monotonic() + 8
            while not control_path.exists():
                if child.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError("hydo-world failed to start")
                time.sleep(0.02)
            yield port, control_path
        finally:
            child.terminate()
            try:
                child.wait(timeout=3)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()


def run_case(binary, behavior, lose_reply, cache_reply):
    with TemporaryDirectory(prefix="reservation-") as directory:
        work = Path(directory).resolve()
        database = work / "data.sqlite"
        attempts = []
        before = []
        with service(database, behavior, attempts) as upstream:
            with proxy(binary, work, upstream, cache_reply) as (port, sock):
                if lose_reply:
                    control(sock, "on 1 reservation.reserve@0-1:drop,effect=yes")
                try:
                    reply = submit(port, 1 if lose_reply else 5)
                except (TimeoutError, RemoteDisconnected, ConnectionResetError):
                    if not lose_reply:
                        raise
                    before = read_ids(database)
                    control(sock, "off 1")
                    reply = submit(port, 5)
                after = read_ids(database)
        if len(before) != 1 or attempts != [(KEY, PAYLOAD), (KEY, PAYLOAD)]:
            verdict = "NOT EXERCISED"
        elif len(after) != 1:
            verdict = "DUPLICATE"
        elif before != after or reply != before[0]:
            verdict = "WRONG REPLY"
        else:
            verdict = "PASS"
        return len(attempts), before, after, reply, verdict


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("hydo_world", type=Path)
    binary = parser.parse_args().hydo_world.resolve(strict=True)
    cases = [
        ("correct", True, False, (2, [1], [1], 1, "PASS")),
        ("always_insert", True, False, (2, [1], [1, 2], 2, "DUPLICATE")),
        ("wrong_reply", True, False, (2, [1], [1], 2, "WRONG REPLY")),
        ("always_insert", True, True, (1, [1], [1], 1, "NOT EXERCISED")),
        ("correct", False, False, (1, [], [1], 1, "NOT EXERCISED")),
    ]
    for trial in range(1, 4):
        for behavior, loss, cache, expected in cases:
            actual = run_case(binary, behavior, loss, cache)
            print(f"{trial} {behavior} loss={loss} proxy_cache={cache}: {actual}", flush=True)
            if actual != expected:
                raise SystemExit(f"expected {expected}, observed {actual}")


if __name__ == "__main__":
    main()
