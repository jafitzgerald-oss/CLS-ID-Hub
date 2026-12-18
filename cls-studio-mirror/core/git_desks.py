"""Safe Git Worktree (Desk) and Branch Downloader manager for CLS Studio.

Desk 1 (Partner enablement github) is strictly read-only. Downloading remote
branches or starting new course branches always creates an isolated Git worktree
under ~/worktrees/ so Desk 1 is never modified or checked out.
"""

from __future__ import annotations

import re
import subprocess
from pathlib import Path
from typing import Any

from core import config, db

SAFE_BRANCH_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._/-]{0,110}$")
SAFE_SLUG_RE = re.compile(r"[^a-zA-Z0-9._-]+")


def _run_git(args: list[str], cwd: Path, timeout: int = 20) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", "-C", str(cwd), *args],
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )


def _slugify_desk(name: str) -> str:
    cleaned = name.replace("origin/", "").replace("/", "-")
    cleaned = SAFE_SLUG_RE.sub("-", cleaned).strip("-._").lower()
    return cleaned[:64] or "desk-branch"


def _parse_porcelain_worktrees(repo_dir: Path) -> list[dict[str, str]]:
    if not (repo_dir / ".git").exists():
        return []
    proc = _run_git(["worktree", "list", "--porcelain"], repo_dir)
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
            cur["detached"] = "true"
    if cur.get("path"):
        entries.append(cur)
    return entries


def _git_dirty_summary(desk_path: Path) -> dict[str, Any]:
    proc = _run_git(["status", "--porcelain=v1"], desk_path, timeout=10)
    if proc.returncode != 0:
        return {"modified_count": 0, "untracked_count": 0, "files": []}
    files: list[dict[str, str]] = []
    modified = 0
    untracked = 0
    for line in (proc.stdout or "").splitlines():
        if not line.strip():
            continue
        code = line[:2]
        rel = line[3:].strip().strip('"')
        if code == "??":
            untracked += 1
        else:
            modified += 1
        files.append({"status": code.strip() or "M", "path": rel})
    return {
        "modified_count": modified,
        "untracked_count": untracked,
        "total_changed": modified + untracked,
        "files": files[:200],
    }


def list_desks(repo_dir: Path | None = None) -> list[dict[str, Any]]:
    base_repo = (repo_dir or config.DEFAULT_REPO_DIR).resolve()
    raw = _parse_porcelain_worktrees(base_repo)
    desks: list[dict[str, Any]] = []
    for idx, entry in enumerate(raw):
        p = Path(entry["path"]).resolve()
        protected = config.is_protected_path(p)
        branch = entry.get("branch") or ("detached" if entry.get("detached") else "unknown")
        slug = "desk-1" if protected else f"desk-{_slugify_desk(p.name)}"
        dirty = _git_dirty_summary(p)
        course_root = p / "course_content"
        course_count = 0
        if course_root.is_dir():
            course_count = sum(
                1
                for child in course_root.iterdir()
                if child.is_dir() and not child.name.startswith(".") and child.name not in {"paths", "for_upload_to_storage", "docs"}
            )
        desks.append(
            {
                "id": slug,
                "label": f"Desk 1: {branch} (Read-only)" if protected else f"Desk {idx + 1}: {branch}",
                "short_name": p.name,
                "path": str(p),
                "branch": branch,
                "head": entry.get("head", "")[:10],
                "is_protected": protected,
                "is_sandbox": False,
                "writable": not protected,
                "course_count": course_count,
                "dirty": dirty,
            }
        )

    # Append isolated local-only Sandbox Desk when present
    if (config.SANDBOX_DIR / ".git").exists():
        sp = config.SANDBOX_DIR.resolve()
        s_head = (_run_git(["rev-parse", "--short", "HEAD"], sp).stdout or "").strip()
        s_branch = (_run_git(["rev-parse", "--abbrev-ref", "HEAD"], sp).stdout or "sandbox/playground").strip()
        s_dirty = _git_dirty_summary(sp)
        s_root = sp / "course_content"
        s_count = 0
        if s_root.is_dir():
            s_count = sum(
                1
                for child in s_root.iterdir()
                if child.is_dir() and not child.name.startswith(".") and child.name not in {"paths", "for_upload_to_storage", "docs"}
            )
        desks.insert(
            0,
            {
                "id": "desk-sandbox",
                "label": "Sandbox Desk (Local playground)",
                "short_name": "sandbox",
                "path": str(sp),
                "branch": s_branch,
                "head": s_head,
                "is_protected": False,
                "is_sandbox": True,
                "writable": True,
                "course_count": s_count,
                "dirty": s_dirty,
            },
        )
    return desks


def resolve_desk(desk_id: str | None = None, *, require_writable: bool = False, repo_dir: Path | None = None) -> dict[str, Any]:
    desks = list_desks(repo_dir)
    if not desks:
        raise FileNotFoundError("No Git worktrees were discovered.")

    target: dict[str, Any] | None = None
    if desk_id:
        for d in desks:
            if d["id"] == desk_id or d["branch"] == desk_id:
                target = d
                break
    else:
        saved = db.get_setting("active_desk_id", "")
        if saved:
            for d in desks:
                if d["id"] == saved:
                    target = d
                    break
        if not target:
            # Prefer first writable desk over read-only Desk 1.
            writable = [d for d in desks if d["writable"]]
            target = writable[0] if writable else desks[0]

    if not target:
        raise KeyError(f"Desk not found: {desk_id}")
    if require_writable and not target["writable"]:
        raise PermissionError(
            "Desk 1 (Partner enablement github) is strictly read-only. "
            "Select an isolated worktree Desk or download a branch first."
        )
    return target


def list_branches(repo_dir: Path | None = None, *, fetch: bool = False) -> dict[str, Any]:
    base_repo = (repo_dir or config.DEFAULT_REPO_DIR).resolve()
    fetch_status = {"attempted": fetch, "ok": True, "message": ""}
    if fetch:
        proc_fetch = _run_git(["fetch", "--prune", "origin"], base_repo, timeout=30)
        fetch_status["ok"] = proc_fetch.returncode == 0
        fetch_status["message"] = (proc_fetch.stderr or proc_fetch.stdout or "").strip()

    desks = list_desks(base_repo)
    checked_out = {d["branch"]: d["id"] for d in desks}

    def _collect(ref_prefix: str, is_remote: bool) -> list[dict[str, Any]]:
        proc = _run_git(
            [
                "for-each-ref",
                "--sort=-committerdate",
                "--format=%(refname:short)|%(objectname:short)|%(committerdate:iso8601)|%(authorname)|%(subject)",
                ref_prefix,
            ],
            base_repo,
        )
        if proc.returncode != 0:
            return []
        items: list[dict[str, Any]] = []
        for line in (proc.stdout or "").splitlines():
            parts = line.split("|", 4)
            if len(parts) < 5:
                continue
            ref, sha, date_iso, author, subject = parts
            if ref.endswith("/HEAD") or ref == "origin":
                continue
            short = ref[len("origin/"):] if is_remote and ref.startswith("origin/") else ref
            items.append(
                {
                    "ref": ref,
                    "name": short,
                    "sha": sha,
                    "date": date_iso,
                    "author": author,
                    "subject": subject,
                    "is_remote": is_remote,
                    "checked_out_desk": checked_out.get(short, ""),
                }
            )
        return items

    local_branches = _collect("refs/heads", False)
    remote_branches = _collect("refs/remotes/origin", True)
    return {
        "fetch": fetch_status,
        "local": local_branches[:120],
        "remote": remote_branches[:150],
    }


def create_desk_from_branch(
    branch_ref: str,
    *,
    new_branch_name: str = "",
    folder_name: str = "",
    repo_dir: Path | None = None,
) -> dict[str, Any]:
    """Download/check out a branch or create a new feature branch in an isolated ~/worktrees/ Desk."""
    base_repo = (repo_dir or config.DEFAULT_REPO_DIR).resolve()
    ref = branch_ref.strip()
    if not ref or not SAFE_BRANCH_RE.match(ref):
        raise ValueError("Provide a valid branch or ref name.")

    new_br = new_branch_name.strip()
    if new_br and not SAFE_BRANCH_RE.match(new_br):
        raise ValueError("Provide a valid new branch name (letters, digits, '.', '_', '-', '/').")
    if new_br in config.PROTECTED_BRANCHES:
        raise ValueError(f"Branch name '{new_br}' is protected.")

    short_target = new_br or (ref[len("origin/"):] if ref.startswith("origin/") else ref)
    slug = _slugify_desk(folder_name.strip() or short_target)
    worktrees_dir = config.WORKTREES_HOME
    worktrees_dir.mkdir(parents=True, exist_ok=True)
    target_dir = (worktrees_dir / slug).resolve()
    config.assert_writable_path(target_dir)

    if target_dir.exists():
        raise FileExistsError(f"Worktree folder already exists: {target_dir}")

    # Check if local branch already exists when downloading an origin/* branch.
    local_exists = (
        _run_git(["show-ref", "--verify", "--quiet", f"refs/heads/{short_target}"], base_repo).returncode == 0
    )

    if new_br:
        cmd = ["worktree", "add", "-b", new_br, str(target_dir), ref]
    elif ref.startswith("origin/") and not local_exists:
        cmd = ["worktree", "add", "--track", "-b", short_target, str(target_dir), ref]
    elif local_exists:
        cmd = ["worktree", "add", str(target_dir), short_target]
    else:
        cmd = ["worktree", "add", str(target_dir), ref]

    proc = _run_git(cmd, base_repo, timeout=45)
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "Failed to create worktree.").strip()
        raise RuntimeError(err)

    desk_id = f"desk-{_slugify_desk(target_dir.name)}"
    db.set_setting("active_desk_id", desk_id)
    db.log_activity(
        "branch_downloaded",
        f"Created isolated Desk '{target_dir.name}' on branch '{short_target}' from '{ref}'.",
    )
    return resolve_desk(desk_id, repo_dir=base_repo)


def remove_desk(desk_id: str, *, force: bool = False, repo_dir: Path | None = None) -> dict[str, Any]:
    if desk_id == "desk-sandbox":
        raise PermissionError("Use Reset Sandbox instead of removing the Sandbox Desk.")
    base_repo = (repo_dir or config.DEFAULT_REPO_DIR).resolve()
    desk = resolve_desk(desk_id, require_writable=True, repo_dir=base_repo)
    target_path = Path(desk["path"]).resolve()
    config.assert_writable_path(target_path)

    args = ["worktree", "remove"]
    if force:
        args.append("--force")
    args.append(str(target_path))

    proc = _run_git(args, base_repo, timeout=30)
    if proc.returncode != 0:
        raise RuntimeError((proc.stderr or proc.stdout or "Could not remove worktree.").strip())

    db.log_activity("desk_removed", f"Removed isolated Desk '{desk['id']}' ({desk['branch']}).")
    return {"removed": True, "desk_id": desk["id"], "branch": desk["branch"]}


def get_course_git_diff(desk_id: str, course_code: str, filename: str = "") -> dict[str, Any]:
    desk = resolve_desk(desk_id)
    desk_path = Path(desk["path"])
    rel_scope = f"course_content/{course_code}"
    if filename:
        rel_scope = f"{rel_scope}/{filename}"

    status_proc = _run_git(["status", "--porcelain=v1", "--", rel_scope], desk_path)
    diff_proc = _run_git(["diff", "--unified=3", "--", rel_scope], desk_path, timeout=20)
    stat_proc = _run_git(["diff", "--stat", "--", rel_scope], desk_path, timeout=15)

    files: list[dict[str, str]] = []
    for line in (status_proc.stdout or "").splitlines():
        if not line.strip():
            continue
        files.append({"status": line[:2].strip() or "M", "path": line[3:].strip().strip('"')})

    raw_diff = diff_proc.stdout or ""
    truncated = False
    if len(raw_diff) > 120_000:
        raw_diff = raw_diff[:120_000] + "\n... (diff truncated at 120 KB) ..."
        truncated = True

    return {
        "desk_id": desk["id"],
        "branch": desk["branch"],
        "writable": desk["writable"],
        "scope": rel_scope,
        "files": files,
        "stat": (stat_proc.stdout or "").strip(),
        "diff": raw_diff,
        "truncated": truncated,
    }


def commit_course_changes(
    desk_id: str,
    course_code: str,
    message: str,
    files: list[str] | None = None,
) -> dict[str, Any]:
    desk = resolve_desk(desk_id, require_writable=True)
    if desk["branch"] in config.PROTECTED_BRANCHES:
        raise PermissionError(f"Cannot commit directly to protected branch '{desk['branch']}'.")

    commit_msg = message.strip()
    if len(commit_msg) < 4:
        raise ValueError("Enter a clear commit message (at least 4 characters).")

    desk_path = Path(desk["path"]).resolve()
    config.assert_writable_path(desk_path)

    course_prefix = f"course_content/{course_code}/"
    if files:
        scoped = [f for f in files if f.startswith(course_prefix) and "for_upload_to_storage" not in f]
        if not scoped:
            raise ValueError(f"No valid files selected under {course_prefix}.")
        add_proc = _run_git(["add", "--", *scoped], desk_path)
    else:
        add_proc = _run_git(["add", "--", f"course_content/{course_code}"], desk_path)

    if add_proc.returncode != 0:
        raise RuntimeError((add_proc.stderr or add_proc.stdout or "git add failed.").strip())

    # Never stage upload bundles.
    _run_git(["reset", "--", f"course_content/{course_code}/for_upload_to_storage"], desk_path)

    commit_proc = _run_git(["commit", "-m", commit_msg], desk_path)
    if commit_proc.returncode != 0:
        raise RuntimeError((commit_proc.stderr or commit_proc.stdout or "git commit failed.").strip())

    sha_proc = _run_git(["rev-parse", "--short", "HEAD"], desk_path)
    sha = (sha_proc.stdout or "").strip()
    db.log_activity("git_commit", f"Committed {course_code} on {desk['branch']} ({sha}): {commit_msg}", course_code=course_code)
    return {
        "committed": True,
        "sha": sha,
        "branch": desk["branch"],
        "message": commit_msg,
        "output": (commit_proc.stdout or "").strip(),
    }
