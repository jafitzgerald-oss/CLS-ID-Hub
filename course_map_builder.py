#!/usr/bin/env python3
"""Course Map extractor and in-place Google Sheets Columns A-D updater for CLS ID Hub.

Extracts structured course metadata, learning objectives, and single-module item rows
from live Partner Enablement HTML pages first (with course_manifest.yaml as fallback),
merges with manual values already entered in the target Course Map tab, and updates
ONLY columns A-D in place when changes are needed.
"""

from __future__ import annotations

import csv
import hashlib
import html
import io
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path
from typing import Any

GSHEETS_BIN = os.environ.get(
    "COURSE_REVIEW_GSHEETS_BIN",
    "/google/bin/releases/gemini-agents-gsheets/gsheets",
)
GSHEETS_TIMEOUT_SECONDS = 90

# Default pre-linked Course Map spreadsheets (overridden by saved state.json entries)
DEFAULT_COURSE_MAPS: dict[str, dict[str, Any]] = {
    "P-MRAGSD-A": {
        "spreadsheet_id": "1NyR2qsbq1YHeyQLz0WZgITVJP4N44Mk-q6uJ7UVDCLo",
        "spreadsheet_url": (
            "https://docs.google.com/spreadsheets/d/"
            "1NyR2qsbq1YHeyQLz0WZgITVJP4N44Mk-q6uJ7UVDCLo/edit#gid=1277960805"
        ),
        "target_sheet_id": 1277960805,
        "target_sheet_title": "Course Map v1.0",
    }
}

CONTENT_STATUS_OPTIONS = [
    "Net new content",
    "Reuse existing content",
    "Edit existing content",
    "N/A",
    "",
]

LEVEL_LABELS = {
    "L100": "Foundational (L100)",
    "L200": "Intermediate (L200)",
    "L300": "Advanced (L300)",
    "L400": "Expert (L400)",
}

# Metadata keys derived automatically from live course HTML / workspace.
# Manual fields (Cluster Code, Course Version, Duration, Badge, Project Lead,
# Video Producer, Video Counts, etc.) are preserved from the live sheet.
AUTO_META_KEYS = {
    "skill_cluster_name",
    "course_title",
    "course_code",
    "course_audience",
    "course_prerequisites",
    "course_level",
    "course_description",
}

SHEET_URL_ID_RE = re.compile(r"/spreadsheets/d/([A-Za-z0-9_-]{15,})")
BARE_SHEET_ID_RE = re.compile(r"^[A-Za-z0-9_-]{20,}$")
SHEET_GID_RE = re.compile(r"[?&#]gid=(\d+)")


def parse_sheets_url(raw: str) -> dict[str, Any]:
    """Extract spreadsheet_id and optional gid from a Google Sheets URL or bare ID."""
    text = (raw or "").strip()
    if not text:
        return {"spreadsheet_id": "", "gid": None, "spreadsheet_url": ""}

    gid: int | None = None
    m_gid = SHEET_GID_RE.search(text)
    if m_gid:
        try:
            gid = int(m_gid.group(1))
        except ValueError:
            gid = None

    m_id = SHEET_URL_ID_RE.search(text)
    if m_id:
        sid = m_id.group(1)
    elif BARE_SHEET_ID_RE.fullmatch(text):
        sid = text
    else:
        return {"spreadsheet_id": "", "gid": gid, "spreadsheet_url": text}

    url = f"https://docs.google.com/spreadsheets/d/{sid}/edit"
    if gid is not None:
        url = f"{url}#gid={gid}"
    return {"spreadsheet_id": sid, "gid": gid, "spreadsheet_url": url}


def clean_html_text(fragment: str) -> str:
    if not fragment:
        return ""
    stripped = re.sub(r"<script\b.*?</script>|<style\b.*?</style>", " ", fragment, flags=re.I | re.S)
    stripped = re.sub(r"<[^>]+>", " ", stripped)
    text = html.unescape(stripped)
    return re.sub(r"\s+", " ", text).strip()


def _unquote_yaml(val: str) -> str:
    val = val.strip()
    if len(val) >= 2 and val[0] == val[-1] and val[0] in ('"', "'"):
        return val[1:-1]
    return val


def parse_manifest_details(manifest_path: Path) -> dict[str, Any]:
    """Extract fallback course metadata, objectives, prerequisites, and companion pages from YAML."""
    details: dict[str, Any] = {
        "course_code": "",
        "title": "",
        "learning_path": "",
        "level": "",
        "format": "",
        "course_learning_objectives": [],
        "course_prerequisites": [],
        "companion_pages": [],
    }
    if not manifest_path.is_file():
        return details
    try:
        text = manifest_path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return details

    section = ""
    sub_section = ""
    current_companion: dict[str, str] | None = None

    for raw_line in text.splitlines():
        if not raw_line.strip() or raw_line.lstrip().startswith("#"):
            continue
        indent = len(raw_line) - len(raw_line.lstrip(" "))
        line = raw_line.strip()

        if indent == 0:
            if current_companion and current_companion.get("file"):
                details["companion_pages"].append(current_companion)
            current_companion = None
            sub_section = ""
            section = line[:-1].strip() if line.endswith(":") else ""
            continue

        if section == "course":
            if indent == 2 and ":" in line:
                k, v = line.split(":", 1)
                k = k.strip()
                v_clean = _unquote_yaml(v)
                if k in ("course_code", "title", "learning_path", "level", "format") and v_clean:
                    details[k] = v_clean
                sub_section = k if not v_clean else ""
            elif indent == 4 and sub_section == "course_framing" and ":" in line:
                k, v = line.split(":", 1)
                k = k.strip()
                v_clean = _unquote_yaml(v)
                if k == "course_prerequisites":
                    if v_clean == "[]":
                        details["course_prerequisites"] = []
                    elif v_clean:
                        details["course_prerequisites"].append(v_clean)
                    sub_section = "course_prerequisites"
            elif indent >= 6 and sub_section == "course_prerequisites" and line.startswith("- "):
                item = _unquote_yaml(line[2:])
                if item:
                    details["course_prerequisites"].append(item)

        elif section == "course_learning_objectives":
            if line.startswith("- "):
                obj = _unquote_yaml(line[2:])
                if obj:
                    details["course_learning_objectives"].append(obj)

        elif section == "companion_pages":
            if indent == 2 and line.startswith("- "):
                if current_companion and current_companion.get("file"):
                    details["companion_pages"].append(current_companion)
                current_companion = {}
                rest = line[2:].strip()
                if ":" in rest:
                    k, v = rest.split(":", 1)
                    current_companion[k.strip()] = _unquote_yaml(v)
            elif indent >= 4 and current_companion is not None and ":" in line:
                k, v = line.split(":", 1)
                current_companion[k.strip()] = _unquote_yaml(v)

    if current_companion and current_companion.get("file"):
        details["companion_pages"].append(current_companion)
    return details


def _extract_section_paragraphs_by_heading(body_html: str, heading_pattern: str) -> str:
    m = re.search(
        rf"<h[2-4][^>]*>[^<]*{heading_pattern}[^<]*</h[2-4]>(.*?)(?:<h[2-4]\b|</section>|$)",
        body_html,
        re.I | re.S,
    )
    if not m:
        return ""
    paras = [clean_html_text(p) for p in re.findall(r"<p[^>]*>(.*?)</p>", m.group(1), re.I | re.S)]
    paras = [p for p in paras if p]
    return " ".join(paras[:2])


def _extract_html_h1(html_path: Path | None) -> str:
    if html_path is None or not html_path.is_file():
        return ""
    try:
        raw = html_path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""
    b_idx = raw.lower().find("<body")
    body = raw[b_idx:] if b_idx != -1 else raw
    m_h1 = re.search(r"<h1[^>]*>(.*?)</h1>", body, re.I | re.S)
    return clean_html_text(m_h1.group(1)) if m_h1 else ""


def _extract_index_details(index_path: Path | None) -> dict[str, Any]:
    out: dict[str, Any] = {
        "title": "",
        "description": "",
        "objectives": [],
        "learning_path_label": "",
        "level": "",
        "mentions_final_quiz": False,
        "mtime_ns": 0,
    }
    if index_path is None or not index_path.is_file():
        return out
    try:
        out["mtime_ns"] = index_path.stat().st_mtime_ns
        raw = index_path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return out

    b_idx = raw.lower().find("<body")
    body = raw[b_idx:] if b_idx != -1 else raw

    m_h1 = re.search(r"<h1[^>]*>(.*?)</h1>", body, re.I | re.S)
    if m_h1:
        out["title"] = clean_html_text(m_h1.group(1))

    m_narr = re.search(
        r'class="[^"]*lesson-overview-narrative[^"]*"[^>]*>(.*?)</div>',
        body,
        re.I | re.S,
    )
    if m_narr:
        m_lead = re.search(r'<p[^>]*class="[^"]*lesson-lead[^"]*"[^>]*>(.*?)</p>', m_narr.group(1), re.I | re.S)
        if m_lead:
            out["description"] = clean_html_text(m_lead.group(1))
        else:
            p_all = [clean_html_text(p) for p in re.findall(r"<p[^>]*>(.*?)</p>", m_narr.group(1), re.I | re.S)]
            p_all = [p for p in p_all if p]
            if p_all:
                out["description"] = p_all[0]

    for m_lp in re.finditer(r'<a[^>]+href="[^"]*/paths/[^"]*"[^>]*>(.*?)</a>', body, re.I | re.S):
        cand = clean_html_text(m_lp.group(1))
        if cand and cand.lower() not in ("learning path", "back to learning path", "path", "overview"):
            out["learning_path_label"] = cand
            break

    m_obj_sec = re.search(
        r'<section[^>]*(?:id="course-objectives"|aria-label="[^"]*objectives[^"]*")[^>]*>(.*?)</section>',
        body,
        re.I | re.S,
    )
    if not m_obj_sec:
        m_obj_sec = re.search(r"What you(?:&rsquo;|'|’)ll learn(.*?)</section>", body, re.I | re.S)
    if m_obj_sec:
        lis = [clean_html_text(li) for li in re.findall(r"<li[^>]*>(.*?)</li>", m_obj_sec.group(1), re.I | re.S)]
        objs = [x for x in lis if x]
        if not objs:
            objs = [
                clean_html_text(x)
                for x in re.findall(r'class="objective-text"[^>]*>(.*?)</div>', m_obj_sec.group(1), re.I | re.S)
            ]
        out["objectives"] = [x for x in objs if x]

    m_lvl = re.search(r"\b(L[1-4]00)\b", body)
    if m_lvl:
        out["level"] = m_lvl.group(1)

    if re.search(r"final\s+quiz|graded\s+(?:final\s+)?quiz", body, re.I):
        out["mentions_final_quiz"] = True

    return out


def _extract_intro_details(intro_path: Path | None) -> dict[str, Any]:
    out: dict[str, Any] = {
        "audience": "",
        "prerequisites": "",
        "objectives": [],
        "mentions_final_quiz": False,
        "mtime_ns": 0,
    }
    if intro_path is None or not intro_path.is_file():
        return out
    try:
        out["mtime_ns"] = intro_path.stat().st_mtime_ns
        raw = intro_path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return out

    b_idx = raw.lower().find("<body")
    body = raw[b_idx:] if b_idx != -1 else raw

    out["audience"] = _extract_section_paragraphs_by_heading(body, r"(?:Who this course is for|Target audience|Audience)")
    out["prerequisites"] = _extract_section_paragraphs_by_heading(body, r"Prerequisites?")

    objs = [
        clean_html_text(x)
        for x in re.findall(r'class="objective-text"[^>]*>(.*?)</div>', body, re.I | re.S)
    ]
    out["objectives"] = [x for x in objs if x]

    if re.search(r"final\s+quiz|graded\s+(?:final\s+)?quiz", body, re.I):
        out["mentions_final_quiz"] = True
    return out


def _extract_lesson_objectives(lesson_paths: list[Path], limit: int = 6) -> list[str]:
    objs: list[str] = []
    for lp in lesson_paths:
        try:
            raw = lp.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        b_idx = raw.lower().find("<body")
        body = raw[b_idx:] if b_idx != -1 else raw
        found = [
            clean_html_text(x)
            for x in re.findall(r'class="objective-text"[^>]*>(.*?)</div>', body, re.I | re.S)
        ]
        if found:
            objs.append(found[0])
        if len(objs) >= limit:
            break
    return objs


def _extract_drive_folder_from_gemini_md(md_dir: Path | None) -> str:
    if md_dir is None:
        return ""
    gpath = md_dir / "GEMINI.md"
    if not gpath.is_file():
        return ""
    try:
        text = gpath.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""
    m = re.search(r"Google Drive Folder:\*?\*?\s*(https://drive\.google\.com/[^\s)]+)", text, re.I)
    return m.group(1).strip() if m else ""


def _resolve_learning_path_title(repo_dir: Path, slug: str) -> str:
    if not slug:
        return ""
    pdir = repo_dir / "course_content" / "paths" / slug
    if pdir.is_dir():
        for html_file in sorted(pdir.glob("*.html")):
            t = _extract_html_h1(html_file)
            if t:
                return t
    return slug.replace("_", " ").replace("-", " ").title()


def build_course_map_draft(
    repo_dir: Path,
    course_code: str,
    course_dir: Path,
    pages: list[dict[str, Any]],
    md_dir: Path | None = None,
    prefer_objectives_file: str = "",
) -> dict[str, Any]:
    """Auto-extract a single-module Course Map draft (Columns A-D) reading live HTML first."""
    manifest = parse_manifest_details(course_dir / "course_manifest.yaml")

    index_page = next((p for p in pages if p["filename"].lower().endswith("_index.html")), None)
    intro_page = next(
        (
            p
            for p in pages
            if p["filename"].lower().endswith("_course_introduction.html")
            or p["filename"].lower().endswith("_introduction.html")
        ),
        None,
    )

    index_info = _extract_index_details(course_dir / index_page["filename"] if index_page else None)
    intro_info = _extract_intro_details(course_dir / intro_page["filename"] if intro_page else None)

    # HTML-first for title so live HTML edits immediately reflect in the Course Map
    course_title = index_info["title"] or manifest["title"] or course_code
    resolved_code = manifest["course_code"] or course_code

    skill_cluster = index_info["learning_path_label"] or _resolve_learning_path_title(
        repo_dir, manifest.get("learning_path", "")
    )

    raw_level = (index_info.get("level") or manifest.get("level") or "").strip().upper()
    course_level = LEVEL_LABELS.get(raw_level, raw_level)

    prereqs = intro_info["prerequisites"]
    if not prereqs and manifest.get("course_prerequisites"):
        prereqs = "; ".join(manifest["course_prerequisites"])

    # Course Objectives: read from whichever of Course Introduction or Course Overview was edited most recently!
    objectives_source = ""
    intro_fn = intro_page["filename"] if intro_page else ""
    index_fn = index_page["filename"] if index_page else ""
    if prefer_objectives_file and prefer_objectives_file == intro_fn and intro_info["objectives"]:
        objectives = list(intro_info["objectives"])
        objectives_source = intro_fn
    elif prefer_objectives_file and prefer_objectives_file == index_fn and index_info["objectives"]:
        objectives = list(index_info["objectives"])
        objectives_source = index_fn
    elif intro_info["objectives"] and index_info["objectives"]:
        if intro_info["mtime_ns"] >= index_info["mtime_ns"]:
            objectives = list(intro_info["objectives"])
            objectives_source = intro_fn or "course_introduction"
        else:
            objectives = list(index_info["objectives"])
            objectives_source = index_fn or "index"
    elif intro_info["objectives"]:
        objectives = list(intro_info["objectives"])
        objectives_source = intro_page["filename"] if intro_page else "course_introduction"
    elif index_info["objectives"]:
        objectives = list(index_info["objectives"])
        objectives_source = index_page["filename"] if index_page else "index"
    elif manifest["course_learning_objectives"]:
        objectives = list(manifest["course_learning_objectives"])
        objectives_source = "course_manifest.yaml"
    else:
        lesson_files = [
            course_dir / p["filename"]
            for p in pages
            if p.get("kind") == "lesson" and not p.get("is_draft")
        ]
        objectives = _extract_lesson_objectives(lesson_files)
        objectives_source = "lesson_html"

    description = index_info["description"]
    working_files_folder = _extract_drive_folder_from_gemini_md(md_dir)

    metadata = [
        {"key": "skill_cluster_name", "label": "Skill Cluster Name:", "value": skill_cluster},
        {"key": "cluster_code", "label": "Cluster Code:", "value": ""},
        {"key": "course_title", "label": "Course Title:", "value": course_title},
        {"key": "course_code", "label": "Course Code:", "value": resolved_code},
        {"key": "course_version", "label": "Course Version:", "value": "1.0"},
        {"key": "course_audience", "label": "Course Audience:", "value": intro_info["audience"]},
        {"key": "course_prerequisites", "label": "Course Prerequisites:", "value": prereqs},
        {"key": "course_duration_minutes", "label": "Course Duration (minutes):", "value": ""},
        {"key": "course_duration_days", "label": "Course Duration (days):", "value": ""},
        {"key": "course_badge", "label": "Course Badge:", "value": ""},
        {"key": "project_lead", "label": "Project Lead:", "value": ""},
        {"key": "video_producer", "label": "Video Producer:", "value": ""},
        {"key": "net_new_video_count", "label": "Net New Video Count:", "value": "0"},
        {"key": "reuse_existing_video_count", "label": "Reuse Existing Video Count:", "value": "0"},
        {"key": "edit_existing_video_count", "label": "Edit Existing Video Count:", "value": "0"},
        {"key": "course_level", "label": "Course Level:", "value": course_level},
        {"key": "course_description", "label": "Course Description:", "value": description},
    ]

    links = [
        {"key": "working_files_folder", "label": "Working Files Folder:", "value": working_files_folder},
        {"key": "final_videos_folder", "label": "Final Videos Folder:", "value": ""},
        {"key": "video_production_folder", "label": "Video Production Folder:", "value": ""},
        {"key": "lab_git_repo", "label": "Lab Git Repo", "value": ""},
        {"key": "course_git_repo", "label": "Course Git Repo", "value": f"course_content/{course_code}"},
    ]

    # Single-module items: each non-index, non-draft HTML page in course order (live <h1> first for lessons!)
    items: list[dict[str, str]] = []
    has_quiz_page = False
    for p in pages:
        fn = p["filename"]
        lower = fn.lower()
        if p.get("is_draft") or lower.endswith("_index.html"):
            continue
        if "knowledge_check" in lower or "quiz" in lower:
            has_quiz_page = True

        if lower.endswith("_course_introduction.html") or lower.endswith("_introduction.html"):
            item_name = "Course Introduction"
        elif lower.endswith("_course_summary.html") or lower.endswith("_summary.html"):
            item_name = "Course Summary"
        elif lower.endswith("_knowledge_check.html"):
            item_name = "Knowledge Check"
        elif lower.endswith("_discovery_questions.html"):
            item_name = "Discovery Questions"
        else:
            live_h1 = _extract_html_h1(course_dir / fn)
            item_name = live_h1 or p.get("label") or fn

        items.append(
            {
                "changes": "",
                "outline": f"M1_L{len(items) + 1}",
                "name": item_name,
                "status": "Net new content",
                "source_file": fn,
            }
        )

    if not has_quiz_page:
        quiz_companion = next(
            (
                c
                for c in manifest.get("companion_pages", [])
                if "knowledge_check" in (c.get("file", "").lower()) or "quiz" in (c.get("file", "").lower())
            ),
            None,
        )
        if quiz_companion or intro_info["mentions_final_quiz"] or index_info["mentions_final_quiz"]:
            quiz_title = "Final Quiz"
            if quiz_companion and quiz_companion.get("title"):
                raw_qt = quiz_companion["title"]
                quiz_title = raw_qt.split(":", 1)[0].strip() if ":" in raw_qt else raw_qt
            items.append(
                {
                    "changes": "",
                    "outline": f"M1_L{len(items) + 1}",
                    "name": quiz_title,
                    "status": "Net new content",
                    "source_file": "(planned quiz)",
                }
            )

    module = {
        "title": f"Module 1: {course_title}",
        "description": description,
        "objectives": list(objectives),
        "changes_header": "Changes",
        "items": items,
    }

    return {
        "course_code": course_code,
        "course_title": course_title,
        "columns_scope": "A:D",
        "objectives_source": objectives_source,
        "metadata": metadata,
        "objectives": list(objectives),
        "links": links,
        "module": module,
        "status_options": CONTENT_STATUS_OPTIONS,
    }


def compute_auto_fields_fingerprint(draft: dict[str, Any]) -> str:
    """Stable SHA-256 fingerprint of HTML-derived Course Map fields only.

    Used on HTML save to skip Google Sheets calls completely when an edit only
    touched body copy that doesn't affect the Course Map.
    """
    meta_vals = {
        m.get("key", ""): str(m.get("value") or "").strip()
        for m in (draft.get("metadata") or [])
        if m.get("key") in AUTO_META_KEYS
    }
    mod = draft.get("module") or {}
    payload = {
        "meta": meta_vals,
        "objectives": [str(o or "").strip() for o in (draft.get("objectives") or []) if str(o or "").strip()],
        "module_title": str(mod.get("title") or "").strip(),
        "module_description": str(mod.get("description") or "").strip(),
        "module_objectives": [str(o or "").strip() for o in (mod.get("objectives") or []) if str(o or "").strip()],
        "item_names": [str(it.get("name") or "").strip() for it in (mod.get("items") or [])],
    }
    raw = json.dumps(payload, sort_keys=True, ensure_ascii=False).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def _normalize_label(text: str) -> str:
    return re.sub(r"[\s:]+", " ", (text or "").strip().lower()).strip()


def _norm_compare(text: str) -> str:
    """Normalize typographic quotes/spaces when checking whether a cell genuinely changed."""
    s = (text or "").strip()
    s = s.replace("\u2019", "'").replace("\u2018", "'").replace("\u201c", '"').replace("\u201d", '"')
    s = s.replace("\u00a0", " ")
    return re.sub(r"\s+", " ", s)


def _quote_sheet_title(title: str) -> str:
    escaped = title.replace("'", "''")
    return f"'{escaped}'"


def _run_gsheets_cmd(args: list[str], timeout: int = GSHEETS_TIMEOUT_SECONDS) -> tuple[bool, Any, str]:
    if not Path(GSHEETS_BIN).is_file():
        return False, None, f"Google Sheets CLI not found at {GSHEETS_BIN}"
    cmd = [GSHEETS_BIN, *args]
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return False, None, f"Google Sheets request timed out after {timeout}s"
    except OSError as exc:
        return False, None, f"Failed to run Google Sheets CLI: {exc}"

    stdout = (proc.stdout or "").strip()
    stderr = (proc.stderr or "").strip()
    if proc.returncode != 0:
        msg = stderr or stdout or f"gsheets exited with code {proc.returncode}"
        return False, None, msg

    if not stdout:
        return True, {}, ""
    try:
        return True, json.loads(stdout), ""
    except json.JSONDecodeError:
        return True, {"raw": stdout}, ""


def list_spreadsheet_sheets(spreadsheet_id: str) -> dict[str, Any]:
    """Read workbook title, URL, and tab list via gsheets readonly overview."""
    if not spreadsheet_id:
        return {"ok": False, "error": "Missing spreadsheet ID"}
    ok, data, err = _run_gsheets_cmd(["readonly", "overview", spreadsheet_id, "--json"])
    if not ok:
        return {"ok": False, "error": err}
    if not isinstance(data, dict):
        return {"ok": False, "error": "Unexpected response from Google Sheets"}
    sheets = []
    for sh in data.get("sheets", []):
        if not isinstance(sh, dict):
            continue
        sheets.append(
            {
                "sheet_id": int(sh.get("id", 0)),
                "title": str(sh.get("title", "")),
                "rows": int(sh.get("rows", 0)),
                "columns": int(sh.get("columns", 0)),
            }
        )
    return {
        "ok": True,
        "spreadsheet_id": str(data.get("spreadsheet_id") or data.get("id") or spreadsheet_id),
        "title": str(data.get("title") or ""),
        "spreadsheet_url": str(
            data.get("spreadsheet_url") or f"https://docs.google.com/spreadsheets/d/{spreadsheet_id}/edit"
        ),
        "sheets": sheets,
    }


def resolve_target_sheet(
    sheets: list[dict[str, Any]],
    preferred_id: int | None = None,
    preferred_title: str = "",
) -> dict[str, Any] | None:
    """Pick the active Course Map tab cleanly, preferring saved ID/title then any 'Course Map' tab."""
    if not sheets:
        return None
    if preferred_id is not None:
        for sh in sheets:
            if int(sh["sheet_id"]) == int(preferred_id):
                return sh
    if preferred_title:
        low = preferred_title.strip().lower()
        for sh in sheets:
            if sh["title"].strip().lower() == low:
                return sh
    # Prefer the newest tab whose name contains "course map"
    cmap_tabs = [sh for sh in sheets if "course map" in sh["title"].strip().lower()]
    if cmap_tabs:
        return cmap_tabs[-1]
    return sheets[-1]


def _analyze_sheet_rows(rows: list[list[Any]]) -> dict[str, Any]:
    """Inspect Columns A-D of an existing Course Map tab to locate every section & row anchor."""
    label_to_row: dict[str, int] = {}
    obj_rows: list[int] = []
    module_header_rows: list[tuple[int, str]] = []
    mod_desc_row: int | None = None
    mod_obj_rows: list[int] = []
    table_header_row: int | None = None
    item_rows: list[int] = []
    donor_blank_row: int | None = None

    for idx, row in enumerate(rows):
        col_a = str(row[0]).strip() if len(row) > 0 and row[0] is not None else ""
        col_b = str(row[1]).strip() if len(row) > 1 and row[1] is not None else ""
        col_c = str(row[2]).strip() if len(row) > 2 and row[2] is not None else ""
        col_d = str(row[3]).strip() if len(row) > 3 and row[3] is not None else ""

        if not col_a and not col_b and not col_c and not col_d:
            if donor_blank_row is None:
                donor_blank_row = idx
            continue

        norm_b = _normalize_label(col_b)
        if re.match(r"^module\s+\d+", norm_b):
            module_header_rows.append((idx, col_b))
            continue

        if not module_header_rows:
            if re.match(r"^course\s+objectives?\s+\d+", norm_b):
                obj_rows.append(idx)
            elif norm_b:
                label_to_row[norm_b] = idx
        elif len(module_header_rows) == 1:
            if norm_b == "module description" and mod_desc_row is None:
                mod_desc_row = idx
            elif norm_b.startswith("module objective"):
                mod_obj_rows.append(idx)
            elif norm_b == "outline" and _normalize_label(col_c) == "item name":
                table_header_row = idx
            elif table_header_row is not None and (col_b or col_c):
                item_rows.append(idx)

    first_module_row = module_header_rows[0][0] if module_header_rows else max(len(rows), 30)
    return {
        "label_to_row": label_to_row,
        "obj_rows": obj_rows,
        "first_module_row": first_module_row,
        "mod_desc_row": mod_desc_row,
        "mod_obj_rows": mod_obj_rows,
        "table_header_row": table_header_row,
        "item_rows": item_rows,
        "donor_blank_row": donor_blank_row if donor_blank_row is not None else 0,
        "nonempty_end": len(rows),
    }


def merge_sheet_manual_values_into_draft(
    draft: dict[str, Any],
    existing_rows: list[list[Any]],
) -> dict[str, Any]:
    """Merge manual fields already entered in the live sheet into the HTML-first draft.

    Manual fields (Cluster Code, Course Version, Duration, Badge, Project Lead,
    Video Producer, Video Counts, Links, Item Changes, Item Content Status) come from
    the existing sheet if populated, while HTML-derived fields stay fresh from HTML.
    """
    merged = json.loads(json.dumps(draft))
    analysis = _analyze_sheet_rows(existing_rows)
    label_to_row: dict[str, int] = analysis["label_to_row"]

    def cell(r: int, c: int) -> str:
        if 0 <= r < len(existing_rows) and c < len(existing_rows[r]) and existing_rows[r][c] is not None:
            return str(existing_rows[r][c]).strip()
        return ""

    for entry in merged.get("metadata", []):
        if entry.get("key") in AUTO_META_KEYS:
            continue
        r_idx = label_to_row.get(_normalize_label(entry.get("label", "")))
        if r_idx is not None:
            val = cell(r_idx, 2)
            if val != "":
                entry["value"] = val

    for entry in merged.get("links", []):
        r_idx = label_to_row.get(_normalize_label(entry.get("label", "")))
        if r_idx is not None:
            val = cell(r_idx, 2)
            if val != "":
                entry["value"] = val

    # Preserve Changes header + per-item Changes (Col A) and Content status (Col D) from existing sheet
    mod = merged.get("module") or {}
    if analysis["table_header_row"] is not None:
        hdr_a = cell(analysis["table_header_row"], 0)
        if hdr_a:
            mod["changes_header"] = hdr_a

    existing_by_outline: dict[str, tuple[str, str]] = {}
    existing_by_name: dict[str, tuple[str, str]] = {}
    for r_idx in analysis["item_rows"]:
        ch = cell(r_idx, 0)
        ol = cell(r_idx, 1)
        nm = cell(r_idx, 2)
        st = cell(r_idx, 3)
        if ol:
            existing_by_outline[ol.lower()] = (ch, st)
        if nm:
            existing_by_name[nm.lower()] = (ch, st)

    for it in mod.get("items", []):
        ol_key = str(it.get("outline") or "").strip().lower()
        nm_key = str(it.get("name") or "").strip().lower()
        found = existing_by_name.get(nm_key) or existing_by_outline.get(ol_key)
        if found:
            ch, st = found
            if ch:
                it["changes"] = ch
            if st:
                it["status"] = st

    return merged


def _copy_format_req(
    sheet_id: int,
    src_row: int,
    dst_start_row: int,
    dst_end_row: int,
    start_col: int = 0,
    end_col: int = 4,
    paste_type: str = "PASTE_FORMAT",
) -> dict[str, Any]:
    return {
        "copyPaste": {
            "source": {
                "sheetId": sheet_id,
                "startRowIndex": src_row,
                "endRowIndex": src_row + 1,
                "startColumnIndex": start_col,
                "endColumnIndex": end_col,
            },
            "destination": {
                "sheetId": sheet_id,
                "startRowIndex": dst_start_row,
                "endRowIndex": dst_end_row,
                "startColumnIndex": start_col,
                "endColumnIndex": end_col,
            },
            "pasteType": paste_type,
        }
    }


def plan_in_place_update(
    map_data: dict[str, Any],
    existing_rows: list[list[Any]],
    sheet_id: int,
    sheet_row_count: int,
    auto_mode: bool = False,
) -> dict[str, Any]:
    """Compute minimal, Columns A-D-only in-place updates against an existing Course Map tab.

    - In `auto_mode=True` (post-HTML save): merges manual fields from `existing_rows` first so
      only HTML-derived fields can ever change.
    - When row structure matches the existing tab (e.g., wording changed in objectives,
      description, audience, prerequisites, or item names), emits ONLY cell-level writes in
      Columns A-D — zero row shifts and zero changes to Columns E onward!
    - When objectives or items grow/shrink, adjusts rows cleanly and copies formatting strictly
      within Columns A-D (endColumnIndex <= 4).
    """
    effective = merge_sheet_manual_values_into_draft(map_data, existing_rows) if auto_mode else map_data
    analysis = _analyze_sheet_rows(existing_rows)
    label_to_row: dict[str, int] = analysis["label_to_row"]
    obj_rows: list[int] = analysis["obj_rows"]

    def orig_cell(r: int, c: int) -> str:
        if 0 <= r < len(existing_rows) and c < len(existing_rows[r]) and existing_rows[r][c] is not None:
            return str(existing_rows[r][c]).strip()
        return ""

    metadata_list = effective.get("metadata") if isinstance(effective.get("metadata"), list) else []
    links_list = effective.get("links") if isinstance(effective.get("links"), list) else []
    objectives_raw = effective.get("objectives") if isinstance(effective.get("objectives"), list) else []
    objectives = [str(o).strip() for o in objectives_raw if str(o).strip()]

    mod = effective.get("module") if isinstance(effective.get("module"), dict) else {}
    mod_title = str(mod.get("title") or "Module 1").strip()
    mod_desc = str(mod.get("description") or "").strip()
    mod_objs_raw = mod.get("objectives") if isinstance(mod.get("objectives"), list) else []
    mod_objs = [str(o).strip() for o in mod_objs_raw if str(o).strip()]
    changes_header = str(mod.get("changes_header") or "Changes").strip() or "Changes"
    items_raw = mod.get("items") if isinstance(mod.get("items"), list) else []
    items = [it for it in items_raw if isinstance(it, dict)]

    # Check if row counts fit the existing tab layout without inserting/shifting any rows
    obj_start_row = obj_rows[0] if obj_rows else 18
    existing_obj_slots = len(obj_rows) if obj_rows else 5
    extra_obj_rows = max(0, len(objectives) - existing_obj_slots)

    existing_mod_objs = analysis["mod_obj_rows"]
    existing_table_hdr = analysis["table_header_row"]
    existing_item_rows = analysis["item_rows"]
    mod_layout_unchanged = (
        extra_obj_rows == 0
        and analysis["mod_desc_row"] is not None
        and existing_table_hdr is not None
        and len(mod_objs) == len(existing_mod_objs)
    )

    changed_fields: list[dict[str, str]] = []
    raw_writes: list[tuple[int, int, str]] = []  # (0-based row, 0-based col, value)
    formula_writes: list[tuple[int, str]] = []  # (0-based row, "=LEN(C<row1>)")
    structural_requests: list[dict[str, Any]] = []

    def record_cell(r_idx: int, c_idx: int, new_val: str, field_label: str) -> None:
        old_val = orig_cell(r_idx, c_idx)
        if _norm_compare(old_val) != _norm_compare(new_val):
            raw_writes.append((r_idx, c_idx, new_val))
            changed_fields.append({"label": field_label, "before": old_val, "after": new_val})

    # 1. Top metadata rows (matched by Column B label; rows above obj_insert_at never shift)
    for entry in metadata_list:
        if not isinstance(entry, dict):
            continue
        label = str(entry.get("label") or "").strip()
        value = str(entry.get("value") if entry.get("value") is not None else "").strip()
        r_idx = label_to_row.get(_normalize_label(label))
        if r_idx is not None:
            record_cell(r_idx, 2, value, label.rstrip(":"))

    # 2. Course objectives rows (1..N) + Column D =LEN(C<row>) formula
    obj_insert_at = (obj_rows[-1] + 1) if obj_rows else (obj_start_row + existing_obj_slots)
    if extra_obj_rows > 0:
        structural_requests.append(
            {
                "insertDimension": {
                    "range": {
                        "sheetId": sheet_id,
                        "dimension": "ROWS",
                        "startIndex": obj_insert_at,
                        "endIndex": obj_insert_at + extra_obj_rows,
                    },
                    "inheritFromBefore": True,
                }
            }
        )

    total_obj_slots = existing_obj_slots + extra_obj_rows
    for i in range(total_obj_slots):
        r_idx = obj_start_row + i
        lbl = f"Course Objectives {i + 1}:"
        new_text = objectives[i] if i < len(objectives) else ""
        old_text = orig_cell(r_idx, 2) if i < existing_obj_slots else ""
        old_lbl = orig_cell(r_idx, 1) if i < existing_obj_slots else ""
        old_d = orig_cell(r_idx, 3) if i < existing_obj_slots else ""

        if old_lbl != lbl:
            raw_writes.append((r_idx, 1, lbl))
        if _norm_compare(old_text) != _norm_compare(new_text):
            raw_writes.append((r_idx, 2, new_text))
            changed_fields.append({"label": f"Course Objectives {i + 1}", "before": old_text, "after": new_text})

        desired_formula = f"=LEN(C{r_idx + 1})" if new_text else ""
        if desired_formula and old_d != desired_formula:
            formula_writes.append((r_idx, desired_formula))
        elif not desired_formula and old_d:
            raw_writes.append((r_idx, 3, ""))

    def shift(r: int) -> int:
        return r + extra_obj_rows if r >= obj_insert_at else r

    # 3. Links rows (Rows 25-29 shifted by extra_obj_rows if any)
    for entry in links_list:
        if not isinstance(entry, dict):
            continue
        label = str(entry.get("label") or "").strip()
        value = str(entry.get("value") if entry.get("value") is not None else "").strip()
        r_orig = label_to_row.get(_normalize_label(label))
        if r_orig is not None:
            r_dst = shift(r_orig)
            old_val = orig_cell(r_orig, 2)
            if old_val != value:
                raw_writes.append((r_dst, 2, value))
                changed_fields.append({"label": label.rstrip(":"), "before": old_val, "after": value})

    # 4. Single Module section
    mod_header_row = shift(analysis["first_module_row"])
    mod_desc_row = shift(analysis["mod_desc_row"]) if analysis["mod_desc_row"] is not None else (mod_header_row + 1)

    old_mod_title = orig_cell(analysis["first_module_row"], 1)
    if _norm_compare(old_mod_title) != _norm_compare(mod_title):
        raw_writes.append((mod_header_row, 1, mod_title))
        changed_fields.append({"label": "Module header", "before": old_mod_title, "after": mod_title})

    old_mod_desc = orig_cell(analysis["mod_desc_row"], 2) if analysis["mod_desc_row"] is not None else ""
    if _norm_compare(old_mod_desc) != _norm_compare(mod_desc):
        raw_writes.append((mod_desc_row, 2, mod_desc))
        changed_fields.append({"label": "Module description", "before": old_mod_desc, "after": mod_desc})

    if mod_layout_unchanged:
        # Fast, zero-row-shift path: update only changed cells in Module objectives & Item rows!
        for i, obj_text in enumerate(mod_objs):
            r_idx = existing_mod_objs[i]
            record_cell(r_idx, 2, obj_text, f"Module objective #{i + 1}")

        old_hdr_a = orig_cell(existing_table_hdr, 0)
        if old_hdr_a != changes_header:
            raw_writes.append((existing_table_hdr, 0, changes_header))
            changed_fields.append({"label": "Changes column header", "before": old_hdr_a, "after": changes_header})

        items_start = existing_table_hdr + 1
        max_items = max(len(items), len(existing_item_rows))
        needed_rows = items_start + max_items + 2
        if needed_rows > sheet_row_count:
            structural_requests.append(
                {
                    "appendDimension": {
                        "sheetId": sheet_id,
                        "dimension": "ROWS",
                        "length": needed_rows - sheet_row_count,
                    }
                }
            )
        if len(items) > len(existing_item_rows) and existing_item_rows:
            donor_item = existing_item_rows[-1]
            structural_requests.append(
                _copy_format_req(
                    sheet_id,
                    donor_item,
                    items_start + len(existing_item_rows),
                    items_start + len(items),
                    start_col=0,
                    end_col=4,
                    paste_type="PASTE_FORMAT",
                )
            )
            structural_requests.append(
                _copy_format_req(
                    sheet_id,
                    donor_item,
                    items_start + len(existing_item_rows),
                    items_start + len(items),
                    start_col=3,
                    end_col=4,
                    paste_type="PASTE_DATA_VALIDATION",
                )
            )

        for i in range(max_items):
            r_idx = items_start + i
            if i < len(items):
                it = items[i]
                ch = str(it.get("changes") or "").strip()
                ol = str(it.get("outline") or f"M1_L{i + 1}").strip()
                nm = str(it.get("name") or "").strip()
                st = str(it.get("status") if it.get("status") is not None else "").strip()
                record_cell(r_idx, 0, ch, f"{ol} changes")
                record_cell(r_idx, 1, ol, f"Item {i + 1} outline")
                record_cell(r_idx, 2, nm, f"{ol} item name")
                record_cell(r_idx, 3, st, f"{ol} status")
            else:
                # Item removed: clear A-D only on the extra tail row
                old_nm = orig_cell(r_idx, 2) or orig_cell(r_idx, 1)
                if any(orig_cell(r_idx, c) for c in range(4)):
                    for c in range(4):
                        raw_writes.append((r_idx, c, ""))
                    changed_fields.append({"label": f"Removed item ({old_nm})", "before": old_nm, "after": ""})
                    structural_requests.append(
                        _copy_format_req(
                            sheet_id,
                            analysis["donor_blank_row"],
                            r_idx,
                            r_idx + 1,
                            start_col=0,
                            end_col=4,
                            paste_type="PASTE_FORMAT",
                        )
                    )
    else:
        # Module objective count changed: rebuild the module objectives + table rows strictly in A:D
        cur = mod_desc_row + 1
        donor_mod_obj = shift(existing_mod_objs[0]) if existing_mod_objs else mod_desc_row
        donor_tbl_hdr = shift(existing_table_hdr) if existing_table_hdr is not None else cur
        donor_item = shift(existing_item_rows[0]) if existing_item_rows else (donor_tbl_hdr + 1)

        old_mod_end = max(
            [shift(r) for r in (existing_item_rows or existing_mod_objs or [analysis["first_module_row"] + 1])],
            default=cur,
        ) + 1
        new_mod_end = cur + len(mod_objs) + 1 + len(items)
        needed_rows = max(new_mod_end + 3, old_mod_end)
        if needed_rows > sheet_row_count + extra_obj_rows:
            structural_requests.append(
                {
                    "appendDimension": {
                        "sheetId": sheet_id,
                        "dimension": "ROWS",
                        "length": needed_rows - (sheet_row_count + extra_obj_rows),
                    }
                }
            )

        # Preserve formatting cleanly in Columns A-D only
        if mod_objs:
            structural_requests.append(
                _copy_format_req(sheet_id, donor_mod_obj, cur, cur + len(mod_objs), 0, 4, "PASTE_FORMAT")
            )
        new_tbl_hdr = cur + len(mod_objs)
        structural_requests.append(
            _copy_format_req(sheet_id, donor_tbl_hdr, new_tbl_hdr, new_tbl_hdr + 1, 0, 4, "PASTE_FORMAT")
        )
        new_items_start = new_tbl_hdr + 1
        if items:
            structural_requests.append(
                _copy_format_req(sheet_id, donor_item, new_items_start, new_items_start + len(items), 0, 4, "PASTE_FORMAT")
            )
            structural_requests.append(
                _copy_format_req(
                    sheet_id, donor_item, new_items_start, new_items_start + len(items), 3, 4, "PASTE_DATA_VALIDATION"
                )
            )
        if new_mod_end < old_mod_end:
            structural_requests.append(
                _copy_format_req(
                    sheet_id, analysis["donor_blank_row"], new_mod_end, old_mod_end, 0, 4, "PASTE_FORMAT"
                )
            )

        for i, obj_text in enumerate(mod_objs):
            r_idx = cur + i
            raw_writes.extend([(r_idx, 0, ""), (r_idx, 1, f"Module objective #{i + 1}:"), (r_idx, 2, obj_text), (r_idx, 3, "")])
        changed_fields.append(
            {
                "label": "Module objectives",
                "before": f"{len(existing_mod_objs)} objectives",
                "after": f"{len(mod_objs)} objectives",
            }
        )
        raw_writes.extend(
            [
                (new_tbl_hdr, 0, changes_header),
                (new_tbl_hdr, 1, "Outline"),
                (new_tbl_hdr, 2, "Item Name"),
                (new_tbl_hdr, 3, "Content status"),
            ]
        )
        for i, it in enumerate(items):
            r_idx = new_items_start + i
            raw_writes.extend(
                [
                    (r_idx, 0, str(it.get("changes") or "").strip()),
                    (r_idx, 1, str(it.get("outline") or f"M1_L{i + 1}").strip()),
                    (r_idx, 2, str(it.get("name") or "").strip()),
                    (r_idx, 3, str(it.get("status") if it.get("status") is not None else "").strip()),
                ]
            )
        for r_idx in range(new_mod_end, old_mod_end):
            for c in range(4):
                raw_writes.append((r_idx, c, ""))

    # Deduplicate changed_fields by label while keeping order
    seen_labels: set[str] = set()
    unique_changes: list[dict[str, str]] = []
    for ch in changed_fields:
        if ch["label"] not in seen_labels:
            seen_labels.add(ch["label"])
            unique_changes.append(ch)

    return {
        "has_changes": bool(raw_writes or formula_writes),
        "changed_fields": unique_changes,
        "raw_writes": raw_writes,
        "formula_writes": formula_writes,
        "structural_requests": structural_requests,
        "effective_draft": effective,
    }


def _col_letter(c_idx: int) -> str:
    return ("A", "B", "C", "D")[c_idx]


def inspect_target_tab_and_diff(
    spreadsheet_id: str,
    draft: dict[str, Any],
    preferred_sheet_id: int | None = None,
    preferred_sheet_title: str = "",
) -> dict[str, Any]:
    """Read-only: load tabs, resolve target tab, merge sheet manual fields, and diff A-D."""
    ov = list_spreadsheet_sheets(spreadsheet_id)
    if not ov.get("ok"):
        return {"ok": False, "error": ov.get("error") or "Could not load tabs from Google Sheets."}

    sheets = ov.get("sheets", [])
    target = resolve_target_sheet(sheets, preferred_sheet_id, preferred_sheet_title)
    if target is None:
        return {"ok": False, "error": "No tabs found in this spreadsheet."}

    src_id = int(target["sheet_id"])
    src_title = str(target["title"])
    src_rows = max(int(target.get("rows") or 80), 60)

    read_range = f"{_quote_sheet_title(src_title)}!A1:D{min(src_rows, 250)}"
    ok, existing_rows, err = _run_gsheets_cmd(
        ["readonly", "read", spreadsheet_id, read_range, "--value-render-option", "FORMULA", "--json"]
    )
    if not ok or not isinstance(existing_rows, list):
        return {"ok": False, "error": err or f'Failed to read columns A-D from "{src_title}".'}

    merged_draft = merge_sheet_manual_values_into_draft(draft, existing_rows)
    plan = plan_in_place_update(
        map_data=merged_draft,
        existing_rows=existing_rows,
        sheet_id=src_id,
        sheet_row_count=src_rows,
        auto_mode=False,
    )

    return {
        "ok": True,
        "spreadsheet_id": ov["spreadsheet_id"],
        "title": ov["title"],
        "spreadsheet_url": ov["spreadsheet_url"],
        "sheets": sheets,
        "target_sheet": target,
        "merged_draft": merged_draft,
        "has_changes": plan["has_changes"],
        "pending_changes": plan["changed_fields"],
    }


def sync_course_map_in_place(
    spreadsheet_id: str,
    target_sheet_id: int | None,
    target_sheet_title: str,
    map_data: dict[str, Any],
    auto_mode: bool = False,
) -> dict[str, Any]:
    """Update ONLY Columns A-D in place on the target Course Map tab if changes are needed."""
    sid = (spreadsheet_id or "").strip()
    if not sid:
        return {"ok": False, "updated": False, "error": "Missing Google Spreadsheet ID."}

    ov = list_spreadsheet_sheets(sid)
    if not ov.get("ok"):
        return {"ok": False, "updated": False, "error": ov.get("error") or "Could not inspect spreadsheet."}

    sheets: list[dict[str, Any]] = ov.get("sheets", [])
    target = resolve_target_sheet(sheets, target_sheet_id, target_sheet_title)
    if target is None:
        return {"ok": False, "updated": False, "error": "No tabs found in this spreadsheet."}

    t_id = int(target["sheet_id"])
    t_title = str(target["title"])
    t_rows = max(int(target.get("rows") or 80), 60)
    sheet_url = f"https://docs.google.com/spreadsheets/d/{sid}/edit#gid={t_id}"

    read_range = f"{_quote_sheet_title(t_title)}!A1:D{min(t_rows, 250)}"
    ok, existing_rows, err = _run_gsheets_cmd(
        ["readonly", "read", sid, read_range, "--value-render-option", "FORMULA", "--json"]
    )
    if not ok or not isinstance(existing_rows, list):
        return {"ok": False, "updated": False, "error": err or f'Failed to read "{t_title}" columns A-D.'}

    plan = plan_in_place_update(
        map_data=map_data,
        existing_rows=existing_rows,
        sheet_id=t_id,
        sheet_row_count=t_rows,
        auto_mode=auto_mode,
    )

    if not plan["has_changes"]:
        return {
            "ok": True,
            "updated": False,
            "spreadsheet_id": sid,
            "spreadsheet_title": ov.get("title", ""),
            "sheet_id": t_id,
            "sheet_title": t_title,
            "sheet_url": sheet_url,
            "changed_fields": [],
            "columns": "A:D",
        }

    with tempfile.TemporaryDirectory(prefix="crh-coursemap-sync-") as tmpdir:
        tmp_path = Path(tmpdir)

        # 1. Structural / formatting adjustments strictly in Columns A:D (only if row counts changed)
        if plan["structural_requests"]:
            fmt_file = tmp_path / "format.json"
            fmt_file.write_text(json.dumps({"requests": plan["structural_requests"]}), encoding="utf-8")
            ok, _, err = _run_gsheets_cmd(["mutate", "raw-batch", sid, "-f", str(fmt_file), "--json"])
            if not ok:
                return {"ok": False, "updated": False, "error": f'Formatting update on "{t_title}" failed: {err}'}

        quoted_t = _quote_sheet_title(t_title)

        # 2. Coalesced RAW batch update for changed text cells in Columns A:D
        if plan["raw_writes"]:
            ops = [
                {
                    "op": "write",
                    "range": f"{quoted_t}!{_col_letter(c_idx)}{r_idx + 1}",
                    "data": [[val]],
                }
                for r_idx, c_idx, val in plan["raw_writes"]
            ]
            raw_file = tmp_path / "values_raw.json"
            raw_file.write_text(json.dumps(ops), encoding="utf-8")
            ok, _, err = _run_gsheets_cmd(
                ["mutate", "batch", sid, "-f", str(raw_file), "--value-input", "RAW", "--json"]
            )
            if not ok:
                return {"ok": False, "updated": False, "error": f'Updating Columns A-D on "{t_title}" failed: {err}'}

        # 3. Trusted =LEN(C<row>) formulas on Course Objectives rows (Column D only)
        if plan["formula_writes"]:
            f_ops = [
                {
                    "op": "write",
                    "range": f"{quoted_t}!D{r_idx + 1}",
                    "data": [[f_str]],
                }
                for r_idx, f_str in plan["formula_writes"]
            ]
            f_file = tmp_path / "formulas.json"
            f_file.write_text(json.dumps(f_ops), encoding="utf-8")
            ok, _, err = _run_gsheets_cmd(
                ["mutate", "batch", sid, "-f", str(f_file), "--value-input", "USER_ENTERED", "--json"]
            )
            if not ok:
                return {
                    "ok": False,
                    "updated": True,
                    "error": f'Updated text in "{t_title}", but character-count formulas failed: {err}',
                    "sheet_id": t_id,
                    "sheet_title": t_title,
                    "sheet_url": sheet_url,
                }

    return {
        "ok": True,
        "updated": True,
        "spreadsheet_id": sid,
        "spreadsheet_title": ov.get("title", ""),
        "sheet_id": t_id,
        "sheet_title": t_title,
        "sheet_url": sheet_url,
        "changed_fields": plan["changed_fields"],
        "cells_updated": len(plan["raw_writes"]) + len(plan["formula_writes"]),
        "columns": "A:D",
    }


def course_map_to_csv(map_data: dict[str, Any]) -> str:
    """Serialize Columns A-D of a course map draft into clean CSV text."""
    buf = io.StringIO()
    writer = csv.writer(buf)
    for entry in map_data.get("metadata", []):
        writer.writerow(["", entry.get("label", ""), entry.get("value", ""), ""])
    for idx, obj in enumerate(map_data.get("objectives", []), start=1):
        text = str(obj or "")
        writer.writerow(["", f"Course Objectives {idx}:", text, str(len(text)) if text else ""])
    writer.writerow(["", "", "", ""])
    for entry in map_data.get("links", []):
        writer.writerow(["", entry.get("label", ""), entry.get("value", ""), ""])
    writer.writerow(["", "", "", ""])
    mod = map_data.get("module") or {}
    writer.writerow(["", mod.get("title", "Module 1"), "", ""])
    writer.writerow(["", "Module description:", mod.get("description", ""), ""])
    for idx, obj in enumerate(mod.get("objectives", []), start=1):
        writer.writerow(["", f"Module objective #{idx}:", str(obj or ""), ""])
    writer.writerow([mod.get("changes_header", "Changes"), "Outline", "Item Name", "Content status"])
    for it in mod.get("items", []):
        writer.writerow([it.get("changes", ""), it.get("outline", ""), it.get("name", ""), it.get("status", "")])
    return buf.getvalue()
