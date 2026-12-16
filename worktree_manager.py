#!/usr/bin/env python3
"""Multi-Desk (Git worktree) discovery and management for CLS ID Hub.

Discovers Desk 1 (main checkout) and persistent worktrees (such as Desk 2 under
~/worktrees/tools-course-id) via `git worktree list --porcelain`, persists the
active Desk in state.json, and safely creates or removes persistent desks under
~/worktrees/ without ever disturbing Desk 1's uncommitted changes.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import threading
import time
from pathlib import Path
from typing import Any

APP_DIR = Path(__file__).resolve().parent
STATE_FILE = APP_DIR / "state.json"
DEFAULT_REPO_DIR = Path(
    os.environ.get(
        "COURSE_REVIEW_REPO",
        "/usr/local/google/home/jafitzgerald/Partner enablement github",
    )
).resolve()
WORKTREES_HOME = (Path.home() / "worktrees").resolve()

_STATE_LOCK = threading.Lock()
_DESKS_CACHE_LOCK = threading.Lock()
_DESKS_CACHE: dict[str, tuple[float, list[dict[str, Any]]]] = {}
_DESKS_CACHE_TTL = 5.0
SAFE_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$")


def invalidate_desks_cache() -> None:
    with _DESKS_CACHE_LOCK:
        _DESKS_CACHE.clear()


def _load_state() -> dict[str, Any]:
    if not STATE_FILE.is_file():
        return {}
    try:
        data = json.loads(STATE_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _save_state(data: dict[str, Any]) -> None:
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = STATE_FILE.parent / f".state.json.tmp-{os.getpid()}-{threading.get_ident()}"
    try:
        with tmp.open("w", encoding="utf-8", newline="") as fh:
            json.dump(data, fh, indent=2, ensure_ascii=False)
            fh.write("\n")
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, STATE_FILE)
    finally:
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass


def _parse_porcelain_worktrees(repo_dir: Path) -> list[dict[str, str]]:
    if not (repo_dir / ".git").exists():
        return []
    proc = subprocess.run(
        ["git", "-C", str(repo_dir), "worktree", "list", "--porcelain"],
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    if proc.returncode != 0:
        return []

    entries: list[dict[str, str]] = []
    cur: dict[str, str] = {}
    for raw_line in (proc.stdout or "").splitlines():
        line = raw_line.strip()
        if not line:
            if cur.get("path"):
                entries.append(cur)
            cur = {}
            continue
        if line.startswith("worktree "):
            cur["path"] = line[len("worktree "):].strip()
        elif line.startswith("HEAD "):
            cur["head"] = line[len("HEAD "):].strip()
        elif line.startswith("branch "):
            ref = line[len("branch "):].strip()
            cur["branch"] = ref[len("refs/heads/"):] if ref.startswith("refs/heads/") else ref
        elif line == "detached":
            cur["detached"] = "1"
        elif line == "bare":
            cur["bare"] = "1"
    if cur.get("path"):
        entries.append(cur)
    return entries


def _git_dirty_info(wt_path: Path) -> tuple[int, int, list[str]]:
    proc = subprocess.run(
        ["git", "-C", str(wt_path), "status", "--porcelain"],
        capture_output=True,
        text=True,
        timeout=10,
        check=False,
    )
    if proc.returncode != 0:
        return 0, 0, []
    modified = 0
    untracked = 0
    dirty_codes: set[str] = set()
    for line in (proc.stdout or "").splitlines():
        if not line.strip():
            continue
        if line.startswith("??"):
            untracked += 1
        else:
            modified += 1
        rel = line[3:].strip()
        if " -> " in rel:
            rel = rel.split(" -> ", 1)[1].strip()
        rel = rel.strip('"')
        parts = rel.split("/")
        if len(parts) >= 3 and parts[0] == "course_content" and parts[1] == "paths":
            if parts[2] and not parts[2].startswith("."):
                dirty_codes.add(f"path--{parts[2]}")
        elif len(parts) >= 2 and parts[0] == "course_content":
            code = parts[1]
            if code and code not in ("docs", "paths", "reference-assets", "__pycache__") and not code.startswith("."):
                dirty_codes.add(code)
    return modified, untracked, sorted(dirty_codes)


def _git_dirty_counts(wt_path: Path) -> tuple[int, int]:
    mod_cnt, untracked_cnt, _ = _git_dirty_info(wt_path)
    return mod_cnt, untracked_cnt


def _discover_course_codes(wt_path: Path) -> list[str]:
    cc = wt_path / "course_content"
    if not cc.is_dir():
        return []
    codes: list[str] = []
    for child in sorted(cc.iterdir()):
        if child.is_dir() and child.name not in ("docs", "paths", "reference-assets", "__pycache__") and not child.name.startswith("."):
            if any(child.glob("*.html")):
                codes.append(child.name)
    paths_dir = cc / "paths"
    if paths_dir.is_dir():
        for child in sorted(paths_dir.iterdir()):
            if child.is_dir() and not child.name.startswith("."):
                if any(child.glob("*.html")):
                    codes.append(f"path--{child.name}")
    return codes


def list_desks(base_repo: Path | None = None, *, include_temp: bool = False, include_dirty: bool = True, force: bool = False) -> list[dict[str, Any]]:
    """List persistent editable Git desks (Desk 1 = main checkout, Desk 2+ = ~/worktrees/...)."""
    main_repo = (base_repo or DEFAULT_REPO_DIR).resolve()
    cache_key = f"{main_repo}|{int(include_temp)}|{int(include_dirty)}"
    if not force:
        with _DESKS_CACHE_LOCK:
            cached = _DESKS_CACHE.get(cache_key)
            if cached and (time.monotonic() - cached[0]) < _DESKS_CACHE_TTL:
                return [dict(d) for d in cached[1]]

    raw = _parse_porcelain_worktrees(main_repo)
    if not raw:
        raw = [{"path": str(main_repo), "head": "", "branch": ""}]

    with _STATE_LOCK:
        saved_active = str(_load_state().get("active_desk_path") or "").strip()

    # Keep Desk 1 first, then sort persistent worktrees cleanly by folder name
    main_entries: list[dict[str, str]] = []
    other_entries: list[dict[str, str]] = []
    for item in raw:
        p = Path(item["path"]).resolve()
        if item.get("bare") == "1" or not p.is_dir():
            continue
        if not include_temp and str(p).startswith("/tmp/review-"):
            continue
        if p == main_repo:
            main_entries.append(item)
        else:
            other_entries.append(item)

    other_entries.sort(key=lambda e: Path(e["path"]).name.lower())
    ordered = main_entries + other_entries

    desks: list[dict[str, Any]] = []
    for idx, item in enumerate(ordered, start=1):
        p = Path(item["path"]).resolve()
        is_main = p == main_repo
        branch = item.get("branch") or ("detached" if item.get("detached") else "")
        head = item.get("head") or ""
        mod_cnt, untracked_cnt, dirty_courses = _git_dirty_info(p) if include_dirty else (0, 0, [])
        courses = _discover_course_codes(p)
        folder_name = p.name
        short_branch = branch or (head[:8] if head else "detached")
        label = f"Desk {idx}: Main ({short_branch})" if is_main else f"Desk {idx}: {folder_name}"
        short_label = f"Desk {idx} ({'Main' if is_main else folder_name})"
        can_remove = (not is_main) and str(p).startswith(str(WORKTREES_HOME) + os.sep)

        desks.append(
            {
                "id": f"desk-{idx}",
                "desk_number": idx,
                "label": label,
                "short_label": short_label,
                "folder_name": folder_name,
                "path": str(p),
                "branch": branch,
                "commit_sha": head,
                "short_sha": head[:8],
                "is_main": is_main,
                "is_active": str(p) == saved_active,
                "modified_count": mod_cnt,
                "untracked_count": untracked_cnt,
                "dirty_count": mod_cnt + untracked_cnt,
                "course_codes": courses,
                "dirty_course_codes": dirty_courses,
                "can_remove": can_remove,
            }
        )

    # Ensure exactly 1 desk is marked active (default to Desk 1 if saved path is missing)
    if desks and not any(d["is_active"] for d in desks):
        desks[0]["is_active"] = True

    with _DESKS_CACHE_LOCK:
        _DESKS_CACHE[cache_key] = (time.monotonic(), [dict(d) for d in desks])

    return desks


def get_active_desk_path(base_repo: Path | None = None) -> Path:
    """Return the currently selected active Desk Path, falling back to Desk 1."""
    main_repo = (base_repo or DEFAULT_REPO_DIR).resolve()
    with _STATE_LOCK:
        saved = str(_load_state().get("active_desk_path") or "").strip()
    if saved:
        cand = Path(saved).resolve()
        if cand.is_dir() and (cand / ".git").exists():
            return cand
    return main_repo


def get_active_desk(base_repo: Path | None = None) -> dict[str, Any]:
    desks = list_desks(base_repo)
    for d in desks:
        if d["is_active"]:
            return d
    return desks[0] if desks else {
        "id": "desk-1",
        "desk_number": 1,
        "label": "Desk 1: Main",
        "short_label": "Desk 1 (Main)",
        "path": str((base_repo or DEFAULT_REPO_DIR).resolve()),
        "branch": "",
        "is_main": True,
        "is_active": True,
        "dirty_count": 0,
        "course_codes": [],
        "can_remove": False,
    }


def select_desk(path_or_id: str, base_repo: Path | None = None) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Switch the active Desk in state.json without running git checkout on any desk."""
    key = (path_or_id or "").strip()
    desks = list_desks(base_repo)
    target = next((d for d in desks if d["id"] == key or d["path"] == key), None)
    if target is None:
        raise ValueError(f"Desk not found: {path_or_id}")
    with _STATE_LOCK:
        st = _load_state()
        st["active_desk_path"] = target["path"]
        _save_state(st)
    invalidate_desks_cache()
    refreshed = list_desks(base_repo, force=True)
    active = next((d for d in refreshed if d["is_active"]), refreshed[0])
    return active, refreshed


def find_desk_for_course(course_code: str, base_repo: Path | None = None) -> dict[str, Any] | None:
    """Find a persistent Desk containing course_content/<course_code> (prefers non-main dedicated desks first)."""
    desks = list_desks(base_repo, include_dirty=False)
    # Prefer dedicated Desk 2+ over Desk 1 when the course lives there
    non_main = [d for d in desks if not d["is_main"] and course_code in (d.get("course_codes") or [])]
    if non_main:
        return non_main[0]
    for d in desks:
        if course_code in (d.get("course_codes") or []):
            return d
    return None


def create_desk(
    branch_name: str,
    *,
    folder_name: str = "",
    create_new_branch: bool = False,
    start_point: str = "origin/main",
    base_repo: Path | None = None,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Create a new persistent Git worktree under ~/worktrees/<folder_name> without disturbing Desk 1."""
    main_repo = (base_repo or DEFAULT_REPO_DIR).resolve()
    branch = (branch_name or "").strip()
    if branch.startswith("origin/"):
        branch = branch[len("origin/"):]
    if not branch or not SAFE_NAME_RE.fullmatch(branch) or ".." in branch:
        raise ValueError(f"Invalid branch name: {branch_name!r}")

    raw_folder = (folder_name or branch.replace("/", "-")).strip()
    safe_folder = re.sub(r"[^A-Za-z0-9._-]", "-", raw_folder).strip(".-")
    if not safe_folder:
        raise ValueError("Invalid folder name for new desk.")

    WORKTREES_HOME.mkdir(parents=True, exist_ok=True)
    target_dir = (WORKTREES_HOME / safe_folder).resolve()
    if target_dir.parent != WORKTREES_HOME:
        raise ValueError("Desk folder must live directly under ~/worktrees/.")
    if target_dir.exists():
        raise ValueError(f"Desk folder already exists: {target_dir}")

    if create_new_branch:
        sp = (start_point or "origin/main").strip()
        cmd = ["git", "-C", str(main_repo), "worktree", "add", "-b", branch, str(target_dir), sp]
    else:
        # Check if local branch exists
        has_local = (
            subprocess.run(
                ["git", "-C", str(main_repo), "show-ref", "--verify", "--quiet", f"refs/heads/{branch}"],
                check=False,
                timeout=10,
            ).returncode
            == 0
        )
        if has_local:
            cmd = ["git", "-C", str(main_repo), "worktree", "add", str(target_dir), branch]
        else:
            # Fetch remote branch read-only and create tracking branch in the new desk
            subprocess.run(
                ["git", "-C", str(main_repo), "fetch", "--no-tags", "origin", f"refs/heads/{branch}:refs/remotes/origin/{branch}"],
                capture_output=True,
                text=True,
                timeout=45,
                check=False,
            )
            cmd = ["git", "-C", str(main_repo), "worktree", "add", "--track", "-b", branch, str(target_dir), f"origin/{branch}"]

    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60, check=False)
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "").strip()
        raise RuntimeError(f"Could not create desk at {target_dir}: {err}")

    invalidate_desks_cache()
    desks = list_desks(main_repo, force=True)
    created = next((d for d in desks if d["path"] == str(target_dir)), None)
    if created is None:
        raise RuntimeError("Desk was created on disk but did not appear in git worktree list.")
    return created, desks


def remove_desk(path_or_id: str, base_repo: Path | None = None) -> list[dict[str, Any]]:
    """Safely remove a clean persistent desk under ~/worktrees/. Never removes Desk 1 or dirty desks."""
    main_repo = (base_repo or DEFAULT_REPO_DIR).resolve()
    desks = list_desks(main_repo)
    target = next((d for d in desks if d["id"] == path_or_id or d["path"] == path_or_id), None)
    if target is None:
        raise ValueError(f"Desk not found: {path_or_id}")
    if target["is_main"]:
        raise ValueError("Desk 1 (your main checkout) cannot be removed.")
    if not target["can_remove"]:
        raise ValueError("Only desks inside ~/worktrees/ can be removed from CLS ID Hub.")
    if target["dirty_count"] > 0:
        raise ValueError(
            f"{target['short_label']} has {target['dirty_count']} uncommitted file(s). Commit or discard them before removing this desk."
        )

    proc = subprocess.run(
        ["git", "-C", str(main_repo), "worktree", "remove", target["path"]],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "").strip()
        raise RuntimeError(f"Could not remove desk: {err}")

    subprocess.run(["git", "-C", str(main_repo), "worktree", "prune"], capture_output=True, timeout=15, check=False)

    if target["is_active"]:
        with _STATE_LOCK:
            st = _load_state()
            st["active_desk_path"] = str(main_repo)
            _save_state(st)

    invalidate_desks_cache()
    return list_desks(main_repo, force=True)
