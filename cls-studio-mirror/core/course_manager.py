"""Partner Enablement course discovery, manifest management, and New Course Wizard."""

from __future__ import annotations

import html as html_lib
import re
from pathlib import Path
from typing import Any

import yaml

from core import config, db, git_desks, rise_html_engine

COURSE_CODE_RE = re.compile(r"^[A-Z0-9][A-Z0-9_-]{2,32}$")

COURSE_COMPONENT_STANDARDS_CSS = """
  <style id="course-component-standards">
    /* Settled CLS HTML5 Course Reader UI & Component Standards */
    :root {
      --font-mono: 'Google Sans Code', 'Roboto Mono', Menlo, monospace;
      --fs-ui: 0.96875rem;
      --fs-badge: 0.96875rem;
    }
    body:not(.stage-window-mode) .main-content .faq-card {
      gap: 0;
      padding: 0 !important;
      overflow: hidden;
      background: #ffffff;
      border: 1px solid #dadce0;
      transition: border-color 0.18s ease, box-shadow 0.18s ease;
    }
    body:not(.stage-window-mode) .main-content .faq-card:has(> .faq-disclosure > summary.faq-disclosure-summary:hover) {
      border-color: #1967d2;
      box-shadow: 0 2px 8px rgba(25, 103, 210, 0.12);
    }
    body:not(.stage-window-mode) .main-content summary.faq-disclosure-summary {
      padding: 20px 24px;
      display: flex;
      align-items: center;
      gap: 10px;
      cursor: pointer;
      list-style: none;
    }
    body:not(.stage-window-mode) .main-content summary.faq-disclosure-summary:hover {
      background: transparent !important;
    }
    body:not(.stage-window-mode) .main-content summary.faq-disclosure-summary:hover .faq-q,
    body:not(.stage-window-mode) .main-content summary.faq-disclosure-summary:hover .collapsible-card-chevron {
      color: #174ea6;
    }
    body:not(.stage-window-mode) .main-content .faq-a {
      margin: 0 24px 20px 24px;
      padding: 14px 16px;
      background: #ffffff;
    }
    body:not(.stage-window-mode) .main-content .section-intro-split {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 220px;
      gap: 28px;
      align-items: start;
    }
    body:not(.stage-window-mode) .main-content .section-intro-split > :first-child > :first-child {
      margin-top: 0;
    }
    @media (max-width: 780px) {
      body:not(.stage-window-mode) .main-content .section-intro-split {
        grid-template-columns: 1fr;
      }
    }
    body:not(.stage-window-mode) .main-content .principle-item {
      background: #ffffff !important;
      border: 1px solid #dadce0 !important;
      cursor: default !important;
      transform: none !important;
      box-shadow: none !important;
    }
    body:not(.stage-window-mode) .main-content .principle-name {
      font-size: 16.5px !important;
    }
    body:not(.stage-window-mode) .main-content .code-references-under-block {
      margin-bottom: 24px !important;
    }
  </style>
"""


def _read_shell_assets() -> tuple[str, str]:
    css = config.SHELL_CSS_PATH.read_text(encoding="utf-8") if config.SHELL_CSS_PATH.is_file() else ""
    js = config.SHELL_JS_PATH.read_text(encoding="utf-8") if config.SHELL_JS_PATH.is_file() else ""
    return css, js


def _slugify(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")
    return s[:48] or "lesson"


def get_course_dir(desk_id: str, course_code: str, *, require_writable: bool = False) -> tuple[dict[str, Any], Path]:
    desk = git_desks.resolve_desk(desk_id, require_writable=require_writable)
    if not COURSE_CODE_RE.match(course_code):
        raise ValueError(f"Invalid course code: {course_code}")
    cdir = (Path(desk["path"]) / "course_content" / course_code).resolve()
    return desk, cdir


def _extract_html_title(path: Path) -> str:
    try:
        head = path.read_text(encoding="utf-8", errors="ignore")[:80_000]
        m = re.search(r"<h1\b[^>]*>(.*?)</h1>", head, re.S | re.I)
        if m:
            return re.sub(r"\s+", " ", html_lib.unescape(re.sub(r"<[^>]+>", "", m.group(1)))).strip()
        m2 = re.search(r"<title>(.*?)</title>", head, re.S | re.I)
        if m2:
            return html_lib.unescape(m2.group(1)).strip()
    except OSError:
        pass
    return path.stem


def _load_manifest(course_dir: Path) -> dict[str, Any]:
    mf = course_dir / "course_manifest.yaml"
    if not mf.is_file():
        return {}
    try:
        data = yaml.safe_load(mf.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _classify_page(filename: str) -> tuple[str, int]:
    low = filename.lower()
    if "course_introduction" in low or "intro" in low:
        return "introduction", 10
    m = re.search(r"_(\d+)_", low)
    if m:
        return "lesson", 100 + int(m.group(1))
    if "course_summary" in low or "summary" in low:
        return "summary", 500
    if "knowledge_check" in low:
        return "knowledge_check", 600
    if "discovery_questions" in low:
        return "discovery_questions", 700
    if "index" in low:
        return "index", 5
    return "page", 800


def list_courses(desk_id: str | None = None) -> dict[str, Any]:
    desk = git_desks.resolve_desk(desk_id)
    course_root = Path(desk["path"]) / "course_content"
    courses: list[dict[str, Any]] = []
    dirty_paths = {f["path"] for f in desk.get("dirty", {}).get("files", [])}

    if course_root.is_dir():
        for child in sorted(course_root.iterdir(), key=lambda p: p.name):
            if not child.is_dir() or child.name.startswith(".") or child.name in {"paths", "for_upload_to_storage", "docs"}:
                continue
            html_files = sorted(
                p for p in child.glob("*.html")
                if not p.name.endswith(("_cls_draft.html", "_id_diff.html"))
            )
            manifest = _load_manifest(child)
            if not html_files and not manifest:
                continue
            cinfo = manifest.get("course", {}) if isinstance(manifest.get("course"), dict) else {}
            title = cinfo.get("title") or child.name
            if title == child.name and html_files:
                title = _extract_html_title(html_files[0])
            md_files = sorted(child.glob("*.md"))
            has_bundle = (child / "for_upload_to_storage" / child.name).is_dir()
            prefix = f"course_content/{child.name}/"
            changed_count = sum(1 for p in dirty_paths if p.startswith(prefix))
            courses.append(
                {
                    "course_code": child.name,
                    "title": title,
                    "level": cinfo.get("level", ""),
                    "duration_minutes": cinfo.get("estimated_duration_minutes", 0),
                    "scenario_company": cinfo.get("scenario_company", ""),
                    "has_manifest": bool(manifest),
                    "html_count": len(html_files),
                    "notes_count": len(md_files),
                    "has_bundle": has_bundle,
                    "changed_files_count": changed_count,
                    "desk_id": desk["id"],
                    "branch": desk["branch"],
                    "writable": desk["writable"],
                }
            )
    # Sort recently modified / active courses first
    courses.sort(key=lambda c: (-c["changed_files_count"], c["course_code"]))
    return {"desk": desk, "courses": courses}


def get_course_detail(desk_id: str, course_code: str) -> dict[str, Any]:
    desk, cdir = get_course_dir(desk_id, course_code)
    if not cdir.is_dir():
        raise FileNotFoundError(f"Course folder not found: {cdir}")

    manifest = _load_manifest(cdir)
    pages: list[dict[str, Any]] = []
    for p in cdir.glob("*.html"):
        if p.name.endswith(("_cls_draft.html", "_id_diff.html")):
            continue
        kind, order = _classify_page(p.name)
        pages.append(
            {
                "filename": p.name,
                "title": _extract_html_title(p),
                "kind": kind,
                "order": order,
                "size_kb": round(p.stat().st_size / 1024, 1),
            }
        )
    pages.sort(key=lambda x: (x["order"], x["filename"]))

    notes: list[dict[str, Any]] = []
    for p in sorted(cdir.glob("*.md")):
        notes.append(
            {
                "filename": p.name,
                "size_kb": round(p.stat().st_size / 1024, 1),
            }
        )

    assets: list[dict[str, Any]] = []
    assets_dir = cdir / "reference-assets"
    if assets_dir.is_dir():
        for ext in ("*.webp", "*.png", "*.svg", "*.jpg", "*.jpeg"):
            for img in sorted(assets_dir.rglob(ext)):
                rel = img.relative_to(cdir).as_posix()
                assets.append(
                    {
                        "rel_path": rel,
                        "name": img.name,
                        "size_kb": round(img.stat().st_size / 1024, 1),
                    }
                )

    bundle_dir = cdir / "for_upload_to_storage" / course_code
    bundled_files = sorted(p.name for p in bundle_dir.glob("*.html")) if bundle_dir.is_dir() else []

    return {
        "desk": desk,
        "course_code": course_code,
        "course_dir": str(cdir),
        "manifest": manifest,
        "manifest_raw": (cdir / "course_manifest.yaml").read_text(encoding="utf-8")
        if (cdir / "course_manifest.yaml").is_file()
        else "",
        "pages": pages,
        "notes": notes,
        "assets": assets,
        "bundled_files": bundled_files,
        "activity": db.list_activity(limit=15, course_code=course_code),
    }


def save_manifest(desk_id: str, course_code: str, manifest_data: dict[str, Any] | None = None, raw_yaml: str = "") -> dict[str, Any]:
    desk, cdir = get_course_dir(desk_id, course_code, require_writable=True)
    mf_path = config.assert_writable_path(cdir / "course_manifest.yaml")
    if mf_path.is_file():
        db.save_undo_snapshot(
            desk_id=desk["id"],
            course_code=course_code,
            filename="course_manifest.yaml",
            file_path=mf_path,
            content=mf_path.read_text(encoding="utf-8"),
            summary="Snapshot before updating course_manifest.yaml",
        )
    if raw_yaml.strip():
        parsed = yaml.safe_load(raw_yaml)
        if not isinstance(parsed, dict):
            raise ValueError("Manifest YAML must parse to a mapping.")
        mf_path.write_text(raw_yaml, encoding="utf-8")
    elif manifest_data is not None:
        mf_path.write_text(yaml.safe_dump(manifest_data, sort_keys=False, allow_unicode=True), encoding="utf-8")
    else:
        raise ValueError("Provide manifest_data or raw_yaml.")
    db.log_activity("manifest_saved", "Updated course_manifest.yaml", course_code=course_code)
    return {"saved": True, "manifest": _load_manifest(cdir)}


def read_markdown_note(desk_id: str, course_code: str, filename: str) -> dict[str, Any]:
    desk, cdir = get_course_dir(desk_id, course_code)
    if "/" in filename or "\\" in filename or not filename.endswith(".md"):
        raise ValueError("Invalid Markdown filename.")
    path = (cdir / filename).resolve()
    if not path.is_file():
        raise FileNotFoundError(f"Markdown file not found: {filename}")
    return {"filename": filename, "content": path.read_text(encoding="utf-8")}


def save_markdown_note(desk_id: str, course_code: str, filename: str, content: str) -> dict[str, Any]:
    desk, cdir = get_course_dir(desk_id, course_code, require_writable=True)
    if "/" in filename or "\\" in filename or not filename.endswith(".md"):
        raise ValueError("Invalid Markdown filename.")
    path = config.assert_writable_path(cdir / filename)
    if path.is_file():
        db.save_undo_snapshot(
            desk_id=desk["id"],
            course_code=course_code,
            filename=filename,
            file_path=path,
            content=path.read_text(encoding="utf-8"),
            summary=f"Snapshot before updating {filename}",
        )
    path.write_text(content, encoding="utf-8")
    db.log_activity("note_saved", f"Saved research notes: {filename}", course_code=course_code)
    return {"saved": True, "filename": filename}


def build_canonical_lesson_html(
    *,
    course_code: str,
    course_title: str,
    page_title: str,
    overview: str,
    objectives: list[str],
    prerequisites: list[dict[str, str]],
    sections_spec: list[dict[str, Any]],
    intro_filename: str = "",
    include_scenario: bool = True,
    grounding_title: str = "Brittle Prompt to Engineered Agent",
    scenario_company: str = "Cymbal Direct",
) -> str:
    """Build a complete, canonical Partner Enablement HTML5 lesson with official shell CSS/JS inlined."""
    esc = html_lib.escape
    shell_css, shell_js = _read_shell_assets()

    sections_html: list[str] = []
    toc_entries: list[tuple[str, str]] = [("overview", "Overview")]

    # Hero
    sections_html.append(
        f'    <section class="lesson-hero" id="overview">\n'
        f'      <div class="lesson-hero-title-block">\n'
        f'        <h1 class="lesson-title">{esc(page_title)}</h1>\n'
        f'        <div class="lesson-overview-narrative">\n'
        f'          <p>{esc(overview)}</p>\n'
        f'        </div>\n'
        f'      </div>\n'
        f'    </section>'
    )

    # Learning Objectives
    if objectives:
        toc_entries.append(("learning-objectives", "Learning objectives"))
        sections_html.append(
            "    "
            + rise_html_engine.render_block_html(
                "learning_objectives",
                {"title": "Learning objectives", "items": objectives},
            ).replace("\n", "\n    ")
        )

    # Before you begin
    if prerequisites:
        toc_entries.append(("to-know-before-you-begin", "Before you begin"))
        sections_html.append(
            "    "
            + rise_html_engine.render_block_html(
                "before_you_begin",
                {"title": "Before you begin", "items": prerequisites},
            ).replace("\n", "\n    ")
        )

    # Teaching sections
    for idx, sec in enumerate(sections_spec, 1):
        stitle = str(sec.get("title") or f"Section {idx}").strip()
        sid = re.sub(r"[^a-z0-9]+", "-", stitle.lower()).strip("-")[:48] or f"section-{idx}"
        toc_entries.append((sid, stitle))
        if idx > 1:
            sections_html.append('    <hr class="ln-hr" />')
        body = str(sec.get("body") or f"Explain {stitle.lower()} using the {scenario_company} architecture.").strip()
        header_block = rise_html_engine.render_block_html("section_header", {"heading": stitle})
        prose_block = rise_html_engine.render_block_html(
            "prose_slide_group",
            {
                "reader_text": body,
                "stage_title": stitle,
                "stage_bullets": [f"Apply {stitle.lower()} to {scenario_company}."],
            },
        )
        sections_html.append(
            f'    <section class="lesson-section" id="{sid}">\n'
            f'      {header_block.replace(chr(10), chr(10) + "      ")}\n\n'
            f'      {prose_block.replace(chr(10), chr(10) + "      ")}\n'
            f'    </section>'
        )

    # Optional Without vs. With grounding module
    if include_scenario:
        toc_entries.append(("scenario-with-without", grounding_title))
        sections_html.append('    <hr class="ln-hr" />')
        scen_block = rise_html_engine.render_block_html(
            "training_scenario",
            {
                "title": grounding_title,
                "lead": f"Compare how {scenario_company} behaves without this lesson's pattern versus with it enabled.",
                "off_summary": f"Without this pattern, {scenario_company} hits avoidable failures in production.",
                "on_summary": f"With this pattern enabled, {scenario_company} handles requests deterministically.",
            },
        )
        sections_html.append(
            f'    <section class="lesson-section training-scenario-section" id="scenario-section">\n'
            f'      {scen_block.replace(chr(10), chr(10) + "      ")}\n'
            f'    </section>'
        )

    # Summary
    toc_entries.append(("summary-takeaways", "Summary"))
    sum_lis = "\n".join(
        f'          <li class="summary-pill-item"><strong>Takeaway {i}:</strong> {esc(obj)}</li>'
        for i, obj in enumerate(objectives or [f"Apply {page_title.lower()} reliably in production."], 1)
    )
    sections_html.append(
        '    <section class="lesson-section" id="summary-takeaways">\n'
        '      <div class="stage-section-header"><h2 class="section-title">Summary</h2></div>\n'
        '      <ul class="summary-pills-list">\n'
        f'{sum_lis}\n'
        '      </ul>\n'
        '    </section>'
    )

    toc_html = "\n".join(
        f'          <li><a href="#{esc(sid)}" class="toc-link">{esc(lbl)}</a></li>'
        for sid, lbl in toc_entries
    )
    badge_html = (
        f'<a class="lesson-meta-badge" href="{esc(intro_filename)}">{esc(course_title)}</a>'
        if intro_filename
        else f'<span class="lesson-meta-badge">{esc(course_title)}</span>'
    )

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{esc(page_title)} | {esc(course_title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Google+Sans+Flex:wght@400..700&family=Google+Sans+Text:ital,wght@0,400;0,500;0,700;1,400&family=Google+Sans+Code:ital,wght@0,400..700;1,400..700&display=swap" />
  <!-- ==================== LESSON SHELL CSS START ==================== -->
  <style>
{shell_css}
  </style>
  <!-- ==================== LESSON SHELL CSS END ==================== -->
{COURSE_COMPONENT_STANDARDS_CSS}
</head>
<body>
  <!-- ==================== LESSON CONTENT START ==================== -->
  <div class="google-color-bar" aria-hidden="true">
    <div class="bar-blue"></div>
    <div class="bar-red"></div>
    <div class="bar-yellow"></div>
    <div class="bar-green"></div>
  </div>
  <div class="reading-progress-track" aria-hidden="true">
    <div class="reading-progress-fill" id="readingProgress"></div>
  </div>
  <a href="#main-lesson-content" class="skip-to-lesson-btn">Skip to lesson content</a>

  <header class="site-header">
    <div class="header-inner">
      <div class="brand-group">
        <div class="google-cloud-badge">
          <svg viewBox="0 0 128 128" width="28" height="28" xmlns="http://www.w3.org/2000/svg" aria-label="Google Cloud">
            <path fill="#EA4335" d="M80.6 40.3h.4l-.2-.2 14-14v-.3c-11.8-10.4-28.1-14-43.2-9.5C36.5 20.8 24.9 32.8 20.7 48c.2-.1.5-.2.8-.2 5.2-3.4 11.4-5.4 17.9-5.4 2.2 0 4.3.2 6.4.6.1-.1.2-.1.3-.1 9-9.9 24.2-11.1 34.6-2.6h-.1z"/>
            <path fill="#4285F4" d="M108.1 47.8c-2.3-8.5-7.1-16.2-13.8-22.1L80 39.9c6 4.9 9.5 12.3 9.3 20v2.5c16.9 0 16.9 25.2 0 25.2H63.9v20h-.1l.1.2h25.4c14.6.1 27.5-9.3 31.8-23.1 4.4-13.8-.9-28.8-13-36.9z"/>
            <path fill="#34A853" d="M38.7 107.6h25.3v-20H38.7c-1.8 0-3.6-.4-5.2-1.1l-14.2 14.2c5.5 4.4 12.3 6.9 19.4 6.9z"/>
            <path fill="#FBBC05" d="M38.7 42.3c-18.3.1-33 15-32.9 33.3.1 10.1 4.7 19.6 12.6 25.8l14.5-14.5c-6.3-2.9-9.1-10.3-6.2-16.6s10.3-9.1 16.6-6.2c2.7 1.2 4.9 3.4 6.2 6.2l14.5-14.5c-6.2-8.5-15.8-13.5-25.3-13.5z"/>
          </svg>
          <span>Google Cloud</span>
        </div>
        {badge_html}
      </div>
      <div class="header-controls">
        <button id="btnSidebarToggle" class="header-icon-btn" type="button" aria-label="Toggle table of contents">Contents</button>
        <button id="reviewModeBtn" class="header-icon-btn" type="button" aria-label="Toggle review mode">Review</button>
        <button id="themeToggle" class="header-icon-btn" type="button" aria-label="Toggle color theme">Theme</button>
      </div>
    </div>
  </header>

  <div class="page-layout">
    <aside class="left-sidebar" aria-label="Lesson table of contents">
      <nav class="toc-nav">
        <h2 class="toc-title">On this page</h2>
        <ul class="toc-list">
{toc_html}
        </ul>
      </nav>
    </aside>

    <main class="main-content" id="main-lesson-content">

{chr(10).join(sections_html)}

    </main>
  </div>
  <!-- ==================== LESSON CONTENT END ==================== -->
  <!-- ==================== LESSON SHELL JS START ==================== -->
  <script>
{shell_js}
  </script>
  <!-- ==================== LESSON SHELL JS END ==================== -->
</body>
</html>
"""


def create_new_course(desk_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Create a complete new Partner Enablement course (Stage 0 -> Stage 2) in a writable Desk."""
    desk = git_desks.resolve_desk(desk_id, require_writable=True)
    course_code = str(payload.get("course_code") or "").strip().upper()
    if not COURSE_CODE_RE.match(course_code):
        raise ValueError("Course code must use uppercase letters, digits, and hyphens (for example, P-DEMO-A).")

    title = str(payload.get("title") or "").strip()
    if not title:
        raise ValueError("Course title is required.")

    cdir = config.assert_writable_path(Path(desk["path"]) / "course_content" / course_code)
    if cdir.exists():
        raise FileExistsError(f"Course folder already exists: {course_code}")

    level = str(payload.get("level") or "Intermediate").strip()
    audience = str(payload.get("audience") or "Partner Architects, Cloud Engineers, and Developers").strip()
    prerequisites = str(payload.get("prerequisites") or "Baseline familiarity with Google Cloud fundamentals.").strip()
    duration_minutes = int(payload.get("duration_minutes") or 60)
    scenario_company = str(payload.get("scenario_company") or "Cymbal Direct").strip()
    grounding_enabled = bool(payload.get("grounding_enabled", True))
    grounding_title = str(payload.get("grounding_title") or "Brittle Prompt to Engineered Agent").strip()
    course_objectives = [str(o).strip() for o in (payload.get("objectives") or []) if str(o).strip()]
    if not course_objectives:
        course_objectives = [
            f"Design a production-ready architecture for {title}.",
            f"Apply Google Cloud security and reliability practices to {scenario_company}.",
        ]

    lessons_input = payload.get("lessons") or [
        {"title": f"Explore the {scenario_company} architecture", "overview": f"Examine how {scenario_company} operates in production."},
        {"title": "Implement core production patterns", "overview": "Apply deterministic controls, typed schemas, and verification tests."},
    ]

    cdir.mkdir(parents=True, exist_ok=False)
    (cdir / "reference-assets" / "illustrations").mkdir(parents=True, exist_ok=True)

    intro_file = f"{course_code}_course_introduction.html"
    summary_file = f"{course_code}_course_summary.html"
    lesson_manifest_entries = []
    created_files: list[str] = []

    # 1. Course Introduction
    intro_html = build_canonical_lesson_html(
        course_code=course_code,
        course_title=title,
        page_title=title,
        overview=f"Learn how to build and operate {title} through the {scenario_company} production scenario.",
        objectives=course_objectives,
        prerequisites=[{"title": "Prerequisites", "detail": prerequisites}],
        sections_spec=[
            {"title": "Who this course is for", "body": f"This course is designed for {audience}."},
            {"title": f"Scenario: {scenario_company}", "body": f"Throughout this course, you work on {scenario_company} to move from a fragile prototype to a production-ready deployment."},
        ],
        intro_filename="",
        include_scenario=False,
        scenario_company=scenario_company,
    )
    (cdir / intro_file).write_text(intro_html, encoding="utf-8")
    created_files.append(intro_file)

    # 2. Numbered Lessons + Research Notes
    for idx, les in enumerate(lessons_input, 1):
        ltitle = str(les.get("title") or f"Lesson {idx}").strip()
        loverview = str(les.get("overview") or f"Build and verify {ltitle.lower()} for {scenario_company}.").strip()
        lobjs = [str(o).strip() for o in (les.get("objectives") or []) if str(o).strip()] or [
            f"Apply {ltitle.lower()} to a real Google Cloud workload."
        ]
        fname = f"{course_code}_{idx}_{_slugify(ltitle)}.html"
        notes_fname = f"lesson_{idx}_research_notes.md"

        html_out = build_canonical_lesson_html(
            course_code=course_code,
            course_title=title,
            page_title=ltitle,
            overview=loverview,
            objectives=lobjs,
            prerequisites=[{"title": "Baseline concept", "detail": prerequisites}],
            sections_spec=[
                {"title": f"Core concepts for {ltitle.lower()}", "body": loverview},
                {"title": "Implementation patterns", "body": f"Use structured controls and least-privilege IAM when implementing {ltitle.lower()}."},
            ],
            intro_filename=intro_file,
            include_scenario=grounding_enabled,
            grounding_title=grounding_title,
            scenario_company=scenario_company,
        )
        (cdir / fname).write_text(html_out, encoding="utf-8")
        created_files.append(fname)

        notes_md = (
            f"# Lesson {idx} Research Notes: {ltitle}\n\n"
            f"- **Course:** {title} (`{course_code}`)\n"
            f"- **Scenario company:** {scenario_company}\n\n"
            f"## Learning objectives\n"
            + "\n".join(f"- {o}" for o in lobjs)
            + "\n\n## Verified technical notes\n\nAdd primary Google Cloud documentation quotes and code examples here.\n\n"
            "## Further References Request\n\n- List any SME questions or unverified details before moving to Stage 2.\n"
        )
        (cdir / notes_fname).write_text(notes_md, encoding="utf-8")
        created_files.append(notes_fname)

        lesson_manifest_entries.append(
            {
                "number": idx,
                "title": ltitle,
                "file": fname,
                "research_notes": notes_fname,
                "objectives": lobjs,
                "introduced_topics": [],
                "diagram_strategy": str(les.get("diagram_strategy") or "topology"),
            }
        )

    # 3. Course Summary
    summary_html = build_canonical_lesson_html(
        course_code=course_code,
        course_title=title,
        page_title="Course summary",
        overview=f"Review the production patterns you applied across {scenario_company} and plan your next implementation steps.",
        objectives=course_objectives,
        prerequisites=[],
        sections_spec=[
            {"title": "Recap of what you explored", "body": f"Across {len(lesson_manifest_entries)} lessons, you upgraded {scenario_company} with resilient architecture patterns."},
            {"title": "Apply what you learned", "body": "Adapt the code templates and checklist patterns from this course to your own Google Cloud workloads."},
        ],
        intro_filename=intro_file,
        include_scenario=False,
        scenario_company=scenario_company,
    )
    (cdir / summary_file).write_text(summary_html, encoding="utf-8")
    created_files.append(summary_file)

    # 4. course_manifest.yaml + course_outline.md
    manifest_obj = {
        "course": {
            "course_code": course_code,
            "title": title,
            "level": level,
            "audience": audience,
            "prerequisites": prerequisites,
            "estimated_duration_minutes": duration_minutes,
            "intro_file": intro_file,
            "summary_file": summary_file,
            "scenario_company": scenario_company,
            "grounding_module": {
                "enabled": grounding_enabled,
                "title": grounding_title,
            },
            "learning_objectives": course_objectives,
        },
        "lessons": lesson_manifest_entries,
    }
    (cdir / "course_manifest.yaml").write_text(
        yaml.safe_dump(manifest_obj, sort_keys=False, allow_unicode=True),
        encoding="utf-8",
    )
    created_files.append("course_manifest.yaml")

    outline_md = (
        f"# Course Outline: {title} ({course_code})\n\n"
        f"- **Level:** {level}\n"
        f"- **Duration:** {duration_minutes} minutes\n"
        f"- **Audience:** {audience}\n"
        f"- **Scenario company:** {scenario_company}\n"
        f"- **Grounding module:** {grounding_title if grounding_enabled else 'Disabled'}\n\n"
        f"## Course objectives\n"
        + "\n".join(f"{i}. {o}" for i, o in enumerate(course_objectives, 1))
        + "\n\n## Lessons\n"
        + "\n".join(f"{l['number']}. **{l['title']}** (`{l['file']}`)" for l in lesson_manifest_entries)
        + "\n"
    )
    (cdir / "course_outline.md").write_text(outline_md, encoding="utf-8")
    created_files.append("course_outline.md")

    # 5. Register assignment automatically in SQLite
    assignment = db.upsert_assignment(
        {
            "workflow_id": "partner_enablement",
            "course_code": course_code,
            "course_title": title,
            "desk_id": desk["id"],
            "branch_name": desk["branch"],
            "assignee_id": str(payload.get("assignee_id") or "tm-jafitzgerald"),
            "stage": "authoring",
            "status": "in_progress",
            "priority": str(payload.get("priority") or "P1"),
            "notes": f"Created in CLS Studio ({len(lesson_manifest_entries)} lessons).",
        }
    )
    db.log_activity(
        "course_created",
        f"Created course {course_code} ({title}) with {len(lesson_manifest_entries)} lessons on {desk['branch']}.",
        course_code=course_code,
    )
    return {
        "created": True,
        "course_code": course_code,
        "desk_id": desk["id"],
        "files": created_files,
        "assignment": assignment,
        "detail": get_course_detail(desk["id"], course_code),
    }


def add_lesson_to_course(desk_id: str, course_code: str, title: str, overview: str = "") -> dict[str, Any]:
    desk, cdir = get_course_dir(desk_id, course_code, require_writable=True)
    if not title.strip():
        raise ValueError("Lesson title is required.")
    manifest = _load_manifest(cdir)
    cinfo = manifest.get("course", {}) if isinstance(manifest.get("course"), dict) else {}
    existing_nums = [
        int(m.group(1))
        for p in cdir.glob("*.html")
        for m in [re.search(r"_(\d+)_", p.name)]
        if m
    ]
    next_num = (max(existing_nums) + 1) if existing_nums else 1
    fname = f"{course_code}_{next_num}_{_slugify(title)}.html"
    target = config.assert_writable_path(cdir / fname)
    html_out = build_canonical_lesson_html(
        course_code=course_code,
        course_title=cinfo.get("title") or course_code,
        page_title=title.strip(),
        overview=overview.strip() or f"Explore and apply {title.strip().lower()} in production.",
        objectives=[f"Apply {title.strip().lower()} to a real Google Cloud scenario."],
        prerequisites=[{"title": "Prerequisites", "detail": cinfo.get("prerequisites") or "Familiarity with Google Cloud."}],
        sections_spec=[
            {"title": "Core architecture", "body": overview.strip() or f"Examine the key design choices behind {title.strip().lower()}."}
        ],
        intro_filename=cinfo.get("intro_file") or f"{course_code}_course_introduction.html",
        include_scenario=True,
        scenario_company=cinfo.get("scenario_company") or "Cymbal Direct",
    )
    target.write_text(html_out, encoding="utf-8")

    # Append to manifest lessons if manifest exists
    if manifest:
        lessons = manifest.get("lessons")
        if not isinstance(lessons, list):
            lessons = []
        lessons.append(
            {
                "number": next_num,
                "title": title.strip(),
                "file": fname,
                "objectives": [f"Apply {title.strip().lower()} to a real Google Cloud scenario."],
            }
        )
        manifest["lessons"] = lessons
        save_manifest(desk["id"], course_code, manifest_data=manifest)

    db.log_activity("lesson_added", f"Added lesson {next_num}: {title.strip()} ({fname})", course_code=course_code)
    return {"created": True, "filename": fname, "detail": get_course_detail(desk["id"], course_code)}
