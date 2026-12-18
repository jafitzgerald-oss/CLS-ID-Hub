"""Isolated local-only Sandbox Desk for safe experimentation in CLS Studio.

Creates ~/cls-studio/sandbox/ as a standalone local Git repository with NO remote
URL, seeded with:
  1. P-SANDBOX-A: Full throwaway copy of P-ECXAT-A (all pages and illustrations,
     safely renamed so it is visually unmistakable from live courses).
  2. P-DEMO-A: Lightweight fresh sample course built from canonical templates.

Supports 1-click full reset at any time without touching Desk 1 or Desk 2.
"""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path
from typing import Any

from core import config, db

SANDBOX_DESK_ID = "desk-sandbox"
SANDBOX_BRANCH = "sandbox/playground"

DEFAULT_SEED_SOURCE = Path(
    "/usr/local/google/home/jafitzgerald/worktrees/tools-course-id/course_content/P-ECXAT-A"
)


def _run_git(args: list[str], cwd: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", "-C", str(cwd), *args],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )


def _copy_and_rename_course(src_dir: Path, dst_dir: Path, old_code: str, new_code: str) -> int:
    """Copy a course folder read-only into sandbox, renaming course code prefixes cleanly."""
    dst_dir.mkdir(parents=True, exist_ok=True)
    copied = 0
    for item in src_dir.iterdir():
        if item.name == "for_upload_to_storage" or item.name.startswith("."):
            continue
        if item.is_dir():
            shutil.copytree(item, dst_dir / item.name, dirs_exist_ok=True)
            continue
        new_name = item.name.replace(old_code, new_code)
        dest_file = dst_dir / new_name
        if item.suffix.lower() in {".html", ".yaml", ".yml", ".md"}:
            text = item.read_text(encoding="utf-8", errors="ignore")
            # Rewrite course code filenames & metadata cleanly (keep shell untouched)
            text = text.replace(f"{old_code}_", f"{new_code}_")
            text = text.replace(f'course_code: "{old_code}"', f'course_code: "{new_code}"')
            text = text.replace(f"course_code: {old_code}", f"course_code: {new_code}")
            text = text.replace(f"course_content/{old_code}", f"course_content/{new_code}")
            if item.name == "course_manifest.yaml":
                text = text.replace(
                    'title: "Extend CX Agents with Tools, Agents, and MCPs"',
                    'title: "Sandbox Copy: Extend CX Agents with Tools, Agents, and MCPs"',
                )
            dest_file.write_text(text, encoding="utf-8")
        else:
            shutil.copy2(item, dest_file)
        copied += 1
    return copied


def reset_sandbox(
    *,
    sandbox_dir: Path | None = None,
    seed_source: Path | None = None,
    activate: bool = True,
) -> dict[str, Any]:
    """Wipe and recreate the local-only Sandbox Desk with P-SANDBOX-A and P-DEMO-A."""
    from core import course_manager

    target = config.assert_writable_path(sandbox_dir or config.SANDBOX_DIR)
    if target.exists():
        shutil.rmtree(target)
    (target / "course_content").mkdir(parents=True, exist_ok=True)
    (target / ".gitignore").write_text(
        "# Local CLS Studio Sandbox Desk (no GitHub remote)\n**/for_upload_to_storage/\nfor_upload_to_storage/\n",
        encoding="utf-8",
    )

    # 1. Seed P-SANDBOX-A from Desk 2 P-ECXAT-A (read-only copy)
    src = seed_source or DEFAULT_SEED_SOURCE
    sandbox_files = 0
    if src.is_dir():
        sandbox_files = _copy_and_rename_course(
            src,
            target / "course_content" / "P-SANDBOX-A",
            "P-ECXAT-A",
            "P-SANDBOX-A",
        )

    # 2. Initialize standalone local-only Git repo (explicitly ZERO remote URLs!)
    _run_git(["init", "-b", SANDBOX_BRANCH], target)
    _run_git(["config", "user.name", "CLS Studio Sandbox"], target)
    _run_git(["config", "user.email", "sandbox@local.invalid"], target)

    # 3. Seed lightweight P-DEMO-A using canonical lesson-shell template
    demo_dir = target / "course_content" / "P-DEMO-A"
    demo_dir.mkdir(parents=True, exist_ok=True)
    (demo_dir / "reference-assets" / "illustrations").mkdir(parents=True, exist_ok=True)

    # Temporarily generate P-DEMO-A directly inside sandbox via build_canonical_lesson_html
    demo_intro = course_manager.build_canonical_lesson_html(
        course_code="P-DEMO-A",
        course_title="Sandbox Demo: Build Resilient Cloud Agents",
        page_title="Sandbox Demo: Build Resilient Cloud Agents",
        overview="Use this lightweight sandbox course to test WYSIWYG inline text editing, adding blocks, swapping components, and Stage 4 bundling without touching any live course.",
        objectives=[
            "Test direct inline WYSIWYG editing inside the live HTML5 preview.",
            "Insert, reorder, and swap canonical CLS components in the Rise Block Canvas.",
            "Run CLS 3-lens audits and Stage 4 GCS bundling safely.",
        ],
        prerequisites=[{"title": "Safe playground", "detail": "All changes stay inside ~/cls-studio/sandbox/ with no GitHub remote."}],
        sections_spec=[
            {"title": "Try editing this heading and paragraph", "body": "Click directly on this paragraph in the live preview to type, format bold or inline code, or open the Block Inspector to swap this block into another CLS component."},
        ],
        intro_filename="",
        include_scenario=False,
        scenario_company="Cymbal Bank",
    )
    (demo_dir / "P-DEMO-A_course_introduction.html").write_text(demo_intro, encoding="utf-8")

    demo_lesson1 = course_manager.build_canonical_lesson_html(
        course_code="P-DEMO-A",
        course_title="Sandbox Demo: Build Resilient Cloud Agents",
        page_title="Design typed tool contracts",
        overview="Practice editing text, adding FAQs or comparison boards, and previewing 16:9 Stage Mode in this sandbox lesson.",
        objectives=[
            "Apply typed parameter validation to every external tool call.",
            "Distinguish deterministic Python validation from prompt-only instructions.",
        ],
        prerequisites=[{"title": "Baseline concept", "detail": "Familiarity with Python type hints and Google Cloud IAM."}],
        sections_spec=[
            {
                "title": "Why typed schemas prevent tool failures",
                "body": "Typed schemas enforce strict input validation before any backend call runs. Click here to edit this text directly or add a new CLS block below.",
            },
            {
                "title": "Enforce least-privilege IAM roles",
                "body": "Assign each backend service only the specific IAM permissions its workflow needs.",
            },
        ],
        intro_filename="P-DEMO-A_course_introduction.html",
        include_scenario=True,
        grounding_title="Hallucinated to Grounded",
        scenario_company="Cymbal Bank",
    )
    (demo_dir / "P-DEMO-A_1_design_typed_tool_contracts.html").write_text(demo_lesson1, encoding="utf-8")

    demo_summary = course_manager.build_canonical_lesson_html(
        course_code="P-DEMO-A",
        course_title="Sandbox Demo: Build Resilient Cloud Agents",
        page_title="Course summary",
        overview="Review your sandbox edits, check the Readiness Gate, and click Reset Sandbox whenever you want a clean slate.",
        objectives=["Apply typed schemas and least-privilege IAM across production agents."],
        prerequisites=[],
        sections_spec=[
            {"title": "Recap of what you explored", "body": "You practiced editing real Partner Enablement HTML5 lessons safely inside the local Sandbox Desk."},
        ],
        intro_filename="P-DEMO-A_course_introduction.html",
        include_scenario=False,
        scenario_company="Cymbal Bank",
    )
    (demo_dir / "P-DEMO-A_course_summary.html").write_text(demo_summary, encoding="utf-8")

    (demo_dir / "course_manifest.yaml").write_text(
        """course:
  course_code: "P-DEMO-A"
  title: "Sandbox Demo: Build Resilient Cloud Agents"
  level: "Intermediate"
  audience: "Instructional Designers testing CLS Studio"
  prerequisites: "None"
  estimated_duration_minutes: 30
  intro_file: "P-DEMO-A_course_introduction.html"
  summary_file: "P-DEMO-A_course_summary.html"
  scenario_company: "Cymbal Bank"
  grounding_module:
    enabled: true
    title: "Hallucinated to Grounded"
  learning_objectives:
    - "Apply typed parameter validation to every external tool call."
    - "Distinguish deterministic Python validation from prompt-only instructions."
lessons:
  - number: 1
    title: "Design typed tool contracts"
    file: "P-DEMO-A_1_design_typed_tool_contracts.html"
""",
        encoding="utf-8",
    )
    (demo_dir / "lesson_1_research_notes.md").write_text(
        "# Lesson 1 Research Notes: Design typed tool contracts\n\nSafe sandbox notes for testing the Markdown editor.\n",
        encoding="utf-8",
    )

    # 4. Initial baseline commit so Git diff & commit work cleanly inside Sandbox
    _run_git(["add", "."], target)
    _run_git(["commit", "-m", "Initial CLS Studio sandbox baseline"], target)

    if activate:
        db.set_setting("active_desk_id", SANDBOX_DESK_ID)

    # Ensure sandbox assignment exists for quick dashboard launch
    existing_asgns = db.list_assignments("partner_enablement")
    if not any(a["course_code"] == "P-SANDBOX-A" for a in existing_asgns):
        db.upsert_assignment(
            {
                "workflow_id": "partner_enablement",
                "course_code": "P-SANDBOX-A",
                "course_title": "Sandbox Copy: Extend CX Agents with Tools, Agents, and MCPs",
                "desk_id": SANDBOX_DESK_ID,
                "branch_name": SANDBOX_BRANCH,
                "assignee_id": "tm-jafitzgerald",
                "stage": "authoring",
                "status": "in_progress",
                "priority": "P2",
                "notes": "Throwaway sandbox copy for safe testing. Reset anytime with 1 click.",
            }
        )

    db.log_activity(
        "sandbox_reset",
        f"Initialized local-only Sandbox Desk at {target} with P-SANDBOX-A ({sandbox_files} files) and P-DEMO-A.",
        course_code="P-SANDBOX-A",
    )
    return {
        "reset": True,
        "desk_id": SANDBOX_DESK_ID,
        "path": str(target),
        "branch": SANDBOX_BRANCH,
        "courses": ["P-SANDBOX-A", "P-DEMO-A"] if sandbox_files else ["P-DEMO-A"],
    }


def ensure_sandbox_exists() -> Path:
    if not (config.SANDBOX_DIR / ".git").exists():
        reset_sandbox(activate=False)
    return config.SANDBOX_DIR
