#!/usr/bin/env python3
"""Local CLS ID Hub web server.

Serves the CLS ID Hub web app on 127.0.0.1:8780 (by default), exposes
courses from the local Partner enablement GitHub repository, and supports
side-by-side Markdown/HTML review, editing, and Google Docs synchronization.
"""

from __future__ import annotations

import datetime as dt
import difflib
import hashlib
import hmac
import html
import json
import mimetypes
import os
import posixpath
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import autostart_manager
import backup_github
import blueprint_reviewer
import component_swapper
import course_map_builder
import drive_folder_manager
import github_publish
import peer_review_autofix
import peer_review_engine
import peer_review_sheet_export
import sync_engine
import work_tracker
import worktree_manager

APP_DIR = Path(__file__).resolve().parent
WEB_DIR = APP_DIR / "web"
STATE_FILE = APP_DIR / "state.json"
JETSKI_GUIDE_MD_FILE = APP_DIR / "JETSKI_ID_GUIDE.md"
JETSKI_GUIDE_CATEGORIES_FILE = APP_DIR / "reviews" / "jetski_guide_categories.json"
CATALOG_REFS_REL_DIR = "skills/pls_course_skills/lesson-html-writer/references"
CATALOG_PROPOSAL_DRAFT_FILE = APP_DIR / "reviews" / "component_catalog_draft.html"
CATALOG_PROPOSAL_META_FILE = APP_DIR / "reviews" / "component_catalog_draft.meta.json"

DEFAULT_REPO_DIR = Path(
    os.environ.get(
        "COURSE_REVIEW_REPO",
        "/usr/local/google/home/jafitzgerald/Partner enablement github",
    )
).resolve()
DEFAULT_WORKSPACE_ROOT = Path(
    os.environ.get("COURSE_REVIEW_MARKDOWN_ROOT", str(Path.home()))
).resolve()
DEFAULT_HOST = os.environ.get("COURSE_REVIEW_HOST", "127.0.0.1")
DEFAULT_PORT = int(os.environ.get("COURSE_REVIEW_PORT", "8780"))
SIDECAR_WEB_PORT_RAW = os.environ.get("ANTIGRAVITY_SIDECAR_WEB_PORT", "").strip()
SIDECAR_UI_TOKEN = os.environ.get("ANTIGRAVITY_SIDECAR_UI_TOKEN", "").strip()
IS_SIDECAR_MODE = bool(SIDECAR_WEB_PORT_RAW)
PRELOAD_JS_FILE = WEB_DIR / "sidecar_preload.js"
GDOCS_BIN = os.environ.get(
    "COURSE_REVIEW_GDOCS_BIN",
    "/google/bin/releases/gemini-agents-gdocs/gdocs",
)
MAX_SAVE_BYTES = 15 * 1024 * 1024
GDOCS_CHECK_TIMEOUT_SECONDS = 45
GDOCS_PROPOSE_TIMEOUT_SECONDS = 45
GDOCS_SYNC_TIMEOUT_SECONDS = 90

IGNORED_DIRS = {"docs", "paths", "reference-assets", "__pycache__"}
PATH_CODE_PREFIX = "path--"
IGNORED_MD_FILES = {"gemini.md", "claude.md", "agents.md", "handoff.md", "readme.md"}
DRAFT_SUFFIX_RE = re.compile(r"(_cls_draft|_id_diff|_blind_test|_id_demo)\.html$", re.I)
LESSON_NUM_RE = re.compile(r"^[A-Z0-9-]+_(\d+)_(.+)\.html$", re.I)
MD_NUM_PREFIX_RE = re.compile(r"^(\d+)[_-](.+)\.md$", re.I)
STOP_WORDS = {"the", "a", "an", "and", "of", "for", "to", "in", "on", "with", "at", "by", "from"}

# Cache parsed HTML metadata keyed by (str(path), mtime_ns, size)
_HTML_META_CACHE: dict[tuple[str, int, int], dict[str, str]] = {}
# Per-file locks so concurrent saves/syncs on the same file never collide
_FILE_LOCKS_GUARD = threading.Lock()
_FILE_LOCKS: dict[str, threading.Lock] = {}
# Short-lived cache for Google Doc last-editor lookup: doc_id -> (ts, name, modified_time)
_GDOCS_EDITOR_CACHE: dict[str, tuple[float, str, str]] = {}


def get_file_lock(path: Path) -> threading.Lock:
    key = str(path.resolve())
    with _FILE_LOCKS_GUARD:
        lock = _FILE_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _FILE_LOCKS[key] = lock
        return lock


def content_sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def atomic_write_text(path: Path, text: str) -> None:
    tmp = path.parent / f".{path.name}.crh-tmp-{os.getpid()}-{threading.get_ident()}"
    try:
        with tmp.open("w", encoding="utf-8", newline="") as fh:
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

mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("font/woff2", ".woff2")
mimetypes.add_type("text/yaml", ".yaml")
mimetypes.add_type("text/yaml", ".yml")


def load_state() -> dict[str, Any]:
    if not STATE_FILE.exists():
        return {"starred": [], "markdown_dirs": {}, "course_maps": {}, "drive_folders": {}}
    try:
        data = json.loads(STATE_FILE.read_text(encoding="utf-8"))
        starred = data.get("starred", [])
        if not isinstance(starred, list):
            starred = []
        raw_md_dirs = data.get("markdown_dirs", {})
        md_dirs = (
            {str(k): str(v) for k, v in raw_md_dirs.items() if isinstance(k, str) and isinstance(v, str)}
            if isinstance(raw_md_dirs, dict)
            else {}
        )
        raw_cmaps = data.get("course_maps", {})
        course_maps = (
            {str(k): v for k, v in raw_cmaps.items() if isinstance(k, str) and isinstance(v, dict)}
            if isinstance(raw_cmaps, dict)
            else {}
        )
        raw_drive = data.get("drive_folders", {})
        drive_folders = (
            {str(k): v for k, v in raw_drive.items() if isinstance(k, str) and isinstance(v, dict)}
            if isinstance(raw_drive, dict)
            else {}
        )
        comp_dismissed = str(data.get("component_library_dismissed") or "").strip()
        return {
            "starred": sorted({str(c) for c in starred if isinstance(c, str)}),
            "markdown_dirs": md_dirs,
            "course_maps": course_maps,
            "drive_folders": drive_folders,
            "component_library_dismissed": comp_dismissed,
        }
    except Exception:
        return {
            "starred": [],
            "markdown_dirs": {},
            "course_maps": {},
            "drive_folders": {},
            "component_library_dismissed": "",
        }


def get_drive_folder_info(
    course_code: str,
    md_dir: Path | None = None,
    state: dict[str, Any] | None = None,
) -> dict[str, Any]:
    st = state if state is not None else load_state()
    saved = st.get("drive_folders", {}).get(course_code, {})
    folder_id = ""
    folder_url = ""
    resource_key = ""
    folder_name = ""
    source = ""

    if isinstance(saved, dict) and saved.get("folder_id"):
        folder_id = str(saved.get("folder_id") or "").strip()
        folder_url = str(saved.get("folder_url") or "").strip()
        resource_key = str(saved.get("resource_key") or "").strip()
        folder_name = str(saved.get("folder_name") or "").strip()
        source = "state"
    elif md_dir is not None:
        from_gem = drive_folder_manager.extract_drive_folder_from_gemini(md_dir)
        if from_gem.get("folder_id"):
            folder_id = from_gem["folder_id"]
            folder_url = from_gem["folder_url"]
            resource_key = from_gem.get("resource_key", "")
            source = "gemini_md"

    return {
        "linked": bool(folder_id and folder_url),
        "folder_id": folder_id,
        "folder_url": folder_url,
        "resource_key": resource_key,
        "folder_name": folder_name,
        "source": source,
    }


def save_drive_folder_info(course_code: str, info: dict[str, Any] | None) -> dict[str, Any]:
    st = load_state()
    df = dict(st.get("drive_folders", {}))
    if not info or not info.get("folder_id"):
        df.pop(course_code, None)
    else:
        df[course_code] = {
            "folder_id": str(info.get("folder_id") or "").strip(),
            "folder_url": str(info.get("folder_url") or "").strip(),
            "resource_key": str(info.get("resource_key") or "").strip(),
            "folder_name": str(info.get("folder_name") or "").strip(),
            "updated_at": dt.datetime.now(tz=dt.timezone.utc).isoformat(),
        }
    st["drive_folders"] = df
    save_state(st)
    return df.get(course_code, {})


def get_course_map_config(course_code: str, state: dict[str, Any] | None = None) -> dict[str, Any]:
    st = state if state is not None else load_state()
    base = dict(course_map_builder.DEFAULT_COURSE_MAPS.get(course_code, {}))
    saved = st.get("course_maps", {}).get(course_code, {})
    if isinstance(saved, dict):
        # Preserve only active in-place keys (ignore legacy template_sheet_id from removed versioning flow)
        for k in (
            "spreadsheet_id",
            "spreadsheet_url",
            "target_sheet_id",
            "target_sheet_title",
            "last_synced_at",
            "last_synced_fields",
            "last_synced_url",
            "last_auto_fingerprint",
        ):
            if k in saved and saved[k] not in (None, ""):
                base[k] = saved[k]
    base.setdefault("spreadsheet_id", "")
    base.setdefault("spreadsheet_url", "")
    base.setdefault("target_sheet_id", None)
    base.setdefault("target_sheet_title", "")
    base.setdefault("last_synced_at", "")
    base.setdefault("last_synced_fields", [])
    base.setdefault("last_synced_url", "")
    base.setdefault("last_auto_fingerprint", "")
    return base


def save_course_map_config(course_code: str, updates: dict[str, Any]) -> dict[str, Any]:
    st = load_state()
    cmaps = dict(st.get("course_maps", {}))
    merged = get_course_map_config(course_code, st)
    for k, v in updates.items():
        if v is not None:
            merged[k] = v
    cmaps[course_code] = merged
    st["course_maps"] = cmaps
    save_state(st)
    return merged


def save_state(state: dict[str, Any]) -> None:
    tmp = STATE_FILE.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")
    tmp.replace(STATE_FILE)


def get_git_info(repo_dir: Path) -> dict[str, Any]:
    branch = ""
    file_statuses: dict[str, str] = {}
    try:
        br = subprocess.run(
            ["git", "-C", str(repo_dir), "rev-parse", "--abbrev-ref", "HEAD"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        if br.returncode == 0:
            branch = br.stdout.strip()
    except Exception:
        pass

    try:
        st = subprocess.run(
            ["git", "-C", str(repo_dir), "status", "--porcelain", "-uall", "course_content"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        if st.returncode == 0:
            for line in st.stdout.splitlines():
                if len(line) < 4:
                    continue
                code = line[:2]
                rel = line[3:].strip()
                if " -> " in rel:
                    rel = rel.split(" -> ", 1)[1].strip()
                rel = rel.strip('"')
                if code == "??":
                    status = "untracked"
                elif "D" in code:
                    status = "deleted"
                elif "A" in code:
                    status = "added"
                else:
                    status = "modified"
                file_statuses[rel] = status
    except Exception:
        pass

    return {"branch": branch, "file_statuses": file_statuses}


def parse_manifest(manifest_path: Path) -> dict[str, Any]:
    """Minimal zero-dependency parser for course_manifest.yaml metadata."""
    info: dict[str, Any] = {"lessons": {}}
    if not manifest_path.exists():
        return info
    try:
        text = manifest_path.read_text(encoding="utf-8", errors="replace")
    except Exception:
        return info

    in_course = False
    in_lessons = False
    current_lesson_title: str | None = None
    current_lesson_file: str | None = None

    def unquote(val: str) -> str:
        val = val.strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in ('"', "'"):
            return val[1:-1]
        return val

    for raw_line in text.splitlines():
        if not raw_line.strip() or raw_line.lstrip().startswith("#"):
            continue
        indent = len(raw_line) - len(raw_line.lstrip(" "))
        line = raw_line.strip()

        if indent == 0:
            if current_lesson_file and current_lesson_title:
                info["lessons"][current_lesson_file] = current_lesson_title
            current_lesson_file = None
            current_lesson_title = None
            in_course = line == "course:"
            in_lessons = line == "lessons:"
            continue

        if in_course and indent == 2 and ":" in line:
            k, v = line.split(":", 1)
            v = unquote(v)
            if k in ("course_code", "title", "learning_path", "landing_page", "level", "format", "scenario_company", "intro_file", "summary_file") and v:
                info[k] = v

        if in_lessons:
            if indent == 2 and line.startswith("- "):
                if current_lesson_file and current_lesson_title:
                    info["lessons"][current_lesson_file] = current_lesson_title
                current_lesson_file = None
                current_lesson_title = None
                rest = line[2:].strip()
                if ":" in rest:
                    k, v = rest.split(":", 1)
                    if k.strip() == "title":
                        current_lesson_title = unquote(v)
                    elif k.strip() in ("html_file", "file", "filename"):
                        current_lesson_file = unquote(v)
            elif indent == 4 and ":" in line:
                k, v = line.split(":", 1)
                k = k.strip()
                if k == "title" and not current_lesson_title:
                    current_lesson_title = unquote(v)
                elif k in ("html_file", "file", "filename"):
                    current_lesson_file = unquote(v)

    if current_lesson_file and current_lesson_title:
        info["lessons"][current_lesson_file] = current_lesson_title
    return info


def extract_html_meta(html_path: Path) -> dict[str, str]:
    st = html_path.stat()
    key = (str(html_path), st.st_mtime_ns, st.st_size)
    cached = _HTML_META_CACHE.get(key)
    if cached is not None:
        return cached

    title = ""
    h1 = ""
    try:
        content = html_path.read_text(encoding="utf-8", errors="replace")
        m_title = re.search(r"<title[^>]*>(.*?)</title>", content, re.I | re.S)
        if m_title:
            title = html.unescape(re.sub(r"\s+", " ", m_title.group(1)).strip())

        # Prefer an h1 outside <style>/<script>, grabbing the first visible heading
        body_start = content.lower().find("<body")
        search_area = content[body_start:] if body_start != -1 else content
        m_h1 = re.search(r"<h1[^>]*>(.*?)</h1>", search_area, re.I | re.S)
        if m_h1:
            cleaned = re.sub(r"<[^>]+>", " ", m_h1.group(1))
            h1 = html.unescape(re.sub(r"\s+", " ", cleaned).strip())
    except Exception:
        pass

    meta = {"title": title, "h1": h1}
    _HTML_META_CACHE[key] = meta
    return meta


def clean_title_suffix(raw_title: str) -> str:
    if not raw_title:
        return ""
    if " | " in raw_title:
        return raw_title.split(" | ", 1)[0].strip()
    return raw_title.strip()


def humanize_slug(slug: str) -> str:
    words = [w for w in re.split(r"[_-]+", slug) if w]
    if not words:
        return slug
    acronyms = {"ai", "a2a", "adk", "mcp", "iam", "psc", "pkce", "oauth", "llm", "cx", "cls", "id", "saif"}
    out = []
    for idx, w in enumerate(words):
        lw = w.lower()
        if lw in acronyms:
            out.append(lw.upper())
        elif idx == 0:
            out.append(w.capitalize())
        else:
            out.append(lw)
    return " ".join(out)


def normalize_tokens(text: str) -> list[str]:
    cleaned = re.sub(r"['’]", "", text.lower())
    raw = re.findall(r"[a-z0-9]+", cleaned)
    return [t for t in raw if t and t not in STOP_WORDS]


def parse_gemini_gdocs_config(md_dir: Path) -> dict[str, Any]:
    """Read Google Docs ID, URL, target width, and per-file tab mappings from GEMINI.md."""
    cfg: dict[str, Any] = {
        "doc_id": "",
        "doc_url": "",
        "target_width": None,
        "tabs": {},
        "cli_available": Path(GDOCS_BIN).is_file(),
    }
    gemini_md = md_dir / "GEMINI.md"
    if not gemini_md.is_file():
        return cfg

    try:
        text = gemini_md.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return cfg

    m_id = re.search(r"Google Doc ID:\*?\*?\s*`([A-Za-z0-9_-]{16,})`", text)
    if m_id:
        cfg["doc_id"] = m_id.group(1).strip()

    m_url = re.search(r"(https://docs\.google\.com/document/d/([A-Za-z0-9_-]{16,})[^\s)]*)", text)
    if m_url:
        cfg["doc_url"] = m_url.group(1).strip()
        if not cfg["doc_id"]:
            cfg["doc_id"] = m_url.group(2).strip()
    elif cfg["doc_id"]:
        cfg["doc_url"] = f"https://docs.google.com/document/d/{cfg['doc_id']}/edit"

    m_width = re.search(r"--target-width\s+(\d+)", text)
    if m_width:
        try:
            cfg["target_width"] = int(m_width.group(1))
        except ValueError:
            pass

    for line in text.splitlines():
        stripped = line.strip()
        m_row = re.match(
            r"^\|\s*`([^`]+\.md)`\s*\|\s*([^|]+?)\s*\|\s*`([^`]+)`\s*\|",
            stripped,
        )
        if m_row:
            fname = m_row.group(1).strip()
            cfg["tabs"][fname] = {
                "label": m_row.group(2).strip(),
                "tab_id": m_row.group(3).strip(),
            }
            continue
        m_two = re.match(r"^\|\s*`([^`]+\.md)`\s*\|\s*([^|]+?)\s*\|", stripped)
        if m_two:
            fname = m_two.group(1).strip()
            if fname not in cfg["tabs"]:
                cfg["tabs"][fname] = {
                    "label": m_two.group(2).strip(),
                    "tab_id": "",
                }

    return cfg


def parse_gemini_tab_labels(md_dir: Path) -> dict[str, str]:
    """Read optional tab-to-file labels from GEMINI.md if present in a course workspace."""
    cfg = parse_gemini_gdocs_config(md_dir)
    return {fname: info["label"] for fname, info in cfg["tabs"].items() if info.get("label")}


def build_gdocs_file_info(gdocs_cfg: dict[str, Any], filename: str) -> dict[str, Any]:
    tab_entry = gdocs_cfg.get("tabs", {}).get(filename, {})
    tab_id = tab_entry.get("tab_id", "")
    doc_id = gdocs_cfg.get("doc_id", "")
    linked = bool(doc_id and tab_id)
    doc_url = ""
    if linked:
        base_url = gdocs_cfg.get("doc_url", "") or f"https://docs.google.com/document/d/{doc_id}/edit"
        if "tab=" not in base_url:
            sep = "&" if "?" in base_url else "?"
            doc_url = f"{base_url}{sep}tab={urllib.parse.quote(tab_id, safe='.')}"
        else:
            doc_url = base_url
    return {
        "linked": linked,
        "doc_id": doc_id if linked else "",
        "doc_url": doc_url,
        "tab_id": tab_id if linked else "",
        "tab_label": tab_entry.get("label", "") if linked else "",
        "target_width": gdocs_cfg.get("target_width") if linked else None,
        "cli_available": bool(gdocs_cfg.get("cli_available")),
    }


def _extract_json_object(raw: str) -> dict[str, Any] | None:
    text = raw.strip()
    if not text:
        return None
    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except Exception:
        pass
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end > start:
        try:
            parsed = json.loads(text[start : end + 1])
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            pass
    return None


def _extract_prefixed_json(raw: str, prefix: str) -> Any:
    for line in raw.splitlines():
        idx = line.find(prefix)
        if idx != -1:
            payload = line[idx + len(prefix) :].strip()
            try:
                return json.loads(payload)
            except Exception:
                pass
    return None


def _normalize_conflict_list(raw_conflicts: Any) -> list[dict[str, Any]]:
    if not isinstance(raw_conflicts, list):
        return []
    out: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_conflicts, start=1):
        if isinstance(item, dict):
            base_text = (
                item.get("base_content")
                or item.get("base")
                or item.get("base_text")
                or ""
            )
            local_text = (
                item.get("local_content")
                or item.get("local")
                or item.get("local_text")
                or ""
            )
            remote_text = (
                item.get("remote_content")
                or item.get("remote")
                or item.get("remote_text")
                or ""
            )
            out.append(
                {
                    "index": idx,
                    "heading": str(item.get("heading") or item.get("tag") or f"Section {idx}"),
                    "base": str(base_text),
                    "local": str(local_text),
                    "remote": str(remote_text),
                    "reason": str(item.get("reason") or ""),
                }
            )
        else:
            out.append(
                {
                    "index": idx,
                    "heading": f"Conflict {idx}",
                    "base": "",
                    "local": "",
                    "remote": str(item),
                    "reason": "",
                }
            )
    return out


def _clean_gdocs_error(stderr_text: str, stdout_text: str) -> str:
    """Extract the most actionable error line, ignoring verbose LOAS restriction dumps."""
    raw = (stderr_text or stdout_text or "").strip()
    if not raw:
        return "Google Docs sync failed."
    lines = [ln.strip() for ln in raw.splitlines() if ln.strip()]
    useful = [
        ln for ln in lines
        if not ln.startswith("restriction #")
        and not ln.startswith("For debugging purposes, these are the current permissions:")
        and not ln.startswith("WARNING: Detected unrendered LaTeX math syntax")
        and not ln.startswith("Google Docs Markdown conversion does not support raw LaTeX")
        and not ln.startswith("Remediation:")
        and not ln.startswith("1) Preprocess display math")
        and not ln.startswith("2) Or format inline metrics")
        and not ln.startswith("blaze run //learning/gemini/agents/clis/latex_math")
        and not ln.startswith("Rate limited, retrying")
    ]
    for ln in reversed(useful):
        if "RPC_RESTRICTIONS_VIOLATION" not in ln and "warning: comment anchor" not in ln.lower():
            return ln
    return useful[-1] if useful else lines[-1]


def _log_gdocs_sync(
    context: str,
    course_code: str,
    md_path: Path,
    gdocs_info: dict[str, Any],
    result: dict[str, Any],
    *,
    elapsed_seconds: float | None = None,
) -> None:
    """Emit a structured diagnostic line to stderr (server.log) for Google Docs sync ops."""
    ts = dt.datetime.now(tz=dt.timezone.utc).strftime("%d/%b/%Y %H:%M:%S")
    tab_id = str(gdocs_info.get("tab_id") or "")
    status = str(result.get("status") or ("ok" if result.get("ok") else "error"))
    mode = str(result.get("mode") or "")
    written = result.get("written")
    local_ops = result.get("local_ops")
    rev_before = str(result.get("revision_id_before") or "")
    rev_after = str(result.get("revision_id_after") or "")
    err = str(result.get("raw_error") or result.get("error") or "").replace("\n", " ").strip()
    if len(err) > 220:
        err = err[:217] + "..."
    parts = [
        f"[{ts}] [gdocs:{context}]",
        f"course={course_code}",
        f"file={md_path.name}",
        f"tab={tab_id}",
        f"ok={bool(result.get('ok'))}",
        f"status={status}",
    ]
    if elapsed_seconds is not None:
        parts.append(f"elapsed={elapsed_seconds:.2f}s")
    if mode:
        parts.append(f"mode={mode}")
    if written is not None:
        parts.append(f"written={bool(written)}")
    if local_ops is not None:
        parts.append(f"local_ops={local_ops}")
    if rev_before or rev_after:
        parts.append(f"rev={rev_before[:12]}->{rev_after[:12]}")
    if err:
        parts.append(f"error={err!r}")
    sys.stderr.write(" ".join(parts) + "\n")
    sys.stderr.flush()


def _remaining_timeout(deadline: float | None, default_timeout: float) -> float:
    """Return remaining seconds until deadline, capped at default_timeout (0.0 if expired)."""
    if deadline is None:
        return max(0.0, float(default_timeout))
    rem = deadline - time.monotonic()
    if rem <= 0.05:
        return 0.0
    return min(float(default_timeout), rem)


def run_gdocs_sync(
    md_path: Path,
    gdocs_info: dict[str, Any],
    *,
    prefer: str = "",
) -> dict[str, Any]:
    doc_meta = {
        "doc_id": str(gdocs_info.get("doc_id") or ""),
        "doc_url": str(gdocs_info.get("doc_url") or ""),
        "tab_id": str(gdocs_info.get("tab_id") or ""),
        "tab_label": str(gdocs_info.get("tab_label") or ""),
    }
    if not gdocs_info.get("linked"):
        return {
            "ok": False,
            "status": "unlinked",
            "summary": "This Markdown file is not linked to a Google Docs tab.",
            **doc_meta,
        }
    if not Path(GDOCS_BIN).is_file():
        return {
            "ok": False,
            "status": "unavailable",
            "summary": "Google Docs sync tool is not available on this machine.",
            **doc_meta,
        }

    cmd = [
        GDOCS_BIN,
        "mutate",
        "sync",
        gdocs_info["doc_id"],
        str(md_path),
        "--tab",
        gdocs_info["tab_id"],
        "--render-math=false",
        "--json",
    ]
    target_width = gdocs_info.get("target_width")
    if target_width:
        cmd.extend(["--target-width", str(target_width)])
    if prefer == "local":
        cmd.append("--prefer-local")
    elif prefer == "remote":
        cmd.append("--prefer-remote")

    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=GDOCS_SYNC_TIMEOUT_SECONDS,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return {
            "ok": False,
            "status": "timeout",
            "timed_out": True,
            "summary": f"Google Docs sync timed out after {GDOCS_SYNC_TIMEOUT_SECONDS}s.",
            "raw_error": f"Timed out after {GDOCS_SYNC_TIMEOUT_SECONDS}s waiting for Google Docs (API rate limit or network delay).",
            **doc_meta,
        }
    except OSError as exc:
        return {
            "ok": False,
            "status": "error",
            "summary": f"Could not run Google Docs sync ({exc}).",
            "raw_error": str(exc),
            **doc_meta,
        }

    data = _extract_json_object(proc.stdout) or {}
    stderr_text = (proc.stderr or "").strip()
    mode = str(data.get("mode") or "")
    rev_before = str(data.get("revision_id_before") or "")
    rev_after = str(data.get("revision_id_after") or "")

    conflicts_raw = data.get("conflicts")
    if not conflicts_raw:
        conflicts_raw = _extract_prefixed_json(stderr_text, "CONFLICT_JSON:")
    conflicts = _normalize_conflict_list(conflicts_raw)

    orphan_risk = data.get("orphan_risk") or []
    if not orphan_risk:
        orphan_obj = _extract_prefixed_json(stderr_text, "ORPHAN_JSON:")
        if isinstance(orphan_obj, dict):
            orphan_risk = orphan_obj.get("orphan_risk") or []

    pending_suggestions = data.get("pending_suggestions") or []
    blocked_suggestions = [
        s for s in pending_suggestions if isinstance(s, dict) and s.get("blocked")
    ]
    remote_changes = data.get("remote_changes") or []

    if conflicts or "CONFLICT_JSON:" in stderr_text:
        return {
            "ok": False,
            "status": "conflict",
            "summary": (
                f"Sync paused: {len(conflicts) or 1} conflicting change"
                f"{'s' if len(conflicts) != 1 else ''} found between your local file and Google Docs."
            ),
            "mode": mode,
            "revision_id_before": rev_before,
            "revision_id_after": rev_after,
            "conflicts": conflicts,
            "remote_changes": remote_changes,
            "raw_error": stderr_text,
            **doc_meta,
        }

    if orphan_risk and proc.returncode != 0:
        return {
            "ok": False,
            "status": "orphan_risk",
            "summary": (
                f"Sync paused: pushing these edits would detach {len(orphan_risk)} open "
                f"Google Docs comment{'s' if len(orphan_risk) != 1 else ''}."
            ),
            "mode": mode,
            "revision_id_before": rev_before,
            "revision_id_after": rev_after,
            "orphan_risk": orphan_risk,
            "raw_error": stderr_text,
            **doc_meta,
        }

    if blocked_suggestions and proc.returncode != 0:
        return {
            "ok": False,
            "status": "pending_suggestions",
            "summary": (
                f"Sync paused: {len(blocked_suggestions)} block"
                f"{'s have' if len(blocked_suggestions) != 1 else ' has'} pending suggestions in Google Docs."
            ),
            "mode": mode,
            "revision_id_before": rev_before,
            "revision_id_after": rev_after,
            "pending_suggestions": blocked_suggestions,
            "raw_error": stderr_text,
            **doc_meta,
        }

    if proc.returncode != 0:
        msg = _clean_gdocs_error(stderr_text, proc.stdout)
        return {
            "ok": False,
            "status": "error",
            "summary": "Could not sync with Google Docs.",
            "mode": mode,
            "revision_id_before": rev_before,
            "revision_id_after": rev_after,
            "raw_error": msg,
            **doc_meta,
        }

    written = bool(data.get("written"))
    local_ops = int(data.get("local_ops") or 0)
    remote_count = len(remote_changes) if isinstance(remote_changes, list) else 0

    if written and remote_count > 0:
        status = "merged"
        summary = "Saved and merged changes with Google Docs."
    elif written or local_ops > 0:
        status = "pushed"
        summary = "Synced your edits to Google Docs."
    elif remote_count > 0:
        status = "pulled"
        summary = f"Pulled {remote_count} update{'s' if remote_count != 1 else ''} from Google Docs."
    else:
        status = "unchanged"
        summary = "Up to date with Google Docs."

    return {
        "ok": True,
        "status": status,
        "summary": summary,
        "mode": mode,
        "missing_baseline": mode == "overwrite",
        "written": written,
        "changed": bool(data.get("changed")),
        "local_ops": local_ops,
        "remote_changes_count": remote_count,
        "revision_id_before": rev_before,
        "revision_id_after": rev_after,
        "prefer": str(data.get("prefer") or prefer or ""),
        **doc_meta,
    }


def _extract_editor_from_payload(payload: Any) -> tuple[str, str]:
    """Extract (display_name, modified_time) from gdocs JSON responses."""
    def _pick_user(obj: Any) -> tuple[str, str]:
        if not isinstance(obj, dict):
            return "", ""
        mod_time = str(obj.get("modifiedTime") or obj.get("modified_time") or obj.get("modified") or "")
        for key in ("lastModifyingUser", "last_modifying_user", "lastAuthor", "author"):
            user = obj.get(key)
            if isinstance(user, dict):
                name = str(
                    user.get("displayName")
                    or user.get("display_name")
                    or user.get("name")
                    or user.get("emailAddress")
                    or user.get("email")
                    or ""
                ).strip()
                if name:
                    return name, mod_time
            elif isinstance(user, str) and user.strip():
                return user.strip(), mod_time
        return "", mod_time

    if isinstance(payload, list) and payload:
        for item in reversed(payload):
            name, mod_time = _pick_user(item)
            if name:
                return name, mod_time
        return _pick_user(payload[-1])

    if isinstance(payload, dict):
        revs = payload.get("revisions")
        if isinstance(revs, list) and revs:
            name, mod_time = _extract_editor_from_payload(revs)
            if name:
                return name, mod_time
        return _pick_user(payload)

    return "", ""


def get_gdocs_last_editor(
    doc_id: str,
    *,
    revision_id: str = "",
    deadline: float | None = None,
) -> tuple[str, str]:
    if not doc_id or not Path(GDOCS_BIN).is_file():
        return "", ""
    now = time.monotonic()
    cache_key = f"{doc_id}::{revision_id}" if revision_id else doc_id
    ttl = 600.0 if revision_id else 120.0
    cached = _GDOCS_EDITOR_CACHE.get(cache_key)
    if cached and (now - cached[0]) < ttl:
        return cached[1], cached[2]

    name = ""
    mod_time = ""
    for subcmd in (["readonly", "info", doc_id, "--json"], ["readonly", "list-revisions", doc_id, "--json"]):
        sub_timeout = _remaining_timeout(deadline, 12.0)
        if sub_timeout <= 0.2:
            break
        try:
            proc = subprocess.run(
                [GDOCS_BIN, *subcmd],
                capture_output=True,
                text=True,
                timeout=sub_timeout,
                check=False,
            )
        except (subprocess.TimeoutExpired, OSError):
            continue
        raw = (proc.stdout or "").strip()
        if not raw:
            continue
        parsed: Any = None
        try:
            parsed = json.loads(raw)
        except Exception:
            parsed = _extract_json_object(raw)
        if parsed is not None:
            name, mod_time = _extract_editor_from_payload(parsed)
        if not name:
            m_by = re.search(r"^(?:Last Modified By|Modified By|Author):\s*(.+)$", raw, re.I | re.M)
            if m_by:
                name = m_by.group(1).strip()
        if not mod_time:
            m_tm = re.search(r"^(?:Last Modified|Modified(?: Time)?):\s*(.+)$", raw, re.I | re.M)
            if m_tm:
                mod_time = m_tm.group(1).strip()
        if name:
            break

    if name or mod_time:
        _GDOCS_EDITOR_CACHE[cache_key] = (now, name, mod_time)
        if revision_id:
            _GDOCS_EDITOR_CACHE[doc_id] = (now, name, mod_time)
    return name, mod_time


def run_gdocs_check(
    md_path: Path,
    gdocs_info: dict[str, Any],
    *,
    include_editor: bool = True,
    deadline: float | None = None,
    timeout_seconds: float | None = None,
) -> dict[str, Any]:
    """Read-only check (--dry-run --json) for edits or suggestions made in Google Docs."""
    if not gdocs_info.get("linked"):
        return {
            "ok": True,
            "linked": False,
            "has_remote_changes": False,
            "has_direct_edits": False,
            "has_pending_suggestions": False,
            "remote_changes_count": 0,
            "conflicts_count": 0,
            "pending_suggestions_count": 0,
            "summary": "This page is not linked to a Google Docs tab.",
        }
    if not Path(GDOCS_BIN).is_file():
        return {
            "ok": False,
            "linked": True,
            "has_remote_changes": False,
            "error": "Google Docs sync tool is not available on this machine.",
        }

    budget_s = float(timeout_seconds if timeout_seconds is not None else GDOCS_CHECK_TIMEOUT_SECONDS)
    effective_deadline = deadline if deadline is not None else (time.monotonic() + max(1.0, budget_s))
    sub_timeout = _remaining_timeout(effective_deadline, budget_s)
    if sub_timeout <= 0.0:
        return {
            "ok": False,
            "linked": True,
            "has_remote_changes": False,
            "timed_out": True,
            "status": "timeout",
            "error": f"Timed out checking Google Docs after {int(round(budget_s))}s.",
        }

    cmd = [
        GDOCS_BIN,
        "mutate",
        "sync",
        gdocs_info["doc_id"],
        str(md_path),
        "--tab",
        gdocs_info["tab_id"],
        "--render-math=false",
        "--dry-run",
        "--json",
    ]
    target_width = gdocs_info.get("target_width")
    if target_width:
        cmd.extend(["--target-width", str(target_width)])

    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=sub_timeout,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return {
            "ok": False,
            "linked": True,
            "has_remote_changes": False,
            "timed_out": True,
            "status": "timeout",
            "error": f"Timed out checking Google Docs after {int(round(budget_s))}s.",
        }
    except OSError as exc:
        return {
            "ok": False,
            "linked": True,
            "has_remote_changes": False,
            "error": f"Could not check Google Docs ({exc}).",
        }

    data = _extract_json_object(proc.stdout) or {}
    stderr_text = (proc.stderr or "").strip()

    conflicts_raw = data.get("conflicts")
    if not conflicts_raw:
        conflicts_raw = _extract_prefixed_json(stderr_text, "CONFLICT_JSON:")
    conflicts = _normalize_conflict_list(conflicts_raw)

    remote_changes = data.get("remote_changes")
    if not isinstance(remote_changes, list):
        remote_changes = []

    pending_suggestions = data.get("pending_suggestions")
    if not isinstance(pending_suggestions, list):
        pending_suggestions = []

    if proc.returncode != 0 and not conflicts and not remote_changes and not pending_suggestions:
        msg = _clean_gdocs_error(stderr_text, proc.stdout)
        return {
            "ok": False,
            "linked": True,
            "has_remote_changes": False,
            "error": msg,
        }

    has_direct_edits = len(remote_changes) > 0 or len(conflicts) > 0
    has_pending_suggestions = len(pending_suggestions) > 0
    has_remote = has_direct_edits or has_pending_suggestions
    mode = str(data.get("mode") or "")
    rev_before = str(data.get("revision_id_before") or "")
    rev_after = str(data.get("revision_id_after") or "")
    revision_id = rev_before or rev_after

    last_modified_by = ""
    last_modified_time = ""
    if has_remote and include_editor:
        last_modified_by, last_modified_time = get_gdocs_last_editor(
            gdocs_info["doc_id"],
            revision_id=revision_id,
            deadline=effective_deadline,
        )

    return {
        "ok": True,
        "linked": True,
        "doc_id": gdocs_info["doc_id"],
        "doc_url": gdocs_info.get("doc_url", ""),
        "tab_id": gdocs_info["tab_id"],
        "tab_label": gdocs_info.get("tab_label", ""),
        "mode": mode,
        "missing_baseline": mode == "overwrite",
        "has_remote_changes": has_remote,
        "has_direct_edits": has_direct_edits,
        "has_pending_suggestions": has_pending_suggestions,
        "remote_changes_count": len(remote_changes),
        "conflicts_count": len(conflicts),
        "pending_suggestions_count": len(pending_suggestions),
        "remote_changes": remote_changes,
        "conflicts": conflicts,
        "pending_suggestions": pending_suggestions,
        "revision_id": revision_id,
        "revision_id_before": rev_before,
        "revision_id_after": rev_after,
        "last_modified_by": last_modified_by,
        "last_modified_time": last_modified_time,
        "checked_at": dt.datetime.now(tz=dt.timezone.utc).isoformat(),
    }


_GDOCS_NOTIF_LOCK = threading.Lock()
_GDOCS_NOTIF_COOLDOWN_SECONDS = 60.0
_GDOCS_NOTIF_STATE: dict[str, Any] = {
    "checking": False,
    "last_checked_at": "",
    "last_check_monotonic": 0.0,
    "last_error": "",
    "docs_meta": {},  # doc_id -> {"sig": str, "modified_time": str, "last_modified_by": str, "scanned_tabs": int}
    "items": {},      # (course_code, md_file) -> dict
    "checked_tabs_count": 0,
    "courses_checked": 0,
}


def _probe_gdoc_metadata(doc_id: str, timeout_seconds: float = 12.0) -> dict[str, Any]:
    """Cheap 1-call metadata check for a Google Doc to detect whether any tab changed."""
    if not doc_id or not Path(GDOCS_BIN).is_file():
        return {"ok": False, "sig": "", "modified_time": "", "last_modified_by": "", "version": ""}
    try:
        proc = subprocess.run(
            [GDOCS_BIN, "readonly", "info", doc_id, "--json"],
            capture_output=True,
            text=True,
            timeout=timeout_seconds,
            check=False,
        )
    except (subprocess.TimeoutExpired, OSError):
        return {"ok": False, "sig": "", "modified_time": "", "last_modified_by": "", "version": ""}

    raw = (proc.stdout or "").strip()
    parsed: Any = None
    if raw:
        try:
            parsed = json.loads(raw)
        except Exception:
            parsed = _extract_json_object(raw)
    name, mod_time = _extract_editor_from_payload(parsed) if parsed is not None else ("", "")
    version = ""
    if isinstance(parsed, dict):
        for k in ("version", "headRevisionId", "revisionId", "revision_id", "revisionNumber"):
            val = parsed.get(k)
            if val is not None and str(val).strip():
                version = str(val).strip()
                break
        if not mod_time:
            mod_time = str(parsed.get("modifiedTime") or parsed.get("modified_time") or "").strip()
    if not mod_time and raw:
        m_tm = re.search(r"^(?:Last Modified|Modified(?: Time)?):\s*(.+)$", raw, re.I | re.M)
        if m_tm:
            mod_time = m_tm.group(1).strip()
    if not name and raw:
        m_by = re.search(r"^(?:Last Modified By|Modified By|Author):\s*(.+)$", raw, re.I | re.M)
        if m_by:
            name = m_by.group(1).strip()

    sig_parts = [p for p in (mod_time, version) if p]
    sig = "|".join(sig_parts)
    return {
        "ok": proc.returncode == 0 and bool(sig or name),
        "sig": sig,
        "modified_time": mod_time,
        "last_modified_by": name,
        "version": version,
    }


def _record_gdocs_notif_tab_result(
    course_code: str,
    md_file: str,
    gdocs_info: dict[str, Any],
    result: dict[str, Any],
    *,
    course_title: str = "",
    html_file: str = "",
    page_label: str = "",
    order_idx: int = 999,
    fallback_editor: str = "",
    fallback_mod_time: str = "",
) -> None:
    """Update or clear a single tab entry in the shared cross-app Google Docs notifications cache."""
    if not course_code or not md_file or not isinstance(result, dict) or not result.get("ok"):
        return
    key = (course_code, md_file)
    has_remote = bool(result.get("has_remote_changes"))
    with _GDOCS_NOTIF_LOCK:
        if not has_remote:
            _GDOCS_NOTIF_STATE["items"].pop(key, None)
            return
        existing = _GDOCS_NOTIF_STATE["items"].get(key) or {}
        _GDOCS_NOTIF_STATE["items"][key] = {
            "course_code": course_code,
            "course_title": course_title or existing.get("course_title") or course_code,
            "md_file": md_file,
            "html_file": html_file or existing.get("html_file") or "",
            "page_label": page_label or existing.get("page_label") or gdocs_info.get("tab_label") or md_file,
            "tab_id": gdocs_info.get("tab_id") or result.get("tab_id") or existing.get("tab_id") or "",
            "tab_label": gdocs_info.get("tab_label") or result.get("tab_label") or existing.get("tab_label") or md_file,
            "doc_id": gdocs_info.get("doc_id") or result.get("doc_id") or existing.get("doc_id") or "",
            "doc_url": gdocs_info.get("doc_url") or result.get("doc_url") or existing.get("doc_url") or "",
            "has_remote_changes": True,
            "has_direct_edits": bool(result.get("has_direct_edits")),
            "has_pending_suggestions": bool(result.get("has_pending_suggestions")),
            "remote_changes_count": int(result.get("remote_changes_count") or 0),
            "conflicts_count": int(result.get("conflicts_count") or 0),
            "pending_suggestions_count": int(result.get("pending_suggestions_count") or 0),
            "missing_baseline": bool(result.get("missing_baseline")),
            "last_modified_by": str(result.get("last_modified_by") or fallback_editor or existing.get("last_modified_by") or ""),
            "last_modified_time": str(result.get("last_modified_time") or fallback_mod_time or existing.get("last_modified_time") or ""),
            "checked_at": str(result.get("checked_at") or dt.datetime.now(tz=dt.timezone.utc).isoformat()),
            "order_idx": order_idx if order_idx != 999 else int(existing.get("order_idx", 999)),
        }


def _clear_gdocs_notif_tab(course_code: str, md_file: str) -> None:
    """Immediately clear a synced/resolved tab from the global Google Docs notification cache."""
    if not course_code or not md_file:
        return
    with _GDOCS_NOTIF_LOCK:
        _GDOCS_NOTIF_STATE["items"].pop((course_code, md_file), None)


def _get_gdocs_notifications_snapshot(course_code: str = "") -> dict[str, Any]:
    with _GDOCS_NOTIF_LOCK:
        raw_items = list(_GDOCS_NOTIF_STATE["items"].values())
        if course_code:
            raw_items = [it for it in raw_items if it.get("course_code") == course_code]
        raw_items.sort(key=lambda it: (str(it.get("course_title") or "").lower(), int(it.get("order_idx", 999)), str(it.get("md_file") or "")))
        items_out = [{k: v for k, v in it.items() if k != "order_idx"} for it in raw_items]
        return {
            "ok": True,
            "checking": bool(_GDOCS_NOTIF_STATE["checking"]),
            "last_checked_at": str(_GDOCS_NOTIF_STATE["last_checked_at"] or ""),
            "checked_tabs_count": int(_GDOCS_NOTIF_STATE["checked_tabs_count"] or 0),
            "courses_checked": int(_GDOCS_NOTIF_STATE["courses_checked"] or 0),
            "error": str(_GDOCS_NOTIF_STATE["last_error"] or ""),
            "items": items_out,
            "count": len(items_out),
        }


def _run_gdocs_notifications_scan_worker(
    repo_dir: Path,
    *,
    force: bool = False,
    target_course_code: str = "",
) -> None:
    checked_tabs = 0
    courses_checked = 0
    err_msg = ""
    try:
        discovered = discover_courses(repo_dir)
        courses = discovered.get("courses") if isinstance(discovered, dict) else []
        selected: list[dict[str, Any]] = []
        for c in courses:
            if not isinstance(c, dict):
                continue
            code = str(c.get("code") or "")
            if not code or not c.get("markdown_dir_path"):
                continue
            if c.get("active") or (target_course_code and code == target_course_code):
                selected.append(c)

        # Group HTML-mapped tabs by Google Doc ID so each unique Doc gets 1 fast metadata probe
        docs_work: dict[str, list[dict[str, Any]]] = {}
        active_keys_seen: set[tuple[str, str]] = set()
        for course in selected:
            code = str(course["code"])
            title = str(course.get("title") or code)
            md_dir = Path(str(course["markdown_dir_path"]))
            if not md_dir.is_dir():
                continue
            gdocs_cfg = parse_gemini_gdocs_config(md_dir)
            doc_id = str(gdocs_cfg.get("doc_id") or "")
            tabs_map = gdocs_cfg.get("tabs") if isinstance(gdocs_cfg, dict) else {}
            if not doc_id or not isinstance(tabs_map, dict) or not tabs_map:
                continue

            seen_md: set[str] = set()
            course_tabs: list[dict[str, Any]] = []
            for idx, page in enumerate(course.get("pages") or []):
                if not isinstance(page, dict):
                    continue
                md_name = str(page.get("markdown_file") or "").strip()
                if not md_name or md_name in seen_md or md_name not in tabs_map:
                    continue
                md_path = md_dir / md_name
                if not md_path.is_file():
                    continue
                gdocs_info = build_gdocs_file_info(gdocs_cfg, md_name)
                if not gdocs_info.get("linked"):
                    continue
                seen_md.add(md_name)
                active_keys_seen.add((code, md_name))
                course_tabs.append(
                    {
                        "order_idx": idx,
                        "course_code": code,
                        "course_title": title,
                        "md_name": md_name,
                        "md_path": md_path,
                        "html_file": str(page.get("filename") or ""),
                        "page_label": str(page.get("label") or gdocs_info.get("tab_label") or md_name),
                        "gdocs_info": gdocs_info,
                    }
                )
            if course_tabs:
                courses_checked += 1
                docs_work.setdefault(doc_id, []).extend(course_tabs)

        for doc_id, entries in docs_work.items():
            probe = _probe_gdoc_metadata(doc_id)
            with _GDOCS_NOTIF_LOCK:
                prev_meta = dict(_GDOCS_NOTIF_STATE["docs_meta"].get(doc_id) or {})

            if (
                not force
                and probe.get("ok")
                and probe.get("sig")
                and prev_meta.get("sig") == probe.get("sig")
                and int(prev_meta.get("scanned_tabs") or 0) == len(entries)
            ):
                checked_tabs += len(entries)
                continue

            doc_all_ok = True
            for entry in entries:
                checked_tabs += 1
                md_path = entry["md_path"]
                gdocs_info = entry["gdocs_info"]
                with get_file_lock(md_path):
                    res = run_gdocs_check(
                        md_path,
                        gdocs_info,
                        include_editor=False,
                        timeout_seconds=25.0,
                    )
                if res.get("ok"):
                    _record_gdocs_notif_tab_result(
                        entry["course_code"],
                        entry["md_name"],
                        gdocs_info,
                        res,
                        course_title=entry["course_title"],
                        html_file=entry["html_file"],
                        page_label=entry["page_label"],
                        order_idx=entry["order_idx"],
                        fallback_editor=str(probe.get("last_modified_by") or ""),
                        fallback_mod_time=str(probe.get("modified_time") or ""),
                    )
                    github_publish.record_gdocs_conflict_state(
                        entry["course_code"],
                        entry["md_name"],
                        conflicts_count=int(res.get("conflicts_count") or 0),
                        tab_label=gdocs_info.get("tab_label") or entry["md_name"],
                        doc_url=gdocs_info.get("doc_url") or "",
                    )
                else:
                    doc_all_ok = False
                    if not err_msg:
                        err_msg = str(res.get("error") or f"Could not check {entry['page_label']}")

            if doc_all_ok and probe.get("sig"):
                with _GDOCS_NOTIF_LOCK:
                    _GDOCS_NOTIF_STATE["docs_meta"][doc_id] = {
                        "sig": probe["sig"],
                        "modified_time": probe.get("modified_time") or "",
                        "last_modified_by": probe.get("last_modified_by") or "",
                        "scanned_tabs": len(entries),
                    }

        # Prune stale entries for courses/tabs that are no longer active
        if not target_course_code and active_keys_seen:
            with _GDOCS_NOTIF_LOCK:
                for key in list(_GDOCS_NOTIF_STATE["items"].keys()):
                    if key not in active_keys_seen:
                        _GDOCS_NOTIF_STATE["items"].pop(key, None)
    except Exception as exc:
        err_msg = f"Google Docs check failed: {exc}"
    finally:
        with _GDOCS_NOTIF_LOCK:
            _GDOCS_NOTIF_STATE["checking"] = False
            _GDOCS_NOTIF_STATE["last_checked_at"] = dt.datetime.now(tz=dt.timezone.utc).isoformat()
            _GDOCS_NOTIF_STATE["last_check_monotonic"] = time.monotonic()
            _GDOCS_NOTIF_STATE["checked_tabs_count"] = checked_tabs
            _GDOCS_NOTIF_STATE["courses_checked"] = courses_checked
            _GDOCS_NOTIF_STATE["last_error"] = err_msg


def _start_gdocs_notifications_scan(
    repo_dir: Path,
    *,
    force: bool = False,
    course_code: str = "",
) -> bool:
    """Kick off a background Google Docs scan if idle (and past cooldown unless force=True)."""
    if not Path(GDOCS_BIN).is_file():
        return False
    now = time.monotonic()
    with _GDOCS_NOTIF_LOCK:
        if _GDOCS_NOTIF_STATE["checking"]:
            return False
        last_m = float(_GDOCS_NOTIF_STATE["last_check_monotonic"] or 0.0)
        if not force and last_m > 0.0 and (now - last_m) < _GDOCS_NOTIF_COOLDOWN_SECONDS:
            return False
        _GDOCS_NOTIF_STATE["checking"] = True
        _GDOCS_NOTIF_STATE["last_error"] = ""
    t = threading.Thread(
        target=_run_gdocs_notifications_scan_worker,
        args=(repo_dir,),
        kwargs={"force": force, "target_course_code": course_code},
        daemon=True,
    )
    t.start()
    return True


def discover_git_compare_refs(repo_dir: Path) -> list[dict[str, str]]:
    """Return safe, user-friendly Git baseline refs (upstream GitHub branch, HEAD, main)."""
    refs: list[dict[str, str]] = []
    seen_shas: set[str] = set()

    def _probe(ref_id: str, git_ref: str, label: str, *, dedup_sha: bool = True) -> None:
        proc = subprocess.run(
            ["git", "-C", str(repo_dir), "log", "-1", "--format=%H%x1f%h%x1f%s", git_ref],
            capture_output=True,
            text=True,
            timeout=8,
            check=False,
        )
        if proc.returncode != 0:
            return
        parts = (proc.stdout or "").strip().split("\x1f")
        if len(parts) < 2 or not parts[0]:
            return
        full_sha, short_sha = parts[0], parts[1]
        subj = parts[2] if len(parts) >= 3 else ""
        if dedup_sha and full_sha in seen_shas:
            return
        seen_shas.add(full_sha)
        refs.append(
            {
                "id": ref_id,
                "git_ref": git_ref,
                "label": label,
                "commit_short": short_sha,
                "commit_subject": subj[:120],
            }
        )

    up_proc = subprocess.run(
        ["git", "-C", str(repo_dir), "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
        capture_output=True,
        text=True,
        timeout=8,
        check=False,
    )
    upstream = (up_proc.stdout or "").strip() if up_proc.returncode == 0 else ""
    if upstream and not upstream.startswith("-"):
        _probe("upstream", upstream, f"GitHub ({upstream})", dedup_sha=False)

    _probe("head", "HEAD", "Last local commit (HEAD)", dedup_sha=True)

    # Prefer origin/main if present, otherwise local main
    om_proc = subprocess.run(
        ["git", "-C", str(repo_dir), "rev-parse", "--verify", "--quiet", "origin/main"],
        capture_output=True,
        text=True,
        timeout=8,
        check=False,
    )
    if om_proc.returncode == 0:
        _probe("main", "origin/main", "Main branch (origin/main)", dedup_sha=False)
    else:
        _probe("main", "main", "Main branch (main)", dedup_sha=False)

    return refs


def read_git_blob(repo_dir: Path, git_ref: str, rel_posix: str) -> bytes | None:
    """Safely read raw bytes of a course_content file from a Git ref."""
    if not rel_posix.startswith("course_content/"):
        return None
    parts = Path(rel_posix).parts
    if any(p in ("", ".", "..") for p in parts):
        return None
    proc = subprocess.run(
        ["git", "-C", str(repo_dir), "show", f"{git_ref}:{rel_posix}"],
        capture_output=True,
        timeout=15,
        check=False,
    )
    if proc.returncode != 0:
        return None
    return proc.stdout


COMPONENT_LIB_WATCH_DIR = "skills/pls_course_skills"
COMPONENT_LIB_CATALOG_REL = (
    "skills/pls_course_skills/lesson-html-writer/references/component_catalog.html"
)
COMPONENT_UPDATES_AUTO_COOLDOWN_SECONDS = 600
COMPONENT_UPDATES_FETCH_TIMEOUT_SECONDS = 25
_COMP_UPDATES_LOCK = threading.Lock()
_COMP_UPDATES_STATE: dict[str, Any] = {
    "checking": False,
    "last_checked_at": "",
    "last_checked_monotonic": 0.0,
    "fetch_ok": None,
    "fetch_error": "",
    "local_branch": "",
    "github_https_url": "",
    "watched_refs": [],
    "branches": [],
    "has_updates": False,
    "total_commits": 0,
    "total_files": 0,
    "catalog_changed": False,
    "fingerprint": "",
    "error": "",
}
_SAFE_GIT_BRANCH_RE = re.compile(r"^[A-Za-z0-9._/-]+$")


def _discover_component_watch_branches(repo_dir: Path) -> tuple[str, list[str]]:
    """Return (current_branch, list_of_origin_branch_names_to_watch)."""
    local_branch = ""
    try:
        br = subprocess.run(
            ["git", "-C", str(repo_dir), "rev-parse", "--abbrev-ref", "HEAD"],
            capture_output=True,
            text=True,
            timeout=6,
            check=False,
        )
        if br.returncode == 0:
            local_branch = (br.stdout or "").strip()
    except Exception:
        local_branch = ""

    watched: list[str] = ["main"]
    try:
        up = subprocess.run(
            ["git", "-C", str(repo_dir), "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
            capture_output=True,
            text=True,
            timeout=6,
            check=False,
        )
        if up.returncode == 0:
            upstream = (up.stdout or "").strip()
            if upstream.startswith("origin/"):
                up_branch = upstream[len("origin/"):].strip()
                if (
                    up_branch
                    and up_branch not in watched
                    and up_branch != local_branch
                    and _SAFE_GIT_BRANCH_RE.fullmatch(up_branch)
                    and not up_branch.startswith("-")
                ):
                    watched.append(up_branch)
    except Exception:
        pass

    return local_branch, watched


def _get_origin_https_url(repo_dir: Path) -> str:
    try:
        rem = subprocess.run(
            ["git", "-C", str(repo_dir), "remote", "get-url", "origin"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        if rem.returncode == 0:
            parsed = github_publish.parse_github_remote_url(rem.stdout.strip())
            return parsed.get("https_url", "")
    except Exception:
        pass
    return ""


def _scan_component_library_updates_sync(repo_dir: Path, *, do_fetch: bool = True) -> dict[str, Any]:
    """Read-only Git fetch and comparison for skills/pls_course_skills on watched origin branches."""
    local_branch, branch_names = _discover_component_watch_branches(repo_dir)
    watched_refs = [f"origin/{b}" for b in branch_names]
    https_url = _get_origin_https_url(repo_dir)

    fetch_ok: bool | None = None
    fetch_error = ""
    if do_fetch and branch_names:
        env = os.environ.copy()
        env["GIT_TERMINAL_PROMPT"] = "0"
        try:
            proc = subprocess.run(
                ["git", "-C", str(repo_dir), "fetch", "--no-tags", "--quiet", "origin", *branch_names],
                capture_output=True,
                text=True,
                env=env,
                timeout=COMPONENT_UPDATES_FETCH_TIMEOUT_SECONDS,
                check=False,
            )
            if proc.returncode == 0:
                fetch_ok = True
            else:
                fetch_ok = False
                err_txt = (proc.stderr or proc.stdout or "").strip()
                fetch_error = err_txt.splitlines()[0][:240] if err_txt else f"git fetch exited {proc.returncode}"
        except subprocess.TimeoutExpired:
            fetch_ok = False
            fetch_error = "GitHub fetch timed out; comparing against last locally fetched refs."
        except Exception as exc:
            fetch_ok = False
            fetch_error = f"Could not reach GitHub ({exc}); comparing against last locally fetched refs."

    branches_out: list[dict[str, Any]] = []
    fp_parts: list[str] = []
    seen_commit_shas: set[str] = set()
    seen_file_paths: set[str] = set()
    any_catalog_changed = False

    for branch in branch_names:
        ref = f"origin/{branch}"
        ver = subprocess.run(
            ["git", "-C", str(repo_dir), "rev-parse", "--verify", "--quiet", ref],
            capture_output=True,
            text=True,
            timeout=6,
            check=False,
        )
        if ver.returncode != 0:
            branches_out.append(
                {
                    "branch": branch,
                    "ref": ref,
                    "available": False,
                    "has_updates": False,
                    "commit_count": 0,
                    "commits": [],
                    "file_count": 0,
                    "files": [],
                    "catalog_changed": False,
                    "latest_sha": "",
                    "latest_short_sha": "",
                    "latest_date": "",
                    "latest_subject": "",
                }
            )
            continue

        # 1. Files changed on remote ref since merge-base with HEAD
        diff_mb = subprocess.run(
            [
                "git", "-C", str(repo_dir), "diff", "--name-status",
                f"HEAD...{ref}", "--", COMPONENT_LIB_WATCH_DIR,
            ],
            capture_output=True,
            text=True,
            timeout=12,
            check=False,
        )
        # 2. Files whose content actually differs between HEAD and remote ref
        diff_raw = subprocess.run(
            [
                "git", "-C", str(repo_dir), "diff", "--name-only",
                "HEAD", ref, "--", COMPONENT_LIB_WATCH_DIR,
            ],
            capture_output=True,
            text=True,
            timeout=12,
            check=False,
        )
        actually_diff = {
            line.strip()
            for line in (diff_raw.stdout or "").splitlines()
            if line.strip()
        }

        files_changed: list[dict[str, str]] = []
        if diff_mb.returncode == 0:
            for line in (diff_mb.stdout or "").splitlines():
                parts = line.split("\t")
                if len(parts) < 2:
                    continue
                status_code = parts[0].strip()
                rel_path = parts[-1].strip()
                if not rel_path:
                    continue
                if actually_diff and rel_path not in actually_diff:
                    continue
                if not actually_diff:
                    continue
                files_changed.append({"status": status_code, "path": rel_path})

        # 3. Commits on remote ref not in HEAD that touch skills/pls_course_skills
        commits: list[dict[str, str]] = []
        if files_changed:
            log_proc = subprocess.run(
                [
                    "git", "-C", str(repo_dir), "log", "--no-merges", "-n", "25",
                    "--format=%H%x1f%h%x1f%an%x1f%aI%x1f%s",
                    f"HEAD..{ref}", "--", COMPONENT_LIB_WATCH_DIR,
                ],
                capture_output=True,
                text=True,
                timeout=12,
                check=False,
            )
            if log_proc.returncode == 0:
                for row in (log_proc.stdout or "").splitlines():
                    cols = row.split("\x1f")
                    if len(cols) < 5:
                        continue
                    commits.append(
                        {
                            "sha": cols[0].strip(),
                            "short_sha": cols[1].strip(),
                            "author": cols[2].strip(),
                            "date": cols[3].strip(),
                            "subject": cols[4].strip(),
                        }
                    )

        catalog_changed = any(f["path"] == COMPONENT_LIB_CATALOG_REL for f in files_changed)
        branch_has_updates = bool(files_changed)
        latest = commits[0] if commits else {}

        if branch_has_updates:
            latest_sha = latest.get("sha") or ver.stdout.strip()
            fp_parts.append(f"{ref}:{latest_sha}:{len(files_changed)}")
            for c in commits:
                seen_commit_shas.add(c["sha"])
            for f in files_changed:
                seen_file_paths.add(f["path"])
            if catalog_changed:
                any_catalog_changed = True

        branches_out.append(
            {
                "branch": branch,
                "ref": ref,
                "available": True,
                "has_updates": branch_has_updates,
                "commit_count": len(commits),
                "commits": commits,
                "file_count": len(files_changed),
                "files": files_changed,
                "catalog_changed": catalog_changed,
                "latest_sha": latest.get("sha", ""),
                "latest_short_sha": latest.get("short_sha", ""),
                "latest_date": latest.get("date", ""),
                "latest_subject": latest.get("subject", ""),
            }
        )

    fingerprint = (
        hashlib.sha256("|".join(sorted(fp_parts)).encode("utf-8")).hexdigest()[:16]
        if fp_parts
        else ""
    )
    now_iso = dt.datetime.now(tz=dt.timezone.utc).isoformat()
    now_mono = time.monotonic()

    return {
        "checking": False,
        "last_checked_at": now_iso,
        "last_checked_monotonic": now_mono,
        "fetch_ok": fetch_ok,
        "fetch_error": fetch_error,
        "local_branch": local_branch,
        "github_https_url": https_url,
        "watched_refs": watched_refs,
        "branches": branches_out,
        "has_updates": bool(fp_parts),
        "total_commits": len(seen_commit_shas),
        "total_files": len(seen_file_paths),
        "catalog_changed": any_catalog_changed,
        "fingerprint": fingerprint,
        "error": "",
    }


def _get_component_updates_snapshot() -> dict[str, Any]:
    with _COMP_UPDATES_LOCK:
        snap = {k: v for k, v in _COMP_UPDATES_STATE.items() if k != "last_checked_monotonic"}
    dismissed_fp = str(load_state().get("component_library_dismissed") or "").strip()
    fp = str(snap.get("fingerprint") or "").strip()
    has_updates = bool(snap.get("has_updates"))
    dismissed = bool(has_updates and fp and dismissed_fp == fp)
    snap["ok"] = True
    snap["dismissed"] = dismissed
    snap["active_alert"] = bool(has_updates and not dismissed)
    snap["watch_dir"] = COMPONENT_LIB_WATCH_DIR
    snap["catalog_rel_path"] = COMPONENT_LIB_CATALOG_REL
    return snap


def _start_component_updates_scan(repo_dir: Path, *, force: bool = False) -> bool:
    now_mono = time.monotonic()
    with _COMP_UPDATES_LOCK:
        if _COMP_UPDATES_STATE.get("checking"):
            return False
        last_mono = float(_COMP_UPDATES_STATE.get("last_checked_monotonic") or 0.0)
        if not force and last_mono > 0 and (now_mono - last_mono) < COMPONENT_UPDATES_AUTO_COOLDOWN_SECONDS:
            return False
        _COMP_UPDATES_STATE["checking"] = True
        _COMP_UPDATES_STATE["error"] = ""

    def _worker() -> None:
        try:
            res = _scan_component_library_updates_sync(repo_dir, do_fetch=True)
            with _COMP_UPDATES_LOCK:
                _COMP_UPDATES_STATE.update(res)
        except Exception as exc:
            with _COMP_UPDATES_LOCK:
                _COMP_UPDATES_STATE["checking"] = False
                _COMP_UPDATES_STATE["error"] = f"Component library check failed: {exc}"
                _COMP_UPDATES_STATE["last_checked_at"] = dt.datetime.now(tz=dt.timezone.utc).isoformat()
                _COMP_UPDATES_STATE["last_checked_monotonic"] = time.monotonic()

    t = threading.Thread(target=_worker, name="component-lib-updates-scan", daemon=True)
    t.start()
    return True


def _get_component_updates_diff(repo_dir: Path, requested_ref: str) -> tuple[dict[str, Any] | None, str, HTTPStatus]:
    _, branch_names = _discover_component_watch_branches(repo_dir)
    allowed_refs = [f"origin/{b}" for b in branch_names]
    ref = requested_ref.strip() if requested_ref else ""
    if not ref:
        # Pick the first watched ref that has updates, or origin/main
        snap = _get_component_updates_snapshot()
        for b in snap.get("branches") or []:
            if b.get("has_updates"):
                ref = b.get("ref", "")
                break
        if not ref and allowed_refs:
            ref = allowed_refs[0]
    if ref not in allowed_refs:
        return None, f"Unsupported ref '{ref}'. Allowed: {', '.join(allowed_refs)}", HTTPStatus.BAD_REQUEST

    stat_proc = subprocess.run(
        [
            "git", "-C", str(repo_dir), "diff", "--stat=100",
            f"HEAD...{ref}", "--", COMPONENT_LIB_WATCH_DIR,
        ],
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    diff_proc = subprocess.run(
        [
            "git", "-C", str(repo_dir), "diff", "--no-color",
            f"HEAD...{ref}", "--", COMPONENT_LIB_WATCH_DIR,
        ],
        capture_output=True,
        text=True,
        timeout=20,
        check=False,
    )
    if diff_proc.returncode != 0:
        err_msg = (diff_proc.stderr or "").strip() or f"Could not compute diff for {ref}"
        return None, err_msg, HTTPStatus.INTERNAL_SERVER_ERROR

    raw_diff = diff_proc.stdout or ""
    max_chars = 140000
    truncated = len(raw_diff) > max_chars
    diff_text = raw_diff[:max_chars] if truncated else raw_diff

    return (
        {
            "ok": True,
            "ref": ref,
            "stat": (stat_proc.stdout or "").strip(),
            "diff": diff_text,
            "truncated": truncated,
        },
        "",
        HTTPStatus.OK,
    )


def _resolve_catalog_base_ref(repo_dir: Path) -> tuple[str, str]:
    """Return (git_ref, full_sha) for the official GitHub component catalog baseline."""
    for ref in ("origin/main", "main", "HEAD"):
        proc = subprocess.run(
            ["git", "-C", str(repo_dir), "rev-parse", "--verify", "--quiet", ref],
            capture_output=True,
            text=True,
            timeout=6,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            return ref, proc.stdout.strip()
    return "HEAD", ""


def _read_catalog_ref_blob(repo_dir: Path, git_ref: str, rel_subpath: str) -> bytes | None:
    """Safely read a blob under skills/pls_course_skills/lesson-html-writer/references/ from a Git ref."""
    clean = rel_subpath.lstrip("/").strip()
    if not clean:
        clean = "component_catalog.html"
    parts = Path(clean).parts
    if any(p in ("", ".", "..") for p in parts):
        return None
    full_rel = f"{CATALOG_REFS_REL_DIR}/{clean}"
    proc = subprocess.run(
        ["git", "-C", str(repo_dir), "show", f"{git_ref}:{full_rel}"],
        capture_output=True,
        timeout=15,
        check=False,
    )
    if proc.returncode != 0:
        return None
    return proc.stdout


def _load_catalog_draft_meta() -> dict[str, Any]:
    if not CATALOG_PROPOSAL_META_FILE.is_file():
        return {}
    try:
        raw = json.loads(CATALOG_PROPOSAL_META_FILE.read_text(encoding="utf-8"))
        return raw if isinstance(raw, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _save_catalog_draft_meta(meta: dict[str, Any]) -> None:
    CATALOG_PROPOSAL_META_FILE.parent.mkdir(parents=True, exist_ok=True)
    with get_file_lock(CATALOG_PROPOSAL_META_FILE):
        tmp = CATALOG_PROPOSAL_META_FILE.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        tmp.replace(CATALOG_PROPOSAL_META_FILE)


def _get_catalog_draft_and_base_texts(repo_dir: Path) -> tuple[str, str, str, str, bool]:
    """Return (base_ref, base_sha, base_html, draft_html, draft_file_exists)."""
    base_ref, base_sha = _resolve_catalog_base_ref(repo_dir)
    base_bytes = _read_catalog_ref_blob(repo_dir, base_ref, "component_catalog.html")
    if base_bytes is None:
        local_cat = component_swapper.get_catalog_path(repo_dir)
        base_text = local_cat.read_text(encoding="utf-8", errors="replace") if local_cat else ""
    else:
        base_text = base_bytes.decode("utf-8", errors="replace")

    if CATALOG_PROPOSAL_DRAFT_FILE.is_file():
        draft_text = CATALOG_PROPOSAL_DRAFT_FILE.read_text(encoding="utf-8", errors="replace")
        return base_ref, base_sha, base_text, draft_text, True
    return base_ref, base_sha, base_text, base_text, False


def _get_catalog_draft_status(repo_dir: Path) -> dict[str, Any]:
    local_branch, _ = _discover_component_watch_branches(repo_dir)
    base_ref, base_sha, base_text, draft_text, draft_exists = _get_catalog_draft_and_base_texts(repo_dir)
    base_hash = content_sha256(base_text)
    draft_hash = content_sha256(draft_text)
    has_local_edits = bool(draft_exists and draft_hash != base_hash)

    added_lines = 0
    removed_lines = 0
    if has_local_edits:
        for line in difflib.unified_diff(
            base_text.splitlines(),
            draft_text.splitlines(),
            n=0,
            lineterm="",
        ):
            if line.startswith("+++") or line.startswith("---") or line.startswith("@@"):
                continue
            if line.startswith("+"):
                added_lines += 1
            elif line.startswith("-"):
                removed_lines += 1

    meta = _load_catalog_draft_meta()
    meta_base_sha = str(meta.get("base_sha") or "").strip()
    base_drifted = bool(has_local_edits and meta_base_sha and base_sha and meta_base_sha != base_sha)
    is_course_branch = bool(
        local_branch
        and local_branch not in ("main", "master")
        and not local_branch.startswith("catalog-proposal-")
    )

    return {
        "ok": True,
        "base_ref": base_ref,
        "base_sha": base_sha,
        "base_short_sha": base_sha[:10] if base_sha else "",
        "local_branch": local_branch,
        "is_course_branch": is_course_branch,
        "has_local_edits": has_local_edits,
        "draft_bytes": len(draft_text.encode("utf-8")),
        "base_bytes": len(base_text.encode("utf-8")),
        "added_lines": added_lines,
        "removed_lines": removed_lines,
        "base_drifted": base_drifted,
        "github_https_url": _get_origin_https_url(repo_dir),
        "can_push_remote": not IS_SIDECAR_MODE,
        "updated_at": str(meta.get("updated_at") or ""),
        "last_pushed_branch": str(meta.get("last_pushed_branch") or ""),
        "last_pr_url": str(meta.get("last_pr_url") or ""),
    }


def _compute_catalog_draft_diff(repo_dir: Path) -> dict[str, Any]:
    base_ref, base_sha, base_text, draft_text, draft_exists = _get_catalog_draft_and_base_texts(repo_dir)
    if not draft_exists or content_sha256(base_text) == content_sha256(draft_text):
        return {
            "ok": True,
            "base_ref": base_ref,
            "base_short_sha": base_sha[:10] if base_sha else "",
            "has_changes": False,
            "added_lines": 0,
            "removed_lines": 0,
            "diff": "",
            "truncated": False,
        }
    diff_lines = list(
        difflib.unified_diff(
            base_text.splitlines(),
            draft_text.splitlines(),
            fromfile=f"{base_ref}:component_catalog.html",
            tofile="my-working-draft:component_catalog.html",
            n=3,
            lineterm="",
        )
    )
    added = sum(1 for ln in diff_lines if ln.startswith("+") and not ln.startswith("+++"))
    removed = sum(1 for ln in diff_lines if ln.startswith("-") and not ln.startswith("---"))
    raw = "\n".join(diff_lines)
    max_chars = 160000
    truncated = len(raw) > max_chars
    return {
        "ok": True,
        "base_ref": base_ref,
        "base_short_sha": base_sha[:10] if base_sha else "",
        "has_changes": True,
        "added_lines": added,
        "removed_lines": removed,
        "diff": raw[:max_chars] if truncated else raw,
        "truncated": truncated,
    }


def _propose_catalog_draft_to_github(
    repo_dir: Path,
    *,
    branch_name: str,
    commit_message: str,
    pr_title: str,
) -> tuple[dict[str, Any], HTTPStatus]:
    if IS_SIDECAR_MODE:
        return (
            {
                "ok": False,
                "error": (
                    "Pushing a proposal branch to GitHub cannot run inside the Jetski sidecar sandbox. "
                    "Open http://127.0.0.1:8780/component-catalog in your browser to push."
                ),
            },
            HTTPStatus.FORBIDDEN,
        )

    base_ref, base_sha, base_text, draft_text, draft_exists = _get_catalog_draft_and_base_texts(repo_dir)
    if not draft_exists or content_sha256(base_text) == content_sha256(draft_text):
        return (
            {"ok": False, "error": "Your working draft has no changes compared to origin/main yet."},
            HTTPStatus.BAD_REQUEST,
        )

    raw_br = re.sub(r"[^A-Za-z0-9._/-]+", "-", (branch_name or "").strip()).strip("-/")
    if not raw_br:
        stamp = dt.datetime.now(tz=dt.timezone.utc).strftime("%Y%m%d-%H%M")
        raw_br = f"catalog-proposal-{stamp}"
    if raw_br in ("main", "master", "HEAD"):
        return (
            {"ok": False, "error": "Choose a new branch name rather than main or master."},
            HTTPStatus.BAD_REQUEST,
        )
    local_branch, _ = _discover_component_watch_branches(repo_dir)
    if raw_br == local_branch:
        raw_br = f"catalog-proposal-{raw_br}"

    msg = (commit_message or "").strip() or "Propose component catalog updates"
    title = (pr_title or "").strip() or msg.splitlines()[0][:100]

    env = os.environ.copy()
    env["GIT_TERMINAL_PROMPT"] = "0"

    # Best-effort fetch of origin/main before creating isolated worktree
    subprocess.run(
        ["git", "-C", str(repo_dir), "fetch", "--no-tags", "--quiet", "origin", "main"],
        capture_output=True,
        text=True,
        env=env,
        timeout=25,
        check=False,
    )
    base_ref, base_sha = _resolve_catalog_base_ref(repo_dir)

    tmp_dir = Path(tempfile.mkdtemp(prefix="crh-cat-worktree-"))
    try:
        wt_add = subprocess.run(
            ["git", "-C", str(repo_dir), "worktree", "add", "--detach", str(tmp_dir), base_ref],
            capture_output=True,
            text=True,
            env=env,
            timeout=30,
            check=False,
        )
        if wt_add.returncode != 0:
            err_txt = (wt_add.stderr or wt_add.stdout or "").strip()
            return ({"ok": False, "error": f"Could not create isolated worktree: {err_txt}"}, HTTPStatus.INTERNAL_SERVER_ERROR)

        co = subprocess.run(
            ["git", "-C", str(tmp_dir), "checkout", "-B", raw_br],
            capture_output=True,
            text=True,
            env=env,
            timeout=15,
            check=False,
        )
        if co.returncode != 0:
            err_txt = (co.stderr or co.stdout or "").strip()
            return ({"ok": False, "error": f"Could not create branch {raw_br}: {err_txt}"}, HTTPStatus.INTERNAL_SERVER_ERROR)

        target_file = tmp_dir / COMPONENT_LIB_CATALOG_REL
        target_file.parent.mkdir(parents=True, exist_ok=True)
        target_file.write_text(draft_text, encoding="utf-8")

        add_p = subprocess.run(
            ["git", "-C", str(tmp_dir), "add", COMPONENT_LIB_CATALOG_REL],
            capture_output=True,
            text=True,
            env=env,
            timeout=15,
            check=False,
        )
        if add_p.returncode != 0:
            return ({"ok": False, "error": (add_p.stderr or "git add failed").strip()}, HTTPStatus.INTERNAL_SERVER_ERROR)

        commit_p = subprocess.run(
            ["git", "-C", str(tmp_dir), "commit", "-m", msg],
            capture_output=True,
            text=True,
            env=env,
            timeout=20,
            check=False,
        )
        if commit_p.returncode != 0:
            err_txt = (commit_p.stderr or commit_p.stdout or "").strip()
            return ({"ok": False, "error": f"Commit failed: {err_txt}"}, HTTPStatus.INTERNAL_SERVER_ERROR)

        sha_p = subprocess.run(
            ["git", "-C", str(tmp_dir), "rev-parse", "--short", "HEAD"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        commit_sha = (sha_p.stdout or "").strip()

        push_p = subprocess.run(
            ["git", "-C", str(tmp_dir), "push", "-u", "origin", raw_br],
            capture_output=True,
            text=True,
            env=env,
            timeout=45,
            check=False,
        )
        if push_p.returncode != 0:
            err_txt = (push_p.stderr or push_p.stdout or "").strip()
            return ({"ok": False, "error": f"Git push failed: {err_txt}"}, HTTPStatus.BAD_GATEWAY)

        https_url = _get_origin_https_url(repo_dir)
        pr_url = github_publish.build_github_pr_url(
            https_url,
            "main",
            raw_br,
            title=title,
            body="Proposed updates to `skills/pls_course_skills/lesson-html-writer/references/component_catalog.html` created from CLS ID Hub.",
        )

        meta = _load_catalog_draft_meta()
        meta["last_pushed_branch"] = raw_br
        meta["last_pr_url"] = pr_url
        meta["last_pushed_at"] = dt.datetime.now(tz=dt.timezone.utc).isoformat()
        _save_catalog_draft_meta(meta)

        return (
            {
                "ok": True,
                "branch": raw_br,
                "commit_sha": commit_sha,
                "pr_url": pr_url,
                "status": _get_catalog_draft_status(repo_dir),
            },
            HTTPStatus.OK,
        )
    finally:
        subprocess.run(
            ["git", "-C", str(repo_dir), "worktree", "remove", "--force", str(tmp_dir)],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        shutil.rmtree(tmp_dir, ignore_errors=True)
        # Clean up the temporary local branch ref so user's local branch list stays tidy
        subprocess.run(
            ["git", "-C", str(repo_dir), "branch", "-D", raw_br],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )


def _get_jetski_context(repo_dir: Path) -> dict[str, Any]:
    """Read local Jetski project configs and linked job conversations for the Ask Jetski drawer."""
    raw_host = socket.gethostname().strip()
    short_host = raw_host.split(".")[0] if raw_host else "jadev"
    box_url = f"https://jetski.corp.google.com/box/{short_host}"

    projects: list[dict[str, Any]] = []
    projects_dir = Path.home() / ".gemini" / "config" / "projects"
    if projects_dir.is_dir():
        for pf in sorted(projects_dir.glob("*.json")):
            try:
                data = json.loads(pf.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            if not isinstance(data, dict):
                continue
            # Skip internal sidecar-managed automation projects
            if data.get("sidecar"):
                continue
            pid = str(data.get("id") or pf.stem).strip()
            name = str(data.get("name") or "").strip()
            if not pid or not name:
                continue
            folders: list[str] = []
            res_list = (data.get("projectResources") or {}).get("resources") or []
            for r in res_list:
                if not isinstance(r, dict):
                    continue
                uri = (
                    (r.get("gitFolder") or {}).get("folderUri")
                    or (r.get("localFolder") or {}).get("folderUri")
                    or r.get("folderUri")
                    or ""
                )
                if uri:
                    path_str = urllib.parse.unquote(uri.replace("file://", ""))
                    if path_str not in folders:
                        folders.append(path_str)
            projects.append(
                {
                    "id": pid,
                    "name": name,
                    "folders": folders,
                    "open_url": f"{box_url}/?project={urllib.parse.quote(pid, safe='')}",
                }
            )
    projects.sort(key=lambda item: item["name"].lower())

    linked_conversations: list[dict[str, str]] = []
    seen_convs: set[str] = set()
    try:
        tracker = work_tracker.get_tracker()
        for job in tracker.get("jobs") or []:
            if not isinstance(job, dict) or job.get("status") == "closed":
                continue
            cid = str(job.get("conversation_id") or "").strip()
            if cid and cid not in seen_convs:
                seen_convs.add(cid)
                linked_conversations.append(
                    {
                        "conversation_id": cid,
                        "label": str(job.get("title") or job.get("conversation_title") or "Active job"),
                        "course_code": str(job.get("course_code") or ""),
                        "open_url": f"{box_url}/c/{urllib.parse.quote(cid, safe='')}",
                    }
                )
    except Exception:
        pass

    local_branch, _ = _discover_component_watch_branches(repo_dir)
    return {
        "ok": True,
        "host": short_host,
        "box_url": box_url,
        "is_sidecar": IS_SIDECAR_MODE,
        "active_repo_branch": local_branch,
        "projects": projects,
        "linked_conversations": linked_conversations,
    }


def _build_side_by_side_rows(local_text: str, remote_text: str) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """Build aligned side-by-side line comparison rows between local Markdown and Google Doc Markdown."""
    a = local_text.splitlines()
    b = remote_text.splitlines()
    sm = difflib.SequenceMatcher(None, a, b, autojunk=False)
    rows: list[dict[str, Any]] = []
    equal_lines = 0
    changed_lines = 0
    local_only = 0
    remote_only = 0

    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            for off in range(i2 - i1):
                rows.append(
                    {
                        "type": "eq",
                        "local_ln": i1 + off + 1,
                        "local_text": a[i1 + off],
                        "remote_ln": j1 + off + 1,
                        "remote_text": b[j1 + off],
                    }
                )
                equal_lines += 1
        elif tag == "replace":
            span = max(i2 - i1, j2 - j1)
            for off in range(span):
                has_l = i1 + off < i2
                has_r = j1 + off < j2
                rows.append(
                    {
                        "type": "replace" if (has_l and has_r) else ("local_only" if has_l else "remote_only"),
                        "local_ln": (i1 + off + 1) if has_l else None,
                        "local_text": a[i1 + off] if has_l else "",
                        "remote_ln": (j1 + off + 1) if has_r else None,
                        "remote_text": b[j1 + off] if has_r else "",
                    }
                )
                if has_l and has_r:
                    changed_lines += 1
                elif has_l:
                    local_only += 1
                else:
                    remote_only += 1
        elif tag == "delete":
            for off in range(i2 - i1):
                rows.append(
                    {
                        "type": "local_only",
                        "local_ln": i1 + off + 1,
                        "local_text": a[i1 + off],
                        "remote_ln": None,
                        "remote_text": "",
                    }
                )
                local_only += 1
        elif tag == "insert":
            for off in range(j2 - j1):
                rows.append(
                    {
                        "type": "remote_only",
                        "local_ln": None,
                        "local_text": "",
                        "remote_ln": j1 + off + 1,
                        "remote_text": b[j1 + off],
                    }
                )
                remote_only += 1

    return rows, {
        "equal_lines": equal_lines,
        "changed_lines": changed_lines,
        "local_only": local_only,
        "remote_only": remote_only,
        "total_diff_rows": changed_lines + local_only + remote_only,
    }


def _pull_gdocs_to_temp_text(
    gdocs_info: dict[str, Any],
    *,
    deadline: float | None = None,
    timeout_seconds: float | None = None,
    raise_on_timeout: bool = False,
) -> str | None:
    if not gdocs_info.get("linked") or not Path(GDOCS_BIN).is_file():
        return None
    budget_s = float(timeout_seconds if timeout_seconds is not None else GDOCS_PROPOSE_TIMEOUT_SECONDS)
    sub_timeout = _remaining_timeout(deadline, budget_s)
    if sub_timeout <= 0.0:
        if raise_on_timeout:
            raise TimeoutError(f"Timed out pulling Google Docs tab after {int(round(budget_s))}s.")
        return None
    with tempfile.TemporaryDirectory() as tmp:
        tmp_md = Path(tmp) / "remote.md"
        cmd = [
            GDOCS_BIN,
            "readonly",
            "pull",
            gdocs_info["doc_id"],
            str(tmp_md),
            "--tab",
            gdocs_info["tab_id"],
        ]
        try:
            proc = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=sub_timeout,
                check=False,
            )
        except subprocess.TimeoutExpired:
            if raise_on_timeout:
                raise TimeoutError(f"Timed out pulling Google Docs tab after {int(round(budget_s))}s.")
            return None
        except OSError:
            return None
        if proc.returncode != 0 or not tmp_md.is_file():
            return None
        try:
            return tmp_md.read_text(encoding="utf-8", errors="replace")
        except OSError:
            return None


def propose_gdocs_pull_diff(
    md_path: Path,
    md_text: str,
    html_text: str | None,
    gdocs_info: dict[str, Any],
    *,
    timeout_seconds: float = GDOCS_PROPOSE_TIMEOUT_SECONDS,
) -> dict[str, Any]:
    """Compute a read-only preview diff of remote Google Doc edits for Markdown and HTML."""
    budget_s = max(1.0, float(timeout_seconds))
    deadline = time.monotonic() + budget_s
    check = run_gdocs_check(
        md_path,
        gdocs_info,
        include_editor=True,
        deadline=deadline,
        timeout_seconds=budget_s,
    )
    if not check.get("ok"):
        out: dict[str, Any] = {
            "ok": False,
            "error": check.get("error") or "Could not check Google Docs.",
            "check": check,
        }
        if check.get("timed_out"):
            out["timed_out"] = True
            out["status"] = "timeout"
        return out
    if not check.get("has_remote_changes"):
        return {"ok": True, "has_changes": False, "check": check}

    block_pairs: list[tuple[str, str]] = []
    for item in check.get("remote_changes") or []:
        if isinstance(item, dict):
            old_b = str(item.get("base_content") or "")
            new_b = str(item.get("remote_content") or "")
            if old_b != new_b:
                block_pairs.append((old_b, new_b))
    for item in check.get("conflicts") or []:
        if isinstance(item, dict):
            old_b = str(item.get("local") or item.get("base") or "")
            new_b = str(item.get("remote") or "")
            if old_b != new_b:
                block_pairs.append((old_b, new_b))

    proposed_md = md_text
    direct_edits: list[dict[str, Any]] = []
    direct_skipped: list[dict[str, Any]] = []
    unapplied_blocks = 0

    for old_b, new_b in block_pairs:
        b_edits, b_skipped = sync_engine.extract_markdown_text_edits(old_b, new_b)
        direct_edits.extend(b_edits)
        direct_skipped.extend(b_skipped)

        if old_b and proposed_md.count(old_b) == 1:
            proposed_md = proposed_md.replace(old_b, new_b, 1)
        elif b_edits:
            res_md = sync_engine.apply_visible_text_edits(proposed_md, b_edits, kind="markdown")
            if res_md["changed"]:
                proposed_md = res_md["proposed"]
            else:
                unapplied_blocks += 1
        else:
            unapplied_blocks += 1

    # Fallback: if any block edit (e.g., glued multi-paragraph dry-run summary or new paragraph)
    # did not match local Markdown verbatim, pull cleanly to a temp file and diff real Markdown lines.
    if (proposed_md == md_text and check.get("has_direct_edits")) or unapplied_blocks > 0:
        try:
            pulled = _pull_gdocs_to_temp_text(
                gdocs_info,
                deadline=deadline,
                timeout_seconds=budget_s,
                raise_on_timeout=True,
            )
        except TimeoutError:
            return {
                "ok": False,
                "timed_out": True,
                "status": "timeout",
                "error": f"Timed out previewing Google Doc edits after {int(round(budget_s))}s.",
                "check": check,
            }
        if pulled is not None and pulled != md_text:
            pulled_edits, pulled_skipped = sync_engine.extract_markdown_text_edits(md_text, pulled)
            # Filter harmless component/media marker re-escaping noise from readonly pull
            pulled_skipped = [
                s
                for s in pulled_skipped
                if "Component or media annotation marker" not in (s.get("reason") or "")
                and "Blank or formatting-only change" not in (s.get("reason") or "")
            ]
            direct_edits = pulled_edits
            direct_skipped = pulled_skipped
            has_structural_skip = bool(pulled_skipped)
            if pulled_edits and not has_structural_skip:
                clean_md_res = sync_engine.apply_visible_text_edits(md_text, pulled_edits, kind="markdown")
                proposed_md = clean_md_res["proposed"] if clean_md_res["changed"] else pulled
            else:
                proposed_md = pulled

    html_res: dict[str, Any] | None = None
    if html_text is not None:
        edits_for_html = direct_edits
        skipped_for_html = list(direct_skipped)
        if not edits_for_html and proposed_md != md_text:
            edits_for_html, skipped_for_html = sync_engine.extract_markdown_text_edits(md_text, proposed_md)
        html_res = sync_engine.apply_visible_text_edits(html_text, edits_for_html, kind="html")
        html_res["unmatched"] = html_res["unmatched"] + skipped_for_html

        pending = check.get("pending_suggestions") or []
        if pending:
            html_res["unmatched"].append(
                {
                    "label": "Google Docs suggestions",
                    "reason": (
                        f"{len(pending)} pending suggestion"
                        f"{'s' if len(pending) != 1 else ''} in Google Docs — accept or reject them in Google Docs first"
                    ),
                }
            )

    return {
        "ok": True,
        "has_changes": proposed_md != md_text or bool(html_res and html_res.get("changed")) or bool(check.get("has_pending_suggestions")),
        "check": check,
        "proposed_md": proposed_md,
        "html_res": html_res,
    }


def run_gdocs_reject(md_path: Path, gdocs_info: dict[str, Any]) -> dict[str, Any]:
    """Revert remote Google Doc edits back to match the current local Markdown file cleanly."""
    if not gdocs_info.get("linked"):
        return {"ok": False, "status": "unlinked", "summary": "This Markdown file is not linked to a Google Docs tab."}
    if not Path(GDOCS_BIN).is_file():
        return {"ok": False, "status": "unavailable", "summary": "Google Docs sync tool is not available on this machine."}

    # Step 1: Stateless 2-way sync (--save-base=false) overwrites only changed remote blocks back to local
    # while still checking orphan comments and pending suggestions before writing anything.
    base_cmd = [
        GDOCS_BIN,
        "mutate",
        "sync",
        gdocs_info["doc_id"],
        str(md_path),
        "--tab",
        gdocs_info["tab_id"],
        "--render-math=false",
        "--json",
    ]
    target_width = gdocs_info.get("target_width")
    if target_width:
        base_cmd.extend(["--target-width", str(target_width)])

    try:
        proc1 = subprocess.run(
            [*base_cmd, "--save-base=false"],
            capture_output=True,
            text=True,
            timeout=GDOCS_SYNC_TIMEOUT_SECONDS,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return {
            "ok": False,
            "status": "error",
            "summary": "Timed out reverting Google Doc changes.",
            "raw_error": "Timed out waiting for Google Docs.",
        }
    except OSError as exc:
        return {
            "ok": False,
            "status": "error",
            "summary": f"Could not run Google Docs revert ({exc}).",
            "raw_error": str(exc),
        }

    data1 = _extract_json_object(proc1.stdout) or {}
    stderr1 = (proc1.stderr or "").strip()

    orphan_risk = data1.get("orphan_risk") or []
    if not orphan_risk:
        orphan_obj = _extract_prefixed_json(stderr1, "ORPHAN_JSON:")
        if isinstance(orphan_obj, dict):
            orphan_risk = orphan_obj.get("orphan_risk") or []
    pending_suggestions = data1.get("pending_suggestions") or []
    blocked_suggestions = [s for s in pending_suggestions if isinstance(s, dict) and s.get("blocked")]

    if orphan_risk and proc1.returncode != 0:
        return {
            "ok": False,
            "status": "orphan_risk",
            "summary": (
                f"Revert paused: rejecting these edits would detach {len(orphan_risk)} open "
                f"Google Docs comment{'s' if len(orphan_risk) != 1 else ''}."
            ),
            "orphan_risk": orphan_risk,
            "raw_error": stderr1,
        }
    if blocked_suggestions and proc1.returncode != 0:
        return {
            "ok": False,
            "status": "pending_suggestions",
            "summary": (
                f"Revert paused: {len(blocked_suggestions)} block"
                f"{'s have' if len(blocked_suggestions) != 1 else ' has'} pending suggestions in Google Docs."
            ),
            "pending_suggestions": blocked_suggestions,
            "raw_error": stderr1,
        }
    if proc1.returncode != 0:
        return {
            "ok": False,
            "status": "error",
            "summary": "Could not revert Google Doc edits.",
            "raw_error": _clean_gdocs_error(stderr1, proc1.stdout),
        }

    # Step 2: Refresh local sync baseline so subsequent dry-run checks see zero remote drift
    try:
        subprocess.run(
            [*base_cmd, "--local-base"],
            capture_output=True,
            text=True,
            timeout=GDOCS_SYNC_TIMEOUT_SECONDS,
            check=False,
        )
    except (subprocess.TimeoutExpired, OSError):
        pass

    _GDOCS_EDITOR_CACHE.pop(gdocs_info["doc_id"], None)
    return {
        "ok": True,
        "status": "rejected",
        "summary": "Reverted Google Doc edits to match your CLS ID Hub version.",
        "written": bool(data1.get("written")),
        "revision_id_after": str(data1.get("revision_id_after") or ""),
    }


def extract_md_heading(md_path: Path) -> str:
    try:
        with md_path.open("r", encoding="utf-8", errors="replace") as fh:
            for _ in range(40):
                line = fh.readline()
                if not line:
                    break
                m = re.match(r"^\s*#\s+(.+?)\s*$", line)
                if m:
                    heading = re.sub(r"\*+|`+", "", m.group(1)).strip()
                    if heading:
                        return heading
    except Exception:
        pass
    return ""


def find_markdown_dir(
    repo_dir: Path,
    course_code: str,
    course_title: str,
    course_level: str,
    state: dict[str, Any],
) -> Path | None:
    # 1. Explicit override in state.json
    override = state.get("markdown_dirs", {}).get(course_code)
    if override:
        cand = Path(override).expanduser().resolve()
        if cand.is_dir():
            return cand

    # 2. Markdown files living directly inside the course_content directory
    in_course, _ = resolve_course_content_dir(repo_dir, course_code)
    if in_course is not None and in_course.is_dir():
        in_mds = [
            p for p in in_course.iterdir()
            if p.is_file() and p.suffix.lower() == ".md" and p.name.lower() not in IGNORED_MD_FILES
        ]
        if in_mds:
            return in_course

    # 3. Auto-discover matching sibling course workspace under DEFAULT_WORKSPACE_ROOT
    if not DEFAULT_WORKSPACE_ROOT.is_dir():
        return None

    title_tokens = set(normalize_tokens(course_title))
    code_norm = re.sub(r"[^a-z0-9]+", "", course_code.lower())
    expected_level_title = f"{course_level}-{course_title}".lower().strip("-")
    expected_title = course_title.lower().strip()

    best_path: Path | None = None
    best_score = 0.0

    # Collect candidate workspace folders:
    # - Up to depth 4 inside ~/Courses/ (e.g. ~/Courses/partner-enablement/agent-security/P-MRAGSD-A_mitigate-risks)
    # - Depth 1 and depth 2 elsewhere under DEFAULT_WORKSPACE_ROOT
    candidates: list[Path] = []
    skip_resolved = {repo_dir.resolve(), APP_DIR.resolve()}
    skip_names = {"html", "scratch", "reference-assets", "__pycache__", "_templates"}

    def _collect_candidates(root: Path, max_depth: int) -> None:
        stack: list[tuple[Path, int]] = [(root, 0)]
        while stack:
            cur, depth = stack.pop()
            if depth >= max_depth:
                continue
            try:
                children = list(cur.iterdir())
            except OSError:
                continue
            for child in children:
                if not child.is_dir() or child.name.startswith("."):
                    continue
                if child.name.lower() in skip_names:
                    continue
                resolved = child.resolve()
                if resolved in skip_resolved:
                    continue
                candidates.append(child)
                child_max = 4 if (depth == 0 and child.name.lower() == "courses") else max_depth
                if depth + 1 < child_max:
                    stack.append((child, depth + 1))

    _collect_candidates(DEFAULT_WORKSPACE_ROOT, 2)

    for entry in candidates:
        try:
            mds = [
                p for p in entry.iterdir()
                if p.is_file() and p.suffix.lower() == ".md" and p.name.lower() not in IGNORED_MD_FILES
            ]
        except OSError:
            continue
        if not mds:
            continue

        lower_name = entry.name.lower().strip()
        dir_norm = re.sub(r"[^a-z0-9]+", "", lower_name)
        score = 0.0

        if expected_level_title and lower_name == expected_level_title:
            score = 100.0
        elif code_norm and dir_norm.startswith(code_norm):
            score = 98.0
        elif expected_title and lower_name == expected_title:
            score = 95.0
        elif code_norm and code_norm in dir_norm:
            score = 90.0
        elif len(title_tokens) >= 2:
            dir_tokens = set(normalize_tokens(entry.name))
            overlap = len(title_tokens & dir_tokens)
            ratio = overlap / len(title_tokens)
            if ratio >= 0.8 and overlap >= 2:
                score = 70.0 + ratio * 20.0

        if score > best_score:
            best_score = score
            best_path = entry.resolve()

    return best_path if best_score >= 70.0 else None


def list_markdown_files(md_dir: Path | None) -> list[dict[str, Any]]:
    if not md_dir or not md_dir.is_dir():
        return []
    gdocs_cfg = parse_gemini_gdocs_config(md_dir)
    tab_labels = {
        fname: info["label"]
        for fname, info in gdocs_cfg["tabs"].items()
        if info.get("label")
    }
    items: list[dict[str, Any]] = []

    for p in sorted(md_dir.iterdir(), key=lambda x: x.name.lower()):
        if not p.is_file() or p.suffix.lower() != ".md":
            continue
        if p.name.lower() in IGNORED_MD_FILES:
            continue
        st = p.stat()
        m_num = MD_NUM_PREFIX_RE.match(p.name)
        if m_num:
            num = int(m_num.group(1))
            slug = m_num.group(2)
            group = "course"
            order = (0, num, p.name.lower())
        else:
            num = None
            slug = p.stem
            group = "reference"
            order = (1, 0, p.name.lower())

        label = tab_labels.get(p.name) or extract_md_heading(p) or humanize_slug(slug)
        gdocs_info = build_gdocs_file_info(gdocs_cfg, p.name)
        items.append(
            {
                "filename": p.name,
                "label": label,
                "group": group,
                "num": num,
                "gdocs_linked": gdocs_info["linked"],
                "size_bytes": st.st_size,
                "last_modified": dt.datetime.fromtimestamp(
                    st.st_mtime, tz=dt.timezone.utc
                ).isoformat(),
                "_order": order,
            }
        )

    items.sort(key=lambda item: item["_order"])
    for item in items:
        item.pop("_order", None)
    return items


def match_markdown_file(page: dict[str, Any], md_files: list[dict[str, Any]]) -> str:
    if not md_files or page.get("is_draft"):
        return ""

    badge = (page.get("badge") or "").lower()
    fname_lower = page.get("filename", "").lower()

    # Exact structural matches for index / intro / summary pages
    if badge == "index" or fname_lower.endswith("_index.html"):
        for mf in md_files:
            ml = mf["filename"].lower()
            if "outline" in ml or "index" in ml or ml.startswith("00_"):
                return mf["filename"]

    if badge == "intro" or "introduction" in fname_lower:
        for mf in md_files:
            if "introduction" in mf["filename"].lower() or "intro" in mf["label"].lower():
                return mf["filename"]

    if badge == "summary" or "summary" in fname_lower:
        for mf in md_files:
            if "summary" in mf["filename"].lower() or "summary" in mf["label"].lower():
                return mf["filename"]

    if badge == "terraform" or "terraform" in fname_lower:
        for mf in md_files:
            if "terraform" in mf["filename"].lower() or "terraform" in mf["label"].lower():
                return mf["filename"]

    # Token overlap between HTML page label/slug and Markdown filename/label
    page_slug = re.sub(r"^[a-z0-9-]+_\d+_", "", fname_lower[:-5])
    page_tokens = set(normalize_tokens(f"{page.get('label', '')} {page_slug}"))
    if not page_tokens:
        return ""

    best_file = ""
    best_score = 0.0
    for mf in md_files:
        if mf.get("group") != "course":
            continue
        md_slug = re.sub(r"^\d+[_-]", "", mf["filename"][:-3].lower())
        md_tokens = set(normalize_tokens(f"{mf.get('label', '')} {md_slug}"))
        if not md_tokens:
            continue
        overlap = len(page_tokens & md_tokens)
        if overlap == 0:
            continue
        jaccard = overlap / len(page_tokens | md_tokens)
        coverage = overlap / min(len(page_tokens), len(md_tokens))
        score = jaccard * 0.6 + coverage * 0.4
        if score > best_score:
            best_score = score
            best_file = mf["filename"]

    return best_file if best_score >= 0.45 else ""


def classify_page(
    course_code: str,
    filename: str,
    meta: dict[str, str],
    manifest: dict[str, Any],
    rel_parts: list[str] | None = None,
) -> dict[str, Any]:
    lower = filename.lower()
    is_draft = bool(DRAFT_SUFFIX_RE.search(filename))
    manifest_lessons: dict[str, str] = manifest.get("lessons", {})
    landing_page = (manifest.get("landing_page") or "").lower()

    raw_title = meta.get("title", "")
    short_title = clean_title_suffix(raw_title)
    h1_title = meta.get("h1", "")

    lesson_match = LESSON_NUM_RE.match(filename)
    lesson_num: int | None = int(lesson_match.group(1)) if lesson_match else None

    if lower.endswith("_learning_path.html") or lower == "learning_path.html" or (landing_page and lower == landing_page):
        kind = "overview"
        badge = "Path"
        order = (0, 0, filename)
        label = h1_title or short_title or "Learning path"
    elif lower.endswith("_index.html"):
        kind = "overview"
        badge = "Index"
        order = (0, 0, filename)
        label = "Course overview"
    elif lower.endswith("_course_introduction.html") or lower.endswith("_introduction.html"):
        kind = "overview"
        badge = "Intro"
        order = (10, 0, filename)
        label = "Course introduction"
    elif is_draft:
        kind = "draft"
        if "_id_diff" in lower:
            badge = "Diff"
        elif "_cls_draft" in lower:
            badge = "Draft"
        elif "_blind_test" in lower:
            badge = "Test"
        else:
            badge = "Demo"
        order = (950, lesson_num or 0, filename)
        label = h1_title or short_title or humanize_slug(filename[:-5])
    elif lesson_match:
        kind = "lesson"
        badge = f"L{lesson_num}"
        order = (100 + (lesson_num or 0) * 10, 0, filename)
        slug_title = humanize_slug(lesson_match.group(2))
        # Use manifest title first, then h1, then short title (avoid stale copy-paste title when h1 exists)
        label = manifest_lessons.get(filename) or h1_title or short_title or slug_title
    elif lower.endswith("_course_summary.html") or lower.endswith("_summary.html"):
        kind = "wrapup"
        badge = "Summary"
        order = (500, 0, filename)
        label = "Course summary"
    elif lower.endswith("_final_quiz.html") or lower.endswith("_quiz.html"):
        kind = "wrapup"
        badge = "Quiz"
        order = (600, 0, filename)
        label = h1_title or "Final quiz"
    elif lower.endswith("_knowledge_check.html"):
        kind = "wrapup"
        badge = "Check"
        order = (600, 0, filename)
        label = "Knowledge check"
    elif lower.endswith("_discovery_questions.html"):
        kind = "wrapup"
        badge = "Discovery"
        order = (700, 0, filename)
        label = "Discovery questions"
    elif lower.endswith("_terraform.html"):
        kind = "extra"
        badge = "Terraform"
        order = (800, 0, filename)
        label = short_title or "Terraform"
    else:
        kind = "extra"
        badge = "Page"
        order = (850, 0, filename)
        label = h1_title or short_title or humanize_slug(filename[:-5])

    url_parts = rel_parts if rel_parts else [course_code]
    url_prefix = "/".join(urllib.parse.quote(part) for part in url_parts)

    return {
        "filename": filename,
        "label": label,
        "full_title": raw_title or label,
        "kind": kind,
        "badge": badge,
        "lesson_num": lesson_num,
        "is_draft": is_draft,
        "sort_key": order,
        "url": f"/course_content/{url_prefix}/{urllib.parse.quote(filename)}",
    }


def resolve_course_content_dir(repo_dir: Path, course_code: str) -> tuple[Path | None, list[str]]:
    if not course_code:
        return None, []
    if course_code.startswith(PATH_CODE_PREFIX):
        slug = course_code[len(PATH_CODE_PREFIX) :]
        if not slug or "/" in slug or "\\" in slug:
            return None, []
        rel_parts = ["paths", slug]
    else:
        rel_parts = [course_code]
    resolved = safe_resolve(repo_dir / "course_content", rel_parts)
    if resolved is None or not resolved.is_dir():
        return None, []
    return resolved, rel_parts


def discover_courses(repo_dir: Path) -> dict[str, Any]:
    course_root = repo_dir / "course_content"
    state = load_state()
    starred_set = set(state.get("starred", []))
    git_info = get_git_info(repo_dir)
    file_statuses: dict[str, str] = git_info["file_statuses"]

    courses: list[dict[str, Any]] = []
    if not course_root.is_dir():
        return {
            "repo_dir": str(repo_dir),
            "branch": git_info["branch"],
            "courses": [],
        }

    candidate_entries: list[tuple[Path, str, list[str], str, str]] = []
    for entry in sorted(course_root.iterdir(), key=lambda p: p.name):
        if not entry.is_dir() or entry.name.startswith(".") or entry.name in IGNORED_DIRS:
            continue
        candidate_entries.append((entry, entry.name, [entry.name], "course", entry.name))

    paths_root = course_root / "paths"
    if paths_root.is_dir():
        for entry in sorted(paths_root.iterdir(), key=lambda p: p.name):
            if not entry.is_dir() or entry.name.startswith("."):
                continue
            code = f"{PATH_CODE_PREFIX}{entry.name}"
            candidate_entries.append((entry, code, ["paths", entry.name], "learning_path", "Learning path"))

    for entry, code, rel_parts, entry_type, display_code in candidate_entries:
        html_files = sorted(p for p in entry.iterdir() if p.is_file() and p.suffix.lower() == ".html")
        if not html_files:
            continue

        manifest = parse_manifest(entry / "course_manifest.yaml")
        rel_dir_prefix = "/".join(rel_parts)

        pages: list[dict[str, Any]] = []
        latest_mtime = 0.0
        modified_html_count = 0
        untracked_html_count = 0

        for html_file in html_files:
            st = html_file.stat()
            latest_mtime = max(latest_mtime, st.st_mtime)
            rel_repo_path = f"course_content/{rel_dir_prefix}/{html_file.name}"
            gstat = file_statuses.get(rel_repo_path, "")
            if gstat in ("modified", "added", "deleted"):
                modified_html_count += 1
            elif gstat == "untracked":
                untracked_html_count += 1

            meta = extract_html_meta(html_file)
            page_info = classify_page(code, html_file.name, meta, manifest, rel_parts=rel_parts)
            page_info["git_status"] = gstat
            page_info["size_bytes"] = st.st_size
            page_info["last_modified"] = dt.datetime.fromtimestamp(
                st.st_mtime, tz=dt.timezone.utc
            ).isoformat()
            pages.append(page_info)

        # Also count modified non-HTML course files (e.g. course_manifest.yaml)
        modified_other_count = 0
        untracked_other_count = 0
        prefix = f"course_content/{rel_dir_prefix}/"
        for rel_path, gstat in file_statuses.items():
            if rel_path.startswith(prefix) and not rel_path.lower().endswith(".html"):
                if gstat in ("modified", "added", "deleted"):
                    modified_other_count += 1
                elif gstat == "untracked":
                    untracked_other_count += 1

        pages.sort(key=lambda item: item["sort_key"])
        for p in pages:
            p.pop("sort_key", None)

        # Determine title: manifest title > landing/index page title > first page title > folder name
        landing_name = (manifest.get("landing_page") or "").lower()
        index_page = next(
            (
                p
                for p in pages
                if p["filename"].lower().endswith("_index.html")
                or p["filename"].lower().endswith("_learning_path.html")
                or p["filename"].lower() == "learning_path.html"
                or (landing_name and p["filename"].lower() == landing_name)
            ),
            None,
        )
        if manifest.get("title"):
            course_title = manifest["title"]
        elif index_page:
            course_title = clean_title_suffix(index_page["full_title"]) or humanize_slug(entry.name)
        else:
            course_title = clean_title_suffix(pages[0]["full_title"]) or humanize_slug(entry.name)

        default_page = index_page["filename"] if index_page else pages[0]["filename"]
        lesson_count = sum(1 for p in pages if p["kind"] == "lesson")
        primary_page_count = sum(1 for p in pages if not p["is_draft"])
        total_modified = modified_html_count + modified_other_count
        total_untracked = untracked_html_count + untracked_other_count
        is_starred = code in starred_set
        is_active = is_starred or total_modified > 0

        md_dir = (
            None
            if entry_type == "learning_path" and code not in state.get("markdown_dirs", {})
            else find_markdown_dir(
                repo_dir,
                code,
                course_title,
                manifest.get("level", ""),
                state,
            )
        )
        md_files = list_markdown_files(md_dir)
        for p in pages:
            p["markdown_file"] = match_markdown_file(p, md_files)

        course_reviews = sync_engine.load_course_reviews(code)
        open_review_count, resolved_review_count = sync_engine.review_counts(course_reviews)
        gdocs_cfg = parse_gemini_gdocs_config(md_dir) if md_dir else None
        issue_summary = github_publish.get_course_issue_summary(code, entry, md_dir, gdocs_cfg=gdocs_cfg)
        drive_folder = get_drive_folder_info(code, md_dir=md_dir, state=state)

        courses.append(
            {
                "code": code,
                "display_code": display_code,
                "entry_type": entry_type,
                "title": course_title,
                "level": manifest.get("level", ""),
                "learning_path": manifest.get("learning_path", ""),
                "format": manifest.get("format", ""),
                "scenario": manifest.get("scenario_company", ""),
                "has_manifest": (entry / "course_manifest.yaml").exists(),
                "has_markdown": bool(md_files),
                "markdown_dir_name": md_dir.name if md_dir else "",
                "markdown_dir_path": str(md_dir) if md_dir else "",
                "drive_folder": drive_folder,
                "markdown_files": md_files,
                "open_review_count": open_review_count,
                "resolved_review_count": resolved_review_count,
                "pending_blueprint_count": issue_summary["blueprint"]["count"],
                "gdocs_conflict_count": issue_summary["gdocs_conflicts"]["count"],
                "open_issue_count": issue_summary["open_issue_count"],
                "pr_issues_clear": issue_summary["pr_issues_clear"],
                "reviews_file": str(sync_engine.review_file_path(code)),
                "starred": is_starred,
                "active": is_active,
                "modified_count": total_modified,
                "modified_html_count": modified_html_count,
                "untracked_count": total_untracked,
                "lesson_count": lesson_count,
                "page_count": primary_page_count,
                "total_page_count": len(pages),
                "default_page": default_page,
                "last_modified": (
                    dt.datetime.fromtimestamp(latest_mtime, tz=dt.timezone.utc).isoformat()
                    if latest_mtime
                    else ""
                ),
                "pages": pages,
            }
        )

    # Sort: active first (modified tracked edits first, then starred, then alphabetical)
    courses.sort(
        key=lambda c: (
            0 if c["modified_count"] > 0 else (1 if c["starred"] else 2),
            0 if c["has_manifest"] else 1,
            c["title"].lower(),
        )
    )

    return {
        "repo_dir": str(repo_dir),
        "branch": git_info["branch"],
        "generated_at": dt.datetime.now(tz=dt.timezone.utc).isoformat(),
        "courses": courses,
    }


def safe_resolve(base: Path, rel_parts: list[str]) -> Path | None:
    if any(part in ("", ".", "..") for part in rel_parts):
        return None
    candidate = (base.joinpath(*rel_parts)).resolve()
    try:
        candidate.relative_to(base.resolve())
    except ValueError:
        return None
    return candidate


class CourseReviewHandler(BaseHTTPRequestHandler):
    base_repo_dir: Path = DEFAULT_REPO_DIR

    @property
    def repo_dir(self) -> Path:
        return worktree_manager.get_active_desk_path(self.base_repo_dir)

    def log_message(self, format: str, *args: Any) -> None:
        sys.stderr.write(f"[{self.log_date_time_string()}] {format % args}\n")

    def read_json_body(self, max_bytes: int = MAX_SAVE_BYTES) -> tuple[dict[str, Any] | None, str | None, int]:
        try:
            length = int(self.headers.get("Content-Length", "0") or "0")
        except ValueError:
            return None, "Invalid Content-Length header", HTTPStatus.BAD_REQUEST
        if length < 0 or length > max_bytes:
            return None, "Request body exceeds allowed size", HTTPStatus.REQUEST_ENTITY_TOO_LARGE
        if length == 0:
            return {}, None, HTTPStatus.OK
        try:
            raw = self.rfile.read(length)
            parsed = json.loads(raw.decode("utf-8"))
        except Exception:
            return None, "Invalid JSON request body", HTTPStatus.BAD_REQUEST
        if not isinstance(parsed, dict):
            return None, "Expected JSON object body", HTTPStatus.BAD_REQUEST
        return parsed, None, HTTPStatus.OK

    def resolve_course_markdown_dir(self, course_code: str) -> tuple[Path | None, Path | None, str | None, int]:
        course_dir, _ = resolve_course_content_dir(self.repo_dir, course_code)
        if course_dir is None or not course_dir.is_dir():
            return None, None, "Unknown course", HTTPStatus.NOT_FOUND

        manifest = parse_manifest(course_dir / "course_manifest.yaml")
        course_title = manifest.get("title", "")
        if not course_title:
            idx_candidates = sorted(course_dir.glob("*_index.html"))
            if idx_candidates:
                course_title = clean_title_suffix(extract_html_meta(idx_candidates[0]).get("title", ""))

        md_dir = find_markdown_dir(
            self.repo_dir,
            course_code,
            course_title or course_code,
            manifest.get("level", ""),
            load_state(),
        )
        if md_dir is None:
            return course_dir, None, "No Markdown workspace linked for this course", HTTPStatus.NOT_FOUND
        return course_dir, md_dir, None, HTTPStatus.OK

    def resolve_markdown_target(
        self, course_code: str, req_file: str
    ) -> tuple[Path | None, Path | None, str | None, int]:
        if not req_file or "/" in req_file or "\\" in req_file or not req_file.lower().endswith(".md"):
            return None, None, "Missing or invalid Markdown filename", HTTPStatus.BAD_REQUEST
        _, md_dir, err, status = self.resolve_course_markdown_dir(course_code)
        if err or md_dir is None:
            return None, None, err or "Markdown workspace not found", status
        target_md = safe_resolve(md_dir, [req_file])
        if target_md is None or not target_md.is_file() or target_md.name.lower() in IGNORED_MD_FILES:
            return None, None, "Markdown file not found", HTTPStatus.NOT_FOUND
        return md_dir, target_md, None, HTTPStatus.OK

    def build_markdown_payload(self, course_code: str, md_dir: Path, target_md: Path) -> dict[str, Any]:
        content = target_md.read_text(encoding="utf-8", errors="replace")
        st = target_md.stat()
        gdocs_cfg = parse_gemini_gdocs_config(md_dir)
        gdocs_info = build_gdocs_file_info(gdocs_cfg, target_md.name)
        label = (
            gdocs_info.get("tab_label")
            or extract_md_heading(target_md)
            or humanize_slug(target_md.stem)
        )
        return {
            "course_code": course_code,
            "filename": target_md.name,
            "label": label,
            "markdown_dir_name": md_dir.name,
            "content": content,
            "sha256": content_sha256(content),
            "line_count": len(content.splitlines()),
            "size_bytes": st.st_size,
            "last_modified": dt.datetime.fromtimestamp(st.st_mtime, tz=dt.timezone.utc).isoformat(),
            "gdocs": gdocs_info,
        }

    def resolve_html_target(
        self, course_code: str, req_file: str
    ) -> tuple[Path | None, Path | None, str | None, int]:
        if not req_file or "/" in req_file or "\\" in req_file or not req_file.lower().endswith(".html"):
            return None, None, "Missing or invalid HTML filename", HTTPStatus.BAD_REQUEST
        course_dir, _ = resolve_course_content_dir(self.repo_dir, course_code)
        if course_dir is None or not course_dir.is_dir():
            return None, None, "Unknown course", HTTPStatus.NOT_FOUND
        target_html = safe_resolve(course_dir, [req_file])
        if target_html is None or not target_html.is_file():
            return None, None, "HTML file not found", HTTPStatus.NOT_FOUND
        return course_dir, target_html, None, HTTPStatus.OK

    def build_html_payload(self, course_code: str, course_dir: Path, target_html: Path) -> dict[str, Any]:
        content = target_html.read_text(encoding="utf-8", errors="replace")
        st = target_html.stat()
        manifest = parse_manifest(course_dir / "course_manifest.yaml")
        meta = extract_html_meta(target_html)
        _, rel_parts = resolve_course_content_dir(self.repo_dir, course_code)
        page_info = classify_page(course_code, target_html.name, meta, manifest, rel_parts=rel_parts)
        git_info = get_git_info(self.repo_dir)
        rel_dir = "/".join(rel_parts) if rel_parts else course_code
        rel_repo_path = f"course_content/{rel_dir}/{target_html.name}"
        return {
            "course_code": course_code,
            "filename": target_html.name,
            "label": page_info["label"],
            "content": content,
            "sha256": content_sha256(content),
            "line_count": len(content.splitlines()),
            "size_bytes": st.st_size,
            "last_modified": dt.datetime.fromtimestamp(st.st_mtime, tz=dt.timezone.utc).isoformat(),
            "git_status": git_info["file_statuses"].get(rel_repo_path, ""),
        }

    def build_course_map_draft_for_course(
        self, course_code: str, prefer_objectives_file: str = ""
    ) -> tuple[dict[str, Any] | None, str | None, int]:
        course_dir, rel_parts = resolve_course_content_dir(self.repo_dir, course_code)
        if course_dir is None or not course_dir.is_dir():
            return None, "Unknown course", HTTPStatus.NOT_FOUND

        manifest = parse_manifest(course_dir / "course_manifest.yaml")
        html_files = sorted(p for p in course_dir.iterdir() if p.is_file() and p.suffix.lower() == ".html")
        pages: list[dict[str, Any]] = []
        for hf in html_files:
            meta = extract_html_meta(hf)
            pages.append(classify_page(course_code, hf.name, meta, manifest, rel_parts=rel_parts))
        pages.sort(key=lambda item: item["sort_key"])
        for p in pages:
            p.pop("sort_key", None)

        _, md_dir, _, _ = self.resolve_course_markdown_dir(course_code)
        draft = course_map_builder.build_course_map_draft(
            self.repo_dir,
            course_code,
            course_dir,
            pages,
            md_dir=md_dir,
            prefer_objectives_file=prefer_objectives_file,
        )
        return draft, None, HTTPStatus.OK

    def resolve_course_pages_and_markdown(
        self, course_code: str
    ) -> tuple[Path | None, list[dict[str, Any]], Path | None, str | None, int]:
        course_dir, rel_parts = resolve_course_content_dir(self.repo_dir, course_code)
        if course_dir is None or not course_dir.is_dir():
            return None, [], None, "Unknown course", HTTPStatus.NOT_FOUND

        manifest = parse_manifest(course_dir / "course_manifest.yaml")
        html_files = sorted(p for p in course_dir.iterdir() if p.is_file() and p.suffix.lower() == ".html")
        pages: list[dict[str, Any]] = []
        for hf in html_files:
            meta = extract_html_meta(hf)
            pages.append(classify_page(course_code, hf.name, meta, manifest, rel_parts=rel_parts))
        pages.sort(key=lambda item: item["sort_key"])
        for p in pages:
            p.pop("sort_key", None)

        _, md_dir, _, _ = self.resolve_course_markdown_dir(course_code)
        md_files = list_markdown_files(md_dir)
        for p in pages:
            p["markdown_file"] = match_markdown_file(p, md_files)

        return course_dir, pages, md_dir, None, HTTPStatus.OK

    def _build_github_publish_payload(
        self,
        course_code: str,
        *,
        requested_base: str = "",
        check_remote: bool = False,
    ) -> tuple[dict[str, Any] | None, str | None, int]:
        course_dir, rel_parts = resolve_course_content_dir(self.repo_dir, course_code)
        if course_dir is None or not course_dir.is_dir():
            return None, "Unknown course", HTTPStatus.NOT_FOUND

        entry_type = "learning_path" if course_code.startswith(PATH_CODE_PREFIX) else "course"
        manifest = parse_manifest(course_dir / "course_manifest.yaml")
        html_files = sorted(p for p in course_dir.iterdir() if p.is_file() and p.suffix.lower() == ".html")
        course_title = manifest.get("title") or ""
        if not course_title and html_files:
            index_file = next(
                (
                    hf
                    for hf in html_files
                    if hf.name.lower().endswith("_index.html")
                    or hf.name.lower().endswith("_learning_path.html")
                    or hf.name.lower() == "learning_path.html"
                ),
                html_files[0],
            )
            meta = extract_html_meta(index_file)
            course_title = clean_title_suffix(meta.get("title", "")) or humanize_slug(course_dir.name)
        if not course_title:
            course_title = humanize_slug(course_dir.name)

        _, md_dir, _, _ = self.resolve_course_markdown_dir(course_code)
        gdocs_cfg = parse_gemini_gdocs_config(md_dir) if md_dir else None

        payload = github_publish.get_publish_state(
            self.repo_dir,
            course_code=course_code,
            course_dir=course_dir,
            rel_parts=rel_parts,
            course_title=course_title,
            entry_type=entry_type,
            md_dir=md_dir,
            gdocs_cfg=gdocs_cfg,
            requested_base=requested_base,
            check_remote=check_remote,
        )
        return payload, None, HTTPStatus.OK

    def send_json(self, payload: Any, status: int = HTTPStatus.OK) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def send_file(self, file_path: Path, no_cache: bool = True) -> None:
        if not file_path.is_file():
            self.send_error(HTTPStatus.NOT_FOUND, "File not found")
            return
        ctype, _ = mimetypes.guess_type(str(file_path))
        if not ctype:
            ctype = "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype = f"{ctype}; charset=utf-8"

        try:
            data = file_path.read_bytes()
        except OSError:
            self.send_error(HTTPStatus.INTERNAL_SERVER_ERROR, "Unable to read file")
            return

        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        if no_cache:
            self.send_header("Cache-Control", "no-store, must-revalidate")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def _require_sidecar_token(self) -> bool:
        """Validates Jetski sidecar UI token in constant time when running as a sidecar."""
        if not SIDECAR_UI_TOKEN:
            return True
        provided = self.headers.get("X-Sidecar-Token")
        if not provided:
            parsed = urllib.parse.urlsplit(self.path)
            params = urllib.parse.parse_qs(parsed.query)
            provided = (params.get("token") or [None])[0]
        valid = False
        if isinstance(provided, str) and provided:
            try:
                valid = hmac.compare_digest(provided, SIDECAR_UI_TOKEN)
            except TypeError:
                valid = False
        if not valid:
            self.send_json({"error": "unauthorized"}, status=HTTPStatus.UNAUTHORIZED)
            return False
        return True

    def _run_agentapi(self, args: list[str], project_id: str | None = None) -> dict[str, Any]:
        exe = os.environ.get("ANTIGRAVITY_AGENTAPI_EXE", "").strip()
        if exe:
            cmd = [exe, "agentapi", *args]
        else:
            fallback = Path.home() / ".gemini/jetski/bin/agentapi"
            cmd = [str(fallback) if fallback.is_file() else "agentapi", *args]
        env = os.environ.copy()
        if project_id:
            env["ANTIGRAVITY_PROJECT_ID"] = project_id
        res = subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            env=env,
            timeout=30,
        )
        if res.returncode != 0:
            err_msg = (res.stderr or res.stdout or "").strip() or f"agentapi exited {res.returncode}"
            raise RuntimeError(err_msg)
        out = (res.stdout or "").strip()
        return json.loads(out) if out else {}

    def do_HEAD(self) -> None:
        self.do_GET()

    def do_GET(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        clean_path = posixpath.normpath(urllib.parse.unquote(parsed.path))

        if clean_path == "/preload.js":
            if IS_SIDECAR_MODE and PRELOAD_JS_FILE.is_file():
                data = PRELOAD_JS_FILE.read_bytes()
            else:
                data = b"/* CLS ID Hub standalone mode (no Jetski sidecar bridge). */\n"
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "application/javascript; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store, must-revalidate")
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(data)
            return

        if clean_path == "/api/health":
            self.send_json(
                {
                    "ok": True,
                    "repo_dir": str(self.repo_dir),
                    "course_content_exists": (self.repo_dir / "course_content").is_dir(),
                    "sidecar_mode": IS_SIDECAR_MODE,
                }
            )
            return

        if clean_path == "/api/autostart":
            self.send_json(autostart_manager.get_status(sidecar_mode=IS_SIDECAR_MODE))
            return

        if clean_path == "/api/backup":
            self.send_json(backup_github.get_status(sidecar_mode=IS_SIDECAR_MODE))
            return

        if clean_path == "/api/jetski/context":
            if not self._require_sidecar_token():
                return
            self.send_json(_get_jetski_context(self.repo_dir))
            return

        if clean_path == "/api/gdocs/notifications":
            params = urllib.parse.parse_qs(parsed.query)
            auto_raw = (params.get("auto") or ["1"])[0].strip().lower()
            req_course = (params.get("course") or [""])[0].strip()
            if auto_raw not in ("0", "false", "no"):
                _start_gdocs_notifications_scan(self.repo_dir, force=False, course_code=req_course)
            self.send_json(_get_gdocs_notifications_snapshot(course_code=req_course))
            return

        if clean_path == "/api/courses":
            payload = discover_courses(self.repo_dir)
            if isinstance(payload, dict):
                desks = worktree_manager.list_desks(self.base_repo_dir)
                active_desk = next((d for d in desks if d.get("is_active")), desks[0] if desks else None)
                payload["active_desk"] = active_desk
                payload["desks_count"] = len(desks)
            self.send_json(payload)
            return

        if clean_path == "/api/desks":
            params = urllib.parse.parse_qs(parsed.query)
            include_branches = (params.get("branches") or ["0"])[0].strip() in ("1", "true", "yes")
            desks = worktree_manager.list_desks(self.base_repo_dir)
            active_desk = next((d for d in desks if d.get("is_active")), desks[0] if desks else None)
            resp: dict[str, Any] = {
                "ok": True,
                "desks": desks,
                "active_desk": active_desk,
                "worktrees_home": str(worktree_manager.WORKTREES_HOME),
            }
            if include_branches:
                resp["remote_branches"] = peer_review_engine.list_remote_branches(self.base_repo_dir)
            self.send_json(resp)
            return

        if clean_path == "/api/work-tracker":
            self.send_json(work_tracker.get_tracker())
            return

        if clean_path == "/api/work-tracker/doc-preview":
            params = urllib.parse.parse_qs(parsed.query)
            raw_path = (params.get("path") or [""])[0].strip()
            if not raw_path:
                self.send_json({"error": "Missing file path"}, status=HTTPStatus.BAD_REQUEST)
                return
            try:
                target = Path(raw_path).expanduser().resolve()
            except (OSError, RuntimeError):
                self.send_json({"error": "Invalid file path"}, status=HTTPStatus.BAD_REQUEST)
                return
            allowed_roots = [
                APP_DIR.resolve(),
                self.repo_dir.resolve(),
                (Path.home() / "Agent Security, Governance, and Observability").resolve(),
                (Path.home() / ".gemini" / "jetski" / "brain").resolve(),
            ]
            allowed_exts = {".md", ".txt", ".yaml", ".yml"}
            if (
                not target.is_file()
                or target.suffix.lower() not in allowed_exts
                or not any(target == root or root in target.parents for root in allowed_roots)
            ):
                self.send_json({"error": "Document not found or not allowed"}, status=HTTPStatus.FORBIDDEN)
                return
            try:
                raw_bytes = target.read_bytes()
                if len(raw_bytes) > 350_000:
                    raw_bytes = raw_bytes[:350_000]
                content = raw_bytes.decode("utf-8", errors="replace")
            except OSError as exc:
                self.send_json({"error": f"Could not read document: {exc}"}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
                return
            title = target.stem.replace("_", " ").replace("-", " ").strip().title()
            for ln in content.splitlines():
                m_h = re.match(r"^#\s+(.+)$", ln.strip())
                if m_h:
                    title = m_h.group(1).strip()
                    break
            self.send_json(
                {
                    "ok": True,
                    "title": title,
                    "filename": target.name,
                    "path": str(target),
                    "content": content,
                    "char_count": len(content),
                }
            )
            return

        if clean_path == "/api/work-tracker/git-status":
            params = urllib.parse.parse_qs(parsed.query)
            scope = (params.get("scope") or [""])[0].strip()
            if scope and (scope.startswith("-") or ".." in Path(scope).parts or scope.startswith("/")):
                self.send_json({"error": "Invalid scope"}, status=HTTPStatus.BAD_REQUEST)
                return
            try:
                br_proc = subprocess.run(
                    ["git", "-C", str(self.repo_dir), "rev-parse", "--abbrev-ref", "HEAD"],
                    capture_output=True,
                    text=True,
                    timeout=10,
                    check=False,
                )
                branch = (br_proc.stdout or "").strip() or "unknown"

                st_cmd = ["git", "-C", str(self.repo_dir), "status", "--short"]
                diff_cmd = ["git", "-C", str(self.repo_dir), "diff", "--stat"]
                patch_cmd = ["git", "-C", str(self.repo_dir), "diff", "--unified=2"]
                if scope:
                    st_cmd.extend(["--", scope])
                    diff_cmd.extend(["--", scope])
                    patch_cmd.extend(["--", scope])

                st_proc = subprocess.run(st_cmd, capture_output=True, text=True, timeout=15, check=False)
                stat_proc = subprocess.run(diff_cmd, capture_output=True, text=True, timeout=15, check=False)
                patch_proc = subprocess.run(patch_cmd, capture_output=True, text=True, timeout=15, check=False)

                files: list[dict[str, str]] = []
                for line in (st_proc.stdout or "").splitlines():
                    if len(line) >= 4:
                        files.append({"status": line[:2].strip() or "M", "path": line[3:].strip()})
                diff_text = patch_proc.stdout or ""
                truncated = False
                if len(diff_text) > 120_000:
                    diff_text = diff_text[:120_000] + "\n\n... (diff truncated for preview)"
                    truncated = True
                self.send_json(
                    {
                        "ok": True,
                        "branch": branch,
                        "scope": scope or "entire repository",
                        "files": files,
                        "stat_text": (stat_proc.stdout or "").strip(),
                        "diff_text": diff_text,
                        "truncated": truncated,
                    }
                )
            except Exception as exc:
                self.send_json({"error": f"Could not inspect Git status: {exc}"}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
            return

        if clean_path == "/api/components":
            self.send_json(component_swapper.get_component_registry(self.repo_dir))
            return

        if clean_path == "/api/components/updates":
            params = urllib.parse.parse_qs(parsed.query)
            auto_raw = (params.get("auto") or ["1"])[0].strip().lower()
            if auto_raw not in ("0", "false", "no"):
                _start_component_updates_scan(self.repo_dir, force=False)
            self.send_json(_get_component_updates_snapshot())
            return

        if clean_path == "/api/components/updates/diff":
            params = urllib.parse.parse_qs(parsed.query)
            req_ref = (params.get("ref") or [""])[0].strip()
            payload, err, status = _get_component_updates_diff(self.repo_dir, req_ref)
            if err or payload is None:
                self.send_json({"error": err or "Could not build diff"}, status=status)
                return
            self.send_json(payload)
            return

        if clean_path == "/api/component-catalog":
            catalog_path = component_swapper.get_catalog_path(self.repo_dir)
            if catalog_path is None:
                self.send_error(HTTPStatus.NOT_FOUND, "Component catalog not found")
                return
            self.send_file(catalog_path, no_cache=True)
            return

        if clean_path.startswith("/component-catalog-frame/github"):
            rel_sub = clean_path[len("/component-catalog-frame/github"):].lstrip("/")
            if not rel_sub:
                rel_sub = "component_catalog.html"
            base_ref, _ = _resolve_catalog_base_ref(self.repo_dir)
            blob = _read_catalog_ref_blob(self.repo_dir, base_ref, rel_sub)
            if blob is None:
                self.send_error(HTTPStatus.NOT_FOUND, "GitHub catalog asset not found")
                return
            ctype, _ = mimetypes.guess_type(rel_sub)
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", f"{ctype or 'application/octet-stream'}" + ("; charset=utf-8" if (ctype or "").startswith("text/") or ctype in ("application/javascript", "image/svg+xml") else ""))
            self.send_header("Content-Length", str(len(blob)))
            self.send_header("Cache-Control", "no-store, must-revalidate")
            self.end_headers()
            self.wfile.write(blob)
            return

        if clean_path.startswith("/component-catalog-frame/draft"):
            rel_sub = clean_path[len("/component-catalog-frame/draft"):].lstrip("/")
            if not rel_sub:
                rel_sub = "component_catalog.html"
            if rel_sub == "component_catalog.html":
                _, _, _, draft_text, _ = _get_catalog_draft_and_base_texts(self.repo_dir)
                data = draft_text.encode("utf-8")
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "no-store, must-revalidate")
                self.end_headers()
                self.wfile.write(data)
                return
            base_ref, _ = _resolve_catalog_base_ref(self.repo_dir)
            blob = _read_catalog_ref_blob(self.repo_dir, base_ref, rel_sub)
            if blob is None:
                local_refs_dir = self.repo_dir / CATALOG_REFS_REL_DIR
                local_target = safe_resolve(local_refs_dir, [p for p in rel_sub.split("/") if p])
                if local_target is None or not local_target.is_file():
                    self.send_error(HTTPStatus.NOT_FOUND, "Draft catalog asset not found")
                    return
                self.send_file(local_target, no_cache=True)
                return
            ctype, _ = mimetypes.guess_type(rel_sub)
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", f"{ctype or 'application/octet-stream'}" + ("; charset=utf-8" if (ctype or "").startswith("text/") or ctype in ("application/javascript", "image/svg+xml") else ""))
            self.send_header("Content-Length", str(len(blob)))
            self.send_header("Cache-Control", "no-store, must-revalidate")
            self.end_headers()
            self.wfile.write(blob)
            return

        if clean_path == "/api/component-catalog/draft/status":
            if not self._require_sidecar_token():
                return
            self.send_json(_get_catalog_draft_status(self.repo_dir))
            return

        if clean_path == "/api/component-catalog/draft/source":
            if not self._require_sidecar_token():
                return
            base_ref, base_sha, base_text, draft_text, draft_exists = _get_catalog_draft_and_base_texts(self.repo_dir)
            self.send_json(
                {
                    "ok": True,
                    "base_ref": base_ref,
                    "base_short_sha": base_sha[:10] if base_sha else "",
                    "has_local_edits": bool(draft_exists and content_sha256(base_text) != content_sha256(draft_text)),
                    "html": draft_text,
                }
            )
            return

        if clean_path == "/api/component-catalog/draft/diff":
            if not self._require_sidecar_token():
                return
            self.send_json(_compute_catalog_draft_diff(self.repo_dir))
            return

        m_gcheck = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/gdocs/check", clean_path)
        if m_gcheck:
            course_code = m_gcheck.group(1)
            params = urllib.parse.parse_qs(parsed.query)
            req_file = (params.get("file") or [""])[0].strip()
            md_dir, target_md, err, status = self.resolve_markdown_target(course_code, req_file)
            if err or md_dir is None or target_md is None:
                self.send_json({"ok": True, "linked": False, "has_remote_changes": False})
                return
            t_check = time.monotonic()
            with get_file_lock(target_md):
                gdocs_cfg = parse_gemini_gdocs_config(md_dir)
                gdocs_info = build_gdocs_file_info(gdocs_cfg, target_md.name)
                result = run_gdocs_check(target_md, gdocs_info, include_editor=True)
            check_elapsed = time.monotonic() - t_check
            if result.get("ok") and result.get("linked"):
                _record_gdocs_notif_tab_result(
                    course_code,
                    target_md.name,
                    gdocs_info,
                    result,
                )
                github_publish.record_gdocs_conflict_state(
                    course_code,
                    target_md.name,
                    conflicts_count=int(result.get("conflicts_count") or 0),
                    tab_label=gdocs_info.get("tab_label") or target_md.name,
                    doc_url=gdocs_info.get("doc_url") or "",
                )
            if not result.get("ok") or result.get("missing_baseline"):
                _log_gdocs_sync("check", course_code, target_md, gdocs_info, result, elapsed_seconds=check_elapsed)
            self.send_json(result)
            return

        m_ghpub = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/github-publish", clean_path)
        if m_ghpub:
            course_code = m_ghpub.group(1)
            params = urllib.parse.parse_qs(parsed.query)
            req_base = (params.get("base") or [""])[0].strip()
            check_remote = (params.get("check_remote") or [""])[0].strip().lower() in ("1", "true", "yes")
            payload, err, status = self._build_github_publish_payload(
                course_code,
                requested_base=req_base,
                check_remote=check_remote,
            )
            if err or payload is None:
                self.send_json({"error": err or "Could not load GitHub publish state"}, status=status)
                return
            self.send_json(payload)
            return

        m_md = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/markdown", clean_path)
        if m_md:
            course_code = m_md.group(1)
            params = urllib.parse.parse_qs(parsed.query)
            req_file = (params.get("file") or [""])[0].strip()
            md_dir, target_md, err, status = self.resolve_markdown_target(course_code, req_file)
            if err or md_dir is None or target_md is None:
                self.send_json({"error": err or "Markdown file not found"}, status=status)
                return

            try:
                payload = self.build_markdown_payload(course_code, md_dir, target_md)
            except OSError:
                self.send_json({"error": "Unable to read Markdown file"}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
                return

            self.send_json(payload)
            return

        m_html = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/html", clean_path)
        if m_html:
            course_code = m_html.group(1)
            params = urllib.parse.parse_qs(parsed.query)
            req_file = (params.get("file") or [""])[0].strip()
            course_dir, target_html, err, status = self.resolve_html_target(course_code, req_file)
            if err or course_dir is None or target_html is None:
                self.send_json({"error": err or "HTML file not found"}, status=status)
                return

            try:
                payload = self.build_html_payload(course_code, course_dir, target_html)
            except OSError:
                self.send_json({"error": "Unable to read HTML file"}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
                return

            self.send_json(payload)
            return

        m_df = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/drive-folder", clean_path)
        if m_df:
            course_code = m_df.group(1)
            course_dir, md_dir, err, status = self.resolve_course_markdown_dir(course_code)
            if course_dir is None:
                self.send_json({"error": err or "Unknown course"}, status=status)
                return
            manifest = parse_manifest(course_dir / "course_manifest.yaml")
            course_title = manifest.get("title", "")
            if not course_title:
                idx_candidates = sorted(course_dir.glob("*_index.html"))
                if idx_candidates:
                    course_title = clean_title_suffix(extract_html_meta(idx_candidates[0]).get("title", ""))
            course_title = course_title or humanize_slug(course_code)
            drive_info = get_drive_folder_info(course_code, md_dir=md_dir)
            gdocs_cfg = parse_gemini_gdocs_config(md_dir) if md_dir else {}
            self.send_json(
                {
                    "ok": True,
                    "course_code": course_code,
                    "course_title": course_title,
                    "drive_folder": drive_info,
                    "local_folder": {
                        "exists": bool(md_dir and md_dir.is_dir()),
                        "path": str(md_dir) if md_dir else "",
                        "name": md_dir.name if md_dir else "",
                        "has_gemini_md": bool(md_dir and (md_dir / "GEMINI.md").is_file()),
                    },
                    "linked_gdoc": {
                        "doc_id": str(gdocs_cfg.get("doc_id") or ""),
                        "doc_url": str(gdocs_cfg.get("doc_url") or ""),
                    },
                    "available_tracks": drive_folder_manager.list_partner_enablement_tracks(),
                    "suggested_track": manifest.get("learning_path") or "agent-security",
                    "gdrive_available": Path(drive_folder_manager.GDRIVE_BIN).is_file(),
                }
            )
            return

        m_cmap = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/course-map", clean_path)
        if m_cmap:
            course_code = m_cmap.group(1)
            draft, err, status = self.build_course_map_draft_for_course(course_code)
            if err or draft is None:
                self.send_json({"error": err or "Unknown course"}, status=status)
                return
            cfg = get_course_map_config(course_code)
            self.send_json(
                {
                    "ok": True,
                    "course_code": course_code,
                    "draft": draft,
                    "config": cfg,
                    "gsheets_available": Path(course_map_builder.GSHEETS_BIN).is_file(),
                }
            )
            return

        m_bp = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/blueprint-review", clean_path)
        if m_bp:
            course_code = m_bp.group(1)
            course_dir, _ = resolve_course_content_dir(self.repo_dir, course_code)
            if course_dir is None or not course_dir.is_dir():
                self.send_json({"error": "Unknown course"}, status=HTTPStatus.NOT_FOUND)
                return
            store = blueprint_reviewer.load_blueprint_review_store(course_code)
            cfg = blueprint_reviewer.get_effective_blueprint_config(course_code, course_dir)
            scan = blueprint_reviewer.apply_decisions_to_scan(
                store.get("last_scan"), store.get("decisions") or {}
            )
            self.send_json(
                {
                    "ok": True,
                    "course_code": course_code,
                    "config": cfg,
                    "scan": scan,
                    "gdocs_available": Path(GDOCS_BIN).is_file(),
                }
            )
            return

        m_rev = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/reviews", clean_path)
        if m_rev:
            course_code = m_rev.group(1)
            course_dir, _ = resolve_course_content_dir(self.repo_dir, course_code)
            if course_dir is None or not course_dir.is_dir():
                self.send_json({"error": "Unknown course"}, status=HTTPStatus.NOT_FOUND)
                return
            items = sync_engine.load_course_reviews(course_code)
            open_count, resolved_count = sync_engine.review_counts(items)
            self.send_json(
                {
                    "course_code": course_code,
                    "reviews_file": str(sync_engine.review_file_path(course_code)),
                    "open_count": open_count,
                    "resolved_count": resolved_count,
                    "items": items,
                }
            )
            return

        if clean_path in ("/", "/index.html"):
            self.send_file(WEB_DIR / "index.html", no_cache=True)
            return

        if clean_path in ("/component-catalog", "/my-catalog"):
            self.send_file(WEB_DIR / "component_catalog.html", no_cache=True)
            return

        if clean_path in ("/jetski-guide", "/id-guide"):
            self.send_file(WEB_DIR / "jetski_guide.html", no_cache=True)
            return

        if clean_path in ("/peer-review", "/peer-reviews"):
            self.send_file(WEB_DIR / "peer_review.html", no_cache=True)
            return

        if clean_path == "/api/desks/select":
            body, body_err, body_status = self.read_json_body(16384)
            if body_err or body is None:
                self.send_json({"ok": False, "error": body_err or "Invalid request"}, status=body_status)
                return
            key = str(body.get("desk_id") or body.get("path") or "").strip()
            try:
                active, desks = worktree_manager.select_desk(key, self.base_repo_dir)
                self.send_json({"ok": True, "active_desk": active, "desks": desks})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        if clean_path == "/api/desks/create":
            body, body_err, body_status = self.read_json_body(16384)
            if body_err or body is None:
                self.send_json({"ok": False, "error": body_err or "Invalid request"}, status=body_status)
                return
            try:
                created, desks = worktree_manager.create_desk(
                    str(body.get("branch") or ""),
                    folder_name=str(body.get("folder_name") or ""),
                    create_new_branch=bool(body.get("create_new_branch", False)),
                    start_point=str(body.get("start_point") or "origin/main"),
                    base_repo=self.base_repo_dir,
                )
                if body.get("switch_to", True):
                    active, desks = worktree_manager.select_desk(created["path"], self.base_repo_dir)
                else:
                    active = next((d for d in desks if d.get("is_active")), desks[0] if desks else created)
                self.send_json({"ok": True, "desk": created, "active_desk": active, "desks": desks}, status=HTTPStatus.CREATED)
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        if clean_path == "/api/desks/remove":
            body, body_err, body_status = self.read_json_body(16384)
            if body_err or body is None:
                self.send_json({"ok": False, "error": body_err or "Invalid request"}, status=body_status)
                return
            key = str(body.get("desk_id") or body.get("path") or "").strip()
            try:
                desks = worktree_manager.remove_desk(key, self.base_repo_dir)
                active = next((d for d in desks if d.get("is_active")), desks[0] if desks else None)
                self.send_json({"ok": True, "active_desk": active, "desks": desks})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        if clean_path == "/api/peer-reviews":
            params = urllib.parse.parse_qs(parsed.query)
            include_branches = (params.get("branches") or ["0"])[0].strip() in ("1", "true", "yes")
            local_branch, _ = _discover_component_watch_branches(self.repo_dir)
            payload: dict[str, Any] = {
                "ok": True,
                "reviews": peer_review_engine.list_reviews(),
                "active_repo_branch": local_branch,
                "sidecar_mode": IS_SIDECAR_MODE,
            }
            if include_branches:
                payload["remote_branches"] = peer_review_engine.list_remote_branches(self.repo_dir)
            self.send_json(payload)
            return

        if clean_path == "/api/peer-reviews/branches":
            self.send_json(
                {
                    "ok": True,
                    "branches": peer_review_engine.list_remote_branches(self.repo_dir),
                }
            )
            return

        m_pr_assets = re.fullmatch(r"/api/peer-reviews/([A-Za-z0-9._-]+)/assets", clean_path)
        if m_pr_assets:
            code = m_pr_assets.group(1)
            params = urllib.parse.parse_qs(parsed.query)
            fname = (params.get("file") or [""])[0].strip()
            if not fname:
                self.send_json({"ok": False, "error": "Missing file parameter", "images": []}, status=HTTPStatus.BAD_REQUEST)
                return
            try:
                rev = peer_review_engine.load_review(code, repo_dir=self.repo_dir) or {}
                desk_path = str((rev.get("fix_mode") or {}).get("desk_path") or "")
                res = peer_review_engine.inspect_page_assets(code, fname, desk_path=desk_path)
                self.send_json(res, status=HTTPStatus.OK if res.get("ok") else HTTPStatus.NOT_FOUND)
            except ValueError as exc:
                self.send_json({"ok": False, "error": str(exc), "images": []}, status=HTTPStatus.BAD_REQUEST)
            return

        m_pr_get = re.fullmatch(r"/api/peer-reviews/([A-Za-z0-9._-]+)", clean_path)
        if m_pr_get:
            code = m_pr_get.group(1)
            try:
                review = peer_review_engine.load_review(code, repo_dir=self.repo_dir)
            except ValueError as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
                return
            if review is None:
                self.send_json({"ok": False, "error": f"Peer review not found for {code}"}, status=HTTPStatus.NOT_FOUND)
                return
            self.send_json({"ok": True, "review": review, "sidecar_mode": IS_SIDECAR_MODE})
            return

        if clean_path.startswith("/peer-review-frame/"):
            rest = clean_path[len("/peer-review-frame/"):].lstrip("/")
            parts = [p for p in rest.split("/") if p]
            if len(parts) < 2:
                self.send_error(HTTPStatus.BAD_REQUEST, "Invalid peer review asset path")
                return
            raw_code, rel_parts = parts[0], parts[1:]
            try:
                code = peer_review_engine.normalize_course_code(raw_code)
            except ValueError:
                self.send_error(HTTPStatus.BAD_REQUEST, "Invalid course code")
                return
            rev = peer_review_engine.load_review(code, repo_dir=self.repo_dir) or {}
            desk_path = str((rev.get("fix_mode") or {}).get("desk_path") or "")
            wt_course_dir = peer_review_engine.resolve_course_source_dir(code, desk_path=desk_path)
            if wt_course_dir is None or not wt_course_dir.is_dir():
                self.send_error(HTTPStatus.NOT_FOUND, "Course preview directory is not mounted in a Desk or worktree")
                return
            target = safe_resolve(wt_course_dir, rel_parts)
            if target is None or not target.is_file():
                self.send_error(HTTPStatus.NOT_FOUND, "Peer review asset not found")
                return
            if target.suffix.lower() in (".html", ".htm"):
                html_text = target.read_text(encoding="utf-8", errors="replace")
                bridge = r"""<script>(function(){
  if (window.__crhPeerBridgeInstalled) return;
  window.__crhPeerBridgeInstalled = true;
  var prevEl = null;
  var prevStyles = null;
  var clearTimer = null;

  function norm(s) {
    return String(s || '')
      .replace(/[\u2018\u2019\u2032]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/[\u2013\u2014]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function normAlpha(s) {
    return norm(s).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function isExcluded(el) {
    if (!el || el.nodeType !== 1) return true;
    if (el.closest('#stageWindowRoot, .stage-window-root, .stage-walkthrough-topbar, script, style, noscript, template, .code-chunk-explainers')) return true;
    var tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE') return true;
    var cur = el;
    while (cur && cur !== document.body) {
      var cs = window.getComputedStyle(cur);
      if (cs.display === 'none' || cs.visibility === 'hidden') {
        if (
          cur.closest('details') ||
          cur.classList.contains('is-hidden-step') ||
          cur.closest('.progressive-step-item') ||
          cur.classList.contains('lesson-tab-panel') ||
          cur.closest('.lesson-tab-panel')
        ) {
          // Revealable
        } else {
          return true;
        }
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function getContentSections() {
    var root = document.querySelector('main') || document.body;
    var all = Array.prototype.slice.call(root.querySelectorAll('section.lesson-section, main > section'));
    return all.filter(function(sec) {
      if (isExcluded(sec)) return false;
      var cls = (sec.className || '').toLowerCase();
      var id = (sec.id || '').toLowerCase();
      if (cls.indexOf('lesson-hero') !== -1) return false;
      if (cls.indexOf('objectives') !== -1 || id.indexOf('objective') !== -1) return false;
      if (cls.indexOf('first-principles') !== -1 || cls.indexOf('prerequisites') !== -1 || id.indexOf('prereq') !== -1) return false;
      if (id.indexOf('summary') !== -1 || sec.querySelector('.summary-card')) return false;
      return true;
    });
  }

  function revealAncestors(el) {
    var cur = el;
    while (cur && cur !== document.body) {
      if (cur.tagName === 'DETAILS' && !cur.open) {
        cur.open = true;
      }
      if (cur.classList && cur.classList.contains('lesson-tab-panel') && cur.hidden && cur.id) {
        var tabBtn = document.querySelector('[aria-controls="' + cur.id + '"]');
        if (tabBtn && typeof tabBtn.click === 'function') {
          tabBtn.click();
        } else {
          cur.hidden = false;
        }
      }
      if (cur.classList && cur.classList.contains('is-hidden-step')) {
        var card = cur.closest('.progressive-steps-card');
        if (card) {
          var steps = card.querySelectorAll('.progressive-step-item.is-hidden-step');
          for (var i = 0; i < steps.length; i++) {
            steps[i].classList.remove('is-hidden-step');
          }
        } else {
          cur.classList.remove('is-hidden-step');
        }
      }
      cur = cur.parentElement;
    }
  }

  function highlightElement(el) {
    if (clearTimer) { clearTimeout(clearTimer); clearTimer = null; }
    if (prevEl && prevStyles) {
      prevEl.style.outline = prevStyles.outline;
      prevEl.style.outlineOffset = prevStyles.outlineOffset;
      prevEl.style.boxShadow = prevStyles.boxShadow;
      prevEl.style.borderRadius = prevStyles.borderRadius;
      prevEl.style.transition = prevStyles.transition;
    }
    revealAncestors(el);
    prevStyles = {
      outline: el.style.outline,
      outlineOffset: el.style.outlineOffset,
      boxShadow: el.style.boxShadow,
      borderRadius: el.style.borderRadius,
      transition: el.style.transition
    };
    prevEl = el;
    el.style.transition = 'outline 0.2s ease, box-shadow 0.2s ease';
    el.style.outline = '3px solid #1a43b8';
    el.style.outlineOffset = '4px';
    el.style.borderRadius = el.style.borderRadius || '6px';
    el.style.boxShadow = '0 0 0 6px rgba(26, 67, 184, 0.22)';
    try {
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    } catch (_) {
      el.scrollIntoView(true);
    }
    clearTimer = setTimeout(function() {
      if (prevEl === el && prevStyles) {
        el.style.outline = prevStyles.outline;
        el.style.outlineOffset = prevStyles.outlineOffset;
        el.style.boxShadow = prevStyles.boxShadow;
        el.style.borderRadius = prevStyles.borderRadius;
        el.style.transition = prevStyles.transition;
        prevEl = null;
        prevStyles = null;
      }
    }, 4000);
  }

  function mediaTargetFor(el) {
    if (!el) return null;
    return el.closest('figure.spot-illustration, figure, .diagram-container, .sequence-diagram-card, .labeled-graphic-widget') || el;
  }

  function mediaMetaText(el) {
    if (!el) return '';
    var parts = [el.id || '', el.getAttribute('aria-label') || '', el.getAttribute('title') || ''];
    var imgs = (el.tagName === 'IMG') ? [el] : Array.prototype.slice.call(el.querySelectorAll('img'));
    for (var m = 0; m < imgs.length; m++) {
      var im = imgs[m];
      parts.push(
        im.getAttribute('alt') || '',
        im.getAttribute('data-alt-without') || '',
        im.getAttribute('data-alt-with') || '',
        im.getAttribute('src') || '',
        im.getAttribute('data-src-with') || '',
        im.getAttribute('data-src-without') || ''
      );
    }
    var svgs = (el.tagName === 'SVG') ? [el] : Array.prototype.slice.call(el.querySelectorAll('svg'));
    for (var sv = 0; sv < svgs.length; sv++) {
      parts.push(svgs[sv].getAttribute('aria-label') || '');
      var svgTexts = svgs[sv].querySelectorAll('text');
      for (var st = 0; st < svgTexts.length; st++) {
        parts.push(svgTexts[st].textContent || '');
      }
    }
    return parts.join(' ');
  }

  function figureContextText(fig) {
    var parts = [mediaMetaText(fig), fig.textContent || ''];
    var encSec = fig.closest('section');
    if (encSec) {
      parts.push(encSec.id || '', encSec.className || '');
      var encH = encSec.querySelector('h1, h2, h3, .section-title, .training-scenario-pill');
      if (encH) parts.push(encH.textContent || '');
    } else {
      var nextEl = fig.nextElementSibling;
      if (nextEl && nextEl.tagName === 'SECTION') {
        parts.push(nextEl.id || '', nextEl.className || '');
        var nextH = nextEl.querySelector('h1, h2, h3, .section-title, .training-scenario-pill');
        if (nextH) parts.push(nextH.textContent || '');
      }
      var prevSib = fig.previousElementSibling;
      if (prevSib && prevSib.tagName === 'SECTION') {
        var prevH = prevSib.querySelector('h2, h3, .section-title');
        if (prevH) parts.push(prevH.textContent || '');
      }
    }
    return normAlpha(parts.join(' '));
  }

  function getSubsectionNodes(headingEl) {
    var nodes = [headingEl];
    var level = parseInt(headingEl.tagName.replace(/^H/i, ''), 10) || 3;
    var cur = headingEl.nextElementSibling;
    while (cur) {
      if (/^H[1-6]$/.test(cur.tagName)) {
        var nextLvl = parseInt(cur.tagName.slice(1), 10);
        if (nextLvl <= level) break;
      }
      if (cur.classList && cur.classList.contains('stage-section-header')) break;
      nodes.push(cur);
      cur = cur.nextElementSibling;
    }
    return nodes;
  }

  function queryInNodes(nodes, selector) {
    var out = [];
    var seen = [];
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (!n || n.nodeType !== 1) continue;
      if (n.matches && n.matches(selector) && !isExcluded(n) && seen.indexOf(n) === -1) {
        seen.push(n);
        out.push(n);
      }
      var found = n.querySelectorAll ? n.querySelectorAll(selector) : [];
      for (var j = 0; j < found.length; j++) {
        if (!isExcluded(found[j]) && seen.indexOf(found[j]) === -1) {
          seen.push(found[j]);
          out.push(found[j]);
        }
      }
    }
    return out;
  }

  function uniqueWords(alphaStr, extraStop) {
    var stop = {
      the:1, and:1, for:1, with:1, this:1, that:1, from:1, into:1, your:1, you:1,
      section:1, lesson:1, page:1, card:1, cards:1, text:1, heading:1, headings:1,
      prose:1, bullet:1, bullets:1, item:1, items:1, step:1, steps:1, stage:1, stages:1,
      row:1, rows:1, controls:1, label:1, labels:1, cue:1, cues:1, box:1, panel:1,
      tab:1, table:1, script:1, block:1, code:1, comments:1, comment:1, widget:1,
      interactive:1, remaining:1, other:1, all:1, both:1, spot:1, cross:1, course:1,
      consistency:1, intro:1, structure:1, throughout:1, multiple:1, sections:1
    };
    if (extraStop) {
      for (var k in extraStop) stop[k] = 1;
    }
    var out = [];
    var parts = String(alphaStr || '').split(/\s+/);
    for (var i = 0; i < parts.length; i++) {
      var w = parts[i];
      if (w.length >= 3 && !stop[w] && out.indexOf(w) === -1) out.push(w);
    }
    return out;
  }

  function scoreHeadingMatch(headingEl, clauses) {
    var hNorm = normAlpha(headingEl.textContent || '');
    if (!hNorm) return 0;
    var hLetterM = norm(headingEl.textContent || '').match(/^([a-d])\.\s+/);
    var hLetter = hLetterM ? hLetterM[1] : '';
    var hWords = uniqueWords(hNorm);
    var best = 0;

    for (var c = 0; c < clauses.length; c++) {
      var rawClause = clauses[c];
      var clNorm = normAlpha(rawClause);
      if (clNorm.length < 3) continue;
      var clLetterM = norm(rawClause).match(/(?:^|\b)([a-d])\.\s+/);
      var clLetter = clLetterM ? clLetterM[1] : '';
      var sc = 0;

      if (hNorm === clNorm) {
        sc = 220;
      } else if (clNorm.length >= 6 && hNorm.indexOf(clNorm) !== -1) {
        sc = 150 + Math.min(40, clNorm.length);
      } else if (hNorm.length >= 6 && clNorm.indexOf(hNorm) !== -1) {
        sc = 140 + Math.min(40, hNorm.length);
      } else {
        var clWords = uniqueWords(clNorm);
        if (clWords.length > 0 && hWords.length > 0) {
          var hits = 0;
          for (var i = 0; i < clWords.length; i++) {
            if (hWords.indexOf(clWords[i]) !== -1) hits++;
          }
          if (hits > 0) {
            var ratioCl = hits / clWords.length;
            var ratioH = hits / hWords.length;
            if (hits >= 2 || (hits === 1 && clWords.length === 1 && clWords[0].length >= 5)) {
              sc = Math.round(hits * 22 + ratioCl * 65 + ratioH * 45);
            }
          }
        }
      }

      if (sc > 0 && clLetter && hLetter) {
        sc += (clLetter === hLetter) ? 45 : -35;
      }
      if (sc > 0 && /^H[34]$/.test(headingEl.tagName) && clLetter) {
        sc += 20;
      }
      if (sc > best) best = sc;
    }
    return best;
  }

  function splitLocationClauses(rawLoc) {
    var clauses = [];
    var s = String(rawLoc || '').trim();
    if (!s) return clauses;
    clauses.push(s);
    var parenMatches = s.match(/\(([^)]+)\)/g) || [];
    var withoutParens = s.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    if (withoutParens && clauses.indexOf(withoutParens) === -1) clauses.push(withoutParens);
    for (var i = 0; i < parenMatches.length; i++) {
      var inner = parenMatches[i].slice(1, -1).trim();
      if (inner) {
        clauses.push(inner);
        var innerParts = inner.split(/\s+(?:and|vs\.?|versus)\s+|,\s*/i);
        for (var j = 0; j < innerParts.length; j++) {
          var ip = innerParts[j].trim();
          if (ip.length >= 4) clauses.push(ip);
        }
      }
    }
    var outerParts = withoutParens.split(/\s+(?:vs\.?|versus)\s+|,\s*/i);
    for (var k = 0; k < outerParts.length; k++) {
      var op = outerParts[k].trim();
      if (op.length >= 4 && clauses.indexOf(op) === -1) clauses.push(op);
    }
    return clauses;
  }

  function findQuotedTextInNodes(scopeNodes, phraseList, locAlpha) {
    if (!phraseList || phraseList.length === 0) return null;
    var leafSel = 'h1,h2,h3,h4,h5,p,li,summary,td,th,dt,dd,figcaption,blockquote,pre,code,button,.summary-pill-text,.faq-a,.faq-q,.callout-body,.progressive-step-title,.progressive-step-text,.objective-text,.principle-def,.scenario-prompt-text,.diagram-subtitle,.interactive-widget-instruction';
    var leafCands = queryInNodes(scopeNodes, leafSel);
    var best = null;
    var bestScore = 0;
    var wantsHeading = /\bheading\b/.test(locAlpha);

    for (var pIdx = 0; pIdx < phraseList.length; pIdx++) {
      var pq = norm(phraseList[pIdx]);
      var pqAlpha = normAlpha(phraseList[pIdx]);
      if (pq.length < 3) continue;
      for (var i = 0; i < leafCands.length; i++) {
        var el = leafCands[i];
        var txt = norm(el.textContent || '');
        if (!txt || txt.length > 2600) continue;
        var hit = (txt.indexOf(pq) !== -1) || (pqAlpha.length >= 4 && normAlpha(txt).indexOf(pqAlpha) !== -1);
        if (!hit) continue;
        var sc = 200 + Math.min(80, pq.length * 2) - Math.min(80, Math.floor(txt.length / 25));
        if (wantsHeading && /^(H1|H2|H3|H4|SUMMARY)$/.test(el.tagName)) sc += 35;
        if (sc > bestScore) {
          bestScore = sc;
          best = el;
        }
      }
    }
    if (best) return best;

    // Also inspect SVG text inside diagram containers within scope
    var diagrams = queryInNodes(scopeNodes, '.diagram-container, .sequence-diagram-card, figure');
    for (var p2 = 0; p2 < phraseList.length; p2++) {
      var pq2 = norm(phraseList[p2]);
      var pq2Alpha = normAlpha(phraseList[p2]);
      if (pq2.length < 3) continue;
      for (var di = 0; di < diagrams.length; di++) {
        var dtxt = norm(mediaMetaText(diagrams[di]));
        if (!dtxt) continue;
        if (dtxt.indexOf(pq2) !== -1 || (pq2Alpha.length >= 4 && normAlpha(dtxt).indexOf(pq2Alpha) !== -1)) {
          return diagrams[di];
        }
      }
    }
    return null;
  }

  function findQuotedMediaInNodes(scopeNodes, phraseList, isMediaLoc) {
    if (!phraseList || phraseList.length === 0) return null;
    var mediaCands = queryInNodes(scopeNodes, 'figure.spot-illustration, figure, .diagram-container, .sequence-diagram-card, .labeled-graphic-widget, img[alt], svg[aria-label]');
    var best = null;
    var bestScore = 0;
    for (var pIdx = 0; pIdx < phraseList.length; pIdx++) {
      var pq = norm(phraseList[pIdx]);
      var pqAlpha = normAlpha(phraseList[pIdx]);
      if (pq.length < 3) continue;
      for (var mi = 0; mi < mediaCands.length; mi++) {
        var mel = mediaCands[mi];
        var mtxt = norm(mediaMetaText(mel));
        if (!mtxt) continue;
        if (mtxt.indexOf(pq) !== -1 || (pqAlpha.length >= 4 && normAlpha(mtxt).indexOf(pqAlpha) !== -1)) {
          var mtarget = mediaTargetFor(mel);
          var msc = 220 + Math.min(80, pq.length * 2) + (isMediaLoc ? 50 : 0);
          if (msc > bestScore) {
            bestScore = msc;
            best = mtarget;
          }
        }
      }
    }
    return best;
  }

  window.addEventListener('message', function(ev) {
    var d = ev && ev.data;
    if (!d || d.type !== 'crh-peer-highlight') return;

    var rawLoc = String(d.location || d.query || '').trim();
    var locNorm = norm(rawLoc);
    var locAlpha = normAlpha(rawLoc);
    var category = norm(d.category || '');
    var subCategory = norm(d.subCategory || '');
    var issueQuotes = Array.isArray(d.issueQuotes) ? d.issueQuotes : [];
    var solutionQuotes = Array.isArray(d.solutionQuotes) ? d.solutionQuotes : [];
    var allQuotes = Array.isArray(d.quotedPhrases) ? d.quotedPhrases : issueQuotes.concat(solutionQuotes);
    var primaryQuotes = issueQuotes.length > 0 ? issueQuotes : allQuotes;
    var secondaryQuotes = issueQuotes.length > 0 ? solutionQuotes : [];

    var sectionNum = typeof d.sectionNum === 'number' ? d.sectionNum : null;
    if (sectionNum === null) {
      var sm = locAlpha.match(/\bsection\s+(\d+)\b/);
      if (sm) sectionNum = parseInt(sm[1], 10);
    }

    var root = document.querySelector('main') || document.body;
    var sections = getContentSections();
    var targetSection = (sectionNum && sectionNum >= 1 && sectionNum <= sections.length) ? sections[sectionNum - 1] : null;

    var firstLocClause = normAlpha(rawLoc.split(',')[0] || rawLoc);
    var isMediaLoc = (
      category === 'images' ||
      subCategory === 'alt text' ||
      /\b(diagrams?|illustrations?|figures?|visuals?|graphics?|images?|alt\s+text|flowchart|sequence\s+diagram)\b/.test(firstLocClause)
    );

    var isGenericLoc = (
      !locAlpha ||
      /^(multiple\s+sections?|throughout(\s+the\s+lesson)?|overall\s+lesson\s+structure|general|section\s+transitions?|page\s+section\s+order|headings\s+prose\s+and\s+interactive\s+cards)$/.test(locAlpha) ||
      /^throughout\s+the\s+lesson\b/.test(locAlpha) ||
      /^course\s+map\b/.test(locAlpha)
    );

    // -----------------------------------------------------------------------
    // Step 1: Resolve locationScope FIRST (never let random text hijack section)
    // -----------------------------------------------------------------------
    var scopeNodes = null;
    var scopeAnchor = null;
    var scopeTier = '';

    if (!isGenericLoc) {
      // 1a. Explicit high-precision CLS landmarks
      var mRef = locNorm.match(/\breference\s*\[?(\d+)\]?/);
      if (mRef) {
        var refEl = document.getElementById('cite_note-' + mRef[1]);
        if (refEl && !isExcluded(refEl)) {
          scopeNodes = [refEl];
          scopeAnchor = refEl;
          scopeTier = 'landmark';
        }
      }

      if (!scopeAnchor && /\b(offer\s+your\s+own\s+pro\s+tip|pro\s+tip\s+dialog)\b/.test(locAlpha)) {
        var ptEl = root.querySelector('.community-protip-box, .community-protip-cta, .protip-cta-btn, [id*="protip" i], [class*="community-protip"]');
        if (ptEl && !isExcluded(ptEl)) {
          scopeNodes = [ptEl];
          scopeAnchor = ptEl;
          scopeTier = 'landmark';
        }
      }

      if (!scopeAnchor && /^faqs?\b/.test(locAlpha)) {
        var allFaqs = Array.prototype.slice.call(root.querySelectorAll('.faq-card')).filter(function(el) { return !isExcluded(el); });
        if (allFaqs.length > 0) {
          var mFaqN = locAlpha.match(/\bfaq\s+(\d+)\b/);
          var faqPick = (mFaqN && allFaqs[parseInt(mFaqN[1], 10) - 1]) ? allFaqs[parseInt(mFaqN[1], 10) - 1] : allFaqs[0];
          scopeNodes = mFaqN ? [faqPick] : allFaqs;
          scopeAnchor = faqPick;
          scopeTier = 'landmark';
        }
      }

      if (!scopeAnchor && /\b(put\s+it\s+into\s+practice|put\s+it\s+together|training\s+scenario|practice\s+scenario)\b/.test(locAlpha)) {
        var scenSec = root.querySelector('.training-scenario-section, #scenario-with-without, .scenario-card');
        if (scenSec && !isExcluded(scenSec)) {
          if (/\bwhat\s+the\s+agent\s+receives\b/.test(locAlpha)) {
            var pCall = scenSec.querySelector('.scenario-prompt-callout');
            if (pCall && !isExcluded(pCall)) {
              scopeNodes = [pCall];
              scopeAnchor = pCall;
              scopeTier = 'landmark';
            }
          }
          if (!scopeAnchor) {
            scopeNodes = [scenSec];
            var prevFigS = scenSec.previousElementSibling;
            if (isMediaLoc && prevFigS && prevFigS.tagName === 'FIGURE' && !scenSec.querySelector('figure')) {
              scopeNodes.push(prevFigS);
            }
            scopeAnchor = scenSec;
            scopeTier = 'landmark';
          }
        }
      }

      if (!scopeAnchor && /^(learning\s+objectives?|learning\s+outcomes?)\b/.test(locAlpha)) {
        var loSec = root.querySelector('#learning-objectives, #learning-outcomes, .objectives-section, .objectives-collapsible');
        if (loSec && !isExcluded(loSec)) {
          var mObj = locAlpha.match(/\b(?:objective|outcome)\s+(\d+)\b/);
          if (mObj) {
            var objCards = loSec.querySelectorAll('.objective-card');
            var objIdx = parseInt(mObj[1], 10) - 1;
            if (objCards[objIdx] && !isExcluded(objCards[objIdx])) {
              scopeNodes = [objCards[objIdx]];
              scopeAnchor = objCards[objIdx];
              scopeTier = 'landmark';
            }
          }
          if (!scopeAnchor) {
            scopeNodes = [loSec];
            scopeAnchor = loSec;
            scopeTier = 'landmark';
          }
        }
      }

      if (!scopeAnchor && /^(to\s+know\s+before\s+you\s+begin|before\s+you\s+begin|prerequisites?)\b/.test(locAlpha)) {
        var preSec = root.querySelector('#to-know-before-you-begin, .prerequisites-collapsible, .first-principles-card');
        if (preSec && !isExcluded(preSec)) {
          var mPre = locAlpha.match(/\b(?:item|concept)\s+(\d+)\b/);
          if (mPre) {
            var pItems = preSec.querySelectorAll('.principle-item');
            var pIdx = parseInt(mPre[1], 10) - 1;
            if (pItems[pIdx] && !isExcluded(pItems[pIdx])) {
              scopeNodes = [pItems[pIdx]];
              scopeAnchor = pItems[pIdx];
              scopeTier = 'landmark';
            }
          }
          if (!scopeAnchor) {
            scopeNodes = [preSec];
            scopeAnchor = preSec;
            scopeTier = 'landmark';
          }
        }
      }

      if (!scopeAnchor && /^apply\s+what\s+you\s+learned\b/.test(locAlpha)) {
        var appSec = root.querySelector('#apply-what-you-learned');
        if (appSec && !isExcluded(appSec)) {
          var mApp = locAlpha.match(/\bitem\s+(\d+)\b/);
          if (mApp) {
            var aItems = appSec.querySelectorAll('.principle-item, li');
            var aIdx = parseInt(mApp[1], 10) - 1;
            if (aItems[aIdx] && !isExcluded(aItems[aIdx])) {
              scopeNodes = [aItems[aIdx]];
              scopeAnchor = aItems[aIdx];
              scopeTier = 'landmark';
            }
          }
          if (!scopeAnchor) {
            scopeNodes = [appSec];
            scopeAnchor = appSec;
            scopeTier = 'landmark';
          }
        }
      }

      if (!scopeAnchor && /^(overview|introduction|intro|lesson\s+opening|lesson\s+title)\b/.test(locAlpha) && !/\band\b/.test(locAlpha.split('(')[0])) {
        var heroSec = root.querySelector('#overview, .lesson-hero');
        if (heroSec && !isExcluded(heroSec)) {
          if (/^lesson\s+title\b/.test(locAlpha)) {
            var h1El = heroSec.querySelector('h1') || root.querySelector('h1');
            if (h1El) { scopeNodes = [h1El]; scopeAnchor = h1El; scopeTier = 'landmark'; }
          } else {
            var mPara = locAlpha.match(/\bparagraph\s+(\d+)\b/);
            var mBul = locAlpha.match(/\bbullet\s+(\d+)\b/);
            if (mPara) {
              var ps = heroSec.querySelectorAll('p');
              var pi = parseInt(mPara[1], 10) - 1;
              if (ps[pi] && !isExcluded(ps[pi])) { scopeNodes = [ps[pi]]; scopeAnchor = ps[pi]; scopeTier = 'landmark'; }
            } else if (mBul) {
              var lis = heroSec.querySelectorAll('li');
              var liIdx = parseInt(mBul[1], 10) - 1;
              if (lis[liIdx] && !isExcluded(lis[liIdx])) { scopeNodes = [lis[liIdx]]; scopeAnchor = lis[liIdx]; scopeTier = 'landmark'; }
            }
            if (!scopeAnchor) { scopeNodes = [heroSec]; scopeAnchor = heroSec; scopeTier = 'landmark'; }
          }
        }
      }

      if (!scopeAnchor && /^summary\b/.test(locAlpha)) {
        var sumSec = root.querySelector('#summary-takeaways, .summary-card');
        if (sumSec && !isExcluded(sumSec)) {
          var mTak = locAlpha.match(/\btakeaway\s+(\d+)\b/);
          if (mTak) {
            var tItems = sumSec.querySelectorAll('.summary-pill, .takeaway-item, li');
            var tIdx = parseInt(mTak[1], 10) - 1;
            if (tItems[tIdx] && !isExcluded(tItems[tIdx])) { scopeNodes = [tItems[tIdx]]; scopeAnchor = tItems[tIdx]; scopeTier = 'landmark'; }
          }
          if (!scopeAnchor) { scopeNodes = [sumSec]; scopeAnchor = sumSec; scopeTier = 'landmark'; }
        }
      }

      if (!scopeAnchor && /^references\b/.test(locAlpha) && !/sequence\s+diagram/.test(locAlpha)) {
        var refsSec = root.querySelector('#references, .references-section');
        if (refsSec && !isExcluded(refsSec)) { scopeNodes = [refsSec]; scopeAnchor = refsSec; scopeTier = 'landmark'; }
      }

      if (!scopeAnchor && /^code\s+walkthrough\b/.test(locAlpha)) {
        var codeSec = root.querySelector('#production-code-implementation');
        if (codeSec && !isExcluded(codeSec)) {
          scopeNodes = [codeSec];
          scopeAnchor = codeSec.querySelector('.code-container') || codeSec;
          scopeTier = 'landmark';
        }
      }

      if (!scopeAnchor && /\barchitecture\s+detail\s+cards?\b/.test(locAlpha)) {
        var archCard = root.querySelector('#warranty-agents-flashcards, .decomp-detail-card, #decompCardDesc');
        if (archCard && !isExcluded(archCard)) {
          scopeNodes = [archCard];
          scopeAnchor = archCard;
          scopeTier = 'landmark';
        }
      }

      // 1b. Match explicit heading / subsection title in location
      if (!scopeAnchor) {
        var clauses = splitLocationClauses(rawLoc);
        var headings = Array.prototype.slice.call(
          root.querySelectorAll('h1, h2, h3, h4, .section-title, .collapsible-card-title')
        ).filter(function(el) { return !isExcluded(el); });

        var bestH = null;
        var bestHScore = 0;
        for (var hi = 0; hi < headings.length; hi++) {
          var hEl = headings[hi];
          var hs = scoreHeadingMatch(hEl, clauses);
          if (hs > bestHScore) {
            bestHScore = hs;
            bestH = hEl;
          }
        }

        if (bestH && bestHScore >= 65) {
          if (/^H[34]$/.test(bestH.tagName)) {
            scopeNodes = getSubsectionNodes(bestH);
            scopeAnchor = bestH;
            scopeTier = 'subsection';
          } else {
            var parentSec = bestH.closest('section');
            if (parentSec) {
              scopeNodes = [parentSec];
              var prevFig = parentSec.previousElementSibling;
              if (isMediaLoc && prevFig && prevFig.tagName === 'FIGURE') {
                scopeNodes.push(prevFig);
              }
              scopeAnchor = /\bheading\b/.test(locAlpha) ? bestH : parentSec;
            } else {
              scopeNodes = [bestH];
              scopeAnchor = bestH;
            }
            scopeTier = 'section_heading';
          }
        }
      }

      // 1c. Secondary landmarks (comparison board, recap, step-through, numbered section)
      if (!scopeAnchor && /\bcomparison\b/.test(locAlpha)) {
        var compEl = (targetSection || root).querySelector('.product-comp-board, .comparison-board, .comparison-grid, #roadmap-fixes-table, [class*="comparison"]');
        if (compEl && !isExcluded(compEl)) { scopeNodes = [compEl]; scopeAnchor = compEl; scopeTier = 'landmark'; }
      }
      if (!scopeAnchor && /\b(step\s+through|progressive|stepper|python\s+rules\s+stepper)\b/.test(locAlpha)) {
        var stEl = (targetSection || root).querySelector('.progressive-steps-card, #shopper-journey-steps');
        if (stEl && !isExcluded(stEl)) { scopeNodes = [stEl]; scopeAnchor = stEl; scopeTier = 'landmark'; }
      }
      if (!scopeAnchor && targetSection) {
        scopeNodes = [targetSection];
        var prevFigT = targetSection.previousElementSibling;
        if (isMediaLoc && prevFigT && prevFigT.tagName === 'FIGURE') scopeNodes.push(prevFigT);
        scopeAnchor = /\bheading\b/.test(locAlpha) ? (targetSection.querySelector('h2, h3, .stage-section-header') || targetSection) : targetSection;
        scopeTier = 'section_index';
      }
    }

    // Refine inside resolved scope for explicit sub-targets (filename, tab, table, step/stage N)
    if (scopeNodes && scopeNodes.length > 0) {
      var mFile = rawLoc.match(/\b([a-z0-9_/-]+\.(?:py|json|ya?ml|sh|txt))\b/i);
      if (mFile) {
        var fKey = norm(mFile[1]);
        var codeBlocks = queryInNodes(scopeNodes, '.code-container, pre');
        for (var cb = 0; cb < codeBlocks.length; cb++) {
          if (norm(codeBlocks[cb].textContent || '').indexOf(fKey) !== -1) {
            scopeNodes = [codeBlocks[cb]];
            scopeAnchor = codeBlocks[cb];
            break;
          }
        }
      }
      var mTab = rawLoc.match(/\(([^)]+?)\s+tab\)/i);
      if (mTab) {
        var tabKey = normAlpha(mTab[1]);
        var tabBtns = queryInNodes(scopeNodes, '[role="tab"], .lesson-tab-btn, button');
        for (var tb = 0; tb < tabBtns.length; tb++) {
          if (normAlpha(tabBtns[tb].textContent || '').indexOf(tabKey) !== -1) {
            scopeAnchor = tabBtns[tb];
            var ctrlId = tabBtns[tb].getAttribute('aria-controls');
            var panelEl = ctrlId ? document.getElementById(ctrlId) : null;
            scopeNodes = panelEl ? [tabBtns[tb], panelEl] : [tabBtns[tb]];
            break;
          }
        }
      }
      if (/\btable\b/.test(locAlpha)) {
        var tbls = queryInNodes(scopeNodes, 'table');
        if (tbls.length > 0) {
          scopeNodes = [tbls[0]];
          scopeAnchor = tbls[0];
        }
      }
      var mStepN = locAlpha.match(/\b(?:step|stage)\s+(\d+)\b/);
      if (mStepN) {
        var stepItems = queryInNodes(scopeNodes, '.progressive-step-item');
        var sIdx = parseInt(mStepN[1], 10) - 1;
        if (stepItems[sIdx]) {
          scopeNodes = [stepItems[sIdx]];
          scopeAnchor = stepItems[sIdx];
        }
      }
      if (/\b(diagram|flowchart|sequence\s+diagram)\b/.test(locAlpha)) {
        var diagInScope = queryInNodes(scopeNodes, '.diagram-container, .sequence-diagram-card, .labeled-graphic-widget');
        if (diagInScope.length > 0) {
          scopeNodes = [diagInScope[0]];
          scopeAnchor = diagInScope[0];
        }
      }
    }

    // -----------------------------------------------------------------------
    // Step 2: Match target element cleanly (media-isolated & scope-respecting)
    // -----------------------------------------------------------------------
    var best = null;
    var matchedTier = '';

    if (isMediaLoc) {
      var mediaScopeNodes = scopeNodes || [root];
      // 2a. Quoted phrase against media metadata/SVG inside scope
      best = findQuotedMediaInNodes(mediaScopeNodes, primaryQuotes, true) ||
             findQuotedMediaInNodes(mediaScopeNodes, secondaryQuotes, true);
      if (best) {
        matchedTier = 'quoted_media';
      } else {
        // 2b. Context-scored figure/diagram inside scope (fallback to root if scope had none)
        var figs = queryInNodes(mediaScopeNodes, 'figure.spot-illustration, .diagram-container, .sequence-diagram-card, .labeled-graphic-widget, figure');
        var forceMediaFallback = (category === 'images' || subCategory === 'alt text' || /\b(illustrations?|figures?|images?|diagrams?|flowchart|sequence\s+diagram)\b/.test(firstLocClause));
        if (figs.length === 0 && (forceMediaFallback || !scopeAnchor) && mediaScopeNodes[0] !== root) {
          figs = queryInNodes([root], 'figure.spot-illustration, .diagram-container, .sequence-diagram-card, .labeled-graphic-widget, figure');
        }
        if (figs.length > 0) {
          var mWords = uniqueWords(locAlpha, { diagram:1, diagrams:1, illustration:1, illustrations:1, figure:1, figures:1, visual:1, visuals:1, graphic:1, graphics:1, image:1, images:1, alt:1, top:1, middle:1, bottom:1, spot:1, remaining:1, five:1, six:1, seven:1, other:1, section:1 });
          var bestFScore = 0;
          var bestByWords = null;
          for (var fi = 0; fi < figs.length; fi++) {
            var fg = figs[fi];
            var fctx = figureContextText(fg);
            var fsc = 0;
            for (var mw = 0; mw < mWords.length; mw++) {
              if (fctx.indexOf(mWords[mw]) !== -1) fsc += 25;
            }
            if (/\b(scenario|practice|together)\b/.test(locAlpha) && fg.closest('.scenario-card, #scenario-with-without, .training-scenario-section')) fsc += 40;
            if (/\b(diagram|flowchart|sequence)\b/.test(locAlpha) && (fg.classList.contains('diagram-container') || fg.classList.contains('sequence-diagram-card'))) fsc += 35;
            if (fsc > bestFScore) {
              bestFScore = fsc;
              bestByWords = fg;
            }
          }
          if (bestByWords && bestFScore > 0) {
            best = bestByWords;
            matchedTier = 'media_context';
          } else if (/\bbottom\b/.test(locAlpha)) {
            best = figs[figs.length - 1];
            matchedTier = 'media_context';
          } else if (/\bmiddle\b/.test(locAlpha) && figs.length >= 2) {
            best = figs[Math.floor((figs.length - 1) / 2)];
            matchedTier = 'media_context';
          } else {
            best = figs[0];
            matchedTier = 'landmark';
          }
        }
      }
      if (!best && scopeAnchor) {
        best = scopeAnchor;
        matchedTier = scopeTier || 'landmark';
      }
    } else if (scopeNodes && scopeNodes.length > 0) {
      // Non-media with resolved locationScope: refine INSIDE scope first, NEVER jump outside scope!
      best = findQuotedTextInNodes(scopeNodes, primaryQuotes, locAlpha) ||
             findQuotedTextInNodes(scopeNodes, secondaryQuotes, locAlpha);
      if (best) {
        matchedTier = 'scoped_quoted_text';
      } else {
        best = scopeAnchor || scopeNodes[0];
        matchedTier = scopeTier || 'landmark';
      }
    } else {
      // Generic / page-wide location: search text globally (NEVER let media alt hijack!)
      best = findQuotedTextInNodes([root], primaryQuotes, locAlpha) ||
             findQuotedTextInNodes([root], secondaryQuotes, locAlpha);
      if (best) {
        matchedTier = 'quoted_text';
      } else if (/^section\s+transitions?$/.test(locAlpha)) {
        var firstSec = sections[0];
        if (firstSec) {
          var secPs = firstSec.querySelectorAll('p');
          best = secPs.length > 0 ? secPs[secPs.length - 1] : firstSec;
          matchedTier = 'landmark';
        }
      } else if (locAlpha) {
        // Weighted keyword fallback across headings and concise elements
        var words = uniqueWords(locAlpha);
        var cands = queryInNodes([root], 'h1,h2,h3,h4,summary,article,pre,table,p,li');
        var bestKScore = 0;
        for (var ki = 0; ki < cands.length; ki++) {
          var cel = cands[ki];
          var ct = normAlpha(cel.textContent || '');
          if (!ct || ct.length > 2200) continue;
          var ks = 0;
          if (locAlpha.length >= 4 && ct.indexOf(locAlpha) !== -1) ks += 100;
          for (var wi = 0; wi < words.length; wi++) {
            if (ct.indexOf(words[wi]) !== -1) ks += 14;
          }
          if (ks > 0 && /^(H1|H2|H3|H4|SUMMARY)$/.test(cel.tagName)) ks += 20;
          if (ks > bestKScore) {
            bestKScore = ks;
            best = cel;
            matchedTier = 'keyword';
          }
        }
        if (bestKScore < 14) best = null;
      }
      if (!best) {
        var heroFallback = root.querySelector('.lesson-hero, h1');
        if (heroFallback && !isExcluded(heroFallback)) {
          best = heroFallback;
          matchedTier = 'overview_fallback';
        }
      }
    }

    var snippet = '';
    if (best) {
      highlightElement(best);
      var bestTxt = String(best.textContent || '').replace(/\s+/g, ' ').trim();
      if (!bestTxt) {
        var bImg = best.tagName === 'IMG' ? best : best.querySelector('img');
        if (bImg) bestTxt = bImg.getAttribute('alt') || bImg.getAttribute('src') || '';
      }
      snippet = bestTxt.slice(0, 70);
    }

    try {
      window.parent.postMessage({
        type: 'crh-peer-highlight-result',
        found: Boolean(best),
        tier: matchedTier,
        location: rawLoc,
        snippet: snippet,
        findingId: d.findingId || ''
      }, window.location.origin);
    } catch (_) {}
  });

  try {
    window.parent.postMessage({
      type: 'crh-peer-bridge-ready',
      pathname: window.location.pathname
    }, window.location.origin);
  } catch (_) {}
})();</script>"""
                if "</body>" in html_text.lower():
                    idx = html_text.lower().rfind("</body>")
                    html_text = html_text[:idx] + bridge + html_text[idx:]
                else:
                    html_text += bridge
                data_bytes = html_text.encode("utf-8")
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(data_bytes)))
                self.send_header("Cache-Control", "no-store, must-revalidate")
                self.end_headers()
                if self.command != "HEAD":
                    self.wfile.write(data_bytes)
                return
            self.send_file(target, no_cache=True)
            return

        if clean_path == "/api/jetski-guide/markdown":
            if not JETSKI_GUIDE_MD_FILE.is_file():
                self.send_error(HTTPStatus.NOT_FOUND, "Guide Markdown file not found")
                return
            data = JETSKI_GUIDE_MD_FILE.read_bytes()
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/markdown; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store, must-revalidate")
            self.end_headers()
            self.wfile.write(data)
            return

        if clean_path == "/api/jetski-guide/categories":
            if not self._require_sidecar_token():
                return
            cats: list[dict[str, Any]] | None = None
            if JETSKI_GUIDE_CATEGORIES_FILE.is_file():
                try:
                    raw_obj = json.loads(JETSKI_GUIDE_CATEGORIES_FILE.read_text(encoding="utf-8"))
                    if isinstance(raw_obj, dict) and isinstance(raw_obj.get("categories"), list):
                        cats = raw_obj["categories"]
                except (OSError, json.JSONDecodeError):
                    cats = None
            self.send_json({"ok": True, "categories": cats})
            return

        if clean_path.startswith("/static/"):
            rel = [p for p in clean_path[len("/static/"):].split("/") if p]
            target = safe_resolve(WEB_DIR, rel)
            if target is None:
                self.send_error(HTTPStatus.FORBIDDEN, "Forbidden")
                return
            self.send_file(target, no_cache=True)
            return

        m_page_mtime = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/page-mtime", clean_path)
        if m_page_mtime:
            course_code = m_page_mtime.group(1)
            params = urllib.parse.parse_qs(parsed.query)
            req_file = (params.get("file") or [""])[0].strip()
            course_dir, target_html, err, status = self.resolve_html_target(course_code, req_file)
            if err or course_dir is None or target_html is None:
                self.send_json({"ok": False, "error": err or "HTML page not found"}, status=status)
                return
            try:
                st = target_html.stat()
            except OSError as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.NOT_FOUND)
                return
            self.send_json(
                {
                    "ok": True,
                    "course_code": course_code,
                    "filename": target_html.name,
                    "mtime": st.st_mtime,
                    "size": st.st_size,
                    "active_desk_path": str(self.repo_dir),
                }
            )
            return

        m_gcmp_info = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/git-compare/info", clean_path)
        if m_gcmp_info:
            course_code = m_gcmp_info.group(1)
            params = urllib.parse.parse_qs(parsed.query)
            req_file = (params.get("file") or [""])[0].strip()
            req_ref = (params.get("ref") or [""])[0].strip().lower()
            course_dir, target_html, err, status = self.resolve_html_target(course_code, req_file)
            if err or course_dir is None or target_html is None:
                self.send_json({"error": err or "HTML page not found"}, status=status)
                return
            try:
                rel_posix = target_html.relative_to(self.repo_dir).as_posix()
            except ValueError:
                self.send_json({"error": "File is outside repository"}, status=HTTPStatus.BAD_REQUEST)
                return

            refs = discover_git_compare_refs(self.repo_dir)
            if not refs:
                self.send_json({"error": "No Git baseline refs available in this repository"}, status=HTTPStatus.BAD_REQUEST)
                return
            chosen = next((r for r in refs if r["id"] == req_ref), refs[0])
            blob = read_git_blob(self.repo_dir, chosen["git_ref"], rel_posix)
            exists_in_ref = blob is not None
            has_diff = False
            added_lines = 0
            removed_lines = 0
            if blob is not None:
                try:
                    local_bytes = target_html.read_bytes()
                    has_diff = hashlib.sha256(blob).digest() != hashlib.sha256(local_bytes).digest()
                except OSError:
                    has_diff = True
                if has_diff:
                    ns_proc = subprocess.run(
                        ["git", "-C", str(self.repo_dir), "diff", "--numstat", chosen["git_ref"], "--", rel_posix],
                        capture_output=True,
                        text=True,
                        timeout=10,
                        check=False,
                    )
                    first_line = (ns_proc.stdout or "").splitlines()
                    if first_line:
                        cols = first_line[0].split("\t")
                        if len(cols) >= 2 and cols[0].isdigit() and cols[1].isdigit():
                            added_lines = int(cols[0])
                            removed_lines = int(cols[1])

            try:
                local_mtime = target_html.stat().st_mtime
            except OSError:
                local_mtime = 0.0

            self.send_json(
                {
                    "ok": True,
                    "course_code": course_code,
                    "filename": target_html.name,
                    "rel_path": rel_posix,
                    "refs": refs,
                    "active_ref": chosen["id"],
                    "active_ref_info": chosen,
                    "exists_in_ref": exists_in_ref,
                    "has_diff": has_diff,
                    "added_lines": added_lines,
                    "removed_lines": removed_lines,
                    "local_mtime": local_mtime,
                    "active_desk_path": str(self.repo_dir),
                    "preview_url": f"/git-preview/{chosen['id']}/{urllib.parse.quote(rel_posix, safe='/')}",
                }
            )
            return

        m_git_prev = re.fullmatch(r"/git-preview/(upstream|head|main)/(course_content/.+)", clean_path)
        if m_git_prev:
            ref_id = m_git_prev.group(1)
            rel_posix = m_git_prev.group(2)
            refs = discover_git_compare_refs(self.repo_dir)
            chosen = next((r for r in refs if r["id"] == ref_id), None)
            if chosen is None:
                self.send_error(HTTPStatus.NOT_FOUND, "Git baseline not found")
                return
            blob = read_git_blob(self.repo_dir, chosen["git_ref"], rel_posix)
            if blob is None:
                # For non-HTML static assets (shared icons/images), allow safe local fallback
                if not rel_posix.lower().endswith(".html"):
                    rel_parts = [p for p in rel_posix[len("course_content/"):].split("/") if p]
                    fallback = safe_resolve(self.repo_dir / "course_content", rel_parts)
                    if fallback is not None and fallback.is_file():
                        self.send_file(fallback, no_cache=True)
                        return
                self.send_error(HTTPStatus.NOT_FOUND, "File does not exist in this Git version")
                return
            ctype, _ = mimetypes.guess_type(rel_posix)
            if not ctype:
                ctype = "application/octet-stream"
            if ctype.startswith("text/") or ctype in ("application/javascript", "application/json", "image/svg+xml"):
                ctype = f"{ctype}; charset=utf-8"
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(blob)))
            self.send_header("Cache-Control", "no-store, must-revalidate")
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(blob)
            return

        if clean_path.startswith("/course_content/"):
            rel = [p for p in clean_path[len("/course_content/"):].split("/") if p]
            target = safe_resolve(self.repo_dir / "course_content", rel)
            if target is None:
                self.send_error(HTTPStatus.FORBIDDEN, "Forbidden")
                return
            self.send_file(target, no_cache=True)
            return

        self.send_error(HTTPStatus.NOT_FOUND, "Not found")

    def do_PUT(self) -> None:
        if not self._require_sidecar_token():
            return
        parsed = urllib.parse.urlsplit(self.path)
        clean_path = posixpath.normpath(urllib.parse.unquote(parsed.path))

        if clean_path == "/api/component-catalog/draft/source":
            body, body_err, body_status = self.read_json_body(MAX_SAVE_BYTES)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            html_content = body.get("html")
            if not isinstance(html_content, str) or not html_content.strip():
                self.send_json({"error": "Missing HTML content string"}, status=HTTPStatus.BAD_REQUEST)
                return
            base_ref, base_sha = _resolve_catalog_base_ref(self.repo_dir)
            CATALOG_PROPOSAL_DRAFT_FILE.parent.mkdir(parents=True, exist_ok=True)
            with get_file_lock(CATALOG_PROPOSAL_DRAFT_FILE):
                tmp = CATALOG_PROPOSAL_DRAFT_FILE.with_suffix(".html.tmp")
                tmp.write_text(html_content, encoding="utf-8")
                tmp.replace(CATALOG_PROPOSAL_DRAFT_FILE)
            meta = _load_catalog_draft_meta()
            meta["base_ref"] = base_ref
            if not meta.get("base_sha"):
                meta["base_sha"] = base_sha
            meta["updated_at"] = dt.datetime.now(tz=dt.timezone.utc).isoformat()
            _save_catalog_draft_meta(meta)
            self.send_json(_get_catalog_draft_status(self.repo_dir))
            return

        if clean_path == "/api/jetski-guide/categories":
            body, body_err, body_status = self.read_json_body(262144)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            raw_cats = body.get("categories")
            if not isinstance(raw_cats, list) or not raw_cats or len(raw_cats) > 50:
                self.send_json(
                    {"error": "Provide between 1 and 50 categories."},
                    status=HTTPStatus.BAD_REQUEST,
                )
                return
            cleaned: list[dict[str, Any]] = []
            for entry in raw_cats:
                if not isinstance(entry, dict):
                    continue
                cid = str(entry.get("id") or "").strip()[:80]
                cname = str(entry.get("name") or "").strip()[:120]
                if not cid or not cname:
                    continue
                item: dict[str, Any] = {
                    "id": cid,
                    "name": cname,
                    "summary": str(entry.get("summary") or "").strip()[:400],
                    "setupMode": str(entry.get("setupMode") or "platform").strip()[:32],
                    "setupAdvice": str(entry.get("setupAdvice") or "").strip()[:1000],
                    "skills": [str(s).strip()[:80] for s in (entry.get("skills") or []) if str(s).strip()][:20],
                    "commands": [str(c).strip()[:40] for c in (entry.get("commands") or []) if str(c).strip()][:12],
                    "prompts": [str(p).strip()[:1200] for p in (entry.get("prompts") or []) if str(p).strip()][:10],
                    "tips": [str(t).strip()[:500] for t in (entry.get("tips") or []) if str(t).strip()][:10],
                }
                if isinstance(entry.get("platformSkills"), dict):
                    item["platformSkills"] = {
                        str(k).strip()[:32]: [str(s).strip()[:80] for s in v if str(s).strip()][:20]
                        for k, v in entry["platformSkills"].items()
                        if isinstance(v, list)
                    }
                if isinstance(entry.get("platformPrompts"), dict):
                    item["platformPrompts"] = {
                        str(k).strip()[:32]: [str(p).strip()[:1200] for p in v if str(p).strip()][:10]
                        for k, v in entry["platformPrompts"].items()
                        if isinstance(v, list)
                    }
                cleaned.append(item)
            if not cleaned:
                self.send_json({"error": "No valid categories provided."}, status=HTTPStatus.BAD_REQUEST)
                return
            JETSKI_GUIDE_CATEGORIES_FILE.parent.mkdir(parents=True, exist_ok=True)
            payload_out = {
                "updated_at": dt.datetime.now(dt.timezone.utc).isoformat(),
                "categories": cleaned,
            }
            with get_file_lock(JETSKI_GUIDE_CATEGORIES_FILE):
                tmp_path = JETSKI_GUIDE_CATEGORIES_FILE.with_suffix(".json.tmp")
                tmp_path.write_text(json.dumps(payload_out, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
                tmp_path.replace(JETSKI_GUIDE_CATEGORIES_FILE)
            self.send_json({"ok": True, "count": len(cleaned), "categories": cleaned})
            return

        m_md = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/markdown", clean_path)
        if m_md:
            course_code = m_md.group(1)
            body, body_err, body_status = self.read_json_body(MAX_SAVE_BYTES)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return

            req_file = str(body.get("file") or "").strip()
            content = body.get("content")
            if not isinstance(content, str):
                self.send_json({"error": "Missing Markdown content string"}, status=HTTPStatus.BAD_REQUEST)
                return
            expected_sha = str(body.get("expected_sha256") or "").strip()
            force_save = bool(body.get("force", False))
            sync_gdocs = bool(body.get("sync_gdocs", True))

            md_dir, target_md, err, status = self.resolve_markdown_target(course_code, req_file)
            if err or md_dir is None or target_md is None:
                self.send_json({"error": err or "Markdown file not found"}, status=status)
                return

            with get_file_lock(target_md):
                try:
                    current_text = target_md.read_text(encoding="utf-8", errors="replace")
                except OSError:
                    self.send_json({"error": "Unable to read existing Markdown file"}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
                    return

                current_sha = content_sha256(current_text)
                if expected_sha and not force_save and current_sha != expected_sha:
                    self.send_json(
                        {
                            "error": "This Markdown file changed on disk since you started editing.",
                            "code": "disk_conflict",
                            "disk_sha256": current_sha,
                            "disk_content": current_text,
                        },
                        status=HTTPStatus.CONFLICT,
                    )
                    return

                try:
                    atomic_write_text(target_md, content)
                except OSError as exc:
                    self.send_json(
                        {"error": f"Unable to save Markdown file ({exc})"},
                        status=HTTPStatus.INTERNAL_SERVER_ERROR,
                    )
                    return

                gdocs_cfg = parse_gemini_gdocs_config(md_dir)
                gdocs_info = build_gdocs_file_info(gdocs_cfg, target_md.name)
                sync_result: dict[str, Any] | None = None
                if sync_gdocs and gdocs_info.get("linked"):
                    sync_result = run_gdocs_sync(target_md, gdocs_info)
                    _log_gdocs_sync("push", course_code, target_md, gdocs_info, sync_result)
                    if sync_result.get("ok"):
                        github_publish.clear_gdocs_conflict_state(course_code, target_md.name)
                    elif sync_result.get("status") == "conflict":
                        github_publish.record_gdocs_conflict_state(
                            course_code,
                            target_md.name,
                            conflicts_count=max(1, len(sync_result.get("conflicts") or [])),
                            tab_label=gdocs_info.get("tab_label") or target_md.name,
                            doc_url=gdocs_info.get("doc_url") or "",
                        )

                try:
                    file_payload = self.build_markdown_payload(course_code, md_dir, target_md)
                except OSError:
                    self.send_json(
                        {"error": "Saved file, but could not re-read updated metadata"},
                        status=HTTPStatus.INTERNAL_SERVER_ERROR,
                    )
                    return

            self.send_json(
                {
                    "ok": True,
                    "saved_locally": True,
                    "file": file_payload,
                    "sync": sync_result,
                }
            )
            return

        m_html = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/html", clean_path)
        if m_html:
            course_code = m_html.group(1)
            body, body_err, body_status = self.read_json_body(MAX_SAVE_BYTES)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return

            req_file = str(body.get("file") or "").strip()
            content = body.get("content")
            if not isinstance(content, str):
                self.send_json({"error": "Missing HTML content string"}, status=HTTPStatus.BAD_REQUEST)
                return
            expected_sha = str(body.get("expected_sha256") or "").strip()
            force_save = bool(body.get("force", False))

            course_dir, target_html, err, status = self.resolve_html_target(course_code, req_file)
            if err or course_dir is None or target_html is None:
                self.send_json({"error": err or "HTML file not found"}, status=status)
                return

            # Capture pre-save Course Map fingerprint (skipping learning paths & unlinked courses)
            cmap_cfg = get_course_map_config(course_code) if not course_code.startswith(PATH_CODE_PREFIX) else {}
            before_cmap_fp = ""
            if cmap_cfg.get("spreadsheet_id"):
                before_draft, _, _ = self.build_course_map_draft_for_course(course_code)
                if before_draft is not None:
                    before_cmap_fp = course_map_builder.compute_auto_fields_fingerprint(before_draft)

            with get_file_lock(target_html):
                try:
                    current_text = target_html.read_text(encoding="utf-8", errors="replace")
                except OSError:
                    self.send_json({"error": "Unable to read existing HTML file"}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
                    return

                current_sha = content_sha256(current_text)
                if expected_sha and not force_save and current_sha != expected_sha:
                    self.send_json(
                        {
                            "error": "This HTML file changed on disk since you started editing.",
                            "code": "disk_conflict",
                            "disk_sha256": current_sha,
                            "disk_content": current_text,
                        },
                        status=HTTPStatus.CONFLICT,
                    )
                    return

                try:
                    atomic_write_text(target_html, content)
                except OSError as exc:
                    self.send_json(
                        {"error": f"Unable to save HTML file ({exc})"},
                        status=HTTPStatus.INTERNAL_SERVER_ERROR,
                    )
                    return

                try:
                    file_payload = self.build_html_payload(course_code, course_dir, target_html)
                except OSError:
                    self.send_json(
                        {"error": "Saved HTML file, but could not re-read updated metadata"},
                        status=HTTPStatus.INTERNAL_SERVER_ERROR,
                    )
                    return

            # Auto-update linked Course Map tab (Columns A-D only) when HTML-derived Course Map fields changed
            course_map_sync: dict[str, Any] = {"checked": False, "updated": False}
            if cmap_cfg.get("spreadsheet_id"):
                after_draft, _, _ = self.build_course_map_draft_for_course(
                    course_code, prefer_objectives_file=target_html.name
                )
                if after_draft is not None:
                    after_cmap_fp = course_map_builder.compute_auto_fields_fingerprint(after_draft)
                    if after_cmap_fp != before_cmap_fp:
                        sync_res = course_map_builder.sync_course_map_in_place(
                            spreadsheet_id=cmap_cfg["spreadsheet_id"],
                            target_sheet_id=cmap_cfg.get("target_sheet_id"),
                            target_sheet_title=cmap_cfg.get("target_sheet_title", ""),
                            map_data=after_draft,
                            auto_mode=True,
                        )
                        course_map_sync = {"checked": True, **sync_res}
                        if sync_res.get("ok"):
                            updates: dict[str, Any] = {
                                "target_sheet_id": sync_res.get("sheet_id"),
                                "target_sheet_title": sync_res.get("sheet_title", ""),
                                "last_auto_fingerprint": after_cmap_fp,
                            }
                            if sync_res.get("updated"):
                                updates["last_synced_at"] = dt.datetime.now(tz=dt.timezone.utc).isoformat()
                                updates["last_synced_fields"] = [
                                    c["label"] for c in (sync_res.get("changed_fields") or [])
                                ]
                                updates["last_synced_url"] = sync_res.get("sheet_url", "")
                            save_course_map_config(course_code, updates)
                    else:
                        course_map_sync = {
                            "checked": False,
                            "updated": False,
                            "reason": "no_course_map_fields_changed",
                        }

            self.send_json(
                {
                    "ok": True,
                    "saved_locally": True,
                    "file": file_payload,
                    "course_map_sync": course_map_sync,
                }
            )
            return

        m_df_put = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/drive-folder", clean_path)
        if m_df_put:
            course_code = m_df_put.group(1)
            course_dir, md_dir, err, status = self.resolve_course_markdown_dir(course_code)
            if course_dir is None:
                self.send_json({"error": err or "Unknown course"}, status=status)
                return
            body, body_err, body_status = self.read_json_body(16384)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            raw_url = str(body.get("folder_url") or body.get("url") or "").strip()
            parsed_df = drive_folder_manager.parse_drive_folder_input(raw_url)
            if parsed_df.get("error"):
                self.send_json({"error": parsed_df["error"]}, status=HTTPStatus.BAD_REQUEST)
                return

            manifest = parse_manifest(course_dir / "course_manifest.yaml")
            course_title = manifest.get("title", "")
            if not course_title:
                idx_candidates = sorted(course_dir.glob("*_index.html"))
                if idx_candidates:
                    course_title = clean_title_suffix(extract_html_meta(idx_candidates[0]).get("title", ""))
            course_title = course_title or humanize_slug(course_code)

            if parsed_df.get("folder_id"):
                save_drive_folder_info(course_code, parsed_df)
            else:
                save_drive_folder_info(course_code, None)

            gemini_res: dict[str, Any] = {"updated": False, "created": False, "gemini_path": ""}
            if md_dir is not None and md_dir.is_dir():
                gemini_res = drive_folder_manager.sync_drive_folder_to_gemini(
                    md_dir,
                    course_code=course_code,
                    course_title=course_title,
                    repo_dir=self.repo_dir,
                    folder_url=parsed_df.get("folder_url", ""),
                )

            drive_info = get_drive_folder_info(course_code, md_dir=md_dir)
            self.send_json(
                {
                    "ok": True,
                    "course_code": course_code,
                    "drive_folder": drive_info,
                    "gemini_updated": bool(gemini_res.get("updated") or gemini_res.get("created")),
                    "gemini_created": bool(gemini_res.get("created")),
                    "gemini_path": gemini_res.get("gemini_path", ""),
                    "local_folder_exists": bool(md_dir and md_dir.is_dir()),
                }
            )
            return

        self.send_json({"error": "Not found"}, status=HTTPStatus.NOT_FOUND)

    def do_PATCH(self) -> None:
        if not self._require_sidecar_token():
            return
        parsed = urllib.parse.urlsplit(self.path)
        clean_path = posixpath.normpath(urllib.parse.unquote(parsed.path))

        m_wt_task = re.fullmatch(r"/api/work-tracker/jobs/([A-Za-z0-9._-]+)/tasks/([A-Za-z0-9._-]+)", clean_path)
        if m_wt_task:
            job_id, task_id = m_wt_task.group(1), m_wt_task.group(2)
            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            task, tracker, err = work_tracker.update_task(job_id, task_id, body)
            if err or tracker is None:
                st = HTTPStatus.NOT_FOUND if "not found" in err.lower() else HTTPStatus.BAD_REQUEST
                self.send_json({"error": err or "Update failed"}, status=st)
                return
            self.send_json({"ok": True, "task": task, "tracker": tracker})
            return

        m_wt_job = re.fullmatch(r"/api/work-tracker/jobs/([A-Za-z0-9._-]+)", clean_path)
        if m_wt_job:
            job_id = m_wt_job.group(1)
            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            job, tracker, err = work_tracker.update_job(job_id, body)
            if err or tracker is None:
                st = HTTPStatus.NOT_FOUND if "not found" in err.lower() else HTTPStatus.BAD_REQUEST
                self.send_json({"error": err or "Update failed"}, status=st)
                return
            self.send_json({"ok": True, "job": job, "tracker": tracker})
            return

        m_rev = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/reviews/([A-Za-z0-9._-]+)", clean_path)
        if not m_rev:
            self.send_json({"error": "Not found"}, status=HTTPStatus.NOT_FOUND)
            return

        course_code, review_id = m_rev.group(1), m_rev.group(2)
        course_dir, _ = resolve_course_content_dir(self.repo_dir, course_code)
        if course_dir is None or not course_dir.is_dir():
            self.send_json({"error": "Unknown course"}, status=HTTPStatus.NOT_FOUND)
            return

        body, body_err, body_status = self.read_json_body(65536)
        if body_err or body is None:
            self.send_json({"error": body_err or "Invalid request"}, status=body_status)
            return

        updated, items, path = sync_engine.update_course_review(course_code, review_id, body)
        if updated is None:
            self.send_json({"error": "Review item not found"}, status=HTTPStatus.NOT_FOUND)
            return
        open_count, resolved_count = sync_engine.review_counts(items)
        self.send_json(
            {
                "ok": True,
                "item": updated,
                "open_count": open_count,
                "resolved_count": resolved_count,
                "reviews_file": str(path),
            }
        )

    def do_DELETE(self) -> None:
        if not self._require_sidecar_token():
            return
        parsed = urllib.parse.urlsplit(self.path)
        clean_path = posixpath.normpath(urllib.parse.unquote(parsed.path))

        m_wt_task = re.fullmatch(r"/api/work-tracker/jobs/([A-Za-z0-9._-]+)/tasks/([A-Za-z0-9._-]+)", clean_path)
        if m_wt_task:
            job_id, task_id = m_wt_task.group(1), m_wt_task.group(2)
            ok, tracker, err = work_tracker.delete_task(job_id, task_id)
            if not ok or tracker is None:
                self.send_json({"error": err or "Task not found"}, status=HTTPStatus.NOT_FOUND)
                return
            self.send_json({"ok": True, "deleted_id": task_id, "tracker": tracker})
            return

        m_wt_job = re.fullmatch(r"/api/work-tracker/jobs/([A-Za-z0-9._-]+)", clean_path)
        if m_wt_job:
            job_id = m_wt_job.group(1)
            ok, tracker, err = work_tracker.delete_job(job_id)
            if not ok or tracker is None:
                self.send_json({"error": err or "Job not found"}, status=HTTPStatus.NOT_FOUND)
                return
            self.send_json({"ok": True, "deleted_id": job_id, "tracker": tracker})
            return

        m_rev = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/reviews/([A-Za-z0-9._-]+)", clean_path)
        if not m_rev:
            self.send_json({"error": "Not found"}, status=HTTPStatus.NOT_FOUND)
            return

        course_code, review_id = m_rev.group(1), m_rev.group(2)
        course_dir, _ = resolve_course_content_dir(self.repo_dir, course_code)
        if course_dir is None or not course_dir.is_dir():
            self.send_json({"error": "Unknown course"}, status=HTTPStatus.NOT_FOUND)
            return

        deleted, items, path = sync_engine.delete_course_review(course_code, review_id)
        if not deleted:
            self.send_json({"error": "Review item not found"}, status=HTTPStatus.NOT_FOUND)
            return
        open_count, resolved_count = sync_engine.review_counts(items)
        self.send_json(
            {
                "ok": True,
                "deleted_id": review_id,
                "open_count": open_count,
                "resolved_count": resolved_count,
                "reviews_file": str(path),
            }
        )

    def do_POST(self) -> None:
        if not self._require_sidecar_token():
            return
        parsed = urllib.parse.urlsplit(self.path)
        clean_path = posixpath.normpath(urllib.parse.unquote(parsed.path))

        if clean_path in ("/_sidecar/send-message", "/_sidecar/new-conversation", "/_sidecar/get-conversation-metadata"):
            body, body_err, body_status = self.read_json_body(262144)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            try:
                if clean_path == "/_sidecar/send-message":
                    msg = str(body.get("message") or "").strip()
                    if not msg:
                        self.send_json({"error": "Missing 'message' in request body"}, status=HTTPStatus.BAD_REQUEST)
                        return
                    conv_id = str(
                        body.get("conversationId")
                        or os.environ.get("ANTIGRAVITY_SIDECAR_CONVERSATION_ID")
                        or os.environ.get("ANTIGRAVITY_CONVERSATION_ID")
                        or ""
                    ).strip()
                    if not conv_id:
                        self.send_json({"error": "Missing 'conversationId' in request body"}, status=HTTPStatus.BAD_REQUEST)
                        return
                    args = ["send-message"]
                    title = str(body.get("title") or "").strip()
                    if title:
                        args.extend(["--title", title])
                    args.extend([conv_id, msg])
                    result = self._run_agentapi(args, project_id=str(body.get("projectId") or "").strip() or None)
                    self.send_json(result)
                    return

                if clean_path == "/_sidecar/new-conversation":
                    msg = str(body.get("message") or "").strip()
                    if not msg:
                        self.send_json({"error": "Missing 'message' in request body"}, status=HTTPStatus.BAD_REQUEST)
                        return
                    args = ["new-conversation"]
                    model = str(body.get("model") or "").strip()
                    title = str(body.get("title") or "").strip()
                    if model:
                        args.extend(["--model", model])
                    if title:
                        args.extend(["--title", title])
                    args.append(msg)
                    result = self._run_agentapi(args, project_id=str(body.get("projectId") or "").strip() or None)
                    self.send_json(result)
                    return

                # /_sidecar/get-conversation-metadata
                conv_id = str(
                    body.get("conversationId")
                    or os.environ.get("ANTIGRAVITY_SIDECAR_CONVERSATION_ID")
                    or os.environ.get("ANTIGRAVITY_CONVERSATION_ID")
                    or ""
                ).strip()
                if not conv_id:
                    self.send_json({"error": "Missing 'conversationId' in request body"}, status=HTTPStatus.BAD_REQUEST)
                    return
                result = self._run_agentapi(["get-conversation-metadata", conv_id])
                self.send_json(result)
                return
            except Exception as exc:
                self.send_json({"error": str(exc)}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
                return

        if clean_path == "/api/autostart":
            body, body_err, body_status = self.read_json_body(8192)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            if "enabled" not in body or not isinstance(body["enabled"], bool):
                self.send_json({"error": "Missing boolean 'enabled' field"}, status=HTTPStatus.BAD_REQUEST)
                return
            current = autostart_manager.get_status(sidecar_mode=IS_SIDECAR_MODE)
            if not current.get("can_modify"):
                self.send_json(
                    {
                        "ok": False,
                        "error": (
                            f"System auto-start settings cannot be changed inside the Jetski sidecar sandbox. "
                            f"Open {current.get('standalone_url', 'http://127.0.0.1:8780/')} in your browser to toggle it."
                        ),
                        "status": current,
                    },
                    status=HTTPStatus.FORBIDDEN,
                )
                return
            result = autostart_manager.set_enabled(bool(body["enabled"]), sidecar_mode=IS_SIDECAR_MODE)
            self.send_json(result, status=HTTPStatus.OK if result.get("ok") else HTTPStatus.INTERNAL_SERVER_ERROR)
            return

        if clean_path == "/api/autostart/ensure":
            result = autostart_manager.ensure_standalone_running(sidecar_mode=IS_SIDECAR_MODE)
            self.send_json(result)
            return

        if clean_path == "/api/gdocs/notifications/check":
            body, body_err, _ = self.read_json_body(8192)
            if body_err or body is None:
                body = {}
            force = bool(body.get("force", True))
            req_course = str(body.get("course_code") or "").strip()
            started = _start_gdocs_notifications_scan(self.repo_dir, force=force, course_code=req_course)
            snap = _get_gdocs_notifications_snapshot(course_code=req_course)
            snap["started"] = started
            self.send_json(snap)
            return

        if clean_path == "/api/components/updates/check":
            body, body_err, _ = self.read_json_body(8192)
            if body_err or body is None:
                body = {}
            force = bool(body.get("force", True))
            started = _start_component_updates_scan(self.repo_dir, force=force)
            snap = _get_component_updates_snapshot()
            snap["started"] = started
            self.send_json(snap)
            return

        if clean_path == "/api/components/updates/dismiss":
            body, body_err, _ = self.read_json_body(8192)
            if body_err or body is None:
                body = {}
            undo = bool(body.get("undo", False))
            fp = "" if undo else str(body.get("fingerprint") or "").strip()
            if not undo and not fp:
                fp = str(_get_component_updates_snapshot().get("fingerprint") or "").strip()
            st = load_state()
            st["component_library_dismissed"] = fp
            save_state(st)
            self.send_json(_get_component_updates_snapshot())
            return

        if clean_path == "/api/component-catalog/draft/reset":
            with get_file_lock(CATALOG_PROPOSAL_DRAFT_FILE):
                if CATALOG_PROPOSAL_DRAFT_FILE.is_file():
                    CATALOG_PROPOSAL_DRAFT_FILE.unlink()
            meta = _load_catalog_draft_meta()
            meta["updated_at"] = dt.datetime.now(tz=dt.timezone.utc).isoformat()
            _save_catalog_draft_meta(meta)
            self.send_json(_get_catalog_draft_status(self.repo_dir))
            return

        if clean_path == "/api/component-catalog/draft/propose":
            body, body_err, body_status = self.read_json_body(32768)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            payload, status = _propose_catalog_draft_to_github(
                self.repo_dir,
                branch_name=str(body.get("branch_name") or ""),
                commit_message=str(body.get("commit_message") or ""),
                pr_title=str(body.get("pr_title") or ""),
            )
            self.send_json(payload, status=status)
            return

        if clean_path == "/api/backup/run":
            body, body_err, _ = self.read_json_body(8192)
            if body_err or body is None:
                body = {}
            current = backup_github.get_status(sidecar_mode=IS_SIDECAR_MODE)
            if not current.get("can_modify"):
                self.send_json(
                    {
                        "ok": False,
                        "error": (
                            "GitHub backups cannot push from inside the Jetski sidecar sandbox. "
                            "Open http://127.0.0.1:8780/ in your browser or run ~/course-review-app/backup.sh."
                        ),
                        "status": current,
                    },
                    status=HTTPStatus.FORBIDDEN,
                )
                return
            msg = str(body.get("message") or "").strip()
            result = backup_github.run_backup(commit_message=msg, sidecar_mode=IS_SIDECAR_MODE)
            self.send_json(result, status=HTTPStatus.OK if result.get("ok") else HTTPStatus.BAD_GATEWAY)
            return

        if clean_path == "/api/backup/timer":
            body, body_err, body_status = self.read_json_body(8192)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            if "enabled" not in body or not isinstance(body["enabled"], bool):
                self.send_json({"error": "Missing boolean 'enabled' field"}, status=HTTPStatus.BAD_REQUEST)
                return
            current = backup_github.get_status(sidecar_mode=IS_SIDECAR_MODE)
            if not current.get("can_modify"):
                self.send_json(
                    {
                        "ok": False,
                        "error": (
                            "Daily backup timer cannot be changed inside the Jetski sidecar sandbox. "
                            "Open http://127.0.0.1:8780/ in your browser to toggle it."
                        ),
                        "status": current,
                    },
                    status=HTTPStatus.FORBIDDEN,
                )
                return
            result = backup_github.set_timer_enabled(bool(body["enabled"]), sidecar_mode=IS_SIDECAR_MODE)
            self.send_json(result, status=HTTPStatus.OK if result.get("ok") else HTTPStatus.INTERNAL_SERVER_ERROR)
            return

        if clean_path == "/api/desks/select":
            body, body_err, body_status = self.read_json_body(16384)
            if body_err or body is None:
                self.send_json({"ok": False, "error": body_err or "Invalid request"}, status=body_status)
                return
            key = str(body.get("desk_id") or body.get("path") or "").strip()
            try:
                active, desks = worktree_manager.select_desk(key, self.base_repo_dir)
                self.send_json({"ok": True, "active_desk": active, "desks": desks})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        if clean_path == "/api/desks/create":
            body, body_err, body_status = self.read_json_body(16384)
            if body_err or body is None:
                self.send_json({"ok": False, "error": body_err or "Invalid request"}, status=body_status)
                return
            try:
                created, desks = worktree_manager.create_desk(
                    str(body.get("branch") or ""),
                    folder_name=str(body.get("folder_name") or ""),
                    create_new_branch=bool(body.get("create_new_branch", False)),
                    start_point=str(body.get("start_point") or "origin/main"),
                    base_repo=self.base_repo_dir,
                )
                if body.get("switch_to", True):
                    active, desks = worktree_manager.select_desk(created["path"], self.base_repo_dir)
                else:
                    active = next((d for d in desks if d.get("is_active")), desks[0] if desks else created)
                self.send_json({"ok": True, "desk": created, "active_desk": active, "desks": desks}, status=HTTPStatus.CREATED)
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        if clean_path == "/api/desks/remove":
            body, body_err, body_status = self.read_json_body(16384)
            if body_err or body is None:
                self.send_json({"ok": False, "error": body_err or "Invalid request"}, status=body_status)
                return
            key = str(body.get("desk_id") or body.get("path") or "").strip()
            try:
                desks = worktree_manager.remove_desk(key, self.base_repo_dir)
                active = next((d for d in desks if d.get("is_active")), desks[0] if desks else None)
                self.send_json({"ok": True, "active_desk": active, "desks": desks})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        if clean_path == "/api/peer-reviews":
            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"ok": False, "error": body_err or "Invalid request"}, status=body_status)
                return
            try:
                review = peer_review_engine.create_or_start_review(
                    self.repo_dir,
                    course_map_url=str(body.get("course_map_url") or ""),
                    course_code=str(body.get("course_code") or ""),
                    course_title=str(body.get("course_title") or ""),
                    branch=str(body.get("branch") or ""),
                    google_doc_url=str(body.get("google_doc_url") or ""),
                )
                self.send_json({"ok": True, "review": review}, status=HTTPStatus.CREATED)
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        m_pr_parity = re.fullmatch(r"/api/peer-reviews/([A-Za-z0-9._-]+)/parity", clean_path)
        if m_pr_parity:
            code = m_pr_parity.group(1)
            body, body_err, body_status = self.read_json_body(32768)
            if body_err or body is None:
                body = {}
            try:
                existing = peer_review_engine.load_review(code)
                if not existing:
                    self.send_json({"ok": False, "error": f"Peer review not found for {code}"}, status=HTTPStatus.NOT_FOUND)
                    return
                cm_url = str(body.get("course_map_url") or (existing.get("course_map") or {}).get("spreadsheet_url") or "")
                pref_branch = str(body.get("branch") or "")
                updated = peer_review_engine.create_or_start_review(
                    self.repo_dir,
                    course_map_url=cm_url,
                    course_code=code,
                    course_title=str(existing.get("course_title") or ""),
                    branch=pref_branch,
                    google_doc_url=str((existing.get("google_doc") or {}).get("doc_url") or ""),
                )
                self.send_json({"ok": True, "review": updated})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        m_pr_precheck = re.fullmatch(r"/api/peer-reviews/([A-Za-z0-9._-]+)/precheck", clean_path)
        if m_pr_precheck:
            code = m_pr_precheck.group(1)
            body, _, _ = self.read_json_body(16384)
            page_slug = str((body or {}).get("page_slug") or "").strip()
            try:
                updated = peer_review_engine.refresh_prechecks_for_review(code, page_slug=page_slug)
                self.send_json({"ok": True, "review": updated})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        m_pr_findings = re.fullmatch(r"/api/peer-reviews/([A-Za-z0-9._-]+)/findings", clean_path)
        if m_pr_findings:
            code = m_pr_findings.group(1)
            body, body_err, body_status = self.read_json_body(131072)
            if body_err or body is None:
                self.send_json({"ok": False, "error": body_err or "Invalid request"}, status=body_status)
                return
            action = str(body.get("action") or "").strip()
            page_slug = str(body.get("page_slug") or "").strip()
            try:
                if action == "toggle_solution_action":
                    res = peer_review_engine.toggle_solution_action_fast(
                        code,
                        page_slug,
                        str(body.get("id") or "").strip(),
                        str(body.get("action_id") or "").strip(),
                        body.get("checked") if "checked" in body else None,
                    )
                    self.send_json(res)
                else:
                    updated = peer_review_engine.mutate_finding(code, action, page_slug, body)
                    self.send_json({"ok": True, "review": updated})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        m_pr_pages = re.fullmatch(r"/api/peer-reviews/([A-Za-z0-9._-]+)/pages", clean_path)
        if m_pr_pages:
            code = m_pr_pages.group(1)
            body, body_err, body_status = self.read_json_body(16384)
            if body_err or body is None:
                self.send_json({"ok": False, "error": body_err or "Invalid request"}, status=body_status)
                return
            try:
                updated = peer_review_engine.add_or_remove_manual_page(
                    code,
                    action=str(body.get("action") or "").strip(),
                    title=str(body.get("title") or ""),
                    slug=str(body.get("slug") or ""),
                )
                self.send_json({"ok": True, "review": updated})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        m_pr_wt_rm = re.fullmatch(r"/api/peer-reviews/([A-Za-z0-9._-]+)/worktree/remove", clean_path)
        if m_pr_wt_rm:
            code = m_pr_wt_rm.group(1)
            try:
                wt = peer_review_engine.remove_worktree(self.repo_dir, code)
                review = peer_review_engine.load_review(code)
                if review:
                    review["worktree"] = {**(review.get("worktree") or {}), **wt}
                    review = peer_review_engine.save_review(code, review)
                self.send_json({"ok": True, "worktree": wt, "review": review})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        m_pr_wt_ens = re.fullmatch(r"/api/peer-reviews/([A-Za-z0-9._-]+)/worktree/ensure", clean_path)
        if m_pr_wt_ens:
            code = m_pr_wt_ens.group(1)
            try:
                review = peer_review_engine.load_review(code)
                if not review:
                    self.send_json({"ok": False, "error": f"Peer review not found for {code}"}, status=HTTPStatus.NOT_FOUND)
                    return
                wt_cfg = review.get("worktree") or {}
                wt = peer_review_engine.ensure_worktree(
                    self.repo_dir,
                    code,
                    str(wt_cfg.get("branch") or (review.get("parity") or {}).get("matched_branch") or "origin/main"),
                    commit_sha=str(wt_cfg.get("commit_sha") or ""),
                )
                review["worktree"] = {**wt_cfg, **wt}
                review = peer_review_engine.save_review(code, review)
                self.send_json({"ok": True, "worktree": wt, "review": review})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        m_pr_status = re.fullmatch(r"/api/peer-reviews/([A-Za-z0-9._-]+)/status", clean_path)
        if m_pr_status:
            code = m_pr_status.group(1)
            body, body_err, body_status = self.read_json_body(16384)
            if body_err or body is None:
                self.send_json({"ok": False, "error": body_err or "Invalid request"}, status=body_status)
                return
            try:
                review = peer_review_engine.load_review(code)
                if not review:
                    self.send_json({"ok": False, "error": f"Peer review not found for {code}"}, status=HTTPStatus.NOT_FOUND)
                    return
                if "status" in body and body["status"] in ("active", "archived"):
                    review["status"] = body["status"]
                if "course_title" in body and str(body["course_title"]).strip():
                    review["course_title"] = str(body["course_title"]).strip()
                if "google_doc_url" in body:
                    did, durl = peer_review_engine.parse_doc_id(str(body.get("google_doc_url") or ""))
                    review["google_doc"] = {"doc_id": did, "doc_url": durl}
                updated = peer_review_engine.save_review(code, review)
                self.send_json({"ok": True, "review": updated})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        m_pr_fix_mode = re.fullmatch(r"/api/peer-reviews/([A-Za-z0-9._-]+)/fix-mode", clean_path)
        if m_pr_fix_mode:
            code = m_pr_fix_mode.group(1)
            body, body_err, body_status = self.read_json_body(16384)
            if body_err or body is None:
                self.send_json({"ok": False, "error": body_err or "Invalid request"}, status=body_status)
                return
            try:
                updated = peer_review_engine.set_review_fix_mode(
                    code,
                    mode=str(body.get("mode") or "readonly").strip(),
                    desk_path=str(body.get("desk_path") or "").strip(),
                )
                self.send_json({"ok": True, "review": updated})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        m_pr_apply_prev = re.fullmatch(r"/api/peer-reviews/([A-Za-z0-9._-]+)/apply/preview", clean_path)
        if m_pr_apply_prev:
            code = m_pr_apply_prev.group(1)
            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"ok": False, "error": body_err or "Invalid request"}, status=body_status)
                return
            try:
                review = peer_review_engine.load_review(code, repo_dir=self.repo_dir)
                if not review:
                    self.send_json({"ok": False, "error": f"Peer review not found for {code}"}, status=HTTPStatus.NOT_FOUND)
                    return
                page_slug = str(body.get("page_slug") or "").strip()
                raw_ids = body.get("finding_ids")
                finding_ids = [str(x) for x in raw_ids] if isinstance(raw_ids, list) else []
                preview = peer_review_autofix.preview_batch_apply(self.repo_dir, review, page_slug, finding_ids)
                jctx = _get_jetski_context(self.repo_dir)
                box_url = jctx.get("box_url") or "https://jetski.corp.google.com/box/jadev"
                preview["open_jetski_url"] = f"{box_url}/?q={urllib.parse.quote(str(preview.get('jetski_prompt') or '')[:1600], safe='')}"
                self.send_json(preview)
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        m_pr_apply_exec = re.fullmatch(r"/api/peer-reviews/([A-Za-z0-9._-]+)/apply/execute", clean_path)
        if m_pr_apply_exec:
            code = m_pr_apply_exec.group(1)
            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"ok": False, "error": body_err or "Invalid request"}, status=body_status)
                return
            try:
                page_slug = str(body.get("page_slug") or "").strip()
                raw_ids = body.get("finding_ids")
                finding_ids = [str(x) for x in raw_ids] if isinstance(raw_ids, list) else []
                res, updated = peer_review_engine.apply_findings_and_update_review(self.repo_dir, code, page_slug, finding_ids)
                self.send_json({"ok": True, "result": res, "review": updated})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        m_pr_apply_undo = re.fullmatch(r"/api/peer-reviews/([A-Za-z0-9._-]+)/apply/undo", clean_path)
        if m_pr_apply_undo:
            code = m_pr_apply_undo.group(1)
            try:
                res, updated = peer_review_engine.undo_apply_and_update_review(code)
                self.send_json({"ok": True, "result": res, "review": updated})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        m_pr_finding_undo = re.fullmatch(r"/api/peer-reviews/([A-Za-z0-9._-]+)/findings/undo", clean_path)
        if m_pr_finding_undo:
            code = m_pr_finding_undo.group(1)
            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"ok": False, "error": body_err or "Invalid request"}, status=body_status)
                return
            try:
                page_slug = str(body.get("page_slug") or "").strip()
                finding_id = str(body.get("id") or body.get("finding_id") or "").strip()
                res, updated = peer_review_engine.undo_finding_and_update_review(
                    code, page_slug, finding_id, repo_dir=self.repo_dir
                )
                self.send_json({"ok": True, "result": res, "review": updated})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        m_pr_prompt = re.fullmatch(r"/api/peer-reviews/([A-Za-z0-9._-]+)/jetski-prompt", clean_path)
        if m_pr_prompt:
            code = m_pr_prompt.group(1)
            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"ok": False, "error": body_err or "Invalid request"}, status=body_status)
                return
            try:
                review = peer_review_engine.load_review_light(code)
                if not review:
                    self.send_json({"ok": False, "error": f"Peer review not found for {code}"}, status=HTTPStatus.NOT_FOUND)
                    return
                page_slug = str(body.get("page_slug") or "").strip()
                raw_ids = body.get("finding_ids")
                finding_ids = [str(x) for x in raw_ids] if isinstance(raw_ids, list) else []
                page = next((p for p in review.get("pages") or [] if p.get("slug") == page_slug), None)
                if not page:
                    raise ValueError(f"Page not found: {page_slug}")
                id_set = set(finding_ids)
                selected = [f for f in (page.get("findings") or []) if f.get("id") in id_set]
                if not selected:
                    raise ValueError("Select at least 1 finding first.")
                fix_cfg = review.get("fix_mode") or {}
                target, _ = peer_review_autofix.resolve_target_html(
                    self.repo_dir,
                    code,
                    str(page.get("filename") or ""),
                    str(fix_cfg.get("mode") or "readonly"),
                    str((review.get("worktree") or {}).get("path") or ""),
                    desk_path=str(fix_cfg.get("desk_path") or ""),
                )
                prompt = peer_review_autofix.build_fix_prompt(review, page, selected, target_path=str(target or ""))
                jctx = _get_jetski_context(self.repo_dir)
                box_url = jctx.get("box_url") or "https://jetski.corp.google.com/box/jadev"
                open_url = f"{box_url}/?q={urllib.parse.quote(prompt[:1600], safe='')}"
                self.send_json({"ok": True, "count": len(selected), "prompt": prompt, "open_url": open_url})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        m_pr_export = re.fullmatch(r"/api/peer-reviews/([A-Za-z0-9._-]+)/export-sheet", clean_path)
        if m_pr_export:
            code = m_pr_export.group(1)
            body, body_err, body_status = self.read_json_body(32768)
            if body_err or body is None:
                body = {}
            try:
                review = peer_review_engine.load_review(code, repo_dir=self.repo_dir)
                if not review:
                    self.send_json({"ok": False, "error": f"Peer review not found for {code}"}, status=HTTPStatus.NOT_FOUND)
                    return
                mode = str(body.get("mode") or "create").strip()
                if mode not in ("create", "update"):
                    mode = "create"
                sheet_id = str(body.get("spreadsheet_id") or (review.get("google_sheet") or {}).get("spreadsheet_id") or "").strip()
                if sheet_id.startswith("http"):
                    sheet_id = peer_review_engine.parse_spreadsheet_id(sheet_id)
                title_override = str(body.get("title") or "").strip()
                export_res = peer_review_sheet_export.export_review_to_sheet(
                    review,
                    mode=mode,
                    target_spreadsheet_id=sheet_id,
                    title_override=title_override,
                )
                updated = peer_review_engine.save_exported_sheet_meta(code, export_res)
                self.send_json({"ok": True, "export": export_res, "review": updated})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        m_pr_jetski = re.fullmatch(r"/api/peer-reviews/([A-Za-z0-9._-]+)/run-jetski-audit", clean_path)
        if m_pr_jetski:
            code = m_pr_jetski.group(1)
            body, _, _ = self.read_json_body(32768)
            scope = str((body or {}).get("scope") or "page").strip()
            page_slug = str((body or {}).get("page_slug") or "").strip()
            try:
                review = peer_review_engine.load_review(code)
                if not review:
                    self.send_json({"ok": False, "error": f"Peer review not found for {code}"}, status=HTTPStatus.NOT_FOUND)
                    return
                prompt = peer_review_engine.build_jetski_audit_prompt(review, scope=scope, page_slug=page_slug)
                jctx = _get_jetski_context(self.repo_dir)
                box_url = jctx.get("box_url") or "https://jetski.corp.google.com/box/jadev"
                target_label = page_slug if (scope == "page" and page_slug) else "full course"
                conv_title = f"Peer review: {code} ({target_label})"[:64]

                launched = False
                conv_id = ""
                open_url = f"{box_url}/?q={urllib.parse.quote(prompt[:1600], safe='')}"
                launch_err = ""
                try:
                    res = self._run_agentapi(["new-conversation", "--title", conv_title, prompt])
                    conv_id = str(res.get("conversationId") or res.get("conversation_id") or res.get("id") or "").strip()
                    if conv_id:
                        launched = True
                        open_url = f"{box_url}/c/{urllib.parse.quote(conv_id, safe='')}"
                except Exception as exc:
                    launch_err = str(exc)

                review["jetski_audit"] = {
                    "conversation_id": conv_id,
                    "open_url": open_url,
                    "scope": scope,
                    "page_slug": page_slug,
                    "started_at": dt.datetime.now(tz=dt.timezone.utc).isoformat(),
                    "launched": launched,
                    "error": launch_err,
                }
                updated = peer_review_engine.save_review(code, review)
                self.send_json(
                    {
                        "ok": True,
                        "launched": launched,
                        "conversation_id": conv_id,
                        "open_url": open_url,
                        "prompt": prompt,
                        "error": launch_err,
                        "review": updated,
                    }
                )
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        if clean_path == "/api/work-tracker/jobs":
            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            job, tracker, err = work_tracker.create_job(body)
            if err or tracker is None:
                self.send_json({"error": err or "Could not create job"}, status=HTTPStatus.BAD_REQUEST)
                return
            self.send_json({"ok": True, "job": job, "tracker": tracker}, status=HTTPStatus.CREATED)
            return

        m_wt_task_hist = re.fullmatch(r"/api/work-tracker/jobs/([A-Za-z0-9._-]+)/tasks/([A-Za-z0-9._-]+)/history", clean_path)
        if m_wt_task_hist:
            job_id, task_id = m_wt_task_hist.group(1), m_wt_task_hist.group(2)
            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            entry, task, tracker, err = work_tracker.add_task_history(job_id, task_id, body)
            if err or tracker is None:
                st = HTTPStatus.NOT_FOUND if "not found" in err.lower() else HTTPStatus.BAD_REQUEST
                self.send_json({"error": err or "Could not add progress update"}, status=st)
                return
            self.send_json({"ok": True, "entry": entry, "task": task, "tracker": tracker}, status=HTTPStatus.CREATED)
            return

        m_wt_add_task = re.fullmatch(r"/api/work-tracker/jobs/([A-Za-z0-9._-]+)/tasks", clean_path)
        if m_wt_add_task:
            job_id = m_wt_add_task.group(1)
            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            task, tracker, err = work_tracker.add_task(job_id, body)
            if err or tracker is None:
                st = HTTPStatus.NOT_FOUND if "not found" in err.lower() else HTTPStatus.BAD_REQUEST
                self.send_json({"error": err or "Could not add task"}, status=st)
                return
            self.send_json({"ok": True, "task": task, "tracker": tracker}, status=HTTPStatus.CREATED)
            return

        m_swap = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/components/preview", clean_path)
        if m_swap:
            course_code = m_swap.group(1)
            body, body_err, body_status = self.read_json_body(MAX_SAVE_BYTES)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return

            html_file = str(body.get("html_file") or "").strip()
            md_file = str(body.get("markdown_file") or "").strip()
            target_id = str(body.get("target_component_id") or "").strip()
            block_html = str(body.get("block_html") or "")
            if not target_id or not block_html.strip():
                self.send_json({"error": "Missing target component or block HTML"}, status=HTTPStatus.BAD_REQUEST)
                return

            course_dir, target_html, h_err, h_status = self.resolve_html_target(course_code, html_file)
            if h_err or course_dir is None or target_html is None:
                self.send_json({"error": h_err or "HTML file not found"}, status=h_status)
                return

            try:
                html_payload = self.build_html_payload(course_code, course_dir, target_html)
            except OSError:
                self.send_json({"error": "Unable to read HTML file"}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
                return

            md_payload: dict[str, Any] | None = None
            if md_file:
                md_dir, target_md, md_err, _ = self.resolve_markdown_target(course_code, md_file)
                if not md_err and md_dir is not None and target_md is not None:
                    try:
                        md_payload = self.build_markdown_payload(course_code, md_dir, target_md)
                    except OSError:
                        md_payload = None

            res = component_swapper.propose_component_swap(
                html_text=html_payload["content"],
                md_text=md_payload["content"] if md_payload else None,
                target_component_id=target_id,
                block_html=block_html,
                element_id=str(body.get("element_id") or "").strip(),
                tag_name=str(body.get("tag_name") or "").strip(),
                section_heading=str(body.get("section_heading") or "").strip(),
                visible_text=str(body.get("visible_text") or "").strip(),
            )
            if not res.get("ok"):
                self.send_json({"error": res.get("error") or "Swap preview failed"}, status=HTTPStatus.BAD_REQUEST)
                return

            md_block: dict[str, Any] = {"available": False}
            if md_payload is not None:
                md_block = {
                    "available": True,
                    "filename": md_payload["filename"],
                    "label": md_payload["label"],
                    "sha256": md_payload["sha256"],
                    "gdocs": md_payload["gdocs"],
                    "original": md_payload["content"],
                    "proposed": res["md_proposed"],
                    "changed": bool(res["md_changed"]),
                    "reason": res["md_reason"],
                }

            self.send_json(
                {
                    "ok": True,
                    "target_component": res["target_component"],
                    "detected_component": res["detected_component"],
                    "extracted_title": res["extracted_title"],
                    "preview_html": res["preview_html"],
                    "html": {
                        "available": True,
                        "filename": html_payload["filename"],
                        "label": html_payload["label"],
                        "sha256": html_payload["sha256"],
                        "original": html_payload["content"],
                        "proposed": res["html_proposed"],
                        "changed": bool(res["html_can_save"]),
                        "can_save": bool(res["html_can_save"]),
                        "reason": res["html_reason"],
                    },
                    "markdown": md_block,
                }
            )
            return

        m_propose = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/propose-sync-edits", clean_path)
        if m_propose:
            course_code = m_propose.group(1)
            body, body_err, body_status = self.read_json_body(MAX_SAVE_BYTES)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return

            direction = str(body.get("direction") or "").strip()
            html_file = str(body.get("html_file") or "").strip()
            md_file = str(body.get("markdown_file") or "").strip()

            if direction == "html_inline":
                raw_edits = body.get("edits")
                if not isinstance(raw_edits, list) or not raw_edits:
                    self.send_json({"error": "No inline edits provided"}, status=HTTPStatus.BAD_REQUEST)
                    return

                course_dir, target_html, err, status = self.resolve_html_target(course_code, html_file)
                if err or course_dir is None or target_html is None:
                    self.send_json({"error": err or "HTML file not found"}, status=status)
                    return

                try:
                    html_payload = self.build_html_payload(course_code, course_dir, target_html)
                except OSError:
                    self.send_json({"error": "Unable to read HTML file"}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
                    return

                html_res = sync_engine.apply_visible_text_edits(
                    html_payload["content"], raw_edits, kind="html"
                )
                md_block: dict[str, Any] = {"available": False}

                if md_file:
                    md_dir, target_md, md_err, _ = self.resolve_markdown_target(course_code, md_file)
                    if not md_err and md_dir is not None and target_md is not None:
                        try:
                            md_payload = self.build_markdown_payload(course_code, md_dir, target_md)
                            md_res = sync_engine.apply_visible_text_edits(
                                md_payload["content"], raw_edits, kind="markdown"
                            )
                            md_block = {
                                "available": True,
                                "filename": md_payload["filename"],
                                "label": md_payload["label"],
                                "sha256": md_payload["sha256"],
                                "gdocs": md_payload["gdocs"],
                                **md_res,
                            }
                        except OSError:
                            md_block = {"available": False}

                self.send_json(
                    {
                        "ok": True,
                        "direction": "html_inline",
                        "html": {
                            "available": True,
                            "filename": html_payload["filename"],
                            "label": html_payload["label"],
                            "sha256": html_payload["sha256"],
                            **html_res,
                        },
                        "markdown": md_block,
                    }
                )
                return

            if direction == "markdown_to_html":
                new_markdown = body.get("new_markdown")
                if not isinstance(new_markdown, str):
                    self.send_json({"error": "Missing new_markdown string"}, status=HTTPStatus.BAD_REQUEST)
                    return

                md_dir, target_md, md_err, md_status = self.resolve_markdown_target(course_code, md_file)
                if md_err or md_dir is None or target_md is None:
                    self.send_json({"error": md_err or "Markdown file not found"}, status=md_status)
                    return

                try:
                    md_payload = self.build_markdown_payload(course_code, md_dir, target_md)
                except OSError:
                    self.send_json({"error": "Unable to read Markdown file"}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
                    return

                old_markdown = body.get("old_markdown")
                if not isinstance(old_markdown, str):
                    old_markdown = md_payload["content"]

                extracted_edits, skipped = sync_engine.extract_markdown_text_edits(old_markdown, new_markdown)

                html_block: dict[str, Any] = {"available": False}
                if html_file:
                    course_dir, target_html, h_err, _ = self.resolve_html_target(course_code, html_file)
                    if not h_err and course_dir is not None and target_html is not None:
                        try:
                            html_payload = self.build_html_payload(course_code, course_dir, target_html)
                            html_res = sync_engine.apply_visible_text_edits(
                                html_payload["content"], extracted_edits, kind="html"
                            )
                            html_res["unmatched"] = html_res["unmatched"] + skipped
                            html_block = {
                                "available": True,
                                "filename": html_payload["filename"],
                                "label": html_payload["label"],
                                "sha256": html_payload["sha256"],
                                **html_res,
                            }
                        except OSError:
                            html_block = {"available": False}

                self.send_json(
                    {
                        "ok": True,
                        "direction": "markdown_to_html",
                        "markdown": {
                            "available": True,
                            "filename": md_payload["filename"],
                            "label": md_payload["label"],
                            "sha256": md_payload["sha256"],
                            "gdocs": md_payload["gdocs"],
                            "original": old_markdown,
                            "proposed": new_markdown,
                            "changed": new_markdown != old_markdown,
                            "matched": [],
                            "unmatched": [],
                        },
                        "html": html_block,
                    }
                )
                return

            self.send_json({"error": "Invalid sync direction"}, status=HTTPStatus.BAD_REQUEST)
            return

        m_bp_tabs = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/blueprint-review/tabs", clean_path)
        if m_bp_tabs:
            course_code = m_bp_tabs.group(1)
            course_dir, _ = resolve_course_content_dir(self.repo_dir, course_code)
            if course_dir is None or not course_dir.is_dir():
                self.send_json({"error": "Unknown course"}, status=HTTPStatus.NOT_FOUND)
                return
            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            cfg = blueprint_reviewer.get_effective_blueprint_config(course_code, course_dir)
            raw_url = str(body.get("doc_url") or cfg.get("doc_url") or "").strip()
            parsed_doc = blueprint_reviewer.parse_gdocs_url(raw_url)
            doc_id = parsed_doc["doc_id"]
            if not doc_id:
                self.send_json({"error": "Paste a valid Google Docs URL or document ID."}, status=HTTPStatus.BAD_REQUEST)
                return
            rk = parsed_doc["resource_key"] or (
                cfg.get("resource_key", "") if doc_id == cfg.get("doc_id") else ""
            )
            blueprint_reviewer.GDOCS_BIN = GDOCS_BIN
            res = blueprint_reviewer.list_blueprint_tabs(doc_id, resource_key=rk)
            if not res.get("ok"):
                self.send_json({"error": res.get("error") or "Could not list Google Doc tabs."}, status=HTTPStatus.BAD_GATEWAY)
                return
            self.send_json(
                {
                    "ok": True,
                    "doc_id": doc_id,
                    "resource_key": rk,
                    "selected_tab_id": parsed_doc["tab_id"] or cfg.get("tab_id") or "",
                    "tabs": res.get("tabs", []),
                }
            )
            return

        m_bp_scan = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/blueprint-review/scan", clean_path)
        if m_bp_scan:
            course_code = m_bp_scan.group(1)
            course_dir, pages, md_dir, err, status = self.resolve_course_pages_and_markdown(course_code)
            if err or course_dir is None:
                self.send_json({"error": err or "Unknown course"}, status=status)
                return
            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                body = {}
            blueprint_reviewer.GDOCS_BIN = GDOCS_BIN
            res = blueprint_reviewer.run_live_blueprint_scan(
                course_code=course_code,
                course_dir=course_dir,
                pages=pages,
                md_dir=md_dir,
                doc_url=str(body.get("doc_url") or "").strip(),
                tab_id=str(body.get("tab_id") or "").strip(),
                include_subtabs=bool(body.get("include_subtabs", True)),
            )
            if not res.get("ok"):
                self.send_json({"error": res.get("error") or "Blueprint scan failed."}, status=HTTPStatus.BAD_GATEWAY)
                return
            self.send_json(res)
            return

        m_bp_apply = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/blueprint-review/propose-apply", clean_path)
        if m_bp_apply:
            course_code = m_bp_apply.group(1)
            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            proposal_id = str(body.get("proposal_id") or "").strip()
            if not proposal_id:
                self.send_json({"error": "Missing proposal_id"}, status=HTTPStatus.BAD_REQUEST)
                return

            store = blueprint_reviewer.load_blueprint_review_store(course_code)
            scan = store.get("last_scan") or {}
            proposal = next((p for p in (scan.get("proposals") or []) if p.get("id") == proposal_id), None)
            if not proposal:
                self.send_json({"error": "Blueprint proposal not found. Run a fresh scan first."}, status=HTTPStatus.NOT_FOUND)
                return
            if proposal.get("apply_mode") != "diff":
                self.send_json({"error": "This proposal is designed for the Review Queue rather than direct file patching."}, status=HTTPStatus.BAD_REQUEST)
                return

            html_file = str(proposal.get("page_filename") or "").strip()
            md_file = str(proposal.get("markdown_file") or "").strip()
            course_dir, target_html, h_err, h_status = self.resolve_html_target(course_code, html_file)
            if h_err or course_dir is None or target_html is None:
                self.send_json({"error": h_err or "Target HTML file not found"}, status=h_status)
                return
            try:
                html_payload = self.build_html_payload(course_code, course_dir, target_html)
            except OSError:
                self.send_json({"error": "Unable to read target HTML file"}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
                return

            md_payload: dict[str, Any] | None = None
            if md_file:
                md_dir, target_md, m_err, _ = self.resolve_markdown_target(course_code, md_file)
                if not m_err and md_dir is not None and target_md is not None:
                    try:
                        md_payload = self.build_markdown_payload(course_code, md_dir, target_md)
                    except OSError:
                        md_payload = None

            patch_res = blueprint_reviewer.build_proposal_patch(
                proposal,
                html_payload["content"],
                md_payload["content"] if md_payload is not None else None,
            )
            if not patch_res.get("ok"):
                self.send_json({"error": patch_res.get("error") or "Could not build synchronized diff for this proposal."}, status=HTTPStatus.BAD_REQUEST)
                return

            md_block: dict[str, Any] = {"available": False}
            if md_payload is not None:
                md_block = {
                    "available": True,
                    "filename": md_payload["filename"],
                    "label": md_payload["label"],
                    "sha256": md_payload["sha256"],
                    "gdocs": md_payload["gdocs"],
                    "original": md_payload["content"],
                    "proposed": patch_res["md_proposed"],
                    "changed": bool(patch_res["md_changed"]),
                    "matched": [],
                    "unmatched": patch_res.get("notes") or [],
                }

            self.send_json(
                {
                    "ok": True,
                    "direction": "blueprint_apply",
                    "proposal_id": proposal_id,
                    "proposal": proposal,
                    "html": {
                        "available": True,
                        "filename": html_payload["filename"],
                        "label": html_payload["label"],
                        "sha256": html_payload["sha256"],
                        "original": html_payload["content"],
                        "proposed": patch_res["html_proposed"],
                        "changed": bool(patch_res["html_changed"]),
                        "matched": [],
                        "unmatched": [],
                    },
                    "markdown": md_block,
                    "notes": patch_res.get("notes") or [],
                }
            )
            return

        m_bp_dec = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/blueprint-review/decision", clean_path)
        if m_bp_dec:
            course_code = m_bp_dec.group(1)
            course_dir, _ = resolve_course_content_dir(self.repo_dir, course_code)
            if course_dir is None or not course_dir.is_dir():
                self.send_json({"error": "Unknown course"}, status=HTTPStatus.NOT_FOUND)
                return
            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            proposal_id = str(body.get("proposal_id") or "").strip()
            new_status = str(body.get("status") or "").strip().lower()
            note = str(body.get("note") or "").strip()
            if not proposal_id or new_status not in ("pending", "accepted", "rejected", "queued"):
                self.send_json({"error": "Missing proposal_id or invalid status"}, status=HTTPStatus.BAD_REQUEST)
                return

            review_item: dict[str, Any] | None = None
            open_count: int | None = None
            resolved_count: int | None = None
            review_item_id = ""

            if new_status == "queued":
                store = blueprint_reviewer.load_blueprint_review_store(course_code)
                scan = store.get("last_scan") or {}
                proposal = next((p for p in (scan.get("proposals") or []) if p.get("id") == proposal_id), None)
                if proposal:
                    page_fn = str(proposal.get("page_filename") or "")
                    sec_h = str(proposal.get("section_heading") or "")
                    q_note = note or str(proposal.get("queue_note") or proposal.get("summary") or proposal.get("title") or "")
                    line_hint = ""
                    if page_fn:
                        _, target_html, h_err, _ = self.resolve_html_target(course_code, page_fn)
                        if not h_err and target_html is not None:
                            try:
                                line_hint = sync_engine.locate_html_line_hint(
                                    target_html.read_text(encoding="utf-8", errors="replace"),
                                    quoted_text="",
                                    section_heading=sec_h,
                                )
                            except OSError:
                                line_hint = ""
                    review_item, all_items, _ = sync_engine.add_course_review(
                        course_code,
                        page_filename=page_fn or f"{course_code}_index.html",
                        page_label=str(proposal.get("page_label") or page_fn or "Course-wide"),
                        markdown_file=str(proposal.get("markdown_file") or ""),
                        section_heading=sec_h,
                        quoted_text="",
                        target_summary=f"Blueprint review: {proposal.get('title', '')}",
                        category=str(proposal.get("queue_category") or "content"),
                        note=q_note,
                        line_hint=line_hint,
                    )
                    review_item_id = str(review_item.get("id") or "")
                    open_count, resolved_count = sync_engine.review_counts(all_items)

            dec_res = blueprint_reviewer.record_proposal_decision(
                course_code,
                proposal_id,
                new_status,
                note=note,
                review_item_id=review_item_id,
            )
            if not dec_res.get("ok"):
                self.send_json({"error": dec_res.get("error") or "Could not save decision"}, status=HTTPStatus.BAD_REQUEST)
                return

            resp_payload: dict[str, Any] = {"ok": True, "scan": dec_res.get("scan")}
            if review_item is not None:
                resp_payload["review_item"] = review_item
                resp_payload["open_count"] = open_count
                resp_payload["resolved_count"] = resolved_count
            self.send_json(resp_payload)
            return

        m_cmap_sheets = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/course-map/sheets", clean_path)
        if m_cmap_sheets:
            course_code = m_cmap_sheets.group(1)
            fresh_draft, err, status = self.build_course_map_draft_for_course(course_code)
            if err or fresh_draft is None:
                self.send_json({"error": err or "Unknown course"}, status=status)
                return

            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return

            raw_url = str(body.get("spreadsheet_url") or body.get("spreadsheet_id") or "").strip()
            existing_cfg = get_course_map_config(course_code)
            if not raw_url:
                raw_url = existing_cfg.get("spreadsheet_url") or existing_cfg.get("spreadsheet_id") or ""
            parsed_sheet = course_map_builder.parse_sheets_url(raw_url)
            sid = parsed_sheet["spreadsheet_id"]
            if not sid:
                self.send_json(
                    {"error": "Paste a valid Google Sheets URL or spreadsheet ID."},
                    status=HTTPStatus.BAD_REQUEST,
                )
                return

            req_sheet_id = body.get("target_sheet_id")
            pref_id: int | None = None
            if req_sheet_id not in (None, ""):
                try:
                    pref_id = int(req_sheet_id)
                except (TypeError, ValueError):
                    pref_id = None
            if pref_id is None and parsed_sheet["gid"] is not None:
                pref_id = parsed_sheet["gid"]
            if pref_id is None and existing_cfg.get("spreadsheet_id") == sid:
                pref_id = existing_cfg.get("target_sheet_id")
            pref_title = str(body.get("target_sheet_title") or existing_cfg.get("target_sheet_title") or "").strip()

            insp = course_map_builder.inspect_target_tab_and_diff(
                spreadsheet_id=sid,
                draft=fresh_draft,
                preferred_sheet_id=pref_id,
                preferred_sheet_title=pref_title,
            )
            if not insp.get("ok"):
                self.send_json(
                    {"error": insp.get("error") or "Could not inspect Google Sheet."},
                    status=HTTPStatus.BAD_GATEWAY,
                )
                return

            target_sh = insp["target_sheet"]
            canonical_url = f"https://docs.google.com/spreadsheets/d/{sid}/edit#gid={target_sh['sheet_id']}"
            updated_cfg = save_course_map_config(
                course_code,
                {
                    "spreadsheet_id": sid,
                    "spreadsheet_url": canonical_url,
                    "target_sheet_id": target_sh["sheet_id"],
                    "target_sheet_title": target_sh["title"],
                },
            )
            self.send_json(
                {
                    "ok": True,
                    "spreadsheet_id": sid,
                    "title": insp.get("title", ""),
                    "spreadsheet_url": canonical_url,
                    "sheets": insp.get("sheets", []),
                    "target_sheet": target_sh,
                    "merged_draft": insp.get("merged_draft", fresh_draft),
                    "has_changes": bool(insp.get("has_changes")),
                    "pending_changes": insp.get("pending_changes", []),
                    "config": updated_cfg,
                }
            )
            return

        m_cmap_push = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/course-map/push", clean_path)
        if m_cmap_push:
            course_code = m_cmap_push.group(1)
            course_dir, _ = resolve_course_content_dir(self.repo_dir, course_code)
            if course_dir is None or not course_dir.is_dir():
                self.send_json({"error": "Unknown course"}, status=HTTPStatus.NOT_FOUND)
                return

            body, body_err, body_status = self.read_json_body(2 * 1024 * 1024)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return

            raw_url = str(body.get("spreadsheet_url") or body.get("spreadsheet_id") or "").strip()
            parsed_sheet = course_map_builder.parse_sheets_url(raw_url)
            sid = parsed_sheet["spreadsheet_id"]
            if not sid:
                self.send_json(
                    {"error": "Paste a valid Google Sheets URL or spreadsheet ID before updating."},
                    status=HTTPStatus.BAD_REQUEST,
                )
                return

            raw_tid = body.get("target_sheet_id")
            target_id: int | None = None
            if raw_tid not in (None, ""):
                try:
                    target_id = int(raw_tid)
                except (TypeError, ValueError):
                    target_id = None
            target_title = str(body.get("target_sheet_title") or "").strip()
            map_data = body.get("map_data")
            if not isinstance(map_data, dict):
                self.send_json({"error": "Missing course map data."}, status=HTTPStatus.BAD_REQUEST)
                return

            result = course_map_builder.sync_course_map_in_place(
                spreadsheet_id=sid,
                target_sheet_id=target_id,
                target_sheet_title=target_title,
                map_data=map_data,
                auto_mode=False,
            )
            if not result.get("ok"):
                self.send_json(
                    {"ok": False, "error": result.get("error") or "Update to Google Sheets failed", "result": result},
                    status=HTTPStatus.BAD_GATEWAY,
                )
                return

            fresh_draft, _, _ = self.build_course_map_draft_for_course(course_code)
            auto_fp = (
                course_map_builder.compute_auto_fields_fingerprint(fresh_draft)
                if fresh_draft is not None
                else ""
            )
            canonical_url = result.get("sheet_url") or parsed_sheet["spreadsheet_url"]
            updates: dict[str, Any] = {
                "spreadsheet_id": sid,
                "spreadsheet_url": canonical_url,
                "target_sheet_id": result.get("sheet_id"),
                "target_sheet_title": result.get("sheet_title", target_title),
                "last_auto_fingerprint": auto_fp,
            }
            if result.get("updated"):
                updates["last_synced_at"] = dt.datetime.now(tz=dt.timezone.utc).isoformat()
                updates["last_synced_fields"] = [c["label"] for c in (result.get("changed_fields") or [])]
                updates["last_synced_url"] = canonical_url
            updated_cfg = save_course_map_config(course_code, updates)
            self.send_json({"ok": True, "result": result, "config": updated_cfg})
            return

        m_rev = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/reviews", clean_path)
        if m_rev:
            course_code = m_rev.group(1)
            course_dir, _ = resolve_course_content_dir(self.repo_dir, course_code)
            if course_dir is None or not course_dir.is_dir():
                self.send_json({"error": "Unknown course"}, status=HTTPStatus.NOT_FOUND)
                return

            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return

            note = str(body.get("note") or "").strip()
            page_filename = str(body.get("page_filename") or "").strip()
            if not note:
                self.send_json({"error": "Review note cannot be empty"}, status=HTTPStatus.BAD_REQUEST)
                return
            if not page_filename:
                self.send_json({"error": "Missing page filename"}, status=HTTPStatus.BAD_REQUEST)
                return

            quoted_text = str(body.get("quoted_text") or "")
            section_heading = str(body.get("section_heading") or "")
            line_hint = ""
            _, target_html, h_err, _ = self.resolve_html_target(course_code, page_filename)
            if not h_err and target_html is not None:
                try:
                    line_hint = sync_engine.locate_html_line_hint(
                        target_html.read_text(encoding="utf-8", errors="replace"),
                        quoted_text=quoted_text,
                        section_heading=section_heading,
                    )
                except OSError:
                    line_hint = ""

            item, items, path = sync_engine.add_course_review(
                course_code,
                page_filename=page_filename,
                page_label=str(body.get("page_label") or page_filename),
                markdown_file=str(body.get("markdown_file") or ""),
                section_heading=section_heading,
                quoted_text=quoted_text,
                target_summary=str(body.get("target_summary") or ""),
                category=str(body.get("category") or "structural"),
                note=note,
                line_hint=line_hint,
            )
            open_count, resolved_count = sync_engine.review_counts(items)
            self.send_json(
                {
                    "ok": True,
                    "item": item,
                    "open_count": open_count,
                    "resolved_count": resolved_count,
                    "reviews_file": str(path),
                },
                status=HTTPStatus.CREATED,
            )
            return

        m_gprop = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/gdocs/propose", clean_path)
        if m_gprop:
            course_code = m_gprop.group(1)
            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return

            md_file = str(body.get("markdown_file") or body.get("file") or "").strip()
            html_file = str(body.get("html_file") or "").strip()
            md_dir, target_md, md_err, md_status = self.resolve_markdown_target(course_code, md_file)
            if md_err or md_dir is None or target_md is None:
                self.send_json({"error": md_err or "Markdown file not found"}, status=md_status)
                return

            try:
                md_payload = self.build_markdown_payload(course_code, md_dir, target_md)
            except OSError:
                self.send_json({"error": "Unable to read Markdown file"}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
                return

            html_payload: dict[str, Any] | None = None
            if html_file:
                course_dir, target_html, h_err, _ = self.resolve_html_target(course_code, html_file)
                if not h_err and course_dir is not None and target_html is not None:
                    try:
                        html_payload = self.build_html_payload(course_code, course_dir, target_html)
                    except OSError:
                        html_payload = None

            gdocs_cfg = parse_gemini_gdocs_config(md_dir)
            gdocs_info = build_gdocs_file_info(gdocs_cfg, target_md.name)
            t_prop = time.monotonic()
            prop = propose_gdocs_pull_diff(
                target_md,
                md_payload["content"],
                html_payload["content"] if html_payload else None,
                gdocs_info,
            )
            prop_elapsed = time.monotonic() - t_prop
            prop_check = prop.get("check") if isinstance(prop.get("check"), dict) else {}
            prop_status = (
                "timeout"
                if prop.get("timed_out")
                else ("changes" if (prop.get("ok") and prop.get("has_changes")) else ("unchanged" if prop.get("ok") else "error"))
            )
            _log_gdocs_sync(
                "propose",
                course_code,
                target_md,
                gdocs_info,
                {
                    "ok": bool(prop.get("ok")),
                    "status": prop_status,
                    "mode": prop_check.get("mode") or "",
                    "revision_id_before": prop_check.get("revision_id_before") or "",
                    "revision_id_after": prop_check.get("revision_id_after") or "",
                    "error": prop.get("error") or "",
                },
                elapsed_seconds=prop_elapsed,
            )
            if not prop.get("ok"):
                err_status = (
                    HTTPStatus.GATEWAY_TIMEOUT
                    if prop.get("timed_out")
                    else HTTPStatus.BAD_GATEWAY
                )
                self.send_json(
                    {
                        "ok": False,
                        "timed_out": bool(prop.get("timed_out")),
                        "error": prop.get("error") or "Could not preview Google Doc edits",
                    },
                    status=err_status,
                )
                return

            proposed_md = prop.get("proposed_md", md_payload["content"])
            html_block: dict[str, Any] = {"available": False}
            if html_payload is not None and prop.get("html_res") is not None:
                html_block = {
                    "available": True,
                    "filename": html_payload["filename"],
                    "label": html_payload["label"],
                    "sha256": html_payload["sha256"],
                    **prop["html_res"],
                }

            self.send_json(
                {
                    "ok": True,
                    "direction": "gdocs_pull",
                    "has_changes": bool(prop.get("has_changes")),
                    "check": prop.get("check"),
                    "markdown": {
                        "available": True,
                        "filename": md_payload["filename"],
                        "label": md_payload["label"],
                        "sha256": md_payload["sha256"],
                        "gdocs": md_payload["gdocs"],
                        "original": md_payload["content"],
                        "proposed": proposed_md,
                        "changed": proposed_md != md_payload["content"],
                        "matched": [],
                        "unmatched": [],
                    },
                    "html": html_block,
                }
            )
            return

        m_grej = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/gdocs/reject", clean_path)
        if m_grej:
            course_code = m_grej.group(1)
            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return

            req_file = str(body.get("file") or body.get("markdown_file") or "").strip()
            md_dir, target_md, err, status = self.resolve_markdown_target(course_code, req_file)
            if err or md_dir is None or target_md is None:
                self.send_json({"error": err or "Markdown file not found"}, status=status)
                return

            with get_file_lock(target_md):
                gdocs_cfg = parse_gemini_gdocs_config(md_dir)
                gdocs_info = build_gdocs_file_info(gdocs_cfg, target_md.name)
                reject_result = run_gdocs_reject(target_md, gdocs_info)
                try:
                    file_payload = self.build_markdown_payload(course_code, md_dir, target_md)
                except OSError:
                    self.send_json(
                        {"error": "Unable to read Markdown file after revert"},
                        status=HTTPStatus.INTERNAL_SERVER_ERROR,
                    )
                    return

            if reject_result.get("ok"):
                _clear_gdocs_notif_tab(course_code, target_md.name)
            self.send_json(
                {
                    "ok": bool(reject_result.get("ok")),
                    "sync": reject_result,
                    "file": file_payload,
                }
            )
            return

        m_gcmp = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/gdocs/compare", clean_path)
        if m_gcmp:
            course_code = m_gcmp.group(1)
            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            req_file = str(body.get("markdown_file") or body.get("file") or "").strip()
            md_dir, target_md, err, status = self.resolve_markdown_target(course_code, req_file)
            if err or md_dir is None or target_md is None:
                self.send_json({"error": err or "Markdown file not found"}, status=status)
                return
            try:
                local_text = target_md.read_text(encoding="utf-8", errors="replace")
            except OSError as exc:
                self.send_json({"error": f"Could not read local file: {exc}"}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
                return

            gdocs_cfg = parse_gemini_gdocs_config(md_dir)
            gdocs_info = build_gdocs_file_info(gdocs_cfg, target_md.name)
            if not gdocs_info.get("linked"):
                self.send_json({"error": "This file is not linked to a Google Docs tab in GEMINI.md"}, status=HTTPStatus.BAD_REQUEST)
                return

            cmp_deadline = time.monotonic() + GDOCS_PROPOSE_TIMEOUT_SECONDS
            check = run_gdocs_check(
                target_md,
                gdocs_info,
                include_editor=True,
                deadline=cmp_deadline,
                timeout_seconds=GDOCS_PROPOSE_TIMEOUT_SECONDS,
            )
            if check.get("ok") and check.get("linked"):
                github_publish.record_gdocs_conflict_state(
                    course_code,
                    target_md.name,
                    conflicts_count=int(check.get("conflicts_count") or 0),
                    tab_label=gdocs_info.get("tab_label") or target_md.name,
                    doc_url=gdocs_info.get("doc_url") or "",
                )
            remote_text = _pull_gdocs_to_temp_text(
                gdocs_info,
                deadline=cmp_deadline,
                timeout_seconds=GDOCS_PROPOSE_TIMEOUT_SECONDS,
            )
            has_remote_text = remote_text is not None
            rows, stats = _build_side_by_side_rows(local_text, remote_text if remote_text is not None else local_text)
            self.send_json(
                {
                    "ok": True,
                    "course_code": course_code,
                    "filename": target_md.name,
                    "local_path": str(target_md),
                    "tab_label": gdocs_info.get("tab_label") or target_md.name,
                    "doc_url": gdocs_info.get("doc_url") or "",
                    "check": check,
                    "conflicts": check.get("conflicts") or [],
                    "has_remote_text": has_remote_text,
                    "local_text": local_text,
                    "remote_text": remote_text or "",
                    "rows": rows,
                    "stats": stats,
                }
            )
            return

        m_gres = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/gdocs/resolve", clean_path)
        if m_gres:
            course_code = m_gres.group(1)
            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            req_file = str(body.get("markdown_file") or body.get("file") or "").strip()
            prefer = str(body.get("prefer") or "").strip().lower()
            if prefer not in ("local", "remote"):
                self.send_json({"error": "Choose either 'local' or 'remote' to resolve the conflict."}, status=HTTPStatus.BAD_REQUEST)
                return
            md_dir, target_md, err, status = self.resolve_markdown_target(course_code, req_file)
            if err or md_dir is None or target_md is None:
                self.send_json({"error": err or "Markdown file not found"}, status=status)
                return

            with get_file_lock(target_md):
                gdocs_cfg = parse_gemini_gdocs_config(md_dir)
                gdocs_info = build_gdocs_file_info(gdocs_cfg, target_md.name)
                sync_result = run_gdocs_sync(target_md, gdocs_info, prefer=prefer)
                _log_gdocs_sync("resolve", course_code, target_md, gdocs_info, sync_result)
            if sync_result.get("ok"):
                _clear_gdocs_notif_tab(course_code, target_md.name)
                github_publish.clear_gdocs_conflict_state(course_code, target_md.name)

            tracker_resp = None
            job_id = str(body.get("job_id") or "").strip()
            task_id = str(body.get("task_id") or "").strip()
            if sync_result.get("ok") and job_id and task_id:
                choice_txt = "kept your local edits and pushed to Google Docs" if prefer == "local" else "kept the Google Doc version and updated your local file"
                _, tracker_resp, _ = work_tracker.update_task(
                    job_id,
                    task_id,
                    {
                        "done": True,
                        "state": "done",
                        "author": "user",
                        "completed_summary": f"Resolved sync conflict on {target_md.name}: {choice_txt}.",
                        "outstanding_summary": "Nothing remaining — file and Google Doc tab are now in sync.",
                        "history_note": f"Resolved conflict via split-screen comparison ({choice_txt}).",
                    },
                )

            self.send_json(
                {
                    "ok": bool(sync_result.get("ok")),
                    "sync": sync_result,
                    "tracker": tracker_resp,
                }
            )
            return

        m_df_create = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/drive-folder/create-local", clean_path)
        if m_df_create:
            course_code = m_df_create.group(1)
            course_dir, existing_md_dir, err, status = self.resolve_course_markdown_dir(course_code)
            if course_dir is None:
                self.send_json({"error": err or "Unknown course"}, status=status)
                return
            body, body_err, body_status = self.read_json_body(16384)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            track = str(body.get("track") or "standalone").strip()
            raw_url = str(body.get("folder_url") or "").strip()
            drive_info = get_drive_folder_info(course_code, md_dir=existing_md_dir)
            folder_url = drive_info.get("folder_url", "")
            if raw_url:
                parsed_df = drive_folder_manager.parse_drive_folder_input(raw_url)
                if parsed_df.get("error"):
                    self.send_json({"error": parsed_df["error"]}, status=HTTPStatus.BAD_REQUEST)
                    return
                if parsed_df.get("folder_id"):
                    save_drive_folder_info(course_code, parsed_df)
                    folder_url = parsed_df["folder_url"]

            manifest = parse_manifest(course_dir / "course_manifest.yaml")
            course_title = manifest.get("title", "")
            if not course_title:
                idx_candidates = sorted(course_dir.glob("*_index.html"))
                if idx_candidates:
                    course_title = clean_title_suffix(extract_html_meta(idx_candidates[0]).get("title", ""))
            course_title = course_title or humanize_slug(course_code)

            created = drive_folder_manager.create_local_course_folder(
                course_code=course_code,
                course_title=course_title,
                track=track,
                repo_dir=self.repo_dir,
                folder_url=folder_url,
            )
            if not created.get("ok"):
                self.send_json({"error": created.get("error") or "Could not create local folder"}, status=HTTPStatus.BAD_REQUEST)
                return
            st = load_state()
            md_dirs = dict(st.get("markdown_dirs", {}))
            md_dirs[course_code] = created["path"]
            st["markdown_dirs"] = md_dirs
            save_state(st)
            self.send_json(created)
            return

        m_df_scan = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/drive-folder/scan", clean_path)
        if m_df_scan:
            course_code = m_df_scan.group(1)
            course_dir, md_dir, err, status = self.resolve_course_markdown_dir(course_code)
            if course_dir is None:
                self.send_json({"error": err or "Unknown course"}, status=status)
                return
            body, body_err, _ = self.read_json_body(16384)
            if body_err or body is None:
                body = {}
            raw_url = str(body.get("folder_url") or "").strip()
            if raw_url:
                parsed_df = drive_folder_manager.parse_drive_folder_input(raw_url)
                if parsed_df.get("error"):
                    self.send_json({"error": parsed_df["error"]}, status=HTTPStatus.BAD_REQUEST)
                    return
                folder_id = parsed_df.get("folder_id", "")
            else:
                drive_info = get_drive_folder_info(course_code, md_dir=md_dir)
                folder_id = drive_info.get("folder_id", "")

            scan = drive_folder_manager.scan_drive_folder(folder_id)
            if not scan.get("ok"):
                self.send_json({"error": scan.get("error") or "Could not scan Drive folder"}, status=HTTPStatus.BAD_GATEWAY)
                return
            # Cache discovered folder_name in state if already stored
            if scan.get("folder_name"):
                st = load_state()
                existing_df = st.get("drive_folders", {}).get(course_code)
                if isinstance(existing_df, dict) and existing_df.get("folder_id") == folder_id:
                    existing_df["folder_name"] = scan["folder_name"]
                    save_state(st)
            self.send_json(scan)
            return

        m_df_link = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/drive-folder/link-doc", clean_path)
        if m_df_link:
            course_code = m_df_link.group(1)
            course_dir, md_dir, err, status = self.resolve_course_markdown_dir(course_code)
            if course_dir is None:
                self.send_json({"error": err or "Unknown course"}, status=status)
                return
            if md_dir is None or not md_dir.is_dir():
                self.send_json(
                    {"error": "Create a local authoring folder first so GEMINI.md can store the Google Doc link."},
                    status=HTTPStatus.BAD_REQUEST,
                )
                return
            body, body_err, body_status = self.read_json_body(16384)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            doc_id = str(body.get("doc_id") or "").strip()
            doc_url = str(body.get("doc_url") or "").strip()
            manifest = parse_manifest(course_dir / "course_manifest.yaml")
            course_title = manifest.get("title", "")
            if not course_title:
                idx_candidates = sorted(course_dir.glob("*_index.html"))
                if idx_candidates:
                    course_title = clean_title_suffix(extract_html_meta(idx_candidates[0]).get("title", ""))
            course_title = course_title or humanize_slug(course_code)
            drive_info = get_drive_folder_info(course_code, md_dir=md_dir)
            res = drive_folder_manager.link_google_doc_to_gemini(
                md_dir,
                course_code=course_code,
                course_title=course_title,
                repo_dir=self.repo_dir,
                doc_id=doc_id,
                doc_url=doc_url,
                folder_url=drive_info.get("folder_url", ""),
            )
            if not res.get("ok"):
                self.send_json({"error": res.get("error") or "Could not link Google Doc"}, status=HTTPStatus.BAD_REQUEST)
                return
            self.send_json(res)
            return

        m_sync = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/markdown/sync", clean_path)
        if m_sync:
            course_code = m_sync.group(1)
            body, body_err, body_status = self.read_json_body(65536)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return

            req_file = str(body.get("file") or "").strip()
            prefer = str(body.get("prefer") or "").strip().lower()
            if prefer not in ("", "local", "remote"):
                self.send_json({"error": "Invalid conflict resolution mode"}, status=HTTPStatus.BAD_REQUEST)
                return

            md_dir, target_md, err, status = self.resolve_markdown_target(course_code, req_file)
            if err or md_dir is None or target_md is None:
                self.send_json({"error": err or "Markdown file not found"}, status=status)
                return

            with get_file_lock(target_md):
                gdocs_cfg = parse_gemini_gdocs_config(md_dir)
                gdocs_info = build_gdocs_file_info(gdocs_cfg, target_md.name)
                sync_result = run_gdocs_sync(target_md, gdocs_info, prefer=prefer)
                _log_gdocs_sync("sync", course_code, target_md, gdocs_info, sync_result)
                if sync_result.get("ok"):
                    _clear_gdocs_notif_tab(course_code, target_md.name)
                    github_publish.clear_gdocs_conflict_state(course_code, target_md.name)
                elif sync_result.get("status") == "conflict":
                    github_publish.record_gdocs_conflict_state(
                        course_code,
                        target_md.name,
                        conflicts_count=max(1, len(sync_result.get("conflicts") or [])),
                        tab_label=gdocs_info.get("tab_label") or target_md.name,
                        doc_url=gdocs_info.get("doc_url") or "",
                    )
                try:
                    file_payload = self.build_markdown_payload(course_code, md_dir, target_md)
                except OSError:
                    self.send_json(
                        {"error": "Unable to read Markdown file after sync"},
                        status=HTTPStatus.INTERNAL_SERVER_ERROR,
                    )
                    return

            self.send_json(
                {
                    "ok": bool(sync_result.get("ok")),
                    "sync": sync_result,
                    "file": file_payload,
                }
            )
            return

        m_ghpush = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/github-publish/push", clean_path)
        if m_ghpush:
            course_code = m_ghpush.group(1)
            course_dir, _ = resolve_course_content_dir(self.repo_dir, course_code)
            if course_dir is None or not course_dir.is_dir():
                self.send_json({"error": "Unknown course"}, status=HTTPStatus.NOT_FOUND)
                return
            body, body_err, body_status = self.read_json_body(131072)
            if body_err or body is None:
                self.send_json({"error": body_err or "Invalid request"}, status=body_status)
                return
            raw_files = body.get("files")
            selected_paths = raw_files if isinstance(raw_files, list) else []
            commit_message = str(body.get("commit_message") or "").strip()
            expected_branch = str(body.get("expected_branch") or "").strip()
            base_branch = str(body.get("base_branch") or "").strip()

            push_result = github_publish.commit_and_push_course(
                self.repo_dir,
                selected_paths=selected_paths,
                commit_message=commit_message,
                expected_branch=expected_branch,
                base_branch=base_branch,
            )
            publish_state, _, _ = self._build_github_publish_payload(
                course_code,
                requested_base=base_branch,
                check_remote=False,
            )
            if not push_result.get("ok"):
                self.send_json(
                    {
                        "ok": False,
                        "error": push_result.get("error") or "GitHub push failed",
                        "push": push_result,
                        "publish": publish_state,
                    },
                    status=int(push_result.get("status_code") or HTTPStatus.BAD_REQUEST),
                )
                return
            self.send_json(
                {
                    "ok": True,
                    "push": push_result,
                    "publish": publish_state,
                }
            )
            return

        m_ghgdocs = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/github-publish/check-gdocs", clean_path)
        if m_ghgdocs:
            course_code = m_ghgdocs.group(1)
            course_dir, _ = resolve_course_content_dir(self.repo_dir, course_code)
            if course_dir is None or not course_dir.is_dir():
                self.send_json({"error": "Unknown course"}, status=HTTPStatus.NOT_FOUND)
                return
            body, body_err, body_status = self.read_json_body(32768)
            if body_err or body is None:
                body = {}
            base_branch = str(body.get("base_branch") or "").strip()
            _, md_dir, _, _ = self.resolve_course_markdown_dir(course_code)
            checked_tabs = 0
            conflicts_found = 0
            remote_changes_found = 0
            errors: list[str] = []
            if md_dir and md_dir.is_dir():
                gdocs_cfg = parse_gemini_gdocs_config(md_dir)
                tabs_map = gdocs_cfg.get("tabs") if isinstance(gdocs_cfg, dict) else {}
                for md_name in sorted(tabs_map.keys(), key=str.lower):
                    md_path = md_dir / md_name
                    if not md_path.is_file():
                        continue
                    gdocs_info = build_gdocs_file_info(gdocs_cfg, md_name)
                    if not gdocs_info.get("linked"):
                        continue
                    checked_tabs += 1
                    res = run_gdocs_check(md_path, gdocs_info, include_editor=False)
                    if res.get("ok"):
                        c_count = int(res.get("conflicts_count") or 0)
                        r_count = int(res.get("remote_changes_count") or 0) + int(res.get("pending_suggestions_count") or 0)
                        conflicts_found += c_count
                        remote_changes_found += r_count
                        _record_gdocs_notif_tab_result(
                            course_code,
                            md_name,
                            gdocs_info,
                            res,
                        )
                        github_publish.record_gdocs_conflict_state(
                            course_code,
                            md_name,
                            conflicts_count=c_count,
                            tab_label=gdocs_info.get("tab_label") or md_name,
                            doc_url=gdocs_info.get("doc_url") or "",
                        )
                    else:
                        errors.append(f"{md_name}: {res.get('error') or 'check failed'}")

            publish_state, _, _ = self._build_github_publish_payload(
                course_code,
                requested_base=base_branch,
                check_remote=False,
            )
            self.send_json(
                {
                    "ok": True,
                    "checked_tabs": checked_tabs,
                    "conflicts_found": conflicts_found,
                    "remote_changes_found": remote_changes_found,
                    "errors": errors,
                    "publish": publish_state,
                }
            )
            return

        m = re.fullmatch(r"/api/courses/([A-Za-z0-9._-]+)/star", clean_path)
        if not m:
            self.send_json({"error": "Not found"}, status=HTTPStatus.NOT_FOUND)
            return

        course_code = m.group(1)
        course_dir, _ = resolve_course_content_dir(self.repo_dir, course_code)
        if course_dir is None or not course_dir.is_dir():
            self.send_json({"error": "Unknown course"}, status=HTTPStatus.NOT_FOUND)
            return

        body, body_err, body_status = self.read_json_body(8192)
        if body_err or body is None:
            body = {}

        state = load_state()
        starred = set(state.get("starred", []))
        if "starred" in body and isinstance(body["starred"], bool):
            want = body["starred"]
        else:
            want = course_code not in starred

        if want:
            starred.add(course_code)
        else:
            starred.discard(course_code)

        state["starred"] = sorted(starred)
        save_state(state)
        self.send_json({"code": course_code, "starred": want, "starred_courses": state["starred"]})


def main() -> None:
    if SIDECAR_WEB_PORT_RAW:
        host = "127.0.0.1"
        port = int(SIDECAR_WEB_PORT_RAW)
    else:
        host = DEFAULT_HOST
        port = DEFAULT_PORT
    repo_dir = DEFAULT_REPO_DIR
    CourseReviewHandler.base_repo_dir = repo_dir

    server = ThreadingHTTPServer((host, port), CourseReviewHandler)
    mode = "Jetski sidecar" if IS_SIDECAR_MODE else "standalone"
    if not IS_SIDECAR_MODE:
        def _warm_system_caches() -> None:
            autostart_manager.get_status(sidecar_mode=False)
            backup_github.get_status(sidecar_mode=False)

        threading.Thread(target=_warm_system_caches, daemon=True).start()
    print(f"CLS ID Hub ({mode}) serving {repo_dir} at http://{host}:{port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down CLS ID Hub...", flush=True)
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
