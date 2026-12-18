"""Stage 4 Readiness Gate, Base64 GCS Standalone Bundler, and Course Map Generator."""

from __future__ import annotations

import base64
import mimetypes
import re
import shutil
from pathlib import Path
from typing import Any

from core import cls_linter, config, course_manager, db, git_desks, peer_review_service

GCS_BASE_URL = "https://storage.googleapis.com/cloud-training/cls-html5-courses"

ATTR_ASSET_RE = re.compile(
    r'(?P<attr>\b(?:src|data-src-without|data-src-with|data-stage-image))="(?P<path>reference-assets/[^"]+)"'
)
LOCAL_SCRIPT_RE = re.compile(
    r'<script\b[^>]*\bsrc="(?P<path>reference-assets/[^"]+\.js)"[^>]*></script>',
    re.I,
)


def _mime_for(path: Path) -> str:
    ext = path.suffix.lower()
    mapping = {
        ".webp": "image/webp",
        ".png": "image/png",
        ".svg": "image/svg+xml",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".gif": "image/gif",
    }
    return mapping.get(ext) or (mimetypes.guess_type(str(path))[0] or "application/octet-stream")


def check_readiness(desk_id: str, course_code: str, db_path: Path | None = None) -> dict[str, Any]:
    """Evaluate Stage 4 publication readiness gate across all pages of a course."""
    detail = course_manager.get_course_detail(desk_id, course_code)
    desk = detail["desk"]
    cdir = Path(detail["course_dir"])

    checks: list[dict[str, Any]] = []

    # 1. Writable Desk & non-protected branch
    branch_ok = desk["writable"] and desk["branch"] not in config.PROTECTED_BRANCHES
    checks.append(
        {
            "id": "branch_safety",
            "label": "Isolated writable feature branch",
            "passed": branch_ok,
            "severity": "blocking",
            "detail": (
                f"Active Desk '{desk['id']}' on feature branch '{desk['branch']}'."
                if branch_ok
                else f"Desk '{desk['id']}' ({desk['branch']}) is read-only or protected. Switch to a writable feature branch Desk."
            ),
        }
    )

    # 2. Manifest presence
    has_manifest = bool(detail["manifest"])
    checks.append(
        {
            "id": "manifest_present",
            "label": "course_manifest.yaml present",
            "passed": has_manifest,
            "severity": "blocking",
            "detail": "Course manifest loaded cleanly." if has_manifest else "Add course_manifest.yaml before bundling.",
        }
    )

    # 3. Peer review P0 gate
    pr = peer_review_service.list_findings(course_code, db_path=db_path)
    p0_open = pr["summary"]["open_by_priority"]["P0"]
    p1_open = pr["summary"]["open_by_priority"]["P1"]
    checks.append(
        {
            "id": "peer_review_p0",
            "label": "0 open P0 peer review findings",
            "passed": p0_open == 0,
            "severity": "blocking",
            "detail": (
                f"0 open P0 findings ({p1_open} P1 open, {pr['summary']['by_status'].get('Needs TA check', 0)} Needs TA check)."
                if p0_open == 0
                else f"{p0_open} open P0 finding(s) must be resolved in Peer Review Studio before publishing."
            ),
        }
    )

    # 4. CLS Linter P0 gate across all pages
    linter_p0 = 0
    linter_p1 = 0
    failing_pages: list[str] = []
    for p in detail["pages"]:
        html_path = cdir / p["filename"]
        rep = cls_linter.lint_html_content(
            html_path.read_text(encoding="utf-8", errors="ignore"),
            course_dir=cdir,
            filename=p["filename"],
        )
        linter_p0 += rep["counts"]["P0"]
        linter_p1 += rep["counts"]["P1"]
        if rep["counts"]["P0"] > 0:
            failing_pages.append(f"{p['filename']} ({rep['counts']['P0']} P0)")

    checks.append(
        {
            "id": "cls_linter_p0",
            "label": "0 P0 CLS style, shell, or broken-image errors",
            "passed": linter_p0 == 0,
            "severity": "blocking",
            "detail": (
                f"All {len(detail['pages'])} page(s) pass P0 CLS checks ({linter_p1} P1 warning(s))."
                if linter_p0 == 0
                else "Failing pages: " + ", ".join(failing_pages[:5])
            ),
        }
    )

    # 5. .gitignore rule for for_upload_to_storage
    gitignore_path = Path(desk["path"]) / ".gitignore"
    gi_ok = False
    if gitignore_path.is_file():
        gi_text = gitignore_path.read_text(encoding="utf-8", errors="ignore")
        gi_ok = "for_upload_to_storage" in gi_text
    checks.append(
        {
            "id": "gitignore_bundle",
            "label": ".gitignore excludes for_upload_to_storage/",
            "passed": gi_ok,
            "severity": "advisory",
            "detail": (
                "Upload bundles are safely ignored by Git."
                if gi_ok
                else "Bundling will automatically ensure for_upload_to_storage/ is added to .gitignore."
            ),
        }
    )

    blocking_failed = sum(1 for c in checks if c["severity"] == "blocking" and not c["passed"])
    return {
        "course_code": course_code,
        "desk_id": desk["id"],
        "ready": blocking_failed == 0,
        "blocking_failed": blocking_failed,
        "checks": checks,
        "bundled_files": detail["bundled_files"],
    }


def bundle_course_for_gcs(desk_id: str, course_code: str) -> dict[str, Any]:
    """Create 100% standalone HTML5 files with base64-inlined images in for_upload_to_storage/<CODE>/."""
    desk, cdir = course_manager.get_course_dir(desk_id, course_code, require_writable=True)
    if not cdir.is_dir():
        raise FileNotFoundError(f"Course folder not found: {course_code}")

    # Ensure .gitignore ignores upload bundles
    gi_path = config.assert_writable_path(Path(desk["path"]) / ".gitignore")
    gi_content = gi_path.read_text(encoding="utf-8", errors="ignore") if gi_path.is_file() else ""
    if "for_upload_to_storage" not in gi_content:
        gi_path.write_text(
            gi_content.rstrip() + "\n\n# Ignore standalone GCS HTML bundles\n**/for_upload_to_storage/\nfor_upload_to_storage/\n",
            encoding="utf-8",
        )

    out_dir = config.assert_writable_path(cdir / "for_upload_to_storage" / course_code)
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    detail = course_manager.get_course_detail(desk["id"], course_code)
    staged: list[dict[str, Any]] = []
    missing_assets: list[str] = []

    for page in detail["pages"]:
        src_path = cdir / page["filename"]
        html_text = src_path.read_text(encoding="utf-8")
        inlined_count = 0

        def _replace_attr(m: re.Match[str]) -> str:
            nonlocal inlined_count
            attr = m.group("attr")
            rel = m.group("path")
            asset_file = (cdir / rel).resolve()
            if not asset_file.is_file():
                missing_assets.append(f"{page['filename']}: {rel}")
                return m.group(0)
            b64 = base64.b64encode(asset_file.read_bytes()).decode("ascii")
            mime = _mime_for(asset_file)
            inlined_count += 1
            return f'{attr}="data:{mime};base64,{b64}"'

        def _replace_script(m: re.Match[str]) -> str:
            nonlocal inlined_count
            rel = m.group("path")
            js_file = (cdir / rel).resolve()
            if not js_file.is_file():
                missing_assets.append(f"{page['filename']}: {rel}")
                return m.group(0)
            inlined_count += 1
            return f"<script>\n{js_file.read_text(encoding='utf-8')}\n</script>"

        bundled_html = ATTR_ASSET_RE.sub(_replace_attr, html_text)
        bundled_html = LOCAL_SCRIPT_RE.sub(_replace_script, bundled_html)

        dest = config.assert_writable_path(out_dir / page["filename"])
        dest.write_text(bundled_html, encoding="utf-8")
        staged.append(
            {
                "filename": page["filename"],
                "title": page["title"],
                "kind": page["kind"],
                "inlined_assets": inlined_count,
                "size_kb": round(dest.stat().st_size / 1024, 1),
                "gcs_url": f"{GCS_BASE_URL}/{course_code}/{page['filename']}",
            }
        )

    db.log_activity(
        "course_bundled",
        f"Staged {len(staged)} standalone base64 HTML file(s) in for_upload_to_storage/{course_code}/.",
        course_code=course_code,
    )
    return {
        "bundled": True,
        "course_code": course_code,
        "output_dir": str(out_dir),
        "staged_count": len(staged),
        "missing_assets": sorted(set(missing_assets)),
        "files": staged,
    }


def generate_course_map(desk_id: str, course_code: str) -> dict[str, Any]:
    """Build CLS Course Map (Common + OnDemand_v1.0 with single Module 1) preview & TSV."""
    detail = course_manager.get_course_detail(desk_id, course_code)
    manifest = detail["manifest"]
    cinfo = manifest.get("course", {}) if isinstance(manifest.get("course"), dict) else {}
    title = cinfo.get("title") or course_code
    objectives = cinfo.get("learning_objectives") or cinfo.get("objectives") or []

    common_rows = [
        ["Course Title", title],
        ["Course Series", cinfo.get("course_series") or "N/A"],
        ["Course Code", course_code],
        ["Course Version", str(cinfo.get("version") or "1")],
        ["Project Lead", ", ".join(cinfo.get("project_leads") or []) or "TBD"],
        ["Course Level", cinfo.get("level") or "Intermediate"],
        ["Audience", cinfo.get("audience") or ""],
        ["Prerequisites", cinfo.get("prerequisites") or ""],
        ["Course Duration (minutes)", str(cinfo.get("estimated_duration_minutes") or 60)],
    ]
    for idx, obj in enumerate(objectives[:4], 1):
        common_rows.append([f"Course Objective {idx}", str(obj)])

    # Single Module 1 rule from course-bundler SKILL.md
    module_label = f"Module 1: {title}"
    ondemand_items: list[dict[str, Any]] = []
    for idx, page in enumerate(detail["pages"], 1):
        asset_type = {
            "introduction": "HTML5 - Course introduction",
            "lesson": "HTML5 - Lesson",
            "summary": "HTML5 - Course summary",
            "knowledge_check": "HTML5 - Knowledge check",
            "discovery_questions": "HTML5 - Discovery questions",
        }.get(page["kind"], "HTML5 - Reading")
        ondemand_items.append(
            {
                "order": idx,
                "module": module_label,
                "title": page["title"],
                "asset_type": asset_type,
                "filename": page["filename"],
                "gcs_url": f"{GCS_BASE_URL}/{course_code}/{page['filename']}",
            }
        )

    tsv_lines = ["Order\tModule\tItem Title\tAsset Type\tFilename\tResource Link (Column J)"]
    for it in ondemand_items:
        tsv_lines.append(
            f"{it['order']}\t{it['module']}\t{it['title']}\t{it['asset_type']}\t{it['filename']}\t{it['gcs_url']}"
        )

    return {
        "spreadsheet_title": f"Course Map | {course_code} | {title}",
        "module_name": module_label,
        "common_rows": common_rows,
        "ondemand_items": ondemand_items,
        "tsv": "\n".join(tsv_lines),
    }
