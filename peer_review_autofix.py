#!/usr/bin/env python3
"""Mode-aware deterministic HTML auto-fix engine and Jetski prompt builder for Peer Review Studio.

Safety rules:
- Never modifies any HTML file when fix_mode is 'readonly'.
- In 'local_repo' mode, edits ONLY course_content/<CODE>/<file> inside the local repo
  (and only when the user explicitly unlocked Fix mode).
- In 'worktree_sandbox' mode, edits ONLY /tmp/review-<CODE>/course_content/<CODE>/<file>.
- Never mutates HTML tags, attribute names, URLs, <style>, or <script> syntax; operates
  strictly on HTML text nodes (outside style/script) with exact before/after previews and
  an atomic Undo snapshot saved under reviews/peer_reviews/.undo/<CODE>/.
"""

from __future__ import annotations

import datetime as dt
import html as html_mod
import json
import os
import re
import threading
from pathlib import Path
from typing import Any

APP_DIR = Path(__file__).resolve().parent
UNDO_ROOT = APP_DIR / "reviews" / "peer_reviews" / ".undo"

# Categories / sub-categories that should NEVER be auto-patched by simple text replacement
NON_AUTOFIX_CATEGORIES = {"Images"}
NON_AUTOFIX_SUBCATS = {"UI", "graphics", "visual", "alt text", "pedagogy"}

# Regexes to extract unambiguous literal replacements from Suggested solution / Issue text
EXACT_REPLACE_RES = [
    # Replace "foo" with "bar" / Change "foo" to "bar" / Rename "foo" to "bar" / Update "foo" to "bar"
    re.compile(
        r"""\b(?:replace|change|rename|update)\s+(?:all\s+(?:instances|occurrences)\s+of\s+)?["“]([^"”\n]{2,100})["”]\s+(?:with|to)\s+["“]([^"”\n]{1,120})["”]""",
        re.I,
    ),
    # Replace X with Y using single quotes (only when >= 3 chars to avoid contractions)
    re.compile(
        r"""\b(?:replace|change|rename)\s+'([^'\n]{3,80})'\s+(?:with|to)\s+'([^'\n]{2,100})'""",
        re.I,
    ),
]

HYPHENATE_RE = re.compile(r"""\bhyphenat(?:e|ing)\s+(.{3,300})""", re.I)
QUOTED_PHRASE_RE = re.compile(r"""["“]([^"”\n]{3,60})["”]""")
TAG_OR_TEXT_RE = re.compile(r"(<(?:script|style)\b[^>]*>.*?</(?:script|style)>|<[^>]+>)", re.I | re.S)


def _now_iso() -> str:
    return dt.datetime.now(tz=dt.timezone.utc).isoformat()


def resolve_target_html(
    repo_dir: Path,
    course_code: str,
    filename: str,
    fix_mode: str,
    worktree_path: str,
    desk_path: str = "",
) -> tuple[Path | None, str]:
    """Return (target_html_path, error_message) honoring Desk-connected mode-aware safety."""
    fname = Path(filename or "").name
    if not fname:
        return None, "This tab has no linked HTML file."

    if fix_mode == "readonly":
        # Prefer linked Desk path if it exists, then /tmp worktree, then active repo (read-only!)
        for cand_base in [desk_path, worktree_path, str(repo_dir)]:
            if not cand_base:
                continue
            cand = Path(cand_base) / "course_content" / course_code / fname
            if cand.is_file():
                return cand, ""
        return None, "HTML file not found in linked Desk or worktree."

    if fix_mode == "desk":
        if not desk_path:
            return None, "No editable Desk selected."
        course_dir = (Path(desk_path).resolve() / "course_content" / course_code).resolve()
        target = (course_dir / fname).resolve()
        if target.parent != course_dir or not target.is_file():
            return None, f"Course HTML not found in selected Desk ({course_dir})."
        return target, ""

    if fix_mode == "local_repo":
        course_dir = (repo_dir / "course_content" / course_code).resolve()
        target = (course_dir / fname).resolve()
        if target.parent != course_dir or not target.is_file():
            return None, f"Course HTML not found in local repository ({course_dir})."
        return target, ""

    if fix_mode == "worktree_sandbox":
        wt_base = Path("/tmp") / f"review-{course_code}" / "course_content" / course_code
        target = (wt_base / fname).resolve()
        if not str(target).startswith(str(wt_base.resolve())) or not target.is_file():
            return None, f"HTML file not found in worktree sandbox ({wt_base})."
        return target, ""

    return None, f"Unknown fix mode: {fix_mode}"


def get_checked_solution_actions(finding: dict[str, Any]) -> list[str]:
    """Return the user-checked action texts for a finding, or [] if none are checked."""
    raw = finding.get("solution_actions")
    if not isinstance(raw, list):
        return []
    out: list[str] = []
    for item in raw:
        if isinstance(item, dict) and item.get("checked"):
            txt = str(item.get("text") or "").strip()
            if txt:
                out.append(txt)
    return out


def extract_replacement_ops(finding: dict[str, Any]) -> list[tuple[str, str, str]]:
    """Infer safe, deterministic (find, replace, reason) text operations from a finding."""
    section = str(finding.get("section") or "p1")
    category = str(finding.get("category") or "Writing")
    subcat = str(finding.get("sub_category") or "").strip()
    issue = str(finding.get("issue") or "")
    checked_actions = get_checked_solution_actions(finding)
    sol = "\n".join(checked_actions) if checked_actions else str(finding.get("suggested_solution") or "")

    if category in NON_AUTOFIX_CATEGORIES or subcat in NON_AUTOFIX_SUBCATS:
        return []

    ops: list[tuple[str, str, str]] = []
    seen: set[tuple[str, str]] = set()

    def add_op(old: str, new: str, reason: str) -> None:
        old_c = old.strip()
        new_c = new.strip()
        if not old_c or old_c == new_c:
            return
        # Reject vague placeholders or multi-option text containing " or " / "..."
        if "..." in old_c or "..." in new_c or " or " in new_c.lower() and len(new_c) > 35:
            return
        # Avoid ultra-short tokens that risk corrupting unrelated substrings unless bounded word
        if len(old_c) < 3 and old_c != "\u2014":
            return
        key = (old_c, new_c)
        if key not in seen:
            seen.add(key)
            ops.append((old_c, new_c, reason))

    # 1. Explicit Replace/Change/Rename/Update "X" with/to "Y" in suggested solution
    for rx in EXACT_REPLACE_RES:
        for m in rx.finditer(sol):
            add_op(m.group(1), m.group(2), f'Replace "{m.group(1)}" with "{m.group(2)}"')

    # 2. Explicit Hyphenate "..." patterns (e.g. Hyphenate "single-agent discipline")
    for m_hyp in HYPHENATE_RE.finditer(sol):
        clause = m_hyp.group(1).split(".")[0]
        for qm in QUOTED_PHRASE_RE.finditer(clause):
            hyphenated = qm.group(1).strip()
            if "-" in hyphenated and not hyphenated.startswith("-"):
                unhyphenated = hyphenated.replace("-", " ")
                add_op(unhyphenated, hyphenated, f'Hyphenate "{unhyphenated}" -> "{hyphenated}"')

    # 3. Direct CLS standard exact phrases mentioned in issue + solution
    combined_low = (issue + "\n" + sol).lower()
    if "em dash" in combined_low and ("replace" in combined_low or "remove" in combined_low):
        # Safe text-node em-dash normalization (" — " -> ": " or "—" -> ", ")
        add_op(" \u2014 ", ": ", "Replace spaced em dashes with colons")
        add_op("\u2014", ", ", "Replace em dashes with commas")

    if '"to know before you begin"' in combined_low and '"before you begin"' in combined_low:
        add_op("To know before you begin", "Before you begin", 'Rename "To know before you begin" to "Before you begin"')

    if '"agent as a tool"' in combined_low and "sentence case" in combined_low:
        add_op("Agent as a Tool", "Agent as a tool", 'Convert "Agent as a Tool" to sentence case')

    if '"pre-built"' in combined_low and '"prebuilt"' in combined_low:
        add_op("pre-built", "prebuilt", 'Replace "pre-built" with "prebuilt"')
        add_op("Pre-built", "Prebuilt", 'Replace "Pre-built" with "Prebuilt"')

    # Do not auto-apply broad TA code fixes unless an unambiguous literal string rule matched
    if section == "tech" and not ops:
        return []

    return ops


def _split_html_parts(html_text: str) -> list[str]:
    return TAG_OR_TEXT_RE.split(html_text)


def _apply_ops_to_text_nodes(
    html_text: str,
    ops: list[tuple[str, str, str]],
    *,
    pre_split_parts: list[str] | None = None,
) -> tuple[str, list[dict[str, Any]]]:
    """Apply literal replacement ops strictly inside HTML text nodes (outside <script>, <style>, and tags)."""
    parts = pre_split_parts if pre_split_parts is not None else _split_html_parts(html_text)
    changes: list[dict[str, Any]] = []
    out_parts: list[str] = []
    compiled_ops = [
        (
            old,
            new,
            reason,
            re.compile(r"(?<![A-Za-z0-9_-])" + re.escape(old) + r"(?![A-Za-z0-9_-])")
            if re.fullmatch(r"[A-Za-z0-9-]+", old)
            else re.compile(re.escape(old)),
        )
        for old, new, reason in ops
    ]

    for idx, chunk in enumerate(parts):
        # Odd indices are tags or <script>/<style> blocks: never modify!
        if idx % 2 == 1 or not chunk or not chunk.strip():
            out_parts.append(chunk)
            continue

        updated = chunk
        for old, new, reason, pat in compiled_ops:
            if old not in updated:
                continue
            matches = list(pat.finditer(updated))
            if not matches:
                continue
            for m in matches:
                s = max(0, m.start() - 35)
                e = min(len(updated), m.end() + 35)
                before_snip = re.sub(r"\s+", " ", updated[s:e]).strip()
                after_snip = re.sub(r"\s+", " ", updated[s:m.start()] + new + updated[m.end():e]).strip()
                if len(changes) < 12:
                    changes.append(
                        {
                            "find": old,
                            "replace": new,
                            "reason": reason,
                            "before": before_snip,
                            "after": after_snip,
                        }
                    )
            updated = pat.sub(new, updated)
        out_parts.append(updated)

    return ("".join(out_parts) if pre_split_parts is None else html_text), changes


def analyze_finding_autofix(
    finding: dict[str, Any],
    html_text: str | None,
    *,
    pre_split_parts: list[str] | None = None,
) -> dict[str, Any]:
    """Check whether a single finding can be deterministically auto-applied in Hub."""
    if not html_text:
        return {"auto_fixable": False, "match_count": 0, "summary": "Needs Jetski (no HTML file linked)", "ops": []}

    ops = extract_replacement_ops(finding)
    if not ops:
        return {"auto_fixable": False, "match_count": 0, "summary": "Needs Jetski", "ops": []}

    new_html, changes = _apply_ops_to_text_nodes(html_text, ops, pre_split_parts=pre_split_parts)
    if not changes or (pre_split_parts is None and new_html == html_text):
        return {"auto_fixable": False, "match_count": 0, "summary": "Needs Jetski (no exact text match)", "ops": []}

    reasons = []
    for _, _, r in ops:
        if r not in reasons:
            reasons.append(r)
    return {
        "auto_fixable": True,
        "match_count": len(changes),
        "summary": "; ".join(reasons[:2]) + (f" (+{len(reasons) - 2} more)" if len(reasons) > 2 else ""),
        "ops": [{"find": o, "replace": n, "reason": r} for o, n, r in ops],
        "samples": changes[:5],
    }


def annotate_page_autofix(
    repo_dir: Path,
    course_code: str,
    page: dict[str, Any],
    fix_mode: str,
    worktree_path: str,
    desk_path: str = "",
) -> None:
    """Attach lightweight `autofix` metadata to every finding on a page (read-only analysis)."""
    fname = page.get("filename") or ""
    target, _ = resolve_target_html(repo_dir, course_code, fname, fix_mode, worktree_path, desk_path=desk_path)
    html_text = target.read_text(encoding="utf-8", errors="replace") if (target and target.is_file()) else None
    pre_split = _split_html_parts(html_text) if html_text else None
    for f in page.get("findings") or []:
        info = analyze_finding_autofix(f, html_text, pre_split_parts=pre_split)
        f["autofix"] = {
            "auto_fixable": info["auto_fixable"],
            "match_count": info["match_count"],
            "summary": info["summary"],
        }


def preview_batch_apply(
    repo_dir: Path,
    review_data: dict[str, Any],
    page_slug: str,
    finding_ids: list[str],
) -> dict[str, Any]:
    """Split selected findings into Auto-fixable (with exact snippets) vs. Needs Jetski (with 1 combined prompt)."""
    code = review_data["course_code"]
    page = next((p for p in review_data.get("pages") or [] if p.get("slug") == page_slug), None)
    if not page:
        raise ValueError(f"Page not found: {page_slug}")

    fix_cfg = review_data.get("fix_mode") or {}
    mode = str(fix_cfg.get("mode") or "readonly")
    desk_path = str(fix_cfg.get("desk_path") or "")
    wt_path = str((review_data.get("worktree") or {}).get("path") or f"/tmp/review-{code}")
    fname = str(page.get("filename") or "")

    target, target_err = resolve_target_html(repo_dir, code, fname, mode, wt_path, desk_path=desk_path)
    html_text = target.read_text(encoding="utf-8", errors="replace") if (target and target.is_file()) else None

    id_set = set(finding_ids)
    selected = [f for f in (page.get("findings") or []) if f.get("id") in id_set]
    if not selected:
        raise ValueError("Select at least 1 finding first.")

    auto_items: list[dict[str, Any]] = []
    jetski_items: list[dict[str, Any]] = []

    for f in selected:
        analysis = analyze_finding_autofix(f, html_text)
        if analysis["auto_fixable"]:
            auto_items.append(
                {
                    "id": f["id"],
                    "location": f.get("location") or "",
                    "category": f.get("category") or "",
                    "sub_category": f.get("sub_category") or "",
                    "summary": analysis["summary"],
                    "match_count": analysis["match_count"],
                    "samples": analysis.get("samples") or [],
                }
            )
        else:
            jetski_items.append(f)

    prompt_items = jetski_items if (mode != "readonly" and auto_items) else (jetski_items or selected)
    jetski_prompt = build_fix_prompt(review_data, page, prompt_items, target_path=str(target or ""))
    all_selected_prompt = build_fix_prompt(review_data, page, selected, target_path=str(target or ""))

    local_course_exists = (repo_dir / "course_content" / code / fname).is_file() if fname else False

    return {
        "ok": True,
        "course_code": code,
        "page_slug": page_slug,
        "filename": fname,
        "fix_mode": mode,
        "desk_path": desk_path,
        "target_path": str(target or ""),
        "target_error": target_err,
        "local_course_exists": local_course_exists,
        "can_write_now": mode in ("desk", "local_repo", "worktree_sandbox") and target is not None and not target_err,
        "auto_items": auto_items,
        "jetski_items": [
            {
                "id": f["id"],
                "section": f.get("section") or "",
                "category": f.get("category") or "",
                "sub_category": f.get("sub_category") or "",
                "location": f.get("location") or "",
                "issue": f.get("issue") or "",
                "suggested_solution": f.get("suggested_solution") or "",
                "chosen_actions": get_checked_solution_actions(f),
            }
            for f in jetski_items
        ],
        "jetski_prompt": jetski_prompt,
        "all_selected_prompt": all_selected_prompt,
    }


def _undo_file(course_code: str) -> Path:
    return UNDO_ROOT / course_code / "last_apply.json"


def _finding_history_file(course_code: str) -> Path:
    return UNDO_ROOT / course_code / "finding_history.json"


def _jetski_pre_snapshot_file(course_code: str) -> Path:
    return UNDO_ROOT / course_code / "jetski_pre_snapshot.json"


def save_jetski_pre_snapshot(
    course_code: str,
    page_slug: str,
    target_path: Path,
    finding_ids: list[str],
    prev_statuses: dict[str, str],
) -> dict[str, Any]:
    """Save a pre-edit HTML snapshot before a Jetski session edits a lesson file."""
    if not target_path.is_file():
        raise RuntimeError(f"Target HTML file not found: {target_path}")
    sf = _jetski_pre_snapshot_file(course_code)
    sf.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "saved_at": _now_iso(),
        "course_code": course_code,
        "page_slug": page_slug,
        "target_path": str(target_path),
        "original_html": target_path.read_text(encoding="utf-8", errors="replace"),
        "finding_ids": list(finding_ids),
        "prev_statuses": dict(prev_statuses),
    }
    tmp = sf.parent / f".jetski_pre.tmp-{os.getpid()}-{threading.get_ident()}"
    tmp.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, sf)
    return {"ok": True, "target_path": str(target_path), "finding_count": len(finding_ids)}


def finalize_jetski_undo_snapshot(
    course_code: str,
    page_slug: str,
    target_path: Path | None,
    applied_ids: list[str],
    prev_statuses: dict[str, str],
) -> bool:
    """Promote jetski_pre_snapshot.json into last_apply.json so Hub Undo restores the pre-Jetski HTML."""
    sf = _jetski_pre_snapshot_file(course_code)
    if not sf.is_file() or not target_path or not target_path.is_file() or not applied_ids:
        return False
    try:
        pre = json.loads(sf.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return False
    if str(pre.get("target_path") or "") != str(target_path):
        return False
    after_html = target_path.read_text(encoding="utf-8", errors="replace")
    if after_html == pre.get("original_html"):
        # No HTML change actually written
        sf.unlink(missing_ok=True)
        return False

    merged_prev = dict(pre.get("prev_statuses") or {})
    merged_prev.update(prev_statuses)
    uf = _undo_file(course_code)
    uf.parent.mkdir(parents=True, exist_ok=True)
    undo_payload = {
        "applied_at": _now_iso(),
        "course_code": course_code,
        "page_slug": page_slug,
        "fix_mode": "jetski",
        "source": "jetski",
        "target_path": str(target_path),
        "original_html": pre["original_html"],
        "after_html": after_html,
        "applied_finding_ids": list(applied_ids),
        "prev_statuses": {fid: merged_prev.get(fid, "Open") for fid in applied_ids},
    }
    tmp_u = uf.parent / f".last_apply.tmp-{os.getpid()}-{threading.get_ident()}"
    tmp_u.write_text(json.dumps(undo_payload, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp_u, uf)
    sf.unlink(missing_ok=True)
    return True


def _load_finding_history(course_code: str) -> dict[str, Any]:
    hf = _finding_history_file(course_code)
    if not hf.is_file():
        return {}
    try:
        raw = json.loads(hf.read_text(encoding="utf-8"))
        return raw if isinstance(raw, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _save_finding_history(course_code: str, history: dict[str, Any]) -> None:
    hf = _finding_history_file(course_code)
    hf.parent.mkdir(parents=True, exist_ok=True)
    tmp = hf.parent / f".finding_history.tmp-{os.getpid()}-{threading.get_ident()}"
    tmp.write_text(json.dumps(history, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, hf)


def _atomic_write_text(target: Path, content: str, tag: str = "prfix") -> None:
    tmp_h = target.parent / f".{target.name}.{tag}-{os.getpid()}-{threading.get_ident()}"
    try:
        with tmp_h.open("w", encoding="utf-8", newline="") as fh:
            fh.write(content)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_h, target)
    finally:
        if tmp_h.exists():
            try:
                tmp_h.unlink()
            except OSError:
                pass


def has_undo_snapshot(course_code: str) -> dict[str, Any]:
    uf = _undo_file(course_code)
    if not uf.is_file():
        return {"available": False}
    try:
        meta = json.loads(uf.read_text(encoding="utf-8"))
        applied_ids = meta.get("applied_finding_ids") or []
        if not applied_ids:
            return {"available": False}
        return {
            "available": True,
            "applied_at": meta.get("applied_at", ""),
            "target_path": meta.get("target_path", ""),
            "applied_count": len(applied_ids),
            "page_slug": meta.get("page_slug", ""),
        }
    except (OSError, json.JSONDecodeError):
        return {"available": False}


def _apply_ops_with_chunk_log(
    html_text: str,
    ops: list[tuple[str, str, str]],
) -> tuple[str, list[dict[str, Any]], list[dict[str, str]]]:
    """Apply ops to text nodes and also record exact (before_chunk, after_chunk) pairs for surgical per-finding undo."""
    parts = _split_html_parts(html_text)
    changes: list[dict[str, Any]] = []
    chunk_log: list[dict[str, str]] = []
    out_parts: list[str] = []
    compiled_ops = [
        (
            old,
            new,
            reason,
            re.compile(r"(?<![A-Za-z0-9_-])" + re.escape(old) + r"(?![A-Za-z0-9_-])")
            if re.fullmatch(r"[A-Za-z0-9-]+", old)
            else re.compile(re.escape(old)),
        )
        for old, new, reason in ops
    ]

    for idx, chunk in enumerate(parts):
        if idx % 2 == 1 or not chunk or not chunk.strip():
            out_parts.append(chunk)
            continue

        updated = chunk
        for old, new, reason, pat in compiled_ops:
            if old not in updated:
                continue
            matches = list(pat.finditer(updated))
            if not matches:
                continue
            for m in matches:
                s = max(0, m.start() - 35)
                e = min(len(updated), m.end() + 35)
                before_snip = re.sub(r"\s+", " ", updated[s:e]).strip()
                after_snip = re.sub(r"\s+", " ", updated[s:m.start()] + new + updated[m.end():e]).strip()
                if len(changes) < 12:
                    changes.append(
                        {
                            "find": old,
                            "replace": new,
                            "reason": reason,
                            "before": before_snip,
                            "after": after_snip,
                        }
                    )
            updated = pat.sub(new, updated)
        if updated != chunk:
            chunk_log.append({"before_chunk": chunk, "after_chunk": updated})
        out_parts.append(updated)

    return "".join(out_parts), changes, chunk_log


def execute_batch_apply(
    repo_dir: Path,
    review_data: dict[str, Any],
    page_slug: str,
    finding_ids: list[str],
) -> tuple[dict[str, Any], list[str], int]:
    """Apply auto-fixable findings atomically, save batch & per-finding Undo records, and return (summary, applied_ids, total_replacements)."""
    code = review_data["course_code"]
    fix_cfg = review_data.get("fix_mode") or {}
    mode = str(fix_cfg.get("mode") or "readonly")
    desk_path = str(fix_cfg.get("desk_path") or "")
    if mode not in ("desk", "local_repo", "worktree_sandbox"):
        raise RuntimeError("Fix mode is locked (Read-only). Select a writable Desk first before applying HTML edits.")

    page = next((p for p in review_data.get("pages") or [] if p.get("slug") == page_slug), None)
    if not page:
        raise ValueError(f"Page not found: {page_slug}")

    wt_path = str((review_data.get("worktree") or {}).get("path") or f"/tmp/review-{code}")
    fname = str(page.get("filename") or "")
    target, err = resolve_target_html(repo_dir, code, fname, mode, wt_path, desk_path=desk_path)
    if err or target is None:
        raise RuntimeError(err or "Target HTML file not available.")

    original_html = target.read_text(encoding="utf-8", errors="replace")
    working_html = original_html
    id_set = set(finding_ids)
    applied_ids: list[str] = []
    prev_statuses: dict[str, str] = {}
    per_finding_records: dict[str, dict[str, Any]] = {}
    total_changes = 0
    now = _now_iso()

    for f in page.get("findings") or []:
        if f.get("id") not in id_set:
            continue
        if f.get("cut"):
            continue
        cur_status = str(f.get("status") or ("Needs TA check" if f.get("section") == "tech" else "Open"))
        if (f.get("section") == "tech" and cur_status == "Fixed") or (f.get("section") != "tech" and cur_status == "Resolved"):
            continue
        ops = extract_replacement_ops(f)
        if not ops:
            continue
        next_html, changes, chunk_log = _apply_ops_with_chunk_log(working_html, ops)
        if changes and next_html != working_html:
            working_html = next_html
            fid = f["id"]
            applied_ids.append(fid)
            prev_statuses[fid] = cur_status
            total_changes += len(changes)
            per_finding_records[fid] = {
                "finding_id": fid,
                "course_code": code,
                "page_slug": page_slug,
                "fix_mode": mode,
                "target_path": str(target),
                "applied_at": now,
                "prev_status": cur_status,
                "ops": [{"find": o, "replace": n, "reason": r} for o, n, r in ops],
                "chunks": chunk_log,
            }

    if not applied_ids or working_html == original_html:
        raise RuntimeError("None of the selected findings had deterministic text changes to apply.")

    # Save batch Undo snapshot atomically before writing HTML
    uf = _undo_file(code)
    uf.parent.mkdir(parents=True, exist_ok=True)
    undo_payload = {
        "applied_at": now,
        "course_code": code,
        "page_slug": page_slug,
        "fix_mode": mode,
        "target_path": str(target),
        "original_html": original_html,
        "after_html": working_html,
        "applied_finding_ids": applied_ids,
        "prev_statuses": prev_statuses,
    }
    tmp_u = uf.parent / f".last_apply.tmp-{os.getpid()}-{threading.get_ident()}"
    tmp_u.write_text(json.dumps(undo_payload, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp_u, uf)

    # Save per-finding Undo records so individual findings can be undone in any order
    history = _load_finding_history(code)
    history.update(per_finding_records)
    _save_finding_history(code, history)

    # Write updated HTML atomically
    _atomic_write_text(target, working_html, tag="prfix")

    return (
        {
            "ok": True,
            "target_path": str(target),
            "applied_count": len(applied_ids),
            "total_replacements": total_changes,
            "applied_finding_ids": applied_ids,
            "prev_statuses": prev_statuses,
            "undo": has_undo_snapshot(code),
        },
        applied_ids,
        total_changes,
    )


def undo_last_apply(course_code: str) -> dict[str, Any]:
    """Restore the exact HTML snapshot from the last batch apply operation."""
    uf = _undo_file(course_code)
    if not uf.is_file():
        raise RuntimeError("No recent apply snapshot is available to undo.")
    snap = json.loads(uf.read_text(encoding="utf-8"))
    target = Path(snap["target_path"])
    original_html = snap["original_html"]

    _atomic_write_text(target, original_html, tag="prundo")
    uf.unlink(missing_ok=True)

    # Clean corresponding per-finding records so history stays synchronized
    history = _load_finding_history(course_code)
    changed_hist = False
    for fid in snap.get("applied_finding_ids") or []:
        if fid in history:
            history.pop(fid, None)
            changed_hist = True
    if changed_hist:
        _save_finding_history(course_code, history)

    return {
        "ok": True,
        "restored_path": str(target),
        "page_slug": snap.get("page_slug", ""),
        "prev_statuses": snap.get("prev_statuses") or {},
    }


def has_html_undo_ids(course_code: str) -> set[str]:
    """Return all finding IDs that currently have a Hub HTML rollback record (per-finding or legacy last_apply)."""
    ids = set(_load_finding_history(course_code).keys())
    uf = _undo_file(course_code)
    if uf.is_file():
        try:
            snap = json.loads(uf.read_text(encoding="utf-8"))
            for fid in snap.get("applied_finding_ids") or []:
                ids.add(str(fid))
        except (OSError, json.JSONDecodeError):
            pass
    return ids


def undo_single_finding(course_code: str, finding_id: str) -> dict[str, Any]:
    """Revert HTML changes made by Hub for a single finding (if any) without disturbing other applied fixes."""
    history = _load_finding_history(course_code)
    rec = history.get(finding_id)
    uf = _undo_file(course_code)

    # Legacy or Jetski-batch fallback: if finding_id is in last_apply.json without a per-finding chunk record
    if not rec and uf.is_file():
        try:
            snap = json.loads(uf.read_text(encoding="utf-8"))
            snap_ids = list(snap.get("applied_finding_ids") or [])
            if finding_id in snap_ids:
                target = Path(str(snap.get("target_path") or ""))
                prev_status = str((snap.get("prev_statuses") or {}).get(finding_id) or "")
                if snap_ids == [finding_id] and target.is_file():
                    _atomic_write_text(target, snap["original_html"], tag="prundo")
                    uf.unlink(missing_ok=True)
                    return {
                        "ok": True,
                        "html_reverted": True,
                        "reverted_replacements": 1,
                        "restored_path": str(target),
                        "prev_status": prev_status,
                        "message": "Restored original HTML and reopened finding.",
                    }
                return {
                    "ok": True,
                    "html_reverted": False,
                    "reverted_replacements": 0,
                    "restored_path": str(target),
                    "prev_status": prev_status,
                    "message": "Finding reopened. Because this edit was part of a multi-item batch, use 'Undo last apply' in the top bar if you want to revert the whole HTML pass.",
                }
        except (OSError, json.JSONDecodeError):
            pass

    if not rec:
        return {
            "ok": True,
            "html_reverted": False,
            "reverted_replacements": 0,
            "restored_path": "",
            "prev_status": "",
            "message": "Finding reopened. No Hub HTML auto-fix was recorded for this row.",
        }

    target = Path(str(rec.get("target_path") or ""))
    prev_status = str(rec.get("prev_status") or "")
    if not target.is_file():
        history.pop(finding_id, None)
        _save_finding_history(course_code, history)
        return {
            "ok": True,
            "html_reverted": False,
            "reverted_replacements": 0,
            "restored_path": str(target),
            "prev_status": prev_status,
            "message": "Finding reopened, but the original target HTML file is no longer mounted at that path.",
        }

    current_html = target.read_text(encoding="utf-8", errors="replace")

    # Fast exact path: if this finding was the sole change in last_apply.json and file matches after_html
    if uf.is_file():
        try:
            snap = json.loads(uf.read_text(encoding="utf-8"))
            snap_ids = list(snap.get("applied_finding_ids") or [])
            if (
                snap_ids == [finding_id]
                and str(snap.get("target_path") or "") == str(target)
                and snap.get("after_html") == current_html
            ):
                _atomic_write_text(target, snap["original_html"], tag="prundo")
                uf.unlink(missing_ok=True)
                history.pop(finding_id, None)
                _save_finding_history(course_code, history)
                return {
                    "ok": True,
                    "html_reverted": True,
                    "reverted_replacements": max(1, len(rec.get("chunks") or [])),
                    "restored_path": str(target),
                    "prev_status": prev_status,
                    "message": "Restored original HTML and reopened finding.",
                }
        except (OSError, json.JSONDecodeError):
            pass

    # Surgical per-finding rollback inside HTML text nodes only
    parts = _split_html_parts(current_html)
    reverted_count = 0
    chunks = list(rec.get("chunks") or [])

    # Pass 1: exact chunk-for-chunk reverse match (most surgical)
    remaining_chunks = list(chunks)
    for idx, chunk in enumerate(parts):
        if idx % 2 == 1 or not chunk or not chunk.strip():
            continue
        for c_idx, pair in enumerate(remaining_chunks):
            if chunk == pair.get("after_chunk"):
                parts[idx] = pair["before_chunk"]
                reverted_count += 1
                remaining_chunks.pop(c_idx)
                break

    next_html = "".join(parts)

    # Pass 2: fallback reverse literal ops inside text nodes if surrounding text in the chunk was also edited
    if reverted_count == 0:
        reverse_ops = [
            (str(op["replace"]), str(op["find"]), f"Undo: {op.get('reason') or ''}")
            for op in reversed(rec.get("ops") or [])
            if op.get("replace") and op.get("find")
        ]
        if reverse_ops:
            rev_html, rev_changes, _ = _apply_ops_with_chunk_log(current_html, reverse_ops)
            if rev_changes and rev_html != current_html:
                next_html = rev_html
                reverted_count = len(rev_changes)

    html_reverted = False
    if reverted_count > 0 and next_html != current_html:
        _atomic_write_text(target, next_html, tag="prundo")
        html_reverted = True

    # Remove from per-finding history and trim from last_apply.json if present
    history.pop(finding_id, None)
    _save_finding_history(course_code, history)
    if uf.is_file():
        try:
            snap = json.loads(uf.read_text(encoding="utf-8"))
            snap_ids = [x for x in (snap.get("applied_finding_ids") or []) if x != finding_id]
            if not snap_ids:
                uf.unlink(missing_ok=True)
            elif len(snap_ids) != len(snap.get("applied_finding_ids") or []):
                # Keep batch undo only if file was not independently diverged; otherwise clear stale batch snapshot
                uf.unlink(missing_ok=True)
        except (OSError, json.JSONDecodeError):
            pass

    if html_reverted:
        msg = f"Reverted {reverted_count} HTML replacement{'s' if reverted_count != 1 else ''} and reopened finding."
    else:
        msg = "Finding reopened. The applied replacement text was already changed or no longer present in the HTML file."
    return {
        "ok": True,
        "html_reverted": html_reverted,
        "reverted_replacements": reverted_count,
        "restored_path": str(target),
        "prev_status": prev_status,
        "message": msg,
    }


def build_fix_prompt(
    review_data: dict[str, Any],
    page: dict[str, Any],
    findings: list[dict[str, Any]],
    target_path: str = "",
) -> str:
    """Build a crisp, copy-ready Jetski prompt for 1 or more findings that cannot be auto-applied in Hub."""
    code = review_data.get("course_code") or ""
    title = review_data.get("course_title") or code
    page_slug = page.get("slug") or ""
    tab_title = page.get("tab_title") or page.get("page_title") or "Lesson"
    fname = page.get("filename") or ""
    fix_mode = (review_data.get("fix_mode") or {}).get("mode") or "readonly"
    all_ids = [str(f.get("id") or "") for f in findings if f.get("id")]
    ids_csv = ",".join(all_ids)
    engine_py = APP_DIR / "peer_review_engine.py"

    lines = [
        f"Apply the following {len(findings)} peer-review recommendation{'s' if len(findings) != 1 else ''} to **{code}** ({title}), **{tab_title}**.",
        "",
    ]
    if target_path and fix_mode != "readonly":
        lines.append(f"Target file to edit: `{target_path}`")
    elif fname:
        lines.append(f"Lesson HTML file: `course_content/{code}/{fname}` (confirm the writable course branch before editing).")

    lines.extend(
        [
            "",
            "Follow CLS Master Style Guide rules (zero em dashes, plain global English, bold UI control names, accurate alt text under 125 characters) and keep all surrounding interactive HTML/JS working cleanly.",
            "",
            "Recommendations to apply:",
        ]
    )

    for idx, f in enumerate(findings, start=1):
        fid = str(f.get("id") or "")
        sec = str(f.get("section") or "p1")
        prio = f.get("ta_priority") or ("P0" if sec == "p0" else "Check") if sec == "tech" else sec.upper()
        cat = str(f.get("category") or "Writing")
        sub = str(f.get("sub_category") or "").strip()
        tag = f"{prio} | {cat}" + (f" / {sub}" if sub else "")
        loc = str(f.get("location") or "General")
        issue = str(f.get("issue") or "").strip()
        sol = str(f.get("suggested_solution") or "").strip()
        chosen_actions = get_checked_solution_actions(f)
        links = [lk for lk in (f.get("issue_links") or []) if isinstance(lk, dict) and lk.get("url")]

        id_tag = f" (ID: `{fid}`)" if fid else ""
        lines.append(f"{idx}. **[{tag}] {loc}**{id_tag}")
        lines.append(f"   - Issue: {issue}")
        if len(chosen_actions) == 1:
            lines.append(f"   - Chosen action: {chosen_actions[0]}")
        elif len(chosen_actions) > 1:
            lines.append("   - Chosen actions:")
            for act in chosen_actions:
                lines.append(f"     - {act}")
        else:
            lines.append(f"   - Suggested solution: {sol}")
        for lk in links:
            lines.append(f"   - Official doc reference: {lk.get('label') or lk['url']} ({lk['url']})")
        lines.append("")

    if code and page_slug and ids_csv:
        lines.extend(
            [
                "Sync back to CLS ID Hub Peer Review Studio automatically:",
                f"1. Before editing the HTML file, save an Undo snapshot: `python3 {engine_py} snapshot-before-edit {code} {page_slug} {ids_csv}`",
                f"2. After editing the HTML file, mark the applied findings Resolved/Fixed (pass only the IDs you actually edited so any skipped items stay Open): `python3 {engine_py} mark-applied {code} {page_slug} {ids_csv} --note \"Applied by Jetski\"`",
                "",
            ]
        )

    lines.append("After applying the edits, summarize what you changed and flag any item that needs author confirmation before committing.")
    return "\n".join(lines).strip()
