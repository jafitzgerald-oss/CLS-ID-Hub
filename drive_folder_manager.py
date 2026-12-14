#!/usr/bin/env python3
"""Google Drive course folder management for CLS ID Hub.

Parses and normalizes Drive folder URLs/IDs, syncs Drive folder & Google Doc
links into per-course GEMINI.md files, creates local ~/Courses/partner-enablement/
folders on demand, and performs read-only Drive folder scans via the gdrive CLI.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import urllib.parse
from pathlib import Path
from typing import Any

GDRIVE_BIN = os.environ.get(
    "COURSE_REVIEW_GDRIVE_BIN",
    "/google/bin/releases/gemini-agents-gdrive/gdrive",
)
GDOCS_BIN = os.environ.get(
    "COURSE_REVIEW_GDOCS_BIN",
    "/google/bin/releases/gemini-agents-gdocs/gdocs",
)
COURSES_PE_ROOT = Path.home() / "Courses" / "partner-enablement"
PE_TEMPLATE_PATH = Path.home() / "Courses" / "_templates" / "partner-enablement-course-GEMINI.md"

_DRIVE_FOLDER_URL_RE = re.compile(
    r"https?://drive\.google\.com/(?:drive/(?:u/\d+/)?folders/|open\?id=)([A-Za-z0-9_-]{10,})",
    re.I,
)
_BARE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{10,120}$")
_DOC_ID_RE = re.compile(r"(?:document/d/|/d/|^)([A-Za-z0-9_-]{16,})")
_STOP_WORDS = {"the", "a", "an", "and", "of", "for", "to", "in", "on", "with", "at", "by", "from"}


def parse_drive_folder_input(raw: str) -> dict[str, str]:
    """Parse a Google Drive folder URL or bare ID, preserving resourcekey."""
    text = (raw or "").strip()
    if not text:
        return {"folder_id": "", "resource_key": "", "folder_url": ""}

    folder_id = ""
    resource_key = ""

    m_url = _DRIVE_FOLDER_URL_RE.search(text)
    if m_url:
        folder_id = m_url.group(1).strip()
        try:
            parsed = urllib.parse.urlsplit(text)
            qs = urllib.parse.parse_qs(parsed.query)
            resource_key = (qs.get("resourcekey") or qs.get("resourceKey") or [""])[0].strip()
        except Exception:
            resource_key = ""
    elif text.startswith("http://") or text.startswith("https://"):
        try:
            parsed = urllib.parse.urlsplit(text)
            qs = urllib.parse.parse_qs(parsed.query)
            cand_id = (qs.get("id") or [""])[0].strip()
            if cand_id and _BARE_ID_RE.match(cand_id):
                folder_id = cand_id
                resource_key = (qs.get("resourcekey") or qs.get("resourceKey") or [""])[0].strip()
        except Exception:
            pass
    elif _BARE_ID_RE.match(text):
        folder_id = text

    if not folder_id:
        return {
            "error": "Paste a valid Google Drive folder URL (https://drive.google.com/drive/folders/...) or folder ID.",
        }

    url = f"https://drive.google.com/drive/folders/{folder_id}"
    if resource_key:
        url = f"{url}?resourcekey={urllib.parse.quote(resource_key, safe='')}"

    return {
        "folder_id": folder_id,
        "resource_key": resource_key,
        "folder_url": url,
    }


def extract_drive_folder_from_gemini(md_dir: Path | None) -> dict[str, str]:
    """Read Google Drive Folder URL/ID from a course's GEMINI.md if present."""
    if md_dir is None or not md_dir.is_dir():
        return {"folder_id": "", "resource_key": "", "folder_url": ""}
    gemini_md = md_dir / "GEMINI.md"
    if not gemini_md.is_file():
        return {"folder_id": "", "resource_key": "", "folder_url": ""}
    try:
        text = gemini_md.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return {"folder_id": "", "resource_key": "", "folder_url": ""}

    m_line = re.search(
        r"Google Drive(?:\s+Course)?\s+Folder:\*?\*?\s*(?:`)?([^\s`<>]+)(?:`)?",
        text,
        re.I,
    )
    if not m_line:
        return {"folder_id": "", "resource_key": "", "folder_url": ""}
    cand = m_line.group(1).strip()
    if cand.startswith("<") and cand.endswith(">"):
        return {"folder_id": "", "resource_key": "", "folder_url": ""}
    parsed = parse_drive_folder_input(cand)
    if parsed.get("error"):
        return {"folder_id": "", "resource_key": "", "folder_url": ""}
    return parsed


def _slugify_short(title: str, max_words: int = 3) -> str:
    cleaned = re.sub(r"['’]", "", (title or "").lower())
    words = [w for w in re.findall(r"[a-z0-9]+", cleaned) if w and w not in _STOP_WORDS]
    if not words:
        words = re.findall(r"[a-z0-9]+", cleaned)
    if not words:
        return "course"
    return "-".join(words[:max_words])


def _normalize_track_slug(raw: str) -> str:
    slug = re.sub(r"[^a-z0-9-]+", "-", (raw or "").strip().lower()).strip("-")
    return slug or "standalone"


def list_partner_enablement_tracks() -> list[str]:
    tracks: list[str] = []
    if COURSES_PE_ROOT.is_dir():
        for entry in sorted(COURSES_PE_ROOT.iterdir(), key=lambda p: p.name.lower()):
            if not entry.is_dir() or entry.name.startswith(".") or entry.name.startswith("_"):
                continue
            tracks.append(entry.name)
    if "standalone" not in tracks:
        tracks.append("standalone")
    # Put learning paths before standalone
    tracks.sort(key=lambda t: (1 if t == "standalone" else 0, t.lower()))
    return tracks


def _atomic_write_text(path: Path, text: str) -> None:
    tmp = path.parent / f".{path.name}.crh-drive-tmp-{os.getpid()}"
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


def _infer_learning_path_label(md_dir: Path) -> str:
    try:
        rel = md_dir.resolve().relative_to(COURSES_PE_ROOT.resolve())
        if len(rel.parts) >= 2:
            return rel.parts[0]
    except Exception:
        pass
    return "standalone"


def _build_initial_gemini_md(
    md_dir: Path,
    *,
    course_code: str,
    course_title: str,
    repo_dir: Path,
    folder_url: str = "",
    doc_id: str = "",
    doc_url: str = "",
    tab_rows: list[tuple[str, str, str]] | None = None,
) -> str:
    track = _infer_learning_path_label(md_dir)
    html_dir = (repo_dir / "course_content" / course_code).resolve()
    doc_url_val = doc_url or (f"https://docs.google.com/document/d/{doc_id}/edit" if doc_id else "<GOOGLE_DOC_URL>")
    doc_id_val = doc_id or "<GOOGLE_DOC_ID>"
    drive_val = folder_url or "<GOOGLE_DRIVE_FOLDER_URL>"

    rows = list(tab_rows or [])
    if not rows:
        md_files = sorted(
            p.name
            for p in md_dir.iterdir()
            if p.is_file() and p.suffix.lower() == ".md" and p.name.lower() not in {"gemini.md", "readme.md"}
        )
        for fname in md_files:
            label = re.sub(r"^\d+[_-]", "", fname[:-3]).replace("_", " ").replace("-", " ").strip().capitalize() or fname[:-3]
            rows.append((fname, label, "t.0" if fname.startswith("00_") else "<TAB_ID>"))
        if not rows:
            rows = [
                ("00_course_outline.md", "Course outline", "t.0"),
                ("01_course_introduction.md", "Course introduction", "<TAB_ID>"),
            ]

    table_lines = "\n".join(f"| `{fn}` | {lbl} | `{tid}` |" for fn, lbl, tid in rows)
    return (
        "---\n"
        f'description: "Auto-sync local Markdown files with the {course_title} Google Doc before and after every edit."\n'
        "---\n\n"
        f"# {course_title} (`{course_code}`)\n\n"
        "- **Workflow:** Partner Enablement (GitHub + Google Docs + CLS ID Hub)\n"
        f"- **Learning Path:** `{track}`\n"
        f"- **GitHub HTML Folder:** `{html_dir}/`\n"
        f"- **Google Drive Course Folder:** {drive_val}\n"
        f"- **Google Doc ID:** `{doc_id_val}`\n"
        f"- **Google Doc URL:** {doc_url_val}\n\n"
        "## Tab-to-File Mapping\n\n"
        "| Local Markdown File | Google Doc Tab | Tab ID |\n"
        "|---|---|---|\n"
        f"{table_lines}\n\n"
        "## Mandatory Sync Workflow\n\n"
        "1. Always pass `--tab <TAB_ID>` and `--target-width 540`.\n"
        "2. Pull (`mutate sync`) before reading or editing any mapped `.md` file.\n"
        "3. Push immediately after every edit to a mapped `.md` file.\n"
        "4. Never force-resolve sync conflicts (`--prefer-local` / `--prefer-remote`) without user confirmation.\n\n"
        "```bash\n"
        f'/google/bin/releases/gemini-agents-gdocs/gdocs mutate sync {doc_id_val} "{md_dir.resolve()}/<LOCAL_FILE.md>" --tab <TAB_ID> --target-width 540\n'
        "```\n"
    )


def sync_drive_folder_to_gemini(
    md_dir: Path,
    *,
    course_code: str,
    course_title: str,
    repo_dir: Path,
    folder_url: str,
    doc_id: str = "",
    doc_url: str = "",
    tab_rows: list[tuple[str, str, str]] | None = None,
) -> dict[str, Any]:
    """Create or update GEMINI.md inside md_dir with the Drive folder (and optional Doc) URL."""
    gemini_md = md_dir / "GEMINI.md"
    created = False

    if not gemini_md.is_file():
        content = _build_initial_gemini_md(
            md_dir,
            course_code=course_code,
            course_title=course_title,
            repo_dir=repo_dir,
            folder_url=folder_url,
            doc_id=doc_id,
            doc_url=doc_url,
            tab_rows=tab_rows,
        )
        _atomic_write_text(gemini_md, content)
        return {"ok": True, "created": True, "updated": True, "gemini_path": str(gemini_md)}

    orig = gemini_md.read_text(encoding="utf-8", errors="replace")
    text = orig

    drive_line = f"- **Google Drive Folder:** {folder_url}" if folder_url else ""
    drive_pat = re.compile(r"^-\s+\*\*Google Drive(?:\s+Course)?\s+Folder:\*\*.*$", re.I | re.M)
    if folder_url:
        if drive_pat.search(text):
            text = drive_pat.sub(lambda m: re.sub(r":\*\*.*$", f":** {folder_url}", m.group(0)), text, count=1)
        else:
            # Insert after Google Doc URL or GitHub HTML Folder or first H1
            anchor = re.search(r"^-\s+\*\*(?:Google Doc URL|Google Doc ID|GitHub HTML Folder):\*\*.*$", text, re.I | re.M)
            if anchor:
                pos = anchor.end()
                text = text[:pos] + "\n" + drive_line + text[pos:]
            else:
                h1 = re.search(r"^#\s+.+$", text, re.M)
                if h1:
                    pos = h1.end()
                    text = text[:pos] + "\n\n" + drive_line + text[pos:]
                else:
                    text = drive_line + "\n\n" + text
    else:
        # Remove existing Google Drive Folder line when explicitly cleared
        if drive_pat.search(text):
            text = re.sub(r"\n?^-\s+\*\*Google Drive(?:\s+Course)?\s+Folder:\*\*.*$", "", text, count=1, flags=re.I | re.M)

    if doc_id:
        eff_doc_url = doc_url or f"https://docs.google.com/document/d/{doc_id}/edit"
        id_pat = re.compile(r"^-\s+\*\*Google Doc ID:\*\*.*$", re.I | re.M)
        url_pat = re.compile(r"^-\s+\*\*Google Doc URL:\*\*.*$", re.I | re.M)
        if id_pat.search(text):
            text = id_pat.sub(f"- **Google Doc ID:** `{doc_id}`", text, count=1)
        else:
            anchor = drive_pat.search(text)
            if anchor:
                pos = anchor.end()
                text = text[:pos] + f"\n- **Google Doc ID:** `{doc_id}`" + text[pos:]
        if url_pat.search(text):
            text = url_pat.sub(f"- **Google Doc URL:** {eff_doc_url}", text, count=1)
        else:
            anchor = id_pat.search(text)
            if anchor:
                pos = anchor.end()
                text = text[:pos] + f"\n- **Google Doc URL:** {eff_doc_url}" + text[pos:]
        # Also replace <GOOGLE_DOC_ID> placeholder in command template if present
        text = text.replace("<GOOGLE_DOC_ID>", doc_id)

        # If tab_rows provided and existing table still has <TAB_ID> placeholders, fill them
        if tab_rows and "<TAB_ID>" in text:
            for fn, lbl, tid in tab_rows:
                if tid and tid != "<TAB_ID>":
                    row_pat = re.compile(
                        rf"^(\|\s*`{re.escape(fn)}`\s*\|\s*)([^|]+?)(\s*\|\s*`)<TAB_ID>(`\s*\|)$",
                        re.M,
                    )
                    text = row_pat.sub(rf"\g<1>{lbl}\g<3>{tid}\g<4>", text, count=1)

    updated = text != orig
    if updated:
        _atomic_write_text(gemini_md, text)
    return {"ok": True, "created": created, "updated": updated, "gemini_path": str(gemini_md)}


def create_local_course_folder(
    *,
    course_code: str,
    course_title: str,
    track: str,
    repo_dir: Path,
    folder_url: str = "",
) -> dict[str, Any]:
    """Create ~/Courses/partner-enablement/<track>/<CODE>_<slug>/ and seed GEMINI.md."""
    safe_track = _normalize_track_slug(track)
    safe_code = re.sub(r"[^A-Za-z0-9._-]+", "-", course_code.strip())
    if not safe_code:
        return {"ok": False, "error": "Invalid course code."}

    slug = _slugify_short(course_title, max_words=3)
    folder_name = f"{safe_code}_{slug}"
    target_dir = (COURSES_PE_ROOT / safe_track / folder_name).resolve()

    # Safety: keep strictly inside ~/Courses/partner-enablement
    try:
        target_dir.relative_to(COURSES_PE_ROOT.resolve())
    except ValueError:
        return {"ok": False, "error": "Target folder must stay inside ~/Courses/partner-enablement/."}

    target_dir.mkdir(parents=True, exist_ok=True)
    res = sync_drive_folder_to_gemini(
        target_dir,
        course_code=course_code,
        course_title=course_title,
        repo_dir=repo_dir,
        folder_url=folder_url,
    )
    return {
        "ok": True,
        "path": str(target_dir),
        "folder_name": target_dir.name,
        "track": safe_track,
        "gemini_path": res.get("gemini_path", ""),
        "created_gemini": bool(res.get("created")),
    }


def _extract_json_any(raw: str) -> Any:
    text = (raw or "").strip()
    if not text:
        return None
    try:
        return json.loads(text)
    except Exception:
        pass
    for open_ch, close_ch in (("[", "]"), ("{", "}")):
        start = text.find(open_ch)
        end = text.rfind(close_ch)
        if start != -1 and end > start:
            try:
                return json.loads(text[start : end + 1])
            except Exception:
                pass
    return None


def _classify_drive_item(item: dict[str, Any]) -> dict[str, Any] | None:
    file_id = str(item.get("id") or item.get("fileId") or item.get("file_id") or "").strip()
    name = str(item.get("name") or item.get("title") or "").strip()
    if not file_id or not name:
        return None
    mime = str(item.get("mimeType") or item.get("mime_type") or "").strip()
    rk = str(item.get("resourceKey") or item.get("resource_key") or "").strip()
    web_url = str(item.get("webViewLink") or item.get("web_view_link") or item.get("url") or "").strip()
    modified = str(item.get("modifiedTime") or item.get("modified_time") or "").strip()

    if mime == "application/vnd.google-apps.document":
        kind, kind_label = "doc", "Google Doc"
        default_url = f"https://docs.google.com/document/d/{file_id}/edit"
    elif mime == "application/vnd.google-apps.spreadsheet":
        kind, kind_label = "sheet", "Google Sheet"
        default_url = f"https://docs.google.com/spreadsheets/d/{file_id}/edit"
    elif mime == "application/vnd.google-apps.presentation":
        kind, kind_label = "slide", "Google Slides"
        default_url = f"https://docs.google.com/presentation/d/{file_id}/edit"
    elif mime == "application/vnd.google-apps.folder":
        kind, kind_label = "folder", "Folder"
        default_url = f"https://drive.google.com/drive/folders/{file_id}"
    else:
        kind, kind_label = "file", "File"
        default_url = f"https://drive.google.com/file/d/{file_id}/view"

    url = web_url or default_url
    if rk and "resourcekey=" not in url.lower():
        sep = "&" if "?" in url else "?"
        url = f"{url}{sep}resourcekey={urllib.parse.quote(rk, safe='')}"

    return {
        "id": file_id,
        "name": name,
        "mime_type": mime,
        "kind": kind,
        "kind_label": kind_label,
        "url": url,
        "modified_time": modified,
    }


def scan_drive_folder(folder_id: str) -> dict[str, Any]:
    """Read-only scan of a Google Drive folder using gdrive readonly ls --json."""
    if not folder_id:
        return {"ok": False, "error": "Save a Google Drive folder URL first."}
    if not Path(GDRIVE_BIN).is_file():
        return {"ok": False, "error": "Google Drive CLI tool is not available on this machine."}

    try:
        proc = subprocess.run(
            [GDRIVE_BIN, "readonly", "ls", folder_id, "--max", "50", "--json"],
            capture_output=True,
            text=True,
            timeout=45,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": "Timed out listing files in Google Drive folder."}
    except OSError as exc:
        return {"ok": False, "error": f"Could not run gdrive CLI ({exc})."}

    parsed = _extract_json_any(proc.stdout)
    if proc.returncode != 0 and parsed is None:
        err = (proc.stderr or proc.stdout or "").strip().splitlines()
        msg = err[-1].strip() if err else "Could not read Google Drive folder."
        return {"ok": False, "error": msg}

    raw_items: list[Any] = []
    if isinstance(parsed, list):
        raw_items = parsed
    elif isinstance(parsed, dict):
        for key in ("files", "items", "entries", "results"):
            if isinstance(parsed.get(key), list):
                raw_items = parsed[key]
                break

    items: list[dict[str, Any]] = []
    for raw in raw_items:
        if isinstance(raw, dict):
            norm = _classify_drive_item(raw)
            if norm:
                items.append(norm)

    order = {"doc": 0, "sheet": 1, "slide": 2, "folder": 3, "file": 4}
    items.sort(key=lambda x: (order.get(x["kind"], 9), x["name"].lower()))

    # Optional read-only info lookup for folder display name
    folder_name = ""
    try:
        info_proc = subprocess.run(
            [GDRIVE_BIN, "readonly", "info", folder_id, "--json"],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        info_data = _extract_json_any(info_proc.stdout)
        if isinstance(info_data, dict):
            folder_name = str(info_data.get("name") or info_data.get("title") or "").strip()
    except Exception:
        pass

    return {
        "ok": True,
        "folder_id": folder_id,
        "folder_name": folder_name,
        "count": len(items),
        "items": items,
    }


def _list_gdoc_tabs(doc_id: str) -> list[dict[str, str]]:
    if not doc_id or not Path(GDOCS_BIN).is_file():
        return []
    try:
        proc = subprocess.run(
            [GDOCS_BIN, "readonly", "list-tabs", doc_id, "--json"],
            capture_output=True,
            text=True,
            timeout=25,
            check=False,
        )
    except Exception:
        return []
    parsed = _extract_json_any(proc.stdout)
    raw_tabs: list[Any] = []
    if isinstance(parsed, list):
        raw_tabs = parsed
    elif isinstance(parsed, dict):
        for key in ("tabs", "items"):
            if isinstance(parsed.get(key), list):
                raw_tabs = parsed[key]
                break

    out: list[dict[str, str]] = []

    def _walk(nodes: list[Any]) -> None:
        for node in nodes:
            if not isinstance(node, dict):
                continue
            props = node.get("tabProperties") if isinstance(node.get("tabProperties"), dict) else node
            tid = str(props.get("tabId") or props.get("tab_id") or props.get("id") or "").strip()
            title = str(props.get("title") or props.get("name") or "").strip()
            if tid:
                out.append({"tab_id": tid, "title": title})
            children = node.get("childTabs") or node.get("child_tabs") or node.get("children") or []
            if isinstance(children, list) and children:
                _walk(children)

    _walk(raw_tabs)
    return out


def _match_tabs_to_md_files(md_dir: Path, tabs: list[dict[str, str]]) -> list[tuple[str, str, str]]:
    md_files = sorted(
        p.name
        for p in md_dir.iterdir()
        if p.is_file() and p.suffix.lower() == ".md" and p.name.lower() not in {"gemini.md", "readme.md"}
    )
    if not md_files or not tabs:
        return []

    def _toks(s: str) -> set[str]:
        return {w for w in re.findall(r"[a-z0-9]+", s.lower()) if w and w not in _STOP_WORDS}

    used_tabs: set[str] = set()
    rows: list[tuple[str, str, str]] = []
    for fname in md_files:
        stem = re.sub(r"^\d+[_-]", "", fname[:-3])
        ftoks = _toks(stem)
        best: dict[str, str] | None = None
        best_score = 0.0
        for tab in tabs:
            if tab["tab_id"] in used_tabs:
                continue
            ttoks = _toks(tab["title"])
            if not ftoks or not ttoks:
                continue
            ov = len(ftoks & ttoks)
            if ov == 0:
                continue
            score = ov / len(ftoks | ttoks)
            if score > best_score:
                best_score = score
                best = tab
        if best and best_score >= 0.4:
            used_tabs.add(best["tab_id"])
            rows.append((fname, best["title"] or stem, best["tab_id"]))
        elif fname.startswith("00_") and any(t["tab_id"] == "t.0" and "t.0" not in used_tabs for t in tabs):
            t0 = next(t for t in tabs if t["tab_id"] == "t.0")
            used_tabs.add("t.0")
            rows.append((fname, t0["title"] or "Course outline", "t.0"))
        else:
            label = stem.replace("_", " ").replace("-", " ").strip().capitalize() or fname[:-3]
            rows.append((fname, label, "<TAB_ID>"))
    return rows


def link_google_doc_to_gemini(
    md_dir: Path,
    *,
    course_code: str,
    course_title: str,
    repo_dir: Path,
    doc_id: str,
    doc_url: str = "",
    folder_url: str = "",
) -> dict[str, Any]:
    """Link a Google Doc (found in the Drive folder) into the course's GEMINI.md."""
    clean_id = (doc_id or "").strip()
    m = _DOC_ID_RE.search(clean_id)
    if m:
        clean_id = m.group(1).strip()
    if not clean_id:
        return {"ok": False, "error": "Invalid Google Doc ID."}

    tabs = _list_gdoc_tabs(clean_id)
    tab_rows = _match_tabs_to_md_files(md_dir, tabs) if tabs else []
    res = sync_drive_folder_to_gemini(
        md_dir,
        course_code=course_code,
        course_title=course_title,
        repo_dir=repo_dir,
        folder_url=folder_url,
        doc_id=clean_id,
        doc_url=doc_url or f"https://docs.google.com/document/d/{clean_id}/edit",
        tab_rows=tab_rows,
    )
    matched_count = sum(1 for _, _, tid in tab_rows if tid and tid != "<TAB_ID>")
    return {
        "ok": True,
        "doc_id": clean_id,
        "doc_url": doc_url or f"https://docs.google.com/document/d/{clean_id}/edit",
        "tabs_found": len(tabs),
        "tabs_matched": matched_count,
        "gemini_path": res.get("gemini_path", ""),
        "updated": bool(res.get("updated")),
    }
