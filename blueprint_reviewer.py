#!/usr/bin/env python3
"""Blueprint Gap Review engine for CLS ID Hub.

Reads a course's Technical Architect / SME Blueprint Google Doc (parent tab plus
nested lesson subtabs via the internal `gdocs` CLI), compares it deterministically
against live course HTML and synced Markdown pages, persists per-proposal
Accept/Reject/Queue decisions outside the Git repository, and generates atomic
HTML + Markdown patches for auto-applicable gaps so HTML, local Markdown, and
Google Docs remain a single source of truth.
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import hashlib
import html
import json
import os
import re
import subprocess
import threading
import urllib.parse
from pathlib import Path
from typing import Any

import sync_engine

APP_DIR = Path(__file__).resolve().parent
GDOCS_BIN = os.environ.get(
    "COURSE_REVIEW_GDOCS_BIN",
    "/google/bin/releases/gemini-agents-gdocs/gdocs",
)
GDOCS_READ_TIMEOUT_SECONDS = 90

# Known default blueprint URLs (with resource keys when domain-shared) so courses
# work out of the box on first click even when course_manifest.yaml omits resourcekey.
DEFAULT_BLUEPRINTS: dict[str, dict[str, Any]] = {
    "P-MRAGSD-A": {
        "doc_id": "1jEMU9BgIzlIx0cUQcb3p9vPLjZZukNVa6xrOLzc-7eI",
        "resource_key": "0-a3WIj3X5EXXEN3CduQHs2Q",
        "tab_id": "t.lgxn64mx9rtv",
        "tab_title": "v2.1: Mitigate the Risks of Agentic Systems",
        "doc_title": "Agent Security Course Outline",
        "include_subtabs": True,
    },
}

_BP_LOCKS_GUARD = threading.Lock()
_BP_LOCKS: dict[str, threading.Lock] = {}

DOC_URL_RE = re.compile(r"/document/d/([A-Za-z0-9_-]{20,})")
TAB_ROW_RE = re.compile(
    r"^(t\.[A-Za-z0-9_-]+)\s{2,}(.+?)\s{2,}(\d+)\s+(\d+)\s*$"
)
MD_URL_RE = re.compile(r"https?://[^\s\)>\"'`]+")
STOP_WORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "does", "for",
    "from", "has", "have", "how", "if", "in", "into", "is", "it", "its", "of",
    "on", "or", "so", "that", "the", "their", "them", "they", "this", "to",
    "what", "when", "where", "which", "who", "why", "with", "you", "your",
}


def _get_course_lock(course_code: str) -> threading.Lock:
    with _BP_LOCKS_GUARD:
        lock = _BP_LOCKS.get(course_code)
        if lock is None:
            lock = threading.Lock()
            _BP_LOCKS[course_code] = lock
        return lock


def _now_iso() -> str:
    return dt.datetime.now(tz=dt.timezone.utc).isoformat()


def _safe_course_stem(course_code: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]", "_", course_code)


def blueprint_store_path(course_code: str) -> Path:
    return sync_engine.REVIEWS_DIR / f"{_safe_course_stem(course_code)}.blueprint.json"


def _atomic_write_json(path: Path, payload: Any) -> None:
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


def parse_gdocs_url(raw: str) -> dict[str, str]:
    """Extract doc_id, resource_key, and tab_id from a Google Docs URL or bare ID."""
    val = (raw or "").strip()
    if not val:
        return {"doc_id": "", "resource_key": "", "tab_id": "", "doc_url": ""}

    doc_id = ""
    resource_key = ""
    tab_id = ""

    m = DOC_URL_RE.search(val)
    if m:
        doc_id = m.group(1)
        parsed = urllib.parse.urlsplit(val)
        qs = urllib.parse.parse_qs(parsed.query)
        resource_key = (qs.get("resourcekey") or qs.get("resource_key") or [""])[0].strip()
        tab_id = (qs.get("tab") or [""])[0].strip()
    elif re.fullmatch(r"[A-Za-z0-9_-]{20,}", val):
        doc_id = val

    return {
        "doc_id": doc_id,
        "resource_key": resource_key,
        "tab_id": tab_id,
        "doc_url": build_gdocs_url(doc_id, resource_key=resource_key, tab_id=tab_id),
    }


def build_gdocs_url(doc_id: str, *, resource_key: str = "", tab_id: str = "") -> str:
    if not doc_id:
        return ""
    params: list[tuple[str, str]] = []
    if resource_key:
        params.append(("resourcekey", resource_key))
    if tab_id:
        params.append(("tab", tab_id))
    q = urllib.parse.urlencode(params)
    return f"https://docs.google.com/document/d/{doc_id}/edit" + (f"?{q}" if q else "")


def detect_manifest_blueprint(course_dir: Path, course_code: str) -> dict[str, Any]:
    """Auto-detect a Blueprint Google Doc URL + tab from course_manifest.yaml or defaults."""
    base: dict[str, Any] = {
        "doc_id": "",
        "resource_key": "",
        "tab_id": "",
        "tab_title": "",
        "doc_title": "",
        "doc_url": "",
        "include_subtabs": True,
        "lesson_subtab_hints": {},
        "source": "",
    }
    default_cfg = DEFAULT_BLUEPRINTS.get(course_code)
    if default_cfg:
        base.update(default_cfg)
        base["source"] = "default"

    manifest_path = course_dir / "course_manifest.yaml"
    if manifest_path.is_file():
        try:
            text = manifest_path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            text = ""
        m_out = re.search(r"#\s*Outline:\s*(https://docs\.google\.com/document/d/\S+)", text)
        if m_out:
            parsed = parse_gdocs_url(m_out.group(1))
            if parsed["doc_id"]:
                if not base["doc_id"] or base["doc_id"] == parsed["doc_id"]:
                    base["doc_id"] = parsed["doc_id"]
                    if parsed["tab_id"]:
                        base["tab_id"] = parsed["tab_id"]
                    if parsed["resource_key"]:
                        base["resource_key"] = parsed["resource_key"]
                    base["source"] = base["source"] or "manifest"
        # Extract per-lesson research_notes tab hints
        lesson_num: int | None = None
        for line in text.splitlines():
            m_ln = re.match(r"^\s*-\s*lesson_number:\s*(\d+)", line)
            if m_ln:
                lesson_num = int(m_ln.group(1))
                continue
            m_rn = re.match(r'^\s*research_notes:\s*["\']?(https://docs\.google\.com/\S+?)["\']?\s*$', line)
            if m_rn and lesson_num is not None:
                p_rn = parse_gdocs_url(m_rn.group(1))
                if p_rn["tab_id"]:
                    base["lesson_subtab_hints"][str(lesson_num)] = p_rn["tab_id"]

    if base["doc_id"]:
        base["doc_url"] = build_gdocs_url(
            base["doc_id"],
            resource_key=base.get("resource_key", ""),
            tab_id=base.get("tab_id", ""),
        )
    return base


def _run_gdocs_cmd(args: list[str], timeout: int = GDOCS_READ_TIMEOUT_SECONDS) -> tuple[bool, str, str]:
    if not Path(GDOCS_BIN).is_file():
        return False, "", f"gdocs CLI not found at {GDOCS_BIN}"
    try:
        proc = subprocess.run(
            [GDOCS_BIN, *args],
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return False, "", f"Timed out reading Google Doc after {timeout}s"
    except OSError as exc:
        return False, "", str(exc)

    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "").strip()
        lines = [ln.strip() for ln in err.splitlines() if ln.strip() and not ln.strip().startswith("WARNING:")]
        return False, proc.stdout, (lines[-1] if lines else f"gdocs exited with status {proc.returncode}")
    return True, proc.stdout, proc.stderr


def parse_list_tabs_output(raw: str) -> list[dict[str, Any]]:
    """Parse `gdocs readonly list-tabs` tabular output (or JSON) with parent nesting."""
    stripped = (raw or "").strip()
    if not stripped:
        return []

    if stripped.startswith("[") or stripped.startswith("{"):
        try:
            data = json.loads(stripped)
            raw_tabs = data if isinstance(data, list) else data.get("tabs", [])
            tabs_out: list[dict[str, Any]] = []
            for item in raw_tabs:
                if not isinstance(item, dict):
                    continue
                tabs_out.append(
                    {
                        "tab_id": str(item.get("tab_id") or item.get("id") or ""),
                        "title": str(item.get("title") or ""),
                        "index": int(item.get("index", 0) or 0),
                        "nesting": int(item.get("nesting", 0) or 0),
                        "parent_tab_id": str(item.get("parent_tab_id") or ""),
                    }
                )
            return _attach_parent_tabs(tabs_out)
        except json.JSONDecodeError:
            pass

    tabs: list[dict[str, Any]] = []
    for line in stripped.splitlines():
        s = line.strip()
        if not s or s.startswith("Tab ID") or s.startswith("---"):
            continue
        m = TAB_ROW_RE.match(s)
        if m:
            tid, title_part, idx_s, nest_s = m.groups()
            tabs.append(
                {
                    "tab_id": tid.strip(),
                    "title": title_part.strip(),
                    "index": int(idx_s),
                    "nesting": int(nest_s),
                    "parent_tab_id": "",
                }
            )
            continue
        # Fallback for lines with emoji column or shorter gaps
        parts = re.split(r"\s{2,}", s)
        if len(parts) >= 4 and parts[0].startswith("t."):
            try:
                nest_val = int(parts[-1])
                idx_val = int(parts[-2])
                title_val = parts[1].strip()
                tabs.append(
                    {
                        "tab_id": parts[0].strip(),
                        "title": title_val,
                        "index": idx_val,
                        "nesting": nest_val,
                        "parent_tab_id": "",
                    }
                )
            except ValueError:
                continue
    return _attach_parent_tabs(tabs)


def _attach_parent_tabs(tabs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    stack: list[tuple[int, str]] = []
    for tab in tabs:
        nest = int(tab.get("nesting", 0))
        while stack and stack[-1][0] >= nest:
            stack.pop()
        if not tab.get("parent_tab_id"):
            tab["parent_tab_id"] = stack[-1][1] if stack else ""
        stack.append((nest, tab["tab_id"]))
    return tabs


def list_blueprint_tabs(doc_id: str, resource_key: str = "") -> dict[str, Any]:
    args = ["readonly", "list-tabs", doc_id]
    if resource_key:
        args.extend(["--resource-key", resource_key])
    ok, stdout, err = _run_gdocs_cmd(args)
    if not ok:
        return {"ok": False, "error": err or "Could not list Google Doc tabs", "tabs": []}
    tabs = parse_list_tabs_output(stdout)
    return {"ok": True, "tabs": tabs}


def read_blueprint_tab(doc_id: str, tab_id: str, resource_key: str = "") -> dict[str, Any]:
    args = ["readonly", "read", doc_id, "--tab", tab_id, "--comments=false"]
    if resource_key:
        args.extend(["--resource-key", resource_key])
    ok, stdout, err = _run_gdocs_cmd(args)
    if not ok:
        return {"ok": False, "error": err or f"Could not read tab {tab_id}", "content": ""}
    return {"ok": True, "content": stdout}


def get_child_subtabs(tabs: list[dict[str, Any]], parent_tab_id: str) -> list[dict[str, Any]]:
    return [t for t in tabs if t.get("parent_tab_id") == parent_tab_id]


# ---------------------------------------------------------------------------
# Text normalization & Markdown/HTML extraction helpers
# ---------------------------------------------------------------------------

def _norm(text: str) -> str:
    return sync_engine.normalize_plain_text(text or "").lower()


def _strip_md(text: str) -> str:
    s = text or ""
    s = re.sub(r"\[([^\]]+)\]\([^\)]+\)", r"\1", s)
    s = re.sub(r"\\([\[\]\(\)\*\_\`])", r"\1", s)
    s = re.sub(r"[*_`]+", "", s)
    s = re.sub(r"\[\d+\]", "", s)
    return sync_engine.normalize_plain_text(s)


def _strip_html(text: str) -> str:
    s = re.sub(r"<style\b[^>]*>.*?</style>", " ", text or "", flags=re.I | re.S)
    s = re.sub(r"<script\b[^>]*>.*?</script>", " ", s, flags=re.I | re.S)
    s = re.sub(r"<[^>]+>", " ", s)
    return sync_engine.normalize_plain_text(html.unescape(s))


def _tokens(text: str) -> set[str]:
    return {
        w
        for w in re.findall(r"[a-z0-9]{3,}", _norm(_strip_md(text)))
        if w not in STOP_WORDS
    }


def _normalize_url_key(url: str) -> str:
    u = (url or "").strip().rstrip(".,;:")
    u = u.split("#", 1)[0]
    u = u.rstrip("/").lower()
    u = u.replace("https://docs.cloud.google.com/", "https://cloud.google.com/")
    return u


def _split_md_sections(md_text: str) -> list[dict[str, Any]]:
    """Split Markdown into ordered heading sections."""
    sections: list[dict[str, Any]] = []
    cur_level = 0
    cur_title = ""
    cur_lines: list[str] = []
    for line in (md_text or "").splitlines():
        m = re.match(r"^(#{1,6})\s+(.+?)\s*$", line)
        if m:
            if cur_title or cur_lines:
                sections.append(
                    {
                        "level": cur_level,
                        "title": cur_title,
                        "body": "\n".join(cur_lines).strip(),
                    }
                )
            cur_level = len(m.group(1))
            cur_title = _strip_md(m.group(2))
            cur_lines = []
        else:
            cur_lines.append(line)
    if cur_title or cur_lines:
        sections.append(
            {
                "level": cur_level,
                "title": cur_title,
                "body": "\n".join(cur_lines).strip(),
            }
        )
    return sections


def _parse_md_tables(md_text: str) -> list[dict[str, Any]]:
    """Extract all Markdown pipe tables along with their nearest preceding heading."""
    lines = (md_text or "").splitlines()
    tables: list[dict[str, Any]] = []
    current_heading = ""
    i = 0
    while i < len(lines):
        m_h = re.match(r"^#{1,6}\s+(.+?)\s*$", lines[i])
        if m_h:
            current_heading = _strip_md(m_h.group(1))
            i += 1
            continue
        if (
            lines[i].strip().startswith("|")
            and i + 1 < len(lines)
            and re.match(r"^\|\s*[-:]+", lines[i + 1].strip())
        ):
            headers = [_strip_md(c) for c in lines[i].strip().strip("|").split("|")]
            i += 2
            rows: list[list[str]] = []
            raw_rows: list[list[str]] = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                raw_cells = [c.strip() for c in lines[i].strip().strip("|").split("|")]
                rows.append([_strip_md(c) for c in raw_cells])
                raw_rows.append(raw_cells)
                i += 1
            if headers and rows:
                tables.append(
                    {
                        "heading": current_heading,
                        "headers": headers,
                        "rows": rows,
                        "raw_rows": raw_rows,
                    }
                )
            continue
        i += 1
    return tables


def _extract_html_comparison_boards(html_text: str) -> list[dict[str, Any]]:
    """Parse `.product-comparison-board` blocks from lesson HTML."""
    boards: list[dict[str, Any]] = []
    for m in re.finditer(
        r'<div\b[^>]*class="[^"]*product-comparison-board[^"]*"[^>]*>',
        html_text,
        re.I,
    ):
        start = m.start()
        # Find balanced closing div
        end = _find_matching_tag_end(html_text, start, "div")
        if end == -1:
            continue
        block = html_text[start:end]
        id_m = re.search(r'\bid="([^"]+)"', block[:220])
        board_id = id_m.group(1) if id_m else ""
        corner_m = re.search(r'class="product-comp-corner-label"[^>]*>(.*?)</div>', block, re.S)
        corner = _strip_html(corner_m.group(1)) if corner_m else ""
        dims = [_strip_html(d) for d in re.findall(r'class="product-comp-dim-label"[^>]*>(.*?)</div>', block, re.S)]
        titles = [_strip_html(t) for t in re.findall(r'class="product-comp-title"[^>]*>(.*?)</h\d>', block, re.S)]
        boards.append(
            {
                "id": board_id,
                "start": start,
                "end": end,
                "corner": corner,
                "dims": dims,
                "titles": titles,
                "block": block,
            }
        )
    return boards


def _find_matching_tag_end(html_text: str, start_idx: int, tag_name: str) -> int:
    tag_re = re.compile(rf"<(/?){re.escape(tag_name)}\b[^>]*>", re.I)
    depth = 0
    for m in tag_re.finditer(html_text, start_idx):
        if m.group(1) == "/":
            depth -= 1
            if depth == 0:
                return m.end()
        else:
            if not m.group(0).endswith("/>"):
                depth += 1
    return -1


def _extract_html_tables_text(html_text: str) -> list[dict[str, Any]]:
    tables: list[dict[str, Any]] = []
    for m in re.finditer(r"<table\b[^>]*>(.*?)</table>", html_text, re.I | re.S):
        inner = m.group(1)
        headers = [_strip_html(h) for h in re.findall(r"<th\b[^>]*>(.*?)</th>", inner, re.I | re.S)]
        rows = []
        for rm in re.finditer(r"<tr\b[^>]*>(.*?)</tr>", inner, re.I | re.S):
            cells = [_strip_html(c) for c in re.findall(r"<td\b[^>]*>(.*?)</td>", rm.group(1), re.I | re.S)]
            if cells:
                rows.append(cells)
        tables.append({"headers": headers, "rows": rows, "start": m.start(), "end": m.end()})
    return tables


def _extract_html_spot_illustrations(html_text: str) -> list[dict[str, str]]:
    body = re.sub(r"<style\b[^>]*>.*?</style>", "", html_text, flags=re.I | re.S)
    body = re.sub(r"<script\b[^>]*>.*?</script>", "", body, flags=re.I | re.S)
    out: list[dict[str, str]] = []
    for m in re.finditer(r'<(?:figure|div)\b[^>]*spot-illustration[^>]*>.*?</(?:figure|div)>', body, re.I | re.S):
        blk = m.group(0)
        id_m = re.search(r'\bid="([^"]+)"', blk)
        alt_m = re.search(r'\balt="([^"]+)"', blk)
        out.append({"id": id_m.group(1) if id_m else "", "alt": html.unescape(alt_m.group(1)) if alt_m else ""})
    return out


def _extract_html_hrefs(html_text: str) -> set[str]:
    body = re.sub(r"<style\b[^>]*>.*?</style>", "", html_text, flags=re.I | re.S)
    body = re.sub(r"<script\b[^>]*>.*?</script>", "", body, flags=re.I | re.S)
    urls = re.findall(r'href="(https?://[^"]+)"', body, re.I)
    return {_normalize_url_key(u) for u in urls}


def _extract_html_objectives(html_text: str) -> list[str]:
    objs = [_strip_html(o) for o in re.findall(r'class="objective-text"[^>]*>(.*?)</div>', html_text, re.I | re.S)]
    if objs:
        return [o for o in objs if o]
    m = re.search(r'id="course-objectives".*?</section>', html_text, re.I | re.S)
    if m:
        return [_strip_html(li) for li in re.findall(r"<li\b[^>]*>(.*?)</li>", m.group(0), re.I | re.S) if _strip_html(li)]
    return []


def _extract_subtab_knowledge_checks(md_text: str) -> list[dict[str, Any]]:
    sections = _split_md_sections(md_text)
    in_kc = False
    questions: list[dict[str, Any]] = []
    for sec in sections:
        if sec["level"] == 2:
            in_kc = sec["title"].lower().startswith("knowledge check")
            continue
        if in_kc and sec["level"] == 3 and sec["title"].lower().startswith("question"):
            stem_m = re.search(r"\*\*Stem\*\*:\s*(.+)", sec["body"])
            stem = _strip_md(stem_m.group(1)) if stem_m else _strip_md(sec["body"].splitlines()[0] if sec["body"] else "")
            ans_m = re.search(r"\*\*Correct Answer\*\*:\s*`?([A-D])`?", sec["body"])
            questions.append(
                {
                    "title": sec["title"],
                    "stem": stem,
                    "correct": ans_m.group(1) if ans_m else "",
                    "raw": sec["body"],
                }
            )
    return questions


def _extract_subtab_discovery_questions(md_text: str) -> list[dict[str, str]]:
    sections = _split_md_sections(md_text)
    out: list[dict[str, str]] = []
    for sec in sections:
        if sec["level"] == 2 and sec["title"].lower().startswith("discovery question"):
            for m in re.finditer(r"^\d+\.\s+\*\*([^*]+)\*\*:\s*(.+)$", sec["body"], re.M):
                out.append({"title": _strip_md(m.group(1)), "prompt": _strip_md(m.group(2))})
    return out


def _extract_subtab_further_refs(md_text: str) -> list[dict[str, str]]:
    sections = _split_md_sections(md_text)
    items: list[dict[str, str]] = []
    for sec in sections:
        if sec["level"] == 2 and "further references request" in sec["title"].lower():
            cur_group = "SME confirmation"
            for line in sec["body"].splitlines():
                m_grp = re.match(r"^-\s+\*\*([^*]+)\*\*:\s*$", line.strip())
                if m_grp:
                    cur_group = _strip_md(m_grp.group(1))
                    continue
                m_sub = re.match(r"^\s{2,}-\s+(.+)$", line)
                if m_sub:
                    txt = _strip_md(m_sub.group(1))
                    if txt.lower().startswith("not applicable"):
                        continue
                    items.append({"group": cur_group, "text": txt})
    return items


def _extract_subtab_verified_claims(md_text: str) -> list[dict[str, str]]:
    sections = _split_md_sections(md_text)
    claims: list[dict[str, str]] = []
    for sec in sections:
        if sec["level"] == 2 and "verified claims" in sec["title"].lower():
            cur: dict[str, str] | None = None
            for line in sec["body"].splitlines():
                m_head = re.match(r"^\d+\.\s+\*\*`?\[(\d+)\]`?\s*(.+?)\*\*\s*[—-]\s*(.+)$", line.strip())
                if m_head:
                    if cur and cur.get("url"):
                        claims.append(cur)
                    cur = {
                        "num": m_head.group(1),
                        "title": _strip_md(m_head.group(2)),
                        "source": _strip_md(m_head.group(3)),
                        "url": "",
                        "excerpt": "",
                    }
                    continue
                if cur is not None:
                    m_url = re.search(r"\*\*URL\*\*:\s*`?(https?://[^\s`]+)`?", line)
                    if m_url:
                        cur["url"] = m_url.group(1).strip()
                    m_ex = re.search(r"\*\*Verification Excerpt\*\*:\s*(.+)", line)
                    if m_ex:
                        cur["excerpt"] = _strip_md(m_ex.group(1))
            if cur and cur.get("url"):
                claims.append(cur)
    return claims


def _extract_three_agent_topology(md_text: str) -> list[dict[str, str]]:
    """Extract 3-up agent card specs from a subtab's Training Scenario section."""
    m = re.search(
        r"Three-agent topology[^\n]*:\s*\n((?:\s+\d+\.\s+.+\n?)+)",
        md_text,
        re.I,
    )
    if not m:
        return []
    cards: list[dict[str, str]] = []
    for line in m.group(1).splitlines():
        lm = re.match(r"^\s*\d+\.\s+\*\*([^*]+)\*\*:\s*(.+)$", line.strip())
        if not lm:
            continue
        name = _strip_md(lm.group(1))
        rest = lm.group(2).strip()
        trusts = ""
        controls = ""
        m_tr = re.search(r"\*What it trusts\*:\s*([^\*]+?)(?=\*Who controls its input\*:|$)", rest, re.I)
        m_ct = re.search(r"\*Who controls its input\*:\s*(.+)$", rest, re.I)
        role_part = re.split(r"\*What it trusts\*:", rest, maxsplit=1, flags=re.I)[0].strip()
        if m_tr:
            trusts = _strip_md(m_tr.group(1)).rstrip(".")
        if m_ct:
            controls = _strip_md(m_ct.group(1)).rstrip(".")
        cards.append(
            {
                "name": name,
                "role": _strip_md(role_part).rstrip("."),
                "trusts": trusts,
                "controls": controls,
            }
        )
    return cards


def _extract_parent_visual_plan(parent_md: str) -> dict[int, dict[str, str]]:
    """Extract Lesson -> {title, diagram, visuals} from the parent blueprint table."""
    plan: dict[int, dict[str, str]] = {}
    for tbl in _parse_md_tables(parent_md):
        hdr_join = " ".join(h.lower() for h in tbl["headers"])
        if "lesson" in hdr_join and ("diagram" in hdr_join or "spot illustration" in hdr_join):
            for row in tbl["rows"]:
                if len(row) < 4:
                    continue
                m_num = re.search(r"(\d+)", row[0])
                if not m_num:
                    continue
                plan[int(m_num.group(1))] = {
                    "title": row[1],
                    "diagram": row[2],
                    "visuals": row[3],
                }
    return plan


def _extract_parent_course_objectives(parent_md: str) -> list[str]:
    objs: list[str] = []
    for sec in _split_md_sections(parent_md):
        if sec["level"] == 2 and "learning objectives" in sec["title"].lower():
            for line in sec["body"].splitlines():
                m = re.match(r"^\s*[-*]\s+(.+)$", line)
                if m:
                    objs.append(_strip_md(m.group(1)))
    return objs


def _make_proposal_id(lesson_key: str, category: str, slug: str) -> str:
    raw = f"{lesson_key}:{category}:{slug}".lower()
    h = hashlib.sha1(raw.encode("utf-8")).hexdigest()[:10]
    clean_slug = re.sub(r"[^a-z0-9]+", "-", slug.lower()).strip("-")[:32]
    return f"bp-{lesson_key}-{clean_slug}-{h}"


def _match_subtab_to_lesson(
    subtab: dict[str, Any],
    lesson_pages: list[dict[str, Any]],
    subtab_hints: dict[str, str],
) -> dict[str, Any] | None:
    tid = subtab.get("tab_id", "")
    for lnum_str, hint_tid in subtab_hints.items():
        if hint_tid == tid:
            for p in lesson_pages:
                pnum = p.get("lesson_num") or p.get("lesson_number")
                if str(pnum or "") == lnum_str:
                    return p

    m_num = re.match(r"^\s*(\d+)\.\s*(.+)$", subtab.get("title", ""))
    if m_num:
        num = int(m_num.group(1))
        for p in lesson_pages:
            pnum = p.get("lesson_num") or p.get("lesson_number")
            if pnum == num:
                return p

    st_toks = _tokens(subtab.get("title", ""))
    best_page = None
    best_score = 0.0
    for p in lesson_pages:
        ptoks = _tokens((p.get("label") or "") + " " + (p.get("full_title") or ""))
        if not st_toks or not ptoks:
            continue
        score = len(st_toks & ptoks) / max(len(st_toks), 1)
        if score > best_score:
            best_score = score
            best_page = p
    return best_page if best_score >= 0.4 else None


# ---------------------------------------------------------------------------
# Main Gap Analyzer
# ---------------------------------------------------------------------------

def analyze_course_against_blueprint(
    *,
    course_code: str,
    course_dir: Path,
    pages: list[dict[str, Any]],
    md_dir: Path | None,
    parent_md: str,
    subtabs: list[dict[str, Any]],
    subtab_hints: dict[str, str] | None = None,
    existing_decisions: dict[str, dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Compare a TA Blueprint parent tab + lesson subtabs against live course files."""
    decisions = existing_decisions or {}
    hints = subtab_hints or {}
    proposals: list[dict[str, Any]] = []
    checks_passed: list[str] = []

    lesson_pages = [
        p for p in pages if p.get("kind") == "lesson" and (p.get("lesson_num") or p.get("lesson_number"))
    ]
    index_page = next(
        (p for p in pages if p.get("badge") == "Index" or p.get("filename", "").lower().endswith("_index.html")),
        None,
    )
    intro_page = next(
        (p for p in pages if p.get("badge") == "Intro" or "introduction" in p.get("filename", "").lower()),
        None,
    )

    def read_page_pair(page: dict[str, Any] | None) -> tuple[str, str, str]:
        if not page:
            return "", "", ""
        html_path = course_dir / page["filename"]
        html_text = html_path.read_text(encoding="utf-8", errors="replace") if html_path.is_file() else ""
        md_name = page.get("markdown_file") or ""
        md_text = ""
        if md_dir and md_name and (md_dir / md_name).is_file():
            md_text = (md_dir / md_name).read_text(encoding="utf-8", errors="replace")
        return html_text, md_text, md_name

    def add_proposal(
        *,
        lesson_key: str,
        category: str,
        slug: str,
        severity: str,
        title: str,
        summary: str,
        blueprint_source: str,
        page: dict[str, Any] | None,
        section_heading: str,
        apply_mode: str,  # "diff" | "queue"
        patch_spec: dict[str, Any] | None = None,
        queue_note: str = "",
        queue_category: str = "content",
        details: list[str] | None = None,
    ) -> None:
        pid = _make_proposal_id(lesson_key, category, slug)
        prev = decisions.get(pid, {})
        status = prev.get("status") or "pending"
        if status not in ("pending", "accepted", "rejected", "queued"):
            status = "pending"
        proposals.append(
            {
                "id": pid,
                "lesson_key": lesson_key,
                "page_filename": page["filename"] if page else (intro_page["filename"] if intro_page else (index_page["filename"] if index_page else "")),
                "page_label": page["label"] if page else "Course-wide",
                "markdown_file": (page.get("markdown_file") or "") if page else (intro_page.get("markdown_file") or "" if intro_page else ""),
                "section_heading": section_heading,
                "category": category,
                "severity": severity,  # "high" | "medium" | "info"
                "title": title,
                "summary": summary,
                "blueprint_source": blueprint_source,
                "details": details or [],
                "apply_mode": apply_mode,
                "patch_spec": patch_spec,
                "queue_note": queue_note,
                "queue_category": queue_category,
                "status": status,
                "decision_note": prev.get("note", ""),
                "decision_at": prev.get("updated_at", ""),
                "review_item_id": prev.get("review_item_id", ""),
            }
        )

    # 1. Course-Level Learning Objectives comparison
    bp_course_objs = _extract_parent_course_objectives(parent_md)
    cur_course_objs: list[str] = []
    if intro_page:
        intro_html, _, _ = read_page_pair(intro_page)
        cur_course_objs = _extract_html_objectives(intro_html)
    if not cur_course_objs and index_page:
        idx_html, _, _ = read_page_pair(index_page)
        cur_course_objs = _extract_html_objectives(idx_html)

    if bp_course_objs and cur_course_objs:
        if len(bp_course_objs) != len(cur_course_objs):
            cur_joined = _norm(" ".join(cur_course_objs))
            uncovered = [o for o in bp_course_objs if "confused deputy" in _norm(o) and "confused deputy" not in cur_joined]
            detail_lines = [
                f"Blueprint lists {len(bp_course_objs)} course-level objectives; live course has {len(cur_course_objs)} consolidated objectives (1 per lesson).",
            ]
            for o in uncovered:
                detail_lines.append(f"Not explicitly named at course level: \"{o}\"")
            add_proposal(
                lesson_key="course",
                category="objectives",
                slug="course-learning-objectives-count",
                severity="medium",
                title=f"Course objectives split ({len(bp_course_objs)} in blueprint vs. {len(cur_course_objs)} in course)",
                summary="The TA Blueprint splits Lesson 3 into two course-level objectives (naming Confused Deputy and credential reuse explicitly), while our course consolidates to one objective per lesson.",
                blueprint_source="Parent blueprint tab → Course-Level Learning Objectives",
                page=intro_page or index_page,
                section_heading="Course objectives",
                apply_mode="queue",
                queue_category="content",
                queue_note=(
                    f"Align Course Objectives across Course Overview, Course Introduction, and Course Summary with the TA Blueprint decision "
                    f"({len(bp_course_objs)} blueprint objectives vs. {len(cur_course_objs)} current objectives; ensure Confused Deputy and credential reuse are either named at course level or explicitly confirmed as lesson-level only)."
                ),
                details=detail_lines,
            )
        else:
            checks_passed.append("Course-level learning objective count matches blueprint")

    visual_plan = _extract_parent_visual_plan(parent_md)
    all_untapped_kc: list[dict[str, Any]] = []
    all_discovery_qs: list[dict[str, Any]] = []
    all_sme_flags: list[dict[str, Any]] = []

    # 2. Per-Lesson Subtab Deep Analysis
    for subtab in subtabs:
        st_title = subtab.get("title", "")
        st_content = subtab.get("content", "")
        if not st_content.strip():
            continue
        page = _match_subtab_to_lesson(subtab, lesson_pages, hints)
        if page is None:
            continue
        lnum = int(page.get("lesson_num") or page.get("lesson_number") or 0)
        page_title = page.get("label") or page.get("full_title") or page.get("filename") or f"Lesson {lnum}"
        lkey = f"lesson-{lnum}"
        html_text, md_text, _ = read_page_pair(page)
        if not html_text:
            continue
        plain_html = _norm(_strip_html(html_text))
        boards = _extract_html_comparison_boards(html_text)
        html_tables = _extract_html_tables_text(html_text)
        spots = _extract_html_spot_illustrations(html_text)
        hrefs = _extract_html_hrefs(html_text)

        # 2a. 3-up Cymbal Jetskis / topology agent cards
        agent_cards = _extract_three_agent_topology(st_content)
        if len(agent_cards) == 3:
            # Check if a 3-column board or dedicated 3-up agent card strip already exists for these 3 agents
            agent_names_norm = [_norm(c["name"]) for c in agent_cards]
            has_agent_board = any(
                sum(1 for nm in agent_names_norm if any(nm in _norm(t) or _norm(t) in nm for t in b["titles"])) >= 3
                for b in boards
            )
            has_agent_table = any(
                sum(1 for nm in agent_names_norm if any(nm in _norm(" ".join(r)) for r in t["rows"])) >= 3
                for t in html_tables
            )
            if not has_agent_board and not has_agent_table:
                short_names = ", ".join(c["name"].replace(" Agent", "") for c in agent_cards)
                add_proposal(
                    lesson_key=lkey,
                    category="cards",
                    slug="three-up-agent-cards",
                    severity="high",
                    title=f"Add 3-up agent topology cards ({short_names})",
                    summary=(
                        "The blueprint and lesson research brief draft full copy for 3-up agent cards mapping "
                        + ", ".join(c["name"] for c in agent_cards)
                        + " onto their trust boundaries, what each trusts, and who controls its input."
                    ),
                    blueprint_source=f"Subtab '{st_title}' → Training Scenario (Three-agent topology)",
                    page=page,
                    section_heading="Agent components as trust boundaries",
                    apply_mode="diff",
                    patch_spec={
                        "kind": "insert_three_up_agent_cards",
                        "cards": agent_cards,
                        "anchor_section": "Agent components as trust boundaries",
                    },
                    details=[
                        f"{c['name']}: {c['role']} | Trusts: {c['trusts']} | Input controlled by: {c['controls']}"
                        for c in agent_cards
                    ],
                )
            else:
                checks_passed.append(f"Lesson {lnum}: 3-up agent topology cards present")

        # 2b. Comparison tables & structured tables in subtab vs. live HTML
        subtab_tables = _parse_md_tables(st_content)
        for tbl_idx, tbl in enumerate(subtab_tables):
            hdrs_low = [h.lower() for h in tbl["headers"]]
            hdr_join = " ".join(hdrs_low)

            # Skip the SAIF 7-question checklist table if checklist-card-stack already exists
            if "saif" in hdr_join and "mitigation" in hdr_join and "checklist-card-stack" in html_text:
                checks_passed.append(f"Lesson {lnum}: SAIF 7-question checklist present")
                continue
            # Skip worked Cymbal inventory if lesson-tabs-card already covers all 3 agents
            if "upstream callers" in hdr_join and "assume-compromise" in hdr_join and "lesson-tabs-card" in html_text:
                checks_passed.append(f"Lesson {lnum}: Cymbal worked authority inventory tabs present")
                continue
            # Skip tables whose exact structure is already an interactive widget (e.g. reasoning techniques tabs)
            if hdrs_low[:2] == ["technique", "where it acts"] and "lesson-tabs-card" in html_text:
                continue
            # Skip tables covered by 2-col or 3-col boards with identical row count
            matched_board = None
            for b in boards:
                # Match by column titles (e.g. Standalone LLM vs AI agent)
                b_titles = [_norm(t) for t in b["titles"]]
                col_hdrs = [_norm(h) for h in tbl["headers"][1:]]
                if len(b_titles) == len(col_hdrs) and all(
                    bool(_tokens(bt) & _tokens(ch)) for bt, ch in zip(b_titles, col_hdrs)
                ):
                    matched_board = b
                    break

            if matched_board is not None:
                existing_dims = [_norm(d) for d in matched_board["dims"]]
                missing_rows = []
                for r_idx, row in enumerate(tbl["rows"]):
                    if len(row) < 3:
                        continue
                    dim = row[0]
                    dim_norm = _norm(dim)
                    dim_toks = _tokens(dim)
                    def _dim_matches(ed: str) -> bool:
                        if dim_norm in ed or ed in dim_norm:
                            return True
                        # Stem-prefix match for singular/plural single-word labels (e.g. "inputs" vs "input exposure")
                        if len(dim_toks) == 1:
                            t = next(iter(dim_toks))
                            stem = t[:-1] if len(t) > 4 and t.endswith("s") else t
                            if stem and stem in ed:
                                return True
                        ed_toks = _tokens(ed)
                        if dim_toks and ed_toks:
                            return (len(dim_toks & ed_toks) / max(len(dim_toks), len(ed_toks))) >= 0.5
                        return False
                    if not any(_dim_matches(ed) for ed in existing_dims):
                        missing_rows.append(
                            {
                                "dimension": dim,
                                "values": row[1 : 1 + len(matched_board["titles"])],
                                "raw_values": tbl["raw_rows"][r_idx][1 : 1 + len(matched_board["titles"])],
                            }
                        )
                if missing_rows:
                    dim_names = ", ".join(mr["dimension"] for mr in missing_rows)
                    add_proposal(
                        lesson_key=lkey,
                        category="table",
                        slug=f"board-missing-rows-{matched_board['id'] or tbl_idx}",
                        severity="high",
                        title=f"Restore {len(missing_rows)} missing comparison row{'s' if len(missing_rows) != 1 else ''}: {dim_names}",
                        summary=(
                            f"The lesson research brief compares {len(tbl['rows'])} dimensions in '{tbl['heading']}', "
                            f"while our current comparison board shows {len(matched_board['dims'])}."
                        ),
                        blueprint_source=f"Subtab '{st_title}' → {tbl['heading']}",
                        page=page,
                        section_heading=tbl["heading"],
                        apply_mode="diff",
                        patch_spec={
                            "kind": "append_board_rows",
                            "board_id": matched_board["id"],
                            "column_titles": matched_board["titles"],
                            "missing_rows": missing_rows,
                        },
                        details=[
                            f"{mr['dimension']}: " + " vs. ".join(mr["values"])
                            for mr in missing_rows
                        ],
                    )
                else:
                    checks_passed.append(f"Lesson {lnum}: '{tbl['heading']}' comparison rows complete")
                continue

            # Check special high-value structured tables that are missing entirely as tables/cards
            is_authority_inv = "inventory field" in hdr_join and "what widens blast radius" in hdr_join
            is_reuse_summary = hdrs_low[:2] == ["pattern", "what the agent carries"]
            is_arch_map_table = "what it trusts" in hdr_join and "why the model" in hdr_join
            is_trad_vs_agent = hdrs_low[:2] == ["characteristic", "traditional software"]

            if is_authority_inv:
                has_inv_table = any("widens blast radius" in _norm(" ".join(t["headers"])) for t in html_tables)
                if not has_inv_table:
                    add_proposal(
                        lesson_key=lkey,
                        category="cards",
                        slug="authority-inventory-five-fields",
                        severity="high",
                        title="Add the 5-field general Authority Inventory guide (What to record & What widens blast radius)",
                        summary=(
                            "Subtab 3 specifies a 5-field Authority Inventory guide alongside the Cymbal worked tabs. "
                            "Our lesson currently condenses it into one prose sentence, omitting the 'What widens blast radius' criteria."
                        ),
                        blueprint_source=f"Subtab '{st_title}' → Authority inventory",
                        page=page,
                        section_heading="The question to ask of every agent",
                        apply_mode="diff",
                        patch_spec={
                            "kind": "insert_google_table",
                            "table_id": "authority-inventory-guide-table",
                            "heading": "Five-field authority inventory",
                            "intro": "Use these five fields to gather the facts behind the SAIF identity and authorization question for any agent:",
                            "headers": tbl["headers"],
                            "rows": tbl["rows"],
                            "anchor_html_id": "cymbal-authority-inventory",
                            "insert_before_md_heading": "What each Cymbal Jetskis agent holds",
                        },
                        details=[f"{r[0]}: {r[2]}" for r in tbl["rows"] if len(r) >= 3],
                    )
            elif is_reuse_summary:
                has_reuse_tbl = any("what the agent carries" in _norm(" ".join(t["headers"])) for t in html_tables)
                if not has_reuse_tbl:
                    add_proposal(
                        lesson_key=lkey,
                        category="table",
                        slug="credential-reuse-summary-table",
                        severity="info",
                        title="Add 3-row recap table for credential and context reuse patterns",
                        summary="Subtab 3 closes the credentials and context section with a compact 3-row table contrasting Secrets in context, Session bleeding, and Shared identity.",
                        blueprint_source=f"Subtab '{st_title}' → Agents carrying and reusing credentials and context",
                        page=page,
                        section_heading="How agents carry and reuse credentials and context",
                        apply_mode="diff",
                        patch_spec={
                            "kind": "insert_google_table",
                            "table_id": "credential-reuse-recap-table",
                            "heading": "Credential and context reuse at a glance",
                            "intro": "Compare the three recurring credential and context reuse exposures:",
                            "headers": tbl["headers"],
                            "rows": tbl["rows"],
                            "anchor_html_heading": "Non-human identity sprawl and standing privileges",
                            "insert_before_md_heading": "Non-human identity sprawl and standing privileges",
                        },
                        details=[f"{r[0]}: {r[2]}" for r in tbl["rows"] if len(r) >= 3],
                    )
            elif is_trad_vs_agent:
                has_map_col = any("where it shows up" in _norm(" ".join(t["headers"])) for t in html_tables)
                if not has_map_col:
                    add_proposal(
                        lesson_key=lkey,
                        category="table",
                        slug="properties-to-map-table",
                        severity="info",
                        title="Add summary table mapping the 4 agent properties onto SAIF architecture zones",
                        summary="Subtab 1 pairs Non-determinism, Emergent behavior, Autonomy, and Alignment with traditional software contrasts and the exact SAIF zones where each appears.",
                        blueprint_source=f"Subtab '{st_title}' → Why agents are vulnerable in new ways",
                        page=page,
                        section_heading="Why agents are vulnerable in new ways",
                        apply_mode="diff",
                        patch_spec={
                            "kind": "insert_google_table",
                            "table_id": "agent-properties-map-table",
                            "heading": "Where inherent agent properties appear on the map",
                            "intro": "Compare each inherent agent property with traditional software and note where it surfaces on the SAIF architecture map:",
                            "headers": tbl["headers"],
                            "rows": tbl["rows"],
                            "anchor_html_heading": "The autonomy-risk tension",
                            "insert_before_md_heading": "The autonomy-risk tension",
                        },
                        details=[f"{r[0]} → {r[3]}" for r in tbl["rows"] if len(r) >= 4],
                    )
            elif is_arch_map_table:
                # Only suggest if the lesson doesn't already have an explicit summary table
                has_arch_tbl = any("why the model" in _norm(" ".join(t["headers"])) for t in html_tables)
                if not has_arch_tbl:
                    add_proposal(
                        lesson_key=lkey,
                        category="table",
                        slug="architecture-trust-summary-table",
                        severity="info",
                        title="Add quick-reference table summarizing what each SAIF zone trusts and who controls its input",
                        summary="Subtab 1 provides a 5-row 'The architecture as one map' recap table showing 'What it trusts', 'Who controls its input', and 'Why the model can't enforce it' across all five zones.",
                        blueprint_source=f"Subtab '{st_title}' → The architecture as one map",
                        page=page,
                        section_heading="Agent components as trust boundaries",
                        apply_mode="diff",
                        patch_spec={
                            "kind": "insert_google_table",
                            "table_id": "saif-architecture-summary-table",
                            "heading": "The architecture as one map",
                            "intro": "Review what each SAIF stage trusts, who controls its input, and why the model cannot enforce the boundary on its own:",
                            "headers": tbl["headers"],
                            "rows": tbl["rows"],
                            "anchor_html_heading": "Inside orchestration",
                            "insert_before_md_heading": "Inside orchestration",
                        },
                        details=[f"{r[0]}: {r[3]}" for r in tbl["rows"] if len(r) >= 4],
                    )

        # 2c. Named nuance bullets in subtab prose (e.g., Principle 1 "Shared agents")
        for m_b in re.finditer(r"^-\s+\*\*Shared agents\*\*:\s*(.+)$", st_content, re.M):
            bullet_txt = _strip_md(m_b.group(1))
            if "finer-grained permissions" not in plain_html and "serves a team" not in plain_html:
                add_proposal(
                    lesson_key=lkey,
                    category="content",
                    slug="principle-1-shared-agents-nuance",
                    severity="medium",
                    title="Add shared-agent permission nuance under Principle 1",
                    summary="Subtab 4 notes under Principle 1 (Well-defined human controllers) that shared agents serving a team require finer-grained per-user permissions than single-user agents.",
                    blueprint_source=f"Subtab '{st_title}' → Principle 1: Agents must have well-defined human controllers",
                    page=page,
                    section_heading="1. Agents must have well-defined human controllers",
                    apply_mode="diff",
                    patch_spec={
                        "kind": "append_paragraph_before_heading",
                        "paragraph": bullet_txt,
                        "anchor_html_heading": "2. Agent powers must have limitations",
                        "insert_before_md_heading": "2. Agent powers must have limitations",
                    },
                    details=[bullet_txt],
                )

        # 2d. Verified claims / references check (subtab verified claims vs. live hrefs)
        verified_claims = _extract_subtab_verified_claims(st_content)
        missing_claims = []
        for vc in verified_claims:
            uk = _normalize_url_key(vc["url"])
            if uk and uk not in hrefs:
                missing_claims.append(vc)
        if missing_claims:
            for vc in missing_claims:
                add_proposal(
                    lesson_key=lkey,
                    category="references",
                    slug=f"missing-ref-{vc['num']}",
                    severity="medium",
                    title=f"Add missing verified reference: {vc['title']}",
                    summary=f"Cited in Subtab '{st_title}' ({vc['source']}) but not linked in the current lesson.",
                    blueprint_source=f"Subtab '{st_title}' → Verified Claims & Footnotes [{vc['num']}]",
                    page=page,
                    section_heading="References and public documentation",
                    apply_mode="diff",
                    patch_spec={
                        "kind": "append_reference",
                        "claim": vc,
                    },
                    details=[f"URL: {vc['url']}", f"Excerpt: {vc['excerpt']}"],
                )
        elif verified_claims:
            checks_passed.append(f"Lesson {lnum}: all {len(verified_claims)} verified subtab citations linked")

        # 2e. Planned spot illustrations check (Parent Visual Strategy vs. rendered spots)
        vplan = visual_plan.get(lnum, {})
        vis_spec = vplan.get("visuals", "")
        if vis_spec:
            m_spot = re.search(r"spot illustration of ([^.;\n]+)", vis_spec, re.I)
            if m_spot:
                spot_desc = m_spot.group(1).strip()
                spot_toks = _tokens(spot_desc)
                # Check if any existing spot illustration alt/id matches the planned metaphor
                matched_spot = False
                for sp in spots:
                    sp_toks = _tokens(sp["id"] + " " + sp["alt"])
                    if len(spot_toks & sp_toks) >= 2:
                        matched_spot = True
                        break
                    # Synonyms check (shield/lock for layered shields; magnifying glass/hidden lines for hidden instruction)
                    if "shield" in spot_toks and ("shield" in sp_toks or "lock" in sp_toks):
                        matched_spot = True
                        break
                    if "hidden" in spot_toks and "hidden" in sp_toks:
                        matched_spot = True
                        break
                if not matched_spot:
                    add_proposal(
                        lesson_key=lkey,
                        category="visual",
                        slug=f"spot-illustration-{lnum}",
                        severity="medium",
                        title=f"Add planned spot illustration: {spot_desc}",
                        summary=(
                            f"The TA Blueprint visual plan specifies a spot illustration of {spot_desc} for Lesson {lnum}. "
                            f"Current lesson has {len(spots)} spot illustration{'s' if len(spots) != 1 else ''}, none depicting this metaphor."
                        ),
                        blueprint_source=f"Parent blueprint tab → Visual Strategy (Lesson {lnum})",
                        page=page,
                        section_heading=page_title,
                        apply_mode="queue",
                        queue_category="visual",
                        queue_note=(
                            f"Create and insert the planned spot illustration for Lesson {lnum} ({page_title}): "
                            f"'{spot_desc}', matching the Google Cloud CLS illustration style and syncing the placeholder note into Markdown and Google Docs."
                        ),
                        details=[
                            f"Planned visual: spot illustration of {spot_desc}",
                            "Existing spot illustrations: " + (", ".join(sp["alt"][:80] for sp in spots) if spots else "None"),
                        ],
                    )
                else:
                    checks_passed.append(f"Lesson {lnum}: planned spot illustration covered")

        # 2f. Collect untapped Knowledge Check questions & Discovery Questions
        sub_kcs = _extract_subtab_knowledge_checks(st_content)
        # Extract existing inline KC text in HTML to avoid counting duplicates
        kc_html_blocks = re.findall(
            r'<div\b[^>]*class="[^"]*(?:kc-choice-card|kc-classify-card)[^"]*"[^>]*>.*?</section>|<div\b[^>]*class="[^"]*(?:kc-choice-card|kc-classify-card)[^"]*"[^>]*>(?:(?!</div\s*>\s*<(?:section|h2|div class="prose)).)*',
            html_text,
            re.I | re.S,
        )
        kc_plain = _norm(_strip_html(" ".join(kc_html_blocks))) if kc_html_blocks else ""
        for q in sub_kcs:
            q_toks = _tokens(q["stem"])
            overlap = len(q_toks & _tokens(kc_plain)) / max(len(q_toks), 1) if kc_plain else 0.0
            if overlap < 0.48:
                warn = ""
                # Detect known threshold math bug ($300 routine vs <$250 Allow threshold)
                if "$300" in q["stem"] and "less than $250" in plain_html:
                    warn = "Note: Subtab stem says $300 is allowed automatically, which conflicts with the '< $250' Allow band — change $300 to $180 when authoring."
                all_untapped_kc.append(
                    {
                        "lesson_number": lnum,
                        "lesson_title": page_title,
                        "title": q["title"],
                        "stem": q["stem"],
                        "correct": q["correct"],
                        "warning": warn,
                    }
                )

        sub_dqs = _extract_subtab_discovery_questions(st_content)
        for dq in sub_dqs:
            all_discovery_qs.append(
                {
                    "lesson_number": lnum,
                    "lesson_title": page_title,
                    "title": dq["title"],
                    "prompt": dq["prompt"],
                }
            )

        sub_smes = _extract_subtab_further_refs(st_content)
        for sf in sub_smes:
            all_sme_flags.append(
                {
                    "lesson_number": lnum,
                    "lesson_title": page_title,
                    "group": sf["group"],
                    "text": sf["text"],
                }
            )

    # 3. Course-wide untapped assessment / discovery / SME proposals
    if all_untapped_kc:
        has_kc_page = any("knowledge_check" in p["filename"].lower() or "quiz" in p["filename"].lower() for p in pages)
        if not has_kc_page:
            kc_details = []
            for item in all_untapped_kc:
                line = f"L{item['lesson_number']} {item['title']}: {item['stem'][:130]}"
                if item["warning"]:
                    line += f" [{item['warning']}]"
                kc_details.append(line)
            add_proposal(
                lesson_key="course",
                category="assessment",
                slug="final-quiz-from-subtab-bank",
                severity="high",
                title=f"Build Final Graded Quiz using {len(all_untapped_kc)} untapped subtab Knowledge Check questions",
                summary=(
                    f"The four lesson subtabs include {len(all_untapped_kc)} drafted MCQs that do not duplicate our inline lesson checks, "
                    "while the 10-question final quiz page has not been authored yet."
                ),
                blueprint_source="Lesson Subtabs 1–4 → Knowledge Check sections",
                page=index_page or intro_page,
                section_heading="Lessons",
                apply_mode="queue",
                queue_category="content",
                queue_note=(
                    f"Author the 10-question graded final quiz using the {len(all_untapped_kc)} non-overlapping MCQs drafted across the four TA lesson subtabs "
                    "(verify and fix any threshold math mismatch such as changing $300 to $180 in Lesson 4 Q2)."
                ),
                details=kc_details,
            )

    if all_discovery_qs:
        has_dq_page = any("discovery" in p["filename"].lower() for p in pages)
        if not has_dq_page:
            add_proposal(
                lesson_key="course",
                category="assessment",
                slug="discovery-questions-companion",
                severity="info",
                title=f"Decide on {len(all_discovery_qs)} workshop Discovery Questions from lesson subtabs",
                summary=(
                    f"All four lesson subtabs include facilitator-guided Discovery Questions ({len(all_discovery_qs)} total) "
                    "and a companion page is listed in course_manifest.yaml, but none is built yet."
                ),
                blueprint_source="Lesson Subtabs 1–4 → Discovery Questions sections",
                page=index_page or intro_page,
                section_heading="Lessons",
                apply_mode="queue",
                queue_category="content",
                queue_note=(
                    f"Decide whether to build the Discovery Questions companion page (or a downloadable reflection job aid) using the {len(all_discovery_qs)} questions and instructor guidance drafted across Subtabs 1–4."
                ),
                details=[f"L{d['lesson_number']} — {d['title']}: {d['prompt']}" for d in all_discovery_qs],
            )

    if all_sme_flags:
        add_proposal(
            lesson_key="course",
            category="sme_review",
            slug="sme-further-references-bundle",
            severity="info",
            title=f"Bundle {len(all_sme_flags)} open SME confirmation items from subtab notes",
            summary="Each lesson subtab lists open SME sign-off questions under 'Further References Request' (Pro Tip approvals, primary eBook/VRP links, and SAIF accordion links).",
            blueprint_source="Lesson Subtabs 1–4 → Further References Request sections",
            page=intro_page or index_page,
            section_heading="What's ahead",
            apply_mode="queue",
            queue_category="other",
            queue_note=(
                f"Draft a concise SME sign-off checklist for the Technical Architect covering the {len(all_sme_flags)} open items flagged in Subtabs 1–4's Further References Request sections."
            ),
            details=[f"L{s['lesson_number']} ({s['group']}): {s['text'][:180]}" for s in all_sme_flags],
        )

    # Sort proposals: pending first, then severity (high > medium > info), then lesson order
    sev_rank = {"high": 0, "medium": 1, "info": 2}
    st_rank = {"pending": 0, "queued": 1, "accepted": 2, "rejected": 3}

    def _lesson_sort(lk: str) -> tuple[int, str]:
        m = re.match(r"lesson-(\d+)", lk)
        return (int(m.group(1)), lk) if m else (99, lk)

    proposals.sort(key=lambda p: (st_rank.get(p["status"], 9), sev_rank.get(p["severity"], 9), _lesson_sort(p["lesson_key"]), p["title"]))

    counts = {
        "total": len(proposals),
        "pending": sum(1 for p in proposals if p["status"] == "pending"),
        "accepted": sum(1 for p in proposals if p["status"] == "accepted"),
        "queued": sum(1 for p in proposals if p["status"] == "queued"),
        "rejected": sum(1 for p in proposals if p["status"] == "rejected"),
        "auto_applicable_pending": sum(1 for p in proposals if p["status"] == "pending" and p["apply_mode"] == "diff"),
    }

    return {
        "proposals": proposals,
        "checks_passed": checks_passed,
        "counts": counts,
    }


# ---------------------------------------------------------------------------
# Atomic HTML + Markdown Patch Generator (Single Source of Truth)
# ---------------------------------------------------------------------------

def _esc_html_prose(text: str) -> str:
    s = html.escape(text or "", quote=True)
    s = s.replace("'", "&rsquo;").replace("\u2019", "&rsquo;").replace("\u2018", "&lsquo;")
    s = s.replace("\u201c", "&ldquo;").replace("\u201d", "&rdquo;").replace("\u2014", "&mdash;")
    return s


def _insert_before_html_heading(html_text: str, heading_text: str, snippet: str) -> tuple[str, bool, str]:
    target_norm = _norm(heading_text)
    for m in re.finditer(r"(<h[234]\b[^>]*>)(.*?)(</h[234]>)", html_text, re.I | re.S):
        if target_norm in _norm(_strip_html(m.group(2))):
            idx = m.start()
            before_chunk = html_text[max(0, idx - 420) : idx]
            # Step cleanly before <section ...><div class="stage-section-header"...> wrappers
            sec_header_m = re.search(
                r"(</section>\s*)?<section\b[^>]*>\s*(?:<div\b[^>]*class=\"[^\"]*stage-section-header[^\"]*\"[^>]*>\s*)?$",
                before_chunk,
                re.I | re.S,
            )
            if sec_header_m:
                # If the preceding section closes right here, insert inside the previous section before </section>
                if sec_header_m.group(1):
                    insert_at = idx - len(sec_header_m.group(0))
                    return html_text[:insert_at] + "\n\n" + snippet + "\n      " + html_text[insert_at:], True, ""
                insert_at = idx - len(sec_header_m.group(0))
                return html_text[:insert_at] + "\n" + snippet + "\n\n" + html_text[insert_at:], True, ""
            return html_text[:idx] + "\n" + snippet + "\n\n" + html_text[idx:], True, ""
    return html_text, False, f"Could not locate heading '{heading_text}' in HTML"


def _insert_before_md_heading(md_text: str, heading_text: str, snippet: str) -> tuple[str, bool, str]:
    target_norm = _norm(heading_text)
    lines = md_text.splitlines(keepends=True)
    for idx, line in enumerate(lines):
        m = re.match(r"^#{1,6}\s+(.+?)\s*$", line.strip())
        if m and target_norm in _norm(_strip_md(m.group(1))):
            # Step back over an optional preceding *[Component ...]* annotation line
            ins = idx
            while ins > 0 and not lines[ins - 1].strip():
                ins -= 1
            if ins > 0 and lines[ins - 1].lstrip().startswith(("*\\[Component", "*[Component")):
                ins -= 1
            else:
                ins = idx
            prefix = "".join(lines[:ins]).rstrip()
            suffix = "".join(lines[ins:]).lstrip("\n")
            return f"{prefix}\n\n{snippet.strip()}\n\n{suffix}", True, ""
    return md_text, False, f"Could not locate heading '{heading_text}' in Markdown"


def build_proposal_patch(
    proposal: dict[str, Any],
    html_text: str,
    md_text: str | None,
) -> dict[str, Any]:
    """Generate exact synchronized HTML + Markdown proposed edits for a diff-applicable proposal."""
    spec = proposal.get("patch_spec") or {}
    kind = spec.get("kind") or ""
    if proposal.get("apply_mode") != "diff" or not kind:
        return {"ok": False, "error": "This proposal must be sent to the Review Queue rather than auto-applied."}

    new_html = html_text
    new_md = md_text if md_text is not None else ""
    html_ok = False
    md_ok = md_text is None
    notes: list[str] = []

    if kind == "append_board_rows":
        board_id = spec.get("board_id", "")
        missing_rows = spec.get("missing_rows") or []
        boards = _extract_html_comparison_boards(html_text)
        target_board = next((b for b in boards if b["id"] == board_id), boards[0] if boards else None)
        if not target_board:
            return {"ok": False, "error": "Could not locate the comparison board in HTML."}

        block = target_board["block"]
        # 1. Append dimension labels inside .product-comparison-labels-col
        labels_m = re.search(r'<div\b[^>]*class="product-comparison-labels-col"[^>]*>', block, re.I)
        if not labels_m:
            return {"ok": False, "error": "Comparison board labels column not found."}
        labels_end = _find_matching_tag_end(block, labels_m.start(), "div")
        if labels_end == -1:
            return {"ok": False, "error": "Malformed comparison board labels column."}

        dim_snippet = "".join(
            f'\n              <div class="product-comp-dim-label">{_esc_html_prose(r["dimension"])}</div>'
            for r in missing_rows
        )
        updated_block = block[: labels_end - len("</div>")] + dim_snippet + "\n            </div>" + block[labels_end:]

        # 2. Append cells inside each .product-comparison-card in reverse offset order
        card_spans: list[tuple[int, int]] = []
        for cm in re.finditer(r'<div\b[^>]*class="[^"]*product-comparison-card[^"]*"[^>]*>', updated_block, re.I):
            cend = _find_matching_tag_end(updated_block, cm.start(), "div")
            if cend != -1:
                card_spans.append((cm.start(), cend))

        if not card_spans:
            return {"ok": False, "error": "No comparison cards found inside board."}

        for col_idx in range(len(card_spans) - 1, -1, -1):
            _, cend = card_spans[col_idx]
            cells_html = ""
            for r in missing_rows:
                vals = r.get("values") or []
                val = vals[col_idx] if col_idx < len(vals) else ""
                cells_html += (
                    f'\n              <div class="product-comp-card-cell" data-dimension="{html.escape(r["dimension"], quote=True)}">'
                    f'\n                <span>{_esc_html_prose(val)}</span>'
                    f"\n              </div>"
                )
            updated_block = updated_block[: cend - len("</div>")] + cells_html + "\n            </div>" + updated_block[cend:]

        new_html = html_text[: target_board["start"]] + updated_block + html_text[target_board["end"] :]
        html_ok = new_html != html_text

        # Mirror into Markdown pipe table matching the column headers
        if md_text is not None:
            col_titles = [t.lower() for t in (spec.get("column_titles") or [])]
            lines = md_text.splitlines(keepends=True)
            inserted_md = False
            i = 0
            while i < len(lines):
                if lines[i].strip().startswith("|") and all(ct.split()[0] in lines[i].lower() for ct in col_titles if ct):
                    j = i + 2
                    while j < len(lines) and lines[j].strip().startswith("|"):
                        j += 1
                    row_lines = []
                    for r in missing_rows:
                        raw_vals = r.get("raw_values") or r.get("values") or []
                        cells = [f"**{r['dimension']}**"] + [str(v).replace("|", "\\|") for v in raw_vals]
                        row_lines.append("| " + " | ".join(cells) + " |\n")
                    new_md = "".join(lines[:j]) + "".join(row_lines) + "".join(lines[j:])
                    inserted_md = True
                    break
                i += 1
            md_ok = inserted_md
            if not md_ok:
                notes.append("Could not auto-locate matching Markdown comparison table; check Markdown tab.")

    elif kind == "insert_three_up_agent_cards":
        cards = spec.get("cards") or []
        if len(cards) != 3:
            return {"ok": False, "error": "Expected 3 agent cards in blueprint spec."}
        themes = ("theme-blue", "theme-green", "theme-yellow")

        def _cap_sentence(val: str) -> str:
            t = (val or "").strip()
            if not t:
                return ""
            t = t[0].upper() + t[1:]
            if t[-1] not in ".!?":
                t += "."
            return t

        cards_html_parts = []
        for idx, c in enumerate(cards):
            cards_html_parts.append(
                f"""            <div class="product-comparison-card card-col-{idx + 1} {themes[idx % 3]}">
              <div class="product-comp-card-header">
                <h3 class="product-comp-title">{_esc_html_prose(c['name'])}</h3>
              </div>
              <div class="product-comp-card-cell" data-dimension="Role and zone">
                <span>{_esc_html_prose(_cap_sentence(c['role']))}</span>
              </div>
              <div class="product-comp-card-cell" data-dimension="What it trusts">
                <span>{_esc_html_prose(_cap_sentence(c['trusts']))}</span>
              </div>
              <div class="product-comp-card-cell" data-dimension="Who controls its input">
                <span>{_esc_html_prose(_cap_sentence(c['controls']))}</span>
              </div>
            </div>"""
            )
        html_snippet = f"""        <h3 id="cymbal-agent-trust-boundaries" class="stage-subsection-header" style="font-family: var(--font-display); font-size: 20px; margin: 32px 0 16px 0;">Mapping the three Cymbal Jetskis agents onto trust boundaries</h3>
        <p>Each Cymbal Jetskis agent sits at a different trust boundary, with its own assumptions and input exposure:</p>
        <div class="comparison-table-wrapper product-comparison-board" id="cymbal-three-agent-cards" role="region" aria-label="Three Cymbal Jetskis agents mapped to trust boundaries">
          <div class="product-comparison-grid">
            <div class="product-comparison-labels-col">
              <div class="product-comp-corner-label">Agent</div>
              <div class="product-comp-dim-label">Role and zone</div>
              <div class="product-comp-dim-label">What it trusts</div>
              <div class="product-comp-dim-label">Who controls its input</div>
            </div>
{chr(10).join(cards_html_parts)}
          </div>
        </div>"""

        # Insert cleanly before "Why agents are vulnerable in new ways" (end of trust boundaries section)
        new_html, html_ok, err = _insert_before_html_heading(html_text, "Why agents are vulnerable in new ways", html_snippet)
        if not html_ok:
            new_html, html_ok, err = _insert_before_html_heading(html_text, "Knowledge check", html_snippet)
        if not html_ok:
            return {"ok": False, "error": err}

        if md_text is not None:
            md_cards = [
                "*\\[Component 5D: .product-comparison-board (\\#cymbal-three-agent-cards, 3-up Cymbal Jetskis agent cards)\\]*",
                "",
                "### Mapping the three Cymbal Jetskis agents onto trust boundaries",
                "",
                "Each Cymbal Jetskis agent sits at a different trust boundary, with its own assumptions and input exposure:",
                "",
            ]
            for c in cards:
                md_cards.extend(
                    [
                        f"#### {c['name']}",
                        "",
                        f"* **Role and zone:** {c['role']}",
                        f"* **What it trusts:** {c['trusts']}",
                        f"* **Who controls its input:** {c['controls']}",
                        "",
                    ]
                )
            new_md, md_ok, md_err = _insert_before_md_heading(
                md_text, "Why agents are vulnerable in new ways", "\n".join(md_cards)
            )
            if not md_ok:
                new_md, md_ok, md_err = _insert_before_md_heading(md_text, "Knowledge check", "\n".join(md_cards))
            if not md_ok:
                notes.append(md_err)

    elif kind == "insert_google_table":
        headers = spec.get("headers") or []
        rows = spec.get("rows") or []
        table_id = spec.get("table_id") or "blueprint-reference-table"
        heading = spec.get("heading") or "Reference summary"
        intro = spec.get("intro") or ""

        th_html = "\n".join(f'                <th scope="col">{_esc_html_prose(h)}</th>' for h in headers)
        tr_parts = []
        for r in rows:
            tds = []
            for idx, cell in enumerate(r[: len(headers)]):
                content = f"<strong>{_esc_html_prose(cell)}</strong>" if idx == 0 else _esc_html_prose(cell)
                tds.append(f"                <td>{content}</td>")
            tr_parts.append("              <tr>\n" + "\n".join(tds) + "\n              </tr>")

        html_snippet = f"""        <h3 id="{html.escape(table_id, quote=True)}-heading" class="stage-subsection-header" style="font-family: var(--font-display); font-size: 20px; margin: 32px 0 16px 0;">{_esc_html_prose(heading)}</h3>
        <p>{_esc_html_prose(intro)}</p>
        <div class="comparison-table-wrapper" id="{html.escape(table_id, quote=True)}">
          <table class="google-table">
            <thead>
              <tr>
{th_html}
              </tr>
            </thead>
            <tbody>
{chr(10).join(tr_parts)}
            </tbody>
          </table>
        </div>"""

        anchor_id = spec.get("anchor_html_id") or ""
        anchor_h = spec.get("anchor_html_heading") or ""
        if anchor_id:
            m_aid = re.search(rf'<div\b[^>]*id="{re.escape(anchor_id)}"', html_text, re.I)
            if m_aid:
                new_html = html_text[: m_aid.start()] + html_snippet + "\n\n        " + html_text[m_aid.start() :]
                html_ok = True
        if not html_ok and anchor_h:
            new_html, html_ok, err = _insert_before_html_heading(html_text, anchor_h, html_snippet)
            if not html_ok:
                return {"ok": False, "error": err}
        if not html_ok:
            return {"ok": False, "error": "Could not locate insertion point in HTML."}

        if md_text is not None:
            md_rows = [
                f"*\\[Component 5E:  (\\#{table_id}, {len(rows)}-row reference table)\\]*",
                "",
                f"### {heading}",
                "",
                intro,
                "",
                "| " + " | ".join(f"**{h}**" for h in headers) + " |",
                "| " + " | ".join("---" for _ in headers) + " |",
            ]
            for r in rows:
                cells = [f"**{r[0]}**"] + [str(c).replace("|", "\\|") for c in r[1 : len(headers)]]
                md_rows.append("| " + " | ".join(cells) + " |")
            md_anchor = spec.get("insert_before_md_heading") or anchor_h
            new_md, md_ok, md_err = _insert_before_md_heading(md_text, md_anchor, "\n".join(md_rows))
            if not md_ok:
                notes.append(md_err)

    elif kind == "append_paragraph_before_heading":
        para = (spec.get("paragraph") or "").strip()
        anchor_h = spec.get("anchor_html_heading") or ""
        md_anchor = spec.get("insert_before_md_heading") or anchor_h
        html_snippet = f"            <p>\n              {_esc_html_prose(para)}\n            </p>"
        # Prefer inserting inside the preceding .prose-reader-body if a prose-slide-group immediately precedes the heading
        inserted_in_group = False
        target_norm = _norm(anchor_h)
        for m in re.finditer(r"(<h[234]\b[^>]*>)(.*?)(</h[234]>)", html_text, re.I | re.S):
            if target_norm in _norm(_strip_html(m.group(2))):
                window_start = max(0, m.start() - 2500)
                before_win = html_text[window_start : m.start()]
                rb_matches = list(re.finditer(r'<div\b[^>]*class="[^"]*prose-reader-body[^"]*"[^>]*>', before_win, re.I))
                if rb_matches:
                    last_rb = rb_matches[-1]
                    rb_abs_start = window_start + last_rb.start()
                    rb_abs_end = _find_matching_tag_end(html_text, rb_abs_start, "div")
                    if rb_abs_end != -1 and rb_abs_end < m.start():
                        insert_pos = rb_abs_end - len("</div>")
                        new_html = html_text[:insert_pos] + html_snippet + "\n          " + html_text[insert_pos:]
                        html_ok = True
                        inserted_in_group = True
                break
        if not inserted_in_group:
            new_html, html_ok, err = _insert_before_html_heading(html_text, anchor_h, f"        <p>{_esc_html_prose(para)}</p>")
            if not html_ok:
                return {"ok": False, "error": err}
        if md_text is not None:
            new_md, md_ok, md_err = _insert_before_md_heading(md_text, md_anchor, para)
            if not md_ok:
                notes.append(md_err)

    elif kind == "append_reference":
        vc = spec.get("claim") or {}
        url = vc.get("url", "")
        title = vc.get("title", "Reference")
        source = vc.get("source", "")
        excerpt = vc.get("excerpt", "")
        # Find closing </ol> inside references section
        ref_m = re.search(r'(id="references".*?</ol>)', html_text, re.I | re.S)
        if not ref_m:
            return {"ok": False, "error": "References list not found in HTML."}
        ol_end = ref_m.end() - len("</ol>")
        existing_lis = len(re.findall(r"<li\b", ref_m.group(1), re.I))
        next_num = existing_lis + 1
        li_html = (
            f'\n          <li id="cite_note-{next_num}" class="ref-item">'
            f'<strong>[{_esc_html_prose(source or "Reference")}]</strong> '
            f'<a href="{html.escape(url, quote=True)}" target="_blank" rel="noopener">{_esc_html_prose(title)}</a>.'
            + (f' &ldquo;{_esc_html_prose(excerpt)}&rdquo;' if excerpt else "")
            + "</li>\n        "
        )
        new_html = html_text[:ol_end] + li_html + html_text[ol_end:]
        html_ok = True
        if md_text is not None:
            md_line = f"1. **\\[{source or 'Reference'}\\]** [{title}]({url})." + (f" “{excerpt}”" if excerpt else "")
            new_md = md_text.rstrip() + "\n" + md_line + "\n"
            md_ok = True
    else:
        return {"ok": False, "error": f"Unsupported blueprint patch type: {kind}"}

    return {
        "ok": html_ok,
        "html_proposed": new_html,
        "html_changed": new_html != html_text,
        "md_proposed": new_md,
        "md_changed": (md_text is not None and new_md != md_text),
        "md_matched": md_ok,
        "notes": notes,
    }


# ---------------------------------------------------------------------------
# Persistence & Live Scan Orchestration
# ---------------------------------------------------------------------------

def load_blueprint_review_store(course_code: str) -> dict[str, Any]:
    path = blueprint_store_path(course_code)
    if not path.is_file():
        return {"course_code": course_code, "config": {}, "last_scan": None, "decisions": {}}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            return {"course_code": course_code, "config": {}, "last_scan": None, "decisions": {}}
        data.setdefault("course_code", course_code)
        data.setdefault("config", {})
        data.setdefault("last_scan", None)
        data.setdefault("decisions", {})
        return data
    except Exception:
        return {"course_code": course_code, "config": {}, "last_scan": None, "decisions": {}}


def save_blueprint_review_store(course_code: str, data: dict[str, Any]) -> Path:
    path = blueprint_store_path(course_code)
    _atomic_write_json(path, data)
    return path


def get_effective_blueprint_config(course_code: str, course_dir: Path) -> dict[str, Any]:
    store = load_blueprint_review_store(course_code)
    detected = detect_manifest_blueprint(course_dir, course_code)
    saved = store.get("config") or {}
    merged = dict(detected)
    for k in ("doc_id", "resource_key", "tab_id", "tab_title", "doc_title", "doc_url", "include_subtabs"):
        if k in saved and saved[k] not in (None, ""):
            merged[k] = saved[k]
    if merged.get("doc_id"):
        merged["doc_url"] = build_gdocs_url(
            merged["doc_id"],
            resource_key=merged.get("resource_key", ""),
            tab_id=merged.get("tab_id", ""),
        )
    return merged


def apply_decisions_to_scan(scan: dict[str, Any] | None, decisions: dict[str, dict[str, Any]]) -> dict[str, Any] | None:
    if not scan or not isinstance(scan, dict):
        return None
    out = dict(scan)
    updated_props = []
    for p in scan.get("proposals") or []:
        item = dict(p)
        dec = decisions.get(item["id"])
        if dec:
            item["status"] = dec.get("status", "pending")
            item["decision_note"] = dec.get("note", "")
            item["decision_at"] = dec.get("updated_at", "")
            item["review_item_id"] = dec.get("review_item_id", "")
        else:
            item["status"] = "pending"
            item["decision_note"] = ""
            item["decision_at"] = ""
            item["review_item_id"] = ""
        updated_props.append(item)
    out["proposals"] = updated_props
    out["counts"] = {
        "total": len(updated_props),
        "pending": sum(1 for p in updated_props if p["status"] == "pending"),
        "accepted": sum(1 for p in updated_props if p["status"] == "accepted"),
        "queued": sum(1 for p in updated_props if p["status"] == "queued"),
        "rejected": sum(1 for p in updated_props if p["status"] == "rejected"),
        "auto_applicable_pending": sum(
            1 for p in updated_props if p["status"] == "pending" and p.get("apply_mode") == "diff"
        ),
    }
    return out


def run_live_blueprint_scan(
    *,
    course_code: str,
    course_dir: Path,
    pages: list[dict[str, Any]],
    md_dir: Path | None,
    doc_url: str = "",
    tab_id: str = "",
    include_subtabs: bool = True,
) -> dict[str, Any]:
    """Fetch the TA Blueprint tab (+ child subtabs) via gdocs and store fresh gap proposals."""
    cfg = get_effective_blueprint_config(course_code, course_dir)
    if doc_url:
        parsed = parse_gdocs_url(doc_url)
        if not parsed["doc_id"]:
            return {"ok": False, "error": "Paste a valid Google Docs URL or document ID."}
        cfg["doc_id"] = parsed["doc_id"]
        if parsed["resource_key"]:
            cfg["resource_key"] = parsed["resource_key"]
        elif parsed["doc_id"] != DEFAULT_BLUEPRINTS.get(course_code, {}).get("doc_id"):
            cfg["resource_key"] = ""
        if parsed["tab_id"]:
            cfg["tab_id"] = parsed["tab_id"]
    if tab_id:
        cfg["tab_id"] = tab_id.strip()
    cfg["include_subtabs"] = bool(include_subtabs)

    doc_id = cfg.get("doc_id") or ""
    if not doc_id:
        return {"ok": False, "error": "No Blueprint Google Doc is linked for this course yet. Paste the Google Doc URL first."}

    rk = cfg.get("resource_key") or ""
    tab_list_res = list_blueprint_tabs(doc_id, resource_key=rk)
    if not tab_list_res["ok"]:
        return {"ok": False, "error": tab_list_res["error"]}

    tabs = tab_list_res["tabs"]
    target_tab_id = cfg.get("tab_id") or (tabs[0]["tab_id"] if tabs else "t.0")
    parent_tab = next((t for t in tabs if t["tab_id"] == target_tab_id), None)
    if parent_tab is None and tabs:
        parent_tab = tabs[0]
        target_tab_id = parent_tab["tab_id"]

    parent_title = parent_tab["title"] if parent_tab else target_tab_id
    parent_read = read_blueprint_tab(doc_id, target_tab_id, resource_key=rk)
    if not parent_read["ok"]:
        return {"ok": False, "error": parent_read["error"]}

    child_tabs = get_child_subtabs(tabs, target_tab_id) if cfg["include_subtabs"] else []
    subtabs_loaded: list[dict[str, Any]] = []
    if child_tabs:
        def _fetch_child(ct: dict[str, Any]) -> dict[str, Any]:
            rr = read_blueprint_tab(doc_id, ct["tab_id"], resource_key=rk)
            return {
                "tab_id": ct["tab_id"],
                "title": ct["title"],
                "ok": rr["ok"],
                "content": rr.get("content", ""),
                "error": rr.get("error", ""),
            }

        with concurrent.futures.ThreadPoolExecutor(max_workers=min(4, len(child_tabs))) as pool:
            subtabs_loaded = list(pool.map(_fetch_child, child_tabs))

    with _get_course_lock(course_code):
        store = load_blueprint_review_store(course_code)
        analysis = analyze_course_against_blueprint(
            course_code=course_code,
            course_dir=course_dir,
            pages=pages,
            md_dir=md_dir,
            parent_md=parent_read["content"],
            subtabs=[s for s in subtabs_loaded if s.get("ok")],
            subtab_hints=cfg.get("lesson_subtab_hints") or {},
            existing_decisions=store.get("decisions") or {},
        )
        cfg["tab_id"] = target_tab_id
        cfg["tab_title"] = parent_title
        cfg["doc_url"] = build_gdocs_url(doc_id, resource_key=rk, tab_id=target_tab_id)

        scan_record = {
            "scanned_at": _now_iso(),
            "doc_id": doc_id,
            "doc_url": cfg["doc_url"],
            "tab_id": target_tab_id,
            "tab_title": parent_title,
            "include_subtabs": cfg["include_subtabs"],
            "subtabs_scanned": [
                {"tab_id": s["tab_id"], "title": s["title"], "ok": s["ok"]}
                for s in subtabs_loaded
            ],
            "available_tabs": [
                {
                    "tab_id": t["tab_id"],
                    "title": t["title"],
                    "nesting": t["nesting"],
                    "parent_tab_id": t["parent_tab_id"],
                }
                for t in tabs
            ],
            "proposals": analysis["proposals"],
            "checks_passed": analysis["checks_passed"],
            "counts": analysis["counts"],
        }
        store["config"] = {
            "doc_id": cfg["doc_id"],
            "resource_key": cfg.get("resource_key", ""),
            "tab_id": cfg["tab_id"],
            "tab_title": cfg["tab_title"],
            "doc_title": cfg.get("doc_title", ""),
            "doc_url": cfg["doc_url"],
            "include_subtabs": cfg["include_subtabs"],
        }
        store["last_scan"] = scan_record
        save_blueprint_review_store(course_code, store)

    return {
        "ok": True,
        "course_code": course_code,
        "config": cfg,
        "scan": scan_record,
    }


def record_proposal_decision(
    course_code: str,
    proposal_id: str,
    status: str,
    *,
    note: str = "",
    review_item_id: str = "",
) -> dict[str, Any]:
    if status not in ("pending", "accepted", "rejected", "queued"):
        return {"ok": False, "error": "Invalid proposal status"}
    with _get_course_lock(course_code):
        store = load_blueprint_review_store(course_code)
        decisions = dict(store.get("decisions") or {})
        if status == "pending":
            decisions.pop(proposal_id, None)
        else:
            decisions[proposal_id] = {
                "status": status,
                "note": (note or "").strip(),
                "review_item_id": review_item_id or "",
                "updated_at": _now_iso(),
            }
        store["decisions"] = decisions
        if store.get("last_scan"):
            store["last_scan"] = apply_decisions_to_scan(store["last_scan"], decisions)
        save_blueprint_review_store(course_code, store)
    return {"ok": True, "scan": store.get("last_scan")}
