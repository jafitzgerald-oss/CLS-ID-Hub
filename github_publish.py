#!/usr/bin/env python3
"""GitHub commit, branch push, and Pull Request readiness gate for CLS ID Hub.

Safely scopes Git commits to user-selected course files, pushes only to the
active feature branch (never overwriting protected base branches), and enforces
a strict PR readiness gate requiring zero open blocking issues:
  - Open Review Queue items
  - Pending Blueprint gap review items
  - Unresolved Google Doc sync conflicts

Open Job Tracker tasks linked to the course are surfaced as non-blocking
reminders so a "commit and push" task never blocks itself.
"""

from __future__ import annotations

import datetime as dt
import re
import subprocess
import threading
import urllib.parse
from pathlib import Path
from typing import Any

import blueprint_reviewer
import sync_engine
import work_tracker

PROTECTED_BRANCHES = {"main", "master", "HEAD"}
IGNORED_MD_FILES = {"gemini.md", "claude.md", "agents.md", "handoff.md", "readme.md"}
DRAFT_FILE_RE = re.compile(r"(_cls_draft|_id_diff|_blind_test|_id_demo)\.html$", re.I)
CONFLICT_MARKER_RE = re.compile(r"^(<{7}|={7}|>{7})(?:\s|$)", re.M)

_GDOCS_CONFLICT_LOCK = threading.Lock()
# course_code -> { md_filename: { "count": int, "tab_label": str, "doc_url": str, "checked_at": str, "summary": str } }
_GDOCS_CONFLICT_STATE: dict[str, dict[str, dict[str, Any]]] = {}


def record_gdocs_conflict_state(
    course_code: str,
    markdown_file: str,
    *,
    conflicts_count: int,
    tab_label: str = "",
    doc_url: str = "",
    summary: str = "",
) -> None:
    """Cache latest known live Google Docs conflict status for a course tab."""
    if not course_code or not markdown_file:
        return
    now = dt.datetime.now(tz=dt.timezone.utc).isoformat()
    with _GDOCS_CONFLICT_LOCK:
        per_course = _GDOCS_CONFLICT_STATE.setdefault(course_code, {})
        per_course[markdown_file] = {
            "count": max(0, int(conflicts_count)),
            "tab_label": tab_label or markdown_file,
            "doc_url": doc_url or "",
            "checked_at": now,
            "summary": summary or (
                f"{conflicts_count} sync conflict{'s' if conflicts_count != 1 else ''} detected in Google Docs."
                if conflicts_count > 0
                else ""
            ),
        }


def clear_gdocs_conflict_state(course_code: str, markdown_file: str) -> None:
    """Mark a course Markdown file as having zero live Google Docs conflicts."""
    record_gdocs_conflict_state(
        course_code,
        markdown_file,
        conflicts_count=0,
    )


def get_cached_gdocs_conflicts(course_code: str) -> dict[str, dict[str, Any]]:
    with _GDOCS_CONFLICT_LOCK:
        raw = _GDOCS_CONFLICT_STATE.get(course_code, {})
        return {k: dict(v) for k, v in raw.items()}


def parse_github_remote_url(remote_url: str) -> dict[str, str]:
    """Parse an SSH or HTTPS GitHub remote URL into owner, repo, and HTTPS web URL."""
    url = (remote_url or "").strip()
    if not url:
        return {"owner": "", "repo": "", "https_url": ""}

    patterns = (
        r"^git@github\.com:([^/\s]+)/([^/\s]+?)(?:\.git)?$",
        r"^ssh://git@github\.com/([^/\s]+)/([^/\s]+?)(?:\.git)?$",
        r"^https?://(?:[^@\s]+@)?github\.com/([^/\s]+)/([^/\s]+?)(?:\.git)?/?$",
    )
    for pat in patterns:
        m = re.match(pat, url, re.I)
        if m:
            owner = m.group(1)
            repo = m.group(2)
            return {
                "owner": owner,
                "repo": repo,
                "https_url": f"https://github.com/{owner}/{repo}",
            }
    return {"owner": "", "repo": "", "https_url": ""}


def build_github_pr_url(
    https_url: str,
    base_branch: str,
    head_branch: str,
    *,
    title: str = "",
    body: str = "",
) -> str:
    """Build GitHub's pre-filled New Pull Request compare URL."""
    if not https_url or not base_branch or not head_branch or base_branch == head_branch:
        return ""
    base_q = urllib.parse.quote(base_branch, safe="/")
    head_q = urllib.parse.quote(head_branch, safe="/")
    params: dict[str, str] = {"expand": "1"}
    if title.strip():
        params["title"] = title.strip()
    if body.strip():
        params["body"] = body.strip()
    return f"{https_url.rstrip('/')}/compare/{base_q}...{head_q}?{urllib.parse.urlencode(params)}"


def _run_git(repo_dir: Path, args: list[str], *, timeout: int = 20) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", "-C", str(repo_dir), *args],
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )


def _git_stdout(repo_dir: Path, args: list[str], *, timeout: int = 10) -> str:
    try:
        proc = _run_git(repo_dir, args, timeout=timeout)
        if proc.returncode == 0:
            return (proc.stdout or "").strip()
    except Exception:
        pass
    return ""


def parse_git_status_porcelain_z(repo_dir: Path) -> list[dict[str, Any]]:
    """Return structured file status rows using NUL-delimited `git status --porcelain=v1 -uall -z`."""
    try:
        proc = subprocess.run(
            ["git", "-C", str(repo_dir), "status", "--porcelain=v1", "-uall", "-z"],
            capture_output=True,
            timeout=15,
            check=False,
        )
    except Exception:
        return []
    if proc.returncode != 0 or not proc.stdout:
        return []

    raw_parts = proc.stdout.split(b"\x00")
    entries: list[dict[str, Any]] = []
    idx = 0
    while idx < len(raw_parts):
        chunk = raw_parts[idx]
        idx += 1
        if not chunk or len(chunk) < 4:
            continue
        text = chunk.decode("utf-8", errors="replace")
        xy = text[:2]
        path = text[3:]
        orig_path = ""
        # Renames/copies emit an extra NUL-terminated original path entry
        if xy[0] in ("R", "C") or xy[1] in ("R", "C"):
            if idx < len(raw_parts):
                orig_path = raw_parts[idx].decode("utf-8", errors="replace")
                idx += 1

        if xy == "??":
            status = "untracked"
            status_label = "New"
        elif "D" in xy:
            status = "deleted"
            status_label = "Deleted"
        elif "R" in xy:
            status = "renamed"
            status_label = "Renamed"
        elif "A" in xy:
            status = "added"
            status_label = "Added"
        else:
            status = "modified"
            status_label = "Modified"

        entries.append(
            {
                "path": path,
                "orig_path": orig_path,
                "xy": xy,
                "staged": xy[0] not in (" ", "?"),
                "unstaged": xy[1] != " ",
                "status": status,
                "status_label": status_label,
            }
        )
    return entries


def detect_gdocs_conflicts(
    course_code: str,
    md_dir: Path | None,
    gdocs_cfg: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Combine fast local conflict-marker scans with cached live Google Docs sync conflicts."""
    items_by_file: dict[str, dict[str, Any]] = {}
    cached = get_cached_gdocs_conflicts(course_code)
    tabs_map = (gdocs_cfg or {}).get("tabs") if isinstance(gdocs_cfg, dict) else {}
    doc_id = (gdocs_cfg or {}).get("doc_id", "") if isinstance(gdocs_cfg, dict) else ""

    def _tab_meta(filename: str) -> tuple[str, str]:
        tab = tabs_map.get(filename) if isinstance(tabs_map, dict) else None
        label = (tab.get("tab_label") if isinstance(tab, dict) else "") or filename
        tab_id = (tab.get("tab_id") if isinstance(tab, dict) else "") or ""
        doc_url = ""
        if doc_id:
            doc_url = f"https://docs.google.com/document/d/{doc_id}/edit" + (f"?tab={tab_id}" if tab_id else "")
        return label, doc_url

    # 1. Local disk scan for conflict markers in Markdown files
    if md_dir and md_dir.is_dir():
        for p in sorted(md_dir.iterdir(), key=lambda x: x.name.lower()):
            if not p.is_file() or p.suffix.lower() != ".md" or p.name.lower() in IGNORED_MD_FILES:
                continue
            try:
                content = p.read_text(encoding="utf-8", errors="replace")
            except OSError:
                continue
            if CONFLICT_MARKER_RE.search(content):
                label, doc_url = _tab_meta(p.name)
                items_by_file[p.name] = {
                    "markdown_file": p.name,
                    "tab_label": label,
                    "doc_url": doc_url,
                    "source": "markers",
                    "summary": f"Conflict markers found in {p.name}.",
                }

    # 2. Cached live dry-run conflict checks
    last_live_checked_at = ""
    for md_name, info in cached.items():
        checked_at = str(info.get("checked_at") or "")
        if checked_at and checked_at > last_live_checked_at:
            last_live_checked_at = checked_at
        if int(info.get("count") or 0) > 0:
            label, doc_url = _tab_meta(md_name)
            items_by_file[md_name] = {
                "markdown_file": md_name,
                "tab_label": info.get("tab_label") or label,
                "doc_url": info.get("doc_url") or doc_url,
                "source": "live_check",
                "summary": info.get("summary") or f"Sync conflict detected on {md_name}.",
            }

    items = sorted(items_by_file.values(), key=lambda x: x["markdown_file"].lower())
    return {
        "count": len(items),
        "items": items,
        "has_linked_gdocs": bool(doc_id and tabs_map),
        "linked_tab_count": len(tabs_map) if isinstance(tabs_map, dict) else 0,
        "last_live_checked_at": last_live_checked_at,
    }


def get_course_issue_summary(
    course_code: str,
    course_dir: Path,
    md_dir: Path | None,
    gdocs_cfg: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Compute blocking open issues + non-blocking job tracker reminders for a course."""
    # 1. Open Review Queue items
    review_items = sync_engine.load_course_reviews(course_code)
    open_reviews = [
        {
            "id": str(item.get("id") or ""),
            "page_filename": str(item.get("page_filename") or ""),
            "page_label": str(item.get("page_label") or item.get("page_filename") or "Course"),
            "target_summary": str(item.get("target_summary") or ""),
            "note": str(item.get("note") or ""),
            "category": str(item.get("category") or "other"),
        }
        for item in review_items
        if item.get("status") != "resolved"
    ]

    # 2. Pending Blueprint gap review items
    bp_store = blueprint_reviewer.load_blueprint_review_store(course_code)
    bp_scan = blueprint_reviewer.apply_decisions_to_scan(
        bp_store.get("last_scan"), bp_store.get("decisions") or {}
    )
    bp_pending: list[dict[str, Any]] = []
    bp_checks_passed = 0
    bp_has_scan = isinstance(bp_scan, dict) and bool(bp_scan)
    bp_scanned_at = ""
    if bp_has_scan:
        bp_scanned_at = str(bp_scan.get("scanned_at") or "")
        passed_list = bp_scan.get("checks_passed")
        if isinstance(passed_list, list):
            bp_checks_passed = len(passed_list)
        for prop in bp_scan.get("proposals") or []:
            if not isinstance(prop, dict):
                continue
            status = str(prop.get("status") or "pending").lower()
            if status == "pending":
                bp_pending.append(
                    {
                        "id": str(prop.get("id") or ""),
                        "title": str(prop.get("title") or prop.get("summary") or "Pending Blueprint item"),
                        "page_filename": str(prop.get("page_filename") or ""),
                        "page_label": str(prop.get("page_label") or prop.get("page_filename") or "Course"),
                        "summary": str(prop.get("summary") or prop.get("reason") or ""),
                    }
                )

    # 3. Unresolved Google Doc sync conflicts
    gdocs_conflicts = detect_gdocs_conflicts(course_code, md_dir, gdocs_cfg=gdocs_cfg)

    # 4. Non-blocking Job Tracker reminders linked to this course
    reminders: list[dict[str, Any]] = []
    try:
        wt_data = work_tracker.get_tracker()
        for job in wt_data.get("jobs") or []:
            if not isinstance(job, dict):
                continue
            if job.get("course_code") != course_code or job.get("status") == "closed":
                continue
            for task in job.get("tasks") or []:
                if not isinstance(task, dict) or task.get("done"):
                    continue
                reminders.append(
                    {
                        "job_id": str(job.get("id") or ""),
                        "job_title": str(job.get("title") or ""),
                        "task_id": str(task.get("id") or ""),
                        "text": str(task.get("text") or ""),
                        "state": str(task.get("state") or "not_started"),
                    }
                )
    except Exception:
        pass

    open_issue_count = len(open_reviews) + len(bp_pending) + gdocs_conflicts["count"]
    return {
        "open_issue_count": open_issue_count,
        "pr_issues_clear": open_issue_count == 0,
        "review_queue": {
            "count": len(open_reviews),
            "items": open_reviews,
        },
        "blueprint": {
            "count": len(bp_pending),
            "items": bp_pending,
            "has_scan": bp_has_scan,
            "last_scanned_at": bp_scanned_at,
            "checks_passed_count": bp_checks_passed,
        },
        "gdocs_conflicts": gdocs_conflicts,
        "reminders": reminders,
    }


def _discover_base_branches(repo_dir: Path, current_branch: str) -> tuple[str, list[str]]:
    """Detect default PR target base branch (from tracking upstream) and list available remote branches."""
    merge_ref = _git_stdout(repo_dir, ["config", "--get", f"branch.{current_branch}.merge"])
    upstream_base = ""
    if merge_ref.startswith("refs/heads/"):
        upstream_base = merge_ref[len("refs/heads/"):]
    elif merge_ref:
        upstream_base = merge_ref

    raw_remote_refs = _git_stdout(
        repo_dir,
        ["for-each-ref", "--format=%(refname:short)", "refs/remotes/origin/"],
    )
    remote_branches: list[str] = []
    for ref in raw_remote_refs.splitlines():
        ref = ref.strip()
        if not ref or ref == "origin/HEAD" or not ref.startswith("origin/"):
            continue
        name = ref[len("origin/"):]
        if name == current_branch:
            continue
        if name not in remote_branches:
            remote_branches.append(name)

    # Order: upstream base first, then main/master, then remaining alphabetically
    ordered: list[str] = []
    if upstream_base and upstream_base != current_branch:
        ordered.append(upstream_base)
    for pref in ("main", "master"):
        if pref in remote_branches and pref not in ordered:
            ordered.append(pref)
    for name in sorted(remote_branches):
        if name not in ordered:
            ordered.append(name)

    if not ordered:
        default_base = "main" if current_branch != "main" else "master"
        ordered = [default_base]
    else:
        default_base = ordered[0]

    return default_base, ordered


def _count_ahead(repo_dir: Path, base_ref: str, head_ref: str = "HEAD") -> int:
    out = _git_stdout(repo_dir, ["rev-list", "--count", f"{base_ref}..{head_ref}"])
    try:
        return int(out)
    except ValueError:
        return 0


def _ref_exists(repo_dir: Path, ref: str) -> bool:
    proc = _run_git(repo_dir, ["rev-parse", "--verify", "--quiet", ref], timeout=8)
    return proc.returncode == 0


def get_publish_state(
    repo_dir: Path,
    *,
    course_code: str,
    course_dir: Path,
    rel_parts: list[str],
    course_title: str,
    entry_type: str = "course",
    md_dir: Path | None = None,
    gdocs_cfg: dict[str, Any] | None = None,
    requested_base: str = "",
    check_remote: bool = False,
) -> dict[str, Any]:
    """Assemble full Git status, file groups, PR readiness gate, and pre-filled PR metadata."""
    current_branch = _git_stdout(repo_dir, ["rev-parse", "--abbrev-ref", "HEAD"]) or "HEAD"
    head_sha = _git_stdout(repo_dir, ["rev-parse", "HEAD"])
    head_short = _git_stdout(repo_dir, ["rev-parse", "--short", "HEAD"])
    head_subject = _git_stdout(repo_dir, ["log", "-1", "--format=%s", "HEAD"])

    remote_url = _git_stdout(repo_dir, ["remote", "get-url", "origin"])
    gh_info = parse_github_remote_url(remote_url)

    default_base, base_options = _discover_base_branches(repo_dir, current_branch)
    base_branch = requested_base.strip() if requested_base.strip() in base_options else default_base
    if requested_base.strip() and requested_base.strip() not in base_options and requested_base.strip() != current_branch:
        base_branch = requested_base.strip()
        base_options = [base_branch] + [b for b in base_options if b != base_branch]

    is_protected = current_branch in PROTECTED_BRANCHES or current_branch == base_branch

    # Check if origin/<current_branch> already exists locally (and optionally verify live via ls-remote)
    remote_branch_ref = f"refs/remotes/origin/{current_branch}"
    remote_branch_exists = _ref_exists(repo_dir, remote_branch_ref)
    remote_branch_sha = _git_stdout(repo_dir, ["rev-parse", remote_branch_ref]) if remote_branch_exists else ""
    remote_check_note = ""

    if check_remote and remote_url and not is_protected:
        try:
            ls_proc = _run_git(
                repo_dir,
                ["ls-remote", "--heads", "origin", f"refs/heads/{current_branch}"],
                timeout=12,
            )
            if ls_proc.returncode == 0:
                line = (ls_proc.stdout or "").strip().splitlines()
                if line:
                    live_sha = line[0].split()[0].strip()
                    remote_branch_exists = True
                    remote_branch_sha = live_sha
                else:
                    remote_branch_exists = False
                    remote_branch_sha = ""
            else:
                remote_check_note = (ls_proc.stderr or "").strip().splitlines()[-1] if (ls_proc.stderr or "").strip() else ""
        except Exception as exc:
            remote_check_note = str(exc)

    # Commits ahead of target base branch
    base_ref = f"origin/{base_branch}" if _ref_exists(repo_dir, f"refs/remotes/origin/{base_branch}") else base_branch
    ahead_of_base = _count_ahead(repo_dir, base_ref, "HEAD") if _ref_exists(repo_dir, base_ref) else 0

    if remote_branch_exists and remote_branch_sha:
        if remote_branch_sha == head_sha:
            unpushed_commits = 0
        elif _ref_exists(repo_dir, remote_branch_ref):
            unpushed_commits = _count_ahead(repo_dir, remote_branch_ref, "HEAD")
        else:
            unpushed_commits = 1
    else:
        unpushed_commits = ahead_of_base

    # Group changed files cleanly so unrelated drafts are never auto-selected
    course_prefix = "course_content/" + "/".join(rel_parts) + "/"
    all_entries = parse_git_status_porcelain_z(repo_dir)
    course_files: list[dict[str, Any]] = []
    related_files: list[dict[str, Any]] = []
    other_files: list[dict[str, Any]] = []
    staged_outside_course: list[str] = []

    for item in all_entries:
        p = item["path"]
        is_course = p.startswith(course_prefix)
        if item["staged"] and not is_course:
            staged_outside_course.append(p)

        row = {
            "path": p,
            "display_name": p[len(course_prefix):] if is_course else p,
            "status": item["status"],
            "status_label": item["status_label"],
            "staged": item["staged"],
        }
        if is_course:
            row["group"] = "course"
            row["default_selected"] = not bool(DRAFT_FILE_RE.search(p))
            course_files.append(row)
        elif (
            p.startswith("course_content/")
            and not p.startswith("course_content/COURSE-TBD/")
            and not DRAFT_FILE_RE.search(p)
            and (p.startswith("course_content/paths/") or item["status"] != "untracked")
        ):
            row["group"] = "related"
            row["default_selected"] = False
            related_files.append(row)
        else:
            row["group"] = "other"
            row["default_selected"] = False
            other_files.append(row)

    issues = get_course_issue_summary(course_code, course_dir, md_dir, gdocs_cfg=gdocs_cfg)
    uncommitted_primary_course = [f for f in course_files if f["default_selected"]]
    has_uncommitted_course = len(uncommitted_primary_course) > 0
    has_unpushed_commits = (not remote_branch_exists and ahead_of_base > 0) or (unpushed_commits > 0)

    # Can commit/push to feature branch?
    can_push_branch = not is_protected and (
        has_uncommitted_course
        or len(related_files) > 0
        or len(other_files) > 0
        or has_unpushed_commits
        or (not remote_branch_exists and bool(head_sha))
    )

    # Can create PR on GitHub? Strictly requires 0 open issues + pushed feature branch ahead of base!
    branch_pushed_and_clean = (
        not is_protected
        and remote_branch_exists
        and unpushed_commits == 0
        and ahead_of_base > 0
        and not has_uncommitted_course
    )
    pr_allowed = bool(issues["pr_issues_clear"] and branch_pushed_and_clean)

    pr_lock_reasons: list[str] = []
    if is_protected:
        pr_lock_reasons.append(
            f"You are currently on {current_branch}. Switch to a feature branch before opening a Pull Request."
        )
    if issues["review_queue"]["count"] > 0:
        n = issues["review_queue"]["count"]
        pr_lock_reasons.append(f"Resolve {n} open Review Queue item{'s' if n != 1 else ''}.")
    if issues["blueprint"]["count"] > 0:
        n = issues["blueprint"]["count"]
        pr_lock_reasons.append(f"Resolve {n} pending Blueprint gap review check{'s' if n != 1 else ''}.")
    if issues["gdocs_conflicts"]["count"] > 0:
        n = issues["gdocs_conflicts"]["count"]
        pr_lock_reasons.append(f"Resolve {n} Google Doc sync conflict{'s' if n != 1 else ''}.")
    if not is_protected:
        if has_uncommitted_course:
            n = len(course_files)
            pr_lock_reasons.append(
                f"Commit and push {n} uncommitted course file{'s' if n != 1 else ''} in Step 1."
            )
        elif not remote_branch_exists or unpushed_commits > 0:
            pr_lock_reasons.append("Push your branch to GitHub in Step 1.")
        elif ahead_of_base == 0:
            pr_lock_reasons.append(f"No commits ahead of {base_branch} yet. Commit and push changes in Step 1.")

    label_code = course_code if entry_type != "learning_path" else course_title
    if entry_type == "learning_path":
        default_commit_msg = f"Update {course_title} learning path"
        default_pr_title = f"Update {course_title} learning path"
    else:
        default_commit_msg = f"{course_code}: update {course_title}"
        default_pr_title = f"{course_code}: {course_title}"

    pr_body_lines = [
        f"## Summary",
        f"- Updates **{course_title}** (`{course_code}`)",
    ]
    if course_files:
        pr_body_lines.append(f"- Includes {len(course_files)} updated course file{'s' if len(course_files) != 1 else ''}")
    pr_body_lines.extend(
        [
            "",
            "## Pre-PR checks (CLS ID Hub)",
            f"- Open Review Queue items: {issues['review_queue']['count']}",
            f"- Pending Blueprint gap checks: {issues['blueprint']['count']}",
            f"- Google Doc sync conflicts: {issues['gdocs_conflicts']['count']}",
        ]
    )
    default_pr_body = "\n".join(pr_body_lines)

    pr_url = build_github_pr_url(
        gh_info["https_url"],
        base_branch,
        current_branch,
        title=default_pr_title,
        body=default_pr_body,
    )

    return {
        "ok": True,
        "course_code": course_code,
        "course_title": course_title,
        "entry_type": entry_type,
        "course_prefix": course_prefix,
        "git": {
            "branch": current_branch,
            "head_sha": head_sha,
            "head_short": head_short,
            "head_subject": head_subject,
            "remote_name": "origin",
            "remote_url": remote_url,
            "github_owner": gh_info["owner"],
            "github_repo": gh_info["repo"],
            "github_https_url": gh_info["https_url"],
            "base_branch": base_branch,
            "default_base_branch": default_base,
            "base_branch_options": base_options,
            "is_protected_branch": is_protected,
            "remote_branch_exists": remote_branch_exists,
            "remote_branch_sha": remote_branch_sha,
            "ahead_of_base": ahead_of_base,
            "unpushed_commits": unpushed_commits,
            "has_uncommitted_course": has_uncommitted_course,
            "staged_outside_course": staged_outside_course,
            "remote_check_note": remote_check_note,
        },
        "files": {
            "course": course_files,
            "related": related_files,
            "other": other_files,
        },
        "issues": issues,
        "can_push_branch": can_push_branch,
        "branch_pushed_and_clean": branch_pushed_and_clean,
        "pr_allowed": pr_allowed,
        "pr_lock_reasons": pr_lock_reasons,
        "defaults": {
            "commit_message": default_commit_msg,
            "pr_title": default_pr_title,
            "pr_body": default_pr_body,
        },
        "pr_url": pr_url if pr_allowed else "",
        "pr_url_template_base": gh_info["https_url"],
    }


def validate_repo_relative_paths(repo_dir: Path, selected_paths: list[str]) -> tuple[list[str], str]:
    """Validate user-selected file paths strictly within repo_dir."""
    repo_root = repo_dir.resolve()
    cleaned: list[str] = []
    seen: set[str] = set()
    for raw in selected_paths:
        if not isinstance(raw, str):
            return [], "Invalid file path in selection."
        rel = raw.strip().replace("\\", "/")
        if not rel or rel.startswith("/") or rel.startswith("-"):
            return [], f"Invalid file path: {raw}"
        parts = Path(rel).parts
        if any(p in ("", ".", "..") for p in parts):
            return [], f"Disallowed path traversal: {raw}"
        try:
            full = (repo_root / rel).resolve()
            full.relative_to(repo_root)
        except Exception:
            return [], f"Path escapes repository root: {raw}"
        if rel not in seen:
            seen.add(rel)
            cleaned.append(rel)
    return cleaned, ""


def commit_and_push_course(
    repo_dir: Path,
    *,
    selected_paths: list[str],
    commit_message: str,
    expected_branch: str = "",
    base_branch: str = "",
) -> dict[str, Any]:
    """Commit ONLY selected_paths (if any) and push HEAD to origin/<current_branch>."""
    current_branch = _git_stdout(repo_dir, ["rev-parse", "--abbrev-ref", "HEAD"]) or "HEAD"
    if expected_branch and current_branch != expected_branch:
        return {
            "ok": False,
            "status_code": 409,
            "error": (
                f"Active Git branch changed from {expected_branch} to {current_branch}. "
                "Refresh the panel and try again."
            ),
        }

    if current_branch in PROTECTED_BRANCHES:
        return {
            "ok": False,
            "status_code": 400,
            "error": f"Direct pushes to {current_branch} are blocked. Switch to a feature branch first.",
        }

    if base_branch and current_branch == base_branch:
        return {
            "ok": False,
            "status_code": 400,
            "error": f"Cannot push directly to target base branch {base_branch}. Switch to a feature branch first.",
        }

    valid_paths, path_err = validate_repo_relative_paths(repo_dir, selected_paths)
    if path_err:
        return {"ok": False, "status_code": 400, "error": path_err}

    # Protect against accidentally committing unrelated pre-staged files
    staged_now = [
        ln.strip()
        for ln in _git_stdout(repo_dir, ["diff", "--cached", "--name-only"]).splitlines()
        if ln.strip()
    ]
    unexpected_staged = [p for p in staged_now if p not in set(valid_paths)]
    if unexpected_staged and valid_paths:
        sample = ", ".join(unexpected_staged[:3])
        extra = f" (+{len(unexpected_staged) - 3} more)" if len(unexpected_staged) > 3 else ""
        return {
            "ok": False,
            "status_code": 409,
            "error": (
                f"Other files are already staged in Git ({sample}{extra}). "
                "Unstage them or include them in your selection before committing."
            ),
        }

    committed = False
    commit_sha = ""
    commit_short = ""
    commit_output = ""

    if valid_paths:
        msg = (commit_message or "").strip()
        if not msg:
            return {
                "ok": False,
                "status_code": 400,
                "error": "Enter a commit message before committing and pushing.",
            }

        # Stage only the explicitly selected files (handles modified, untracked, and deleted)
        add_proc = _run_git(repo_dir, ["add", "-A", "--", *valid_paths], timeout=30)
        if add_proc.returncode != 0:
            err = (add_proc.stderr or add_proc.stdout or "git add failed").strip()
            return {"ok": False, "status_code": 500, "error": f"Could not stage selected files: {err}"}

        # Verify there is actually something staged to commit
        staged_after = [
            ln.strip()
            for ln in _git_stdout(repo_dir, ["diff", "--cached", "--name-only"]).splitlines()
            if ln.strip()
        ]
        if staged_after:
            commit_proc = _run_git(repo_dir, ["commit", "-m", msg], timeout=30)
            if commit_proc.returncode != 0:
                err = (commit_proc.stderr or commit_proc.stdout or "git commit failed").strip()
                return {"ok": False, "status_code": 500, "error": f"Git commit failed: {err}"}
            committed = True
            commit_output = (commit_proc.stdout or "").strip()
            commit_sha = _git_stdout(repo_dir, ["rev-parse", "HEAD"])
            commit_short = _git_stdout(repo_dir, ["rev-parse", "--short", "HEAD"])

    # Push HEAD explicitly to origin/<current_branch> WITHOUT altering branch.<name>.merge (base branch)
    push_proc = _run_git(
        repo_dir,
        ["push", "origin", f"HEAD:refs/heads/{current_branch}"],
        timeout=90,
    )
    if push_proc.returncode != 0:
        err_text = (push_proc.stderr or push_proc.stdout or "git push failed").strip()
        hint = ""
        low = err_text.lower()
        if "permission denied (publickey)" in low or "could not read from remote repository" in low:
            hint = " Verify your GitHub SSH key or agent is loaded for the CLS ID Hub service."
        elif "non-fast-forward" in low or "fetch first" in low:
            hint = " The remote branch has newer commits; pull or rebase before pushing."
        return {
            "ok": False,
            "status_code": 502,
            "committed": committed,
            "commit_sha": commit_sha,
            "commit_short": commit_short,
            "pushed": False,
            "branch": current_branch,
            "error": f"Git push failed: {err_text}{hint}",
        }

    if not commit_sha:
        commit_sha = _git_stdout(repo_dir, ["rev-parse", "HEAD"])
        commit_short = _git_stdout(repo_dir, ["rev-parse", "--short", "HEAD"])

    push_out = "\n".join(
        part for part in ((push_proc.stdout or "").strip(), (push_proc.stderr or "").strip()) if part
    ).strip()

    return {
        "ok": True,
        "committed": committed,
        "committed_files": valid_paths if committed else [],
        "commit_sha": commit_sha,
        "commit_short": commit_short,
        "commit_output": commit_output,
        "pushed": True,
        "branch": current_branch,
        "push_output": push_out,
    }
