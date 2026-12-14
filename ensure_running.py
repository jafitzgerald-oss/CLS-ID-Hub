#!/usr/bin/env python3
"""Ensure CLS ID Hub is running on 127.0.0.1:8780.

Designed to be safe both as a standalone helper and as a Jetski SessionStart
hook (fast <50ms check when already running; always outputs valid JSON `{}`).
"""

from __future__ import annotations

import os
import socket
import subprocess
import sys
import time
from pathlib import Path

APP_DIR = Path(__file__).resolve().parent
SERVER_PY = APP_DIR / "server.py"
LOG_FILE = APP_DIR / "server.log"
HOST = os.environ.get("COURSE_REVIEW_HOST", "127.0.0.1")
PORT = int(os.environ.get("COURSE_REVIEW_PORT", "8780"))


def is_listening(host: str, port: int, timeout: float = 0.15) -> bool:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def start_server() -> None:
    # Prefer systemd --user service if available on this host
    try:
        res = subprocess.run(
            ["systemctl", "--user", "start", "course-review-hub.service"],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=2,
            check=False,
        )
        if res.returncode == 0:
            for _ in range(10):
                if is_listening(HOST, PORT, timeout=0.1):
                    return
                time.sleep(0.05)
    except Exception:
        pass

    # Fallback: launch detached background process
    try:
        log_fh = open(LOG_FILE, "a", encoding="utf-8")
        subprocess.Popen(
            [sys.executable, str(SERVER_PY)],
            cwd=str(APP_DIR),
            stdin=subprocess.DEVNULL,
            stdout=log_fh,
            stderr=log_fh,
            start_new_session=True,
            close_fds=True,
        )
        log_fh.close()
    except Exception:
        pass


def main() -> None:
    # Consume stdin if invoked as a Jetski hook so the pipe closes cleanly
    if not sys.stdin.isatty():
        try:
            sys.stdin.read()
        except Exception:
            pass

    if not is_listening(HOST, PORT):
        start_server()

    if "--quiet" not in sys.argv:
        sys.stdout.write("{}\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
