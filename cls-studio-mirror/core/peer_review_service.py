"""3-Lens Peer Review Studio service for CLS Studio."""

from __future__ import annotations

import csv
import io
import json
from collections import Counter
from pathlib import Path
from typing import Any

from core import cls_linter, config, course_manager, db


def _normalize_priority(raw: str) -> str:
    p = (raw or "P1").strip().upper()
    if p in {"P0", "P1", "P2"}:
        return p
    if "0" in p or "HIGH" in p or "CRIT" in p:
        return "P0"
    if "2" in p or "LOW" in p:
        return "P2"
    return "P1"


def _normalize_lens(category: str, lens: str = "") -> str:
    if lens in {"writing", "graphics_ux", "technical"}:
        return lens
    c = (category or "").lower()
    if "tech" in c:
        return "technical"
    if any(k in c for k in ("comp", "img", "image", "graphic", "ux", "visual", "layout")):
        return "graphics_ux"
    return "writing"


def list_findings(
    course_code: str,
    *,
    page_filename: str = "",
    status: str = "",
    lens: str = "",
    priority: str = "",
    db_path: Path | None = None,
) -> dict[str, Any]:
    clauses = ["course_code = ?"]
    params: list[Any] = [course_code]
    if page_filename:
        clauses.append("page_filename = ?")
        params.append(page_filename)
    if status:
        clauses.append("status = ?")
        params.append(status)
    if lens:
        clauses.append("lens = ?")
        params.append(lens)
    if priority:
        clauses.append("priority = ?")
        params.append(priority.upper())

    where_sql = " AND ".join(clauses)
    with db.get_conn(db_path) as conn:
        rows = conn.execute(
            f"""
            SELECT * FROM peer_findings
            WHERE {where_sql}
            ORDER BY
                CASE status WHEN 'Open' THEN 0 WHEN 'In progress' THEN 1 WHEN 'Needs TA check' THEN 2 ELSE 3 END,
                CASE priority WHEN 'P0' THEN 0 WHEN 'P1' THEN 1 ELSE 2 END,
                created_at DESC
            """,
            params,
        ).fetchall()
        all_rows = conn.execute(
            "SELECT status, priority, lens, page_filename FROM peer_findings WHERE course_code = ?",
            (course_code,),
        ).fetchall()

    findings = [dict(r) for r in rows]
    by_status = Counter(r["status"] for r in all_rows)
    by_priority_open = Counter(r["priority"] for r in all_rows if r["status"] == "Open")
    by_lens_open = Counter(r["lens"] for r in all_rows if r["status"] == "Open")
    by_page_open = Counter(r["page_filename"] for r in all_rows if r["status"] == "Open")

    return {
        "course_code": course_code,
        "findings": findings,
        "summary": {
            "total": len(all_rows),
            "by_status": dict(by_status),
            "open_total": by_status.get("Open", 0),
            "open_by_priority": {
                "P0": by_priority_open.get("P0", 0),
                "P1": by_priority_open.get("P1", 0),
                "P2": by_priority_open.get("P2", 0),
            },
            "open_by_lens": {
                "writing": by_lens_open.get("writing", 0),
                "graphics_ux": by_lens_open.get("graphics_ux", 0),
                "technical": by_lens_open.get("technical", 0),
            },
            "open_by_page": dict(by_page_open),
        },
        "hub_import_available": (config.HUB_PEER_REVIEWS_DIR / f"{course_code}.json").is_file(),
    }


def upsert_finding(payload: dict[str, Any], db_path: Path | None = None) -> dict[str, Any]:
    course_code = str(payload.get("course_code") or "").strip()
    page_filename = str(payload.get("page_filename") or "").strip()
    issue = str(payload.get("issue") or "").strip()
    if not course_code or not page_filename or not issue:
        raise ValueError("course_code, page_filename, and issue are required.")

    fid = str(payload.get("id") or "").strip()
    now = db.utc_now()
    cat = str(payload.get("category") or "Writing").strip()
    lens = _normalize_lens(cat, str(payload.get("lens") or ""))
    prio = _normalize_priority(str(payload.get("priority") or "P1"))

    with db.get_conn(db_path) as conn:
        existing = conn.execute("SELECT * FROM peer_findings WHERE id = ?", (fid,)).fetchone() if fid else None
        if not existing:
            fid = fid or db.new_id("f")
            item = {
                "id": fid,
                "course_code": course_code,
                "desk_id": str(payload.get("desk_id") or ""),
                "page_filename": page_filename,
                "lens": lens,
                "priority": prio,
                "category": cat,
                "location": str(payload.get("location") or "").strip(),
                "anchor_text": str(payload.get("anchor_text") or "").strip()[:240],
                "anchor_selector": str(payload.get("anchor_selector") or "").strip(),
                "issue": issue,
                "recommendation": str(payload.get("recommendation") or "").strip(),
                "source_url": str(payload.get("source_url") or "").strip(),
                "status": str(payload.get("status") or "Open").strip(),
                "reviewer": str(payload.get("reviewer") or "jafitzgerald").strip(),
                "resolution_note": str(payload.get("resolution_note") or "").strip(),
                "autofix_code": str(payload.get("autofix_code") or "").strip(),
                "created_at": now,
                "updated_at": now,
            }
            conn.execute(
                """
                INSERT INTO peer_findings (
                    id, course_code, desk_id, page_filename, lens, priority, category,
                    location, anchor_text, anchor_selector, issue, recommendation,
                    source_url, status, reviewer, resolution_note, autofix_code,
                    created_at, updated_at
                ) VALUES (
                    :id, :course_code, :desk_id, :page_filename, :lens, :priority, :category,
                    :location, :anchor_text, :anchor_selector, :issue, :recommendation,
                    :source_url, :status, :reviewer, :resolution_note, :autofix_code,
                    :created_at, :updated_at
                )
                """,
                item,
            )
            return item

        merged = dict(existing)
        for field in (
            "desk_id", "page_filename", "category", "location", "anchor_text",
            "anchor_selector", "issue", "recommendation", "source_url", "status",
            "reviewer", "resolution_note", "autofix_code",
        ):
            if field in payload and payload[field] is not None:
                merged[field] = str(payload[field]).strip()
        if "priority" in payload and payload["priority"]:
            merged["priority"] = _normalize_priority(str(payload["priority"]))
        if "lens" in payload or "category" in payload:
            merged["lens"] = _normalize_lens(merged["category"], str(payload.get("lens") or merged["lens"]))
        merged["updated_at"] = now
        conn.execute(
            """
            UPDATE peer_findings SET
                desk_id=:desk_id, page_filename=:page_filename, lens=:lens, priority=:priority,
                category=:category, location=:location, anchor_text=:anchor_text,
                anchor_selector=:anchor_selector, issue=:issue, recommendation=:recommendation,
                source_url=:source_url, status=:status, reviewer=:reviewer,
                resolution_note=:resolution_note, autofix_code=:autofix_code, updated_at=:updated_at
            WHERE id=:id
            """,
            merged,
        )
        return merged


def delete_finding(finding_id: str, db_path: Path | None = None) -> bool:
    with db.get_conn(db_path) as conn:
        cur = conn.execute("DELETE FROM peer_findings WHERE id = ?", (finding_id,))
        return cur.rowcount > 0


def run_auto_audit(
    desk_id: str,
    course_code: str,
    page_filename: str = "",
    db_path: Path | None = None,
) -> dict[str, Any]:
    """Run deterministic 3-lens CLS audit across 1 page or all pages and insert new findings."""
    desk, cdir = course_manager.get_course_dir(desk_id, course_code)
    if not cdir.is_dir():
        raise FileNotFoundError(f"Course folder not found: {course_code}")

    if page_filename:
        targets = [cdir / page_filename]
    else:
        targets = sorted(
            p for p in cdir.glob("*.html")
            if not p.name.endswith(("_cls_draft.html", "_id_diff.html"))
        )

    existing_keys: set[tuple[str, str]] = set()
    with db.get_conn(db_path) as conn:
        rows = conn.execute(
            "SELECT page_filename, issue FROM peer_findings WHERE course_code = ?",
            (course_code,),
        ).fetchall()
        for r in rows:
            existing_keys.add((r["page_filename"], r["issue"]))

    added = 0
    per_page_reports: list[dict[str, Any]] = []
    for html_path in targets:
        if not html_path.is_file():
            continue
        html_text = html_path.read_text(encoding="utf-8", errors="ignore")
        report = cls_linter.lint_html_content(html_text, course_dir=cdir, filename=html_path.name)
        per_page_reports.append(
            {
                "filename": html_path.name,
                "score": report["score"],
                "counts": report["counts"],
            }
        )
        for iss in report["issues"]:
            key = (html_path.name, iss["issue"])
            if key in existing_keys:
                continue
            existing_keys.add(key)
            upsert_finding(
                {
                    "course_code": course_code,
                    "desk_id": desk["id"],
                    "page_filename": html_path.name,
                    "lens": iss["lens"],
                    "priority": iss["priority"],
                    "category": iss["category"],
                    "location": iss["location"],
                    "anchor_text": iss["anchor_text"],
                    "issue": iss["issue"],
                    "recommendation": iss["recommendation"],
                    "status": "Open",
                    "reviewer": "CLS Studio Auto-Audit",
                    "autofix_code": iss.get("autofix_code", ""),
                },
                db_path=db_path,
            )
            added += 1

    db.log_activity(
        "peer_audit_run",
        f"Ran automated CLS 3-lens audit on {course_code} ({len(per_page_reports)} page(s), {added} new finding(s)).",
        course_code=course_code,
        db_path=db_path,
    )
    return {
        "audited_pages": len(per_page_reports),
        "added_findings": added,
        "reports": per_page_reports,
    }


def import_from_hub(desk_id: str, course_code: str, db_path: Path | None = None) -> dict[str, Any]:
    """Read-only import of existing CLS ID Hub peer review JSON into CLS Studio SQLite."""
    hub_file = config.HUB_PEER_REVIEWS_DIR / f"{course_code}.json"
    if not hub_file.is_file():
        raise FileNotFoundError(f"No CLS ID Hub review file found for {course_code}.")
    data = json.loads(hub_file.read_text(encoding="utf-8"))
    pages = data.get("pages") or []
    imported = 0
    for page in pages:
        fname = page.get("filename") or ""
        for item in page.get("findings") or []:
            fid = str(item.get("id") or "").strip()
            cat = str(item.get("category") or "Writing")
            sec_prio = str(item.get("priority") or item.get("section") or "P1")
            upsert_finding(
                {
                    "id": fid,
                    "course_code": course_code,
                    "desk_id": desk_id,
                    "page_filename": fname,
                    "lens": _normalize_lens(cat),
                    "priority": _normalize_priority(sec_prio),
                    "category": cat,
                    "location": str(item.get("location") or item.get("anchor_label") or ""),
                    "anchor_text": str(item.get("anchor_quote") or item.get("quote") or ""),
                    "anchor_selector": str(item.get("anchor_selector") or ""),
                    "issue": str(item.get("issue") or "").strip() or "(Imported finding)",
                    "recommendation": str(item.get("recommendation") or item.get("suggested_solution") or ""),
                    "source_url": str(item.get("source_url") or ""),
                    "status": str(item.get("status") or "Open"),
                    "reviewer": "Imported from CLS ID Hub",
                    "resolution_note": str(item.get("resolution_note") or item.get("notes") or ""),
                },
                db_path=db_path,
            )
            imported += 1

    db.log_activity(
        "peer_review_imported",
        f"Imported {imported} finding(s) for {course_code} from CLS ID Hub.",
        course_code=course_code,
        db_path=db_path,
    )
    return {"imported": imported, "course_code": course_code}


def apply_finding_autofix(desk_id: str, finding_id: str, db_path: Path | None = None) -> dict[str, Any]:
    with db.get_conn(db_path) as conn:
        row = conn.execute("SELECT * FROM peer_findings WHERE id = ?", (finding_id,)).fetchone()
    if not row:
        raise KeyError(f"Finding not found: {finding_id}")
    finding = dict(row)
    code = finding.get("autofix_code") or ""
    if not code:
        raise ValueError("This finding does not have a deterministic safe autofix.")

    desk, cdir = course_manager.get_course_dir(desk_id, finding["course_code"], require_writable=True)
    target = config.assert_writable_path(cdir / finding["page_filename"])
    original = target.read_text(encoding="utf-8")
    updated, count, note = cls_linter.apply_safe_autofix(original, code)
    if count == 0:
        return {"applied": False, "count": 0, "note": note}

    snap = db.save_undo_snapshot(
        desk_id=desk["id"],
        course_code=finding["course_code"],
        filename=target.name,
        file_path=target,
        content=original,
        summary=f"Autofix {finding_id}: {note}",
        related_ids=[finding_id],
        db_path=db_path,
    )
    target.write_text(updated, encoding="utf-8")
    resolved = upsert_finding(
        {
            "id": finding_id,
            "course_code": finding["course_code"],
            "page_filename": finding["page_filename"],
            "issue": finding["issue"],
            "status": "Resolved",
            "resolution_note": f"Auto-fixed in CLS Studio: {note}",
        },
        db_path=db_path,
    )
    db.log_activity(
        "finding_autofixed",
        f"Auto-fixed {finding_id} on {target.name}: {note}",
        course_code=finding["course_code"],
        db_path=db_path,
    )
    return {"applied": True, "count": count, "note": note, "snapshot": snap, "finding": resolved}


def export_four_table_markdown(course_code: str, db_path: Path | None = None) -> str:
    """Export findings using the official CLS 4-table per-lesson peer review format (zero em dashes)."""
    data = list_findings(course_code, db_path=db_path)
    findings = data["findings"]
    by_page: dict[str, list[dict[str, Any]]] = {}
    for f in findings:
        by_page.setdefault(f["page_filename"], []).append(f)

    def _clean(s: str) -> str:
        return (s or "").replace("\u2014", ", ").replace("|", "\\|").replace("\n", " ").strip()

    lines = [f"# Peer review feedback: {course_code}", ""]
    for page in sorted(by_page.keys()):
        items = by_page[page]
        lines.append(f"## Peer review feedback: {page}")
        lines.append("")
        tech_items = [x for x in items if x["lens"] == "technical"]
        non_tech = [x for x in items if x["lens"] != "technical"]

        for prio, heading in (
            ("P0", "### P0: High priority"),
            ("P1", "### P1: Medium priority"),
            ("P2", "### P2: Low priority"),
        ):
            subset = [x for x in non_tech if x["priority"] == prio]
            lines.append(heading)
            lines.append("")
            lines.append("| Category & location | Issue | Suggested solution | Status |")
            lines.append("| :--- | :--- | :--- | :--- |")
            if not subset:
                lines.append("| None | No open or logged findings at this priority. | None | Clear |")
            else:
                for x in subset:
                    cat_loc = _clean(f"{x['category']}: {x['location']}" if x["location"] else x["category"])
                    lines.append(
                        f"| {cat_loc} | {_clean(x['issue'])} | {_clean(x['recommendation'])} | {_clean(x['status'])} |"
                    )
            lines.append("")

        lines.append("### Technical accuracy - ID and AI Generated")
        lines.append("")
        lines.append("| Location | Issue | Suggested solution | Status |")
        lines.append("| :--- | :--- | :--- | :--- |")
        if not tech_items:
            lines.append("| None | No technical accuracy issues logged. | None | Clear |")
        else:
            for x in tech_items:
                iss_text = _clean(x["issue"])
                if x.get("source_url"):
                    iss_text += f" Source: {x['source_url']}"
                lines.append(
                    f"| {_clean(x['location'] or 'Lesson content')} | {iss_text} | {_clean(x['recommendation'])} | {_clean(x['status'])} |"
                )
        lines.append("")

    return "\n".join(lines)


def export_csv(course_code: str, db_path: Path | None = None) -> str:
    data = list_findings(course_code, db_path=db_path)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        ["ID", "Page", "Lens", "Priority", "Category", "Location", "Issue", "Suggested solution", "Source URL", "Status", "Resolution note"]
    )
    for f in data["findings"]:
        writer.writerow(
            [
                f["id"],
                f["page_filename"],
                f["lens"],
                f["priority"],
                f["category"],
                f["location"],
                f["issue"].replace("\u2014", ", "),
                f["recommendation"].replace("\u2014", ", "),
                f["source_url"],
                f["status"],
                f["resolution_note"].replace("\u2014", ", "),
            ]
        )
    return buf.getvalue()
