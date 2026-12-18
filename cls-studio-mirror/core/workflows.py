"""Top-level workflow registry for CLS Studio.

Partner Enablement (HTML5) is the active end-to-end authoring and review workflow.
Google Skills Studio (GSS) and General ID Work are registered as modular workflow
slots so they can be implemented independently later without restructuring the app.
"""

from __future__ import annotations

from typing import Any

WORKFLOWS: list[dict[str, Any]] = [
    {
        "id": "partner_enablement",
        "name": "Partner Enablement",
        "short_name": "Partner Enablement",
        "subtitle": "HTML5 courses on GitHub",
        "status": "active",
        "default_view": "dashboard",
        "nav_items": [
            {"id": "dashboard", "label": "Assignments & courses", "icon": "grid"},
            {"id": "branches", "label": "Branches & desks", "icon": "branch"},
            {"id": "new_course", "label": "Create course", "icon": "plus_square"},
            {"id": "course_outline", "label": "Course builder", "icon": "layers"},
            {"id": "peer_review", "label": "Peer review studio", "icon": "check_circle"},
            {"id": "publish", "label": "Bundle & publish", "icon": "upload"},
        ],
    },
    {
        "id": "gss",
        "name": "Google Skills Studio",
        "short_name": "GSS",
        "subtitle": "Skills Studio authoring workflow",
        "status": "planned",
        "default_view": "overview",
        "nav_items": [
            {"id": "overview", "label": "Workflow overview", "icon": "layers"},
        ],
        "planned_modules": [
            {
                "title": "GSS course assignments & Drive link tracker",
                "detail": "Track Course Design Documents, lesson design scripts, and Compose modules status in one queue.",
            },
            {
                "title": "Block drafting & CLS style gate",
                "detail": "Draft Google Skills Studio text, hotspot, accordion, and quiz blocks with automated CLS style checks.",
            },
            {
                "title": "GSS Helper extension bridge",
                "detail": "Connect directly to the Course Editor Tools browser extension for Step 3 Compose modules.",
            },
        ],
    },
    {
        "id": "general_id",
        "name": "General ID Work",
        "short_name": "General ID",
        "subtitle": "Scripts, slides, videos, and Drive admin",
        "status": "planned",
        "default_view": "overview",
        "nav_items": [
            {"id": "overview", "label": "Workflow overview", "icon": "file_text"},
        ],
        "planned_modules": [
            {
                "title": "Lesson scripts & Course Design Documents",
                "detail": "Outline, draft, and review Google Docs scripts against CLS writing and pedagogical standards.",
            },
            {
                "title": "Slides & Google Vids production prep",
                "detail": "Audit Google Slides decks for grouping, banner clearance, speaker-note beats, and animation sync.",
            },
            {
                "title": "Course administration & launch readiness",
                "detail": "Inspect Drive project folders, Course Maps, graded quizzes, and launch announcements.",
            },
        ],
    },
]


def list_workflows() -> list[dict[str, Any]]:
    return WORKFLOWS


def get_workflow(workflow_id: str) -> dict[str, Any] | None:
    for wf in WORKFLOWS:
        if wf["id"] == workflow_id:
            return wf
    return None
