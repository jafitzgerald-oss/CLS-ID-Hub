#!/usr/bin/env python3
"""Manage login and boot auto-start layers for CLS ID Hub.

Coordinates four complementary layers so http://127.0.0.1:8780/ is always
available in the background when the user logs in (without opening a tab):

1. systemd --user service (`course-review-hub.service`) + user linger
2. Desktop login autostart (`~/.config/autostart/course-review-hub.desktop`)
3. Shell login fallback (`~/.profile` marked block)
4. Jetski SessionStart hook (`~/.gemini/config/hooks.json`)
"""

from __future__ import annotations

import datetime as dt
import getpass
import json
import os
import re
import socket
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

APP_DIR = Path(__file__).resolve().parent
SERVER_PY = APP_DIR / "server.py"
ENSURE_PY = APP_DIR / "ensure_running.py"
LOG_FILE = APP_DIR / "server.log"
STATUS_CACHE_FILE = APP_DIR / ".autostart_status.json"

DEFAULT_HOST = os.environ.get("COURSE_REVIEW_HOST", "127.0.0.1")
DEFAULT_PORT = int(os.environ.get("COURSE_REVIEW_PORT", "8780"))
SERVICE_NAME = "course-review-hub.service"
JETSKI_HOOK_KEY = "course-review-hub-autostart"

PROFILE_BEGIN = "# >>> course-review-hub-autostart >>>"
PROFILE_END = "# <<< course-review-hub-autostart <<<"

PYTHON_BIN = "/usr/bin/python3" if Path("/usr/bin/python3").exists() else sys.executable


def _home_dir() -> Path:
    return Path.home()


def systemd_unit_path() -> Path:
    return _home_dir() / ".config" / "systemd" / "user" / SERVICE_NAME


def desktop_autostart_path() -> Path:
    return _home_dir() / ".config" / "autostart" / "course-review-hub.desktop"


def profile_path() -> Path:
    return _home_dir() / ".profile"


def jetski_hooks_path() -> Path:
    return _home_dir() / ".gemini" / "config" / "hooks.json"


def _atomic_write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.parent / f".{path.name}.crh-tmp-{os.getpid()}"
    try:
        with tmp.open("w", encoding="utf-8", newline="\n") as fh:
            fh.write(text)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, path)
    finally:
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass


def _run_cmd(args: list[str], timeout: float = 3.0) -> tuple[int, str, str]:
    try:
        res = subprocess.run(
            args,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
        return res.returncode, (res.stdout or "").strip(), (res.stderr or "").strip()
    except (OSError, subprocess.SubprocessError) as exc:
        return 127, "", str(exc)


def is_port_listening(host: str = DEFAULT_HOST, port: int = DEFAULT_PORT, timeout: float = 0.2) -> bool:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def render_systemd_unit() -> str:
    return (
        "[Unit]\n"
        "Description=CLS ID Hub (local course preview web app)\n"
        "After=network.target\n"
        "\n"
        "[Service]\n"
        "Type=simple\n"
        f"WorkingDirectory={APP_DIR}\n"
        f"ExecStart={PYTHON_BIN} {SERVER_PY}\n"
        "Restart=always\n"
        "RestartSec=2\n"
        f"StandardOutput=append:{LOG_FILE}\n"
        f"StandardError=append:{LOG_FILE}\n"
        "\n"
        "[Install]\n"
        "WantedBy=default.target\n"
    )


def render_desktop_entry() -> str:
    return (
        "[Desktop Entry]\n"
        "Type=Application\n"
        "Version=1.0\n"
        "Name=CLS ID Hub\n"
        f"Comment=Ensure local CLS ID Hub server ({DEFAULT_HOST}:{DEFAULT_PORT}) is running on login\n"
        f"Exec={PYTHON_BIN} {ENSURE_PY} --quiet\n"
        "Terminal=false\n"
        "Hidden=false\n"
        "NoDisplay=true\n"
        "X-GNOME-Autostart-enabled=true\n"
    )


def render_profile_block() -> str:
    return (
        f"{PROFILE_BEGIN}\n"
        f'if [ -x "{PYTHON_BIN}" ] && [ -f "{ENSURE_PY}" ]; then\n'
        f'    ("{PYTHON_BIN}" "{ENSURE_PY}" --quiet >/dev/null 2>&1 &)\n'
        "fi\n"
        f"{PROFILE_END}\n"
    )


def _current_username() -> str:
    return os.environ.get("USER") or getpass.getuser()


def _inspect_systemd() -> dict[str, Any]:
    unit_file = systemd_unit_path()
    rc_bus, _, bus_err = _run_cmd(["systemctl", "--user", "show-environment"], timeout=2.0)
    bus_ok = rc_bus == 0
    if not bus_ok:
        return {
            "id": "systemd",
            "label": "systemd user service",
            "description": "Starts on machine boot and restarts automatically if stopped.",
            "path": str(unit_file),
            "available": False,
            "enabled": False,
            "active": False,
            "linger": "unknown",
            "main_pid": 0,
            "started_at": "",
            "status_text": "Unavailable in current session",
            "detail": bus_err or "User systemd bus not reachable",
        }

    rc_en, out_en, _ = _run_cmd(["systemctl", "--user", "is-enabled", SERVICE_NAME], timeout=2.0)
    is_enabled = rc_en == 0 and out_en in ("enabled", "enabled-runtime", "static")

    rc_act, out_act, _ = _run_cmd(["systemctl", "--user", "is-active", SERVICE_NAME], timeout=2.0)
    is_active = rc_act == 0 and out_act == "active"

    main_pid = 0
    started_at = ""
    rc_show, out_show, _ = _run_cmd(
        ["systemctl", "--user", "show", SERVICE_NAME, "-p", "MainPID", "-p", "ActiveEnterTimestamp"],
        timeout=2.0,
    )
    if rc_show == 0:
        for line in out_show.splitlines():
            if line.startswith("MainPID="):
                try:
                    main_pid = int(line.split("=", 1)[1].strip())
                except ValueError:
                    main_pid = 0
            elif line.startswith("ActiveEnterTimestamp="):
                started_at = line.split("=", 1)[1].strip()

    user = _current_username()
    rc_linger, out_linger, _ = _run_cmd(
        ["loginctl", "show-user", user, "-p", "Linger", "--value"],
        timeout=2.0,
    )
    linger = out_linger.lower() if rc_linger == 0 and out_linger else "unknown"

    if is_enabled and is_active:
        status_text = "Active (linger on)" if linger == "yes" else "Active"
    elif is_enabled:
        status_text = "Enabled (stopped)"
    else:
        status_text = "Off"

    detail_parts = [f"Service: {out_en or 'not-found'}"]
    if linger in ("yes", "no"):
        detail_parts.append(f"Linger: {linger}")
    if started_at and is_active:
        detail_parts.append(f"Since {started_at}")

    return {
        "id": "systemd",
        "label": "systemd user service",
        "description": "Starts on boot and auto-restarts in the background.",
        "path": str(unit_file),
        "available": True,
        "enabled": is_enabled,
        "active": is_active,
        "linger": linger,
        "main_pid": main_pid,
        "started_at": started_at,
        "status_text": status_text,
        "detail": " · ".join(detail_parts),
    }


def _inspect_desktop_autostart() -> dict[str, Any]:
    path = desktop_autostart_path()
    enabled = False
    detail = "Not installed"
    try:
        if path.is_file():
            content = path.read_text(encoding="utf-8", errors="replace")
            hidden_match = re.search(r"^\s*Hidden\s*=\s*true\s*$", content, re.I | re.M)
            gnome_off = re.search(r"^\s*X-GNOME-Autostart-enabled\s*=\s*false\s*$", content, re.I | re.M)
            has_exec = str(ENSURE_PY) in content or str(SERVER_PY) in content
            enabled = has_exec and not hidden_match and not gnome_off
            detail = "Installed (~/.config/autostart)" if enabled else "Present but disabled"
    except OSError as exc:
        return {
            "id": "desktop",
            "label": "Desktop login autostart",
            "description": "Runs when you sign into your Cloudtop desktop session.",
            "path": str(path),
            "available": False,
            "enabled": False,
            "status_text": "Unavailable",
            "detail": str(exc),
        }

    return {
        "id": "desktop",
        "label": "Desktop login autostart",
        "description": "Runs when you sign into your Cloudtop desktop session.",
        "path": str(path),
        "available": True,
        "enabled": enabled,
        "status_text": "Active" if enabled else "Off",
        "detail": detail,
    }


def _inspect_profile_hook() -> dict[str, Any]:
    path = profile_path()
    enabled = False
    detail = "Not configured in ~/.profile"
    try:
        if path.is_file():
            text = path.read_text(encoding="utf-8", errors="replace")
            enabled = PROFILE_BEGIN in text and PROFILE_END in text and str(ENSURE_PY) in text
            if enabled:
                detail = "Configured in ~/.profile (non-blocking)"
    except OSError as exc:
        return {
            "id": "profile",
            "label": "Shell login fallback",
            "description": "Checks the server when you open a login shell or SSH session.",
            "path": str(path),
            "available": False,
            "enabled": False,
            "status_text": "Unavailable",
            "detail": str(exc),
        }

    return {
        "id": "profile",
        "label": "Shell login fallback",
        "description": "Checks the server when you open a login shell or SSH session.",
        "path": str(path),
        "available": True,
        "enabled": enabled,
        "status_text": "Active" if enabled else "Off",
        "detail": detail,
    }


def _inspect_jetski_hook() -> dict[str, Any]:
    path = jetski_hooks_path()
    enabled = False
    detail = "Not configured in ~/.gemini/config/hooks.json"
    try:
        if path.is_file():
            raw = path.read_text(encoding="utf-8", errors="replace").strip()
            data = json.loads(raw) if raw else {}
            entry = data.get(JETSKI_HOOK_KEY) if isinstance(data, dict) else None
            if isinstance(entry, dict):
                flag = entry.get("enabled", True) is not False
                handlers = entry.get("SessionStart")
                has_cmd = isinstance(handlers, list) and any(
                    isinstance(h, dict) and str(ENSURE_PY) in str(h.get("command") or "")
                    for h in handlers
                )
                enabled = flag and has_cmd
                if enabled:
                    detail = "Active in ~/.gemini/config/hooks.json"
                elif has_cmd:
                    detail = "Disabled in ~/.gemini/config/hooks.json"
    except (OSError, json.JSONDecodeError) as exc:
        return {
            "id": "jetski_hook",
            "label": "Jetski SessionStart hook",
            "description": "Verifies the server whenever you start a new Jetski chat.",
            "path": str(path),
            "available": False,
            "enabled": False,
            "status_text": "Unavailable",
            "detail": str(exc),
        }

    return {
        "id": "jetski_hook",
        "label": "Jetski SessionStart hook",
        "description": "Verifies the server whenever you start a new Jetski chat.",
        "path": str(path),
        "available": True,
        "enabled": enabled,
        "status_text": "Active" if enabled else "Off",
        "detail": detail,
    }


def _write_cache(payload: dict[str, Any]) -> None:
    try:
        snap = dict(payload)
        snap["cached"] = True
        _atomic_write_text(STATUS_CACHE_FILE, json.dumps(snap, indent=2) + "\n")
    except OSError:
        pass


def _read_cache() -> dict[str, Any] | None:
    try:
        if STATUS_CACHE_FILE.is_file():
            data = json.loads(STATUS_CACHE_FILE.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
    except (OSError, json.JSONDecodeError):
        pass
    return None


def _can_write_path(path: Path) -> bool:
    try:
        probe = path if path.exists() else path.parent
        while not probe.exists() and probe != probe.parent:
            probe = probe.parent
        return os.access(probe, os.W_OK)
    except OSError:
        return False


def get_status(*, sidecar_mode: bool = False) -> dict[str, Any]:
    layers = [
        _inspect_systemd(),
        _inspect_desktop_autostart(),
        _inspect_profile_hook(),
        _inspect_jetski_hook(),
    ]
    systemd_layer = layers[0]
    standalone_listening = is_port_listening(DEFAULT_HOST, DEFAULT_PORT)

    # Detect whether this process is inside a restricted sandbox (e.g. Jetski sidecar)
    can_modify = (
        systemd_layer["available"]
        and _can_write_path(desktop_autostart_path())
        and _can_write_path(profile_path())
        and _can_write_path(jetski_hooks_path())
    )

    if sidecar_mode and not can_modify:
        cached = _read_cache()
        if cached:
            result = dict(cached)
            result["sidecar_mode"] = True
            result["can_modify"] = False
            result["from_cache"] = True
            result["standalone_url"] = f"http://{DEFAULT_HOST}:{DEFAULT_PORT}/"
            if standalone_listening:
                result["server_running"] = True
            return result

    enabled_count = sum(1 for item in layers if item.get("enabled"))
    total_count = len(layers)
    all_enabled = enabled_count == total_count
    any_enabled = enabled_count > 0

    if all_enabled:
        overall_state = "on"
        summary = f"Auto-start is on ({enabled_count} of {total_count} layers active)"
    elif any_enabled:
        overall_state = "partial"
        summary = f"Partially configured ({enabled_count} of {total_count} layers active)"
    else:
        overall_state = "off"
        summary = "Auto-start on login is off"

    payload: dict[str, Any] = {
        "ok": True,
        "enabled": all_enabled,
        "any_enabled": any_enabled,
        "all_enabled": all_enabled,
        "overall_state": overall_state,
        "enabled_count": enabled_count,
        "total_count": total_count,
        "summary": summary,
        "server_running": standalone_listening or bool(systemd_layer.get("active")),
        "standalone_url": f"http://{DEFAULT_HOST}:{DEFAULT_PORT}/",
        "host": DEFAULT_HOST,
        "port": DEFAULT_PORT,
        "main_pid": systemd_layer.get("main_pid") or 0,
        "started_at": systemd_layer.get("started_at") or "",
        "sidecar_mode": sidecar_mode,
        "can_modify": can_modify,
        "from_cache": False,
        "checked_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "layers": layers,
    }

    if can_modify:
        _write_cache(payload)

    return payload


def _set_systemd(enabled: bool) -> list[str]:
    errors: list[str] = []
    unit_file = systemd_unit_path()

    rc_bus, _, bus_err = _run_cmd(["systemctl", "--user", "show-environment"], timeout=2.0)
    if rc_bus != 0:
        errors.append(f"systemd user bus unavailable: {bus_err or 'cannot connect'}")
        return errors

    if enabled:
        try:
            _atomic_write_text(unit_file, render_systemd_unit())
        except OSError as exc:
            errors.append(f"Could not write {unit_file}: {exc}")
            return errors

        rc_reload, _, err_reload = _run_cmd(["systemctl", "--user", "daemon-reload"], timeout=4.0)
        if rc_reload != 0:
            errors.append(f"daemon-reload failed: {err_reload}")

        rc_en, _, err_en = _run_cmd(["systemctl", "--user", "enable", SERVICE_NAME], timeout=4.0)
        if rc_en != 0:
            errors.append(f"Could not enable {SERVICE_NAME}: {err_en}")

        # Enable user linger so systemd --user starts at boot even before interactive login
        _run_cmd(["loginctl", "enable-linger", _current_username()], timeout=4.0)

        # Start service if not active and nothing is already holding the port
        rc_act, out_act, _ = _run_cmd(["systemctl", "--user", "is-active", SERVICE_NAME], timeout=2.0)
        if not (rc_act == 0 and out_act == "active") and not is_port_listening(DEFAULT_HOST, DEFAULT_PORT):
            rc_start, _, err_start = _run_cmd(["systemctl", "--user", "start", SERVICE_NAME], timeout=4.0)
            if rc_start != 0:
                errors.append(f"Could not start {SERVICE_NAME}: {err_start}")
    else:
        # Disable for future logins/boots without killing the active HTTP response (--now omitted intentionally)
        if unit_file.exists():
            rc_dis, _, err_dis = _run_cmd(["systemctl", "--user", "disable", SERVICE_NAME], timeout=4.0)
            if rc_dis != 0 and "not loaded" not in err_dis.lower() and "no such file" not in err_dis.lower():
                errors.append(f"Could not disable {SERVICE_NAME}: {err_dis}")

    return errors


def _set_desktop_autostart(enabled: bool) -> list[str]:
    path = desktop_autostart_path()
    try:
        if enabled:
            _atomic_write_text(path, render_desktop_entry())
        else:
            if path.exists():
                path.unlink()
        return []
    except OSError as exc:
        return [f"Desktop autostart update failed ({path}): {exc}"]


def _strip_profile_block(text: str) -> str:
    pattern = re.compile(
        r"\n?" + re.escape(PROFILE_BEGIN) + r".*?" + re.escape(PROFILE_END) + r"\n?",
        re.S,
    )
    cleaned = pattern.sub("\n", text)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.rstrip("\n") + "\n" if cleaned.strip() else ""


def _set_profile_hook(enabled: bool) -> list[str]:
    path = profile_path()
    try:
        existing = path.read_text(encoding="utf-8", errors="replace") if path.is_file() else ""
        stripped = _strip_profile_block(existing)
        if enabled:
            block = render_profile_block()
            if stripped:
                updated = stripped.rstrip("\n") + "\n\n" + block
            else:
                updated = block
            _atomic_write_text(path, updated)
        else:
            if path.is_file() and (PROFILE_BEGIN in existing or PROFILE_END in existing):
                _atomic_write_text(path, stripped)
        return []
    except OSError as exc:
        return [f"Shell login ~/.profile update failed: {exc}"]


def _set_jetski_hook(enabled: bool) -> list[str]:
    path = jetski_hooks_path()
    try:
        data: dict[str, Any] = {}
        if path.is_file():
            raw = path.read_text(encoding="utf-8", errors="replace").strip()
            if raw:
                parsed = json.loads(raw)
                if not isinstance(parsed, dict):
                    return [f"Existing {path} is not a JSON object; skipped to avoid overwriting."]
                data = parsed

        if enabled:
            data[JETSKI_HOOK_KEY] = {
                "enabled": True,
                "SessionStart": [
                    {
                        "type": "command",
                        "command": f"{PYTHON_BIN} {ENSURE_PY}",
                        "timeout": 5,
                    }
                ],
            }
            _atomic_write_text(path, json.dumps(data, indent=2) + "\n")
        else:
            if JETSKI_HOOK_KEY in data:
                data.pop(JETSKI_HOOK_KEY, None)
                _atomic_write_text(path, json.dumps(data, indent=2) + "\n")
        return []
    except (OSError, json.JSONDecodeError) as exc:
        return [f"Jetski hooks.json update failed ({path}): {exc}"]


def set_enabled(enabled: bool, *, sidecar_mode: bool = False) -> dict[str, Any]:
    errors: list[str] = []
    errors.extend(_set_systemd(enabled))
    errors.extend(_set_desktop_autostart(enabled))
    errors.extend(_set_profile_hook(enabled))
    errors.extend(_set_jetski_hook(enabled))

    status = get_status(sidecar_mode=sidecar_mode)
    status["errors"] = errors
    status["ok"] = len(errors) == 0
    if errors:
        status["message"] = "; ".join(errors)
    elif enabled:
        status["message"] = "Auto-start on login enabled across all 4 startup layers."
    else:
        status["message"] = "Auto-start on login turned off. The current session stays running until closed."
    return status


def ensure_standalone_running(*, sidecar_mode: bool = False) -> dict[str, Any]:
    started_now = False
    if not is_port_listening(DEFAULT_HOST, DEFAULT_PORT):
        _run_cmd([PYTHON_BIN, str(ENSURE_PY), "--quiet"], timeout=5.0)
        for _ in range(20):
            if is_port_listening(DEFAULT_HOST, DEFAULT_PORT, timeout=0.15):
                started_now = True
                break
            time.sleep(0.1)

    status = get_status(sidecar_mode=sidecar_mode)
    status["started_now"] = started_now
    status["message"] = (
        f"Started standalone server at {status['standalone_url']}"
        if started_now
        else (
            f"Server is healthy at {status['standalone_url']}"
            if status.get("server_running")
            else f"Could not reach {status['standalone_url']}"
        )
    )
    return status


def main(argv: list[str]) -> int:
    cmd = argv[1] if len(argv) > 1 else "status"
    if cmd == "status":
        res = get_status()
    elif cmd == "enable":
        res = set_enabled(True)
    elif cmd == "disable":
        res = set_enabled(False)
    elif cmd == "ensure":
        res = ensure_standalone_running()
    else:
        sys.stderr.write("Usage: autostart_manager.py [status|enable|disable|ensure]\n")
        return 2

    sys.stdout.write(json.dumps(res, indent=2) + "\n")
    return 0 if res.get("ok", True) else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
