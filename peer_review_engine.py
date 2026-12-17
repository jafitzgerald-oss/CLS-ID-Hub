#!/usr/bin/env python3
"""Read-only Course Peer Review engine for CLS ID Hub.

Manages isolated detached Git worktrees under /tmp/review-<COURSE_CODE>,
verifies Course Map (GCS) vs. GitHub HTML parity, inspects page images and
alt text, runs instant deterministic CLS pre-checks, validates live finding
guardrails, stores 4-table findings outside Git under
reviews/peer_reviews/<COURSE_CODE>.json, and builds scoped Jetski audit
handoff prompts.

NEVER modifies, switches branches, stashes, or commits inside the user's
active Git repository (Partner enablement github).
"""

from __future__ import annotations

import datetime as dt
import difflib
import hashlib
import html as html_mod
import json
import os
import re
import subprocess
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
import uuid
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

import peer_review_autofix
import peer_review_sheet_export
import worktree_manager

APP_DIR = Path(__file__).resolve().parent
PEER_REVIEWS_DIR = APP_DIR / "reviews" / "peer_reviews"
WORKTREE_BASE = Path("/tmp")

GSHEETS_BIN = os.environ.get(
    "COURSE_REVIEW_GSHEETS_BIN",
    "/google/bin/releases/gemini-agents-gsheets/gsheets",
)
GDOCS_BIN = os.environ.get(
    "COURSE_REVIEW_GDOCS_BIN",
    "/google/bin/releases/gemini-agents-gdocs/gdocs",
)
DEFAULT_REPO_DIR = Path(
    os.environ.get(
        "COURSE_REVIEW_REPO",
        "/usr/local/google/home/jafitzgerald/Partner enablement github",
    )
).resolve()

VALID_SECTIONS = ("p0", "p1", "p2", "tech")
VALID_CATEGORIES = ("Writing", "Images", "Component", "Technical accuracy", "Graphics")
VALID_ID_CATEGORIES = ("Writing", "Images", "Component")
VALID_SUBCATEGORIES = (
    "",
    "localization",
    "accessibility",
    "pedagogy",
    "style & clarity",
    "visual",
    "alt text",
    "text",
    "UI",
    "graphics",
)
VALID_ID_STATUSES = ("Open", "In progress", "Resolved", "Won't fix")
VALID_TA_STATUSES = ("Needs TA check", "Confirmed", "Not an issue", "Fixed")


def is_finding_resolved(finding: dict[str, Any]) -> bool:
    """Return True when an ID review finding is Resolved or a TA check finding is Fixed."""
    status = str(finding.get("status") or "")
    if finding.get("section") == "tech":
        return status == "Fixed"
    return status == "Resolved"


_SOLUTION_ACTION_VERBS = (
    "adapt|add|align|apply|ask|bold|break|change|check|clarify|confirm|convert|create|cut|"
    "define|delete|describe|display|document|edit|enforce|ensure|expand|explain|expose|"
    "fix|grant|group|hide|hyphenate|include|inject|introduce|keep|link|list|make|mark|"
    "match|merge|move|name|narrow|nest|note|open|order|pair|parameterize|pass|pin|place|"
    "provide|put|register|remove|rename|reorder|replace|require|restrict|revise|rewrite|"
    "route|scope|separate|set|shorten|show|specify|spell|split|state|swap|switch|tighten|"
    "trim|turn|unexpand|update|use|validate|verify|wrap|write"
)


def _cap_action_first(text: str) -> str:
    s = (text or "").strip()
    if not s:
        return ""
    return (s[0].upper() + s[1:]) if s[0].islower() else s


def _ensure_action_period(text: str) -> str:
    s = (text or "").strip().rstrip(";").strip()
    if not s:
        return ""
    if s[-1] in ".?!:":
        return s
    if len(s) >= 2 and s[-1] in '"\u201d\'' and s[-2] in ".?!:":
        return s
    return s + "."


def parse_solution_actions(text: str) -> list[str]:
    """Split a multi-option or multi-step Suggested solution into clean selectable action strings.

    Returns an empty list for single-action solutions so ordinary cards stay uncluttered plain text.
    """
    raw = (text or "").strip()
    if not raw:
        return []

    # 1. Multi-line bullet or numbered action lists (excluding illustrative "for example:" lists)
    lines = [ln.strip() for ln in raw.splitlines() if ln.strip()]
    bullet_lines = [ln for ln in lines if re.match(r"^(?:[\u2022\-*]|\d+\.)\s+", ln)]
    if len(bullet_lines) >= 2:
        header = lines[0] if not re.match(r"^(?:[\u2022\-*]|\d+\.)\s+", lines[0]) else ""
        if not re.search(r"\bfor example\b\s*:?\s*$", header, re.I):
            cleaned = [
                _ensure_action_period(_cap_action_first(re.sub(r"^(?:[\u2022\-*]|\d+\.)\s+", "", bl)))
                for bl in bullet_lines
            ]
            cleaned = [c for c in cleaned if c]
            if len(cleaned) >= 2:
                return cleaned

    # 2. Parenthetical "(or <alternative...>)"
    m_paren = re.search(r"\(\s*or\s+([^()]{6,})\)", raw, re.I)
    if m_paren:
        before = raw[: m_paren.start()].strip()
        alt = m_paren.group(1).strip()
        after = raw[m_paren.end() :].strip()
        is_verb_alt = bool(re.match(rf"^(?:{_SOLUTION_ACTION_VERBS})\b", alt, re.I))
        is_quoted_alt = alt.startswith('"') or alt.startswith("\u201c")
        quoted_before = re.findall(r'["\u201c][^"\u201d]+["\u201d]', before)
        if not (len(quoted_before) >= 3 and not is_verb_alt):
            if is_verb_alt:
                if re.match(r"^,?\s*and\s+", after, re.I):
                    shared_and = " " + after.lstrip(", ")
                    opt1 = _ensure_action_period(_cap_action_first(before + shared_and))
                    opt2 = _ensure_action_period(_cap_action_first(alt + shared_and))
                else:
                    tail = ""
                    if after and not after.startswith("."):
                        tail = after if after.startswith(",") else (" " + after)
                    opt1 = _ensure_action_period(_cap_action_first(before + tail))
                    opt2 = _ensure_action_period(_cap_action_first(alt + tail))
                if opt1 and opt2 and opt1 != opt2:
                    return [opt1, opt2]
            elif is_quoted_alt or re.match(r"^(?:main\b|the\b|a\b|an\b|all\b)", alt, re.I):
                m_prefix = re.match(
                    r"^((?:.*?\b)?(?:points\s+directly\s+to|to|with|as|specify|use)\s+)",
                    before,
                    re.I,
                )
                if m_prefix:
                    prefix = m_prefix.group(1)
                    tail = ""
                    if after and not after.startswith("."):
                        tail = after if after.startswith(",") else (" " + after)
                    opt1 = _ensure_action_period(_cap_action_first(before + tail))
                    opt2 = _ensure_action_period(_cap_action_first(prefix + alt + tail))
                    if opt1 and opt2 and opt1 != opt2:
                        return [opt1, opt2]

    # 3. "either <A> or <B>"
    m_either = re.search(r"\beither\s+(.+?)\s+or\s+(.+)$", raw, re.I)
    if m_either:
        prefix = raw[: m_either.start()].strip()
        opt_a = m_either.group(1).strip().rstrip(",")
        opt_b = m_either.group(2).strip()
        if prefix:
            opt1 = _ensure_action_period(_cap_action_first(f"{prefix} {opt_a}"))
            opt2 = _ensure_action_period(_cap_action_first(f"{prefix} {opt_b}"))
        else:
            opt1 = _ensure_action_period(_cap_action_first(opt_a))
            opt2 = _ensure_action_period(_cap_action_first(opt_b))
        if opt1 and opt2 and opt1 != opt2:
            return [opt1, opt2]

    # 4. ", or <imperative verb> ..." or ") or <imperative verb> ..." (skipping noun lists like "comma, colon, or separate sentence")
    m_comma_or = re.search(rf"(?:,|\))\s+or\s+((?:{_SOLUTION_ACTION_VERBS})\b.+)$", raw, re.I)
    if m_comma_or:
        cut_end = m_comma_or.start() + (1 if raw[m_comma_or.start()] == ")" else 0)
        before = raw[:cut_end].strip()
        alt = m_comma_or.group(1).strip()
        is_adj_separate = bool(re.match(r"^separate\s+sentences?\b", alt, re.I))
        is_example_list = bool(re.search(r"\b(?:such as|for example)\b[^.)]*$", before, re.I))
        if not is_adj_separate and not is_example_list:
            opt1 = _ensure_action_period(_cap_action_first(before))
            opt2 = _ensure_action_period(_cap_action_first(alt))
            if opt1 and opt2 and opt1 != opt2:
                return [opt1, opt2]

    # 5. Quoted alternative list: Rename/Change/Replace X to/with "A", "B", or "C"
    m_qlist = re.match(
        r'^(.+?\b(?:to|with|as)\s+)((?:["\u201c][^"\u201d]{2,80}["\u201d](?:,\s*|\s+))+or\s+["\u201c][^"\u201d]{2,80}["\u201d])(.*)$',
        raw,
        re.I,
    )
    if m_qlist:
        prefix, qgroup, tail = m_qlist.group(1), m_qlist.group(2), m_qlist.group(3).strip()
        quoted_opts = re.findall(r'["\u201c][^"\u201d]{2,80}["\u201d]', qgroup)
        if 2 <= len(quoted_opts) <= 4 and not re.search(r"\b(?:such as|for example)\b", prefix, re.I):
            tail_s = "" if (not tail or tail == ".") else (tail if tail.startswith(",") else " " + tail)
            opts = [_ensure_action_period(_cap_action_first(prefix + q + tail_s)) for q in quoted_opts]
            if len(set(opts)) >= 2:
                return opts

    return []


def _normalize_solution_actions(raw: Any) -> list[dict[str, Any]]:
    if not isinstance(raw, list):
        return []
    out: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for idx, item in enumerate(raw, start=1):
        if isinstance(item, str):
            text = item.strip()
            aid = f"act-{idx}"
            checked = False
        elif isinstance(item, dict):
            text = str(item.get("text") or "").strip()
            aid = str(item.get("id") or f"act-{idx}").strip() or f"act-{idx}"
            checked = bool(item.get("checked", False))
        else:
            continue
        if not text:
            continue
        if aid in seen_ids:
            aid = f"act-{idx}-{uuid.uuid4().hex[:4]}"
        seen_ids.add(aid)
        out.append({"id": aid, "text": text, "checked": checked})
    return out


def hydrate_finding_solution_actions(finding: dict[str, Any]) -> None:
    """Populate `solution_actions` on a finding (preserving custom lists and saved check states)."""
    stored = _normalize_solution_actions(finding.get("solution_actions"))
    is_custom = bool(finding.get("solution_actions_custom", False))
    if is_custom:
        finding["solution_actions"] = stored
        finding["solution_actions_custom"] = True
        return

    finding["solution_actions_custom"] = False
    parsed_texts = parse_solution_actions(str(finding.get("suggested_solution") or ""))
    if len(parsed_texts) < 2:
        finding["solution_actions"] = []
        return

    checked_by_id = {a["id"]: bool(a["checked"]) for a in stored}
    checked_by_text = {a["text"].strip().lower(): bool(a["checked"]) for a in stored}
    hydrated: list[dict[str, Any]] = []
    for idx, txt in enumerate(parsed_texts, start=1):
        aid = f"act-{idx}"
        key_txt = txt.strip().lower()
        if key_txt in checked_by_text:
            chk = checked_by_text[key_txt]
        else:
            chk = checked_by_id.get(aid, False)
        hydrated.append({"id": aid, "text": txt, "checked": chk})
    finding["solution_actions"] = hydrated
VALID_TA_PRIORITIES = ("P0", "Check")
COURSE_CODE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{1,63}$")
SHEET_URL_ID_RE = re.compile(r"/spreadsheets/d/([A-Za-z0-9_-]{15,})")
BARE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{20,}$")
DOC_URL_ID_RE = re.compile(r"/document/d/([A-Za-z0-9_-]{15,})")
GCS_HTML_URL_RE = re.compile(
    r"https://storage\.(?:googleapis|cloud\.google)\.com/[^\s\)\"'>]+\.html(?:\?[^\s\)\"'>]*)?",
    re.I,
)
GITHUB_TREE_BRANCH_RE = re.compile(
    r"https?://github\.com/[^/\s]+/[^/\s]+/tree/([^\s/\)\"'>#?]+)",
    re.I,
)
LESSON_NUM_RE = re.compile(r"^[A-Z0-9-]+_(\d+)_(.+)\.html$", re.I)
DRAFT_SUFFIX_RE = re.compile(r"(_cls_draft|_id_diff|_blind_test|_id_demo)\.html$", re.I)

_LOCKS_GUARD = threading.Lock()
_COURSE_LOCKS: dict[str, threading.Lock] = {}


def _now_iso() -> str:
    return dt.datetime.now(tz=dt.timezone.utc).isoformat()


def _get_lock(course_code: str) -> threading.Lock:
    key = course_code.upper()
    with _LOCKS_GUARD:
        lock = _COURSE_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _COURSE_LOCKS[key] = lock
        return lock


def normalize_course_code(raw: str) -> str:
    code = re.sub(r"[^A-Za-z0-9._-]", "", (raw or "").strip())
    if not code or not COURSE_CODE_RE.fullmatch(code):
        raise ValueError(f"Invalid course code: {raw!r}")
    return code


def review_file_path(course_code: str) -> Path:
    code = normalize_course_code(course_code)
    return PEER_REVIEWS_DIR / f"{code}.json"


def worktree_dir_for_course(course_code: str) -> Path:
    code = normalize_course_code(course_code)
    return WORKTREE_BASE / f"review-{code}"


def _atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.parent / f".{path.name}.tmp-{os.getpid()}-{threading.get_ident()}"
    try:
        with tmp.open("w", encoding="utf-8", newline="") as fh:
            json.dump(payload, fh, indent=2, ensure_ascii=False)
            fh.write("\n")
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, path)
    finally:
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass


def parse_sheet_id(raw: str) -> tuple[str, str]:
    text = (raw or "").strip()
    if not text:
        return "", ""
    m = SHEET_URL_ID_RE.search(text)
    if m:
        sid = m.group(1)
        return sid, text
    if BARE_ID_RE.fullmatch(text):
        return text, f"https://docs.google.com/spreadsheets/d/{text}/edit"
    return "", text


def parse_doc_id(raw: str) -> tuple[str, str]:
    text = (raw or "").strip()
    if not text:
        return "", ""
    m = DOC_URL_ID_RE.search(text)
    if m:
        did = m.group(1)
        return did, text
    if BARE_ID_RE.fullmatch(text):
        return text, f"https://docs.google.com/document/d/{text}/edit"
    return "", text


# ---------------------------------------------------------------------------
# Strict Read-Only Git Worktree Helpers (NEVER writes to active repo checkout)
# ---------------------------------------------------------------------------


def list_remote_branches(repo_dir: Path | None = None) -> list[dict[str, str]]:
    """Return remote branches on origin via read-only git ls-remote."""
    repo = (repo_dir or DEFAULT_REPO_DIR).resolve()
    if not (repo / ".git").exists():
        return []
    try:
        proc = subprocess.run(
            ["git", "-C", str(repo), "ls-remote", "--heads", "origin"],
            capture_output=True,
            text=True,
            timeout=25,
            check=False,
        )
    except (subprocess.TimeoutExpired, OSError):
        proc = None

    branches: list[dict[str, str]] = []
    if proc and proc.returncode == 0:
        for line in (proc.stdout or "").splitlines():
            parts = line.strip().split("\t")
            if len(parts) == 2 and parts[1].startswith("refs/heads/"):
                sha = parts[0].strip()
                name = parts[1][len("refs/heads/"):].strip()
                branches.append({"name": name, "ref": f"origin/{name}", "sha": sha})
    else:
        # Offline fallback: inspect already-fetched origin/* refs locally
        proc2 = subprocess.run(
            [
                "git",
                "-C",
                str(repo),
                "for-each-ref",
                "--format=%(objectname)\t%(refname:short)",
                "refs/remotes/origin",
            ],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if proc2.returncode == 0:
            for line in (proc2.stdout or "").splitlines():
                parts = line.strip().split("\t")
                if len(parts) == 2 and not parts[1].endswith("/HEAD"):
                    ref = parts[1].strip()
                    name = ref[len("origin/"):] if ref.startswith("origin/") else ref
                    branches.append({"name": name, "ref": ref, "sha": parts[0].strip()})
    branches.sort(key=lambda b: b["name"].lower())
    return branches


def _resolve_git_commit(repo_dir: Path, git_ref: str) -> str:
    ref = (git_ref or "").strip()
    if not ref:
        return ""
    candidates = [ref]
    if not ref.startswith("origin/") and not re.fullmatch(r"[0-9a-f]{7,40}", ref, re.I):
        candidates.insert(0, f"origin/{ref}")
    for cand in candidates:
        proc = subprocess.run(
            ["git", "-C", str(repo_dir), "rev-parse", "--verify", f"{cand}^{{commit}}"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            return proc.stdout.strip()
    return ""


def fetch_remote_branch(repo_dir: Path, branch_name: str) -> bool:
    """Fetch a single remote branch ref into refs/remotes/origin/<branch> (read-only on checkout)."""
    clean = branch_name.strip()
    if clean.startswith("origin/"):
        clean = clean[len("origin/"):]
    if not clean or not re.fullmatch(r"[A-Za-z0-9._/@-]+", clean):
        return False
    try:
        proc = subprocess.run(
            [
                "git",
                "-C",
                str(repo_dir),
                "fetch",
                "--no-tags",
                "origin",
                f"refs/heads/{clean}:refs/remotes/origin/{clean}",
            ],
            capture_output=True,
            text=True,
            timeout=45,
            check=False,
        )
        return proc.returncode == 0
    except (subprocess.TimeoutExpired, OSError):
        return False


def get_worktree_info(course_code: str) -> dict[str, Any]:
    """Inspect whether /tmp/review-<CODE> currently exists and what commit it points to."""
    code = normalize_course_code(course_code)
    wt_path = worktree_dir_for_course(code)
    exists = wt_path.is_dir() and (wt_path / ".git").exists()
    commit_sha = ""
    course_dir_exists = False
    if exists:
        proc = subprocess.run(
            ["git", "-C", str(wt_path), "rev-parse", "HEAD"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if proc.returncode == 0:
            commit_sha = proc.stdout.strip()
        course_dir_exists = (wt_path / "course_content" / code).is_dir()
    return {
        "path": str(wt_path),
        "exists": exists,
        "commit_sha": commit_sha,
        "course_dir_exists": course_dir_exists,
    }


def ensure_worktree(
    repo_dir: Path,
    course_code: str,
    branch_or_ref: str,
    commit_sha: str = "",
) -> dict[str, Any]:
    """Create or verify a detached read-only worktree under /tmp/review-<CODE>."""
    repo = repo_dir.resolve()
    code = normalize_course_code(course_code)
    wt_path = worktree_dir_for_course(code)

    target_ref = (commit_sha or branch_or_ref or "").strip()
    if branch_or_ref and not commit_sha:
        fetch_remote_branch(repo, branch_or_ref)
    resolved_sha = _resolve_git_commit(repo, target_ref)
    if not resolved_sha and branch_or_ref:
        resolved_sha = _resolve_git_commit(repo, branch_or_ref)
    if not resolved_sha:
        raise RuntimeError(f"Could not resolve Git commit for ref '{target_ref}'.")

    info = get_worktree_info(code)
    if info["exists"] and info["commit_sha"] == resolved_sha:
        return {
            "path": str(wt_path),
            "branch": branch_or_ref,
            "commit_sha": resolved_sha,
            "exists": True,
            "reused": True,
        }

    if wt_path.exists():
        remove_worktree(repo, code)

    proc = subprocess.run(
        [
            "git",
            "-C",
            str(repo),
            "worktree",
            "add",
            "--detach",
            str(wt_path),
            resolved_sha,
        ],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "").strip()
        raise RuntimeError(f"Failed to create detached worktree {wt_path}: {err}")

    return {
        "path": str(wt_path),
        "branch": branch_or_ref,
        "commit_sha": resolved_sha,
        "exists": True,
        "reused": False,
    }


def remove_worktree(repo_dir: Path, course_code: str) -> dict[str, Any]:
    """Safely remove /tmp/review-<CODE> without touching the active Git checkout."""
    repo = repo_dir.resolve()
    code = normalize_course_code(course_code)
    wt_path = worktree_dir_for_course(code)

    # Extra safety: only ever delete paths directly under /tmp/review-*
    if wt_path.parent != WORKTREE_BASE or not wt_path.name.startswith("review-"):
        raise ValueError(f"Refusing to remove unsafe worktree path: {wt_path}")

    if wt_path.exists():
        proc = subprocess.run(
            ["git", "-C", str(repo), "worktree", "remove", "--force", str(wt_path)],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        if proc.returncode != 0 and wt_path.exists():
            # Fallback if directory is orphaned from git worktree metadata
            subprocess.run(["rm", "-rf", str(wt_path)], check=False, timeout=20)
    subprocess.run(
        ["git", "-C", str(repo), "worktree", "prune"],
        capture_output=True,
        text=True,
        timeout=20,
        check=False,
    )
    return get_worktree_info(code)


def _read_git_blob_text(repo_dir: Path, git_ref: str, rel_posix: str) -> str | None:
    proc = subprocess.run(
        ["git", "-C", str(repo_dir), "show", f"{git_ref}:{rel_posix}"],
        capture_output=True,
        timeout=15,
        check=False,
    )
    if proc.returncode != 0:
        return None
    return proc.stdout.decode("utf-8", errors="replace")


def _list_git_tree_course_files(repo_dir: Path, git_ref: str, course_code: str) -> list[str]:
    prefix = f"course_content/{course_code}"
    proc = subprocess.run(
        ["git", "-C", str(repo_dir), "ls-tree", "-r", "--name-only", git_ref, prefix],
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    if proc.returncode != 0:
        return []
    out: list[str] = []
    for line in (proc.stdout or "").splitlines():
        p = line.strip()
        if p.lower().endswith(".html") and "/reference-assets/" not in p:
            out.append(p)
    return out


# ---------------------------------------------------------------------------
# Course Map Reader & GCS vs. GitHub Parity Checker
# ---------------------------------------------------------------------------


def read_course_map(sheet_url_or_id: str) -> dict[str, Any]:
    """Read a Course Map Google Sheet via internal gsheets CLI."""
    sheet_id, sheet_url = parse_sheet_id(sheet_url_or_id)
    if not sheet_id:
        raise ValueError("Provide a valid Google Sheets URL or spreadsheet ID.")
    if not Path(GSHEETS_BIN).is_file():
        raise RuntimeError(f"gsheets CLI not found at {GSHEETS_BIN}")

    proc = subprocess.run(
        [GSHEETS_BIN, "readonly", "read-all", sheet_id, "--markdown-links"],
        capture_output=True,
        text=True,
        timeout=90,
        check=False,
    )
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "").strip()
        raise RuntimeError(f"Could not read Course Map spreadsheet {sheet_id}: {err}")

    raw_text = proc.stdout or ""
    lines = raw_text.splitlines()

    course_code = ""
    course_title = ""
    linked_branch = ""
    linked_branch_row = 0
    gcs_entries: list[dict[str, str]] = []
    seen_urls: set[str] = set()

    for idx, line in enumerate(lines, start=1):
        # Extract Course Code (e.g. P-ECXAT-A)
        if not course_code:
            m_code = re.search(r"\b(P-[A-Z0-9]{3,10}-[A-Z0-9]{1,3})\b", line)
            if m_code:
                course_code = m_code.group(1)

        # Extract Course Title row
        if not course_title and re.search(r"\bCourse Title\b", line, re.I):
            parts = [p.strip() for p in re.split(r"\t|\|", line) if p.strip()]
            for i, p in enumerate(parts):
                if re.search(r"Course Title", p, re.I) and i + 1 < len(parts):
                    cand = re.sub(r"^\[([^\]]+)\]\([^\)]+\)$", r"\1", parts[i + 1]).strip()
                    if cand and len(cand) > 3:
                        course_title = cand
                        break

        # Extract GitHub branch link
        if not linked_branch:
            m_gh = GITHUB_TREE_BRANCH_RE.search(line)
            if m_gh:
                linked_branch = m_gh.group(1).strip()
                linked_branch_row = idx

        # Extract GCS HTML links
        for m_gcs in GCS_HTML_URL_RE.finditer(line):
            url = m_gcs.group(0).rstrip(".,;]")
            if url in seen_urls:
                continue
            seen_urls.add(url)
            fname = urllib.parse.unquote(urllib.parse.urlsplit(url).path.rsplit("/", 1)[-1])
            gcs_entries.append({"url": url, "filename": fname, "row_hint": str(idx)})
            if not course_code:
                m_fc = re.match(r"^(P-[A-Z0-9]+-[A-Z0-9]+)_", fname, re.I)
                if m_fc:
                    course_code = m_fc.group(1).upper()

    return {
        "spreadsheet_id": sheet_id,
        "spreadsheet_url": sheet_url,
        "course_code": course_code,
        "course_title": course_title,
        "linked_branch": linked_branch,
        "linked_branch_row": linked_branch_row,
        "gcs_entries": gcs_entries,
    }


class _VisibleTextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._skip_depth = 0
        self.chunks: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() in ("script", "style", "noscript", "svg"):
            self._skip_depth += 1

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() in ("script", "style", "noscript", "svg") and self._skip_depth > 0:
            self._skip_depth -= 1

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0:
            s = data.strip()
            if s:
                self.chunks.append(s)


def extract_visible_text(raw_html: str) -> str:
    parser = _VisibleTextExtractor()
    parser.feed(raw_html or "")
    return re.sub(r"\s+", " ", " ".join(parser.chunks)).strip()


def normalize_html_for_parity(raw_html: str) -> str:
    """Normalize base64-inlined image payloads and reference-assets paths for parity diffing."""
    text = (raw_html or "").replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(
        r"data:image/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+",
        "__IMAGE_PAYLOAD__",
        text,
    )
    text = re.sub(
        r"""(['"])(?:\./)?reference-assets/[^'"]+\1""",
        r"\1__IMAGE_PAYLOAD__\1",
        text,
    )
    text = re.sub(
        r"""url\((['"]?)(?:\./)?reference-assets/[^)'"]+\1\)""",
        "url(__IMAGE_PAYLOAD__)",
        text,
    )
    return text


def compare_html_parity(gcs_html: str, repo_html: str) -> dict[str, Any]:
    vis_gcs = extract_visible_text(gcs_html)
    vis_repo = extract_visible_text(repo_html)
    vis_same = vis_gcs == vis_repo

    norm_gcs = normalize_html_for_parity(gcs_html).splitlines()
    norm_repo = normalize_html_for_parity(repo_html).splitlines()
    diff = list(difflib.unified_diff(norm_gcs, norm_repo, lineterm="", n=0))
    changed_lines = sum(
        1
        for line in diff
        if (line.startswith("+") and not line.startswith("+++"))
        or (line.startswith("-") and not line.startswith("---"))
    )
    return {
        "visible_text_identical": vis_same,
        "diff_lines": changed_lines,
        "matched": vis_same and changed_lines == 0,
    }


def _fetch_gcs_html(url: str) -> tuple[str | None, str]:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "CLS-ID-Hub-PeerReview/1.0"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = resp.read()
        return data.decode("utf-8", errors="replace"), ""
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        return None, str(exc)


def _branch_commit_lag(repo_dir: Path, older_ref: str, newer_ref: str) -> int:
    proc = subprocess.run(
        ["git", "-C", str(repo_dir), "rev-list", "--count", f"{older_ref}..{newer_ref}"],
        capture_output=True,
        text=True,
        timeout=10,
        check=False,
    )
    if proc.returncode == 0 and proc.stdout.strip().isdigit():
        return int(proc.stdout.strip())
    return 0


def run_parity_check(
    repo_dir: Path,
    course_code: str,
    gcs_entries: list[dict[str, str]],
    linked_branch: str = "",
    linked_branch_row: int = 0,
    preferred_branch: str = "",
) -> dict[str, Any]:
    """Compare live GCS HTML files against candidate GitHub remote branches without touching checkout."""
    repo = repo_dir.resolve()
    code = normalize_course_code(course_code)
    hygiene_warnings: list[str] = []

    remote_branches = list_remote_branches(repo)
    branch_names = [b["name"] for b in remote_branches]

    # Build ordered candidate branch list
    candidates: list[str] = []
    for cand in (preferred_branch, linked_branch):
        clean = (cand or "").strip()
        if clean.startswith("origin/"):
            clean = clean[len("origin/"):]
        if clean and clean not in ("auto", "__auto__") and clean not in candidates:
            candidates.append(clean)

    # Also prioritize branches that share prefix/words with linked_branch or course_code
    if linked_branch:
        base_prefix = linked_branch.lower().split("-")[0]
        for bn in branch_names:
            low = bn.lower()
            if (linked_branch.lower() in low or (base_prefix and low.startswith(base_prefix))) and bn not in candidates:
                candidates.append(bn)
    for bn in branch_names:
        if code.lower() in bn.lower() and bn not in candidates:
            candidates.append(bn)
    if "main" in branch_names and "main" not in candidates:
        candidates.append("main")
    candidates = candidates[:10]

    # If no GCS URLs exist, verify branch existence only
    if not gcs_entries:
        chosen = candidates[0] if candidates else "main"
        fetch_remote_branch(repo, chosen)
        sha = _resolve_git_commit(repo, f"origin/{chosen}")
        return {
            "checked_at": _now_iso(),
            "mode": "branch_only",
            "all_matched": False,
            "matched_branch": f"origin/{chosen}" if sha else "",
            "commit_sha": sha,
            "hygiene_warnings": [
                "No live GCS HTML URLs were provided. Worktree opened in branch-only preview mode."
            ],
            "pages": [],
        }

    # Download GCS HTML files once
    gcs_payloads: list[tuple[dict[str, str], str | None, str]] = []
    for entry in gcs_entries:
        content, err = _fetch_gcs_html(entry["url"])
        gcs_payloads.append((entry, content, err))

    best_branch = ""
    best_sha = ""
    best_pages: list[dict[str, Any]] = []
    best_score = (-1, -10**9)

    for bn in candidates:
        fetch_remote_branch(repo, bn)
        git_ref = f"origin/{bn}"
        sha = _resolve_git_commit(repo, git_ref)
        if not sha:
            continue

        tree_files = _list_git_tree_course_files(repo, sha, code)
        if not tree_files:
            continue
        by_name = {Path(p).name: p for p in tree_files}

        page_results: list[dict[str, Any]] = []
        matched_count = 0
        total_diff = 0
        for entry, gcs_html, fetch_err in gcs_payloads:
            fname = entry["filename"]
            rel_path = by_name.get(fname, f"course_content/{code}/{fname}")
            repo_html = _read_git_blob_text(repo, sha, rel_path)
            if fetch_err or gcs_html is None:
                page_results.append(
                    {
                        "filename": fname,
                        "gcs_url": entry["url"],
                        "status": "gcs_error",
                        "visible_text_identical": False,
                        "diff_lines": -1,
                        "error": fetch_err or "Could not fetch GCS file",
                    }
                )
                total_diff += 1000
            elif repo_html is None:
                page_results.append(
                    {
                        "filename": fname,
                        "gcs_url": entry["url"],
                        "status": "missing_in_branch",
                        "visible_text_identical": False,
                        "diff_lines": -1,
                        "error": f"File not found on {git_ref}",
                    }
                )
                total_diff += 1000
            else:
                cmp = compare_html_parity(gcs_html, repo_html)
                if cmp["matched"]:
                    matched_count += 1
                total_diff += cmp["diff_lines"]
                page_results.append(
                    {
                        "filename": fname,
                        "gcs_url": entry["url"],
                        "status": "matched" if cmp["matched"] else "diff",
                        "visible_text_identical": cmp["visible_text_identical"],
                        "diff_lines": cmp["diff_lines"],
                        "error": "",
                    }
                )

        score = (matched_count, -total_diff)
        if score > best_score:
            best_score = score
            best_branch = git_ref
            best_sha = sha
            best_pages = page_results
        if matched_count == len(gcs_payloads):
            break

    all_matched = bool(best_pages) and all(p["status"] == "matched" for p in best_pages)

    # Check if Course Map linked branch differs from best matched branch
    if linked_branch and best_branch:
        linked_clean = linked_branch[len("origin/"):] if linked_branch.startswith("origin/") else linked_branch
        matched_clean = best_branch[len("origin/"):] if best_branch.startswith("origin/") else best_branch
        if linked_clean != matched_clean:
            fetch_remote_branch(repo, linked_clean)
            lag = _branch_commit_lag(repo, f"origin/{linked_clean}", best_branch)
            row_note = f" (Row {linked_branch_row})" if linked_branch_row else ""
            lag_note = f" ({lag} commits behind)" if lag > 0 else ""
            hygiene_warnings.append(
                f"Course Map{row_note} links to branch {linked_clean}{lag_note}, whereas live GCS pages match {matched_clean}."
            )

    return {
        "checked_at": _now_iso(),
        "mode": "gcs_vs_github",
        "all_matched": all_matched,
        "matched_branch": best_branch,
        "commit_sha": best_sha,
        "hygiene_warnings": hygiene_warnings,
        "pages": best_pages,
    }


# ---------------------------------------------------------------------------
# Worktree Page Discovery, Image/Alt Inspector & Instant Deterministic Pre-Checks
# ---------------------------------------------------------------------------


def _extract_html_title(raw_html: str, fallback: str) -> str:
    m_h1 = re.search(r"<h1\b[^>]*>(.*?)</h1>", raw_html, re.I | re.S)
    if m_h1:
        cleaned = re.sub(r"<[^>]+>", "", m_h1.group(1))
        cleaned = html_mod.unescape(re.sub(r"\s+", " ", cleaned)).strip()
        if cleaned:
            return cleaned
    m_t = re.search(r"<title\b[^>]*>(.*?)</title>", raw_html, re.I | re.S)
    if m_t:
        cleaned = html_mod.unescape(re.sub(r"\s+", " ", m_t.group(1))).strip()
        if cleaned:
            return cleaned
    return fallback


def _slug_and_tab_for_filename(course_code: str, filename: str) -> tuple[str, str, int]:
    low = filename.lower()
    if "course_introduction" in low or low.endswith("_intro.html") or "_introduction" in low:
        return "course_intro", "Course intro", 0
    m = LESSON_NUM_RE.match(filename)
    if m:
        num = int(m.group(1))
        return f"lesson_{num}", f"Lesson {num}", num
    if "course_summary" in low or low.endswith("_summary.html"):
        return "course_summary", "Course summary", 900
    if "knowledge_check" in low:
        return "knowledge_check", "Knowledge check", 950
    if "discovery_questions" in low:
        return "discovery_questions", "Discovery questions", 960
    stem = re.sub(r"[^a-z0-9]+", "_", Path(filename).stem.lower()).strip("_")
    label = Path(filename).stem.replace(f"{course_code}_", "").replace("_", " ").strip().capitalize()
    return stem or "page", label or filename, 500


def discover_worktree_pages(course_code: str, gcs_filenames: list[str] | None = None) -> list[dict[str, Any]]:
    """Discover ordered HTML pages inside /tmp/review-<CODE>/course_content/<CODE>/."""
    code = normalize_course_code(course_code)
    wt_dir = worktree_dir_for_course(code) / "course_content" / code
    if not wt_dir.is_dir():
        return []

    gcs_set = set(gcs_filenames or [])
    items: list[tuple[int, str, dict[str, Any]]] = []
    for p in sorted(wt_dir.glob("*.html")):
        fname = p.name
        low = fname.lower()
        if low.endswith("_index.html") or low == "index.html" or DRAFT_SUFFIX_RE.search(fname):
            continue
        # If Course Map listed explicit live GCS HTML files, focus default pages on those
        if gcs_set and fname not in gcs_set:
            continue
        slug, tab_title, sort_key = _slug_and_tab_for_filename(code, fname)
        try:
            raw = p.read_text(encoding="utf-8", errors="replace")
        except OSError:
            raw = ""
        page_title = _extract_html_title(raw, tab_title)
        items.append(
            (
                sort_key,
                fname,
                {
                    "slug": slug,
                    "tab_title": tab_title,
                    "page_title": page_title,
                    "filename": fname,
                    "is_manual": False,
                    "google_doc_tab_id": "",
                    "prechecks": {"checked_at": "", "items": []},
                    "findings": [],
                },
            )
        )
    items.sort(key=lambda x: (x[0], x[1]))
    return [entry for _, _, entry in items]


class _AssetParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._in_heading = False
        self._heading_buf: list[str] = []
        self.current_heading = "Page top"
        self.images: list[dict[str, Any]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        attr_map = {k.lower(): (v if v is not None else "") for k, v in attrs}
        if t in ("h1", "h2", "h3", "h4"):
            self._in_heading = True
            self._heading_buf = []
        elif t == "img":
            src = (attr_map.get("src") or "").strip()
            has_alt = "alt" in attr_map
            alt = (attr_map.get("alt") or "").strip()
            aria_hidden = (attr_map.get("aria-hidden") or "").strip().lower() == "true"
            role = (attr_map.get("role") or "").strip().lower()
            self.images.append(
                {
                    "src": src,
                    "has_alt": has_alt,
                    "alt": alt,
                    "aria_hidden": aria_hidden or role == "presentation",
                    "section_heading": self.current_heading,
                }
            )

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() in ("h1", "h2", "h3", "h4") and self._in_heading:
            self._in_heading = False
            heading = re.sub(r"\s+", " ", "".join(self._heading_buf)).strip()
            if heading:
                self.current_heading = heading

    def handle_data(self, data: str) -> None:
        if self._in_heading:
            self._heading_buf.append(data)


def resolve_course_source_dir(course_code: str, desk_path: str = "") -> Path | None:
    """Resolve the best readable course_content/<CODE> directory (linked Desk -> /tmp worktree -> matching Desk)."""
    code = normalize_course_code(course_code)
    fast_candidates: list[Path] = []
    if desk_path:
        fast_candidates.append(Path(desk_path) / "course_content" / code)
    fast_candidates.append(worktree_dir_for_course(code) / "course_content" / code)
    for c in fast_candidates:
        if c.is_dir():
            return c.resolve()
    matched_desk = worktree_manager.find_desk_for_course(code)
    if matched_desk:
        c = Path(matched_desk["path"]) / "course_content" / code
        if c.is_dir():
            return c.resolve()
    return None


def inspect_page_assets(course_code: str, filename: str, desk_path: str = "") -> dict[str, Any]:
    """Extract every <img> tag, alt text, length status, and preview URL from the course HTML page."""
    code = normalize_course_code(course_code)
    course_dir = resolve_course_source_dir(code, desk_path=desk_path)
    if course_dir is None:
        return {"ok": False, "error": "Course folder not found in Desk or worktree", "images": []}
    html_path = (course_dir / Path(filename).name).resolve()
    if not html_path.is_file() or html_path.parent != course_dir:
        return {"ok": False, "error": "HTML file not found in Desk or worktree", "images": []}

    raw = html_path.read_text(encoding="utf-8", errors="replace")
    parser = _AssetParser()
    parser.feed(raw)

    results: list[dict[str, Any]] = []
    for idx, img in enumerate(parser.images, start=1):
        src = img["src"]
        alt = img["alt"]
        alt_len = len(alt)
        is_data = src.startswith("data:image/")
        is_remote = src.startswith("http://") or src.startswith("https://")
        preview_url = ""
        file_exists = False
        file_size_kb = 0.0
        display_src = src

        if is_data:
            preview_url = src
            file_exists = True
            display_src = src.split(",", 1)[0] + " (inline base64)"
        elif is_remote:
            preview_url = src
            file_exists = True
        elif src:
            clean_rel = src.lstrip("./")
            candidate = (course_dir / clean_rel).resolve()
            try:
                candidate.relative_to(course_dir)
                if candidate.is_file():
                    file_exists = True
                    file_size_kb = round(candidate.stat().st_size / 1024.0, 1)
                    rel_posix = candidate.relative_to(course_dir).as_posix()
                    preview_url = f"/peer-review-frame/{urllib.parse.quote(code, safe='')}/{urllib.parse.quote(rel_posix, safe='/')}"
            except ValueError:
                file_exists = False

        warnings: list[str] = []
        if not file_exists:
            warnings.append("Image file missing in worktree")
        if not img["has_alt"] and not img["aria_hidden"]:
            warnings.append("Missing alt attribute")
        elif alt_len > 125:
            warnings.append(f"Alt text exceeds 125 characters ({alt_len} chars)")
        if re.search(r"\b(editorial\s+(?:black-)?ink|editorial\s+illustration|vector\s+illustration\s+representing)\b", alt, re.I):
            warnings.append("Possible template alt text (check visual match against artwork)")

        results.append(
            {
                "index": idx,
                "section_heading": img["section_heading"],
                "src": display_src,
                "raw_src": "" if is_data else src,
                "preview_url": preview_url,
                "file_exists": file_exists,
                "file_size_kb": file_size_kb,
                "alt": alt,
                "alt_length": alt_len,
                "is_decorative": bool(img["aria_hidden"] or (img["has_alt"] and alt == "")),
                "warnings": warnings,
            }
        )

    return {"ok": True, "filename": html_path.name, "count": len(results), "images": results}


def _extract_script_string_literals(raw_html: str) -> str:
    """Pull human-readable text literals from inline JS data objects (cards, FAQs, Pro Tips)."""
    chunks: list[str] = []
    # Strip huge inline base64 data URIs before scanning scripts
    for m_script in re.finditer(r"<script\b[^>]*>(.*?)</script>", raw_html, re.I | re.S):
        body = m_script.group(1)
        if len(body) > 200_000:
            body = re.sub(r"data:image/[A-Za-z0-9.+-]+;base64,[A-Za-z0-9+/=]+", "", body)
        for m_str in re.finditer(r'"([^"\\\n]{12,400})"|\'([^\'\\\n]{12,400})\'|`([^`\\\n]{12,400})`', body):
            s = m_str.group(1) or m_str.group(2) or m_str.group(3) or ""
            # Filter out CSS selectors, SVG paths, URLs, and code boilerplate
            if re.search(r"^(?:https?://|data:|M\d|rgba?\(|#[0-9a-f]{3,8}|[.#][a-z_-]+)", s, re.I):
                continue
            if " " not in s:
                continue
            chunks.append(s)
    return "\n".join(chunks)


def run_page_prechecks(course_code: str, filename: str, existing_promoted: dict[str, str] | None = None, desk_path: str = "") -> dict[str, Any]:
    """Run instant deterministic CLS pre-checks on a worktree or Desk HTML page."""
    code = normalize_course_code(course_code)
    course_dir = resolve_course_source_dir(code, desk_path=desk_path)
    if course_dir is None:
        return {"checked_at": _now_iso(), "items": [], "error": "Course folder not found in Desk or worktree"}
    html_path = (course_dir / Path(filename).name).resolve()
    if not html_path.is_file() or html_path.parent != course_dir:
        return {"checked_at": _now_iso(), "items": [], "error": "HTML file not found in Desk or worktree"}

    raw = html_path.read_text(encoding="utf-8", errors="replace")
    visible = extract_visible_text(raw)
    script_strings = _extract_script_string_literals(raw)
    combined_copy = visible + "\n" + script_strings
    promoted_map = existing_promoted or {}
    items: list[dict[str, Any]] = []

    def add_hit(
        rule_id: str,
        title: str,
        severity: str,
        count: int,
        detail: str,
        category: str,
        section: str,
        location: str,
        issue: str,
        solution: str,
    ) -> None:
        items.append(
            {
                "id": rule_id,
                "title": title,
                "severity": severity,
                "count": count,
                "detail": detail,
                "suggested_category": category,
                "suggested_section": section,
                "suggested_location": location,
                "suggested_issue": issue,
                "suggested_solution": solution,
                "promoted_finding_id": promoted_map.get(rule_id, ""),
            }
        )

    # 1. Em dashes in learner copy / scripts
    em_visible = visible.count("\u2014")
    em_script = script_strings.count("\u2014")
    em_total = em_visible + em_script
    if em_total > 0:
        samples = [m.group(0).strip() for m in re.finditer(r"[^.\n]{0,30}\u2014[^.\n]{0,30}", combined_copy)][:3]
        sample_note = "; ".join(f'"{s}"' for s in samples)
        add_hit(
            "em_dash",
            "Em dashes in learner-facing copy",
            "error",
            em_total,
            f"{em_total} em dashes detected ({em_visible} in visible HTML, {em_script} in interactive data/references).",
            "Writing",
            "p0",
            "Throughout the page (prose, references, or interactive cards)",
            f"Forbidden em dashes appear {em_total} times in learner-facing text or references (examples: {sample_note}). CLS writing standards prohibit em dashes everywhere.",
            "Consider replacing every em dash with a comma, colon, parentheses, or separate sentence.",
        )

    # 2. Visual / sensory verbs in interactive labels and cues
    visual_patterns = [
        (r"\bShow the answer\b", '"Show the answer"'),
        (r"\bShow [Aa]ll(?: [Aa]rrows)?\b", '"Show all"'),
        (r"\bto view\b", '"to view"'),
        (r"\bWhat to watch out for\b", '"What to watch out for"'),
        (r"\blook for the\b", '"look for"'),
    ]
    vis_hits: list[str] = []
    vis_total = 0
    for pat, lbl in visual_patterns:
        c = len(re.findall(pat, combined_copy))
        if c > 0:
            vis_total += c
            vis_hits.append(f"{lbl} ({c})")
    if vis_total > 0:
        add_hit(
            "visual_verbs",
            "Visual or sensory verbs in interactive controls and cues",
            "error",
            vis_total,
            "Found: " + ", ".join(vis_hits),
            "Writing",
            "p0",
            "Interactive labels and cues (throughout page)",
            f"Interactive controls and cues rely on visual verbs that assume sight: {', '.join(vis_hits)}.",
            "Consider replacing visual verbs with task-oriented labels such as 'Open answer', 'Expand all', 'enlarge the diagram', or 'Key guardrails'.",
        )

    # 3. CLS Global English / forbidden phrases
    ge_patterns = [
        (r"\bKeep\b[^.]{0,40}\bin mind\b", '"Keep ... in mind"'),
        (r"\bvia\b", '"via"'),
        (r"\brather than\b", '"rather than"'),
        (r"\bpre-built\b", '"pre-built"'),
        (r"\bOn paper\b", '"On paper"'),
        (r"\bchatty\b", '"chatty"'),
        (r"\bstraight away\b", '"straight away"'),
        (r"(?:^|[.!?]\s+)Once\s", '"Once" meaning "After"'),
    ]
    ge_hits: list[str] = []
    ge_total = 0
    for pat, lbl in ge_patterns:
        c = len(re.findall(pat, visible))
        if c > 0:
            ge_total += c
            ge_hits.append(f"{lbl} ({c})")
    if ge_total > 0:
        add_hit(
            "global_english",
            "CLS Global English and localization phrases",
            "warning",
            ge_total,
            "Found in visible text: " + ", ".join(ge_hits),
            "Writing",
            "p1",
            "Throughout the lesson",
            f"Recurring phrases conflict with CLS Global English guidelines: {', '.join(ge_hits)}.",
            "Consider replacing 'via' with 'using', 'rather than' with 'instead of', 'Once' with 'After', 'pre-built' with 'prebuilt', and idioms with plain English.",
        )

    # 4. Inline knowledge check (for numbered lesson pages)
    is_lesson = bool(LESSON_NUM_RE.match(html_path.name))
    if is_lesson:
        body_no_style_script = re.sub(r"<(style|script)\b[^>]*>.*?</\1>", "", raw, flags=re.I | re.S)
        has_kc = bool(
            re.search(r"knowledge\s+check|check\s+your\s+understanding", visible, re.I)
            or re.search(r'class="[^"]*\b(?:quiz-question|kc-question|kc-card|kc-classify-card|kc-order-card)\b', body_no_style_script, re.I)
        )
        if not has_kc:
            add_hit(
                "missing_kc",
                "Missing inline knowledge check",
                "warning",
                1,
                "No inline knowledge check widget or heading detected on this numbered lesson page.",
                "Writing",
                "p1",
                "Overall lesson structure",
                "This lesson does not include an inline knowledge check assessing its learning objectives, which reduces standalone reusability.",
                "Consider adding a brief inline knowledge check so learners can verify mastery of the lesson objectives on the page.",
            )

    # 5. Image alt text checks
    assets = inspect_page_assets(code, html_path.name, desk_path=desk_path)
    bad_alt = [img for img in assets.get("images") or [] if img.get("warnings")]
    if bad_alt:
        details = "; ".join(f"{img['section_heading']}: {', '.join(img['warnings'])}" for img in bad_alt[:4])
        add_hit(
            "image_alt",
            "Image alt-text warnings",
            "error" if any("missing" in w.lower() or "template" in w.lower() for img in bad_alt for w in img["warnings"]) else "warning",
            len(bad_alt),
            details,
            "Graphics",
            "p0",
            "Section illustrations",
            f"{len(bad_alt)} image(s) triggered alt-text or asset warnings: {details}.",
            "Consider inspecting each illustration in the Images & alt text tab and writing accurate alt text under 125 characters (or marking decorative art as decorative).",
        )

    # 6. Course-level product naming & first-mention-only expansion check
    slug_cur, _, order_cur = _slug_and_tab_for_filename(code, html_path.name)
    is_course_intro = slug_cur == "course_intro"
    cxas_count = len(re.findall(r"\bCXAS\b", combined_copy))
    has_cx_short = "CX Agent Studio" in visible
    has_cx_intact = bool(re.search(r"Customer Experience Agent Studio\s*\(CX Agent Studio\)", visible))
    has_cx_split = bool(re.search(r"Customer Experience\s*\(CX\)\s*Agent Studio", visible))

    naming_parts: list[str] = []
    if has_cx_split:
        naming_parts.append("splits the product name as 'Customer Experience (CX) Agent Studio'")
    if cxas_count > 0:
        naming_parts.append(f"uses unapproved abbreviation 'CXAS' ({cxas_count} times)")
    if is_course_intro and has_cx_short and not has_cx_intact:
        naming_parts.append(
            "uses 'CX Agent Studio' in Course introduction without defining 'Customer Experience Agent Studio (CX Agent Studio)' on first course mention"
        )
    elif not is_course_intro and has_cx_intact:
        naming_parts.append(
            "re-expands 'Customer Experience Agent Studio (CX Agent Studio)' after Course introduction (use 'CX Agent Studio' only)"
        )

    # Cross-course duplicate acronym/product expansion check (compare against earlier pages in course order)
    _exp_re = re.compile(
        r"\b([A-Z][A-Za-z0-9\-]+(?:\s+(?:and|of|for|to|in|as|the|[A-Z0-9][A-Za-z0-9\-]*)){0,6})\s*\(([A-Z][A-Za-z0-9\-]{1,12})\)"
    )

    def _main_expansions(raw_text: str) -> dict[str, str]:
        m_main = re.search(r"<main\b[^>]*>(.*?)</main>", raw_text, re.I | re.S)
        scope = m_main.group(1) if m_main else raw_text
        scope = re.sub(r"<(script|style|pre|svg)\b[^>]*>.*?</\1>", " ", scope, flags=re.I | re.S)
        scope = re.sub(r"<[^>]+>", " ", scope)
        found: dict[str, str] = {}
        for mm in _exp_re.finditer(scope):
            abbr = mm.group(2).strip()
            # Keep genuine acronyms/short codes (at least 2 uppercase letters or digits, e.g. MCP, A2A, ADK, OIDC, SCRAPI, IDOR, RAG)
            if sum(1 for ch in abbr if ch.isupper() or ch.isdigit()) < 2:
                continue
            found.setdefault(abbr.upper(), f"{mm.group(1).strip()} ({abbr})")
        return found

    earlier_defined: dict[str, str] = {}
    if not is_course_intro:
        siblings = sorted(
            course_dir.glob(f"{code}_*.html"),
            key=lambda p: (_slug_and_tab_for_filename(code, p.name)[2], p.name),
        )
        for sib in siblings:
            s_slug, s_tab, s_order = _slug_and_tab_for_filename(code, sib.name)
            if s_order >= order_cur or sib.name == html_path.name:
                continue
            if s_slug == "index" or "discovery" in sib.name.lower() or "quiz" in sib.name.lower():
                continue
            try:
                sib_exps = _main_expansions(sib.read_text(encoding="utf-8", errors="replace"))
                for k, v in sib_exps.items():
                    earlier_defined.setdefault(k, f"{v} in {s_tab}")
            except OSError:
                continue

    cur_exps = _main_expansions(raw)
    dup_exps = [
        f"'{cur_exps[k]}' (already defined as {earlier_defined[k]})"
        for k in cur_exps
        if k in earlier_defined and k not in ("CX AGENT STUDIO",)
    ]
    if dup_exps:
        naming_parts.append("re-expands terms already defined earlier in the course: " + ", ".join(dup_exps[:5]))

    if naming_parts:
        detail_str = "; ".join(naming_parts)
        detail_str = (detail_str[0].upper() + detail_str[1:]) if detail_str else ""
        add_hit(
            "product_naming",
            "Course-level product naming and first-mention check",
            "error" if (has_cx_split or cxas_count > 0 or (is_course_intro and has_cx_short and not has_cx_intact)) else "warning",
            max(1, cxas_count + len(dup_exps) + (1 if (has_cx_split or (not is_course_intro and has_cx_intact) or (is_course_intro and has_cx_short and not has_cx_intact)) else 0)),
            detail_str + ".",
            "Writing",
            "p0" if (has_cx_split or cxas_count > 0) else "p1",
            "Introduction and body text",
            "Course-level naming needs cleanup: " + "; ".join(naming_parts) + ".",
            "Define each Google Cloud product name and domain acronym intact once at its first course mention (usually Course introduction), then use only the short form across subsequent lessons and the Course summary.",
        )

    # 7. Footnote sequential ordering check
    sup_nums = [
        int(m.group(1))
        for m in re.finditer(r"<sup\b[^>]*>\s*(?:<a\b[^>]*>\s*)?\[?(\d+)\]?\s*(?:</a>\s*)?</sup>", raw, re.I)
    ]
    if sup_nums and sup_nums[0] != 1:
        add_hit(
            "footnote_order",
            "Inline footnotes do not start at [1]",
            "warning",
            len(sup_nums),
            f"First inline footnote is [{sup_nums[0]}] (sequence starts: {', '.join(f'[{n}]' for n in sup_nums[:6])}).",
            "Writing",
            "p1",
            "Throughout the lesson",
            f"Inline footnote citations start at [{sup_nums[0]}] instead of [1], making reference verification harder.",
            "Consider renumbering inline footnotes sequentially starting at [1] in order of first appearance.",
        )

    # 8. Abrupt prerequisite heading ("To know before you begin")
    if re.search(r"To know before you begin", visible, re.I):
        add_hit(
            "abrupt_prereq_heading",
            'Heading "To know before you begin"',
            "warning",
            1,
            'Found "To know before you begin" heading.',
            "Writing",
            "p1",
            "To know before you begin",
            'The prerequisite heading "To know before you begin" reads abruptly compared to standard CLS orientation headings.',
            'Consider renaming "To know before you begin" to "Before you begin" or "Prerequisites".',
        )

    return {
        "checked_at": _now_iso(),
        "items": items,
    }


# ---------------------------------------------------------------------------
# Live Guardrail Validator
# ---------------------------------------------------------------------------


def validate_finding_guardrails(finding: dict[str, Any]) -> list[dict[str, str]]:
    """Validate a single finding against CLS Peer Review guardrails."""
    if finding.get("cut"):
        return []
    warnings: list[dict[str, str]] = []
    section = str(finding.get("section") or "p1")
    category = str(finding.get("category") or "Writing")
    location = str(finding.get("location") or "")
    issue = str(finding.get("issue") or "")
    solution = str(finding.get("suggested_solution") or "")
    links = finding.get("issue_links") or []

    combined = "\n".join(
        [location, issue, solution] + [str(lk.get("label") or "") for lk in links if isinstance(lk, dict)]
    )
    if "\u2014" in combined:
        warnings.append(
            {
                "code": "em_dash",
                "message": "Em dash found. Replace with a comma, colon, parentheses, or separate sentence.",
            }
        )

    if re.search(r"\bconsider\b", solution, re.I):
        warnings.append(
            {
                "code": "imperative_wording",
                "message": "Suggested solution contains 'Consider'. Use a direct imperative action verb (Section 6 Sheet standard).",
            }
        )

    if category not in ("Technical accuracy",) and section != "tech":
        prose = issue + "\n" + solution
        if re.search(
            r"\b\d+px\b|<\/?(?:div|span|p|button|svg|details|summary|table)\b|border-radius|cursor:\s*pointer|font-size|background-color",
            prose,
            re.I,
        ):
            warnings.append(
                {
                    "code": "jargon",
                    "message": "Technical CSS/HTML/px jargon detected in ID review feedback. Use plain English instead.",
                }
            )

    valid_links = [lk for lk in links if isinstance(lk, dict) and str(lk.get("url") or "").strip()]
    if section == "tech" and len(valid_links) > 1:
        warnings.append(
            {
                "code": "too_many_links",
                "message": "Technical accuracy rows should have at most 1 official docs.cloud.google.com link.",
            }
        )
    for lk in valid_links:
        url = str(lk.get("url") or "").strip()
        if not url.startswith("https://docs.cloud.google.com/"):
            warnings.append(
                {
                    "code": "non_official_url",
                    "message": f"Source link must start with https://docs.cloud.google.com/ (got: {url}).",
                }
            )

    # Check long unbroken code tokens that trigger wrap breaks in 180pt Google Doc columns
    for tok in re.split(r"\s+", issue + " " + solution):
        clean_tok = tok.strip(".,;:()[]\"'`")
        if len(clean_tok) > 27 and not clean_tok.startswith("http"):
            warnings.append(
                {
                    "code": "long_token",
                    "message": f"Long unbroken token ({len(clean_tok)} chars: {clean_tok[:20]}...) may cause wrap breaks in 180pt Google Doc columns.",
                }
            )
            break

    return warnings


# ---------------------------------------------------------------------------
# Review Store CRUD
# ---------------------------------------------------------------------------


def _enrich_review_summary(data: dict[str, Any]) -> dict[str, Any]:
    code = str(data.get("course_code") or "")
    wt_live = get_worktree_info(code) if code else {"exists": False, "path": "", "commit_sha": ""}
    wt = dict(data.get("worktree") or {})
    wt["exists"] = wt_live["exists"]
    wt["path"] = wt_live["path"] or wt.get("path") or ""
    if wt_live["commit_sha"]:
        wt["commit_sha"] = wt_live["commit_sha"]

    counts = {"p0": 0, "p1": 0, "p2": 0, "tech": 0, "total": 0, "cut": 0, "guardrail_warnings": 0}
    pages = data.get("pages") or []
    audited_pages = 0
    for pg in pages:
        pg_findings = pg.get("findings") or []
        if pg_findings or (pg.get("prechecks") or {}).get("checked_at"):
            audited_pages += 1
        for f in pg_findings:
            if f.get("cut"):
                counts["cut"] += 1
                continue
            sec = f.get("section") if f.get("section") in VALID_SECTIONS else "p1"
            counts[sec] += 1
            counts["total"] += 1
            counts["guardrail_warnings"] += len(validate_finding_guardrails(f))

    parity = data.get("parity") or {}
    parity_pages = parity.get("pages") or []
    matched_pages = sum(1 for p in parity_pages if p.get("status") == "matched")

    return {
        "course_code": code,
        "course_title": str(data.get("course_title") or code),
        "status": str(data.get("status") or "active"),
        "created_at": str(data.get("created_at") or ""),
        "updated_at": str(data.get("updated_at") or ""),
        "page_count": len(pages),
        "audited_pages": audited_pages,
        "counts": counts,
        "worktree": wt,
        "parity": {
            "mode": str(parity.get("mode") or ""),
            "all_matched": bool(parity.get("all_matched")),
            "matched_count": matched_pages,
            "total_gcs": len(parity_pages),
            "matched_branch": str(parity.get("matched_branch") or ""),
            "hygiene_warnings": list(parity.get("hygiene_warnings") or []),
            "checked_at": str(parity.get("checked_at") or ""),
        },
        "google_doc": data.get("google_doc") or {},
        "google_sheet": data.get("google_sheet") or {},
        "fix_mode": data.get("fix_mode") or {"mode": "readonly"},
        "jetski_audit": data.get("jetski_audit") or {},
    }


def list_reviews() -> list[dict[str, Any]]:
    PEER_REVIEWS_DIR.mkdir(parents=True, exist_ok=True)
    summaries: list[dict[str, Any]] = []
    for jf in sorted(PEER_REVIEWS_DIR.glob("*.json")):
        try:
            data = json.loads(jf.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if isinstance(data, dict) and data.get("course_code"):
            summaries.append(_enrich_review_summary(data))
    summaries.sort(key=lambda s: (0 if s["status"] == "active" else 1, s.get("updated_at") or ""), reverse=False)
    # Active first, newest updated_at first within each group
    summaries.sort(key=lambda s: (0 if s["status"] == "active" else 1, -(dt.datetime.fromisoformat(s["updated_at"]).timestamp() if s.get("updated_at") else 0.0)))
    return summaries


def load_review_light(course_code: str) -> dict[str, Any] | None:
    """Fast JSON-only load for prompt generation (skips Git worktree & full-course HTML autofix scans)."""
    path = review_file_path(course_code)
    if not path.is_file():
        return None
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        return None
    for pg in data.get("pages") or []:
        for f in pg.get("findings") or []:
            hydrate_finding_solution_actions(f)
    data["file_mtime"] = path.stat().st_mtime
    return data


def toggle_solution_action_fast(
    course_code: str,
    page_slug: str,
    finding_id: str,
    action_id: str,
    checked: bool | None = None,
) -> dict[str, Any]:
    """Fast atomic toggle of a single Suggested solution action checkbox without full-course HTML re-annotation."""
    code = normalize_course_code(course_code)
    path = review_file_path(code)
    with _get_lock(code):
        if not path.is_file():
            raise ValueError(f"Peer review not found for {code}")
        data = json.loads(path.read_text(encoding="utf-8"))
        page = next((p for p in data.get("pages") or [] if p.get("slug") == page_slug), None)
        if page is None:
            raise ValueError(f"Page tab not found: {page_slug}")
        target = next((f for f in page.get("findings") or [] if f.get("id") == finding_id), None)
        if target is None:
            raise ValueError(f"Finding not found: {finding_id}")
        if is_finding_resolved(target):
            raise ValueError("This finding is resolved. Undo it first before changing selected actions.")
        if target.get("cut"):
            raise ValueError("Restore this cut finding before changing selected actions.")

        hydrate_finding_solution_actions(target)
        acts = list(target.get("solution_actions") or [])
        matched = next((a for a in acts if a.get("id") == action_id), None)
        if matched is None:
            raise ValueError(f"Action option not found: {action_id}")
        matched["checked"] = (not bool(matched.get("checked"))) if checked is None else bool(checked)

        now = _now_iso()
        target["updated_at"] = now
        is_custom = bool(target.get("solution_actions_custom", False))
        if is_custom:
            target["solution_actions"] = acts
            target["solution_actions_custom"] = True
        elif any(a.get("checked") for a in acts):
            target["solution_actions"] = acts
            target.pop("solution_actions_custom", None)
        else:
            target.pop("solution_actions", None)
            target.pop("solution_actions_custom", None)

        data["updated_at"] = now
        _atomic_write_json(path, data)
        return {
            "ok": True,
            "file_mtime": path.stat().st_mtime,
            "finding_id": finding_id,
            "solution_actions": acts,
            "solution_actions_custom": is_custom,
        }


def load_review(course_code: str, repo_dir: Path | None = None) -> dict[str, Any] | None:
    path = review_file_path(course_code)
    if not path.is_file():
        return None
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        return None
    repo = (repo_dir or worktree_manager.get_active_desk_path()).resolve()
    wt_live = get_worktree_info(course_code)
    wt = dict(data.get("worktree") or {})
    wt["exists"] = wt_live["exists"]
    wt["path"] = wt_live["path"]
    if wt_live["commit_sha"]:
        wt["commit_sha"] = wt_live["commit_sha"]

    desks = worktree_manager.list_desks()
    matching_desks = [d for d in desks if course_code in (d.get("course_codes") or [])]
    fix_cfg = dict(data.get("fix_mode") or {})
    mode = str(fix_cfg.get("mode") or "readonly")
    if mode not in ("readonly", "desk", "local_repo", "worktree_sandbox"):
        mode = "readonly"
    saved_desk_path = str(fix_cfg.get("desk_path") or "").strip()
    if not saved_desk_path and matching_desks:
        non_main = [d for d in matching_desks if not d["is_main"]]
        saved_desk_path = (non_main[0] if non_main else matching_desks[0])["path"]

    source_dir = resolve_course_source_dir(course_code, desk_path=saved_desk_path)
    wt["source_available"] = source_dir is not None
    wt["source_path"] = str(source_dir) if source_dir else ""
    data["worktree"] = wt

    matched_desk_obj = next((d for d in desks if d["path"] == saved_desk_path), None)
    fix_cfg["mode"] = mode
    fix_cfg["desk_path"] = saved_desk_path
    fix_cfg["desk_label"] = matched_desk_obj["short_label"] if matched_desk_obj else ""
    fix_cfg["desk_branch"] = matched_desk_obj["branch"] if matched_desk_obj else ""
    fix_cfg["matching_desks"] = [
        {"id": d["id"], "short_label": d["short_label"], "label": d["label"], "path": d["path"], "branch": d["branch"], "is_main": d["is_main"], "dirty_count": d["dirty_count"]}
        for d in matching_desks
    ]
    fix_cfg["undo"] = peer_review_autofix.has_undo_snapshot(course_code)
    html_undo_ids = peer_review_autofix.has_html_undo_ids(course_code)
    data["fix_mode"] = fix_cfg
    data.setdefault("google_sheet", {})

    for pg in data.get("pages") or []:
        for f in pg.get("findings") or []:
            sec = str(f.get("section") or "p1")
            if sec == "tech":
                f["category"] = "Technical accuracy"
                if f.get("ta_priority") not in VALID_TA_PRIORITIES:
                    f["ta_priority"] = "Check"
                if f.get("status") not in VALID_TA_STATUSES:
                    f["status"] = "Needs TA check"
            else:
                if f.get("category") == "Graphics":
                    mapped_cat, mapped_sub = peer_review_sheet_export.infer_sheet_category_and_sub(f)
                    f["category"] = mapped_cat
                    if not f.get("sub_category"):
                        f["sub_category"] = mapped_sub
                if f.get("status") not in VALID_ID_STATUSES:
                    f["status"] = "Open"
                f.setdefault("sub_category", "")
            f.setdefault("notes", "")
            hydrate_finding_solution_actions(f)
            f["has_html_undo"] = f.get("id") in html_undo_ids
            f["guardrails"] = validate_finding_guardrails(f)
        peer_review_autofix.annotate_page_autofix(repo, course_code, pg, mode, wt["path"], desk_path=saved_desk_path)

    data["summary"] = _enrich_review_summary(data)
    data["file_mtime"] = path.stat().st_mtime
    return data


def save_review(course_code: str, data: dict[str, Any]) -> dict[str, Any]:
    code = normalize_course_code(course_code)
    path = review_file_path(code)
    clean = json.loads(json.dumps(data))
    clean.pop("summary", None)
    clean.pop("file_mtime", None)
    if isinstance(clean.get("fix_mode"), dict):
        clean["fix_mode"] = {
            "mode": clean["fix_mode"].get("mode") or "readonly",
            "desk_path": clean["fix_mode"].get("desk_path") or "",
        }
    if isinstance(clean.get("worktree"), dict):
        clean["worktree"].pop("source_available", None)
        clean["worktree"].pop("source_path", None)
    for pg in clean.get("pages") or []:
        for f in pg.get("findings") or []:
            f.pop("guardrails", None)
            f.pop("autofix", None)
            f.pop("has_html_undo", None)
            acts = _normalize_solution_actions(f.get("solution_actions"))
            is_custom = bool(f.get("solution_actions_custom", False))
            if is_custom:
                f["solution_actions"] = acts
                f["solution_actions_custom"] = True
            elif acts and any(a.get("checked") for a in acts):
                f["solution_actions"] = acts
                f.pop("solution_actions_custom", None)
            else:
                f.pop("solution_actions", None)
                f.pop("solution_actions_custom", None)
    clean["updated_at"] = _now_iso()
    _atomic_write_json(path, clean)
    return load_review(code) or clean


def create_or_start_review(
    repo_dir: Path,
    *,
    course_map_url: str = "",
    course_code: str = "",
    course_title: str = "",
    branch: str = "",
    google_doc_url: str = "",
) -> dict[str, Any]:
    """Start a new peer review: read Course Map, verify GCS vs. GitHub parity, create /tmp worktree, run pre-checks."""
    cm_info: dict[str, Any] = {
        "spreadsheet_id": "",
        "spreadsheet_url": "",
        "linked_branch": "",
        "linked_branch_row": 0,
        "gcs_entries": [],
    }
    if course_map_url.strip():
        cm_info = read_course_map(course_map_url.strip())

    raw_code = (course_code or cm_info.get("course_code") or "").strip()
    if not raw_code:
        raise ValueError("Could not detect a Course Code. Enter the Course Code (for example, P-ECXAT-A).")
    code = normalize_course_code(raw_code)

    with _get_lock(code):
        parity = run_parity_check(
            repo_dir=repo_dir,
            course_code=code,
            gcs_entries=cm_info.get("gcs_entries") or [],
            linked_branch=cm_info.get("linked_branch") or "",
            linked_branch_row=int(cm_info.get("linked_branch_row") or 0),
            preferred_branch=branch.strip(),
        )

        target_branch = parity.get("matched_branch") or branch.strip() or cm_info.get("linked_branch") or "origin/main"
        target_sha = parity.get("commit_sha") or ""
        wt = ensure_worktree(repo_dir, code, target_branch, commit_sha=target_sha)

        gcs_filenames = [e["filename"] for e in (cm_info.get("gcs_entries") or []) if e.get("filename")]
        pages = discover_worktree_pages(code, gcs_filenames=gcs_filenames)
        if not pages and gcs_filenames:
            # Fallback to all worktree pages if filenames differed slightly
            pages = discover_worktree_pages(code, gcs_filenames=None)

        # Run instant deterministic pre-checks on every discovered page
        for pg in pages:
            if pg.get("filename"):
                pg["prechecks"] = run_page_prechecks(code, pg["filename"])

        doc_id, doc_url = parse_doc_id(google_doc_url)
        now = _now_iso()

        # Preserve existing findings if re-starting an already tracked course
        existing = load_review(code)
        if existing:
            by_slug = {p["slug"]: p for p in (existing.get("pages") or [])}
            for pg in pages:
                old = by_slug.get(pg["slug"])
                if old:
                    pg["findings"] = old.get("findings") or []
                    pg["google_doc_tab_id"] = old.get("google_doc_tab_id") or ""
            for old in existing.get("pages") or []:
                if old.get("is_manual") and not any(p["slug"] == old["slug"] for p in pages):
                    pages.append(old)

        title = (course_title or cm_info.get("course_title") or (existing or {}).get("course_title") or code).strip()
        payload: dict[str, Any] = {
            "version": 1,
            "course_code": code,
            "course_title": title,
            "status": "active",
            "created_at": (existing or {}).get("created_at") or now,
            "updated_at": now,
            "course_map": {
                "spreadsheet_id": cm_info.get("spreadsheet_id") or (existing or {}).get("course_map", {}).get("spreadsheet_id", ""),
                "spreadsheet_url": cm_info.get("spreadsheet_url") or (existing or {}).get("course_map", {}).get("spreadsheet_url", ""),
                "linked_branch": cm_info.get("linked_branch") or "",
                "linked_branch_row": int(cm_info.get("linked_branch_row") or 0),
                "gcs_entries": cm_info.get("gcs_entries") or [],
            },
            "worktree": {
                "path": wt["path"],
                "branch": wt["branch"],
                "commit_sha": wt["commit_sha"],
                "exists": True,
            },
            "google_doc": {
                "doc_id": doc_id or (existing or {}).get("google_doc", {}).get("doc_id", ""),
                "doc_url": doc_url or (existing or {}).get("google_doc", {}).get("doc_url", ""),
            },
            "parity": parity,
            "jetski_audit": (existing or {}).get("jetski_audit") or {},
            "pages": pages,
        }
        return save_review(code, payload)


def mutate_finding(
    course_code: str,
    action: str,
    page_slug: str,
    payload: dict[str, Any],
) -> dict[str, Any]:
    """Add, update, move, cut/restore, delete, or promote a pre-check into findings."""
    code = normalize_course_code(course_code)
    with _get_lock(code):
        data = load_review(code)
        if not data:
            raise ValueError(f"Peer review not found for {code}")
        page = next((p for p in data.get("pages") or [] if p.get("slug") == page_slug), None)
        if page is None:
            raise ValueError(f"Page tab not found: {page_slug}")
        findings: list[dict[str, Any]] = list(page.get("findings") or [])
        now = _now_iso()

        if action == "add":
            section = str(payload.get("section") or "p1")
            if section not in VALID_SECTIONS:
                section = "p1"
            category = str(payload.get("category") or ("Technical accuracy" if section == "tech" else "Writing"))
            if section == "tech":
                category = "Technical accuracy"
            elif category not in VALID_ID_CATEGORIES:
                category = "Writing"
            sub_category = "" if section == "tech" else str(payload.get("sub_category") or "style & clarity").strip()
            ta_priority = str(payload.get("ta_priority") or "Check") if section == "tech" else ""
            if section == "tech" and ta_priority not in VALID_TA_PRIORITIES:
                ta_priority = "Check"
            default_status = "Needs TA check" if section == "tech" else "Open"
            status_val = str(payload.get("status") or default_status).strip()
            item = {
                "id": f"f-{uuid.uuid4().hex[:8]}",
                "section": section,
                "ta_priority": ta_priority,
                "category": category,
                "sub_category": sub_category,
                "location": str(payload.get("location") or "").strip(),
                "issue": str(payload.get("issue") or "").strip(),
                "suggested_solution": str(payload.get("suggested_solution") or "").strip(),
                "issue_links": _normalize_links(payload.get("issue_links")),
                "status": status_val,
                "notes": str(payload.get("notes") or "").strip(),
                "source": str(payload.get("source") or "manual"),
                "cut": False,
                "created_at": now,
                "updated_at": now,
            }
            findings.append(item)
            page["findings"] = findings
            return save_review(code, data)

        if action == "promote_precheck":
            pre_id = str(payload.get("precheck_id") or "").strip()
            pre_items = (page.get("prechecks") or {}).get("items") or []
            hit = next((h for h in pre_items if h.get("id") == pre_id), None)
            if hit is None:
                raise ValueError(f"Pre-check item not found: {pre_id}")
            if hit.get("promoted_finding_id") and any(f.get("id") == hit["promoted_finding_id"] for f in findings):
                return data
            fid = f"f-{uuid.uuid4().hex[:8]}"
            sec = hit.get("suggested_section") if hit.get("suggested_section") in VALID_SECTIONS else "p1"
            mapped_cat, mapped_sub = peer_review_sheet_export.infer_sheet_category_and_sub(
                {
                    "category": hit.get("suggested_category") or "Writing",
                    "location": hit.get("suggested_location") or "",
                    "issue": hit.get("suggested_issue") or "",
                }
            )
            raw_sol = str(hit.get("suggested_solution") or "").strip()
            if raw_sol.lower().startswith("consider "):
                imp_sol = raw_sol[len("consider "):].strip()
                raw_sol = imp_sol[:1].upper() + imp_sol[1:] if imp_sol else raw_sol
            findings.append(
                {
                    "id": fid,
                    "section": sec,
                    "ta_priority": "Check" if sec == "tech" else "",
                    "category": "Technical accuracy" if sec == "tech" else mapped_cat,
                    "sub_category": "" if sec == "tech" else mapped_sub,
                    "location": hit.get("suggested_location") or "",
                    "issue": hit.get("suggested_issue") or "",
                    "suggested_solution": raw_sol,
                    "issue_links": [],
                    "status": "Needs TA check" if sec == "tech" else "Open",
                    "notes": "",
                    "source": "precheck",
                    "cut": False,
                    "created_at": now,
                    "updated_at": now,
                }
            )
            hit["promoted_finding_id"] = fid
            page["findings"] = findings
            return save_review(code, data)

        fid = str(payload.get("id") or "").strip()
        target = next((f for f in findings if f.get("id") == fid), None)
        if target is None:
            raise ValueError(f"Finding not found: {fid}")

        was_resolved = is_finding_resolved(target)
        old_status = str(target.get("status") or ("Needs TA check" if target.get("section") == "tech" else "Open"))

        if action == "update":
            if was_resolved:
                # Resolved/Fixed findings allow editing Author/TA notes only until undone
                if "notes" in payload:
                    target["notes"] = str(payload["notes"] or "").strip()
                target["updated_at"] = now
            else:
                if "section" in payload and payload["section"] in VALID_SECTIONS:
                    target["section"] = payload["section"]
                if "category" in payload and payload["category"] in VALID_CATEGORIES:
                    target["category"] = payload["category"]
                if target["section"] == "tech":
                    target["category"] = "Technical accuracy"
                    target["sub_category"] = ""
                    if "ta_priority" in payload and payload["ta_priority"] in VALID_TA_PRIORITIES:
                        target["ta_priority"] = payload["ta_priority"]
                    elif target.get("ta_priority") not in VALID_TA_PRIORITIES:
                        target["ta_priority"] = "Check"
                    if "status" in payload and payload["status"] in VALID_TA_STATUSES:
                        target["status"] = payload["status"]
                    elif target.get("status") not in VALID_TA_STATUSES:
                        target["status"] = "Needs TA check"
                else:
                    if target.get("category") not in VALID_ID_CATEGORIES:
                        target["category"] = "Writing"
                    if "sub_category" in payload:
                        target["sub_category"] = str(payload["sub_category"] or "").strip()
                    if "status" in payload and payload["status"] in VALID_ID_STATUSES:
                        target["status"] = payload["status"]
                    elif target.get("status") not in VALID_ID_STATUSES:
                        target["status"] = "Open"
                if "location" in payload:
                    target["location"] = str(payload["location"] or "").strip()
                if "issue" in payload:
                    target["issue"] = str(payload["issue"] or "").strip()
                if "suggested_solution" in payload:
                    target["suggested_solution"] = str(payload["suggested_solution"] or "").strip()
                if "solution_actions_custom" in payload or "solution_actions" in payload:
                    req_custom = bool(payload.get("solution_actions_custom", False))
                    req_acts = _normalize_solution_actions(payload.get("solution_actions"))
                    if req_custom:
                        target["solution_actions"] = req_acts
                        target["solution_actions_custom"] = True
                    else:
                        target["solution_actions_custom"] = False
                        target["solution_actions"] = req_acts
                        hydrate_finding_solution_actions(target)
                elif "suggested_solution" in payload and not target.get("solution_actions_custom"):
                    hydrate_finding_solution_actions(target)
                if "notes" in payload:
                    target["notes"] = str(payload["notes"] or "").strip()
                if "issue_links" in payload:
                    target["issue_links"] = _normalize_links(payload["issue_links"])
                if "cut" in payload:
                    target["cut"] = bool(payload["cut"])
                if is_finding_resolved(target):
                    target["prev_status"] = old_status
                target["updated_at"] = now
        elif action == "toggle_solution_action":
            if was_resolved:
                raise ValueError("This finding is resolved. Undo it first before changing selected actions.")
            if target.get("cut"):
                raise ValueError("Restore this cut finding before changing selected actions.")
            hydrate_finding_solution_actions(target)
            acts = list(target.get("solution_actions") or [])
            act_id = str(payload.get("action_id") or "").strip()
            matched = next((a for a in acts if a.get("id") == act_id), None)
            if matched is None:
                raise ValueError(f"Action option not found: {act_id}")
            if "checked" in payload:
                matched["checked"] = bool(payload.get("checked"))
            else:
                matched["checked"] = not bool(matched.get("checked"))
            target["solution_actions"] = acts
            target["updated_at"] = now
        elif action == "move":
            if was_resolved:
                raise ValueError("This finding is resolved. Undo it first before moving it to another table.")
            new_sec = str(payload.get("section") or "")
            if new_sec not in VALID_SECTIONS:
                raise ValueError(f"Invalid target section: {new_sec}")
            old_sec = str(target.get("section") or "")
            target["section"] = new_sec
            if new_sec == "tech":
                target["category"] = "Technical accuracy"
                target["sub_category"] = ""
                target["ta_priority"] = "P0" if old_sec == "p0" else (target.get("ta_priority") or "Check")
                if target.get("status") not in VALID_TA_STATUSES:
                    target["status"] = "Needs TA check"
            else:
                if target.get("category") not in VALID_ID_CATEGORIES:
                    target["category"] = "Writing"
                if target.get("status") not in VALID_ID_STATUSES:
                    target["status"] = "Open"
            target["updated_at"] = now
        elif action == "toggle_cut":
            if was_resolved:
                raise ValueError("This finding is resolved. Undo it first before cutting it.")
            target["cut"] = not bool(target.get("cut"))
            target["updated_at"] = now
        elif action == "split":
            if was_resolved:
                raise ValueError("This finding is resolved. Undo it first before splitting it.")
            if target.get("cut"):
                raise ValueError("Restore this cut finding before splitting it.")
            raw_items = payload.get("items")
            if not isinstance(raw_items, list) or len(raw_items) < 2:
                raise ValueError("Provide at least 2 findings to split this row.")
            parent_sec = str(target.get("section") or "p1")
            if parent_sec not in VALID_SECTIONS:
                parent_sec = "p1"
            parent_cat = str(target.get("category") or ("Technical accuracy" if parent_sec == "tech" else "Writing"))
            parent_sub = str(target.get("sub_category") or "")
            parent_loc = str(target.get("location") or "").strip()
            parent_links = _normalize_links(target.get("issue_links"))
            parent_source = str(target.get("source") or "manual")

            new_items: list[dict[str, Any]] = []
            for idx, entry in enumerate(raw_items):
                if not isinstance(entry, dict):
                    raise ValueError(f"Finding {idx + 1} has an invalid format.")
                issue_txt = str(entry.get("issue") or "").strip()
                if not issue_txt:
                    raise ValueError(f"Finding {idx + 1} needs an Issue description.")
                sec = str(entry.get("section") or parent_sec).strip()
                if sec not in VALID_SECTIONS:
                    sec = parent_sec
                is_tech = sec == "tech"
                if is_tech:
                    cat = "Technical accuracy"
                    sub = ""
                    ta_prio = str(entry.get("ta_priority") or target.get("ta_priority") or ("P0" if parent_sec == "p0" else "Check")).strip()
                    if ta_prio not in VALID_TA_PRIORITIES:
                        ta_prio = "Check"
                    status_val = "Needs TA check"
                else:
                    cat = str(entry.get("category") or parent_cat or "Writing").strip()
                    if cat not in VALID_ID_CATEGORIES:
                        cat = "Writing"
                    sub = str(entry.get("sub_category") if "sub_category" in entry else parent_sub or "style & clarity").strip()
                    ta_prio = ""
                    status_val = "Open"
                loc_txt = str(entry.get("location") or parent_loc).strip()
                sol_txt = str(entry.get("suggested_solution") or "").strip()
                notes_txt = str(entry.get("notes") or "").strip()
                links = _normalize_links(entry.get("issue_links")) if "issue_links" in entry else [dict(lk) for lk in parent_links]
                item = {
                    "id": f"f-{uuid.uuid4().hex[:8]}",
                    "section": sec,
                    "ta_priority": ta_prio,
                    "category": cat,
                    "sub_category": sub,
                    "location": loc_txt,
                    "issue": issue_txt,
                    "suggested_solution": sol_txt,
                    "issue_links": links,
                    "status": status_val,
                    "notes": notes_txt,
                    "source": parent_source,
                    "cut": False,
                    "split_from_id": fid,
                    "created_at": now,
                    "updated_at": now,
                }
                hydrate_finding_solution_actions(item)
                new_items.append(item)

            target_idx = next((i for i, f in enumerate(findings) if f.get("id") == fid), -1)
            if target_idx < 0:
                raise ValueError(f"Finding not found: {fid}")
            findings[target_idx:target_idx + 1] = new_items
            for hit in (page.get("prechecks") or {}).get("items") or []:
                if hit.get("promoted_finding_id") == fid:
                    hit["promoted_finding_id"] = new_items[0]["id"]
            page["findings"] = findings
        elif action == "delete":
            if was_resolved:
                raise ValueError("This finding is resolved. Undo it first before deleting it.")
            findings = [f for f in findings if f.get("id") != fid]
            # Clear promoted link if it came from a pre-check
            for hit in (page.get("prechecks") or {}).get("items") or []:
                if hit.get("promoted_finding_id") == fid:
                    hit["promoted_finding_id"] = ""
            page["findings"] = findings
        else:
            raise ValueError(f"Unknown finding action: {action}")

        return save_review(code, data)


def _normalize_links(raw: Any) -> list[dict[str, str]]:
    if not isinstance(raw, list):
        return []
    out: list[dict[str, str]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        url = str(item.get("url") or "").strip()
        label = str(item.get("label") or "").strip()
        if url:
            out.append({"label": label or url, "url": url})
    return out


def add_or_remove_manual_page(course_code: str, action: str, title: str = "", slug: str = "") -> dict[str, Any]:
    code = normalize_course_code(course_code)
    with _get_lock(code):
        data = load_review(code)
        if not data:
            raise ValueError(f"Peer review not found for {code}")
        pages: list[dict[str, Any]] = list(data.get("pages") or [])
        if action == "add":
            clean_title = title.strip()
            if not clean_title:
                raise ValueError("Tab title is required")
            base_slug = re.sub(r"[^a-z0-9]+", "_", clean_title.lower()).strip("_") or "manual"
            final_slug = base_slug
            suffix = 2
            existing_slugs = {p.get("slug") for p in pages}
            while final_slug in existing_slugs:
                final_slug = f"{base_slug}_{suffix}"
                suffix += 1
            pages.append(
                {
                    "slug": final_slug,
                    "tab_title": clean_title,
                    "page_title": clean_title,
                    "filename": "",
                    "is_manual": True,
                    "google_doc_tab_id": "",
                    "prechecks": {"checked_at": "", "items": []},
                    "findings": [],
                }
            )
            data["pages"] = pages
            return save_review(code, data)
        if action == "remove":
            target = next((p for p in pages if p.get("slug") == slug), None)
            if not target:
                raise ValueError(f"Tab not found: {slug}")
            if not target.get("is_manual"):
                raise ValueError("Only manual tabs can be removed.")
            data["pages"] = [p for p in pages if p.get("slug") != slug]
            return save_review(code, data)
        raise ValueError(f"Unknown page action: {action}")


def refresh_prechecks_for_review(course_code: str, page_slug: str = "") -> dict[str, Any]:
    code = normalize_course_code(course_code)
    with _get_lock(code):
        data = load_review(code)
        if not data:
            raise ValueError(f"Peer review not found for {code}")
        desk_path = str((data.get("fix_mode") or {}).get("desk_path") or "")
        for pg in data.get("pages") or []:
            if page_slug and pg.get("slug") != page_slug:
                continue
            fname = pg.get("filename") or ""
            if not fname:
                continue
            prev_promoted = {
                h["id"]: h.get("promoted_finding_id", "")
                for h in ((pg.get("prechecks") or {}).get("items") or [])
                if h.get("id") and h.get("promoted_finding_id")
            }
            pg["prechecks"] = run_page_prechecks(code, fname, existing_promoted=prev_promoted, desk_path=desk_path)
        return save_review(code, data)


def apply_findings_and_update_review(
    repo_dir: Path,
    course_code: str,
    page_slug: str,
    finding_ids: list[str],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Apply auto-fixable findings atomically, mark them Resolved/Fixed, and return (result, updated_review)."""
    code = normalize_course_code(course_code)
    with _get_lock(code):
        data = load_review(code, repo_dir=repo_dir)
        if not data:
            raise ValueError(f"Peer review not found for {code}")
        res, applied_ids, _ = peer_review_autofix.execute_batch_apply(repo_dir, data, page_slug, finding_ids)
        page = next((p for p in data.get("pages") or [] if p.get("slug") == page_slug), None)
        if page:
            applied_set = set(applied_ids)
            prev_statuses = res.get("prev_statuses") or {}
            now = _now_iso()
            for f in page.get("findings") or []:
                fid = f.get("id")
                if fid in applied_set:
                    f["prev_status"] = prev_statuses.get(fid) or str(f.get("status") or ("Needs TA check" if f.get("section") == "tech" else "Open"))
                    f["status"] = "Fixed" if f.get("section") == "tech" else "Resolved"
                    f["applied_in_hub"] = True
                    f["applied_at"] = now
                    f["updated_at"] = now
            fname = page.get("filename") or ""
            desk_path = str((data.get("fix_mode") or {}).get("desk_path") or "")
            if fname:
                prev_promoted = {
                    h["id"]: h.get("promoted_finding_id", "")
                    for h in ((page.get("prechecks") or {}).get("items") or [])
                    if h.get("id") and h.get("promoted_finding_id")
                }
                page["prechecks"] = run_page_prechecks(code, fname, existing_promoted=prev_promoted, desk_path=desk_path)
        updated = save_review(code, data)
        return res, updated


def undo_apply_and_update_review(course_code: str) -> tuple[dict[str, Any], dict[str, Any]]:
    """Undo the most recent HTML batch apply and restore previous finding statuses."""
    code = normalize_course_code(course_code)
    with _get_lock(code):
        undo_res = peer_review_autofix.undo_last_apply(code)
        data = load_review(code)
        if not data:
            raise ValueError(f"Peer review not found for {code}")
        prev_statuses = undo_res.get("prev_statuses") or {}
        slug = str(undo_res.get("page_slug") or "")
        page = next((p for p in data.get("pages") or [] if p.get("slug") == slug), None)
        if page:
            now = _now_iso()
            for f in page.get("findings") or []:
                if f.get("id") in prev_statuses:
                    f["status"] = prev_statuses[f["id"]]
                    f["applied_in_hub"] = False
                    f["applied_at"] = ""
                    f["prev_status"] = ""
                    f["updated_at"] = now
            fname = page.get("filename") or ""
            desk_path = str((data.get("fix_mode") or {}).get("desk_path") or "")
            if fname:
                prev_promoted = {
                    h["id"]: h.get("promoted_finding_id", "")
                    for h in ((page.get("prechecks") or {}).get("items") or [])
                    if h.get("id") and h.get("promoted_finding_id")
                }
                page["prechecks"] = run_page_prechecks(code, fname, existing_promoted=prev_promoted, desk_path=desk_path)
        updated = save_review(code, data)
        return undo_res, updated


def undo_finding_and_update_review(
    course_code: str,
    page_slug: str,
    finding_id: str,
    repo_dir: Path | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Undo a single resolved/fixed finding: revert its Hub HTML edit (if any) and restore its previous status."""
    code = normalize_course_code(course_code)
    with _get_lock(code):
        data = load_review(code, repo_dir=repo_dir)
        if not data:
            raise ValueError(f"Peer review not found for {code}")
        page = next((p for p in data.get("pages") or [] if p.get("slug") == page_slug), None)
        if not page:
            raise ValueError(f"Page not found: {page_slug}")
        target = next((f for f in page.get("findings") or [] if f.get("id") == finding_id), None)
        if not target:
            raise ValueError(f"Finding not found: {finding_id}")
        if not is_finding_resolved(target):
            raise ValueError("Only resolved or fixed findings can be undone.")

        undo_res = peer_review_autofix.undo_single_finding(code, finding_id)
        is_tech = target.get("section") == "tech"
        default_open = "Needs TA check" if is_tech else "Open"
        valid_pool = VALID_TA_STATUSES if is_tech else VALID_ID_STATUSES
        resolved_val = "Fixed" if is_tech else "Resolved"

        cand_status = str(undo_res.get("prev_status") or target.get("prev_status") or default_open)
        if cand_status not in valid_pool or cand_status == resolved_val:
            cand_status = default_open

        now = _now_iso()
        target["status"] = cand_status
        target["applied_in_hub"] = False
        target["applied_at"] = ""
        target["prev_status"] = ""
        target["updated_at"] = now

        if undo_res.get("html_reverted"):
            fname = page.get("filename") or ""
            desk_path = str((data.get("fix_mode") or {}).get("desk_path") or "")
            if fname:
                prev_promoted = {
                    h["id"]: h.get("promoted_finding_id", "")
                    for h in ((page.get("prechecks") or {}).get("items") or [])
                    if h.get("id") and h.get("promoted_finding_id")
                }
                page["prechecks"] = run_page_prechecks(code, fname, existing_promoted=prev_promoted, desk_path=desk_path)

        undo_res["restored_status"] = cand_status
        updated = save_review(code, data)
        return undo_res, updated


def save_exported_sheet_meta(course_code: str, export_res: dict[str, Any]) -> dict[str, Any]:
    """Persist linked Google Sheet metadata onto the course peer review JSON."""
    code = normalize_course_code(course_code)
    with _get_lock(code):
        data = load_review(code)
        if not data:
            raise ValueError(f"Peer review not found for {code}")
        data["google_sheet"] = {
            "spreadsheet_id": str(export_res.get("spreadsheet_id") or ""),
            "spreadsheet_url": str(export_res.get("spreadsheet_url") or ""),
            "title": str(export_res.get("title") or ""),
            "last_exported_at": _now_iso(),
            "id_rows": int(export_res.get("id_rows") or 0),
            "ta_rows": int(export_res.get("ta_rows") or 0),
        }
        return save_review(code, data)


def merge_jetski_findings(
    course_code: str,
    page_slug: str,
    new_rows: list[dict[str, Any]],
    *,
    replace_jetski_rows: bool = True,
) -> dict[str, Any]:
    """Safely merge Jetski-generated findings into a page while preserving manual and cut findings."""
    code = normalize_course_code(course_code)
    with _get_lock(code):
        data = load_review(code)
        if not data:
            raise ValueError(f"Peer review not found for {code}")
        page = next((p for p in data.get("pages") or [] if p.get("slug") == page_slug), None)
        if page is None:
            raise ValueError(f"Page tab not found: {page_slug}")
        existing = list(page.get("findings") or [])
        if replace_jetski_rows:
            kept = [f for f in existing if f.get("source") != "jetski" or f.get("cut")]
        else:
            kept = existing

        now = _now_iso()
        seen_sigs = {
            (str(f.get("section")), str(f.get("location")).strip().lower(), str(f.get("issue")).strip().lower()[:80])
            for f in kept
        }
        for row in new_rows:
            sec = str(row.get("section") or "p1")
            if sec not in VALID_SECTIONS:
                sec = "p1"
            cat = str(row.get("category") or ("Technical accuracy" if sec == "tech" else "Writing"))
            sub = str(row.get("sub_category") or "").strip()
            ta_prio = str(row.get("ta_priority") or "Check") if sec == "tech" else ""
            if sec == "tech":
                cat = "Technical accuracy"
                sub = ""
                if ta_prio not in VALID_TA_PRIORITIES:
                    ta_prio = "Check"
            else:
                if cat not in VALID_ID_CATEGORIES or not sub:
                    mapped_cat, mapped_sub = peer_review_sheet_export.infer_sheet_category_and_sub(row)
                    if cat not in VALID_ID_CATEGORIES:
                        cat = mapped_cat
                    if not sub:
                        sub = mapped_sub
            loc = str(row.get("location") or "").strip()
            issue = str(row.get("issue") or "").strip()
            sol = str(row.get("suggested_solution") or "").strip()
            if not issue:
                continue
            sig = (sec, loc.lower(), issue.lower()[:80])
            if sig in seen_sigs:
                continue
            seen_sigs.add(sig)
            kept.append(
                {
                    "id": f"f-{uuid.uuid4().hex[:8]}",
                    "section": sec,
                    "ta_priority": ta_prio,
                    "category": cat,
                    "sub_category": sub,
                    "location": loc,
                    "issue": issue,
                    "suggested_solution": sol,
                    "issue_links": _normalize_links(row.get("issue_links")),
                    "status": "Needs TA check" if sec == "tech" else "Open",
                    "notes": "",
                    "source": "jetski",
                    "cut": False,
                    "created_at": now,
                    "updated_at": now,
                }
            )
        page["findings"] = kept
        return save_review(code, data)


def build_jetski_audit_prompt(review_data: dict[str, Any], scope: str = "page", page_slug: str = "") -> str:
    """Construct the scoped cls-peer-review prompt for Jetski to audit and write straight back to the Hub JSON."""
    code = review_data["course_code"]
    title = review_data.get("course_title") or code
    source_dir = resolve_course_source_dir(code, desk_path=str((review_data.get("fix_mode") or {}).get("desk_path") or ""))
    inspect_root = str(source_dir) if source_dir else f"{(review_data.get('worktree') or {}).get('path') or str(worktree_dir_for_course(code))}/course_content/{code}"
    json_path = str(review_file_path(code))
    engine_path = str(APP_DIR / "peer_review_engine.py")

    target_pages = review_data.get("pages") or []
    if scope == "page" and page_slug:
        target_pages = [p for p in target_pages if p.get("slug") == page_slug]

    page_lines = "\n".join(
        f"- slug `{p['slug']}` ({p['tab_title']}): `{inspect_root}/{p['filename']}`"
        for p in target_pages
        if p.get("filename")
    )

    return (
        f"Run a strictly read-only CLS peer review using the `cls-peer-review` skill (paired with `cls-master-style-guide` and `cls-lesson-authoring-gate`) for course **{code}** ({title}).\n\n"
        f"CRITICAL SAFETY RULES:\n"
        f"- Inspect files ONLY inside `{inspect_root}/`.\n"
        f"- NEVER modify, switch branches, stash, or commit inside `/usr/local/google/home/jafitzgerald/Partner enablement github`.\n"
        f"- Do NOT publish to Google Sheets yet; write your atomic findings into the CLS ID Hub review store so I can triage and export from the Hub.\n\n"
        f"PAGES TO AUDIT ({'single page' if scope == 'page' else 'full course'}):\n"
        f"{page_lines}\n\n"
        f"REQUIREMENTS:\n"
        f"1. Inspect 100% of each page's visible text, interactive JS data, SVGs, CSS/layout, and every image asset in `reference-assets/` (open images with `read_file` to verify alt text matches artwork).\n"
        f"2. Emit 1 atomic row per distinct issue (never bundle multiple unrelated issues into 1 row).\n"
        f"3. Verify every technical accuracy claim against official `https://docs.cloud.google.com/...` docs via `search_web`, attaching at most 1 specific official URL per Technical accuracy row (omit links for internal consistency items; never link Drive docs).\n"
        f"4. Follow Section 6 Sheet guardrails strictly: direct imperative wording (never use 'Consider'), zero em dashes, zero CSS/HTML/px jargon in ID review cells.\n"
        f"5. After auditing each page, write your verified findings directly into `{json_path}` by running:\n"
        f"   `python3 {engine_path} merge-findings {code} <page_slug> <rows_json_file>`\n"
        f"   where `<rows_json_file>` is a JSON array of objects with keys: `section` (`p0`|`p1`|`p2`|`tech`), `category` (`Writing`|`Images`|`Component`|`Technical accuracy`), `sub_category` (`localization`|`accessibility`|`pedagogy`|`style & clarity`|`visual`|`alt text`|`text`|`UI`|`graphics`), `ta_priority` (`P0`|`Check` for tech rows), `location`, `issue`, `suggested_solution`, and optional `issue_links` (`[{{\"label\": ..., \"url\": \"https://docs.cloud.google.com/...\"}}]`).\n"
        f"   This preserves my manual notes and cut flags automatically and updates the CLS ID Hub live."
    )


# ---------------------------------------------------------------------------
# P-ECXAT-A Pre-Import Helper (Phase 1 seed with all 7 completed tabs)
# ---------------------------------------------------------------------------


def _rows_from_spec(spec: dict[str, Any]) -> list[dict[str, Any]]:
    now = _now_iso()
    findings: list[dict[str, Any]] = []
    mapping = [
        ("p0_rows", "p0"),
        ("p1_rows", "p1"),
        ("p2_rows", "p2"),
        ("tech_rows", "tech"),
    ]
    for key, sec in mapping:
        for row in spec.get(key) or []:
            cat = "Technical accuracy" if sec == "tech" else str(row.get("category") or "Writing")
            findings.append(
                {
                    "id": f"f-{uuid.uuid4().hex[:8]}",
                    "section": sec,
                    "category": cat,
                    "location": str(row.get("location") or "").strip(),
                    "issue": str(row.get("issue") or "").strip(),
                    "suggested_solution": str(row.get("suggested_solution") or "").strip(),
                    "issue_links": _normalize_links(row.get("issue_links")),
                    "source": "import",
                    "cut": False,
                    "created_at": now,
                    "updated_at": now,
                }
            )
    return findings


def _parse_gdocs_tab_tables_to_findings(tables_payload: dict[str, Any], links_payload: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Convert `gdocs readonly extract-tables --json` (+ optional `extract-links --json`) into 4-table findings."""
    now = _now_iso()
    links_by_label: dict[str, str] = {}
    if isinstance(links_payload, dict):
        for lk in links_payload.get("links") or links_payload.get("items") or []:
            if isinstance(lk, dict):
                lbl = str(lk.get("text") or lk.get("label") or "").strip()
                url = str(lk.get("url") or "").strip()
                if lbl and url:
                    links_by_label[lbl] = url
    elif isinstance(links_payload, list):
        for lk in links_payload:
            if isinstance(lk, dict):
                lbl = str(lk.get("text") or lk.get("label") or "").strip()
                url = str(lk.get("url") or "").strip()
                if lbl and url:
                    links_by_label[lbl] = url

    tables = tables_payload.get("tables") if isinstance(tables_payload, dict) else (tables_payload if isinstance(tables_payload, list) else [])
    section_order = ["p0", "p1", "p2", "tech"]
    findings: list[dict[str, Any]] = []

    for t_idx, tbl in enumerate(tables[:4]):
        sec = section_order[t_idx]
        rows = tbl.get("rows") if isinstance(tbl, dict) else (tbl if isinstance(tbl, list) else [])
        for r_idx, row in enumerate(rows):
            if r_idx == 0:
                continue  # Header row
            cells = row if isinstance(row, list) else (row.get("cells") or [])
            if len(cells) < 3:
                continue
            c0 = str(cells[0] if isinstance(cells[0], str) else (cells[0].get("text") if isinstance(cells[0], dict) else "")).strip()
            c1 = str(cells[1] if isinstance(cells[1], str) else (cells[1].get("text") if isinstance(cells[1], dict) else "")).strip()
            c2 = str(cells[2] if isinstance(cells[2], str) else (cells[2].get("text") if isinstance(cells[2], dict) else "")).strip()
            if not c1 and not c2:
                continue

            if sec == "tech":
                cat = "Technical accuracy"
                loc = c0
            else:
                lines = [ln.strip() for ln in c0.splitlines() if ln.strip()]
                cat = "Writing"
                loc = c0
                if lines:
                    first = lines[0].rstrip(":").strip()
                    if first.lower().startswith("writing"):
                        cat = "Writing"
                        loc = " ".join(lines[1:]).strip() or c0[len(lines[0]):].lstrip(": ").strip()
                    elif first.lower().startswith("graphic"):
                        cat = "Graphics"
                        loc = " ".join(lines[1:]).strip() or c0[len(lines[0]):].lstrip(": ").strip()
                    elif first.lower().startswith("technical"):
                        cat = "Technical accuracy"
                        loc = " ".join(lines[1:]).strip() or c0[len(lines[0]):].lstrip(": ").strip()
                    elif ":" in c0:
                        head, rest = c0.split(":", 1)
                        if head.strip().lower() in ("writing", "graphics", "technical accuracy"):
                            cat = head.strip().capitalize() if head.strip().lower() != "technical accuracy" else "Technical accuracy"
                            loc = rest.strip()

            # Attach matching official links found inside issue text
            matched_links: list[dict[str, str]] = []
            for lbl, url in links_by_label.items():
                if url.startswith("https://docs.cloud.google.com/") and lbl in c1:
                    matched_links.append({"label": lbl, "url": url})
            # Strip trailing "Source: <label>" line from stored issue text if link extracted cleanly
            clean_issue = c1
            for lk in matched_links:
                clean_issue = re.sub(r"\n?Source:\s*" + re.escape(lk["label"]) + r"\s*$", "", clean_issue).strip()

            findings.append(
                {
                    "id": f"f-{uuid.uuid4().hex[:8]}",
                    "section": sec,
                    "category": cat,
                    "location": loc,
                    "issue": clean_issue,
                    "suggested_solution": c2,
                    "issue_links": matched_links,
                    "source": "import",
                    "cut": False,
                    "created_at": now,
                    "updated_at": now,
                }
            )
    return findings


def seed_pecxat_a(
    spec_map: dict[str, dict[str, Any]],
    lesson1_tables: dict[str, Any] | None = None,
    lesson1_links: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Seed the completed 7-tab P-ECXAT-A peer review into reviews/peer_reviews/P-ECXAT-A.json."""
    code = "P-ECXAT-A"
    now = _now_iso()
    wt_info = get_worktree_info(code)

    tab_defs = [
        ("course_intro", "Course intro", "Course introduction", "P-ECXAT-A_course_introduction.html", "t.tr4ezkjf0t87"),
        ("lesson_1", "Lesson 1", "Enterprise retail agent case study", "P-ECXAT-A_1_enterprise_retail_agent_case_study.html", "t.0"),
        ("lesson_2", "Lesson 2", "Tool design and schema contracts in CX Agent Studio", "P-ECXAT-A_2_tool_design_in_cx_agent_studio.html", "t.lzykdtswl41v"),
        ("lesson_3", "Lesson 3", "Access backend services from Python tools", "P-ECXAT-A_3_controllers_latency_and_scrapi_testing.html", "t.wkvc8v4hossb"),
        ("lesson_4", "Lesson 4", "Advanced tooling with data stores and connectors", "P-ECXAT-A_4_data_stores_connectors_and_openapi.html", "t.maixxtkvu6lp"),
        ("lesson_5", "Lesson 5", "Connect multiple agents with A2A and MCP protocols", "P-ECXAT-A_5_multi_agent_mcp_and_a2a_protocols.html", "t.dqu876zabyyh"),
        ("course_summary", "Course summary", "Course summary", "P-ECXAT-A_course_summary.html", "t.u2la2zb8c9t7"),
    ]

    pages: list[dict[str, Any]] = []
    parity_pages: list[dict[str, Any]] = []
    for slug, tab_title, default_page_title, fname, doc_tab_id in tab_defs:
        if slug == "lesson_1" and lesson1_tables is not None:
            findings = _parse_gdocs_tab_tables_to_findings(lesson1_tables, lesson1_links)
            page_title = default_page_title
        else:
            spec = spec_map.get(slug) or {}
            findings = _rows_from_spec(spec)
            page_title = str(spec.get("page_title") or default_page_title)

        prechecks = run_page_prechecks(code, fname) if wt_info["exists"] else {"checked_at": "", "items": []}
        pages.append(
            {
                "slug": slug,
                "tab_title": tab_title,
                "page_title": page_title,
                "filename": fname,
                "is_manual": False,
                "google_doc_tab_id": doc_tab_id,
                "prechecks": prechecks,
                "findings": findings,
            }
        )
        parity_pages.append(
            {
                "filename": fname,
                "gcs_url": "",
                "status": "matched",
                "visible_text_identical": True,
                "diff_lines": 0,
                "error": "",
            }
        )

    payload: dict[str, Any] = {
        "version": 1,
        "course_code": code,
        "course_title": "Extend CX Agents with Tools, Agents, and MCPs",
        "status": "active",
        "created_at": now,
        "updated_at": now,
        "course_map": {
            "spreadsheet_id": "1ZJU9E5496OD3YcfQM8bpyTvCoUT8Be4alpcAtwg-hkk",
            "spreadsheet_url": "https://docs.google.com/spreadsheets/d/1ZJU9E5496OD3YcfQM8bpyTvCoUT8Be4alpcAtwg-hkk/edit",
            "linked_branch": "tools-course",
            "linked_branch_row": 16,
            "gcs_entries": [],
        },
        "worktree": {
            "path": wt_info["path"],
            "branch": "origin/tools-course-id",
            "commit_sha": wt_info["commit_sha"] or "9c5ab1b7962ad2c12beddc43bd16be8e59059c78",
            "exists": wt_info["exists"],
        },
        "google_doc": {
            "doc_id": "1mGU87TNKCW6YTDTco1Lnqw7xUN9PXjJur4FT0dKMG6A",
            "doc_url": "https://docs.google.com/document/d/1mGU87TNKCW6YTDTco1Lnqw7xUN9PXjJur4FT0dKMG6A/edit?tab=t.tr4ezkjf0t87",
        },
        "parity": {
            "checked_at": now,
            "mode": "gcs_vs_github",
            "all_matched": True,
            "matched_branch": "origin/tools-course-id",
            "commit_sha": wt_info["commit_sha"] or "9c5ab1b7962ad2c12beddc43bd16be8e59059c78",
            "hygiene_warnings": [
                "Course Map Row 16 links to branch tools-course (19 commits behind), whereas all 7 live GCS pages match origin/tools-course-id."
            ],
            "pages": parity_pages,
        },
        "jetski_audit": {},
        "pages": pages,
    }
    return save_review(code, payload)


def set_review_fix_mode(course_code: str, mode: str, desk_path: str = "") -> dict[str, Any]:
    """Update a peer review's Fix mode (readonly | desk | worktree_sandbox) and linked Desk path."""
    code = normalize_course_code(course_code)
    if mode not in ("readonly", "desk", "worktree_sandbox"):
        raise ValueError(f"Invalid fix mode: {mode}")
    with _get_lock(code):
        data = load_review(code)
        if not data:
            raise ValueError(f"Peer review not found for {code}")
        chosen_desk = desk_path.strip()
        if mode == "desk":
            desks = worktree_manager.list_desks()
            match = next((d for d in desks if d["path"] == chosen_desk or d["id"] == chosen_desk), None)
            if match is None:
                raise ValueError("Select a valid Desk containing this course.")
            if not (Path(match["path"]) / "course_content" / code).is_dir():
                raise ValueError(f"{match['short_label']} does not contain course_content/{code}.")
            chosen_desk = match["path"]
        data["fix_mode"] = {"mode": mode, "desk_path": chosen_desk or (data.get("fix_mode") or {}).get("desk_path", "")}
        return save_review(code, data)


def seed_pecxat_a_from_sheet_dump(sheet_dump_text: str) -> dict[str, Any]:
    """Seed P-ECXAT-A from the completed 2-tab WCAG AAA reference Google Sheet dump (186 ID + 59 TA rows)."""
    code = "P-ECXAT-A"
    now = _now_iso()
    by_lesson, counts = peer_review_sheet_export.parse_sheet_markdown_dump(sheet_dump_text)

    desk2 = worktree_manager.find_desk_for_course(code)
    desk_path = desk2["path"] if desk2 else ""
    wt_info = get_worktree_info(code)

    tab_defs = [
        ("course_intro", "Course intro", "Course introduction", "P-ECXAT-A_course_introduction.html", "t.tr4ezkjf0t87"),
        ("lesson_1", "Lesson 1", "Enterprise retail agent case study", "P-ECXAT-A_1_enterprise_retail_agent_case_study.html", "t.0"),
        ("lesson_2", "Lesson 2", "Tool design and schema contracts in CX Agent Studio", "P-ECXAT-A_2_tool_design_in_cx_agent_studio.html", "t.lzykdtswl41v"),
        ("lesson_3", "Lesson 3", "Access backend services from Python tools", "P-ECXAT-A_3_controllers_latency_and_scrapi_testing.html", "t.wkvc8v4hossb"),
        ("lesson_4", "Lesson 4", "Advanced tooling with data stores and connectors", "P-ECXAT-A_4_data_stores_connectors_and_openapi.html", "t.maixxtkvu6lp"),
        ("lesson_5", "Lesson 5", "Connect multiple agents with A2A and MCP protocols", "P-ECXAT-A_5_multi_agent_mcp_and_a2a_protocols.html", "t.dqu876zabyyh"),
        ("course_summary", "Course summary", "Course summary", "P-ECXAT-A_course_summary.html", "t.u2la2zb8c9t7"),
    ]

    pages: list[dict[str, Any]] = []
    parity_pages: list[dict[str, Any]] = []
    for slug, tab_title, page_title, fname, doc_tab_id in tab_defs:
        rows = by_lesson.get(tab_title) or []
        for r in rows:
            r.setdefault("created_at", now)
            r.setdefault("updated_at", now)
        prechecks = run_page_prechecks(code, fname, desk_path=desk_path)
        pages.append(
            {
                "slug": slug,
                "tab_title": tab_title,
                "page_title": page_title,
                "filename": fname,
                "is_manual": False,
                "google_doc_tab_id": doc_tab_id,
                "prechecks": prechecks,
                "findings": rows,
            }
        )
        parity_pages.append(
            {
                "filename": fname,
                "gcs_url": "",
                "status": "matched",
                "visible_text_identical": True,
                "diff_lines": 0,
                "error": "",
            }
        )

    payload: dict[str, Any] = {
        "version": 2,
        "course_code": code,
        "course_title": "Extend CX Agents with Tools, Agents, and MCPs",
        "status": "active",
        "created_at": now,
        "updated_at": now,
        "course_map": {
            "spreadsheet_id": "1ZJU9E5496OD3YcfQM8bpyTvCoUT8Be4alpcAtwg-hkk",
            "spreadsheet_url": "https://docs.google.com/spreadsheets/d/1ZJU9E5496OD3YcfQM8bpyTvCoUT8Be4alpcAtwg-hkk/edit",
            "linked_branch": "tools-course",
            "linked_branch_row": 16,
            "gcs_entries": [],
        },
        "worktree": {
            "path": wt_info["path"],
            "branch": "origin/tools-course-id",
            "commit_sha": (desk2["commit_sha"] if desk2 else "") or "9c5ab1b7962ad2c12beddc43bd16be8e59059c78",
            "exists": wt_info["exists"],
        },
        "fix_mode": {
            "mode": "readonly",
            "desk_path": desk_path,
        },
        "google_doc": {
            "doc_id": "1mGU87TNKCW6YTDTco1Lnqw7xUN9PXjJur4FT0dKMG6A",
            "doc_url": "https://docs.google.com/document/d/1mGU87TNKCW6YTDTco1Lnqw7xUN9PXjJur4FT0dKMG6A/edit?tab=t.tr4ezkjf0t87",
        },
        "google_sheet": {
            "spreadsheet_id": "1Y54Pp4kAvaxPRNe870PkJfwC32uEQcLGj-Vs-_pggwc",
            "spreadsheet_url": "https://docs.google.com/spreadsheets/d/1Y54Pp4kAvaxPRNe870PkJfwC32uEQcLGj-Vs-_pggwc/edit?gid=0#gid=0",
            "last_exported_at": now,
        },
        "parity": {
            "checked_at": now,
            "mode": "gcs_vs_github",
            "all_matched": True,
            "matched_branch": "origin/tools-course-id",
            "commit_sha": (desk2["commit_sha"] if desk2 else "") or "9c5ab1b7962ad2c12beddc43bd16be8e59059c78",
            "hygiene_warnings": [
                "Course Map Row 16 links to branch tools-course (19 commits behind), whereas all 7 live GCS pages match origin/tools-course-id."
            ],
            "pages": parity_pages,
        },
        "jetski_audit": {},
        "pages": pages,
    }
    return save_review(code, payload)


def snapshot_before_jetski_edit(
    course_code: str,
    page_slug: str,
    finding_ids: list[str],
    repo_dir: Path | None = None,
) -> dict[str, Any]:
    """Save a pre-edit HTML snapshot before a Jetski session edits a lesson HTML file."""
    code = normalize_course_code(course_code)
    with _get_lock(code):
        data = load_review(code, repo_dir=repo_dir)
        if not data:
            raise ValueError(f"Peer review not found for {code}")
        page = next((p for p in data.get("pages") or [] if p.get("slug") == page_slug), None)
        if not page:
            raise ValueError(f"Page not found: {page_slug}")
        fname = str(page.get("filename") or "")
        desk_path = str((data.get("fix_mode") or {}).get("desk_path") or "")
        source_dir = resolve_course_source_dir(code, desk_path=desk_path)
        if not fname or source_dir is None:
            raise RuntimeError(f"Lesson HTML source file not found for {code}/{page_slug}")
        target = source_dir / Path(fname).name
        id_set = set(finding_ids)
        prev_statuses = {}
        for f in page.get("findings") or []:
            fid = f.get("id")
            if fid in id_set:
                prev_statuses[fid] = str(f.get("status") or ("Needs TA check" if f.get("section") == "tech" else "Open"))
        return peer_review_autofix.save_jetski_pre_snapshot(code, page_slug, target, finding_ids, prev_statuses)


def mark_findings_applied_by_jetski(
    course_code: str,
    page_slug: str,
    finding_ids: list[str],
    note: str = "",
    repo_dir: Path | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Mark findings applied by Jetski as Resolved/Fixed, finalize Undo snapshot, and refresh prechecks."""
    code = normalize_course_code(course_code)
    with _get_lock(code):
        data = load_review(code, repo_dir=repo_dir)
        if not data:
            raise ValueError(f"Peer review not found for {code}")
        page = next((p for p in data.get("pages") or [] if p.get("slug") == page_slug), None)
        if not page:
            raise ValueError(f"Page not found: {page_slug}")

        id_set = set(finding_ids)
        now = _now_iso()
        applied_ids: list[str] = []
        prev_statuses: dict[str, str] = {}
        note_clean = str(note or "").strip()

        for f in page.get("findings") or []:
            fid = f.get("id")
            if fid not in id_set or f.get("cut"):
                continue
            old_status = str(f.get("status") or ("Needs TA check" if f.get("section") == "tech" else "Open"))
            if not is_finding_resolved(f):
                f["prev_status"] = old_status
                prev_statuses[fid] = old_status
            else:
                prev_statuses[fid] = str(f.get("prev_status") or ("Needs TA check" if f.get("section") == "tech" else "Open"))
            f["status"] = "Fixed" if f.get("section") == "tech" else "Resolved"
            f["applied_in_hub"] = True
            f["applied_by"] = "jetski"
            f["applied_at"] = now
            if note_clean:
                existing_note = str(f.get("notes") or "").strip()
                if not existing_note:
                    f["notes"] = note_clean
                elif note_clean not in existing_note:
                    f["notes"] = f"{existing_note} | {note_clean}"
            f["updated_at"] = now
            applied_ids.append(fid)

        fname = str(page.get("filename") or "")
        desk_path = str((data.get("fix_mode") or {}).get("desk_path") or "")
        source_dir = resolve_course_source_dir(code, desk_path=desk_path)
        target_path = (source_dir / Path(fname).name) if (fname and source_dir is not None) else None

        undo_recorded = peer_review_autofix.finalize_jetski_undo_snapshot(
            code, page_slug, target_path, applied_ids, prev_statuses
        )

        if fname:
            prev_promoted = {
                h["id"]: h.get("promoted_finding_id", "")
                for h in ((page.get("prechecks") or {}).get("items") or [])
                if h.get("id") and h.get("promoted_finding_id")
            }
            page["prechecks"] = run_page_prechecks(code, fname, existing_promoted=prev_promoted, desk_path=desk_path)

        updated = save_review(code, data)
        return (
            {
                "ok": True,
                "course_code": code,
                "page_slug": page_slug,
                "applied_count": len(applied_ids),
                "applied_finding_ids": applied_ids,
                "undo_snapshot_recorded": undo_recorded,
            },
            updated,
        )


# ---------------------------------------------------------------------------
# CLI entrypoint for Jetski audit & apply sessions to sync Studio atomically
# ---------------------------------------------------------------------------


def _main(argv: list[str]) -> int:
    if len(argv) >= 5 and argv[1] == "merge-findings":
        code = argv[2]
        slug = argv[3]
        rows_path = Path(argv[4])
        rows = json.loads(rows_path.read_text(encoding="utf-8"))
        if not isinstance(rows, list):
            print("Error: rows JSON must be a list of finding objects", file=sys.stderr)
            return 2
        updated = merge_jetski_findings(code, slug, rows)
        pg = next((p for p in updated.get("pages") or [] if p.get("slug") == slug), {})
        print(json.dumps({"ok": True, "course_code": code, "page_slug": slug, "finding_count": len(pg.get("findings") or [])}))
        return 0

    if len(argv) >= 5 and argv[1] == "snapshot-before-edit":
        code = argv[2]
        slug = argv[3]
        ids = [x.strip() for x in argv[4].split(",") if x.strip()]
        res = snapshot_before_jetski_edit(code, slug, ids)
        print(json.dumps(res))
        return 0

    if len(argv) >= 5 and argv[1] == "mark-applied":
        code = argv[2]
        slug = argv[3]
        ids = [x.strip() for x in argv[4].split(",") if x.strip()]
        note = ""
        if "--note" in argv[5:]:
            n_idx = argv.index("--note", 5)
            if n_idx + 1 < len(argv):
                note = argv[n_idx + 1]
        res, _ = mark_findings_applied_by_jetski(code, slug, ids, note=note)
        print(json.dumps(res))
        return 0

    print(
        "Usage:\n"
        "  peer_review_engine.py merge-findings <COURSE_CODE> <PAGE_SLUG> <ROWS_JSON>\n"
        "  peer_review_engine.py snapshot-before-edit <COURSE_CODE> <PAGE_SLUG> <IDS_CSV>\n"
        "  peer_review_engine.py mark-applied <COURSE_CODE> <PAGE_SLUG> <IDS_CSV> [--note TEXT]",
        file=sys.stderr,
    )
    return 1


if __name__ == "__main__":
    raise SystemExit(_main(sys.argv))
