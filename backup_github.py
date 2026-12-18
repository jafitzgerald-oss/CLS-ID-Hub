#!/usr/bin/env python3
"""GitHub backup manager for CLS ID Hub.

Keeps a local Git repository in ~/course-review-app (including synced Jetski
extension files under jetski-plugin/, CLS Studio under cls-studio-mirror/,
personal Jetski config under jetski-config-mirror/, plus reviews/ and
state.json, excluding runtime logs and caches), pushes backups to a private
GitHub repository, and manages a daily systemd --user backup timer.
"""

from __future__ import annotations

import datetime as dt
import json
import os
import re
import shutil
import subprocess
import sys
import threading
from pathlib import Path
from typing import Any

APP_DIR = Path(__file__).resolve().parent
PLUGIN_MIRROR_DIR = APP_DIR / "jetski-plugin"
CLS_STUDIO_MIRROR_DIR = APP_DIR / "cls-studio-mirror"
JETSKI_CONFIG_MIRROR_DIR = APP_DIR / "jetski-config-mirror"
GITIGNORE_PATH = APP_DIR / ".gitignore"
STATUS_CACHE_FILE = APP_DIR / ".backup_status.json"
LOG_FILE = APP_DIR / "server.log"

CLS_STUDIO_SKIP_DIRS = frozenset({".git", "__pycache__", "sandbox", "node_modules", ".venv"})
JETSKI_CONFIG_ALLOWLIST = ("rules", "agents", "skills", "projects", "skills.json")

DEFAULT_REMOTE_URL = os.environ.get(
    "CLS_HUB_BACKUP_REMOTE",
    "git@github.com:jafitzgerald-oss/cls-id-hub.git",
)
DEFAULT_BRANCH = os.environ.get("CLS_HUB_BACKUP_BRANCH", "main")
TIMER_NAME = "cls-id-hub-backup.timer"
SERVICE_NAME = "cls-id-hub-backup.service"
PYTHON_BIN = "/usr/bin/python3" if Path("/usr/bin/python3").exists() else sys.executable

GITIGNORE_CONTENT = (
    "# Runtime logs, Python bytecode, status caches, and atomic temp files\n"
    "server.log\n"
    "*.log\n"
    "__pycache__/\n"
    "*.py[cod]\n"
    ".autostart_status.json\n"
    ".backup_status.json\n"
    ".*.crh-tmp-*\n"
    ".DS_Store\n"
)

_BACKUP_LOCK = threading.Lock()


def _home_dir() -> Path:
    return Path.home()


def plugin_source_dir() -> Path:
    return _home_dir() / ".gemini" / "config" / "plugins" / "course-review-hub"


def cls_studio_source_dir() -> Path:
    return _home_dir() / "cls-studio"


def jetski_config_source_dir() -> Path:
    return _home_dir() / ".gemini" / "config"


def systemd_user_dir() -> Path:
    return _home_dir() / ".config" / "systemd" / "user"


def timer_unit_path() -> Path:
    return systemd_user_dir() / TIMER_NAME


def service_unit_path() -> Path:
    return systemd_user_dir() / SERVICE_NAME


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


def _run_cmd(
    args: list[str],
    *,
    timeout: float = 15.0,
    env: dict[str, str] | None = None,
) -> tuple[int, str, str]:
    try:
        res = subprocess.run(
            args,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=timeout,
            env=env,
            check=False,
        )
        return res.returncode, (res.stdout or "").strip(), (res.stderr or "").strip()
    except (OSError, subprocess.SubprocessError) as exc:
        return 127, "", str(exc)


def _run_git(args: list[str], *, timeout: float = 20.0) -> tuple[int, str, str]:
    env = dict(os.environ)
    env["GIT_TERMINAL_PROMPT"] = "0"
    if not env.get("GIT_SSH_COMMAND"):
        env["GIT_SSH_COMMAND"] = "ssh -o BatchMode=yes -o ConnectTimeout=10"
    return _run_cmd(["git", "-C", str(APP_DIR), *args], timeout=timeout, env=env)


def parse_remote_info(remote_url: str) -> dict[str, str]:
    url = (remote_url or "").strip()
    owner = ""
    repo = ""
    m_ssh = re.match(r"^git@github\.com:([^/]+)/([^/]+?)(?:\.git)?$", url)
    m_https = re.match(r"^https?://github\.com/([^/]+)/([^/]+?)(?:\.git)?/?$", url)
    m = m_ssh or m_https
    if m:
        owner, repo = m.group(1), m.group(2)
    web_url = f"https://github.com/{owner}/{repo}" if owner and repo else ""
    create_url = (
        f"https://github.com/new?name={repo}&visibility=private"
        if repo
        else "https://github.com/new"
    )
    slug = f"{owner}/{repo}" if owner and repo else url
    return {
        "remote_url": url,
        "owner": owner,
        "repo": repo,
        "slug": slug,
        "web_url": web_url,
        "create_repo_url": create_url,
    }


def render_backup_service_unit() -> str:
    return (
        "[Unit]\n"
        "Description=CLS ID Hub daily GitHub backup\n"
        "After=network-online.target\n"
        "\n"
        "[Service]\n"
        "Type=oneshot\n"
        f"WorkingDirectory={APP_DIR}\n"
        f"ExecStart={PYTHON_BIN} {APP_DIR / 'backup_github.py'} run --scheduled\n"
        f"StandardOutput=append:{LOG_FILE}\n"
        f"StandardError=append:{LOG_FILE}\n"
    )


def render_backup_timer_unit() -> str:
    return (
        "[Unit]\n"
        "Description=Daily GitHub backup timer for CLS ID Hub\n"
        "\n"
        "[Timer]\n"
        "OnCalendar=*-*-* 18:00:00\n"
        "RandomizedDelaySec=120\n"
        "Persistent=true\n"
        f"Unit={SERVICE_NAME}\n"
        "\n"
        "[Install]\n"
        "WantedBy=timers.target\n"
    )


def sync_jetski_plugin_mirror() -> dict[str, Any]:
    """Mirror ~/.gemini/config/plugins/course-review-hub into jetski-plugin/ for backup."""
    src = plugin_source_dir()
    if not src.is_dir():
        return {"synced": False, "reason": "Plugin directory not readable in current environment", "copied": 0}

    copied = 0
    expected_rel: set[Path] = set()
    PLUGIN_MIRROR_DIR.mkdir(parents=True, exist_ok=True)

    try:
        for item in sorted(src.rglob("*")):
            if any(part == "__pycache__" for part in item.parts) or item.name == ".DS_Store":
                continue
            rel = item.relative_to(src)
            dest = PLUGIN_MIRROR_DIR / rel
            if item.is_dir():
                dest.mkdir(parents=True, exist_ok=True)
                continue
            expected_rel.add(rel)
            dest.parent.mkdir(parents=True, exist_ok=True)
            src_bytes = item.read_bytes()
            if not dest.is_file() or dest.read_bytes() != src_bytes:
                dest.write_bytes(src_bytes)
                copied += 1

        # Remove stale files that no longer exist in source plugin dir
        for existing in sorted(PLUGIN_MIRROR_DIR.rglob("*"), reverse=True):
            rel = existing.relative_to(PLUGIN_MIRROR_DIR)
            if existing.is_file() and rel not in expected_rel:
                existing.unlink()
            elif existing.is_dir():
                try:
                    existing.rmdir()
                except OSError:
                    pass
        return {"synced": True, "copied": copied}
    except OSError as exc:
        return {"synced": False, "reason": str(exc), "copied": copied}


def _prune_mirror_dir(mirror_dir: Path, expected_rel: set[Path]) -> int:
    removed = 0
    for existing in sorted(mirror_dir.rglob("*"), reverse=True):
        rel = existing.relative_to(mirror_dir)
        if existing.is_symlink() or (existing.is_file() and rel not in expected_rel):
            existing.unlink()
            removed += 1
        elif existing.is_dir():
            try:
                existing.rmdir()
            except OSError:
                pass
    return removed


def sync_cls_studio_mirror() -> dict[str, Any]:
    """Mirror ~/cls-studio (excluding regenerable sandbox/ and caches) into cls-studio-mirror/."""
    src = cls_studio_source_dir()
    if not src.is_dir():
        return {"synced": False, "reason": "CLS Studio directory not readable in current environment", "copied": 0}

    copied = 0
    expected_rel: set[Path] = set()
    CLS_STUDIO_MIRROR_DIR.mkdir(parents=True, exist_ok=True)

    try:
        for cur, dirs, files in os.walk(src, followlinks=False):
            cur_p = Path(cur)
            dirs[:] = sorted(
                d for d in dirs
                if d not in CLS_STUDIO_SKIP_DIRS and not (cur_p / d).is_symlink()
            )
            for fn in sorted(files):
                if fn == ".DS_Store" or fn.endswith((".pyc", ".pyo", ".log")):
                    continue
                item = cur_p / fn
                if item.is_symlink() or not item.is_file():
                    continue
                rel = item.relative_to(src)
                expected_rel.add(rel)
                dest = CLS_STUDIO_MIRROR_DIR / rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                src_bytes = item.read_bytes()
                if not dest.is_file() or dest.read_bytes() != src_bytes:
                    dest.write_bytes(src_bytes)
                    copied += 1

        removed = _prune_mirror_dir(CLS_STUDIO_MIRROR_DIR, expected_rel)
        return {"synced": True, "copied": copied, "removed": removed, "files": len(expected_rel)}
    except OSError as exc:
        return {"synced": False, "reason": str(exc), "copied": copied}


def sync_jetski_config_mirror() -> dict[str, Any]:
    """Mirror allowlisted personal ~/.gemini/config items (never following symlinks)."""
    src = jetski_config_source_dir()
    if not src.is_dir():
        return {"synced": False, "reason": "Jetski config directory not readable in current environment", "copied": 0}

    copied = 0
    expected_rel: set[Path] = set()
    symlinks: dict[str, str] = {}
    JETSKI_CONFIG_MIRROR_DIR.mkdir(parents=True, exist_ok=True)

    try:
        for entry_name in JETSKI_CONFIG_ALLOWLIST:
            entry = src / entry_name
            if not entry.exists() and not entry.is_symlink():
                continue
            if entry.is_symlink():
                symlinks[entry_name] = os.readlink(entry)
                continue
            if entry.is_file():
                rel = Path(entry_name)
                expected_rel.add(rel)
                dest = JETSKI_CONFIG_MIRROR_DIR / rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                src_bytes = entry.read_bytes()
                if not dest.is_file() or dest.read_bytes() != src_bytes:
                    dest.write_bytes(src_bytes)
                    copied += 1
                continue
            if entry.is_dir():
                for cur, dirs, files in os.walk(entry, followlinks=False):
                    cur_p = Path(cur)
                    keep_dirs: list[str] = []
                    for d in sorted(dirs):
                        dp = cur_p / d
                        if dp.is_symlink():
                            symlinks[str(dp.relative_to(src))] = os.readlink(dp)
                        elif d not in (".git", "__pycache__", "node_modules", ".venv"):
                            keep_dirs.append(d)
                    dirs[:] = keep_dirs
                    for fn in sorted(files):
                        if fn == ".DS_Store" or fn.endswith((".pyc", ".pyo", ".log")):
                            continue
                        fp = cur_p / fn
                        rel = fp.relative_to(src)
                        if fp.is_symlink():
                            symlinks[str(rel)] = os.readlink(fp)
                            continue
                        if not fp.is_file():
                            continue
                        expected_rel.add(rel)
                        dest = JETSKI_CONFIG_MIRROR_DIR / rel
                        dest.parent.mkdir(parents=True, exist_ok=True)
                        src_bytes = fp.read_bytes()
                        if not dest.is_file() or dest.read_bytes() != src_bytes:
                            dest.write_bytes(src_bytes)
                            copied += 1

        manifest_rel = Path("symlinks.json")
        manifest_bytes = (json.dumps(dict(sorted(symlinks.items())), indent=2) + "\n").encode("utf-8")
        expected_rel.add(manifest_rel)
        manifest_dest = JETSKI_CONFIG_MIRROR_DIR / manifest_rel
        if not manifest_dest.is_file() or manifest_dest.read_bytes() != manifest_bytes:
            manifest_dest.write_bytes(manifest_bytes)
            copied += 1

        removed = _prune_mirror_dir(JETSKI_CONFIG_MIRROR_DIR, expected_rel)
        return {
            "synced": True,
            "copied": copied,
            "removed": removed,
            "files": len(expected_rel),
            "symlinks_recorded": len(symlinks),
        }
    except OSError as exc:
        return {"synced": False, "reason": str(exc), "copied": copied}


def ensure_repo(remote_url: str = DEFAULT_REMOTE_URL) -> dict[str, Any]:
    """Initialize Git repository, .gitignore, and origin remote if missing."""
    errors: list[str] = []
    if not GITIGNORE_PATH.is_file():
        try:
            _atomic_write_text(GITIGNORE_PATH, GITIGNORE_CONTENT)
        except OSError as exc:
            errors.append(f"Could not write .gitignore: {exc}")

    if not (APP_DIR / ".git").is_dir():
        rc, _, err = _run_git(["init", "-b", DEFAULT_BRANCH])
        if rc != 0:
            # Fallback for older Git versions without -b
            rc2, _, err2 = _run_git(["init"])
            if rc2 != 0:
                errors.append(f"git init failed: {err2 or err}")
                return {"ok": False, "errors": errors}
            _run_git(["symbolic-ref", "HEAD", f"refs/heads/{DEFAULT_BRANCH}"])

    rc_rem, out_rem, _ = _run_git(["remote", "get-url", "origin"])
    if rc_rem != 0 or not out_rem:
        rc_add, _, err_add = _run_git(["remote", "add", "origin", remote_url])
        if rc_add != 0:
            errors.append(f"git remote add origin failed: {err_add}")
    elif remote_url and out_rem != remote_url and os.environ.get("CLS_HUB_BACKUP_REMOTE"):
        _run_git(["remote", "set-url", "origin", remote_url])

    return {"ok": len(errors) == 0, "errors": errors}


def _inspect_timer() -> dict[str, Any]:
    rc_bus, _, bus_err = _run_cmd(["systemctl", "--user", "show-environment"], timeout=2.0)
    if rc_bus != 0:
        return {
            "available": False,
            "enabled": False,
            "active": False,
            "next_run": "",
            "last_trigger": "",
            "schedule": "Daily at 18:00 UTC",
            "status_text": "Unavailable in current session",
            "detail": bus_err or "User systemd bus not reachable",
        }

    rc_en, out_en, _ = _run_cmd(["systemctl", "--user", "is-enabled", TIMER_NAME], timeout=2.0)
    is_enabled = rc_en == 0 and out_en in ("enabled", "enabled-runtime", "static")

    rc_act, out_act, _ = _run_cmd(["systemctl", "--user", "is-active", TIMER_NAME], timeout=2.0)
    is_active = rc_act == 0 and out_act == "active"

    next_run = ""
    last_trigger = ""
    rc_show, out_show, _ = _run_cmd(
        ["systemctl", "--user", "show", TIMER_NAME, "-p", "NextElapseUSecRealtime", "-p", "LastTriggerUSec"],
        timeout=2.0,
    )
    if rc_show == 0:
        for line in out_show.splitlines():
            if line.startswith("NextElapseUSecRealtime="):
                val = line.split("=", 1)[1].strip()
                if val and val != "n/a":
                    next_run = val
            elif line.startswith("LastTriggerUSec="):
                val = line.split("=", 1)[1].strip()
                if val and val != "n/a":
                    last_trigger = val

    if is_enabled and is_active:
        status_text = "Daily at 18:00"
    elif is_enabled:
        status_text = "Enabled (inactive)"
    else:
        status_text = "Off"

    return {
        "available": True,
        "enabled": is_enabled,
        "active": is_active,
        "next_run": next_run,
        "last_trigger": last_trigger,
        "schedule": "Daily at 18:00 (catches up after boot)",
        "status_text": status_text,
        "detail": f"Next run: {next_run}" if next_run and is_active else "Daily timer is off",
    }


def set_timer_enabled(enabled: bool, *, sidecar_mode: bool = False) -> dict[str, Any]:
    errors: list[str] = []
    rc_bus, _, bus_err = _run_cmd(["systemctl", "--user", "show-environment"], timeout=2.0)
    if rc_bus != 0:
        errors.append(f"systemd user bus unavailable: {bus_err or 'cannot connect'}")
    elif enabled:
        try:
            _atomic_write_text(service_unit_path(), render_backup_service_unit())
            _atomic_write_text(timer_unit_path(), render_backup_timer_unit())
        except OSError as exc:
            errors.append(f"Could not write systemd backup units: {exc}")
        if not errors:
            rc_rel, _, err_rel = _run_cmd(["systemctl", "--user", "daemon-reload"], timeout=4.0)
            if rc_rel != 0:
                errors.append(f"daemon-reload failed: {err_rel}")
            rc_en, _, err_en = _run_cmd(["systemctl", "--user", "enable", "--now", TIMER_NAME], timeout=4.0)
            if rc_en != 0:
                errors.append(f"Could not enable {TIMER_NAME}: {err_en}")
    else:
        if timer_unit_path().exists():
            rc_dis, _, err_dis = _run_cmd(["systemctl", "--user", "disable", "--now", TIMER_NAME], timeout=4.0)
            if rc_dis != 0 and "not loaded" not in err_dis.lower() and "no such file" not in err_dis.lower():
                errors.append(f"Could not disable {TIMER_NAME}: {err_dis}")

    status = get_status(sidecar_mode=sidecar_mode)
    status["ok"] = len(errors) == 0
    status["errors"] = errors
    status["message"] = (
        "; ".join(errors)
        if errors
        else ("Daily GitHub backup timer enabled (18:00 daily)." if enabled else "Daily GitHub backup timer turned off.")
    )
    return status


def _read_cache() -> dict[str, Any] | None:
    try:
        if STATUS_CACHE_FILE.is_file():
            data = json.loads(STATUS_CACHE_FILE.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
    except (OSError, json.JSONDecodeError):
        pass
    return None


def _write_cache(payload: dict[str, Any]) -> None:
    try:
        snap = dict(payload)
        snap["cached"] = True
        _atomic_write_text(STATUS_CACHE_FILE, json.dumps(snap, indent=2) + "\n")
    except OSError:
        pass


def _load_last_run_meta() -> dict[str, Any]:
    cached = _read_cache() or {}
    meta = cached.get("last_run")
    return meta if isinstance(meta, dict) else {}


def _can_write_systemd() -> bool:
    try:
        d = systemd_user_dir()
        probe = d if d.exists() else d.parent
        while not probe.exists() and probe != probe.parent:
            probe = probe.parent
        return os.access(probe, os.W_OK)
    except OSError:
        return False


def get_status(*, sidecar_mode: bool = False) -> dict[str, Any]:
    timer = _inspect_timer()
    can_modify = timer["available"] and _can_write_systemd() and not sidecar_mode
    last_run = _load_last_run_meta()

    repo_initialized = (APP_DIR / ".git").is_dir()
    branch = DEFAULT_BRANCH
    remote_url = DEFAULT_REMOTE_URL
    pending_files = 0
    last_commit_sha = ""
    last_commit_at = ""
    last_commit_subject = ""
    unpushed_commits = 0
    has_upstream = False

    if repo_initialized:
        rc_b, out_b, _ = _run_git(["rev-parse", "--abbrev-ref", "HEAD"])
        if rc_b == 0 and out_b and out_b != "HEAD":
            branch = out_b

        rc_r, out_r, _ = _run_git(["remote", "get-url", "origin"])
        if rc_r == 0 and out_r:
            remote_url = out_r

        rc_st, out_st, _ = _run_git(["status", "--porcelain"])
        if rc_st == 0 and out_st:
            pending_files = len([ln for ln in out_st.splitlines() if ln.strip()])

        rc_log, out_log, _ = _run_git(["log", "-1", "--format=%h%x1f%cI%x1f%s"])
        if rc_log == 0 and out_log:
            parts = out_log.split("\x1f")
            if len(parts) >= 3:
                last_commit_sha, last_commit_at, last_commit_subject = parts[0], parts[1], parts[2]

        rc_up, out_up, _ = _run_git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"])
        if rc_up == 0 and out_up:
            has_upstream = True
            rc_cnt, out_cnt, _ = _run_git(["rev-list", "--count", f"{out_up}..HEAD"])
            if rc_cnt == 0 and out_cnt.isdigit():
                unpushed_commits = int(out_cnt)
        elif last_commit_sha:
            # Has local commit(s) but never pushed to origin yet
            rc_all, out_all, _ = _run_git(["rev-list", "--count", "HEAD"])
            if rc_all == 0 and out_all.isdigit():
                unpushed_commits = int(out_all)

    remote_info = parse_remote_info(remote_url)

    if sidecar_mode and not timer["available"]:
        cached = _read_cache()
        if cached:
            res = dict(cached)
            res["sidecar_mode"] = True
            res["can_modify"] = False
            res["from_cache"] = True
            res["pending_files"] = pending_files
            if last_commit_sha:
                res["last_commit_sha"] = last_commit_sha
                res["last_commit_at"] = last_commit_at
                res["last_commit_subject"] = last_commit_subject
            return res

    repo_missing = bool(last_run.get("repo_missing")) and not has_upstream
    last_error = (
        str(last_run.get("error") or "")
        if (last_run.get("ok") is False and (not has_upstream or unpushed_commits > 0))
        else ""
    )

    if not repo_initialized:
        overall_state = "setup"
        summary = "Backup repository not initialized yet"
    elif repo_missing:
        overall_state = "warn"
        summary = f"Create private repo {remote_info['slug']} on GitHub to push"
    elif last_error:
        overall_state = "warn"
        summary = "Last GitHub push failed — click Back up now to retry"
    elif pending_files > 0 or unpushed_commits > 0:
        overall_state = "pending"
        bits: list[str] = []
        if pending_files:
            bits.append(f"{pending_files} changed file{'s' if pending_files != 1 else ''}")
        if unpushed_commits:
            bits.append(f"{unpushed_commits} unpushed commit{'s' if unpushed_commits != 1 else ''}")
        summary = "Ready to back up (" + ", ".join(bits) + ")"
    elif has_upstream:
        overall_state = "ok"
        summary = f"Backed up to {remote_info['slug']}"
    else:
        overall_state = "pending"
        summary = f"Ready for initial push to {remote_info['slug']}"

    payload: dict[str, Any] = {
        "ok": True,
        "repo_initialized": repo_initialized,
        "branch": branch,
        "remote_url": remote_info["remote_url"],
        "remote_slug": remote_info["slug"],
        "remote_web_url": remote_info["web_url"],
        "create_repo_url": remote_info["create_repo_url"],
        "has_upstream": has_upstream,
        "pending_files": pending_files,
        "unpushed_commits": unpushed_commits,
        "last_commit_sha": last_commit_sha,
        "last_commit_at": last_commit_at,
        "last_commit_subject": last_commit_subject,
        "timer": timer,
        "timer_enabled": bool(timer.get("enabled")),
        "overall_state": overall_state,
        "summary": summary,
        "repo_missing": repo_missing,
        "last_error": last_error,
        "last_run": last_run,
        "sidecar_mode": sidecar_mode,
        "can_modify": can_modify,
        "from_cache": False,
        "checked_at": dt.datetime.now(dt.timezone.utc).isoformat(),
    }

    if not sidecar_mode:
        _write_cache(payload)

    return payload


def run_backup(
    *,
    scheduled: bool = False,
    commit_message: str = "",
    sidecar_mode: bool = False,
) -> dict[str, Any]:
    """Sync plugin mirror, commit any changes, and push to origin."""
    with _BACKUP_LOCK:
        now_iso = dt.datetime.now(dt.timezone.utc).isoformat()
        now_stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
        init_res = ensure_repo()
        if not init_res["ok"]:
            err = "; ".join(init_res["errors"])
            res = get_status(sidecar_mode=sidecar_mode)
            res["ok"] = False
            res["error"] = err
            res["message"] = err
            return res

        plugin_res = sync_jetski_plugin_mirror()
        cls_studio_res = sync_cls_studio_mirror()
        jetski_config_res = sync_jetski_config_mirror()

        # Stage all non-ignored files
        rc_add, _, err_add = _run_git(["add", "-A"])
        if rc_add != 0:
            res = get_status(sidecar_mode=sidecar_mode)
            res["ok"] = False
            res["error"] = f"git add failed: {err_add}"
            res["message"] = res["error"]
            return res

        # Commit only if there are staged changes
        rc_diff, _, _ = _run_git(["diff", "--cached", "--quiet"])
        committed = False
        if rc_diff != 0:
            rc_stat, out_stat, _ = _run_git(["diff", "--cached", "--name-only"])
            changed_count = len([ln for ln in out_stat.splitlines() if ln.strip()]) if rc_stat == 0 else 0
            if commit_message.strip():
                msg = commit_message.strip()
            else:
                prefix = "Scheduled backup" if scheduled else "Backup"
                msg = f"{prefix}: CLS ID Hub ({changed_count} file{'s' if changed_count != 1 else ''}, {now_stamp})"
            rc_ci, _, err_ci = _run_git(["commit", "-m", msg])
            if rc_ci != 0:
                res = get_status(sidecar_mode=sidecar_mode)
                res["ok"] = False
                res["error"] = f"git commit failed: {err_ci}"
                res["message"] = res["error"]
                return res
            committed = True

        # Check whether there is any commit to push
        rc_head, _, _ = _run_git(["rev-parse", "--verify", "HEAD"])
        if rc_head != 0:
            res = get_status(sidecar_mode=sidecar_mode)
            res["ok"] = True
            res["committed"] = False
            res["pushed"] = False
            res["message"] = "Nothing to commit yet."
            return res

        rc_b, branch, _ = _run_git(["rev-parse", "--abbrev-ref", "HEAD"])
        branch = branch if rc_b == 0 and branch and branch != "HEAD" else DEFAULT_BRANCH

        rc_push, out_push, err_push = _run_git(["push", "-u", "origin", branch], timeout=35.0)
        pushed = rc_push == 0
        push_err = (err_push or out_push or "").strip() if not pushed else ""
        repo_missing = bool(
            not pushed
            and re.search(r"repository not found|could not read from remote repository", push_err, re.I)
        )

        last_run = {
            "at": now_iso,
            "scheduled": scheduled,
            "ok": pushed,
            "committed": committed,
            "pushed": pushed,
            "plugin_synced": bool(plugin_res.get("synced")),
            "cls_studio_synced": bool(cls_studio_res.get("synced")),
            "jetski_config_synced": bool(jetski_config_res.get("synced")),
            "repo_missing": repo_missing,
            "error": push_err,
        }

        # Persist last_run into cache before building full status
        prev = _read_cache() or {}
        prev["last_run"] = last_run
        _write_cache(prev)

        status = get_status(sidecar_mode=sidecar_mode)
        status["last_run"] = last_run
        status["committed"] = committed
        status["pushed"] = pushed
        status["ok"] = pushed
        status["repo_missing"] = repo_missing

        if pushed:
            if committed:
                status["message"] = f"Backed up and pushed new changes to {status['remote_slug']}."
            else:
                status["message"] = f"Already up to date with {status['remote_slug']}."
        elif repo_missing:
            status["error"] = (
                f"Local snapshot committed, but GitHub repository {status['remote_slug']} does not exist yet. "
                "Create an empty private repository with that name on GitHub, then click Back up now."
            )
            status["message"] = status["error"]
        else:
            status["error"] = f"Local snapshot saved, but git push failed: {push_err}"
            status["message"] = status["error"]

        if not sidecar_mode:
            _write_cache(status)

        return status


def main(argv: list[str]) -> int:
    cmd = argv[1] if len(argv) > 1 else "status"
    scheduled = "--scheduled" in argv[2:]
    if cmd == "status":
        res = get_status()
    elif cmd == "init":
        init_res = ensure_repo()
        sync_jetski_plugin_mirror()
        sync_cls_studio_mirror()
        sync_jetski_config_mirror()
        res = get_status()
        res["init_errors"] = init_res["errors"]
        res["ok"] = init_res["ok"]
    elif cmd == "sync-only":
        res = {
            "ok": True,
            "plugin": sync_jetski_plugin_mirror(),
            "cls_studio": sync_cls_studio_mirror(),
            "jetski_config": sync_jetski_config_mirror(),
        }
        res["ok"] = all(bool(res[k].get("synced")) for k in ("plugin", "cls_studio", "jetski_config"))
    elif cmd == "run":
        res = run_backup(scheduled=scheduled)
    elif cmd == "enable-timer":
        res = set_timer_enabled(True)
    elif cmd == "disable-timer":
        res = set_timer_enabled(False)
    else:
        sys.stderr.write("Usage: backup_github.py [status|init|sync-only|run [--scheduled]|enable-timer|disable-timer]\n")
        return 2

    sys.stdout.write(json.dumps(res, indent=2) + "\n")
    return 0 if res.get("ok", True) else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
